from __future__ import annotations

import hashlib
import json
import math
import re
import shutil
import subprocess
import unicodedata
from datetime import datetime
from difflib import SequenceMatcher
from pathlib import Path
from typing import Any

from PIL import Image

from task_store import TaskStore
from visual_evidence import compare_reference_to_frames, select_diverse_frames, summarize_frame_quality
from windows_ocr import recognize_images


CATEGORY_LABELS = {
    "file": "文件与规格",
    "product": "商品与赠品",
    "subtitle_audio": "字幕与口播",
    "shot_action": "画面与镜头",
    "subtitle": "字幕与文字",
    "audio": "声音与口播",
    "editing": "剪辑与节奏",
}

OCR_MAX_FRAMES = 32
OCR_MIN_STABLE_FRAMES = 2
OCR_MIN_SPREAD_SECONDS = 0.35
OCR_POSITIVE_LONG_TEXT_SIMILARITY = 0.78
OCR_LAYOUT_UPPER_REGION_MAX_CENTER = 0.55
OCR_LAYOUT_CANDIDATE_LINE_WIDTH_MIN = 0.24
OCR_LAYOUT_CANDIDATE_LINE_HEIGHT_MIN = 0.025
OCR_LAYOUT_EXTREME_TOP_MAX = 0.08
OCR_LAYOUT_EXTREME_WIDTH_MIN = 0.68
OCR_LAYOUT_EXTREME_HEIGHT_MIN = 0.28
OCR_LAYOUT_MIN_FAIL_FRAMES = 3
OCR_LAYOUT_MIN_FAIL_RATIO = 0.25
OCR_LAYOUT_MIN_FAIL_SPREAD_SECONDS = 1.0


class MediaInspectionError(ValueError):
    """Raised when an uploaded file cannot produce a trustworthy video stream."""

