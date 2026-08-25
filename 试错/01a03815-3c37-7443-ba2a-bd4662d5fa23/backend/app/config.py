from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path


BACKEND_DIR = Path(__file__).resolve().parent.parent
PROJECT_DIR = BACKEND_DIR.parent


def _load_local_env() -> None:
    """Load an optional project-local .env without overriding process variables."""
    path = PROJECT_DIR / ".env"
    if not path.exists():
        return
    for raw_line in path.read_text(encoding="utf-8-sig").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        key = key.strip()
        if key:
            os.environ.setdefault(key, value.strip().strip('"').strip("'"))


_load_local_env()


@dataclass(frozen=True)
class Settings:
    app_name: str = "SupplyScope"
    database_url: str = os.getenv(
        "SUPPLYSCOPE_DATABASE_URL",
        f"sqlite:///{(PROJECT_DIR / 'data' / 'supplyscope.db').as_posix()}",
    )
    worker_poll_seconds: float = float(os.getenv("SUPPLYSCOPE_WORKER_POLL_SECONDS", "1.5"))
    operator_name: str = os.getenv("SUPPLYSCOPE_OPERATOR", "local-operator")
    frontend_dist: Path = PROJECT_DIR / "frontend" / "dist"
    platform_dir: Path = PROJECT_DIR / "platforms"
    profile_dir: Path = PROJECT_DIR / ".browser-profiles"
    artifact_dir: Path = PROJECT_DIR / "data" / "artifacts"
    runtime_dir: Path = PROJECT_DIR / "data" / "runtime"


settings = Settings()
