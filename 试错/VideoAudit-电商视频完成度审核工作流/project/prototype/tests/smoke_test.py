from __future__ import annotations

import json
import sys
import tempfile
from pathlib import Path


APP_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(APP_DIR))

from audit_engine import run_audit  # noqa: E402
from task_store import TaskStore  # noqa: E402


def main() -> None:
    task_id = "TASK-LQGP-20260730-001"
    task_store = TaskStore(APP_DIR / "data" / "tasks")
    tasks = task_store.list()
    assert len(tasks) >= 2, f"Expected at least two demo tasks, got {len(tasks)}"
    assert any(item["task_id"] == "TASK-SFXXB-20260730-001" for item in tasks)
    task = task_store.get(task_id)
    assert task["product"]["brand"] == "漓泉"
    assert 10 <= len(task["rules"]) <= 16
    assert (APP_DIR / "static" / "index.html").is_file()
    assert (APP_DIR / "tools" / "ffmpeg.exe").is_file()

    with tempfile.TemporaryDirectory(prefix="audit-assistant-test-") as temp_dir:
        result = run_audit(
            task_store=task_store,
            task_id=task_id,
            video_path=task_store.demo_video(task_id),
            original_filename=task["submission"]["actual_demo_file"],
            employee_id="EMP017",
            employee_name="演示员工",
            version="1",
            employee_note="自动验收",
            submissions_dir=Path(temp_dir),
            ffmpeg_path=APP_DIR / "tools" / "ffmpeg.exe",
            sample_mode=True,
        )
        assert result["overall_status"] == "needs_changes"
        # Result counts can grow as new deterministic preflight checks are
        # introduced; assert the durable business contract instead of a stale
        # snapshot of the exact number of cards.
        assert result["summary"]["pass"] >= 5
        assert result["summary"]["fail"] >= 1
        assert result["summary"]["review"] >= 1
        assert result["summary"]["automatic"] >= 6
        assert result["summary"]["automatic"] == result["summary"]["pass"] + result["summary"]["fail"]
        assert result["summary"]["evidence_assisted"] >= 1
        assert result["rule_scope"]["task_rules"] == len(task["rules"])
        assert result["rule_scope"]["local_preflight_checks"] == 3
        assert result["media"]["width"] == 720
        assert result["media"]["height"] == 1280
        assert result["media"]["audio_present"] is True
        assert 24 <= len(result["media"]["frames"]) <= 40
        assert result["media"]["frame_sampling"]["candidate_count"] > len(result["media"]["frames"])
        assert result["media"]["audio_metrics"]["metric_standard"] == "EBU R128"
        assert result["preflight"]["items"]
        assert any(item["id"] == "GIFT-001" and item["status"] == "pass" for item in result["checks"])
        assert any(item["id"] == "PROD-IDENTITY-001" and item["status"] == "review" for item in result["checks"])
        assert any(
            item.get("capability") == "gift_claim" and item["status"] in {"pass", "review"}
            for item in result["checks"]
        )
        assert any(
            item.get("capability") == "gift_claim" and item["status"] == "pass"
            for item in result["checks"]
        )
        assert any(
            item.get("capability") == "compliance_text" and item["status"] == "pass"
            for item in result["checks"]
        )
        assert any(
            item.get("capability") == "product_quantity_spec"
            and item["status"] == "review"
            and item["review_kind"] == "evidence_assisted"
            for item in result["checks"]
        )
        assert any(item["id"] == "EDIT-001" and item["status"] in {"pass", "review", "fail"} for item in result["checks"])
        assert all(item["method"] != "样例证据基线" for item in result["checks"])
        assert all(item.get("capability") and item.get("detector_key") for item in result["checks"])
        assert all(
            item.get("review_kind") in {"evidence_assisted", "manual_subjective", "unavailable"}
            for item in result["checks"]
            if item["status"] == "review"
        )
        breakdown = result["summary"]["review_breakdown"]
        assert sum(breakdown.values()) == result["summary"]["review"]
        assert breakdown["evidence_assisted"] >= 3
        assert breakdown["manual_subjective"] >= 1
        if result["media"]["ocr"]["available"]:
            assert all(
                item.get("review_kind") != "unavailable"
                for item in result["checks"]
                if item.get("detector_key") in {"windows_ocr", "windows_ocr_layout", "reference_plus_windows_ocr"}
            )
        assert sum(1 for rule in task["rules"] if rule.get("capability") == "product_identity") == 1
        assert any(
            item.get("capability") == "timeline_product_ending"
            and item["status"] == "review"
            and item["review_kind"] == "evidence_assisted"
            for item in result["checks"]
        )
        # AI 生成的剪辑规则标题与 capability 可以变化；稳定契约是本地
        # 黑屏/冻结检测必须始终存在，且不能被降级为无能力的伪结论。
        assert any(
            item.get("capability") == "visual_continuity"
            and item["status"] in {"pass", "fail", "review"}
            and (item["status"] != "review" or item["review_kind"] == "evidence_assisted")
            for item in result["checks"]
        )

    print(
        json.dumps(
            {
                "ok": True,
                "task_count": len(tasks),
                "rule_count": len(task["rules"]),
                "result_counts": result["summary"],
                "duration_seconds": result["media"]["duration_seconds"],
                "resolution": f"{result['media']['width']}x{result['media']['height']}",
                "audio_present": result["media"]["audio_present"],
                "frames": len(result["media"]["frames"]),
                "candidate_frames": result["media"]["frame_sampling"]["candidate_count"],
                "integrated_loudness_lufs": result["media"]["audio_metrics"]["integrated_loudness_lufs"],
                "true_peak_dbtp": result["media"]["audio_metrics"]["true_peak_dbtp"],
                "gift_reference_score": result["media"]["visual_references"]["GIFT-001"]["best_score"],
                "ocr": {
                    "available": result["media"]["ocr"]["available"],
                    "elapsed_ms": result["media"]["ocr"]["elapsed_ms"],
                    "requested_frames": result["media"]["ocr"]["requested_frames"],
                    "text_frames": result["media"]["ocr"]["text_frames"],
                    "facts": {
                        key: {
                            "stable": value["stable"],
                            "hit_frame_count": value["hit_frame_count"],
                            "matched_terms": value["matched_terms"],
                        }
                        for key, value in result["media"]["ocr"]["facts"].items()
                    },
                },
                "ocr_rule_statuses": {
                    item["capability"]: item["status"]
                    for item in result["checks"]
                    if item.get("capability")
                    in {"compliance_text", "subtitle_product_facts", "gift_claim", "product_quantity_spec"}
                },
            },
            ensure_ascii=True,
        )
    )


if __name__ == "__main__":
    main()
