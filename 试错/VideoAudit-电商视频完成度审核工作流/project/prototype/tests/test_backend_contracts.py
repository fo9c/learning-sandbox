from __future__ import annotations

import copy
import json
import shutil
import sys
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch


APP_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(APP_DIR))

from ai_service import AIRequestError, DeepSeekClient, DeepSeekConfig  # noqa: E402
from audit_engine import (  # noqa: E402
    MediaInspectionError,
    _audio_metrics_failed,
    _duplicate_found,
    _normalize_ocr_text,
    _summarize_ocr_layout,
    analyze_frame_ocr,
    run_audit,
)
from rule_service import _clean_rules, generate_task_rules  # noqa: E402
from task_store import TaskNotReadyError, TaskStore  # noqa: E402


class FakeRuleClient:
    def __init__(self, *, unresolved: bool = False) -> None:
        self.config = SimpleNamespace(model="deepseek-v4-flash")
        self.unresolved = unresolved
        self.calls = 0

    def complete_json(self, **_: object) -> tuple[dict[str, object], dict[str, int]]:
        self.calls += 1
        if self.calls == 1:
            profile = {
                "product_profile": {
                    "brand": {"value": "测试品牌", "source_text": "品牌：测试品牌", "confidence": "medium"},
                    "name": {"value": "测试果饮", "source_text": "商品名：测试果饮", "confidence": "high"},
                    "category": {"value": "饮料", "source_text": "品类：饮料", "confidence": "high"},
                    "short_description": "测试商品",
                    "selling_points": ["清爽"],
                    "sku": "SKU-NEW",
                    "specifications": [
                        {"name": "单罐", "value": "200", "unit": "mL", "source_text": "200mL", "confidence": "medium"}
                    ],
                    "net_content": {"value": "200mL", "source_text": "净含量200mL", "confidence": "high"},
                    "ingredients": ["水"],
                    "packaging": {
                        "form": "纸箱",
                        "quantity": "8罐/箱",
                        "source_text": "每箱8罐",
                        "confidence": "high",
                    },
                    "shooting_quantity": {
                        "value": "2",
                        "unit": "箱",
                        "source_text": "拍摄2箱",
                        "confidence": "high",
                    },
                    "gifts": [
                        {
                            "name": "玻璃杯",
                            "quantity": None,
                            "must_show": True,
                            "must_mention": False,
                            "source_text": "赠玻璃杯，数量未写",
                            "confidence": "medium",
                        }
                    ],
                    "canonical_names": ["测试果饮"],
                    "forbidden_names": [],
                    "mandatory_disclaimers": [],
                    "usage_or_serving": [],
                    "audience_limits": [],
                    "other_facts": [],
                },
                "shooting_brief": {
                    "task_title": "测试果饮短视频审核",
                    "task_code": "TEST-001",
                    "expected_filename": "TEST-001.mp4",
                    "required_shots": ["前3秒展示商品"],
                    "required_actions": ["开罐"],
                    "required_copy": ["测试果饮"],
                    "subtitle_requirements": ["避开交互遮挡区"],
                    "audio_requirements": ["存在音轨"],
                    "editing_requirements": [],
                    "file_requirements": ["MP4竖屏"],
                    "forbidden_content": [],
                },
                "unresolved_fields": (
                    [{"field": "shooting_quantity", "reason": "需补充", "required_before_audit": True}]
                    if self.unresolved
                    else []
                ),
                "conflicts": [],
            }
            return profile, {"total_tokens": 100}
        return (
            {
                "summary": {"one_sentence": "测试规则", "top_priorities": [], "risk_note": ""},
                "rules": [
                    {
                        "id": "FILE-001",
                        "group": "common",
                        "category": "file",
                        "title": "模型尝试覆盖文件规则",
                        "description": "不得覆盖系统规则",
                        "severity": "major",
                        "evidence_type": "metadata",
                        "auto_decidable": True,
                        "source": "模型声称来源",
                        "pass_condition": "通过",
                        "fail_condition": "失败",
                        "suggestion": "修正",
                    },
                    {
                        "id": "EDIT-001",
                        "group": "common",
                        "category": "editing",
                        "title": "检测长静音",
                        "description": "检测长静音片段",
                        "severity": "major",
                        "evidence_type": "silence_segments",
                        "auto_decidable": True,
                        "source": "模型声称来源",
                        "pass_condition": "无长静音",
                        "fail_condition": "存在长静音",
                        "suggestion": "剪掉长静音",
                    },
                    {
                        "id": "PRODUCT-NEW",
                        "group": "product_fact",
                        "category": "product",
                        "title": "核对拍摄数量",
                        "description": "画面需展示任务要求的拍摄数量",
                        "severity": "blocker",
                        "evidence_type": "manual_visual",
                        "auto_decidable": False,
                        "source": "模型声称来源",
                        "pass_condition": "数量一致",
                        "fail_condition": "数量不一致",
                        "suggestion": "按任务资料补拍正确数量",
                    },
                ],
            },
            {"total_tokens": 200},
        )


