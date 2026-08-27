from __future__ import annotations

import argparse
import errno
import ipaddress
import json
import mimetypes
import secrets
import shutil
import socket
import sys
import threading
import time
import urllib.parse
import uuid
import warnings
import webbrowser
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any

from ai_service import AIConfigurationError, AIRequestError, DeepSeekClient
from audit_engine import MediaInspectionError, run_audit
from rule_service import extract_product_document, generate_task_rules, public_platform_templates
from task_store import TaskNotFoundError, TaskNotReadyError, TaskStore

warnings.filterwarnings("ignore", category=DeprecationWarning, message=".*cgi.*deprecated.*")
import cgi  # noqa: E402  # Python 3.12 standard library; isolated behind the local upload endpoint.


APP_DIR = Path(__file__).resolve().parent
STATIC_DIR = APP_DIR / "static"
DATA_DIR = APP_DIR / "data"
TASKS_DIR = DATA_DIR / "tasks"
SUBMISSIONS_DIR = DATA_DIR / "submissions"
UPLOAD_TMP_DIR = DATA_DIR / "upload_tmp"
FFMPEG_PATH = APP_DIR / "tools" / "ffmpeg.exe"
MAX_UPLOAD_BYTES = 600 * 1024 * 1024
MAX_RULE_REQUEST_BYTES = 15 * 1024 * 1024
MAX_DEMO_REQUEST_BYTES = 16 * 1024
MAX_EMPLOYEE_NOTE_CHARS = 4_000
RULE_GENERATION_COOLDOWN_SECONDS = 4.0
SESSION_HEADER = "X-Audit-Session"
SESSION_TOKEN = secrets.token_urlsafe(32)

TASK_STORE = TaskStore(TASKS_DIR)
AI_CLIENT = DeepSeekClient()
RULE_LOCKS_GUARD = threading.Lock()
RULE_LOCKS: dict[str, threading.Lock] = {}
RULE_LAST_SUCCESS: dict[str, float] = {}


class ExclusiveThreadingHTTPServer(ThreadingHTTPServer):
    """Prevent two local instances from sharing the same port on Windows."""

    allow_reuse_address = False
    allow_reuse_port = False

    def server_bind(self) -> None:
        exclusive_option = getattr(socket, "SO_EXCLUSIVEADDRUSE", None)
        if exclusive_option is not None:
            self.socket.setsockopt(socket.SOL_SOCKET, exclusive_option, 1)
        super().server_bind()


def _is_loopback_host(value: str | None) -> bool:
    if not value:
        return False
    normalized = value.strip().casefold()
    if normalized == "localhost":
        return True
    try:
        return ipaddress.ip_address(normalized).is_loopback
    except ValueError:
        return False


def _rule_lock(task_id: str) -> threading.Lock:
    with RULE_LOCKS_GUARD:
        return RULE_LOCKS.setdefault(task_id, threading.Lock())


