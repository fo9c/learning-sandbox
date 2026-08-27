from __future__ import annotations

import json
import os
import time
import urllib.error
import urllib.parse
import urllib.request
from dataclasses import dataclass
from pathlib import Path
from typing import Any


LOCAL_ENV_PATH = Path(__file__).resolve().parent / ".env.local"
ALLOWED_LOCAL_ENV_KEYS = {
    "DEEPSEEK_API_KEY",
    "DEEPSEEK_BASE_URL",
    "DEEPSEEK_MODEL",
    "DEEPSEEK_TIMEOUT_SECONDS",
}


def load_local_environment(path: Path = LOCAL_ENV_PATH) -> None:
    """Load local secrets without overriding an explicit process environment."""
    if not path.is_file():
        return
    for raw_line in path.read_text(encoding="utf-8-sig").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        key = key.strip()
        if key not in ALLOWED_LOCAL_ENV_KEYS:
            continue
        value = value.strip()
        if len(value) >= 2 and value[0] == value[-1] and value[0] in {"'", '"'}:
            value = value[1:-1]
        os.environ.setdefault(key, value)


class AIConfigurationError(RuntimeError):
    """Raised when the local demo has no usable model configuration."""


class AIRequestError(RuntimeError):
    """Raised when the remote model cannot return a validated response."""


class _AIResponseValidationError(ValueError):
    """Internal marker for retryable malformed or incomplete model output."""


@dataclass(frozen=True)
class DeepSeekConfig:
    api_key: str
    base_url: str
    model: str
    timeout_seconds: int = 90

    @classmethod
    def from_environment(cls) -> "DeepSeekConfig":
        load_local_environment()
        timeout_text = os.environ.get("DEEPSEEK_TIMEOUT_SECONDS", "90").strip()
        try:
            timeout_seconds = max(10, min(int(timeout_text), 300))
        except ValueError:
            timeout_seconds = 90
        return cls(
            api_key=os.environ.get("DEEPSEEK_API_KEY", "").strip(),
            base_url=os.environ.get("DEEPSEEK_BASE_URL", "https://api.deepseek.com").strip().rstrip("/"),
            model=os.environ.get("DEEPSEEK_MODEL", "deepseek-v4-flash").strip(),
            timeout_seconds=timeout_seconds,
        )

    @property
    def configured(self) -> bool:
        return bool(self.api_key and self.base_url and self.model)


class DeepSeekClient:
    """Small dependency-free DeepSeek client for strict JSON tasks.

    The project intentionally uses V4 Flash in non-thinking mode. DeepSeek's
    current API maps `low` reasoning effort to `high`, so the reliable way to
    meet the low-latency requirement is to disable thinking explicitly.
    """

    def __init__(self, config: DeepSeekConfig | None = None) -> None:
        self.config = config or DeepSeekConfig.from_environment()

    @property
    def configured(self) -> bool:
        return self.config.configured

    def _endpoint(self) -> str:
        parsed = urllib.parse.urlparse(self.config.base_url)
        if parsed.scheme != "https" or parsed.hostname != "api.deepseek.com":
            raise AIConfigurationError("DeepSeek 服务地址必须使用官方 HTTPS 地址 https://api.deepseek.com")
        if parsed.username or parsed.password or parsed.query or parsed.fragment:
            raise AIConfigurationError("DeepSeek 服务地址格式不正确")
        base_path = parsed.path.rstrip("/")
        if base_path not in {"", "/v1"}:
            raise AIConfigurationError("DeepSeek 服务地址仅支持官方根地址或 /v1 兼容地址")
        if self.config.model not in {"deepseek-v4-flash", "deepseek-v4-pro"}:
            raise AIConfigurationError("DeepSeek 模型仅支持 deepseek-v4-flash 或 deepseek-v4-pro")
        return f"{self.config.base_url}/chat/completions"

    @staticmethod
    def _validated_response(response_payload: Any) -> tuple[dict[str, Any], dict[str, Any]]:
        if not isinstance(response_payload, dict):
            raise _AIResponseValidationError("响应顶层不是 JSON object")
        choices = response_payload.get("choices")
        if not isinstance(choices, list) or not choices or not isinstance(choices[0], dict):
            raise _AIResponseValidationError("响应缺少 choices")
        choice = choices[0]
        finish_reason = choice.get("finish_reason")
        if finish_reason != "stop":
            raise _AIResponseValidationError(f"生成未正常结束（{finish_reason or 'unknown'}）")
        message = choice.get("message")
        if not isinstance(message, dict) or not isinstance(message.get("content"), str):
            raise _AIResponseValidationError("响应缺少文本 content")
        content = message["content"].strip()
        if not content:
            raise _AIResponseValidationError("模型返回空内容")
        parsed = json.loads(content)
        if not isinstance(parsed, dict):
            raise _AIResponseValidationError("模型 JSON 顶层必须是 object")
        usage = response_payload.get("usage")
        return parsed, usage if isinstance(usage, dict) else {}

    def complete_json(
        self,
        *,
        system_prompt: str,
        user_prompt: str,
        max_tokens: int = 6000,
        retries: int = 2,
    ) -> tuple[dict[str, Any], dict[str, Any]]:
        if not self.config.configured:
            raise AIConfigurationError(
                "DeepSeek API 尚未配置。请先设置 DEEPSEEK_API_KEY，再重新启动审核助手。"
            )

        endpoint = self._endpoint()

        payload = {
            "model": self.config.model,
            "messages": [
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_prompt},
            ],
            "thinking": {"type": "disabled"},
            "response_format": {"type": "json_object"},
            "temperature": 0.1,
            "max_tokens": max_tokens,
            "stream": False,
        }
        request_body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        last_error = "未知错误"
        for attempt in range(retries + 1):
            try:
                request = urllib.request.Request(
                    endpoint,
                    data=request_body,
                    headers={
                        "Authorization": f"Bearer {self.config.api_key}",
                        "Content-Type": "application/json",
                        "Accept": "application/json",
                    },
                    method="POST",
                )
                with urllib.request.urlopen(request, timeout=self.config.timeout_seconds) as response:
                    response_bytes = response.read(2 * 1024 * 1024 + 1)
                    request_id = response.headers.get("x-request-id")
                if len(response_bytes) > 2 * 1024 * 1024:
                    raise _AIResponseValidationError("响应超过 2MB 安全限制")
                response_payload = json.loads(response_bytes.decode("utf-8"))
                parsed, usage = self._validated_response(response_payload)
                return parsed, {
                    "model": response_payload.get("model", self.config.model),
                    "prompt_tokens": usage.get("prompt_tokens"),
                    "completion_tokens": usage.get("completion_tokens"),
                    "total_tokens": usage.get("total_tokens"),
                    "request_id": request_id,
                }
            except urllib.error.HTTPError as exc:
                last_error = f"上游服务返回 HTTP {exc.code}"
                retryable = exc.code == 429 or exc.code >= 500
                if not retryable or attempt >= retries:
                    break
            except (urllib.error.URLError, TimeoutError) as exc:
                last_error = f"网络连接失败（{type(exc).__name__}）"
                if attempt >= retries:
                    break
            except (_AIResponseValidationError, TypeError, UnicodeDecodeError, json.JSONDecodeError) as exc:
                last_error = f"模型响应未通过校验：{exc}"
                if attempt >= retries:
                    break
            time.sleep(1.2 * (attempt + 1))

        raise AIRequestError(f"DeepSeek 请求失败：{last_error}")
