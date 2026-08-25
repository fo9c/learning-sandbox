from __future__ import annotations

import argparse
import asyncio
import json
import os
from datetime import datetime, timezone
from urllib.parse import urlparse

from playwright.async_api import async_playwright

from app.adapters.generic_browser import load_platform_config
from app.config import settings


def _write_status(platform_key: str, state: str, message: str) -> None:
    settings.runtime_dir.mkdir(parents=True, exist_ok=True)
    path = settings.runtime_dir / f"login-{platform_key}.json"
    temporary = path.with_suffix(".tmp")
    payload = {
        "platform": platform_key,
        "state": state,
        "message": message,
        "pid": os.getpid(),
        "updated_at": datetime.now(timezone.utc).isoformat(),
    }
    temporary.write_text(json.dumps(payload, ensure_ascii=False), encoding="utf-8")
    temporary.replace(path)


def _looks_signed_in(url: str, markers: list[str]) -> bool:
    lowered = url.lower()
    host = urlparse(url).netloc.lower()
    return host.endswith("1688.com") and not any(marker.lower() in lowered for marker in markers)


async def open_login(platform_key: str) -> None:
    config = load_platform_config(platform_key)
    profile_dir = settings.profile_dir / platform_key
    profile_dir.mkdir(parents=True, exist_ok=True)
    markers = list(config.get("login_url_markers", ["login", "signin"]))
    context = None
    login_seen = False
    _write_status(platform_key, "starting", "正在启动独立登录浏览器")
    try:
        async with async_playwright() as playwright:
            context = await playwright.chromium.launch_persistent_context(
                user_data_dir=str(profile_dir),
                headless=False,
                viewport={"width": 1440, "height": 920},
                locale=config.get("launch", {}).get("locale", "zh-CN"),
                channel=config.get("launch", {}).get("channel"),
            )
            page = context.pages[0] if context.pages else await context.new_page()
            closed = asyncio.Event()
            context.on("close", lambda: closed.set())
            page.on("close", lambda: closed.set())
            await page.goto(config["login_url"], wait_until="domcontentloaded")
            _write_status(
                platform_key,
                "waiting_for_user",
                "请在浏览器中手动登录和完成验证码；成功后关闭整个浏览器窗口。",
            )
            print(f"[{config['name']}] 请手动登录/验证，完成后关闭整个浏览器窗口。", flush=True)
            while not closed.is_set():
                active_pages = context.pages
                if active_pages:
                    page = active_pages[-1]
                    try:
                        login_seen = login_seen or _looks_signed_in(page.url, markers)
                    except Exception:
                        pass
                try:
                    await asyncio.wait_for(closed.wait(), timeout=1.0)
                except asyncio.TimeoutError:
                    pass
            if context:
                try:
                    await context.close()
                except Exception:
                    pass
            if login_seen:
                _write_status(platform_key, "saved", "浏览器会话已保存，可返回程序创建 1688 任务。")
            else:
                _write_status(
                    platform_key,
                    "closed_unverified",
                    "窗口已关闭，但程序未观察到登录后的 1688 页面；如尚未登录成功，请重新打开。",
                )
    except Exception as exc:
        _write_status(platform_key, "failed", f"{type(exc).__name__}: {exc}")
        raise


def main() -> None:
    parser = argparse.ArgumentParser(description="Open an isolated persistent profile for manual login")
    parser.add_argument("platform_key")
    args = parser.parse_args()
    asyncio.run(open_login(args.platform_key))


if __name__ == "__main__":
    main()