class AuditHandler(BaseHTTPRequestHandler):
    server_version = "AuditAssistant/1.1"

    def log_message(self, fmt: str, *args: Any) -> None:
        sys.stdout.write(f"[{self.log_date_time_string()}] {fmt % args}\n")

    def _json(self, payload: Any, status: int = HTTPStatus.OK) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def _error(self, message: str, status: int = HTTPStatus.BAD_REQUEST) -> None:
        self._json({"ok": False, "error": message}, status)

    def _content_length(self, maximum: int) -> int | None:
        raw_value = self.headers.get("Content-Length", "")
        try:
            length = int(raw_value)
        except (TypeError, ValueError):
            self._error("请求缺少有效的 Content-Length")
            return None
        if length <= 0:
            self._error("请求内容为空")
            return None
        if length > maximum:
            self._error("请求内容超过本地安全限制", HTTPStatus.REQUEST_ENTITY_TOO_LARGE)
            return None
        return length

    def _write_request_authorized(self) -> bool:
        host_header = self.headers.get("Host", "")
        parsed_host = urllib.parse.urlparse(f"//{host_header}")
        if not _is_loopback_host(parsed_host.hostname):
            self._error("仅允许通过本机地址访问写接口", HTTPStatus.FORBIDDEN)
            return False
        expected_port = int(self.server.server_address[1])
        try:
            host_port = parsed_host.port or expected_port
        except ValueError:
            self._error("Host 请求头格式不正确", HTTPStatus.FORBIDDEN)
            return False
        if host_port != expected_port:
            self._error("Host 端口与本地服务不一致", HTTPStatus.FORBIDDEN)
            return False

        origin = self.headers.get("Origin")
        if origin:
            parsed_origin = urllib.parse.urlparse(origin)
            try:
                origin_port = parsed_origin.port or (443 if parsed_origin.scheme == "https" else 80)
            except ValueError:
                origin_port = -1
            if (
                parsed_origin.scheme not in {"http", "https"}
                or not _is_loopback_host(parsed_origin.hostname)
                or origin_port != expected_port
            ):
                self._error("拒绝非本机页面触发写操作", HTTPStatus.FORBIDDEN)
                return False

        supplied_token = self.headers.get(SESSION_HEADER, "")
        if not supplied_token or not secrets.compare_digest(supplied_token, SESSION_TOKEN):
            self._error("本机会话已失效，请刷新页面后重试", HTTPStatus.FORBIDDEN)
            return False
        return True

    def _internal_error(self, context: str, exc: Exception) -> None:
        sys.stderr.write(f"[{self.log_date_time_string()}] {context}: {type(exc).__name__}\n")
        self._error(f"{context}，请查看本地服务窗口后重试", HTTPStatus.INTERNAL_SERVER_ERROR)

    @staticmethod
    def _safe_static_path(url_path: str) -> Path | None:
        relative = "index.html" if url_path == "/" else url_path.removeprefix("/static/")
        candidate = (STATIC_DIR / relative).resolve()
        return candidate if STATIC_DIR in candidate.parents and candidate.is_file() else None

    def _send_path(self, path: Path) -> None:
        size = path.stat().st_size
        content_type = mimetypes.guess_type(path.name)[0] or "application/octet-stream"
        range_header = self.headers.get("Range")
        if range_header and range_header.startswith("bytes="):
            start_text, _, end_text = range_header[6:].partition("-")
            try:
                start = int(start_text) if start_text else 0
                end = int(end_text) if end_text else size - 1
                end = min(end, size - 1)
                if start < 0 or start > end:
                    raise ValueError
            except ValueError:
                self.send_error(HTTPStatus.REQUESTED_RANGE_NOT_SATISFIABLE)
                return
            length = end - start + 1
            self.send_response(HTTPStatus.PARTIAL_CONTENT)
            self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
        else:
            start, length = 0, size
            self.send_response(HTTPStatus.OK)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(length))
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        with path.open("rb") as file_obj:
            file_obj.seek(start)
            remaining = length
            while remaining:
                chunk = file_obj.read(min(1024 * 1024, remaining))
                if not chunk:
                    break
                self.wfile.write(chunk)
                remaining -= len(chunk)

    def do_GET(self) -> None:  # noqa: N802
        parsed = urllib.parse.urlparse(self.path)
        path = urllib.parse.unquote(parsed.path)
        try:
            if path == "/api/health":
                self._json(
                    {
                        "ok": True,
                        "service": "审核助手",
                        "ffmpeg_ready": FFMPEG_PATH.is_file(),
                        "ai_configured": AI_CLIENT.configured,
                        "ai_model": AI_CLIENT.config.model,
                        "ai_thinking_mode": "disabled",
                        "task_count": len(TASK_STORE.list()),
                        "session_header": SESSION_HEADER,
                        "session_token": SESSION_TOKEN,
                    }
                )
                return
            if path == "/api/tasks":
                self._json({"ok": True, "tasks": TASK_STORE.list()})
                return
            if path == "/api/platform-rule-templates":
                self._json({"ok": True, **public_platform_templates()})
                return
            if path.startswith("/api/tasks/"):
                task_id = path.removeprefix("/api/tasks/")
                self._json({"ok": True, "task": TASK_STORE.get(task_id)})
                return
            if path.startswith("/api/submissions/") and path.endswith("/result"):
                submission_id = path.removeprefix("/api/submissions/").removesuffix("/result").strip("/")
                result_path = (SUBMISSIONS_DIR / submission_id / "result.json").resolve()
                if SUBMISSIONS_DIR.resolve() not in result_path.parents or not result_path.is_file():
                    self._error("未找到该审核结果", HTTPStatus.NOT_FOUND)
                    return
                self._json(json.loads(result_path.read_text(encoding="utf-8")))
                return
            if path.startswith("/media/task/"):
                rest = path.removeprefix("/media/task/")
                task_id, _, relative = rest.partition("/")
                self._send_path(TASK_STORE.resolve_media(task_id, relative))
                return
            if path.startswith("/media/submission/"):
                rest = path.removeprefix("/media/submission/")
                submission_id, _, relative = rest.partition("/")
                submission_dir = (SUBMISSIONS_DIR / submission_id).resolve()
                candidate = (submission_dir / relative).resolve()
                if SUBMISSIONS_DIR.resolve() not in submission_dir.parents or submission_dir not in candidate.parents or not candidate.is_file():
                    raise TaskNotFoundError(relative)
                self._send_path(candidate)
                return
            static_path = self._safe_static_path(path)
            if static_path:
                self._send_path(static_path)
                return
            self.send_error(HTTPStatus.NOT_FOUND)
        except TaskNotFoundError:
            self._error("请求的任务或文件不存在", HTTPStatus.NOT_FOUND)
        except Exception as exc:  # pragma: no cover - defensive boundary
            self._internal_error("本地服务处理失败", exc)

    def do_POST(self) -> None:  # noqa: N802
        if not self._write_request_authorized():
            return
        parsed = urllib.parse.urlparse(self.path)
        if parsed.path.startswith("/api/tasks/") and parsed.path.endswith("/generate-rules"):
            task_id = parsed.path.removeprefix("/api/tasks/").removesuffix("/generate-rules").strip("/")
            self._handle_rule_generation(task_id)
            return
        if parsed.path == "/api/audit/demo":
            self._handle_demo_audit()
            return
        if parsed.path == "/api/audit":
            self._handle_upload_audit()
            return
        self.send_error(HTTPStatus.NOT_FOUND)

    def _multipart_form(self, content_length: int, content_type: str) -> cgi.FieldStorage:
        return cgi.FieldStorage(
            fp=self.rfile,
            headers=self.headers,
            environ={
                "REQUEST_METHOD": "POST",
                "CONTENT_TYPE": content_type,
                "CONTENT_LENGTH": str(content_length),
            },
            keep_blank_values=True,
        )

    def _handle_rule_generation(self, task_id: str) -> None:
        content_length = self._content_length(MAX_RULE_REQUEST_BYTES)
        if content_length is None:
            return
        content_type = self.headers.get("Content-Type", "")
        if not content_type.startswith("multipart/form-data"):
            self._error("规则生成请求格式不正确")
            return
        lock = _rule_lock(task_id)
        if not lock.acquire(blocking=False):
            self._error("该任务正在生成规则，请等待当前请求完成", HTTPStatus.CONFLICT)
            return
        try:
            with RULE_LOCKS_GUARD:
                elapsed = time.monotonic() - RULE_LAST_SUCCESS.get(task_id, 0.0)
            if elapsed < RULE_GENERATION_COOLDOWN_SECONDS:
                self._error("规则刚刚生成完成，请稍后再试", HTTPStatus.TOO_MANY_REQUESTS)
                return
            TASK_STORE.get(task_id)
            form = self._multipart_form(content_length, content_type)
            raw_product_text = form.getfirst("raw_product_text", "").strip()
            if "product_file" in form:
                upload = form["product_file"]
                if isinstance(upload, list):
                    self._error("一次只能上传一个商品资料附件")
                    return
                if getattr(upload, "filename", ""):
                    attachment_text = extract_product_document(Path(upload.filename).name, upload.file.read())
                    if attachment_text:
                        raw_product_text = f"{raw_product_text}\n\n【附件提取内容】\n{attachment_text}".strip()
            generated = generate_task_rules(
                client=AI_CLIENT,
                raw_product_text=raw_product_text,
                platform_id=form.getfirst("platform_id", "douyin").strip(),
                platform_rules=form.getfirst("platform_rules", ""),
                common_rules=form.getfirst("common_rules", ""),
                custom_rules=form.getfirst("custom_rules", ""),
            )
            task = TASK_STORE.update_generated_rules(
                task_id,
                raw_product_text=raw_product_text,
                generated=generated,
            )
            with RULE_LOCKS_GUARD:
                RULE_LAST_SUCCESS[task_id] = time.monotonic()
            self._json(
                {
                    "ok": True,
                    "task": task,
                    "generation": generated.get("generation_meta", {}),
                    "product_profile": generated.get("product_profile", {}),
                    "shooting_brief": generated.get("shooting_brief", {}),
                    "rule_summary": generated.get("rule_summary", {}),
                    "unresolved_fields": generated.get("unresolved_fields", []),
                    "conflicts": generated.get("conflicts", []),
                }
            )
        except TaskNotFoundError:
            self._error("所选任务不存在", HTTPStatus.NOT_FOUND)
        except AIConfigurationError as exc:
            self._error(str(exc), HTTPStatus.SERVICE_UNAVAILABLE)
        except AIRequestError as exc:
            self._error(str(exc), HTTPStatus.BAD_GATEWAY)
        except ValueError as exc:
            self._error(str(exc), HTTPStatus.UNPROCESSABLE_ENTITY)
        except Exception as exc:
            self._internal_error("规则生成失败", exc)
        finally:
            lock.release()

    def _parse_urlencoded(self) -> dict[str, str] | None:
        length = self._content_length(MAX_DEMO_REQUEST_BYTES)
        if length is None:
            return None
        body = self.rfile.read(length).decode("utf-8")
        parsed = urllib.parse.parse_qs(body)
        return {key: values[0] for key, values in parsed.items() if values}

    @staticmethod
    def _record_rule_source(result: dict[str, Any], *, source: str, ruleset_version: str | None) -> None:
        result["rule_source"] = {
            "mode": source,
            "seed_fallback": source == "verified_seed_fallback",
            "ruleset_version": ruleset_version,
        }
        submission_id = result.get("submission_id")
        if isinstance(submission_id, str):
            result_path = SUBMISSIONS_DIR / submission_id / "result.json"
            if result_path.is_file():
                result_path.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")

    def _handle_demo_audit(self) -> None:
        try:
            fields = self._parse_urlencoded()
            if fields is None:
                return
            task_id = fields.get("task_id", "")
            audit_store = TASK_STORE.demo_view()
            task = audit_store.get(task_id)
            submission = task.get("submission", {})
            source = TASK_STORE.demo_video(task_id)
            employee_note = (fields.get("employee_note") or submission.get("employee_note", "")).strip()
            if len(employee_note) > MAX_EMPLOYEE_NOTE_CHARS:
                self._error("提交备注超过 4000 字符限制", HTTPStatus.UNPROCESSABLE_ENTITY)
                return
            result = run_audit(
                task_store=audit_store,
                task_id=task_id,
                video_path=source,
                original_filename=submission.get("actual_demo_file", source.name),
                employee_id=submission.get("employee_id", "LOCAL"),
                employee_name=submission.get("employee_name", "本机员工"),
                version=str(submission.get("version", 1)),
                employee_note=employee_note,
                submissions_dir=SUBMISSIONS_DIR,
                ffmpeg_path=FFMPEG_PATH,
                sample_mode=True,
            )
            source_mode = task.get("demo_rule_source", "verified_seed_fallback")
            ruleset_version = (
                task.get("rule_generation", {}).get("ruleset_version")
                if source_mode == "active_ruleset"
                else "verified-seed"
            )
            self._record_rule_source(result, source=source_mode, ruleset_version=ruleset_version)
            self._json(
                {
                    "ok": True,
                    "sample_mode": True,
                    "seed_fallback": source_mode == "verified_seed_fallback",
                    "result": result,
                }
            )
        except TaskNotFoundError:
            self._error("内置演示任务或成片不存在", HTTPStatus.NOT_FOUND)
        except MediaInspectionError as exc:
            self._error(str(exc), HTTPStatus.UNPROCESSABLE_ENTITY)
        except Exception as exc:
            self._internal_error("演示审核失败", exc)

    def _handle_upload_audit(self) -> None:
        content_length = self._content_length(MAX_UPLOAD_BYTES)
        if content_length is None:
            return
        content_type = self.headers.get("Content-Type", "")
        if not content_type.startswith("multipart/form-data"):
            self._error("上传格式不正确")
            return

        UPLOAD_TMP_DIR.mkdir(parents=True, exist_ok=True)
        temp_path: Path | None = None
        try:
            form = self._multipart_form(content_length, content_type)
            task_id = form.getfirst("task_id", "").strip()
            employee_note = form.getfirst("employee_note", "").strip()
            if not task_id:
                self._error("未找到当前任务")
                return
            task = TASK_STORE.require_ready(task_id)
            submission = task.get("submission", {})
            if len(employee_note) > MAX_EMPLOYEE_NOTE_CHARS:
                self._error("提交备注超过 4000 字符限制", HTTPStatus.UNPROCESSABLE_ENTITY)
                return
            if "video" not in form:
                self._error("请选择要审核的视频")
                return
            upload = form["video"]
            if isinstance(upload, list) or not getattr(upload, "filename", ""):
                self._error("一次只能上传一个有效视频")
                return
            original_filename = Path(upload.filename).name
            if Path(original_filename).suffix.casefold() != ".mp4":
                self._error("当前版本仅支持 MP4 成片", HTTPStatus.UNPROCESSABLE_ENTITY)
                return
            temp_path = UPLOAD_TMP_DIR / f"upload-{uuid.uuid4().hex}.bin"
            with temp_path.open("wb") as output:
                shutil.copyfileobj(upload.file, output, length=1024 * 1024)
            result = run_audit(
                task_store=TASK_STORE,
                task_id=task_id,
                video_path=temp_path,
                original_filename=original_filename,
                employee_id=submission.get("employee_id", "LOCAL"),
                employee_name=submission.get("employee_name", "本机员工"),
                version=str(submission.get("version", 1)),
                employee_note=employee_note,
                submissions_dir=SUBMISSIONS_DIR,
                ffmpeg_path=FFMPEG_PATH,
                sample_mode=False,
            )
            self._record_rule_source(
                result,
                source="active_ruleset",
                ruleset_version=task.get("rule_generation", {}).get("ruleset_version"),
            )
            self._json({"ok": True, "result": result})
        except TaskNotFoundError:
            self._error("所选任务不存在", HTTPStatus.NOT_FOUND)
        except TaskNotReadyError as exc:
            self._error(str(exc), HTTPStatus.CONFLICT)
        except MediaInspectionError as exc:
            self._error(str(exc), HTTPStatus.UNPROCESSABLE_ENTITY)
        except Exception as exc:
            self._internal_error("视频审核失败", exc)
        finally:
            if temp_path and temp_path.exists():
                temp_path.unlink(missing_ok=True)


