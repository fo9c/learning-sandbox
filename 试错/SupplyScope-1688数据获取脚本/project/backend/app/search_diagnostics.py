from __future__ import annotations

import argparse
import asyncio
import json
import sys
from types import SimpleNamespace
from urllib.parse import quote_plus, urlparse

from playwright.async_api import async_playwright

from app.adapters.generic_browser import GenericBrowserAdapter, load_platform_config
from app.config import settings


async def diagnose(platform_key: str, keyword: str) -> None:
    config = load_platform_config(platform_key)
    encoding = config.get("query_encoding", "utf-8")
    search_url = config["search_url_template"].format(
        keyword=quote_plus(keyword, encoding=encoding),
        category="",
        region="",
        min_sales="",
        min_price="",
        max_price="",
    )
    profile_dir = settings.profile_dir / platform_key
    async with async_playwright() as playwright:
        context = await playwright.chromium.launch_persistent_context(
            user_data_dir=str(profile_dir),
            headless=False,
            viewport={"width": 1440, "height": 920},
            locale=config.get("launch", {}).get("locale", "zh-CN"),
        )
        page = context.pages[0] if context.pages else await context.new_page()
        try:
            try:
                await page.goto(search_url, wait_until="domcontentloaded", timeout=45_000)
            except Exception as exc:
                if "ERR_ABORTED" not in str(exc):
                    raise
            await page.wait_for_timeout(15_000)
            selectors = config["selectors"]
            selector_counts = {}
            for key in ("search_ready", "search_card", "search_link"):
                selector = selectors.get(key)
                if selector:
                    selector_counts[key] = await page.locator(selector).count()

            anchors = page.locator("a[href]:visible")
            anchor_samples = []
            for index in range(min(await anchors.count(), 250)):
                anchor = anchors.nth(index)
                href = await anchor.get_attribute("href")
                if not href:
                    continue
                parsed = urlparse(href)
                text = " ".join((await anchor.inner_text()).split())[:80]
                if "/offer/" in href or "offer" in href.lower() or text:
                    anchor_samples.append(
                        {
                            "href": href[:300],
                            "host": parsed.netloc,
                            "path": parsed.path[:160],
                            "text": text,
                            "class": (await anchor.get_attribute("class") or "")[:200],
                        }
                    )
                if len(anchor_samples) >= 80:
                    break
            payload = {
                "url": page.url,
                "title": await page.title(),
                "selector_counts": selector_counts,
                "visible_anchor_count": await anchors.count(),
                "anchors": anchor_samples,
            }
            settings.artifact_dir.mkdir(parents=True, exist_ok=True)
            output = settings.artifact_dir / f"search-diagnostics-{platform_key}.json"
            output.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
            print(output)
            print(json.dumps(payload, ensure_ascii=False, indent=2))
        finally:
            await context.close()


async def diagnose_one_item(platform_key: str, keyword: str) -> None:
    adapter = GenericBrowserAdapter(platform_key, min_interval_seconds=1)
    task = SimpleNamespace(
        keyword=keyword,
        category=None,
        region=None,
        min_sales=None,
        min_price=None,
        max_price=None,
        max_items=1,
    )
    try:
        async for product in adapter.collect(task):
            print(
                json.dumps(
                    {
                        "title": product.title,
                        "source_url": product.source_url,
                        "has_image": bool(product.image_url),
                        "price": product.price_display,
                        "sales": product.sales_display,
                        "supplier": product.supplier.name if product.supplier else None,
                        "contact_count": len(product.supplier.contacts) if product.supplier else 0,
                        "factory_status": product.supplier.factory_status if product.supplier else None,
                    },
                    ensure_ascii=False,
                    indent=2,
                )
            )
            break
    finally:
        await adapter.close()


def main() -> None:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    parser = argparse.ArgumentParser()
    parser.add_argument("platform_key")
    parser.add_argument("keyword")
    parser.add_argument("--flow", action="store_true", help="read one product and supplier without saving data")
    args = parser.parse_args()
    asyncio.run(
        diagnose_one_item(args.platform_key, args.keyword)
        if args.flow
        else diagnose(args.platform_key, args.keyword)
    )


if __name__ == "__main__":
    main()
