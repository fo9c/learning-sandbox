from __future__ import annotations

import json
import os
import re
import sys
import tempfile
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont


APP_DIR = Path(__file__).resolve().parents[1]
if str(APP_DIR) not in sys.path:
    sys.path.insert(0, str(APP_DIR))

from windows_ocr import recognize_images  # noqa: E402


def _chinese_font(size: int) -> ImageFont.FreeTypeFont:
    windows_dir = Path(os.environ.get("WINDIR", r"C:\Windows"))
    candidates = [
        windows_dir / "Fonts" / "msyh.ttc",
        windows_dir / "Fonts" / "msyhbd.ttc",
        windows_dir / "Fonts" / "simhei.ttf",
        windows_dir / "Fonts" / "simsun.ttc",
    ]
    for candidate in candidates:
        if candidate.is_file():
            return ImageFont.truetype(str(candidate), size=size)
    raise AssertionError("No Chinese test font is installed.")


def main() -> None:
    with tempfile.TemporaryDirectory(prefix="windows_ocr_test_") as temp_dir:
        image_path = Path(temp_dir) / "清晰中文字幕.png"
        second_image_path = Path(temp_dir) / "第二张促销字幕.png"
        missing_path = Path(temp_dir) / "不存在图片.png"

        image = Image.new("RGB", (1100, 360), "white")
        draw = ImageDraw.Draw(image)
        font = _chinese_font(72)
        draw.text((60, 35), "商品审核", font=font, fill="black")
        draw.text((60, 135), "规格数量", font=font, fill="black")
        draw.text((60, 235), "赠品确认", font=font, fill="black")
        image.save(image_path)

        second_image = Image.new("RGB", (1100, 260), "white")
        second_draw = ImageDraw.Draw(second_image)
        second_draw.text((60, 35), "一箱八罐", font=font, fill="black")
        second_draw.text((60, 135), "赠品旋转杯", font=font, fill="black")
        second_image.save(second_image_path)

        result = recognize_images([image_path, second_image_path, missing_path], timeout_seconds=20)
        assert result["available"] is True, result
        assert result["error"] is None, result
        assert len(result["items"]) == 3, result

        recognized = result["items"][0]
        assert recognized["ok"] is True, recognized
        normalized_text = re.sub(r"\s+", "", recognized["text"])
        assert "商品审核" in normalized_text, normalized_text
        assert "规格数量" in normalized_text, normalized_text
        assert recognized["line_count"] >= 2, recognized
        assert recognized["lines"][0]["words"], recognized

        second_recognized = result["items"][1]
        assert second_recognized["ok"] is True, second_recognized
        second_text = re.sub(r"\s+", "", second_recognized["text"])
        assert "一箱八罐" in second_text, second_text
        assert "赠品旋转杯" in second_text, second_text

        missing = result["items"][2]
        assert missing["ok"] is False, missing
        assert missing["error"]["code"] == "file_not_found", missing

        print(
            json.dumps(
                {
                    "engine": result["engine"],
                    "language": result["language"],
                    "elapsed_ms": result["elapsed_ms"],
                    "recognized_text": normalized_text,
                    "second_recognized_text": second_text,
                    "missing_file_handled": True,
                },
                ensure_ascii=False,
            )
        )


if __name__ == "__main__":
    main()
