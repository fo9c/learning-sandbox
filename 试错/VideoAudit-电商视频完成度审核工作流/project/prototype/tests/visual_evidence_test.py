from __future__ import annotations

import json
import sys
import tempfile
from pathlib import Path


APP_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(APP_DIR))

from audit_engine import analyze_audio_metrics, analyze_visual_continuity, extract_frames, inspect_media  # noqa: E402
from task_store import TaskStore  # noqa: E402
from visual_evidence import compare_reference_to_frames  # noqa: E402


def _would_auto_pass(analysis: dict[str, object]) -> bool:
    return bool(
        float(analysis["best_score"]) >= float(analysis["pass_threshold"])
        and int(analysis["matched_frame_count"]) >= 2
        and analysis["has_temporal_spread"]
    )


def main() -> None:
    task_id = "TASK-LQGP-20260730-001"
    task_store = TaskStore(APP_DIR / "data" / "tasks")
    task = task_store.get(task_id)
    gift_reference = next(
        item
        for item in task["reference_media"]["visual_rule_references"]
        if item["rule_id"] == "GIFT-001"
    )
    reference_path = task_store.resolve_media(task_id, gift_reference["path"])
    video_path = task_store.demo_video(task_id)
    ffmpeg_path = APP_DIR / "tools" / "ffmpeg.exe"
    metadata = inspect_media(video_path, ffmpeg_path)
    continuity = analyze_visual_continuity(video_path, ffmpeg_path)
    audio_metrics = analyze_audio_metrics(video_path, ffmpeg_path)
    assert audio_metrics["available"] is True, audio_metrics
    assert audio_metrics["metric_standard"] == "EBU R128", audio_metrics
    assert isinstance(audio_metrics["integrated_loudness_lufs"], float), audio_metrics
    assert isinstance(audio_metrics["true_peak_dbtp"], float), audio_metrics

    with tempfile.TemporaryDirectory(prefix="audit-visual-test-") as temp_dir:
        frame_dir = Path(temp_dir) / "frames"
        selected_frames = extract_frames(
            video_path,
            frame_dir,
            ffmpeg_path,
            metadata.get("duration_seconds"),
            continuity.get("scene_changes", []),
        )
        sampling = json.loads((frame_dir / "sampling.json").read_text(encoding="utf-8"))
        assert 24 <= len(selected_frames) <= 40, sampling
        assert sampling["candidate_count"] > len(selected_frames), sampling
        assert sampling["opening_dense_count"] >= 6, sampling
        assert sampling["ending_count"] >= 4, sampling
        selected_times = sampling["selected_timestamps_seconds"]
        assert sum(value <= 3.0 for value in selected_times) >= 6, selected_times
        assert sum(value >= float(metadata["duration_seconds"]) - 4.1 for value in selected_times) >= 4, selected_times
        positive = compare_reference_to_frames(
            reference_path,
            selected_frames,
            reference_focus_box=gift_reference["focus_box"],
            pass_threshold=float(gift_reference["pass_threshold"]),
        )
        assert _would_auto_pass(positive), positive

        # These timestamps contain the same cans, colours and shooting
        # background, but no identifiable rotating cup.  They are a hard
        # negative for the previous whole-scene colour false positive.
        no_cup_seconds = (0, 7, 8, 10, 11, 14, 22)
        candidate_fps = float(sampling["candidate_fps"])
        no_cup_indices = tuple(round(second * candidate_fps) + 1 for second in no_cup_seconds)
        no_cup_frames = [
            frame_dir / "candidates" / f"candidate_{index:04d}.jpg"
            for index in no_cup_indices
        ]
        assert all(path.is_file() for path in no_cup_frames)
        negative = compare_reference_to_frames(
            reference_path,
            no_cup_frames,
            reference_focus_box=gift_reference["focus_box"],
            pass_threshold=float(gift_reference["pass_threshold"]),
        )
        # Dense sampling can expose one isolated look-alike frame.  Production
        # requires two threshold matches with temporal spread, so the durable
        # safety contract is that this hard negative must never auto-pass.
        assert negative["matched_frame_count"] < 2 or not negative["has_temporal_spread"], negative
        assert not _would_auto_pass(negative), negative

    print(
        json.dumps(
            {
                "ok": True,
                "positive_score": positive["best_score"],
                "positive_matches": positive["matched_frame_count"],
                "negative_score": negative["best_score"],
                "negative_matches": negative["matched_frame_count"],
                "selected_frames": len(selected_frames),
                "candidate_frames": sampling["candidate_count"],
                "integrated_loudness_lufs": audio_metrics["integrated_loudness_lufs"],
                "true_peak_dbtp": audio_metrics["true_peak_dbtp"],
            },
            ensure_ascii=False,
        )
    )


if __name__ == "__main__":
    main()
