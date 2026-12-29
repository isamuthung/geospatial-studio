"""Single OpenAI chat-completions adapter. Swap vendor here later.

Env `CATALOG_AI_MODEL` is the LLM model alias (not catalog-only).
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

import httpx

from app.config import get_settings
from app.services.usage.ledger import (
    ProviderDisabled,
    assert_provider_enabled,
    record_event,
    require_credits,
)


@dataclass
class ChatCompletionResult:
    content: str
    model: str
    usage: dict[str, int] = field(default_factory=dict)
    status_code: int = 200
    raw: dict[str, Any] = field(default_factory=dict)


class LlmNotConfigured(RuntimeError):
    pass


class LlmHttpError(RuntimeError):
    def __init__(self, status_code: int, detail: str):
        super().__init__(detail)
        self.status_code = status_code
        self.detail = detail


def llm_model() -> str:
    settings = get_settings()
    return (getattr(settings, "catalog_ai_model", None) or "gpt-4o-mini").strip()


def llm_configured() -> bool:
    return bool((get_settings().openai_api_key or "").strip())


async def chat_completions(
    *,
    messages: list[dict[str, str]],
    temperature: float = 0,
    max_tokens: int | None = None,
    response_format: dict[str, Any] | None = None,
    timeout: float = 60.0,
) -> ChatCompletionResult:
    settings = get_settings()
    key = (settings.openai_api_key or "").strip()
    if not key:
        raise LlmNotConfigured("OpenAI is not configured")

    await assert_provider_enabled("openai")
    await require_credits("llm.chat", estimate=400)

    payload: dict[str, Any] = {
        "model": llm_model(),
        "messages": messages,
        "temperature": temperature,
    }
    if max_tokens is not None:
        payload["max_tokens"] = int(max_tokens)
    if response_format is not None:
        payload["response_format"] = response_format

    try:
        async with httpx.AsyncClient(timeout=timeout) as client:
            response = await client.post(
                "https://api.openai.com/v1/chat/completions",
                headers={
                    "Authorization": f"Bearer {key}",
                    "Content-Type": "application/json",
                },
                json=payload,
            )
            if response.status_code == 400 and "max_tokens" in payload:
                retry = {k: v for k, v in payload.items() if k != "max_tokens"}
                response = await client.post(
                    "https://api.openai.com/v1/chat/completions",
                    headers={
                        "Authorization": f"Bearer {key}",
                        "Content-Type": "application/json",
                    },
                    json=retry,
                )
    except httpx.HTTPError as exc:
        await record_event(
            "llm.chat",
            "openai",
            units=0,
            ok=False,
            meta={"error": type(exc).__name__},
        )
        raise LlmHttpError(502, f"OpenAI unreachable: {exc}") from exc
    except ProviderDisabled:
        raise

    try:
        body = response.json()
    except ValueError:
        body = {}
    usage = body.get("usage") if isinstance(body.get("usage"), dict) else {}
    tokens = 0
    for key_u in ("total_tokens", "prompt_tokens", "completion_tokens"):
        if isinstance(usage.get(key_u), (int, float)):
            if key_u == "total_tokens":
                tokens = int(usage[key_u])
                break
            tokens += int(usage[key_u])
    if not tokens:
        tokens = int(usage.get("total_tokens") or 0)

    ok = response.status_code < 400
    await record_event(
        "llm.chat",
        "openai",
        units=tokens or (1 if ok else 0),
        ok=ok,
        meta={"http": response.status_code, "usage": usage, **({"error": response.text[:240]} if not ok else {})},
    )
    if not ok:
        raise LlmHttpError(response.status_code, (response.text or "")[:400])

    content = ""
    try:
        content = str(body["choices"][0]["message"]["content"] or "")
    except (KeyError, IndexError, TypeError):
        content = ""
    return ChatCompletionResult(
        content=content,
        model=str(body.get("model") or llm_model()),
        usage={k: int(v) for k, v in usage.items() if isinstance(v, (int, float))},
        status_code=response.status_code,
        raw=body if isinstance(body, dict) else {},
    )
