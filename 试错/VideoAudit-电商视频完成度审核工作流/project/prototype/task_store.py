from __future__ import annotations

import copy
import hashlib
import json
import os
import threading
import uuid
from pathlib import Path
from typing import Any


class TaskNotFoundError(FileNotFoundError):
    pass


class TaskNotReadyError(RuntimeError):
    pass


FIXED_DETECTORS = {
    "FILE-001": "filename_exact",
    "FILE-002": "media_profile",
    "AUDIO-001": "manual_listen",
    "EDIT-001": "silence_segments",
}
RULE_CAPABILITY_POLICY_VERSION = "detector-policy-2026.07.3"

# The model may describe a rule, but it is not allowed to grant itself a local
# capability.  This server-owned registry is the only place that binds a rule
# to executable evidence.  Keeping the mapping here also makes the effective
# rules deterministic when an older saved ruleset is opened after an upgrade.
CAPABILITY_REGISTRY: dict[str, dict[str, Any]] = {
    "filename_exact": {"detector_key": "filename_exact", "evidence_type": "filename", "auto": True},
    "media_profile": {"detector_key": "media_profile", "evidence_type": "metadata", "auto": True},
    "duplicate_sha256": {"detector_key": "duplicate_sha256", "evidence_type": "duplicate_hash", "auto": True},
    "product_reference": {
        "detector_key": "reference_image_similarity",
        "evidence_type": "reference_image_similarity",
        "auto": True,
    },
    "gift_reference": {
        "detector_key": "reference_image_similarity",
        "evidence_type": "reference_image_similarity",
        "auto": True,
    },
    "product_identity": {
        "detector_key": "reference_plus_windows_ocr",
        "evidence_type": "reference_image+ocr_frames",
        "auto": False,
    },
    "product_quantity_spec": {
        "detector_key": "reference_plus_windows_ocr",
        "evidence_type": "reference_image+ocr_frames",
        "auto": False,
    },
    "gift_claim": {
        "detector_key": "reference_plus_windows_ocr",
        "evidence_type": "reference_image+ocr_frames",
        "auto": True,
    },
    "timeline_product_opening": {
        "detector_key": "timeline_frames",
        "evidence_type": "timeline_frames",
        "auto": True,
    },
    "timeline_product_ending": {
        "detector_key": "timeline_frames",
        "evidence_type": "timeline_frames",
        "auto": True,
    },
    "visual_continuity": {
        "detector_key": "visual_continuity",
        "evidence_type": "visual_continuity",
        "auto": True,
    },
    "visual_artifact_manual": {
        "detector_key": "visual_continuity_assist",
        "evidence_type": "manual_visual",
        "auto": False,
    },
    "audio_loudness": {"detector_key": "audio_metrics", "evidence_type": "audio_metrics", "auto": True},
    "silence_segments": {
        "detector_key": "silence_segments",
        "evidence_type": "silence_segments",
        "auto": True,
    },
    "audio_subjective": {"detector_key": "manual_listen", "evidence_type": "manual_listen", "auto": False},
    "compliance_text": {"detector_key": "windows_ocr", "evidence_type": "ocr_frames", "auto": True},
    "subtitle_product_facts": {"detector_key": "windows_ocr", "evidence_type": "ocr_frames", "auto": True},
    "subtitle_layout": {"detector_key": "windows_ocr_layout", "evidence_type": "ocr_layout", "auto": False},
    "manual_visual": {"detector_key": "manual_visual", "evidence_type": "manual_visual", "auto": False},
    "manual_listen": {"detector_key": "manual_listen", "evidence_type": "manual_listen", "auto": False},
    "ocr_unavailable": {"detector_key": "ocr", "evidence_type": "ocr", "auto": False},
    "asr_unavailable": {"detector_key": "asr", "evidence_type": "asr", "auto": False},
    "ocr_asr_unavailable": {"detector_key": "ocr_asr", "evidence_type": "ocr+asr", "auto": False},
}

