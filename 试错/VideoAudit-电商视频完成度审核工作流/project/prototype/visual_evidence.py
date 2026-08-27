from __future__ import annotations

import math
import re
from pathlib import Path
from typing import Any

import numpy as np
from PIL import Image, ImageFilter, ImageStat


def _average_hash(path: Path, size: int = 12) -> np.ndarray:
    with Image.open(path) as image:
        gray = image.convert("L").resize((size, size), Image.Resampling.BILINEAR)
        values = np.asarray(gray, dtype=np.float32)
    return values > values.mean()


def _hash_distance(left: np.ndarray, right: np.ndarray) -> float:
    return float(np.count_nonzero(left != right) / left.size)


def select_diverse_frames(candidates: list[Path], max_frames: int = 12) -> list[Path]:
    """Keep timeline coverage while dropping visually repeated frames."""

    if max_frames <= 0 or not candidates:
        return []
    if max_frames == 1:
        return [candidates[len(candidates) // 2]]
    if len(candidates) <= max_frames:
        return candidates
    hashes = [_average_hash(path) for path in candidates]
    selected_indices = [0, len(candidates) - 1]
    while len(selected_indices) < max_frames:
        best_index = None
        best_score = -1.0
        for index in range(1, len(candidates) - 1):
            if index in selected_indices:
                continue
            visual_distance = min(_hash_distance(hashes[index], hashes[chosen]) for chosen in selected_indices)
            timeline_distance = min(abs(index - chosen) / max(1, len(candidates) - 1) for chosen in selected_indices)
            score = visual_distance * 0.72 + timeline_distance * 0.28
            if score > best_score:
                best_score = score
                best_index = index
        if best_index is None:
            break
        selected_indices.append(best_index)
    return [candidates[index] for index in sorted(selected_indices)]


def _normalized_box(box: list[float] | tuple[float, float, float, float] | None) -> tuple[float, float, float, float]:
    if not box or len(box) != 4:
        return (0.0, 0.0, 1.0, 1.0)
    left, top, right, bottom = (max(0.0, min(1.0, float(value))) for value in box)
    if right - left < 0.1 or bottom - top < 0.1:
        return (0.0, 0.0, 1.0, 1.0)
    return left, top, right, bottom


def _crop_normalized(image: Image.Image, box: tuple[float, float, float, float]) -> Image.Image:
    width, height = image.size
    left, top, right, bottom = box
    return image.crop((int(left * width), int(top * height), int(right * width), int(bottom * height)))


def _feature_vector(image: Image.Image) -> dict[str, np.ndarray | float]:
    rgb = image.convert("RGB").resize((72, 72), Image.Resampling.LANCZOS)
    hsv = np.asarray(rgb.convert("HSV"), dtype=np.float32)
    hist_parts: list[np.ndarray] = []
    for channel, bins in ((0, 18), (1, 12), (2, 12)):
        hist, _ = np.histogram(hsv[:, :, channel], bins=bins, range=(0, 256), density=False)
        hist = hist.astype(np.float32)
        hist /= max(1.0, float(hist.sum()))
        hist_parts.append(hist)
    color_hist = np.concatenate(hist_parts)

    small = np.asarray(rgb.resize((6, 8), Image.Resampling.BILINEAR), dtype=np.float32) / 255.0
    spatial_color = small.reshape(-1)
    spatial_color /= max(1e-6, float(np.linalg.norm(spatial_color)))

    gray = np.asarray(rgb.convert("L"), dtype=np.float32) / 255.0
    gradient_x = np.abs(np.diff(gray, axis=1)).mean(axis=0)
    gradient_y = np.abs(np.diff(gray, axis=0)).mean(axis=1)
    edge_profile = np.concatenate(
        [
            np.interp(np.linspace(0, len(gradient_x) - 1, 12), np.arange(len(gradient_x)), gradient_x),
            np.interp(np.linspace(0, len(gradient_y) - 1, 12), np.arange(len(gradient_y)), gradient_y),
        ]
    ).astype(np.float32)
    edge_profile /= max(1e-6, float(np.linalg.norm(edge_profile)))

    return {
        "color_hist": color_hist,
        "spatial_color": spatial_color,
        "edge_profile": edge_profile,
        "brightness": float(gray.mean()),
    }


def _cosine(left: np.ndarray, right: np.ndarray) -> float:
    denominator = float(np.linalg.norm(left) * np.linalg.norm(right))
    return float(np.dot(left, right) / denominator) if denominator else 0.0


def _feature_similarity(left: dict[str, Any], right: dict[str, Any]) -> float:
    # Three independently-normalized channel histograms are concatenated.
    hist_score = float(np.minimum(left["color_hist"], right["color_hist"]).sum()) / 3.0
    spatial_score = max(0.0, min(1.0, _cosine(left["spatial_color"], right["spatial_color"])))
    edge_score = max(0.0, min(1.0, _cosine(left["edge_profile"], right["edge_profile"])))
    brightness_score = max(0.0, 1.0 - abs(left["brightness"] - right["brightness"]) * 1.8)
    return round(hist_score * 0.38 + spatial_score * 0.31 + edge_score * 0.21 + brightness_score * 0.10, 4)


def _candidate_boxes() -> list[tuple[float, float, float, float]]:
    return [
        (0.0, 0.0, 1.0, 1.0),
        (0.08, 0.12, 0.92, 0.90),
        (0.12, 0.30, 0.88, 0.98),
        (0.0, 0.22, 0.72, 0.95),
        (0.28, 0.22, 1.0, 0.95),
        (0.08, 0.42, 0.92, 1.0),
    ]


def compare_reference_to_frames(
    reference_path: Path,
    frame_paths: list[Path],
    *,
    reference_focus_box: list[float] | None = None,
    pass_threshold: float = 0.82,
    min_time_separation_seconds: float = 1.0,
) -> dict[str, Any]:
    if not reference_path.is_file() or not frame_paths:
        return {"available": False, "best_score": 0.0, "matches": []}
    with Image.open(reference_path) as reference_image:
        reference_crop = _crop_normalized(reference_image, _normalized_box(reference_focus_box))
        reference_feature = _feature_vector(reference_crop)

    matches: list[dict[str, Any]] = []
    for index, frame_path in enumerate(frame_paths):
        try:
            with Image.open(frame_path) as frame_image:
                scores = [
                    _feature_similarity(reference_feature, _feature_vector(_crop_normalized(frame_image, box)))
                    for box in _candidate_boxes()
                ]
        except OSError:
            continue
        millisecond_match = re.search(r"(?:frame_|candidate_)(\d+)ms$", frame_path.stem)
        timestamp_match = re.search(r"(?:frame_|candidate_)(\d+)(?:s)?$", frame_path.stem)
        if millisecond_match:
            timestamp = int(millisecond_match.group(1)) / 1000.0
        elif timestamp_match:
            raw_timestamp = int(timestamp_match.group(1))
            timestamp = float(raw_timestamp if frame_path.stem.startswith("frame_") else max(0, raw_timestamp - 1))
        else:
            timestamp = float(index)
        matches.append(
            {
                "frame_index": index,
                "path": frame_path,
                "timestamp_seconds": timestamp,
                "score": max(scores),
            }
        )
    matches.sort(key=lambda item: item["score"], reverse=True)
    best_score = matches[0]["score"] if matches else 0.0
    threshold_matches = [item for item in matches if item["score"] >= pass_threshold]
    threshold_times = sorted(float(item["timestamp_seconds"]) for item in threshold_matches)
    has_temporal_spread = bool(
        len(threshold_times) >= 2
        and threshold_times[-1] - threshold_times[0] >= min_time_separation_seconds
    )
    return {
        "available": bool(matches),
        "best_score": round(best_score, 3),
        "matched_frame_count": len(threshold_matches),
        "threshold_timestamps": threshold_times,
        "pass_threshold": pass_threshold,
        "match_time_span_seconds": round(threshold_times[-1] - threshold_times[0], 2) if threshold_times else 0.0,
        "has_temporal_spread": has_temporal_spread,
        "matches": matches[:4],
        "method": "本地参考图颜色、空间分布与轮廓特征相似分析",
    }


def summarize_frame_quality(frame_paths: list[Path]) -> dict[str, Any]:
    if not frame_paths:
        return {"available": False}
    brightness_values: list[float] = []
    sharpness_values: list[float] = []
    for path in frame_paths:
        try:
            with Image.open(path) as image:
                gray = image.convert("L").resize((240, 240), Image.Resampling.BILINEAR)
                brightness_values.append(float(ImageStat.Stat(gray).mean[0]))
                edges = gray.filter(ImageFilter.FIND_EDGES)
                edge_array = np.asarray(edges, dtype=np.float32)
                sharpness_values.append(float(edge_array.var()))
        except OSError:
            continue
    if not brightness_values:
        return {"available": False}
    return {
        "available": True,
        "mean_brightness": round(float(np.mean(brightness_values)), 1),
        "dark_frame_ratio": round(float(np.mean(np.asarray(brightness_values) < 45)), 3),
        "mean_edge_variance": round(float(np.mean(sharpness_values)), 1),
        "blurry_frame_ratio": round(float(np.mean(np.asarray(sharpness_values) < 180)), 3),
    }
