from __future__ import annotations

import os
import queue
import sys
import threading
from pathlib import Path
import tkinter as tk
from tkinter import filedialog, messagebox, ttk


APP_NAME = "本地语音转文字"


def get_app_home() -> Path:
    if getattr(sys, "frozen", False):
        return Path(sys.executable).resolve().parent
    return Path(__file__).resolve().parent


APP_HOME = get_app_home()
MODEL_DIR = APP_HOME / "models"
MODEL_OPTIONS = {
    "轻量模式（普通电脑）": "small",
    "准确模式（速度较慢）": "medium",
}
SUPPORTED_EXTENSIONS = {".m4a", ".mp3", ".wav", ".flac", ".aac", ".mp4"}
INITIAL_PROMPT = (
    "以下是普通话录音。请使用简体中文准确转写，保留自然标点，"
    "不要翻译，不要添加录音中没有的内容。"
)


def build_output_path(input_path: str | Path) -> Path:
    source = Path(input_path)
    return source.with_name(f"{source.stem}_转写.txt")


def collect_text(segments: list[object]) -> str:
    parts = []
    for segment in segments:
        text = str(getattr(segment, "text", "")).strip()
        if text:
            parts.append(text)
    return "\n".join(parts)


def resolve_model_source(model_name: str, model_dir: Path = MODEL_DIR) -> str:
    cache_name = f"models--Systran--faster-whisper-{model_name}"
    snapshots_dir = model_dir / cache_name / "snapshots"
    if snapshots_dir.exists():
        candidates = sorted(
            (
                path
                for path in snapshots_dir.iterdir()
                if path.is_dir()
                and (path / "model.bin").is_file()
                and (path / "config.json").is_file()
            ),
            key=lambda path: path.stat().st_mtime,
            reverse=True,
        )
        if candidates:
            return str(candidates[0])
    return model_name


def transcribe_audio(
    input_path: Path,
    model_name: str,
    events: queue.Queue,
) -> tuple[str, Path]:
    try:
        from faster_whisper import WhisperModel
    except ImportError as exc:
        if getattr(sys, "frozen", False):
            message = "程序组件不完整，请重新解压便携版后再试。"
        else:
            message = "缺少运行依赖，请先双击“安装依赖.bat”。"
        raise RuntimeError(message) from exc

    MODEL_DIR.mkdir(exist_ok=True)
    available_threads = os.cpu_count() or 4
    cpu_threads = max(1, min(8, available_threads - 1))

    model_source = resolve_model_source(model_name)
    if model_source == model_name:
        events.put(("status", "正在加载模型，首次运行需要下载模型……"))
    else:
        events.put(("status", "正在加载本地模型……"))
    model = WhisperModel(
        model_source,
        device="cpu",
        compute_type="int8",
        cpu_threads=cpu_threads,
        download_root=str(MODEL_DIR),
    )

    events.put(("status", "模型已就绪，正在识别中文……"))
    segments_iterator, info = model.transcribe(
        str(input_path),
        language="zh",
        task="transcribe",
        beam_size=5,
        vad_filter=True,
        vad_parameters={"min_silence_duration_ms": 500},
        condition_on_previous_text=True,
        initial_prompt=INITIAL_PROMPT,
    )

    duration = max(float(getattr(info, "duration", 0.0)), 1.0)
    segments = []
    for segment in segments_iterator:
        segments.append(segment)
        progress = min(99, int(float(segment.end) / duration * 100))
        events.put(("progress", progress))

    transcript = collect_text(segments)
    if not transcript:
        raise RuntimeError("没有识别到清晰语音，请检查录音内容或音量。")

    output_path = build_output_path(input_path)
    output_path.write_text(transcript + "\n", encoding="utf-8")
    return transcript, output_path


