from __future__ import annotations

import asyncio
import socket
import threading
import time
from urllib.request import urlopen

import uvicorn
import webview

from app.config import settings
from app.main import app
from app.worker import worker_loop


def choose_local_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.bind(("127.0.0.1", 0))
        return int(sock.getsockname()[1])


def wait_until_ready(url: str, timeout_seconds: float = 15.0) -> None:
    deadline = time.monotonic() + timeout_seconds
    while time.monotonic() < deadline:
        try:
            with urlopen(f"{url}/api/health", timeout=1) as response:
                if response.status == 200:
                    return
        except OSError:
            time.sleep(0.15)
    raise RuntimeError("SupplyScope local service did not start in time")


def run_worker(stop_event: threading.Event) -> None:
    asyncio.run(worker_loop(stop_event=stop_event))


def main() -> None:
    if not (settings.frontend_dist / "index.html").exists():
        raise RuntimeError("Frontend build is missing. Run scripts/setup.ps1 first.")

    port = choose_local_port()
    url = f"http://127.0.0.1:{port}"
    server = uvicorn.Server(
        uvicorn.Config(app, host="127.0.0.1", port=port, log_level="warning", access_log=False)
    )
    stop_event = threading.Event()
    api_thread = threading.Thread(target=server.run, name="supplyscope-api", daemon=True)
    worker_thread = threading.Thread(
        target=run_worker,
        args=(stop_event,),
        name="supplyscope-worker",
        daemon=True,
    )
    api_thread.start()
    worker_thread.start()
    wait_until_ready(url)

    webview.create_window(
        "SupplyScope · 供应商信息台",
        url,
        width=1440,
        height=900,
        min_size=(1180, 720),
        background_color="#f5f7fa",
        text_select=True,
    )
    try:
        webview.start(gui="edgechromium", debug=False)
    finally:
        stop_event.set()
        server.should_exit = True
        worker_thread.join(timeout=8)
        api_thread.join(timeout=8)


if __name__ == "__main__":
    main()
