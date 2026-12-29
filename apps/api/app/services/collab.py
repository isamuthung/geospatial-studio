"""Avatar colors, and the public source behind a linked catalog row."""

from __future__ import annotations

import re
from typing import Any
from uuid import UUID

_AVATAR_HEX = re.compile(r"^#[0-9A-Fa-f]{6}$")

PRESENCE_COLORS = (
    "#2563eb",
    "#db2777",
    "#059669",
    "#d97706",
    "#7c3aed",
    "#dc2626",
    "#0891b2",
)


def presence_color(user_id: UUID | str) -> str:
    text = str(user_id)
    acc = 0
    for ch in text:
        acc = (acc * 31 + ord(ch)) & 0xFFFFFFFF
    return PRESENCE_COLORS[acc % len(PRESENCE_COLORS)]


def normalize_avatar_hex(raw: object) -> str | None:
    if not isinstance(raw, str):
        return None
    value = raw.strip()
    if not _AVATAR_HEX.match(value):
        return None
    return value.lower()


def avatar_color_from_prefs(prefs: dict[str, Any] | None, user_id: UUID | str) -> str:
    chosen = normalize_avatar_hex((prefs or {}).get("avatarColor"))
    return chosen or presence_color(user_id)


def avatar_color_for(user: Any) -> str:
    return avatar_color_from_prefs(getattr(user, "preferences", None), user.id)


def avatar_image_from_prefs(prefs: dict[str, Any] | None) -> tuple[bool, str | None]:
    blob = prefs or {}
    has_image = bool(blob.get("avatarImage"))
    raw = blob.get("avatarImageAt")
    stamp = raw if isinstance(raw, str) and raw.strip() else None
    return has_image, stamp


def avatar_image_for(user: Any) -> bool:
    has_image, _ = avatar_image_from_prefs(getattr(user, "preferences", None))
    return has_image


LINKED_PUBLIC_SOURCE_KEY = "linkedPublicSourceId"


def linked_public_source_id(document: dict[str, Any] | None) -> UUID | None:
    """Public catalog id stored on a Group pointer row. Public visibility stays public."""
    raw = (document or {}).get(LINKED_PUBLIC_SOURCE_KEY)
    if raw is None or raw == "":
        return None
    try:
        return UUID(str(raw))
    except (TypeError, ValueError):
        return None
