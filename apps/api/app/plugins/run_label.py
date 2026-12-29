"""Optional run label for plug-in result layer titles."""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Any


def default_run_label(*, run_index: int, when: datetime | None = None) -> str:
    stamp = when or datetime.now(UTC)
    local = stamp.astimezone()
    hour = local.hour % 12 or 12
    suffix = "p" if local.hour >= 12 else "a"
    time_bit = f"{local.strftime('%b')} {local.day}, {hour}:{local.strftime('%M')}{suffix}"
    return f"Run {max(1, int(run_index))} · {time_bit}"


def resolve_run_label(config: dict[str, Any] | None, *, run_index: int, when: datetime | None = None) -> str:
    raw = ""
    if isinstance(config, dict):
        value = config.get("runLabel")
        if isinstance(value, str):
            raw = value.strip()
    if raw:
        return raw[:120]
    return default_run_label(run_index=run_index, when=when)


def titled_output(run_label: str, output_label: str) -> str:
    base = (output_label or "Result").strip() or "Result"
    label = (run_label or "").strip()
    if not label:
        return base[:300]
    return f"{label} · {base}"[:300]


def run_label_from_request(request_json: dict[str, Any] | None) -> str | None:
    req = request_json if isinstance(request_json, dict) else {}
    direct = req.get("runLabel")
    if isinstance(direct, str) and direct.strip():
        return direct.strip()
    config = req.get("config") if isinstance(req.get("config"), dict) else {}
    nested = config.get("runLabel")
    if isinstance(nested, str) and nested.strip():
        return nested.strip()
    return None