FIXED_CAPABILITIES = {
    "FILE-001": "filename_exact",
    "FILE-002": "media_profile",
    "AUDIO-001": "audio_subjective",
    "EDIT-001": "silence_segments",
}

# These checks are always emitted by audit_engine as local preflight items, so
# retaining a generated synonym would show the same work twice.
SYNTHETIC_CAPABILITIES = {"duplicate_sha256", "visual_continuity", "audio_loudness"}
SINGLETON_CAPABILITIES = {
    "filename_exact",
    "media_profile",
    "duplicate_sha256",
    "product_reference",
    "gift_reference",
    "product_identity",
    "timeline_product_opening",
    "timeline_product_ending",
    "visual_continuity",
    "visual_artifact_manual",
    "audio_loudness",
    "silence_segments",
    "audio_subjective",
    "compliance_text",
    "subtitle_layout",
}
MAX_ACTIVE_RULES = 16


class _DemoTaskStoreView:
    """Read-only task view that swaps in verified seed rules for demo audits."""

    def __init__(self, task_store: "TaskStore") -> None:
        self._task_store = task_store

    def get(self, task_id: str) -> dict[str, Any]:
        return self._task_store.get_for_demo(task_id)

    def resolve_media(self, task_id: str, relative_path: str) -> Path:
        return self._task_store.resolve_media(task_id, relative_path)