class _FakeHTTPResponse:
    headers: dict[str, str] = {}

    def __enter__(self) -> "_FakeHTTPResponse":
        return self

    def __exit__(self, *_: object) -> None:
        return None

    def read(self, _: int) -> bytes:
        return json.dumps(
            {
                "choices": [
                    {
                        "finish_reason": "length",
                        "message": {"content": json.dumps({"partial": True})},
                    }
                ]
            }
        ).encode("utf-8")


class BackendContractTests(unittest.TestCase):
    def _temporary_store(self, temp_dir: str) -> TaskStore:
        task_id = "TASK-LQGP-20260730-001"
        destination = Path(temp_dir) / task_id
        destination.mkdir(parents=True)
        shutil.copy2(APP_DIR / "data" / "tasks" / task_id / "task.json", destination / "task.json")
        return TaskStore(Path(temp_dir))

    def test_star_cup_demo_task_is_complete_and_traceable(self) -> None:
        task_id = "TASK-SFXXB-20260730-001"
        store = TaskStore(APP_DIR / "data" / "tasks")
        task = store.get(task_id)
        self.assertTrue(task["is_default_demo"])
        self.assertEqual(task["product"]["brand"], "奉松典")
        self.assertEqual(task["product"]["name"], "星星杯")
        self.assertEqual(task["submission"]["expected_filename"], "SF-XXB-0001.mp4")
        self.assertIn("奉松典星星杯", task["shooting_brief"]["task_title"])
        self.assertGreaterEqual(len(task["shooting_brief"]["required_shots"]), 6)
        self.assertTrue(task["example_input"]["raw_product_text"].startswith("任务名称：奉松典星星杯"))
        self.assertTrue((APP_DIR / "data" / "tasks" / task_id / "benchmark.mp4").is_file())
        self.assertTrue((APP_DIR / "data" / "tasks" / task_id / "demo_submission.mp4").is_file())

    def test_audio_peak_warning_uses_benchmark_before_hard_failure(self) -> None:
        benchmark = {"available": True, "true_peak_dbtp": 2.17}
        same_as_reference = {
            "too_quiet": False,
            "too_loud": False,
            "clipping_risk": True,
            "true_peak_dbtp": 1.51,
        }
        extreme_above_reference = {
            "too_quiet": False,
            "too_loud": False,
            "clipping_risk": True,
            "true_peak_dbtp": 3.63,
        }
        quieter_benchmark = {"available": True, "true_peak_dbtp": 0.78}
        self.assertFalse(_audio_metrics_failed(same_as_reference, benchmark))
        self.assertTrue(_audio_metrics_failed(extreme_above_reference, quieter_benchmark))
        self.assertTrue(_audio_metrics_failed({**same_as_reference, "too_quiet": True}, benchmark))

    def test_extreme_subtitle_layout_requires_repeated_temporally_spread_evidence(self) -> None:
        extreme = [
            {
                "frame": f"frame_{timestamp:07d}ms.jpg",
                "timestamp_seconds": timestamp / 1000,
                "layout": {"left": 0.08, "top": 0.012, "width": 0.78, "height": 0.41},
            }
            for timestamp in (0, 1500, 3000)
        ]
        normal = [
            {
                "frame": f"frame_{timestamp:07d}ms.jpg",
                "timestamp_seconds": timestamp / 1000,
                "layout": {"left": 0.25, "top": 0.164, "width": 0.42, "height": 0.127},
            }
            for timestamp in (0, 1500, 3000)
        ]

        self.assertEqual(_summarize_ocr_layout(extreme)["status"], "fail")
        self.assertEqual(_summarize_ocr_layout(normal)["status"], "review")
        self.assertEqual(_summarize_ocr_layout(extreme[:1] + normal[1:])["status"], "review")

    def test_generation_preserves_locked_detectors_and_replaces_product_snapshot(self) -> None:
        generated = generate_task_rules(
            client=FakeRuleClient(),
            raw_product_text="商品名测试果饮；拍摄2箱；每箱8罐；赠玻璃杯但数量未写。",
            platform_id="douyin",
            platform_rules="",
            common_rules="",
            custom_rules="",
        )
        self.assertEqual(generated["generation_meta"]["status"], "ready")
        self.assertEqual(generated["shooting_brief"]["task_title"], "测试果饮短视频审核")
        self.assertEqual(generated["shooting_brief"]["expected_filename"], "TEST-001.mp4")
        with tempfile.TemporaryDirectory() as temp_dir:
            store = self._temporary_store(temp_dir)
            task = store.update_generated_rules(
                "TASK-LQGP-20260730-001",
                raw_product_text="测试资料",
                generated=generated,
            )
            self.assertTrue(task["rule_generation"]["ruleset_version"].startswith("rs-"))
            rules_by_id = {rule["id"]: rule for rule in task["rules"]}
            for rule_id in {
                "FILE-001",
                "FILE-002",
                "AUDIO-001",
                "EDIT-001",
            }:
                self.assertIn(rule_id, rules_by_id)
                self.assertTrue(rules_by_id[rule_id]["system_locked"])
            for stale_reference_rule in {"PROD-001", "GIFT-001", "PROD-IDENTITY-001"}:
                self.assertNotIn(stale_reference_rule, rules_by_id)
            self.assertFalse(task["reference_media_state"]["active"])
            self.assertEqual(task["media_urls"]["product_images"], [])
            self.assertEqual(task["media_urls"]["benchmark_video"], "")
            self.assertNotEqual(rules_by_id["FILE-001"]["description"], "不得覆盖系统规则")
            self.assertTrue(any(rule_id.startswith("AI-") for rule_id in rules_by_id))
            self.assertEqual(task["product"]["packaging"]["quantity"], "8罐/箱")
            self.assertEqual(task["product"]["shooting_quantity"]["value"], "2")
            self.assertIsNone(task["product"]["gift"]["quantity"])
            self.assertEqual(task["product"]["brand_fact"]["confidence"], "medium")
            self.assertEqual(task["shooting_brief"]["required_actions"], ["开罐"])
            self.assertEqual(task["submission"]["expected_filename"], "TEST-001.mp4")
            store.require_ready("TASK-LQGP-20260730-001")

            active_product = copy.deepcopy(task["product"])
            active_rules = copy.deepcopy(task["rules"])
            pending = generate_task_rules(
                client=FakeRuleClient(unresolved=True),
                raw_product_text="商品名测试果饮；拍摄数量暂时没有确认，需要后续补充。",
                platform_id="douyin",
                platform_rules="",
                common_rules="",
                custom_rules="",
            )
            self.assertEqual(pending["generation_meta"]["status"], "needs_input")
            pending_task = store.update_generated_rules(
                "TASK-LQGP-20260730-001", raw_product_text="缺失资料", generated=pending
            )
            self.assertEqual(pending_task["product"], active_product)
            self.assertEqual(pending_task["rules"], active_rules)
            self.assertIn("rule_generation_draft", pending_task)
            with self.assertRaises(TaskNotReadyError):
                store.require_ready("TASK-LQGP-20260730-001")

    def test_non_boolean_auto_decidable_is_rejected(self) -> None:
        payload = {
            "summary": {},
            "rules": [
                {
                    "group": "common",
                    "category": "file",
                    "title": "测试",
                    "description": "测试",
                    "severity": "major",
                    "evidence_type": "metadata",
                    "auto_decidable": "false",
                }
            ],
        }
        with self.assertRaises(AIRequestError):
            _clean_rules(payload)

    def test_windows_ocr_positive_voting_is_repeated_and_negative_matching_is_exact(self) -> None:
        self.assertEqual(_normalize_ocr_text("200ｍＬ / 罐"), "200ml罐")
        fake_response = {
            "available": True,
            "engine": "Windows.Media.Ocr",
            "language": "zh-Hans-CN",
            "elapsed_ms": 30,
            "error": None,
            "items": [
                {
                    "path": r"C:\temp\frame_0001000ms.jpg",
                    "ok": True,
                    "text": "未成年人禁止饮，百事可乐",
                    "line_count": 1,
                    "error": None,
                },
                {
                    "path": r"C:\temp\frame_0002000ms.jpg",
                    "ok": True,
                    "text": "未成年人禁止饮酒，百事乐",
                    "line_count": 1,
                    "error": None,
                },
            ],
        }
        task = {
            "product": {
                "mandatory_disclaimer": "未成年人禁止饮酒",
                "forbidden_product_names": ["百事可乐"],
            }
        }
        with patch("audit_engine.recognize_images", return_value=fake_response):
            analysis = analyze_frame_ocr(
                [Path("frame_0001000ms.jpg"), Path("frame_0002000ms.jpg")],
                task,
            )
        self.assertTrue(analysis["facts"]["disclaimer"]["stable"])
        self.assertFalse(analysis["facts"]["forbidden"]["stable"])
        self.assertEqual(analysis["facts"]["forbidden"]["hit_frame_count"], 1)
        self.assertFalse(any("C:\\temp" in item["frame"] for item in analysis["items"]))

    def test_detector_policy_binds_local_evidence_and_deduplicates_synonyms(self) -> None:
        def generated_rule(rule_id: str, category: str, title: str, description: str = "") -> dict[str, object]:
            return {
                "id": rule_id,
                "group": "common",
                "category": category,
                "title": title,
                "description": description or title,
                "severity": "major",
                # Deliberately claim manual_visual: only the server policy may
                # promote it to a real detector.
                "evidence_type": "manual_visual",
                "detector_key": "manual_visual",
                "auto_decidable": False,
            }

        with tempfile.TemporaryDirectory() as temp_dir:
            store = self._temporary_store(temp_dir)
            task = store.get("TASK-LQGP-20260730-001")
            merged = store._merge_rules(
                task,
                [
                    generated_rule("AI-DUP-IDENTITY", "product", "商品品牌与口味必须正确并与任务一致"),
                    generated_rule("AI-END", "shot_action", "结尾保留整箱8罐商品回收镜头"),
                    generated_rule("AI-CONTINUITY", "editing", "视频不得出现黑屏或冻结"),
                    generated_rule("AI-MIXED-ARTIFACT", "editing", "视频无黑屏花屏和明显重复片段"),
                    generated_rule("AI-COMPLIANCE-1", "subtitle_audio", "强制合规提示必须出现"),
                    generated_rule("AI-COMPLIANCE-2", "subtitle_audio", "未成年人禁止饮酒提示必须出现"),
                ],
            )
            by_id = {rule["id"]: rule for rule in merged}

            self.assertNotIn("AI-DUP-IDENTITY", by_id)
            self.assertNotIn("AI-CONTINUITY", by_id)
            self.assertEqual(by_id["AI-MIXED-ARTIFACT"]["capability"], "visual_artifact_manual")
            self.assertEqual(by_id["AI-MIXED-ARTIFACT"]["detector_key"], "visual_continuity_assist")
            self.assertNotIn("黑屏", by_id["AI-MIXED-ARTIFACT"]["title"])
            self.assertEqual(by_id["AI-END"]["detector_key"], "timeline_frames")
            self.assertFalse(by_id["AI-END"]["auto_decidable"])
            compliance_rules = [rule for rule in merged if rule.get("capability") == "compliance_text"]
            self.assertEqual(len(compliance_rules), 1)
            self.assertEqual(compliance_rules[0]["detector_key"], "windows_ocr")
            self.assertTrue(compliance_rules[0]["auto_decidable"])

    def test_demo_submissions_do_not_pollute_real_duplicate_history(self) -> None:
        with tempfile.TemporaryDirectory() as temp_dir:
            submissions = Path(temp_dir)
            sample = submissions / "sample"
            sample.mkdir()
            (sample / "result.json").write_text(
                json.dumps({"sample_mode": True, "media": {"sha256": "same-digest"}}),
                encoding="utf-8",
            )
            self.assertFalse(_duplicate_found(submissions, "same-digest", "current"))
            real = submissions / "real"
            real.mkdir()
            (real / "result.json").write_text(
                json.dumps({"sample_mode": False, "media": {"sha256": "same-digest"}}),
                encoding="utf-8",
            )
            self.assertTrue(_duplicate_found(submissions, "same-digest", "current"))

    def test_incomplete_deepseek_response_is_rejected(self) -> None:
        client = DeepSeekClient(
            DeepSeekConfig(
                api_key="unit-test-placeholder",
                base_url="https://api.deepseek.com",
                model="deepseek-v4-flash",
                timeout_seconds=10,
            )
        )
        with patch("urllib.request.urlopen", return_value=_FakeHTTPResponse()):
            with self.assertRaises(AIRequestError):
                client.complete_json(system_prompt="输出 JSON", user_prompt="测试", retries=0)

    def test_unreadable_mp4_is_rejected_before_checks_are_generated(self) -> None:
        with tempfile.TemporaryDirectory() as temp_dir:
            root = Path(temp_dir)
            invalid_video = root / "broken.mp4"
            invalid_video.write_bytes(b"not-a-decodable-mp4")
            submissions = root / "submissions"
            submissions.mkdir()
            store = TaskStore(APP_DIR / "data" / "tasks")
            with self.assertRaises(MediaInspectionError):
                run_audit(
                    task_store=store,
                    task_id="TASK-SFXXB-20260730-001",
                    video_path=invalid_video,
                    original_filename="SF-XXB-0001.mp4",
                    employee_id="",
                    employee_name="",
                    version="test",
                    employee_note="invalid media gate",
                    submissions_dir=submissions,
                    ffmpeg_path=APP_DIR / "tools" / "ffmpeg.exe",
                    sample_mode=True,
                )
            self.assertEqual(list(submissions.iterdir()), [])


if __name__ == "__main__":
    unittest.main()
