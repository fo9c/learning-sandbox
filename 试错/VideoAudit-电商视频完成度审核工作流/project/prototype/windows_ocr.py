from __future__ import annotations

import json
import os
import shutil
import subprocess
import time
from pathlib import Path
from typing import Any, Iterable


ENGINE_NAME = "Windows.Media.Ocr"
DEFAULT_LANGUAGE = "zh-Hans-CN"
DEFAULT_TIMEOUT_SECONDS = 45.0
HELPER_PATH = Path(__file__).with_name("windows_ocr_helper.ps1")


def _failure(
    code: str,
    message: str,
    *,
    language: str,
    elapsed_ms: int = 0,
) -> dict[str, Any]:
    return {
        "available": False,
        "engine": ENGINE_NAME,
        "language": language,
        "available_languages": [],
        "items": [],
        "error": {"code": code, "message": message},
        "elapsed_ms": elapsed_ms,
    }


def _powershell_executable(explicit_path: str | os.PathLike[str] | None) -> str | None:
    if explicit_path:
        candidate = Path(explicit_path)
        return str(candidate) if candidate.is_file() else None

    system_root = os.environ.get("SystemRoot") or os.environ.get("WINDIR") or r"C:\Windows"
    candidate = Path(system_root) / "System32" / "WindowsPowerShell" / "v1.0" / "powershell.exe"
    if candidate.is_file():
        return str(candidate)
    return shutil.which("powershell.exe") or shutil.which("powershell")


def _absolute_paths(image_paths: Iterable[str | os.PathLike[str]]) -> list[str]:
    return [str(Path(os.fspath(path)).expanduser().resolve(strict=False)) for path in image_paths]


def recognize_images(
    image_paths: Iterable[str | os.PathLike[str]],
    *,
    language: str = DEFAULT_LANGUAGE,
    timeout_seconds: float = DEFAULT_TIMEOUT_SECONDS,
    powershell_executable: str | os.PathLike[str] | None = None,
) -> dict[str, Any]:
    """Recognize a batch of local images with the Windows built-in OCR engine.

    One PowerShell/WinRT process handles the complete batch. Operational failures
    are returned as structured data instead of raising, so callers can fall back
    to evidence-assisted review without turning a video audit into a server error.
    """

    started = time.perf_counter()
    language = str(language or DEFAULT_LANGUAGE)

    if os.name != "nt":
        return _failure("unsupported_platform", "Windows OCR is only available on Windows.", language=language)
    if timeout_seconds <= 0:
        return _failure("invalid_timeout", "timeout_seconds must be greater than zero.", language=language)
    if not HELPER_PATH.is_file():
        return _failure("helper_missing", f"OCR helper is missing: {HELPER_PATH}", language=language)

    powershell = _powershell_executable(powershell_executable)
    if not powershell:
        return _failure("powershell_missing", "Windows PowerShell was not found.", language=language)

    try:
        paths = _absolute_paths(image_paths)
    except (TypeError, ValueError, OSError) as exc:
        return _failure("invalid_path", str(exc), language=language)

    request_bytes = json.dumps(
        {"language": language, "paths": paths},
        ensure_ascii=False,
        separators=(",", ":"),
    ).encode("utf-8")
    command = [
        powershell,
        "-NoLogo",
        "-NoProfile",
        "-NonInteractive",
        "-ExecutionPolicy",
        "Bypass",
        "-File",
        str(HELPER_PATH),
    ]

    creation_flags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
    try:
        completed = subprocess.run(
            command,
            input=request_bytes,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            timeout=float(timeout_seconds),
            check=False,
            creationflags=creation_flags,
        )
    except subprocess.TimeoutExpired:
        elapsed_ms = round((time.perf_counter() - started) * 1000)
        return _failure(
            "timeout",
            f"Windows OCR exceeded the {timeout_seconds:g} second batch timeout.",
            language=language,
            elapsed_ms=elapsed_ms,
        )
    except OSError as exc:
        elapsed_ms = round((time.perf_counter() - started) * 1000)
        return _failure("process_start_failed", str(exc), language=language, elapsed_ms=elapsed_ms)

    elapsed_ms = round((time.perf_counter() - started) * 1000)
    stdout = completed.stdout.decode("utf-8", errors="replace").lstrip("\ufeff").strip()
    stderr = completed.stderr.decode("utf-8", errors="replace").strip()

    if not stdout:
        message = stderr[:500] or f"Windows OCR helper exited with code {completed.returncode}."
        return _failure("empty_response", message, language=language, elapsed_ms=elapsed_ms)

    try:
        response = json.loads(stdout)
    except json.JSONDecodeError as exc:
        detail = stderr[:300] or stdout[:300]
        return _failure(
            "invalid_response",
            f"The OCR helper returned invalid JSON: {exc}. Output: {detail}",
            language=language,
            elapsed_ms=elapsed_ms,
        )

    if not isinstance(response, dict):
        return _failure(
            "invalid_response",
            "The OCR helper response must be a JSON object.",
            language=language,
            elapsed_ms=elapsed_ms,
        )

    response.setdefault("available", False)
    response.setdefault("engine", ENGINE_NAME)
    response.setdefault("language", language)
    response.setdefault("available_languages", [])
    response.setdefault("items", [])
    response.setdefault("error", None)
    response["elapsed_ms"] = elapsed_ms

    if completed.returncode != 0 and response.get("error") is None:
        response["available"] = False
        response["error"] = {
            "code": "helper_exit_failed",
            "message": stderr[:500] or f"Windows OCR helper exited with code {completed.returncode}.",
        }
    return response


def probe_windows_ocr(
    *,
    language: str = DEFAULT_LANGUAGE,
    timeout_seconds: float = 10.0,
) -> dict[str, Any]:
    """Check whether the requested Windows OCR language engine can initialize."""

    return recognize_images([], language=language, timeout_seconds=timeout_seconds)


__all__ = ["probe_windows_ocr", "recognize_images"]