def _no_window_kwargs() -> dict[str, Any]:
    if hasattr(subprocess, "CREATE_NO_WINDOW"):
        return {"creationflags": subprocess.CREATE_NO_WINDOW}
    return {}


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as file_obj:
        for chunk in iter(lambda: file_obj.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def inspect_media(video_path: Path, ffmpeg_path: Path) -> dict[str, Any]:
    metadata: dict[str, Any] = {
        "duration_seconds": None,
        "width": None,
        "height": None,
        "video_codec": None,
        "audio_codec": None,
        "audio_present": False,
        "inspection_ok": False,
    }
    if not ffmpeg_path.is_file():
        metadata["inspection_error"] = "本地视频分析组件缺失"
        return metadata

    completed = subprocess.run(
        [str(ffmpeg_path), "-hide_banner", "-i", str(video_path)],
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        **_no_window_kwargs(),
    )
    output = f"{completed.stdout}\n{completed.stderr}"
    duration_match = re.search(r"Duration:\s*(\d{2}):(\d{2}):(\d{2}(?:\.\d+)?)", output)
    if duration_match:
        hours, minutes, seconds = duration_match.groups()
        metadata["duration_seconds"] = round(int(hours) * 3600 + int(minutes) * 60 + float(seconds), 2)

    video_line = next((line for line in output.splitlines() if "Video:" in line), "")
    audio_line = next((line for line in output.splitlines() if "Audio:" in line), "")
    video_codec = re.search(r"Video:\s*([^,\s]+)", video_line)
    audio_codec = re.search(r"Audio:\s*([^,\s]+)", audio_line)
    size_match = re.search(r"(?<!\d)(\d{2,5})x(\d{2,5})(?!\d)", video_line)
    if video_codec:
        metadata["video_codec"] = video_codec.group(1)
    if audio_codec:
        metadata["audio_codec"] = audio_codec.group(1)
        metadata["audio_present"] = True
    if size_match:
        metadata["width"] = int(size_match.group(1))
        metadata["height"] = int(size_match.group(2))
    metadata["inspection_ok"] = bool(video_codec and size_match and duration_match)
    if not metadata["inspection_ok"]:
        metadata["inspection_error"] = "无法完整读取视频流信息"
    return metadata


def extract_frames(
    video_path: Path,
    output_dir: Path,
    ffmpeg_path: Path,
    duration_seconds: float | None,
    scene_changes: list[float] | None = None,
) -> list[Path]:
    """Extract an explainable, event-aware evidence set instead of a fixed 12 frames.

    Candidate frames are sampled densely enough to catch short appearances.  The
    final evidence set guarantees opening/ending coverage, then prioritises scene
    changes and visual diversity.  Keeping at most 32-40 JPEGs bounds local CPU,
    disk and browser costs for long uploads.
    """
    output_dir.mkdir(parents=True, exist_ok=True)
    if not ffmpeg_path.is_file():
        return []
    candidate_dir = output_dir / "candidates"
    candidate_dir.mkdir(parents=True, exist_ok=True)
    duration = max(0.1, float(duration_seconds or 30.0))
    if duration <= 60:
        sampling_fps = 2.0
    elif duration <= 180:
        sampling_fps = 1.0
    else:
        sampling_fps = max(0.2, min(1.0, 180.0 / duration))
    candidate_limit = 180
    pattern = candidate_dir / "candidate_%04d.jpg"
    command = [
        str(ffmpeg_path),
        "-y",
        "-hide_banner",
        "-loglevel",
        "error",
        "-i",
        str(video_path),
        "-vf",
        f"fps={sampling_fps:.6f},scale=480:-2",
        "-frames:v",
        str(candidate_limit),
        "-q:v",
        "3",
        str(pattern),
    ]
    subprocess.run(command, capture_output=True, **_no_window_kwargs())
    candidates = sorted(candidate_dir.glob("candidate_*.jpg"))
    if not candidates:
        return []

    timestamps = [min(duration, index / sampling_fps) for index in range(len(candidates))]

    def nearest_index(target: float) -> int:
        return min(range(len(timestamps)), key=lambda index: abs(timestamps[index] - target))

    # The first three seconds are where e-commerce videos normally establish
    # the product.  The ending window catches product return shots/disclaimers.
    opening_targets = [step / 2 for step in range(0, int(min(3.0, duration) * 2) + 1)]
    ending_start = max(0.0, duration - 4.0)
    ending_targets = [ending_start + step for step in range(0, int(duration - ending_start) + 1)]
    boundary_indices = list(dict.fromkeys(nearest_index(value) for value in opening_targets + ending_targets))

    scene_indices: list[int] = []
    for event_time in scene_changes or []:
        if not isinstance(event_time, (int, float)) or event_time < 0 or event_time > duration:
            continue
        # Include the closest frame and its neighbours where available.  The
        # budget selector below spreads these event frames across the timeline.
        centre = nearest_index(float(event_time))
        for index in (centre - 1, centre, centre + 1):
            if 0 <= index < len(candidates) and index not in scene_indices:
                scene_indices.append(index)
    scene_indices.sort()

    max_frames = min(40, max(32, math.ceil(duration / 4)))
    selected_indices = list(boundary_indices)
    scene_capacity = max(0, max_frames - len(selected_indices))
    if len(scene_indices) > scene_capacity > 0:
        # Evenly retain event frames instead of favouring only the start.
        if scene_capacity == 1:
            positions = [len(scene_indices) // 2]
        else:
            positions = [
                round(position * (len(scene_indices) - 1) / (scene_capacity - 1))
                for position in range(scene_capacity)
            ]
        scene_indices = [scene_indices[position] for position in dict.fromkeys(positions)]
    for index in scene_indices[:scene_capacity]:
        if index not in selected_indices:
            selected_indices.append(index)

    remaining_capacity = max(0, max_frames - len(selected_indices))
    remaining = [path for index, path in enumerate(candidates) if index not in selected_indices]
    for path in select_diverse_frames(remaining, max_frames=remaining_capacity):
        index = candidates.index(path)
        if index not in selected_indices:
            selected_indices.append(index)
    selected_indices = sorted(selected_indices[:max_frames])

    output_paths: list[Path] = []
    for index in selected_indices:
        source = candidates[index]
        timestamp_ms = round(timestamps[index] * 1000)
        destination = output_dir / f"frame_{timestamp_ms:07d}ms.jpg"
        shutil.copy2(source, destination)
        output_paths.append(destination)

    sampling_payload = {
        "strategy": "dense_candidates+opening_ending+scene_events+visual_diversity",
        "candidate_fps": round(sampling_fps, 3),
        "candidate_count": len(candidates),
        "candidate_limit": candidate_limit,
        "selected_count": len(output_paths),
        "selected_limit": max_frames,
        "opening_dense_count": len({nearest_index(value) for value in opening_targets}),
        "ending_count": len({nearest_index(value) for value in ending_targets}),
        "scene_event_count": len(scene_changes or []),
        "scene_candidate_count": len(scene_indices),
        "selected_timestamps_seconds": [round(timestamps[index], 3) for index in selected_indices],
    }
    (output_dir / "sampling.json").write_text(
        json.dumps(sampling_payload, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    return output_paths


def analyze_audio_metrics(video_path: Path, ffmpeg_path: Path) -> dict[str, Any]:
    """Measure programme loudness and true peak using the EBU R128 model.

    A sample peak of exactly 0 dBFS does not by itself prove audible clipping.
    ``loudnorm`` performs oversampled true-peak analysis, so hard clipping risk
    is only raised above 0 dBTP.  A separate -1 dBTP headroom warning remains
    available to the UI without turning it into a fabricated hard failure.
    """
    if not ffmpeg_path.is_file():
        return {"available": False}
    completed = subprocess.run(
        [
            str(ffmpeg_path),
            "-hide_banner",
            "-i",
            str(video_path),
            "-af",
            "loudnorm=I=-16:LRA=11:TP=-1.5:print_format=json",
            "-f",
            "null",
            "-",
        ],
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        **_no_window_kwargs(),
    )
    output = f"{completed.stdout}\n{completed.stderr}"
    payload_matches = re.findall(r"\{\s*\"input_i\"[\s\S]*?\}", output)
    if not payload_matches:
        return {"available": False, "analysis_error": "未取得 EBU R128 响度数据"}
    try:
        payload = json.loads(payload_matches[-1])
        integrated_loudness = float(payload["input_i"])
        true_peak = float(payload["input_tp"])
        loudness_range = float(payload["input_lra"])
        threshold = float(payload["input_thresh"])
    except (KeyError, TypeError, ValueError, json.JSONDecodeError):
        return {"available": False, "analysis_error": "EBU R128 响度数据格式异常"}
    if not all(math.isfinite(value) for value in (integrated_loudness, true_peak, loudness_range, threshold)):
        return {"available": False, "analysis_error": "音轨过短或无有效响度"}

    too_quiet = integrated_loudness < -30.0
    too_loud = integrated_loudness > -8.0
    clipping_risk = true_peak > 0.0
    headroom_warning = true_peak > -1.0
    return {
        "available": True,
        "metric_standard": "EBU R128",
        "method": "FFmpeg loudnorm true-peak analysis",
        "integrated_loudness_lufs": round(integrated_loudness, 2),
        "true_peak_dbtp": round(true_peak, 2),
        "loudness_range_lu": round(loudness_range, 2),
        "measurement_threshold_lufs": round(threshold, 2),
        "too_quiet": too_quiet,
        "too_loud": too_loud,
        "clipping_risk": clipping_risk,
        "headroom_warning": headroom_warning,
        "thresholds": {
            "too_quiet_below_lufs": -30.0,
            "too_loud_above_lufs": -8.0,
            "technical_peak_warning_above_dbtp": 0.0,
            "hard_fail_peak_above_dbtp": 3.0,
            "benchmark_margin_dbtp": 1.0,
            "headroom_warning_above_dbtp": -1.0,
        },
    }


def _audio_metrics_failed(metrics: dict[str, Any], benchmark: dict[str, Any] | None = None) -> bool:
    """Only hard-fail objective audio outliers, not every positive true peak.

    A positive reconstructed true peak is useful technical evidence, but the
    supplied benchmark videos can exhibit the same signal.  Treat it as a hard
    failure only when it is extreme (>3 dBTP) and, when a benchmark is
    available, at least 1 dB worse than that benchmark.
    """
    if metrics.get("too_quiet") or metrics.get("too_loud"):
        return True
    try:
        true_peak = float(metrics.get("true_peak_dbtp"))
    except (TypeError, ValueError):
        return False
    if true_peak <= 3.0:
        return False
    if benchmark and benchmark.get("available"):
        try:
            benchmark_peak = float(benchmark.get("true_peak_dbtp"))
        except (TypeError, ValueError):
            benchmark_peak = None
        if benchmark_peak is not None and true_peak <= benchmark_peak + 1.0:
            return False
    return True


def _audio_metric_evidence(metrics: dict[str, Any], benchmark: dict[str, Any] | None = None) -> str:
    if not metrics.get("available"):
        return str(metrics.get("analysis_error") or "未取得有效响度数据")
    integrated = metrics.get("integrated_loudness_lufs")
    true_peak = metrics.get("true_peak_dbtp")
    loudness_range = metrics.get("loudness_range_lu")
    hard_failed = _audio_metrics_failed(metrics, benchmark)
    benchmark_peak = benchmark.get("true_peak_dbtp") if benchmark and benchmark.get("available") else None
    if metrics.get("too_loud"):
        conclusion = "节目综合响度偏高。"
    elif metrics.get("too_quiet"):
        conclusion = "节目综合响度明显偏低。"
    elif hard_failed:
        comparison = f"，对标视频为 {benchmark_peak} dBTP" if benchmark_peak is not None else ""
        conclusion = f"真峰值超过项目硬失败阈值 3 dBTP{comparison}。"
    elif metrics.get("clipping_risk"):
        comparison = f"；对标视频为 {benchmark_peak} dBTP" if benchmark_peak is not None else ""
        conclusion = f"真峰值超过 0 dBTP{comparison}，记录为技术提示，不单独判失败。"
    elif metrics.get("headroom_warning"):
        conclusion = "未达到硬削波阈值，但真峰值余量低于 1 dB。"
    else:
        conclusion = "未发现明显过轻、过响或真峰值削波风险。"
    return f"综合响度 {integrated} LUFS，真峰值 {true_peak} dBTP，响度范围 {loudness_range} LU；{conclusion}"


def detect_silence(video_path: Path, ffmpeg_path: Path) -> list[dict[str, float]]:
    if not ffmpeg_path.is_file():
        return []
    completed = subprocess.run(
        [
            str(ffmpeg_path),
            "-hide_banner",
            "-i",
            str(video_path),
            "-af",
            "silencedetect=noise=-40dB:d=1.2",
            "-f",
            "null",
            "-",
        ],
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        **_no_window_kwargs(),
    )
    output = f"{completed.stdout}\n{completed.stderr}"
    starts = [float(value) for value in re.findall(r"silence_start:\s*([\d.]+)", output)]
    ends = [float(value) for value in re.findall(r"silence_end:\s*([\d.]+)", output)]
    segments: list[dict[str, float]] = []
    for index, start in enumerate(starts):
        if index >= len(ends):
            break
        end = ends[index]
        segments.append({"start": round(start, 2), "end": round(end, 2), "duration": round(end - start, 2)})
    return segments


def analyze_visual_continuity(video_path: Path, ffmpeg_path: Path) -> dict[str, Any]:
    """Collect objective black/freeze/cut evidence without judging subjective pacing."""
    if not ffmpeg_path.is_file():
        return {"available": False, "black_segments": [], "freeze_segments": [], "scene_changes": []}
    completed = subprocess.run(
        [
            str(ffmpeg_path),
            "-hide_banner",
            "-i",
            str(video_path),
            "-vf",
            "blackdetect=d=0.5:pix_th=0.10,freezedetect=n=-50dB:d=2,scdet=t=12",
            "-an",
            "-f",
            "null",
            "-",
        ],
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        **_no_window_kwargs(),
    )
    output = f"{completed.stdout}\n{completed.stderr}"

    black_segments: list[dict[str, float]] = []
    for match in re.finditer(
        r"black_start:(?P<start>[\d.]+)\s+black_end:(?P<end>[\d.]+)\s+black_duration:(?P<duration>[\d.]+)",
        output,
    ):
        black_segments.append({key: round(float(value), 2) for key, value in match.groupdict().items()})

    freeze_starts = [float(value) for value in re.findall(r"freeze_start:\s*([\d.]+)", output)]
    freeze_ends = [float(value) for value in re.findall(r"freeze_end:\s*([\d.]+)", output)]
    freeze_durations = [float(value) for value in re.findall(r"freeze_duration:\s*([\d.]+)", output)]
    freeze_segments = [
        {"start": round(start, 2), "end": round(freeze_ends[index], 2), "duration": round(freeze_durations[index], 2)}
        for index, start in enumerate(freeze_starts)
        if index < len(freeze_ends) and index < len(freeze_durations)
    ]
    scene_changes = [
        round(float(value), 2)
        for value in re.findall(r"lavfi\.scd\.time:\s*([\d.]+)", output)
    ]
    return {
        "available": completed.returncode == 0,
        "black_segments": black_segments,
        "freeze_segments": freeze_segments,
        "scene_changes": scene_changes,
        "scene_change_count": len(scene_changes),
        "method": "FFmpeg blackdetect、freezedetect 与 scdet",
    }


def analyze_visual_references(
    task_store: TaskStore,
    task_id: str,
    task: dict[str, Any],
    frame_paths: list[Path],
) -> dict[str, dict[str, Any]]:
    analyses: dict[str, dict[str, Any]] = {}
    references = task.get("reference_media", {}).get("visual_rule_references", [])
    if not isinstance(references, list):
        return analyses
    for reference in references:
        if not isinstance(reference, dict) or not reference.get("rule_id") or not reference.get("path"):
            continue
        try:
            reference_path = task_store.resolve_media(task_id, reference["path"])
        except Exception:
            continue
        pass_threshold = float(reference.get("pass_threshold", 0.82))
        analysis = compare_reference_to_frames(
            reference_path,
            frame_paths,
            reference_focus_box=reference.get("focus_box"),
            pass_threshold=pass_threshold,
        )
        analysis["label"] = reference.get("label") or reference["rule_id"]
        analysis["pass_threshold"] = pass_threshold
        analyses[reference["rule_id"]] = analysis
    return analyses


def _normalize_ocr_text(value: Any) -> str:
    text = unicodedata.normalize("NFKC", str(value or "")).casefold()
    return "".join(character for character in text if character.isalnum())


def _best_ocr_window_similarity(text: str, phrase: str) -> float:
    if not text or not phrase:
        return 0.0
    if phrase in text:
        return 1.0
    minimum_width = max(1, len(phrase) - 2)
    maximum_width = min(len(text), len(phrase) + 2)
    best = 0.0
    for width in range(minimum_width, maximum_width + 1):
        for start in range(0, len(text) - width + 1):
            score = SequenceMatcher(None, phrase, text[start : start + width]).ratio()
            if score > best:
                best = score
    return round(best, 3)


def _frame_timestamp_seconds(path: Path) -> float | None:
    millisecond_match = re.search(r"frame_(\d+)ms", path.stem)
    second_match = re.search(r"frame_(\d+)s", path.stem)
    if millisecond_match:
        return round(int(millisecond_match.group(1)) / 1000.0, 3)
    if second_match:
        return float(second_match.group(1))
    return None


def _ocr_upper_layout_metrics(path: Path, lines: Any) -> dict[str, float] | None:
    """Return a normalized union box for OCR words in the upper 55% of a frame.

    This deliberately measures only geometry. It does not try to distinguish
    packaging copy from captions and therefore can only support an extreme
    layout failure, never an automatic pass.
    """

    if not isinstance(lines, list) or not path.is_file():
        return None
    try:
        with Image.open(path) as image:
            image_width, image_height = image.size
    except (OSError, ValueError):
        return None
    if image_width <= 0 or image_height <= 0:
        return None

    boxes: list[tuple[float, float, float, float]] = []
    for line in lines:
        if not isinstance(line, dict):
            continue
        line_boxes: list[tuple[float, float, float, float]] = []
        for word in line.get("words") or []:
            if not isinstance(word, dict) or not isinstance(word.get("rect"), dict):
                continue
            rect = word["rect"]
            try:
                left = float(rect.get("x", 0))
                top = float(rect.get("y", 0))
                width = float(rect.get("width", 0))
                height = float(rect.get("height", 0))
            except (TypeError, ValueError):
                continue
            if width <= 0 or height <= 0:
                continue
            right = min(float(image_width), max(0.0, left + width))
            bottom = min(float(image_height), max(0.0, top + height))
            left = min(float(image_width), max(0.0, left))
            top = min(float(image_height), max(0.0, top))
            if right <= left or bottom <= top:
                continue
            line_boxes.append((left, top, right, bottom))

        if not line_boxes:
            continue
        line_left = min(box[0] for box in line_boxes)
        line_top = min(box[1] for box in line_boxes)
        line_right = max(box[2] for box in line_boxes)
        line_bottom = max(box[3] for box in line_boxes)
        line_width_ratio = (line_right - line_left) / image_width
        line_height_ratio = (line_bottom - line_top) / image_height
        if (line_top + line_bottom) / 2 > image_height * OCR_LAYOUT_UPPER_REGION_MAX_CENTER:
            continue
        if (
            line_width_ratio < OCR_LAYOUT_CANDIDATE_LINE_WIDTH_MIN
            or line_height_ratio < OCR_LAYOUT_CANDIDATE_LINE_HEIGHT_MIN
        ):
            continue
        boxes.append((line_left, line_top, line_right, line_bottom))

    if not boxes:
        return None
    left = min(box[0] for box in boxes)
    top = min(box[1] for box in boxes)
    right = max(box[2] for box in boxes)
    bottom = max(box[3] for box in boxes)
    return {
        "left": round(left / image_width, 3),
        "top": round(top / image_height, 3),
        "width": round((right - left) / image_width, 3),
        "height": round((bottom - top) / image_height, 3),
    }


def _summarize_ocr_layout(items: list[dict[str, Any]]) -> dict[str, Any]:
    measured = [item for item in items if isinstance(item.get("layout"), dict)]
    extreme: list[dict[str, Any]] = []
    for item in measured:
        layout = item["layout"]
        if (
            float(layout.get("top", 1)) <= OCR_LAYOUT_EXTREME_TOP_MAX
            and float(layout.get("width", 0)) >= OCR_LAYOUT_EXTREME_WIDTH_MIN
            and float(layout.get("height", 0)) >= OCR_LAYOUT_EXTREME_HEIGHT_MIN
        ):
            extreme.append(item)

    timestamps = sorted(
        {
            float(item["timestamp_seconds"])
            for item in extreme
            if isinstance(item.get("timestamp_seconds"), (int, float))
        }
    )
    temporal_spread = timestamps[-1] - timestamps[0] if len(timestamps) >= 2 else 0.0
    extreme_ratio = len(extreme) / max(1, len(measured))
    failed = bool(
        len(extreme) >= OCR_LAYOUT_MIN_FAIL_FRAMES
        and temporal_spread >= OCR_LAYOUT_MIN_FAIL_SPREAD_SECONDS
        and extreme_ratio >= OCR_LAYOUT_MIN_FAIL_RATIO
    )
    return {
        "available": bool(measured),
        "status": "fail" if failed else "review",
        "measured_frames": len(measured),
        "extreme_frame_count": len(extreme),
        "extreme_ratio": round(extreme_ratio, 3),
        "temporal_spread_seconds": round(temporal_spread, 3),
        "thresholds": {
            "top_max": OCR_LAYOUT_EXTREME_TOP_MAX,
            "width_min": OCR_LAYOUT_EXTREME_WIDTH_MIN,
            "height_min": OCR_LAYOUT_EXTREME_HEIGHT_MIN,
            "minimum_frames": OCR_LAYOUT_MIN_FAIL_FRAMES,
            "minimum_ratio": OCR_LAYOUT_MIN_FAIL_RATIO,
            "minimum_spread_seconds": OCR_LAYOUT_MIN_FAIL_SPREAD_SECONDS,
            "candidate_line_width_min": OCR_LAYOUT_CANDIDATE_LINE_WIDTH_MIN,
            "candidate_line_height_min": OCR_LAYOUT_CANDIDATE_LINE_HEIGHT_MIN,
        },
        "examples": [
            {
                "frame": item.get("frame"),
                "timestamp_seconds": item.get("timestamp_seconds"),
                **item["layout"],
            }
            for item in extreme[:6]
        ],
    }


def _number_variants(value: Any) -> list[str]:
    text = str(value or "").strip()
    if not text:
        return []
    chinese_digits = {
        "0": "零",
        "1": "一",
        "2": "二",
        "3": "三",
        "4": "四",
        "5": "五",
        "6": "六",
        "7": "七",
        "8": "八",
        "9": "九",
        "10": "十",
    }
    variants = [text]
    if text in chinese_digits:
        variants.append(chinese_digits[text])
    return variants


def _ocr_fact_terms(task: dict[str, Any]) -> dict[str, list[str]]:
    product = task.get("product") if isinstance(task.get("product"), dict) else {}
    raw_terms: dict[str, list[str]] = {
        "brand": [],
        "product_name": [],
        "taste": [],
        "spec": [],
        "quantity": [],
        "gift": [],
        "gift_offer": [],
        "disclaimer": [],
        "forbidden": [],
    }

    def add(key: str, *values: Any) -> None:
        for value in values:
            if isinstance(value, str) and value.strip():
                raw_terms[key].append(value.strip())

    brand = str(product.get("brand") or "").strip()
    name = str(product.get("name") or "").strip()
    add("brand", brand)
    add("product_name", name)
    for canonical_name in product.get("canonical_names", []):
        add("product_name", canonical_name)
    if "百香果" in name:
        add("taste", "百香果味", "百香果")

    unit_spec = product.get("unit_spec")
    if isinstance(unit_spec, dict):
        add("spec", unit_spec.get("value"))
    else:
        add("spec", unit_spec)
    net_content = product.get("net_content")
    if isinstance(net_content, dict):
        add("spec", net_content.get("value"))
    else:
        add("spec", net_content)
    for specification in product.get("specifications", []):
        if not isinstance(specification, dict):
            continue
        value = str(specification.get("value") or "").strip()
        unit = str(specification.get("unit") or "").strip()
        add("spec", f"{value}{unit}" if value else "")

    shooting_quantity = product.get("shooting_quantity")
    quantity_value = ""
    quantity_unit = "罐"
    if isinstance(shooting_quantity, dict):
        quantity_value = str(shooting_quantity.get("value") or "").strip()
        quantity_unit = str(shooting_quantity.get("unit") or quantity_unit).strip()
    elif shooting_quantity:
        quantity_value = str(shooting_quantity).strip()
    quantity_terms: list[str] = []
    for quantity_variant in _number_variants(quantity_value):
        quantity_terms.extend((f"{quantity_variant}{quantity_unit}", f"一箱{quantity_variant}{quantity_unit}"))
    for term in quantity_terms:
        add("quantity", term)

    gift = product.get("gift") if isinstance(product.get("gift"), dict) else {}
    gift_names: list[str] = []
    if gift.get("name"):
        gift_names.append(str(gift["name"]))
    for gift_item in product.get("gifts", []):
        if isinstance(gift_item, dict) and gift_item.get("name"):
            gift_names.append(str(gift_item["name"]))
    for gift_name in gift_names:
        add("gift", gift_name)
        if "旋转杯" in gift_name:
            add("gift", "旋转杯", "发光旋转杯")

    gift_quantity = str(gift.get("quantity") or "1").strip()
    gift_quantity_terms: list[str] = []
    for gift_quantity_variant in _number_variants(gift_quantity):
        gift_quantity_terms.extend((f"{gift_quantity_variant}个旋转杯", f"送{gift_quantity_variant}个旋转杯"))
    for gift_term in gift_quantity_terms:
        add("gift_offer", gift_term)
    for quantity_term in quantity_terms:
        for gift_term in gift_quantity_terms:
            add("gift_offer", f"{quantity_term}{gift_term}")
            if not quantity_term.startswith("一箱"):
                add("gift_offer", f"一箱{quantity_term}{gift_term}")

    add("disclaimer", product.get("mandatory_disclaimer"))
    for disclaimer in product.get("mandatory_disclaimers", []):
        add("disclaimer", disclaimer)
    for disclaimer in product.get("audience_limits", []):
        add("disclaimer", disclaimer)
    for forbidden_name in product.get("forbidden_product_names", []):
        add("forbidden", forbidden_name)
    for forbidden_name in product.get("forbidden_names", []):
        add("forbidden", forbidden_name)

    normalized: dict[str, list[str]] = {}
    for key, values in raw_terms.items():
        normalized[key] = sorted(
            {term for value in values if (term := _normalize_ocr_text(value))},
            key=lambda term: (-len(term), term),
        )
    return normalized


def analyze_frame_ocr(frame_paths: list[Path], task: dict[str, Any]) -> dict[str, Any]:
    """Run one batched Windows OCR pass and require repeated-frame evidence.

    OCR absence is never treated as a rule failure.  A fact becomes stable only
    when an exact normalized phrase is seen in at least two distinct frames
    with temporal separation, which limits one-frame OCR hallucinations.
    """

    if len(frame_paths) <= OCR_MAX_FRAMES:
        selected_paths = list(frame_paths)
    else:
        last_index = len(frame_paths) - 1
        selected_indices = sorted(
            {round(position * last_index / (OCR_MAX_FRAMES - 1)) for position in range(OCR_MAX_FRAMES)}
        )
        selected_paths = [frame_paths[index] for index in selected_indices]

    response = recognize_images(selected_paths, timeout_seconds=45)
    analysis: dict[str, Any] = {
        "available": bool(response.get("available")),
        "engine": response.get("engine") or "Windows.Media.Ocr",
        "language": response.get("language") or "zh-Hans-CN",
        "elapsed_ms": response.get("elapsed_ms", 0),
        "requested_frames": len(selected_paths),
        "recognized_frames": 0,
        "text_frames": 0,
        "recognition_rate": 0,
        "items": [],
        "facts": {},
        "error": response.get("error"),
        "policy": {
            "match": "exact_phrase_or_positive_long_text_similarity",
            "minimum_frames": OCR_MIN_STABLE_FRAMES,
            "minimum_spread_seconds": OCR_MIN_SPREAD_SECONDS,
            "positive_long_text_similarity": OCR_POSITIVE_LONG_TEXT_SIMILARITY,
            "negative_match": "exact_only",
            "absence_can_fail": False,
        },
    }

    for item in response.get("items", []):
        path = Path(str(item.get("path") or ""))
        text = str(item.get("text") or "").strip()
        normalized_text = _normalize_ocr_text(text)
        timestamp = _frame_timestamp_seconds(path)
        layout = _ocr_upper_layout_metrics(path, item.get("lines"))
        if item.get("ok"):
            analysis["recognized_frames"] += 1
        if normalized_text:
            analysis["text_frames"] += 1
        analysis["items"].append(
            {
                "frame": path.name,
                "timestamp_seconds": timestamp,
                "ok": bool(item.get("ok")),
                "text": text[:500],
                "normalized_text": normalized_text[:500],
                "line_count": int(item.get("line_count") or 0),
                "layout": layout,
                "error": item.get("error"),
            }
        )

    analysis["recognition_rate"] = round(
        analysis["recognized_frames"] / max(1, analysis["requested_frames"]) * 100
    )
    fact_terms = _ocr_fact_terms(task)
    for fact_key, terms in fact_terms.items():
        hits: list[dict[str, Any]] = []
        matched_terms: set[str] = set()
        for item in analysis["items"]:
            normalized_text = item.get("normalized_text") or ""
            item_terms: list[str] = []
            match_modes: dict[str, str] = {}
            similarities: dict[str, float] = {}
            for term in terms:
                if term in normalized_text:
                    item_terms.append(term)
                    match_modes[term] = "exact"
                    similarities[term] = 1.0
                    continue
                if fact_key == "forbidden" or len(term) < 6:
                    continue
                similarity = _best_ocr_window_similarity(normalized_text, term)
                if similarity >= OCR_POSITIVE_LONG_TEXT_SIMILARITY:
                    item_terms.append(term)
                    match_modes[term] = "positive_fuzzy"
                    similarities[term] = similarity
            if fact_key == "gift_offer" and not item_terms:
                action = next((marker for marker in ("赠送", "赠", "送") if marker in normalized_text), None)
                gift_term = next(
                    (term for term in fact_terms.get("gift", []) if term in normalized_text),
                    None,
                )
                if action and gift_term:
                    semantic_term = f"{action}+{gift_term}"
                    item_terms.append(semantic_term)
                    match_modes[semantic_term] = "semantic_components"
                    similarities[semantic_term] = 1.0
            if not item_terms:
                continue
            matched_terms.update(item_terms)
            hits.append(
                {
                    "frame": item["frame"],
                    "timestamp_seconds": item["timestamp_seconds"],
                    "matched_terms": item_terms,
                    "match_modes": match_modes,
                    "similarities": similarities,
                    "text": item["text"][:160],
                }
            )
        timestamps = sorted(
            {
                float(hit["timestamp_seconds"])
                for hit in hits
                if isinstance(hit.get("timestamp_seconds"), (int, float))
            }
        )
        temporal_spread = timestamps[-1] - timestamps[0] if len(timestamps) >= 2 else 0.0
        analysis["facts"][fact_key] = {
            "stable": len(hits) >= OCR_MIN_STABLE_FRAMES and temporal_spread >= OCR_MIN_SPREAD_SECONDS,
            "hit_frame_count": len(hits),
            "matched_terms": sorted(matched_terms, key=lambda term: (-len(term), term)),
            "match_modes": sorted(
                {
                    mode
                    for hit in hits
                    for mode in (hit.get("match_modes") or {}).values()
                }
            ),
            "timestamps": timestamps[:8],
            "temporal_spread_seconds": round(temporal_spread, 3),
            "hits": hits[:8],
        }
    analysis["layout"] = _summarize_ocr_layout(analysis["items"])
    return analysis


OCR_FACT_LABELS = {
    "brand": "品牌",
    "product_name": "商品名",
    "taste": "口味",
    "spec": "规格",
    "quantity": "数量",
    "gift": "赠品",
    "gift_offer": "赠品话术",
    "disclaimer": "合规提示",
    "forbidden": "禁用商品名",
}


def _ocr_fact(analysis: dict[str, Any], key: str) -> dict[str, Any]:
    fact = analysis.get("facts", {}).get(key)
    return fact if isinstance(fact, dict) else {}


def _ocr_evidence_summary(analysis: dict[str, Any], keys: tuple[str, ...]) -> str:
    if not analysis.get("available"):
        error = analysis.get("error") if isinstance(analysis.get("error"), dict) else {}
        return f"Windows OCR 当前不可用：{error.get('message') or '未取得识别结果'}"
    parts: list[str] = []
    for key in keys:
        fact = _ocr_fact(analysis, key)
        count = int(fact.get("hit_frame_count") or 0)
        if count:
            status = "稳定命中" if fact.get("stable") else "单帧候选"
            timestamps = "、".join(f"{value:g}s" for value in fact.get("timestamps", [])[:4])
            parts.append(f"{OCR_FACT_LABELS.get(key, key)}{status} {count} 帧" + (f"（{timestamps}）" if timestamps else ""))
    if parts:
        return "；".join(parts) + "。"
    return (
        f"Windows OCR 已处理 {analysis.get('requested_frames', 0)} 帧，"
        f"其中 {analysis.get('text_frames', 0)} 帧取得文字，但未形成对应事实的重复帧证据。"
    )


def _suggestion(rule_id: str, task: dict[str, Any]) -> str:
    product = task.get("product", {})
    expected_name = task.get("submission", {}).get("expected_filename", "任务规定文件名")
    suggestions = {
        "FILE-001": f"将文件重命名为 {expected_name} 后重新上传。",
        "FILE-002": "导出为 MP4 竖屏视频，分辨率至少 720x1280，并保留音轨。",
        "PROD-001": f"逐镜检查画面只出现{product.get('brand', '')}{product.get('name', '')}及正确口味。",
        "PROD-002": f"增加一个能够清楚看全{product.get('shooting_quantity', {}).get('value', '要求数量')}的镜头。",
        "GIFT-001": f"补充指定赠品“{product.get('gift', {}).get('name', '赠品')}”的正面或特征镜头。",
        "GIFT-002": "在字幕或口播中明确加入“一箱8罐送1个旋转杯”。",
        "SHOT-001": "对照任务单逐项确认包装、开罐或倒饮、液体特写和结尾回收镜头。",
        "TEXT-001": "检查全部字幕中的品牌、口味和商品名称，确保与任务单一致。",
        "TEXT-002": f"在画面中加入“{product.get('mandatory_disclaimer', '任务要求的合规提示')}”。",
        "TEXT-003": "检查字幕安全区和禁用词，避免文字被平台按钮遮挡。",
        "AUDIO-001": "佩戴耳机复听 BGM、口播清晰度、音量和音画同步。",
        "EDIT-001": "观看静音候选片段并剪掉无意义停顿、气口和多余尾帧。",
    }
    return suggestions.get(rule_id, "按任务单逐项复核并修正后重新运行预检。")


def _check_item(
    rule: dict[str, Any],
    status: str,
    evidence: str,
    method: str,
    task: dict[str, Any],
    confidence: str = "high",
    requires_human: bool | None = None,
    review_kind: str | None = None,
) -> dict[str, Any]:
    human_required = status == "review" if requires_human is None else requires_human
    if status == "review" and review_kind is None:
        detector_key = rule.get("detector_key")
        if detector_key == "manual_listen":
            review_kind = "manual_subjective"
        elif method == "需人工确认" or detector_key in {"manual_visual", "ocr", "asr", "ocr_asr"}:
            review_kind = "unavailable"
        else:
            review_kind = "evidence_assisted"
    return {
        "id": rule.get("id"),
        "category": rule.get("category"),
        "category_label": CATEGORY_LABELS.get(rule.get("category"), "其他"),
        "title": rule.get("title") or rule.get("description", "未命名审核项"),
        "status": status,
        "severity": rule.get("severity", "major"),
        "confidence": confidence,
        "evidence": evidence,
        "suggestion": rule.get("suggestion") or _suggestion(rule.get("id", ""), task),
        "source": rule.get("source", "任务规则"),
        "method": method,
        "requires_human": human_required,
        "review_kind": review_kind if status == "review" else None,
        "capability": rule.get("capability"),
        "detector_key": rule.get("detector_key"),
        "scope": "task_rule",
    }


def _reference_passed(analysis: dict[str, Any] | None) -> bool:
    if not analysis or not analysis.get("available"):
        return False
    return bool(
        float(analysis.get("best_score", 0)) >= float(analysis.get("pass_threshold", 0.82))
        and int(analysis.get("matched_frame_count", 0)) >= 2
        and analysis.get("has_temporal_spread")
    )


def _duplicate_found(submissions_dir: Path, digest: str, current_id: str) -> bool:
    for result_path in submissions_dir.glob("*/result.json"):
        if result_path.parent.name == current_id:
            continue
        try:
            prior = json.loads(result_path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            continue
        if prior.get("sample_mode") is True:
            continue
        if prior.get("media", {}).get("sha256") == digest:
            return True
    return False


def run_audit(
    *,
    task_store: TaskStore,
    task_id: str,
    video_path: Path,
    original_filename: str,
    employee_id: str,
    employee_name: str,
    version: str,
    employee_note: str,
    submissions_dir: Path,
    ffmpeg_path: Path,
    sample_mode: bool,
) -> dict[str, Any]:
    task = task_store.get(task_id)
    digest = sha256_file(video_path)
    timestamp = datetime.now().strftime("%Y%m%d-%H%M%S-%f")
    submission_id = f"{timestamp}-{digest[:8]}"
    submission_dir = submissions_dir / submission_id
    submission_dir.mkdir(parents=True, exist_ok=False)
    stored_video = submission_dir / "submission.mp4"
    shutil.copy2(video_path, stored_video)

    metadata = inspect_media(stored_video, ffmpeg_path)
    if not metadata.get("inspection_ok"):
        detail = metadata.get("inspection_error") or "无法读取视频流"
        shutil.rmtree(submission_dir, ignore_errors=True)
        raise MediaInspectionError(f"视频文件无法解析，审核已终止：{detail}。请重新导出完整MP4后再试。")
    metadata["file_size_mb"] = round(stored_video.stat().st_size / 1024 / 1024, 2)
    metadata["sha256"] = digest
    silent_segments = detect_silence(stored_video, ffmpeg_path) if metadata.get("audio_present") else []
    metadata["silence_candidates"] = silent_segments
    audio_metrics = analyze_audio_metrics(stored_video, ffmpeg_path) if metadata.get("audio_present") else {"available": False}
    metadata["audio_metrics"] = audio_metrics
    benchmark_audio_metrics: dict[str, Any] = {"available": False}
    try:
        benchmark_video = task_store.resolve_media(task_id, "benchmark.mp4")
        benchmark_audio_metrics = analyze_audio_metrics(benchmark_video, ffmpeg_path)
    except Exception:  # Benchmark is optional; absence must not break employee preflight.
        benchmark_audio_metrics = {"available": False}
    metadata["benchmark_audio_metrics"] = benchmark_audio_metrics
    visual_continuity = analyze_visual_continuity(stored_video, ffmpeg_path)
    metadata["visual_continuity"] = visual_continuity
    frame_paths = extract_frames(
        stored_video,
        submission_dir / "frames",
        ffmpeg_path,
        metadata.get("duration_seconds"),
        visual_continuity.get("scene_changes", []),
    )
    sampling_path = submission_dir / "frames" / "sampling.json"
    if sampling_path.is_file():
        try:
            metadata["frame_sampling"] = json.loads(sampling_path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            metadata["frame_sampling"] = {"strategy": "event_aware", "selected_count": len(frame_paths)}
    frame_quality = summarize_frame_quality(frame_paths)
    frame_ocr = analyze_frame_ocr(frame_paths, task)
    metadata["ocr"] = frame_ocr
    visual_references = analyze_visual_references(task_store, task_id, task, frame_paths)
    checks: list[dict[str, Any]] = []
    rules = task.get("rules", [])

    for rule in rules:
        rule_id = rule.get("id")
        capability = rule.get("capability")
        if rule_id == "FILE-001" or capability == "filename_exact":
            expected = task.get("submission", {}).get("expected_filename", "")
            status = "pass" if original_filename.casefold() == expected.casefold() else "fail"
            evidence = f"实际文件名：{original_filename}；要求文件名：{expected}"
            checks.append(_check_item(rule, status, evidence, "本地自动", task))
            continue

        if rule_id == "FILE-002" or capability == "media_profile":
            width = metadata.get("width") or 0
            height = metadata.get("height") or 0
            extension_ok = Path(original_filename).suffix.casefold() == ".mp4"
            dimensions_ok = width >= 720 and height >= 1280 and height > width
            media_ok = bool(metadata.get("inspection_ok") and metadata.get("audio_present"))
            status = "pass" if extension_ok and dimensions_ok and media_ok else "fail"
            duration = metadata.get("duration_seconds")
            evidence = (
                f"{duration if duration is not None else '未知'} 秒，"
                f"{width or '未知'}x{height or '未知'}，"
                f"视频 {metadata.get('video_codec') or '未知'}，"
                f"音频 {metadata.get('audio_codec') or '未检测到'}"
            )
            checks.append(_check_item(rule, status, evidence, "本地自动", task))
            continue

        reference_analysis = visual_references.get(rule_id)
        if reference_analysis and reference_analysis.get("available"):
            score = float(reference_analysis.get("best_score", 0))
            match_count = int(reference_analysis.get("matched_frame_count", 0))
            threshold = float(reference_analysis.get("pass_threshold", 0.82))
            has_temporal_spread = bool(reference_analysis.get("has_temporal_spread"))
            if score >= threshold and match_count >= 2 and has_temporal_spread:
                status = "pass"
                evidence = (
                    f"在 {match_count} 个跨时段关键帧中发现与“{reference_analysis.get('label')}”参考图一致的"
                    f"颜色、空间分布和轮廓候选，最高相似分 {score:.2f}。"
                )
                confidence = "medium"
            else:
                status = "review"
                evidence = (
                    f"已进行参考图相似分析，最高相似分 {score:.2f}，达到固定阈值的跨时段证据不足，"
                    f"未满足 {threshold:.2f} 的自动通过条件。"
                )
                confidence = "low"
            checks.append(_check_item(rule, status, evidence, "本地参考图分析", task, confidence))
            continue

        evidence_type = rule.get("evidence_type")
        if evidence_type == "timeline_frames" or capability in {
            "timeline_product_opening",
            "timeline_product_ending",
        }:
            product_reference = visual_references.get("PROD-001", {})
            threshold_times = [
                float(value)
                for value in product_reference.get("threshold_timestamps", [])
                if isinstance(value, (int, float))
            ]
            rule_text = f"{rule.get('title', '')} {rule.get('description', '')}"
            duration = float(metadata.get("duration_seconds") or 0)
            if capability == "timeline_product_opening" or any(
                marker in rule_text for marker in ("前3秒", "开头", "开场")
            ):
                matched_time = next((value for value in sorted(threshold_times) if value <= 3.2), None)
                if matched_time is not None:
                    checks.append(
                        _check_item(
                            rule,
                            "pass",
                            f"商品参考特征在 {matched_time:.1f} 秒出现，满足开场快速建立商品识别的要求。",
                            "本地时间轴 + 商品参考图",
                            task,
                            "medium",
                        )
                    )
                else:
                    checks.append(
                        _check_item(
                            rule,
                            "review",
                            "前3秒关键帧没有形成足够稳定的商品参考特征，需复看开场是否清楚展示商品。",
                            "本地时间轴 + 需人工确认",
                            task,
                            "low",
                        )
                    )
                continue
            if (
                capability == "timeline_product_ending"
                or any(marker in rule_text for marker in ("结尾", "收尾", "回收镜头"))
            ) and duration > 0:
                ending_start = max(0.0, duration - 3.5)
                matched_time = next((value for value in sorted(threshold_times) if value >= ending_start), None)
                if matched_time is not None and rule.get("auto_decidable") is True:
                    checks.append(
                        _check_item(
                            rule,
                            "pass",
                            f"商品参考特征在 {matched_time:.1f} 秒再次出现，覆盖成片结尾回收区间。",
                            "本地时间轴 + 商品参考图",
                            task,
                            "medium",
                        )
                    )
                elif matched_time is not None:
                    checks.append(
                        _check_item(
                            rule,
                            "review",
                            f"商品参考特征已在 {matched_time:.1f} 秒覆盖结尾区间，但本地参考图不能可靠确认整箱数量或包装文字。",
                            "本地时间轴 + 商品参考图",
                            task,
                            "medium",
                            review_kind="evidence_assisted",
                        )
                    )
                else:
                    checks.append(
                        _check_item(
                            rule,
                            "review",
                            f"末尾约 {duration - ending_start:.1f} 秒未取得稳定商品参考证据，需复看结尾回收镜头。",
                            "本地时间轴 + 需人工确认",
                            task,
                            "low",
                        )
                    )
                continue

        if rule_id == "EDIT-001" or evidence_type == "silence_segments" or capability == "silence_segments":
            if not metadata.get("audio_present"):
                checks.append(_check_item(rule, "fail", "未检测到有效音轨，无法检查口播停顿。", "本地音轨分析", task))
            elif not silent_segments:
                checks.append(
                    _check_item(
                        rule,
                        "review",
                        "混合音轨未发现持续超过 1.2 秒的整体静音，但 BGM 可能掩盖口播气口，不能据此自动判定通过。",
                        "本地静音候选分析 + 需复听",
                        task,
                        "low",
                    )
                )
            else:
                longest = max(segment["duration"] for segment in silent_segments)
                status = "fail" if longest >= 2.5 else "review"
                evidence = f"检测到 {len(silent_segments)} 段超过 1.2 秒的静音候选，最长 {longest:.2f} 秒。"
                checks.append(_check_item(rule, status, evidence, "本地静音区间分析", task, "high" if status == "fail" else "medium"))
            continue

        if evidence_type == "audio_metrics" or capability == "audio_loudness":
            if not metadata.get("audio_present") or not audio_metrics.get("available"):
                checks.append(_check_item(rule, "fail", "未能读取有效音轨响度数据。", "本地响度分析", task))
            else:
                failed = _audio_metrics_failed(audio_metrics, benchmark_audio_metrics)
                checks.append(
                    _check_item(
                        rule,
                        "fail" if failed else "pass",
                        _audio_metric_evidence(audio_metrics, benchmark_audio_metrics),
                        "本地 EBU R128 响度分析",
                        task,
                    )
                )
            continue

        generated_rule_text = f"{rule.get('title', '')} {rule.get('description', '')}"
        if capability == "compliance_text":
            disclaimer_fact = _ocr_fact(frame_ocr, "disclaimer")
            if disclaimer_fact.get("stable"):
                checks.append(
                    _check_item(
                        rule,
                        "pass",
                        _ocr_evidence_summary(frame_ocr, ("disclaimer",))
                        + "同一合规提示在多个分散证据帧中重复出现。",
                        "Windows OCR 重复帧证据",
                        task,
                        "medium",
                    )
                )
            else:
                checks.append(
                    _check_item(
                        rule,
                        "review",
                        _ocr_evidence_summary(frame_ocr, ("disclaimer",))
                        + "未稳定识别不等于缺失，请只复看合规提示是否实际出现。",
                        "Windows OCR 证据辅助",
                        task,
                        "low",
                        review_kind="evidence_assisted" if frame_ocr.get("available") else "unavailable",
                    )
                )
            continue

        if capability == "subtitle_product_facts":
            forbidden_fact = _ocr_fact(frame_ocr, "forbidden")
            product_name_fact = _ocr_fact(frame_ocr, "product_name")
            brand_fact = _ocr_fact(frame_ocr, "brand")
            taste_fact = _ocr_fact(frame_ocr, "taste")
            spec_fact = _ocr_fact(frame_ocr, "spec")
            gift_offer_fact = _ocr_fact(frame_ocr, "gift_offer")
            correct_name = bool(
                product_name_fact.get("stable")
                or (brand_fact.get("stable") and taste_fact.get("stable"))
            )
            required_facts = [correct_name]
            if "规格" in generated_rule_text:
                required_facts.append(bool(spec_fact.get("stable")))
            if "赠品" in generated_rule_text:
                required_facts.append(bool(gift_offer_fact.get("stable")))
            evidence = _ocr_evidence_summary(
                frame_ocr,
                ("product_name", "brand", "taste", "spec", "gift_offer", "forbidden"),
            )
            if forbidden_fact.get("stable"):
                checks.append(
                    _check_item(
                        rule,
                        "fail",
                        evidence + "禁用商品名在多个分散帧中重复命中。",
                        "Windows OCR 重复帧证据",
                        task,
                        "high",
                    )
                )
            elif required_facts and all(required_facts):
                checks.append(
                    _check_item(
                        rule,
                        "pass",
                        evidence + "本条要求涉及的商品文字事实均形成重复帧证据。",
                        "Windows OCR 重复帧证据",
                        task,
                        "medium",
                    )
                )
            else:
                checks.append(
                    _check_item(
                        rule,
                        "review",
                        evidence + "只需复核尚未形成重复证据的商品文字，不把 OCR 未命中判为错误。",
                        "Windows OCR 证据辅助",
                        task,
                        "low",
                        review_kind="evidence_assisted" if frame_ocr.get("available") else "unavailable",
                    )
                )
            continue

        if capability == "product_identity":
            forbidden_fact = _ocr_fact(frame_ocr, "forbidden")
            if forbidden_fact.get("stable"):
                checks.append(
                    _check_item(
                        rule,
                        "fail",
                        _ocr_evidence_summary(frame_ocr, ("forbidden",))
                        + "禁用商品名形成重复帧证据，需删除对应镜头或文字。",
                        "Windows OCR 重复帧证据",
                        task,
                        "high",
                    )
                )
            else:
                identity_rule = {
                    **rule,
                    "title": "商品文字已预识别，包装身份需最终复核",
                    "suggestion": "只需放大复核商品包装上的品牌、口味与任务资料是否一致；已识别文字可作为定位证据。",
                }
                checks.append(
                    _check_item(
                        identity_rule,
                        "review",
                        _ocr_evidence_summary(frame_ocr, ("product_name", "brand", "taste", "forbidden"))
                        + "OCR 无法可靠区分包装文字与画面字幕，因此不据此自动通过商品身份。",
                        "参考图 + Windows OCR 证据辅助",
                        task,
                        "medium" if frame_ocr.get("available") else "low",
                        review_kind="evidence_assisted" if frame_ocr.get("available") else "unavailable",
                    )
                )
            continue

        if capability == "subtitle_layout":
            layout = frame_ocr.get("layout") or {}
            if layout.get("status") == "fail":
                examples = layout.get("examples") or []
                widest = max((float(item.get("width", 0)) for item in examples), default=0)
                tallest = max((float(item.get("height", 0)) for item in examples), default=0)
                closest_top = min((float(item.get("top", 1)) for item in examples), default=1)
                layout_rule = {
                    **rule,
                    "title": "字幕明显过大并进入顶部遮挡风险区",
                    "suggestion": "缩小字幕并下移，参照正确样例保留顶部安全边距；复查时确保不遮挡商品主体和关键动作。",
                }
                checks.append(
                    _check_item(
                        layout_rule,
                        "fail",
                        (
                            f"{layout.get('extreme_frame_count', 0)}/{layout.get('measured_frames', 0)} 个可定位文字帧"
                            f"重复出现极端字幕布局，时间跨度 {layout.get('temporal_spread_seconds', 0)} 秒；"
                            f"最宽约占画面 {widest:.0%}、最高约占 {tallest:.0%}、顶部边距最低约 {closest_top:.0%}。"
                            "该组合超过本任务正确/错误样例建立的内部极端阈值。"
                        ),
                        "Windows OCR 字幕几何重复帧证据",
                        task,
                        "high",
                    )
                )
                continue
            layout_rule = {
                **rule,
                "title": "字幕位置与可读性需快速复看",
                "suggestion": "只需复看已标出的文字帧，确认字幕没有遮挡商品且停留时间足够。",
            }
            checks.append(
                _check_item(
                    layout_rule,
                    "review",
                    (
                        f"Windows OCR 已处理 {frame_ocr.get('requested_frames', 0)} 帧，"
                        f"在 {frame_ocr.get('text_frames', 0)} 帧取得可定位文字；"
                        "包装文字与字幕可能共存，当前不能仅凭文字框可靠判断是否遮挡商品。"
                        if frame_ocr.get("available")
                        else _ocr_evidence_summary(frame_ocr, tuple())
                    ),
                    "Windows OCR 文字定位辅助",
                    task,
                    "medium" if frame_ocr.get("available") else "low",
                    review_kind="evidence_assisted" if frame_ocr.get("available") else "unavailable",
                )
            )
            continue

        if capability == "visual_artifact_manual":
            if visual_continuity.get("available"):
                evidence = (
                    f"本地连续性检测已检查黑屏与冻结：黑屏 {len(visual_continuity.get('black_segments', []))} 段、"
                    f"冻结 {len(visual_continuity.get('freeze_segments', []))} 段；"
                    "花屏和明显重复无效片段仍需快速复看。"
                )
            else:
                evidence = "本地连续性检测未取得有效结果，花屏和明显重复无效片段需完整复看。"
            checks.append(
                _check_item(
                    rule,
                    "review",
                    evidence,
                    "本地连续性证据 + 人工复看",
                    task,
                    "medium" if visual_continuity.get("available") else "low",
                    review_kind="evidence_assisted",
                )
            )
            continue
        if capability == "gift_claim" or (rule.get("category") == "product" and "赠品" in generated_rule_text):
            gift_reference_passed = _reference_passed(visual_references.get("GIFT-001"))
            gift_offer_fact = _ocr_fact(frame_ocr, "gift_offer")
            quantity_fact = _ocr_fact(frame_ocr, "quantity")
            evidence_parts = []
            if gift_reference_passed:
                evidence_parts.append("指定旋转杯已在多个跨时段画面中通过参考图证据")
            evidence_parts.append(_ocr_evidence_summary(frame_ocr, ("gift", "quantity", "gift_offer")))
            evidence = "；".join(part.rstrip("。") for part in evidence_parts if part) + "。"
            if (
                gift_reference_passed
                and gift_offer_fact.get("stable")
                and int(quantity_fact.get("hit_frame_count") or 0) >= 1
            ):
                checks.append(
                    _check_item(
                        rule,
                        "pass",
                        evidence + "画面与赠品话术均形成独立重复证据。",
                        "参考图 + Windows OCR 重复帧证据",
                        task,
                        "medium",
                    )
                )
            else:
                gift_followup_rule = {
                    **rule,
                    "title": "赠品画面与话术仅需补充复核",
                    "suggestion": "只复核尚未形成稳定证据的一侧：旋转杯画面或“一箱8罐送1个旋转杯”话术。",
                }
                checks.append(
                    _check_item(
                        gift_followup_rule,
                        "review",
                        evidence + "未稳定命中的一侧不自动判失败。",
                        "参考图 + Windows OCR 证据辅助",
                        task,
                        "medium" if gift_reference_passed or frame_ocr.get("available") else "low",
                        review_kind=(
                            "evidence_assisted"
                            if gift_reference_passed or frame_ocr.get("available")
                            else "unavailable"
                        ),
                    )
                )
            continue

        if capability == "product_quantity_spec" or (
            rule.get("category") == "product" and any(marker in generated_rule_text for marker in ("规格", "数量"))
        ):
            product_reference_passed = _reference_passed(visual_references.get("PROD-001"))
            quantity_rule = {
                **rule,
                "title": "规格文字已预识别，实物数量需快速复核",
                "suggestion": "只需确认整箱是否确为8罐；规格文字与商品参考画面已由系统先行定位。",
            }
            evidence = _ocr_evidence_summary(frame_ocr, ("spec", "quantity"))
            if product_reference_passed:
                evidence = "商品外观候选已通过跨时段参考图证据；" + evidence
            evidence += "OCR 不能替代实物计数，因此本条保留为证据辅助复核。"
            checks.append(
                _check_item(
                    quantity_rule,
                    "review",
                    evidence,
                    "参考图 + Windows OCR 证据辅助",
                    task,
                    "medium" if product_reference_passed or frame_ocr.get("available") else "low",
                    review_kind=(
                        "evidence_assisted"
                        if product_reference_passed or frame_ocr.get("available")
                        else "unavailable"
                    ),
                )
            )
            continue

        if (rule_id == "AUDIO-001" or capability == "audio_subjective") and metadata.get("audio_present"):
            metric_copy = ""
            if audio_metrics.get("available"):
                metric_copy = _audio_metric_evidence(audio_metrics, benchmark_audio_metrics)
            evidence = f"已检测到音轨；{metric_copy}BGM 与口播适配、清晰度和音画同步仍需复听。"
            checks.append(
                _check_item(
                    rule,
                    "review",
                    evidence,
                    "本地音轨指标 + 主观复听",
                    task,
                    "medium",
                    review_kind="manual_subjective",
                )
            )
            continue
        else:
            evidence = "当前证据链无法可靠判断该语义项目，系统未生成臆测结论。"
        checks.append(
            _check_item(
                rule,
                "review",
                evidence,
                "需人工确认",
                task,
                "low",
                review_kind="unavailable",
            )
        )

    duplicate = False if sample_mode else _duplicate_found(submissions_dir, digest, submission_id)
    checks.insert(
        2,
        {
            "id": "FILE-003",
            "category": "file",
            "category_label": "本地预检 · 文件与规格",
            "title": "不得重复提交完全相同的视频文件",
            "status": "fail" if duplicate else "pass",
            "severity": "major",
            "confidence": "high",
            "evidence": "已发现相同文件哈希的历史提交。" if duplicate else "当前本地记录中未发现相同文件哈希。",
            "suggestion": "确认版本内容确实有修改后再提交。" if duplicate else "无需处理。",
            "source": "历史错误原因：重复提交",
            "method": "本地自动",
            "requires_human": False,
            "review_kind": None,
            "capability": "duplicate_sha256",
            "detector_key": "duplicate_sha256",
            "scope": "local_preflight",
        },
    )

    black_segments = visual_continuity.get("black_segments", [])
    freeze_segments = visual_continuity.get("freeze_segments", [])
    longest_black = max((item.get("duration", 0) for item in black_segments), default=0)
    longest_freeze = max((item.get("duration", 0) for item in freeze_segments), default=0)
    if not visual_continuity.get("available"):
        continuity_status = "review"
        continuity_evidence = "未能取得黑屏、冻结帧和镜头切换数据。"
        continuity_confidence = "low"
    elif longest_black >= 1.0 or longest_freeze >= 3.0:
        continuity_status = "fail"
        continuity_evidence = (
            f"检测到黑屏 {len(black_segments)} 段（最长 {longest_black:.2f} 秒）、"
            f"冻结 {len(freeze_segments)} 段（最长 {longest_freeze:.2f} 秒）。"
        )
        continuity_confidence = "high"
    elif black_segments or freeze_segments:
        continuity_status = "review"
        continuity_evidence = (
            f"发现短黑屏 {len(black_segments)} 段或短冻结 {len(freeze_segments)} 段，"
            "请确认是否属于正常转场。"
        )
        continuity_confidence = "medium"
    else:
        continuity_status = "pass"
        continuity_evidence = (
            f"未发现持续黑屏或冻结帧；检测到 {visual_continuity.get('scene_change_count', 0)} 次镜头切换，"
            "仅作为节奏证据，不评价主观快慢。"
        )
        continuity_confidence = "high"
    checks.insert(
        3,
        {
            "id": "VIDEO-001",
            "category": "shot_action",
            "category_label": "本地预检 · 画面与镜头",
            "title": "成片不得出现异常黑屏或冻结画面",
            "status": continuity_status,
            "severity": "major",
            "confidence": continuity_confidence,
            "evidence": continuity_evidence,
            "suggestion": "删除异常黑屏或冻结片段；若属于设计转场，请完整观看确认后再提交。",
            "source": "通用视频制作 Prompt",
            "method": "本地画面连续性分析",
            "requires_human": continuity_status == "review",
            "review_kind": "evidence_assisted" if continuity_status == "review" else None,
            "capability": "visual_continuity",
            "detector_key": "visual_continuity",
            "scope": "local_preflight",
        },
    )

    has_audio_metric_rule = any(rule.get("evidence_type") == "audio_metrics" for rule in rules)
    if metadata.get("audio_present") and audio_metrics.get("available") and not has_audio_metric_rule:
        audio_failed = _audio_metrics_failed(audio_metrics, benchmark_audio_metrics)
        checks.insert(
            4,
            {
                "id": "AUDIO-METRICS-001",
                "category": "audio",
                "category_label": "本地预检 · 声音与口播",
                "title": "音轨响度不得明显过轻或存在削波风险",
                "status": "fail" if audio_failed else "pass",
                "severity": "major",
                "confidence": "high",
                "evidence": _audio_metric_evidence(audio_metrics, benchmark_audio_metrics),
                "suggestion": "重新调整整体响度并避免峰值削波后导出。",
                "source": "通用视频制作 Prompt",
                "method": "本地响度分析",
                "requires_human": False,
                "review_kind": None,
                "capability": "audio_loudness",
                "detector_key": "audio_metrics",
                "scope": "local_preflight",
            },
        )

    counts = {
        "pass": sum(1 for item in checks if item["status"] == "pass"),
        "fail": sum(1 for item in checks if item["status"] == "fail"),
        "review": sum(1 for item in checks if item["status"] == "review"),
    }
    automatic_count = sum(1 for item in checks if item.get("requires_human") is not True)
    automation_rate = round(automatic_count / max(1, len(checks)) * 100)
    evidence_assisted = sum(1 for item in checks if item.get("review_kind") == "evidence_assisted")
    unavailable_reviews = sum(1 for item in checks if item.get("review_kind") == "unavailable")
    manual_subjective_reviews = sum(1 for item in checks if item.get("review_kind") == "manual_subjective")
    evidence_coverage_rate = round((automatic_count + evidence_assisted) / max(1, len(checks)) * 100)
    blocker_failures = [item for item in checks if item["status"] == "fail" and item["severity"] == "blocker"]
    all_failures = [item for item in checks if item["status"] == "fail"]
    if blocker_failures or all_failures:
        overall_status = "needs_changes"
        decision_title = "建议修改后再提交"
        decision_note = "先处理确定性问题，再完成少量确实需要复看的项目。"
    elif counts["review"]:
        overall_status = "needs_review"
        decision_title = "自动项通过，仍需人工确认"
        decision_note = "系统没有发现确定性错误，但部分内容需要员工自行复看。"
    else:
        overall_status = "ready"
        decision_title = "可以提交"
        decision_note = "当前规则范围内没有发现问题。"

    preflight_items = [
        {
            "label": "文件可读取",
            "status": "pass" if metadata.get("inspection_ok") else "fail",
            "detail": "视频流、时长和画面尺寸读取成功" if metadata.get("inspection_ok") else metadata.get("inspection_error", "读取失败"),
        },
        {
            "label": "竖屏与清晰度",
            "status": "pass" if (metadata.get("width") or 0) >= 720 and (metadata.get("height") or 0) >= 1280 and (metadata.get("height") or 0) > (metadata.get("width") or 0) else "fail",
            "detail": f"{metadata.get('width') or '未知'}x{metadata.get('height') or '未知'}",
        },
        {
            "label": "音轨与响度",
            "status": "pass"
            if metadata.get("audio_present")
            and audio_metrics.get("available")
            and not _audio_metrics_failed(audio_metrics, benchmark_audio_metrics)
            else "fail",
            "detail": (
                f"{metadata.get('audio_codec') or '未知编码'}，{_audio_metric_evidence(audio_metrics, benchmark_audio_metrics)}"
                if audio_metrics.get("available")
                else ("存在音轨，未取得响度数据" if metadata.get("audio_present") else "未检测到音轨")
            ),
        },
        {
            "label": "证据帧覆盖",
            "status": "pass" if len(frame_paths) >= 24 else "review",
            "detail": (
                f"已从 {metadata.get('frame_sampling', {}).get('candidate_count', len(frame_paths))} 个密集候选中，"
                f"按开头、结尾、镜头切换与画面差异选出 {len(frame_paths)} 个证据帧"
            ),
        },
        {
            "label": "字幕文字识别",
            "status": "pass" if frame_ocr.get("available") and frame_ocr.get("text_frames", 0) > 0 else "review",
            "detail": (
                f"Windows OCR 已处理 {frame_ocr.get('requested_frames', 0)} 帧，"
                f"{frame_ocr.get('text_frames', 0)} 帧取得文字，耗时 {frame_ocr.get('elapsed_ms', 0)}ms"
                if frame_ocr.get("available")
                else _ocr_evidence_summary(frame_ocr, tuple())
            ),
        },
        {
            "label": "黑屏与冻结",
            "status": continuity_status,
            "detail": continuity_evidence,
        },
    ]
    preflight_status = "fail" if any(item["status"] == "fail" for item in preflight_items) else "review" if any(item["status"] == "review" for item in preflight_items) else "pass"

    frame_payload = []
    for path in frame_paths:
        millisecond_match = re.search(r"frame_(\d+)ms", path.stem)
        timestamp_match = re.search(r"frame_(\d+)s", path.stem)
        timestamp = (
            round(int(millisecond_match.group(1)) / 1000.0, 3)
            if millisecond_match
            else int(timestamp_match.group(1))
            if timestamp_match
            else None
        )
        frame_payload.append(
            {
                "url": f"/media/submission/{submission_id}/frames/{path.name}",
                "timestamp_seconds": timestamp,
            }
        )

    reference_payload: dict[str, Any] = {}
    for rule_id, analysis in visual_references.items():
        reference_payload[rule_id] = {
            key: value
            for key, value in analysis.items()
            if key not in {"matches"}
        }
        reference_payload[rule_id]["matches"] = [
            {
                "frame_index": match.get("frame_index"),
                "timestamp_seconds": match.get("timestamp_seconds"),
                "score": match.get("score"),
                "url": frame_payload[match.get("frame_index")]["url"]
                if isinstance(match.get("frame_index"), int) and 0 <= match.get("frame_index") < len(frame_payload)
                else None,
            }
            for match in analysis.get("matches", [])
        ]

    product = task.get("product", {})
    product_brand = str(product.get("brand") or "").strip()
    product_name = str(product.get("name") or "").strip()
    if product_brand and product_name.casefold().startswith(product_brand.casefold()):
        product_title = product_name
    else:
        product_title = f"{product_brand}{product_name}" or "未命名商品"

    result = {
        "submission_id": submission_id,
        "created_at": datetime.now().isoformat(timespec="seconds"),
        "task_id": task_id,
        "product_title": product_title,
        "employee": {
            "id": employee_id,
            "name": employee_name,
            "version": version,
            "note": employee_note,
        },
        "original_filename": original_filename,
        "sample_mode": sample_mode,
        "overall_status": overall_status,
        "decision": {"title": decision_title, "note": decision_note},
        "summary": {
            **counts,
            "automatic": automatic_count,
            "automation_rate": automation_rate,
            "evidence_assisted": evidence_assisted,
            "evidence_coverage_rate": evidence_coverage_rate,
            "review_breakdown": {
                "evidence_assisted": evidence_assisted,
                "unavailable": unavailable_reviews,
                "manual_subjective": manual_subjective_reviews,
            },
        },
        "rule_scope": {
            "task_rules": len(rules),
            "local_preflight_checks": sum(1 for item in checks if item.get("scope") == "local_preflight"),
            "total_checks": len(checks),
        },
        "preflight": {
            "status": preflight_status,
            "title": (
                "本地预检通过"
                if preflight_status == "pass"
                else "本地预检未通过"
                if preflight_status == "fail"
                else "本地预检发现需关注项目"
            ),
            "items": preflight_items,
        },
        "checks": checks,
        "media": {
            **metadata,
            "frame_quality": frame_quality,
            "visual_references": reference_payload,
            "video_url": f"/media/submission/{submission_id}/submission.mp4",
            "frames": frame_payload,
        },
        "technical_limits": [
            "DeepSeek V4 Flash 用于商品资料解析和审核规则生成，当前官方文本接口不直接接收视频帧。",
            "指定物品采用本地参考图相似分析，只在多个分散帧达到阈值时通过；低分结果不会强行判断。",
            "已启用 Windows 本地 OCR；多个分散帧同时命中贴顶、超宽和超高的严格组合条件时可自动判定明显字幕布局失败，其余情况仍需快速复看；未识别到文字不会被当作缺失或失败。",
            "当前环境没有可靠的本地 ASR；仅口播出现的文案、BGM 主观适配和音画同步仍保留人工复核。",
            "混合音轨静音只能发现整体长静音，不能证明口播没有气口；系统不会把“未检出静音”直接判为通过。",
        ],
        "honesty_note": (
            "内置成片与员工上传使用同一套本地预检、动态抽帧和规则判定链路；不再套用人工预制语义答案。"
            if sample_mode
            else "本次审核使用本地实时证据。无法可靠判断的语义项目已合并到少量人工确认项。"
        ),
    }
    (submission_dir / "result.json").write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")
    return result