def run_portable_self_test(audio_path: Path, report_path: Path) -> int:
    try:
        from faster_whisper import WhisperModel
        from faster_whisper.audio import decode_audio

        model_source = resolve_model_source("small")
        if model_source == "small":
            raise RuntimeError("发布包中未找到默认 small 模型。")

        audio = decode_audio(str(audio_path))
        if getattr(audio, "size", 0) == 0:
            raise RuntimeError("测试 M4A 未解码出音频数据。")

        model = WhisperModel(model_source, device="cpu", compute_type="int8")
        segments, _ = model.transcribe(
            str(audio_path),
            language="zh",
            beam_size=1,
            vad_filter=False,
        )
        list(segments)
        report_path.write_text("OK\n", encoding="utf-8")
        return 0
    except Exception as exc:  # noqa: BLE001 - self-test must preserve diagnostics
        report_path.write_text(
            f"ERROR\n{type(exc).__name__}: {exc}\n",
            encoding="utf-8",
        )
        return 1


class TranscriberApp:
    def __init__(self, root: tk.Tk) -> None:
        self.root = root
        self.events: queue.Queue = queue.Queue()
        self.selected_file: Path | None = None
        self.output_path: Path | None = None

        self.file_var = tk.StringVar(value="尚未选择录音文件")
        self.mode_var = tk.StringVar(value=next(iter(MODEL_OPTIONS)))
        self.status_var = tk.StringVar(value="请选择一个 15 分钟左右的中文录音")

        self._configure_window()
        self._configure_styles()
        self._build_ui()
        self.root.after(120, self._poll_events)

    def _configure_window(self) -> None:
        self.root.title(APP_NAME)
        self.root.geometry("780x650")
        self.root.minsize(680, 560)
        self.root.configure(bg="#F4F6F8")

    def _configure_styles(self) -> None:
        style = ttk.Style(self.root)
        style.theme_use("clam")
        style.configure("App.TFrame", background="#F4F6F8")
        style.configure("Card.TFrame", background="#FFFFFF")
        style.configure(
            "Title.TLabel",
            background="#F4F6F8",
            foreground="#111827",
            font=("Microsoft YaHei UI", 24, "bold"),
        )
        style.configure(
            "Subtitle.TLabel",
            background="#F4F6F8",
            foreground="#4B5563",
            font=("Microsoft YaHei UI", 10),
        )
        style.configure(
            "CardTitle.TLabel",
            background="#FFFFFF",
            foreground="#111827",
            font=("Microsoft YaHei UI", 10, "bold"),
        )
        style.configure(
            "Body.TLabel",
            background="#FFFFFF",
            foreground="#4B5563",
            font=("Microsoft YaHei UI", 9),
        )
        style.configure(
            "Status.TLabel",
            background="#FFFFFF",
            foreground="#374151",
            font=("Microsoft YaHei UI", 9),
        )
        style.configure(
            "Primary.TButton",
            background="#1D4ED8",
            foreground="#FFFFFF",
            padding=(20, 11),
            font=("Microsoft YaHei UI", 10, "bold"),
            borderwidth=0,
        )
        style.map(
            "Primary.TButton",
            background=[("disabled", "#9CA3AF"), ("active", "#1E40AF")],
            foreground=[("disabled", "#F3F4F6")],
        )
        style.configure(
            "Secondary.TButton",
            padding=(14, 9),
            font=("Microsoft YaHei UI", 9),
        )
        style.configure(
            "Blue.Horizontal.TProgressbar",
            background="#2563EB",
            troughcolor="#E5E7EB",
            bordercolor="#E5E7EB",
            lightcolor="#2563EB",
            darkcolor="#2563EB",
        )

    def _build_ui(self) -> None:
        outer = ttk.Frame(self.root, style="App.TFrame", padding=(38, 30, 38, 28))
        outer.pack(fill="both", expand=True)

        ttk.Label(outer, text=APP_NAME, style="Title.TLabel").pack(anchor="w")
        ttk.Label(
            outer,
            text="本地处理 · 纯中文 · 不上传录音",
            style="Subtitle.TLabel",
        ).pack(anchor="w", pady=(5, 22))

        card = ttk.Frame(outer, style="Card.TFrame", padding=24)
        card.pack(fill="x")
        card.columnconfigure(0, weight=1)

        ttk.Label(card, text="1. 选择录音", style="CardTitle.TLabel").grid(
            row=0, column=0, sticky="w"
        )
        self.file_label = ttk.Label(
            card,
            textvariable=self.file_var,
            style="Body.TLabel",
            wraplength=520,
        )
        self.file_label.grid(row=1, column=0, sticky="ew", pady=(7, 12))
        self.choose_button = ttk.Button(
            card,
            text="选择 .m4a 文件",
            style="Secondary.TButton",
            command=self._choose_file,
        )
        self.choose_button.grid(row=0, column=1, rowspan=2, padx=(18, 0))

        ttk.Separator(card).grid(row=2, column=0, columnspan=2, sticky="ew", pady=18)

        ttk.Label(card, text="2. 识别模式", style="CardTitle.TLabel").grid(
            row=3, column=0, sticky="w"
        )
        ttk.Label(
            card,
            text="默认模式更适合没有独立显卡的电脑。",
            style="Body.TLabel",
        ).grid(row=4, column=0, sticky="w", pady=(7, 0))
        self.mode_box = ttk.Combobox(
            card,
            textvariable=self.mode_var,
            values=list(MODEL_OPTIONS),
            state="readonly",
            width=23,
            font=("Microsoft YaHei UI", 9),
        )
        self.mode_box.grid(row=3, column=1, rowspan=2, sticky="e", padx=(18, 0))

        self.start_button = ttk.Button(
            card,
            text="开始转写",
            style="Primary.TButton",
            command=self._start_transcription,
            state="disabled",
        )
        self.start_button.grid(
            row=5, column=0, columnspan=2, sticky="ew", pady=(22, 14)
        )

        self.progress = ttk.Progressbar(
            card,
            style="Blue.Horizontal.TProgressbar",
            maximum=100,
            mode="determinate",
        )
        self.progress.grid(row=6, column=0, columnspan=2, sticky="ew")
        ttk.Label(card, textvariable=self.status_var, style="Status.TLabel").grid(
            row=7, column=0, columnspan=2, sticky="w", pady=(9, 0)
        )

        result_header = ttk.Frame(outer, style="App.TFrame")
        result_header.pack(fill="x", pady=(22, 8))
        ttk.Label(result_header, text="转写结果", style="Subtitle.TLabel").pack(
            side="left"
        )
        self.open_button = ttk.Button(
            result_header,
            text="打开结果目录",
            style="Secondary.TButton",
            command=self._open_output_folder,
            state="disabled",
        )
        self.open_button.pack(side="right")
        self.copy_button = ttk.Button(
            result_header,
            text="复制文字",
            style="Secondary.TButton",
            command=self._copy_result,
            state="disabled",
        )
        self.copy_button.pack(side="right", padx=(0, 8))

        text_frame = tk.Frame(
            outer,
            bg="#FFFFFF",
            highlightbackground="#D1D5DB",
            highlightthickness=1,
        )
        text_frame.pack(fill="both", expand=True)
        self.result_text = tk.Text(
            text_frame,
            wrap="word",
            relief="flat",
            borderwidth=0,
            padx=16,
            pady=14,
            bg="#FFFFFF",
            fg="#111827",
            insertbackground="#111827",
            selectbackground="#BFDBFE",
            font=("Microsoft YaHei UI", 10),
            spacing1=2,
            spacing3=5,
        )
        scrollbar = ttk.Scrollbar(text_frame, command=self.result_text.yview)
        self.result_text.configure(yscrollcommand=scrollbar.set)
        scrollbar.pack(side="right", fill="y")
        self.result_text.pack(side="left", fill="both", expand=True)
        self.result_text.insert("1.0", "完成后，文字会显示在这里，并自动保存到录音文件旁边。")
        self.result_text.configure(state="disabled")

    def _choose_file(self) -> None:
        selected = filedialog.askopenfilename(
            title="选择中文录音",
            filetypes=[
                ("M4A 录音", "*.m4a"),
                ("常见音频", "*.m4a *.mp3 *.wav *.flac *.aac"),
                ("所有文件", "*.*"),
            ],
        )
        if not selected:
            return

        path = Path(selected)
        if path.suffix.lower() not in SUPPORTED_EXTENSIONS:
            messagebox.showerror("文件格式不支持", "请选择 m4a、mp3、wav、flac 或 aac 文件。")
            return

        self.selected_file = path
        self.file_var.set(str(path))
        self.status_var.set("文件已选择，可以开始转写")
        self.start_button.configure(state="normal")

    def _start_transcription(self) -> None:
        if self.selected_file is None:
            return

        self._set_busy(True)
        self.output_path = None
        self.progress.stop()
        self.progress.configure(mode="indeterminate", value=0)
        self.progress.start(12)
        self.status_var.set("正在准备……")
        self._set_result_text("")

        model_name = MODEL_OPTIONS[self.mode_var.get()]
        worker = threading.Thread(
            target=self._run_transcription,
            args=(self.selected_file, model_name),
            daemon=True,
        )
        worker.start()

    def _run_transcription(self, input_path: Path, model_name: str) -> None:
        try:
            transcript, output_path = transcribe_audio(
                input_path=input_path,
                model_name=model_name,
                events=self.events,
            )
            self.events.put(("done", transcript, output_path))
        except Exception as exc:  # noqa: BLE001 - surface a clear desktop error
            self.events.put(("error", str(exc)))

    def _poll_events(self) -> None:
        try:
            while True:
                event = self.events.get_nowait()
                kind = event[0]
                if kind == "status":
                    self.status_var.set(event[1])
                elif kind == "progress":
                    if str(self.progress.cget("mode")) != "determinate":
                        self.progress.stop()
                        self.progress.configure(mode="determinate")
                    self.progress.configure(value=event[1])
                    self.status_var.set(f"正在识别中文…… {event[1]}%")
                elif kind == "done":
                    self._handle_done(event[1], event[2])
                elif kind == "error":
                    self._handle_error(event[1])
        except queue.Empty:
            pass
        finally:
            self.root.after(120, self._poll_events)

    def _handle_done(self, transcript: str, output_path: Path) -> None:
        self.progress.stop()
        self.progress.configure(mode="determinate", value=100)
        self.output_path = output_path
        self._set_result_text(transcript)
        self.status_var.set(f"转写完成，已保存：{output_path.name}")
        self._set_busy(False)
        self.copy_button.configure(state="normal")
        self.open_button.configure(state="normal")

    def _handle_error(self, message: str) -> None:
        self.progress.stop()
        self.progress.configure(mode="determinate", value=0)
        self.status_var.set("转写失败，请按提示处理后重试")
        self._set_busy(False)
        messagebox.showerror("转写失败", message)

    def _set_busy(self, busy: bool) -> None:
        state = "disabled" if busy else "normal"
        self.choose_button.configure(state=state)
        self.start_button.configure(
            state="disabled" if busy or self.selected_file is None else "normal"
        )
        self.mode_box.configure(state="disabled" if busy else "readonly")

    def _set_result_text(self, text: str) -> None:
        self.result_text.configure(state="normal")
        self.result_text.delete("1.0", "end")
        self.result_text.insert("1.0", text)
        self.result_text.configure(state="disabled")

    def _copy_result(self) -> None:
        text = self.result_text.get("1.0", "end-1c").strip()
        if not text:
            return
        self.root.clipboard_clear()
        self.root.clipboard_append(text)
        self.status_var.set("文字已复制到剪贴板")

    def _open_output_folder(self) -> None:
        if self.output_path is None:
            return
        os.startfile(self.output_path.parent)  # type: ignore[attr-defined]


def main() -> int:
    if len(sys.argv) == 4 and sys.argv[1] == "--self-test":
        return run_portable_self_test(Path(sys.argv[2]), Path(sys.argv[3]))

    root = tk.Tk()
    TranscriberApp(root)
    root.mainloop()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
