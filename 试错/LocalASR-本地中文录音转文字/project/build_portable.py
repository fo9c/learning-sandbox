from __future__ import annotations

import shutil
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

import PyInstaller.__main__


APP_NAME = "本地语音转文字"
ROOT = Path(__file__).resolve().parent
DIST_DIR = ROOT / "dist"
BUILD_DIR = ROOT / "build"
RELEASE_DIR = ROOT / "release"
APP_DIR = DIST_DIR / APP_NAME
ZIP_PATH = RELEASE_DIR / f"{APP_NAME}_Windows便携版.zip"


def build_executable() -> None:
    PyInstaller.__main__.run(
        [
            str(ROOT / "app.py"),
            "--name",
            APP_NAME,
            "--onedir",
            "--windowed",
            "--clean",
            "--noconfirm",
            "--distpath",
            str(DIST_DIR),
            "--workpath",
            str(BUILD_DIR),
            "--specpath",
            str(BUILD_DIR),
            "--collect-all",
            "faster_whisper",
            "--collect-all",
            "ctranslate2",
            "--collect-all",
            "av",
            "--collect-all",
            "tokenizers",
            "--hidden-import",
            "socksio",
        ]
    )


def add_offline_files() -> None:
    model_cache = ROOT / "models"
    if not model_cache.exists():
        raise RuntimeError("未找到默认模型。请先运行“下载默认模型.bat”。")

    shutil.copytree(model_cache, APP_DIR / "models", dirs_exist_ok=True)
    shutil.copy2(ROOT / "便携版使用说明.txt", APP_DIR / "使用说明.txt")


def make_zip() -> None:
    RELEASE_DIR.mkdir(exist_ok=True)
    if ZIP_PATH.exists():
        ZIP_PATH.unlink()

    archive_root = f"{APP_NAME}_Windows便携版"
    with ZipFile(ZIP_PATH, "w", compression=ZIP_DEFLATED, compresslevel=6) as archive:
        for path in sorted(APP_DIR.rglob("*")):
            if path.is_file():
                relative = path.relative_to(APP_DIR)
                archive.write(path, Path(archive_root) / relative)


def main() -> None:
    build_executable()
    add_offline_files()
    make_zip()
    print(f"发布包已生成：{ZIP_PATH}")


if __name__ == "__main__":
    main()