class TaskStore:
    def __init__(self, tasks_dir: Path) -> None:
        self.tasks_dir = tasks_dir.resolve()
        self._locks_guard = threading.Lock()
        self._task_locks: dict[str, threading.Lock] = {}

    def _lock_for(self, task_id: str) -> threading.Lock:
        with self._locks_guard:
            return self._task_locks.setdefault(task_id, threading.Lock())

    def _task_dir(self, task_id: str) -> Path:
        if not task_id or any(ch not in "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_" for ch in task_id):
            raise TaskNotFoundError(task_id)
        task_dir = (self.tasks_dir / task_id).resolve()
        if task_dir.parent != self.tasks_dir or not task_dir.is_dir():
            raise TaskNotFoundError(task_id)
        return task_dir

    @staticmethod
    def _load_json(path: Path) -> dict[str, Any]:
        payload = json.loads(path.read_text(encoding="utf-8"))
        if not isinstance(payload, dict):
            raise ValueError(f"任务文件 {path.name} 顶层必须是 JSON object")
        return payload

    def get(self, task_id: str) -> dict[str, Any]:
        task_dir = self._task_dir(task_id)
        task = self._load_json(task_dir / "task.json")
        # Apply the current detector policy to saved rulesets in memory.  This
        # is a read-only compatibility migration: it fixes stale model-chosen
        # detector labels without silently rewriting the employee's task file.
        task["rules"] = self._merge_rules(task, task.get("rules", []))
        generation = task.get("rule_generation")
        if isinstance(generation, dict):
            generation["detector_policy_version"] = RULE_CAPABILITY_POLICY_VERSION
        reference_media = task.get("reference_media") if isinstance(task.get("reference_media"), dict) else {}
        product_images = reference_media.get("product_images")
        if not isinstance(product_images, list):
            product_images = []
        task["media_urls"] = {
            "product_images": [
                f"/media/task/{task_id}/{Path(item).as_posix()}" for item in product_images
            ],
            "benchmark_video": (
                f"/media/task/{task_id}/benchmark.mp4"
                if reference_media.get("benchmark_video")
                else ""
            ),
        }
        generated_summary = task.get("rule_summary") if isinstance(task.get("rule_summary"), dict) else {}
        task["rule_summary"] = {**generated_summary, **self._summarize_rules(task.get("rules", []))}
        return task

    def list(self) -> list[dict[str, Any]]:
        tasks: list[dict[str, Any]] = []
        if not self.tasks_dir.exists():
            return tasks
        for task_json in sorted(self.tasks_dir.glob("*/task.json")):
            task = self.get(task_json.parent.name)
            product = task.get("product", {})
            tasks.append(
                {
                    "task_id": task["task_id"],
                    "title": f"{product.get('brand', '')}{product.get('name', '')}",
                    "sku": product.get("sku", ""),
                    "quantity": product.get("shooting_quantity", {}).get("value", ""),
                    "gift": product.get("gift", {}).get("name", ""),
                    "expected_filename": task.get("submission", {}).get("expected_filename", ""),
                    "cover_url": (task.get("media_urls", {}).get("product_images") or [None])[0],
                    "rule_summary": task.get("rule_summary", {}),
                    "generation_status": task.get("rule_generation", {}).get("status", "needs_configuration"),
                    "ruleset_version": task.get("rule_generation", {}).get("ruleset_version"),
                    "is_default_demo": task.get("is_default_demo") is True,
                }
            )
        return tasks

    @staticmethod
    def _summarize_rules(rules: list[dict[str, Any]]) -> dict[str, int]:
        return {
            "total": len(rules),
            "auto": sum(1 for rule in rules if rule.get("auto_decidable")),
            "blocker": sum(1 for rule in rules if rule.get("severity") == "blocker"),
        }

    @staticmethod
    def _field_value(value: Any) -> Any:
        if isinstance(value, dict):
            return value.get("value")
        return value

    @staticmethod
    def _field_object(value: Any) -> dict[str, Any]:
        if not isinstance(value, dict):
            return {"value": None, "source_text": None, "confidence": "low"}
        return {
            "value": value.get("value"),
            "source_text": value.get("source_text"),
            "confidence": value.get("confidence", "low"),
        }

    @classmethod
    def _product_from_profile(cls, profile: dict[str, Any]) -> dict[str, Any]:
        """Build a complete product snapshot without inheriting stale fields."""
        brand_fact = cls._field_object(profile.get("brand"))
        name_fact = cls._field_object(profile.get("name"))
        category_fact = cls._field_object(profile.get("category"))
        net_content_fact = cls._field_object(profile.get("net_content"))
        specifications = copy.deepcopy(profile.get("specifications")) if isinstance(profile.get("specifications"), list) else []
        packaging = copy.deepcopy(profile.get("packaging")) if isinstance(profile.get("packaging"), dict) else {
            "form": None,
            "quantity": None,
            "source_text": None,
            "confidence": "low",
        }
        shooting_quantity = (
            copy.deepcopy(profile.get("shooting_quantity"))
            if isinstance(profile.get("shooting_quantity"), dict)
            else {"value": None, "unit": None, "source_text": None, "confidence": "low"}
        )
        gifts = copy.deepcopy(profile.get("gifts")) if isinstance(profile.get("gifts"), list) else []
        disclaimers = (
            copy.deepcopy(profile.get("mandatory_disclaimers"))
            if isinstance(profile.get("mandatory_disclaimers"), list)
            else []
        )

        product: dict[str, Any] = {
            "brand": brand_fact.get("value") or "",
            "name": name_fact.get("value") or "",
            "brand_fact": brand_fact,
            "name_fact": name_fact,
            "category": category_fact,
            "short_description": profile.get("short_description") or "",
            "selling_points": copy.deepcopy(profile.get("selling_points")) if isinstance(profile.get("selling_points"), list) else [],
            "sku": profile.get("sku"),
            "specifications": specifications,
            "net_content": net_content_fact,
            "ingredients": copy.deepcopy(profile.get("ingredients")) if isinstance(profile.get("ingredients"), list) else [],
            "packaging": packaging,
            "shooting_quantity": shooting_quantity,
            "gifts": gifts,
            "canonical_names": copy.deepcopy(profile.get("canonical_names")) if isinstance(profile.get("canonical_names"), list) else [],
            "forbidden_product_names": (
                copy.deepcopy(profile.get("forbidden_names")) if isinstance(profile.get("forbidden_names"), list) else []
            ),
            "mandatory_disclaimers": disclaimers,
            "mandatory_disclaimer": disclaimers[0] if disclaimers else None,
            "usage_or_serving": copy.deepcopy(profile.get("usage_or_serving")) if isinstance(profile.get("usage_or_serving"), list) else [],
            "audience_limits": copy.deepcopy(profile.get("audience_limits")) if isinstance(profile.get("audience_limits"), list) else [],
            "other_facts": copy.deepcopy(profile.get("other_facts")) if isinstance(profile.get("other_facts"), list) else [],
        }
        if specifications:
            first_spec = specifications[0]
            if isinstance(first_spec, dict) and first_spec.get("value"):
                product["unit_spec"] = {
                    "value": f"{first_spec.get('value')}{first_spec.get('unit') or ''}",
                    "source": first_spec.get("source_text"),
                    "confidence": first_spec.get("confidence", "low"),
                }
        if gifts:
            first_gift = gifts[0]
            if isinstance(first_gift, dict):
                product["gift"] = {
                    "name": first_gift.get("name"),
                    "quantity": first_gift.get("quantity"),
                    "must_show_on_screen": first_gift.get("must_show") is True,
                    "must_mention_in_copy_or_voice": first_gift.get("must_mention") is True,
                    "source": first_gift.get("source_text"),
                    "confidence": first_gift.get("confidence", "low"),
                }
        else:
            product["gift"] = {
                "name": None,
                "quantity": None,
                "must_show_on_screen": False,
                "must_mention_in_copy_or_voice": False,
                "source": None,
                "confidence": "low",
            }
        return product

    @staticmethod
    def _baseline_rules(task: dict[str, Any]) -> list[dict[str, Any]]:
        baseline = task.get("baseline_rules")
        if isinstance(baseline, list) and baseline:
            return copy.deepcopy([item for item in baseline if isinstance(item, dict)])
        current = task.get("rules")
        return copy.deepcopy([item for item in current if isinstance(item, dict)]) if isinstance(current, list) else []

    @classmethod
    def _stable_rules(cls, task: dict[str, Any]) -> list[dict[str, Any]]:
        references = task.get("reference_media", {}).get("visual_rule_references", [])
        reference_ids = {
            item.get("rule_id")
            for item in references
            if isinstance(item, dict) and isinstance(item.get("rule_id"), str)
        } if isinstance(references, list) else set()
        stable_ids = set(FIXED_DETECTORS) | reference_ids
        stable_rules: list[dict[str, Any]] = []
        reference_scopes = {
            "PROD-001": {
                "title": "目标商品外观候选需清晰出现",
                "description": "多个跨时段画面需出现与任务参考图相近的商品外观候选",
                "suggestion": "补拍清晰、无遮挡的商品包装镜头；包装文字仍需按任务资料复核。",
            },
            "GIFT-001": {
                "title": "旋转杯外观候选需清晰出现",
                "description": "多个跨时段画面需出现与赠品参考图相近的旋转杯外观候选",
                "suggestion": "补拍清晰、无遮挡的旋转杯特写；赠品数量话术仍需单独复核。",
            },
        }
        for rule in cls._baseline_rules(task):
            rule_id = rule.get("id")
            if rule_id not in stable_ids:
                continue
            locked = copy.deepcopy(rule)
            locked["system_locked"] = True
            capability = (
                "product_reference"
                if rule_id == "PROD-001" and rule_id in reference_ids
                else "gift_reference"
                if rule_id == "GIFT-001" and rule_id in reference_ids
                else FIXED_CAPABILITIES.get(rule_id, "manual_visual")
            )
            detector_spec = CAPABILITY_REGISTRY[capability]
            locked["capability"] = capability
            locked["detector_key"] = detector_spec["detector_key"]
            locked["evidence_type"] = detector_spec["evidence_type"]
            locked["auto_decidable"] = bool(detector_spec["auto"])
            locked["detector_policy_version"] = RULE_CAPABILITY_POLICY_VERSION
            locked.setdefault("group", "product_fact" if rule_id in reference_ids else "common")
            locked.setdefault("title", locked.get("description") or "系统核心审核规则")
            if rule_id in reference_scopes:
                locked.update(reference_scopes[rule_id])
                locked["source"] = "任务参考图 + 本地相似证据边界"
            stable_rules.append(locked)
        missing = stable_ids - {item.get("id") for item in stable_rules}
        if missing:
            raise ValueError(f"任务缺少不可覆盖的核心规则：{', '.join(sorted(missing))}")
        if "PROD-001" in reference_ids:
            stable_rules.append(
                {
                    "id": "PROD-IDENTITY-001",
                    "group": "product_fact",
                    "category": "product",
                    "title": "商品品牌、口味和包装文字需与任务一致",
                    "description": "参考图相似只能证明外观候选出现，品牌、口味和包装文字仍需逐项核对",
                    "severity": "blocker",
                    "evidence_type": "manual_visual",
                    "detector_key": "manual_visual",
                    "auto_decidable": False,
                    "system_locked": True,
                    "capability": "product_identity",
                    "source": "商品基础信息 + 参考图能力边界",
                    "suggestion": "放大复看所有商品镜头，确认品牌、口味和包装文字均与任务资料一致。",
                }
            )
        return stable_rules

    @staticmethod
    def _rule_text(rule: dict[str, Any]) -> str:
        return " ".join(
            str(rule.get(field) or "")
            for field in ("title", "description", "pass_condition", "fail_condition")
        ).casefold()

    @classmethod
    def _infer_capability(cls, rule: dict[str, Any]) -> str:
        """Conservatively infer a server-approved capability from rule intent."""
        rule_id = str(rule.get("id") or "")
        if rule_id in FIXED_CAPABILITIES:
            return FIXED_CAPABILITIES[rule_id]
        if rule_id == "PROD-001":
            return "product_reference"
        if rule_id == "GIFT-001":
            return "gift_reference"
        if rule_id == "PROD-IDENTITY-001":
            return "product_identity"

        text = cls._rule_text(rule)
        category = rule.get("category")
        evidence_type = rule.get("evidence_type")
        detector_key = rule.get("detector_key")

        if any(marker in text for marker in ("9:16", "画面比例", "视频比例", "竖屏比例")):
            return "media_profile"

        if category == "file":
            if "文件名" in text:
                return "filename_exact"
            if any(marker in text for marker in ("mp4", "竖屏", "分辨率", "音轨", "编码")):
                return "media_profile"
            if "重复" in text or "哈希" in text:
                return "duplicate_sha256"

        if any(marker in text for marker in ("黑屏", "冻结")):
            # 花屏和重复镜头 are not detected by the current FFmpeg chain.
            # A mixed rule therefore receives evidence assistance, never a
            # false automatic pass for its unsupported clauses.
            if any(marker in text for marker in ("花屏", "重复片段", "重复无效")):
                return "visual_artifact_manual"
            return "visual_continuity"

        if any(marker in text for marker in ("前3秒", "前 3 秒", "开头", "开场")) and any(
            marker in text for marker in ("商品", "产品", "利益点", "卖点")
        ):
            return "timeline_product_opening"
        if any(marker in text for marker in ("结尾", "末尾", "收尾", "回收镜头")) and any(
            marker in text for marker in ("商品", "产品", "整箱", "包装")
        ):
            return "timeline_product_ending"

        if category == "product":
            if any(marker in text for marker in ("赠品", "旋转杯")):
                if any(marker in text for marker in ("提及", "字幕", "口播", "数量", "送1", "送 1")):
                    return "gift_claim"
                return "gift_reference"
            if any(marker in text for marker in ("品牌", "口味", "包装文字")) and any(
                marker in text for marker in ("正确", "一致", "不得", "必须", "核对")
            ):
                return "product_identity"
            if any(marker in text for marker in ("规格", "数量", "净含量", "罐", "瓶")):
                return "product_quantity_spec"

        if any(marker in text for marker in ("未成年人禁止饮酒", "合规提示", "强制提示", "警示语")):
            return "compliance_text"
        if category == "subtitle_audio" and any(
            marker in text for marker in ("商品名称", "规格", "品牌", "口味", "赠品")
        ):
            return "subtitle_product_facts"
        if category == "subtitle" and any(
            marker in text
            for marker in ("清晰", "可读", "遮挡", "字幕位置", "安全区", "字号", "字幕比例", "字幕大小")
        ):
            return "subtitle_layout"
        if category == "audio" and any(
            marker in text for marker in ("bgm", "口播", "音画同步", "清晰度", "适配")
        ):
            return "audio_subjective"

        fallback = {
            "audio_metrics": "audio_loudness",
            "silence_segments": "silence_segments",
            "manual_visual": "manual_visual",
            "manual_listen": "manual_listen",
            "ocr": "ocr_unavailable",
            "asr": "asr_unavailable",
            "ocr+asr": "ocr_asr_unavailable",
        }
        return fallback.get(evidence_type) or fallback.get(detector_key) or "manual_visual"

    @classmethod
    def _apply_capability_policy(cls, rule: dict[str, Any]) -> dict[str, Any]:
        candidate = copy.deepcopy(rule)
        capability = cls._infer_capability(candidate)
        spec = CAPABILITY_REGISTRY[capability]
        candidate["capability"] = capability
        candidate["detector_key"] = spec["detector_key"]
        candidate["evidence_type"] = spec["evidence_type"]
        candidate["auto_decidable"] = bool(spec["auto"])
        candidate["detector_policy_version"] = RULE_CAPABILITY_POLICY_VERSION

        if capability == "timeline_product_ending" and any(
            marker in cls._rule_text(candidate) for marker in ("整箱", "数量", "8罐", "八罐")
        ):
            # Reference matching can prove a product candidate appears near the
            # end, but it cannot count cans or prove the whole carton identity.
            candidate["auto_decidable"] = False
        if capability == "visual_artifact_manual":
            candidate["title"] = "花屏与明显重复片段需复核"
            candidate["description"] = (
                "黑屏和冻结由本地连续性检测自动处理；当前仅需复核花屏或明显重复无效片段。"
            )
            candidate["partial_evidence_capability"] = "visual_continuity"
        return candidate

    @staticmethod
    def _product_identity_key(product: dict[str, Any]) -> str:
        def scalar(value: Any) -> str:
            if isinstance(value, dict):
                value = value.get("value")
            return "".join(character for character in str(value or "").casefold() if character.isalnum())

        brand = scalar(product.get("brand"))
        name = scalar(product.get("name"))
        if brand and name.startswith(brand):
            name = name[len(brand) :]
        return f"{brand}|{name}" if brand or name else ""

    @classmethod
    def _merge_rules(cls, task: dict[str, Any], generated_rules: list[dict[str, Any]]) -> list[dict[str, Any]]:
        stable_rules = cls._stable_rules(task)
        stable_ids = {item.get("id") for item in stable_rules}
        stable_capabilities = {item.get("capability") for item in stable_rules}
        seen_singletons = set(stable_capabilities)
        candidates: list[dict[str, Any]] = []
        for rule in generated_rules:
            if not isinstance(rule, dict) or rule.get("id") in stable_ids:
                continue
            candidate = cls._apply_capability_policy(rule)
            capability = candidate.get("capability")
            if capability in SYNTHETIC_CAPABILITIES:
                continue
            if capability in SINGLETON_CAPABILITIES and capability in seen_singletons:
                continue
            if capability in SINGLETON_CAPABILITIES:
                seen_singletons.add(capability)
            candidate["system_locked"] = False
            candidates.append(candidate)

        remaining_slots = max(0, MAX_ACTIVE_RULES - len(stable_rules))
        if len(candidates) > remaining_slots:
            severity_rank = {"blocker": 3, "major": 2, "minor": 1}
            group_rank = {"product_fact": 4, "custom": 3, "platform": 2, "common": 1}
            ranked = sorted(
                enumerate(candidates),
                key=lambda pair: (
                    severity_rank.get(pair[1].get("severity"), 0),
                    group_rank.get(pair[1].get("group"), 0),
                    int(pair[1].get("auto_decidable") is True),
                    -pair[0],
                ),
                reverse=True,
            )
            selected_indices = {index for index, _ in ranked[:remaining_slots]}
            candidates = [rule for index, rule in enumerate(candidates) if index in selected_indices]
        return stable_rules + candidates

    @staticmethod
    def _ruleset_version(product: dict[str, Any], platform: dict[str, Any], rules: list[dict[str, Any]]) -> str:
        digest = hashlib.sha256(
            json.dumps(
                {"product": product, "platform": platform, "rules": rules},
                ensure_ascii=False,
                sort_keys=True,
            ).encode("utf-8")
        ).hexdigest()[:16]
        return f"rs-{digest}"

    @staticmethod
    def _atomic_write(path: Path, payload: dict[str, Any]) -> None:
        temporary_path = path.with_name(f"{path.name}.{uuid.uuid4().hex}.tmp")
        try:
            temporary_path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
            os.replace(temporary_path, path)
        finally:
            temporary_path.unlink(missing_ok=True)

    def update_generated_rules(
        self,
        task_id: str,
        *,
        raw_product_text: str,
        generated: dict[str, Any],
    ) -> dict[str, Any]:
        task_dir = self._task_dir(task_id)
        task_path = task_dir / "task.json"
        with self._lock_for(task_id):
            task = self._load_json(task_path)
            task.setdefault("baseline_rules", copy.deepcopy(task.get("rules", [])))
            task.setdefault("baseline_product", copy.deepcopy(task.get("product", {})))
            task.setdefault("baseline_reference_media", copy.deepcopy(task.get("reference_media", {})))

            profile = generated.get("product_profile") if isinstance(generated.get("product_profile"), dict) else {}
            shooting_brief = (
                copy.deepcopy(generated.get("shooting_brief"))
                if isinstance(generated.get("shooting_brief"), dict)
                else {}
            )
            generated_rules = generated.get("rules") if isinstance(generated.get("rules"), list) else []
            platform_config = (
                copy.deepcopy(generated.get("platform_config"))
                if isinstance(generated.get("platform_config"), dict)
                else {}
            )
            generation_meta = (
                copy.deepcopy(generated.get("generation_meta"))
                if isinstance(generated.get("generation_meta"), dict)
                else {}
            )
            status = generation_meta.get("status")
            if status not in {"needs_input", "needs_confirmation", "ready"}:
                raise ValueError("规则生成状态不受支持")
            generation_meta["detector_policy_version"] = RULE_CAPABILITY_POLICY_VERSION
            product_snapshot = self._product_from_profile(profile)
            if status == "ready":
                baseline_product = task.get("baseline_product") if isinstance(task.get("baseline_product"), dict) else {}
                baseline_reference_media = (
                    task.get("baseline_reference_media")
                    if isinstance(task.get("baseline_reference_media"), dict)
                    else {}
                )
                reference_matches_product = bool(
                    self._product_identity_key(product_snapshot)
                    and self._product_identity_key(product_snapshot) == self._product_identity_key(baseline_product)
                )
                task["reference_media"] = copy.deepcopy(baseline_reference_media)
                if reference_matches_product:
                    task["reference_media_state"] = {
                        "active": True,
                        "reason": "任务商品与项目参考素材一致",
                    }
                else:
                    task["reference_media"]["product_images"] = []
                    task["reference_media"]["visual_rule_references"] = []
                    task["reference_media"]["benchmark_video"] = None
                    task["reference_media_state"] = {
                        "active": False,
                        "reason": "商品已变更且未上传对应参考图，已停用旧商品的视觉比对",
                    }
            merged_rules = self._merge_rules(task, generated_rules)
            if status == "ready":
                ruleset_version = self._ruleset_version(product_snapshot, platform_config, merged_rules)
                generation_meta["ruleset_version"] = ruleset_version
                generated.setdefault("generation_meta", {})["ruleset_version"] = ruleset_version

            source_input = {"raw_product_text": raw_product_text, "character_count": len(raw_product_text)}
            task["schema_version"] = "2.1"
            task["rule_generation"] = generation_meta
            task["unresolved_fields"] = copy.deepcopy(generated.get("unresolved_fields", []))
            task["conflicts"] = copy.deepcopy(generated.get("conflicts", []))
            if status == "ready":
                task["source_input"] = source_input
                task["product"] = product_snapshot
                task["product_profile"] = copy.deepcopy(profile)
                task["shooting_brief"] = shooting_brief
                expected_filename = shooting_brief.get("expected_filename")
                if isinstance(expected_filename, str) and expected_filename.strip():
                    task.setdefault("submission", {})["expected_filename"] = expected_filename.strip()
                task["platform_config"] = platform_config
                task["rule_summary"] = copy.deepcopy(generated.get("rule_summary", {}))
                task["rules"] = merged_rules
                task.pop("rule_generation_draft", None)
            else:
                task["rule_generation_draft"] = {
                    "source_input": source_input,
                    "product_profile": copy.deepcopy(profile),
                    "shooting_brief": shooting_brief,
                    "platform_config": platform_config,
                    "rule_summary": copy.deepcopy(generated.get("rule_summary", {})),
                    "rules": copy.deepcopy(generated_rules),
                    "unresolved_fields": copy.deepcopy(generated.get("unresolved_fields", [])),
                    "conflicts": copy.deepcopy(generated.get("conflicts", [])),
                    "generation_meta": generation_meta,
                }
            self._atomic_write(task_path, task)
        return self.get(task_id)

    def require_ready(self, task_id: str) -> dict[str, Any]:
        task = self.get(task_id)
        generation = task.get("rule_generation") if isinstance(task.get("rule_generation"), dict) else {}
        if generation.get("status") != "ready" or not generation.get("ruleset_version"):
            raise TaskNotReadyError("当前任务规则尚未完成确认，不能审核真实上传视频")
        return task

    def get_for_demo(self, task_id: str) -> dict[str, Any]:
        task = self.get(task_id)
        generation = task.get("rule_generation") if isinstance(task.get("rule_generation"), dict) else {}
        if generation.get("status") == "ready" and generation.get("ruleset_version"):
            task["demo_rule_source"] = "active_ruleset"
            return task
        baseline_rules = task.get("baseline_rules")
        baseline_product = task.get("baseline_product")
        if isinstance(baseline_rules, list) and baseline_rules:
            task["rules"] = self._merge_rules(task, baseline_rules)
        if isinstance(baseline_product, dict) and baseline_product:
            task["product"] = copy.deepcopy(baseline_product)
        task["demo_rule_source"] = "verified_seed_fallback"
        return task

    def demo_view(self) -> _DemoTaskStoreView:
        return _DemoTaskStoreView(self)

    def demo_video(self, task_id: str) -> Path:
        path = self._task_dir(task_id) / "demo_submission.mp4"
        if not path.is_file():
            raise TaskNotFoundError(f"No demo video for {task_id}")
        return path

    def resolve_media(self, task_id: str, relative_path: str) -> Path:
        task_dir = self._task_dir(task_id)
        candidate = (task_dir / relative_path).resolve()
        if task_dir not in candidate.parents or not candidate.is_file():
            raise TaskNotFoundError(relative_path)
        return candidate
