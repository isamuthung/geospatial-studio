"""Read-only class legend stored on a raster catalog source at ingest."""

from __future__ import annotations

import re
from typing import Any
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from app.models import CatalogSource, GroupMember, User

MAX_COLUMNS = 12
MAX_COLUMN_LEN = 48
MAX_VALUE_LEN = 200
_HEX = re.compile(r"^#?([0-9a-fA-F]{6})$")
_SHORT_HEX = re.compile(r"^#?([0-9a-fA-F]{3})$")


def visibility_of(source: CatalogSource) -> str:
    raw = getattr(source, "visibility", None)
    return raw.value if hasattr(raw, "value") else str(raw or "")


def normalize_hex(raw: str) -> str | None:
    text = (raw or "").strip()
    if text.startswith("#"):
        match = _HEX.match(text)
        if match:
            return f"#{match.group(1).lower()}"
        short = _SHORT_HEX.match(text)
        if not short:
            return None
        chars = short.group(1)
        return f"#{''.join(ch * 2 for ch in chars).lower()}"
    # A bare 6-digit token is a color only when it contains a letter.
    # All-digit tokens are class codes (154 must not become #115544).
    match = _HEX.match(text)
    if match and re.search(r"[a-fA-F]", match.group(1)):
        return f"#{match.group(1).lower()}"
    return None


def normalize_code(raw: str) -> str | None:
    text = (raw or "").strip()
    if not text or normalize_hex(text):
        return None
    if not re.fullmatch(r"\d+", text):
        return None
    try:
        value = int(text)
    except ValueError:
        return None
    if value <= 0 or value > 2_000_000_000:
        return None
    return str(value)


def legend_from_document(doc: dict | None) -> dict[str, Any]:
    raster = (doc or {}).get("raster") if isinstance(doc, dict) else None
    raw = raster.get("legend") if isinstance(raster, dict) else None
    if not isinstance(raw, dict):
        return {"columns": [], "entries": {}, "source": "none", "charts": []}
    columns = _clean_columns(raw.get("columns"))
    incoming = raw.get("entries") if isinstance(raw.get("entries"), dict) else {}
    entries: dict[str, list[str]] = {}
    for key, values in incoming.items():
        code = normalize_code(str(key))
        if not code:
            continue
        entries[code] = _clean_values(values, len(columns))
    source = raw.get("source") if isinstance(raw, dict) else None
    if source not in {"attribute_table", "categories"}:
        source = "attribute_table" if columns else "none"
    charts: list[str] = []
    raw_charts = raw.get("charts") if isinstance(raw, dict) else None
    if isinstance(raw_charts, list):
        for item in raw_charts:
            name = str(item or "").strip()
            if name in columns and name not in charts:
                charts.append(name)
    return {
        "columns": columns,
        "entries": entries,
        "source": source,
        "charts": charts[:2],
    }


async def user_in_source_group(
    db: AsyncSession, source: CatalogSource, user: User
) -> bool:
    if source.group_id is None:
        return False
    return await _group_role(db, source.group_id, user.id) is not None


async def user_can_read_raster_source(
    db: AsyncSession, source: CatalogSource, user: User
) -> bool:
    return source is not None and user is not None


def legend_for_codes(legend: dict[str, Any], codes: set[str]) -> dict[str, Any]:
    """Keep attribute rows for the class codes actually listed."""
    entries = legend.get("entries") if isinstance(legend.get("entries"), dict) else {}
    if not codes or not entries:
        return legend
    return {
        **legend,
        "entries": {code: entries[code] for code in codes if code in entries},
    }


async def legend_view(
    db: AsyncSession, source: CatalogSource | None, _user: User
) -> dict[str, Any]:
    if source is None:
        return {
            "legend": {"columns": [], "entries": {}, "source": "none", "charts": []},
            "visibility": None,
            "sourceId": None,
        }
    return {
        "legend": legend_from_document(source.document),
        "visibility": visibility_of(source),
        "sourceId": str(source.id),
    }


async def _group_role(
    db: AsyncSession, group_id: UUID, user_id: UUID
) -> str | None:
    role = await db.scalar(
        select(GroupMember.role).where(
            GroupMember.group_id == group_id,
            GroupMember.user_id == user_id,
        )
    )
    return str(role) if role else None


def _clean_columns(raw: Any) -> list[str]:
    if not isinstance(raw, list):
        return []
    columns: list[str] = []
    seen: set[str] = set()
    for item in raw:
        name = " ".join(str(item or "").split()).strip()[:MAX_COLUMN_LEN]
        if not name:
            continue
        base = name
        n = 2
        while name.lower() in seen:
            name = f"{base[: MAX_COLUMN_LEN - 4]} {n}"[:MAX_COLUMN_LEN]
            n += 1
        seen.add(name.lower())
        columns.append(name)
        if len(columns) >= MAX_COLUMNS:
            break
    return columns


def _clean_values(raw: Any, width: int) -> list[str]:
    values = raw if isinstance(raw, list) else []
    cleaned = [
        " ".join(str(item or "").split()).strip()[:MAX_VALUE_LEN] for item in values
    ]
    if len(cleaned) < width:
        cleaned.extend([""] * (width - len(cleaned)))
    return cleaned[:width]
