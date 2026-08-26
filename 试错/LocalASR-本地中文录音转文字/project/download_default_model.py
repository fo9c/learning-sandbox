from pathlib import Path

from faster_whisper import WhisperModel


model_dir = Path(__file__).resolve().parent / "models"
model_dir.mkdir(exist_ok=True)

print("正在下载默认 small 模型，下载完成后可离线使用……")
WhisperModel(
    "small",
    device="cpu",
    compute_type="int8",
    download_root=str(model_dir),
)
print(f"默认模型已准备完成：{model_dir}")