def main() -> int:
    parser = argparse.ArgumentParser(description="审核助手本地 Demo")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8765)
    parser.add_argument("--open", action="store_true", help="启动后打开默认浏览器")
    args = parser.parse_args()

    if not _is_loopback_host(args.host):
        print("启动失败：本地演示仅允许监听 127.0.0.1、localhost 或其他环回地址。", file=sys.stderr)
        return 2

    SUBMISSIONS_DIR.mkdir(parents=True, exist_ok=True)
    UPLOAD_TMP_DIR.mkdir(parents=True, exist_ok=True)
    try:
        server = ExclusiveThreadingHTTPServer((args.host, args.port), AuditHandler)
        server.daemon_threads = True
    except OSError as exc:
        if getattr(exc, "winerror", None) == 10048 or exc.errno == errno.EADDRINUSE:
            print(f"启动失败：{args.port} 端口已被占用。请关闭旧的审核助手窗口后重试。", file=sys.stderr)
        else:
            print(f"启动失败：无法监听本机 {args.host}:{args.port}（{type(exc).__name__}）。", file=sys.stderr)
        return 1
    url = f"http://{args.host}:{args.port}"
    print(f"审核助手已启动：{url}")
    print("按 Ctrl+C 可停止本地服务。")
    if args.open:
        threading.Timer(0.8, lambda: webbrowser.open(url)).start()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
