import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace

from app import build_output_path, collect_text, get_app_home, resolve_model_source


class AppUtilityTests(unittest.TestCase):
    def test_build_output_path_keeps_parent_and_adds_suffix(self) -> None:
        source = Path("C:/recordings/会议.m4a")
        self.assertEqual(
            build_output_path(source),
            Path("C:/recordings/会议_转写.txt"),
        )

    def test_collect_text_removes_empty_segments(self) -> None:
        segments = [
            SimpleNamespace(text=" 这是第一句。 "),
            SimpleNamespace(text="  "),
            SimpleNamespace(text="这是第二句。"),
        ]
        self.assertEqual(collect_text(segments), "这是第一句。\n这是第二句。")

    def test_source_app_home_is_project_directory(self) -> None:
        self.assertEqual(get_app_home(), Path(__file__).resolve().parents[1])

    def test_resolve_model_source_prefers_complete_local_snapshot(self) -> None:
        with TemporaryDirectory() as temp_dir:
            model_dir = Path(temp_dir)
            snapshot = (
                model_dir
                / "models--Systran--faster-whisper-small"
                / "snapshots"
                / "abc123"
            )
            snapshot.mkdir(parents=True)
            (snapshot / "model.bin").touch()
            (snapshot / "config.json").touch()

            self.assertEqual(resolve_model_source("small", model_dir), str(snapshot))

    def test_resolve_model_source_falls_back_to_download_name(self) -> None:
        with TemporaryDirectory() as temp_dir:
            self.assertEqual(resolve_model_source("medium", Path(temp_dir)), "medium")


if __name__ == "__main__":
    unittest.main()
