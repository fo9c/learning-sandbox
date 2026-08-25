from __future__ import annotations

import os
import sys
from pathlib import Path


PROJECT_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(PROJECT_DIR / "backend"))
TEST_DB = PROJECT_DIR / "data" / "test_supplyscope.db"
os.environ["SUPPLYSCOPE_DATABASE_URL"] = f"sqlite:///{TEST_DB.as_posix()}"

from app.db import Base, engine  # noqa: E402
import app.models  # noqa: E402, F401


def pytest_sessionstart(session):
    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)


def pytest_sessionfinish(session, exitstatus):
    engine.dispose()
    if TEST_DB.exists():
        TEST_DB.unlink()
