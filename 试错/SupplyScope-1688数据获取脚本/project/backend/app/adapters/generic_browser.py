from __future__ import annotations

import asyncio
import hashlib
import json
import re
import time
from typing import Any, AsyncIterator
from urllib.parse import quote_plus, urljoin, urlparse

from playwright.async_api import BrowserContext, Locator, Page, Playwright, async_playwright

from app.adapters.base import (
    AdapterBlocked,
    ContactRecord,
    LoginRequired,
    PlatformAdapter,
    ProductRecord,
    SupplierRecord,
)
from app.config import settings


def load_platform_config(platform_key: str) -> dict[str, Any]:
    path = settings.platform_dir / f"{platform_key}.json"
    if not path.exists():
        raise FileNotFoundError(f"Platform config not found: {path}")
    config = json.loads(path.read_text(encoding="utf-8"))
    required = {"key", "name", "base_url", "login_url", "search_url_template", "selectors"}
    missing = required - config.keys()
    if missing:
        raise ValueError(f"Platform config missing keys: {', '.join(sorted(missing))}")
    return config


class GenericBrowserAdapter(PlatformAdapter):
    """Read only visible DOM values from an authorized signed-in browser profile."""

    def __init__(self, platform_key: str, min_interval_seconds: float = 2.0):
        self.config = load_platform_config(platform_key)
        self.platform_key = platform_key
        self.min_interval_seconds = max(0.5, float(min_interval_seconds))
        self._playwright: Playwright | None = None
        self._context: BrowserContext | None = None
        self._last_navigation_at = 0.0
        self._supplier_cache: dict[str, SupplierRecord] = {}

    async def _ensure_context(self) -> BrowserContext:
        if self._context:
            return self._context
        self._playwright = await async_playwright().start()
        profile_dir = settings.profile_dir / self.platform_key
        profile_dir.mkdir(parents=True, exist_ok=True)
        launch_options = self.config.get("launch", {})
        try:
            self._context = await self._playwright.chromium.launch_persistent_context(
                user_data_dir=str(profile_dir),
                headless=False,
                viewport={"width": 1440, "height": 920},
                locale=launch_options.get("locale", "zh-CN"),
                channel=launch_options.get("channel"),
            )
        except Exception as exc:
            await self._playwright.stop()
            self._playwright = None
            raise LoginRequired(
                "无法启动任务浏览器。请先关闭“登录/验证窗口”和上一次任务浏览器，再重新执行任务。"
            ) from exc
        self._context.set_default_timeout(int(self.config.get("selector_timeout_ms", 12_000)))
        self._context.set_default_navigation_timeout(
            int(self.config.get("navigation_timeout_ms", 35_000))
        )
        if self.config.get("block_heavy_resources", True):
            await self._context.route("**/*", self._route_resource)
        return self._context

    async def _route_resource(self, route) -> None:
        blocked = set(self.config.get("blocked_resource_types", ["font", "media"]))
        if route.request.resource_type in blocked:
            await route.abort()
        else:
            await route.continue_()

    def _assert_allowed_url(self, url: str) -> None:
        parsed = urlparse(url)
        host = (parsed.hostname or "").lower()
        allowed = [value.lower() for value in self.config.get("allowed_domains", [])]
        suffixes = [
            value.lower().lstrip(".")
            for value in self.config.get(
                "allowed_domain_suffixes", [urlparse(self.config["base_url"]).netloc]
            )
        ]
        host_allowed = host in allowed or any(host == suffix or host.endswith(f".{suffix}") for suffix in suffixes)
        if parsed.scheme not in {"http", "https"} or not host_allowed:
            raise AdapterBlocked(f"Navigation refused outside configured domains: {parsed.netloc}")

    async def _wait_for_navigation_slot(self) -> None:
        elapsed = time.monotonic() - self._last_navigation_at
        if elapsed < self.min_interval_seconds:
            await asyncio.sleep(self.min_interval_seconds - elapsed)

    async def _throttled_goto(self, page: Page, url: str, *, wait_for_slot: bool = True) -> None:
        self._assert_allowed_url(url)
        if wait_for_slot:
            await self._wait_for_navigation_slot()
        try:
            response = await page.goto(url, wait_until="domcontentloaded")
        except Exception as exc:
            # 1688 sometimes replaces the initial document during a normal redirect,
            # causing Playwright to report ERR_ABORTED even though navigation succeeded.
            if "ERR_ABORTED" not in str(exc) or page.is_closed():
                raise
            await page.wait_for_timeout(1_200)
            if not page.url.startswith(("http://", "https://")):
                raise
            response = None
        self._last_navigation_at = time.monotonic()
        if response and response.status in {401, 403, 429}:
            raise AdapterBlocked(f"Site returned HTTP {response.status}; task stopped safely")
        await self._check_page_state(page)

    async def _checkpoint_reason(self, page: Page) -> tuple[str, str] | None:
        current = page.url.lower()
        login_markers = self.config.get("login_url_markers", ["login", "signin"])
        for marker in login_markers:
            if marker.lower() in current:
                return "login", marker
        try:
            body_text = (await page.locator("body").inner_text(timeout=5_000))[:30_000]
        except Exception:
            body_text = ""
        patterns = self.config.get(
            "stop_text_patterns", ["请完成验证", "访问过于频繁", "异常访问", "安全验证"]
        )
        for value in patterns:
            if value.lower() in body_text.lower():
                return "verification", value
        return None

    async def _check_page_state(self, page: Page) -> None:
        checkpoint = await self._checkpoint_reason(page)
        if checkpoint is None:
            return
        kind, marker = checkpoint
        try:
            await page.bring_to_front()
        except Exception:
            pass
        timeout = max(30, int(self.config.get("manual_checkpoint_timeout_seconds", 600)))
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            if page.is_closed():
                raise LoginRequired("登录/验证窗口已关闭；请重新打开任务并手动完成验证")
            await asyncio.sleep(2)
            checkpoint = await self._checkpoint_reason(page)
            if checkpoint is None:
                return
            kind, marker = checkpoint
        if kind == "login":
            raise LoginRequired(f"等待手动登录超时（{marker}）")
        raise AdapterBlocked(f"等待手动安全验证超时（{marker}）；任务已安全停止")

    @staticmethod
    def _locator(root: Locator | Page, selector: str) -> Locator:
        if selector == ":scope" and isinstance(root, Locator):
            return root
        return root.locator(selector).first

    @staticmethod
    async def _text(root: Locator | Page, selector: str | None) -> str | None:
        if not selector:
            return None
        locator = GenericBrowserAdapter._locator(root, selector)
        if await locator.count() == 0:
            return None
        try:
            value = (await locator.inner_text()).strip()
            return value or None
        except Exception:
            return None

    @staticmethod
    async def _attr(root: Locator | Page, selector: str | None, name: str) -> str | None:
        if not selector:
            return None
        locator = GenericBrowserAdapter._locator(root, selector)
        if await locator.count() == 0:
            return None
        try:
            value = await locator.get_attribute(name)
            return value.strip() if value else None
        except Exception:
            return None

    @staticmethod
    async def _attr_any(root: Locator | Page, selector: str | None, names: tuple[str, ...]) -> str | None:
        for name in names:
            value = await GenericBrowserAdapter._attr(root, selector, name)
            if value:
                return value
        return None

    @staticmethod
    def _parse_number(value: str | None) -> float | None:
        if not value:
            return None
        normalized = value.replace(",", "").replace("¥", "").replace("￥", "").strip()
        match = re.search(r"(\d+(?:\.\d+)?)\s*(万)?", normalized)
        if not match:
            return None
        try:
            return float(match.group(1)) * (10_000.0 if match.group(2) else 1.0)
        except ValueError:
            return None

    def _quote_query(self, value: str) -> str:
        encoding = str(self.config.get("query_encoding", "utf-8"))
        try:
            return quote_plus(value, encoding=encoding, errors="strict")
        except (LookupError, UnicodeEncodeError) as exc:
            raise AdapterBlocked(f"无法按 {encoding} 编码搜索条件") from exc

    @staticmethod
    def _card_title(value: str | None) -> str | None:
        if not value:
            return None
        lines = [re.sub(r"\s+", " ", line).strip() for line in value.splitlines()]
        first = next((line for line in lines if line), "")
        title = re.split(r"[¥￥]", first, maxsplit=1)[0].strip()
        return title or None

    @staticmethod
    def _card_price(value: str | None) -> str | None:
        if not value:
            return None
        match = re.search(r"[¥￥]\s*(\d+(?:\s*\.\s*\d+)?)", value)
        return f"¥{re.sub(r'\s+', '', match.group(1))}" if match else None

    @staticmethod
    def _card_sales(value: str | None) -> str | None:
        if not value:
            return None
        match = re.search(r"(?:全网)?\s*(\d+(?:\.\d+)?\s*万?\+?)\s*件", value)
        return f"{re.sub(r'\s+', '', match.group(1))}件" if match else None

    @staticmethod
    def _usable_short_text(value: str | None, max_length: int = 120) -> str | None:
        if not value:
            return None
        compact = re.sub(r"\s+", " ", value).strip()
        return compact if len(compact) <= max_length else None

    @staticmethod
    def _external_id(visible_id: str | None, url: str) -> str:
        return visible_id or hashlib.sha256(url.encode("utf-8")).hexdigest()

    async def _click_optional(self, page: Page, selector: str | None) -> None:
        if not selector:
            return
        try:
            target = page.locator(selector).first
            if await target.count() and await target.is_visible():
                await target.click(timeout=5_000)
                await page.wait_for_timeout(800)
                await self._check_page_state(page)
        except (LoginRequired, AdapterBlocked):
            raise
        except Exception:
            return

    @staticmethod
    def _contact_fallbacks(body_text: str, source_url: str) -> list[ContactRecord]:
        contacts: list[ContactRecord] = []
        seen: set[tuple[str, str]] = set()

        def add(contact_type: str, value: str, personal: bool = False) -> None:
            cleaned = re.sub(r"\s+", " ", value).strip(" ：:，,;；")
            key = (contact_type, cleaned.lower())
            if cleaned and key not in seen:
                seen.add(key)
                contacts.append(
                    ContactRecord(
                        contact_type=contact_type,
                        value=cleaned,
                        source_url=source_url,
                        is_personal=personal,
                    )
                )

        for match in re.finditer(r"(?<!\d)(1[3-9]\d{9})(?!\d)", body_text):
            add("business_phone", match.group(1), True)
        for match in re.finditer(r"(?<!\d)(0\d{2,3}[-— ]?\d{7,8})(?!\d)", body_text):
            add("business_phone", match.group(1))
        for match in re.finditer(r"[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}", body_text, re.I):
            add("business_email", match.group(0))
        for line in body_text.splitlines():
            compact = re.sub(r"\s+", " ", line).strip()
            if not compact or len(compact) > 100:
                continue
            if re.search(r"微信|WeChat", compact, re.I):
                value = re.sub(r"^.*?(?:微信|WeChat)\s*[：:]?\s*", "", compact, flags=re.I)
                if value and value != compact:
                    add("wechat", value, True)
            if re.search(r"旺旺|阿里旺旺", compact):
                value = re.sub(r"^.*?(?:阿里旺旺|旺旺)\s*[：:]?\s*", "", compact)
                if value and value != compact:
                    add("aliwangwang", value)
        return contacts[:20]

    async def _discover_supplier(self, page: Page) -> tuple[str | None, str | None]:
        selectors = self.config["selectors"]
        configured = page.locator(selectors.get("detail_supplier_link") or "a[href='__none__']").first
        if await configured.count():
            href = await configured.get_attribute("href")
            if href:
                return href, self._usable_short_text(await configured.inner_text(), 100)
        markers = [value.lower() for value in self.config.get("supplier_domain_markers", [])]
        anchors = page.locator("a[href]:visible")
        candidates: list[tuple[int, str, str | None]] = []
        for index in range(min(await anchors.count(), 250)):
            anchor = anchors.nth(index)
            candidate = await anchor.get_attribute("href")
            if not candidate:
                continue
            absolute = urljoin(self.config["base_url"], candidate)
            parsed = urlparse(absolute)
            host = (parsed.hostname or "").lower()
            text = self._usable_short_text(await anchor.inner_text(), 100)
            if any(marker in host for marker in markers):
                return absolute, text
            if host.endswith(".1688.com") and host not in {
                "www.1688.com",
                "s.1688.com",
                "detail.1688.com",
                "detail.m.1688.com",
                "offer.1688.com",
                "login.1688.com",
                "air.1688.com",
                "dj.1688.com",
                "fuwu.1688.com",
                "show.1688.com",
            } and not host.startswith(("air.", "dj.", "detail.", "s.", "login.")):
                looks_like_company = bool(
                    text and re.search(r"(?:有限公司|公司|工厂|厂|商行|经营部|店)$", text)
                )
                priority = 0 if host.startswith("shop") or looks_like_company else 1
                candidates.append((priority, absolute, text))
        if candidates:
            _, href, name = sorted(candidates, key=lambda item: item[0])[0]
            return href, name
        return None, None

    async def _read_supplier(self, page: Page, url: str, fallback_name: str | None) -> SupplierRecord:
        if url in self._supplier_cache:
            return self._supplier_cache[url]
        await self._throttled_goto(page, url)
        selectors = self.config["selectors"]
        if selectors.get("supplier_ready"):
            await page.locator(selectors["supplier_ready"]).first.wait_for(state="visible")
        await self._click_optional(page, selectors.get("supplier_contact_section"))
        contacts: list[ContactRecord] = []
        contact_map = {
            "phone": "business_phone",
            "email": "business_email",
            "wechat": "wechat",
            "aliwangwang": "aliwangwang",
            "other": "other",
        }
        for selector_suffix, contact_type in contact_map.items():
            selector = selectors.get(f"supplier_contact_{selector_suffix}")
            value = await self._text(page, selector)
            if value:
                contacts.append(
                    ContactRecord(
                        contact_type=contact_type,
                        value=value,
                        source_url=page.url,
                        is_personal=contact_type in {"business_phone", "wechat"}
                        and bool(re.fullmatch(r"\D*1\d{10}\D*", value)),
                    )
                )
        try:
            body_text = (await page.locator("body").inner_text())[:50_000]
        except Exception:
            body_text = ""
        contacts.extend(self._contact_fallbacks(body_text, page.url))
        deduplicated: list[ContactRecord] = []
        seen_contacts: set[tuple[str, str]] = set()
        for contact in contacts:
            key = (contact.contact_type, contact.value.strip().lower())
            if key not in seen_contacts:
                seen_contacts.add(key)
                deduplicated.append(contact)
        factory_evidence = await self._text(page, selectors.get("supplier_factory_evidence"))
        if not factory_evidence:
            marker_match = re.search(r"[^\n]{0,20}(深度验厂|实力工厂|验厂报告|超级工厂)[^\n]{0,40}", body_text)
            factory_evidence = marker_match.group(0).strip() if marker_match else None
        supplier = SupplierRecord(
            external_id=self._external_id(
                await self._attr(page, selectors.get("supplier_source_id"), "data-id"), url
            ),
            name=await self._text(page, selectors.get("supplier_name")) or fallback_name or "未命名供应商",
            source_url=page.url,
            region=await self._text(page, selectors.get("supplier_location")),
            factory_status=self.config.get("factory_status_when_evidence", "merchant_claimed")
            if factory_evidence
            else "unknown",
            factory_evidence=factory_evidence,
            business_scope=await self._text(page, selectors.get("supplier_business_scope")),
            address=await self._text(page, selectors.get("supplier_contact_address")),
            years_active=await self._text(page, selectors.get("supplier_years")),
            contacts=deduplicated,
        )
        self._supplier_cache[url] = supplier
        return supplier

    async def collect(self, task: Any) -> AsyncIterator[ProductRecord]:
        context = await self._ensure_context()
        search_page = context.pages[0] if context.pages else await context.new_page()
        work_page: Page | None = None
        selectors = self.config["selectors"]
        values = {
            "keyword": self._quote_query(task.keyword),
            "category": self._quote_query(task.category or ""),
            "region": self._quote_query(task.region or ""),
            "min_sales": task.min_sales or "",
            "min_price": task.min_price or "",
            "max_price": task.max_price or "",
        }
        search_url = self.config["search_url_template"].format(**values)
        max_pages = min(int(self.config.get("max_pages", 10)), 50)
        emitted = 0
        seen_urls: set[str] = set()
        try:
            for _ in range(max_pages):
                await self._throttled_goto(search_page, search_url)
                ready = selectors.get("search_ready") or selectors["search_card"]
                try:
                    await search_page.locator(ready).first.wait_for(
                        state="visible",
                        timeout=int(self.config.get("search_results_timeout_ms", 60_000)),
                    )
                except Exception as exc:
                    raise AdapterBlocked(
                        "搜索结果页没有出现可见商品。请确认已登录、页面能正常显示，并在需要时手动完成验证。"
                    ) from exc
                cards = search_page.locator(selectors["search_card"])
                if await cards.count() == 0:
                    cards = search_page.locator(
                        "a[href*='detail.m.1688.com/page/index.html?offerId='], "
                        "a[href*='detail.1688.com/offer/'], a[href*='offer.1688.com/offer/']"
                    )
                stubs: list[dict[str, Any]] = []
                for index in range(await cards.count()):
                    card = cards.nth(index)
                    card_text = await self._text(card, ":scope")
                    href = await self._attr(card, ":scope", "href") or await self._attr(
                        card, selectors.get("search_link"), "href"
                    )
                    if href:
                        absolute_url = urljoin(self.config["base_url"], href)
                        if absolute_url in seen_urls:
                            continue
                        seen_urls.add(absolute_url)
                        stubs.append(
                            {
                                "url": absolute_url,
                                "title": self._card_title(card_text)
                                or await self._text(card, selectors.get("search_title")),
                                "image": await self._attr_any(
                                    card,
                                    selectors.get("search_image"),
                                    ("src", "data-src", "data-lazy-src"),
                                ),
                                "price": self._usable_short_text(
                                    await self._text(card, selectors.get("search_price"))
                                ) or self._card_price(card_text),
                                "sales": self._usable_short_text(
                                    await self._text(card, selectors.get("search_sales"))
                                ) or self._card_sales(card_text),
                            }
                        )
                for stub in stubs:
                    if emitted >= task.max_items:
                        return
                    if work_page is None or work_page.is_closed():
                        # Wait before opening the tab so the user does not stare at
                        # an about:blank page during the configured throttle delay.
                        await self._wait_for_navigation_slot()
                        work_page = await context.new_page()
                        await self._throttled_goto(work_page, stub["url"], wait_for_slot=False)
                    else:
                        await self._throttled_goto(work_page, stub["url"])
                    if selectors.get("detail_ready"):
                        await work_page.locator(selectors["detail_ready"]).first.wait_for(state="visible")
                    detail_url = work_page.url
                    supplier_href, discovered_supplier_name = await self._discover_supplier(work_page)
                    supplier_name = (
                        await self._text(work_page, selectors.get("detail_supplier_name"))
                        or discovered_supplier_name
                    )
                    image_url = await self._attr_any(
                        work_page,
                        selectors.get("detail_image"),
                        ("src", "data-src", "data-lazy-src"),
                    ) or stub["image"]
                    if image_url:
                        image_url = urljoin(self.config["base_url"], image_url)
                    price_text = self._usable_short_text(
                        await self._text(work_page, selectors.get("detail_price"))
                    ) or stub["price"]
                    sales_text = self._usable_short_text(
                        await self._text(work_page, selectors.get("detail_sales"))
                    ) or stub["sales"]
                    external_id = self._external_id(
                        await self._attr(work_page, selectors.get("detail_source_id"), "data-id"),
                        stub["url"],
                    )
                    title = (
                        await self._text(work_page, selectors.get("detail_title"))
                        or self._card_title(stub["title"])
                        or "未命名商品"
                    )
                    category = await self._text(work_page, selectors.get("detail_category"))
                    specifications = await self._text(work_page, selectors.get("detail_specifications"))
                    minimum_order = await self._text(work_page, selectors.get("detail_minimum_order"))
                    ship_from = await self._text(work_page, selectors.get("detail_region"))
                    supplier: SupplierRecord | None = None
                    if supplier_href:
                        supplier_url = urljoin(self.config["base_url"], supplier_href)
                        supplier = await self._read_supplier(work_page, supplier_url, supplier_name)
                    emitted += 1
                    yield ProductRecord(
                        external_id=external_id,
                        title=title,
                        source_url=detail_url,
                        image_url=image_url,
                        price_display=price_text,
                        price_value=self._parse_number(price_text),
                        sales_display=sales_text,
                        sales_lower_bound=int(self._parse_number(sales_text) or 0)
                        or None,
                        category=category,
                        specifications=specifications,
                        minimum_order=minimum_order,
                        ship_from=ship_from,
                        supplier=supplier,
                    )
                next_selector = selectors.get("search_next")
                if not next_selector:
                    return
                next_link = search_page.locator(next_selector).first
                if await next_link.count() == 0 or not await next_link.is_enabled():
                    return
                href = await next_link.get_attribute("href")
                if not href:
                    return
                search_url = urljoin(self.config["base_url"], href)
        finally:
            for page in (search_page, work_page):
                if page is not None and not page.is_closed():
                    await page.close()

    async def close(self) -> None:
        if self._context:
            await self._context.close()
            self._context = None
        if self._playwright:
            await self._playwright.stop()
            self._playwright = None
