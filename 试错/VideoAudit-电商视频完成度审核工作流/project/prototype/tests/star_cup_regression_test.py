from __future__ import annotations

import json
import sys
import tempfile
from pathlib import Path


APP_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(APP_DIR))

from audit_engine import run_audit  # noqa: E402
from task_store import TaskStore  # noqa: E402


def _audit(task_store: TaskStore, video_name: str, original_filename: str, output_dir: Path) -> dict:
    task_id = "TASK-SFXXB-20260730-001"
    return run_audit(
        task_store=task_store,
        task_id=task_id,
        video_path=APP_DIR / "data" / "tasks" / task_id / video_name,
        original_filename=original_filename,
        employee_id="",
        employee_name="",
        version="1",
        employee_note="星星杯金样回归",
        submissions_dir=output_dir,
        ffmpeg_path=APP_DIR / "tools" / "ffmpeg.exe",
        sample_mode=True,
    )


def _subtitle_check(result: dict) -> dict:
    return next(item for item in result["checks"] if item.get("capability") == "subtitle_layout")


def main() -> None:
    task_store = TaskStore(APP_DIR / "data" / "tasks")
    with tempfile.TemporaryDirectory(prefix="star-cup-regression-") as temp_dir:
        root = Path(temp_dir)
        wrong_dir = root / "wrong"
        correct_dir = root / "correct"
        wrong_dir.mkdir()
        correct_dir.mkdir()
        wrong = _audit(task_store, "demo_submission.mp4", "f29a221857377b2252a823e89bf75e88.mp4", wrong_dir)
        correct = _audit(task_store, "benchmark.mp4", "SF-XXB-0001.mp4", correct_dir)

        wrong_subtitle = _subtitle_check(wrong)
        correct_subtitle = _subtitle_check(correct)
        assert wrong_subtitle["status"] == "fail", wrong_subtitle
        assert wrong_subtitle["requires_human"] is False
        assert correct_subtitle["status"] != "fail", correct_subtitle

        print(
            json.dumps(
                {
                    "ok": True,
                    "wrong_subtitle": wrong_subtitle,
                    "wrong_layout": wrong["media"]["ocr"]["layout"],
                    "correct_subtitle": correct_subtitle,
                    "correct_layout": correct["media"]["ocr"]["layout"],
                },
                ensure_ascii=False,
            )
        )


if __name__ == "__main__":
    main()
