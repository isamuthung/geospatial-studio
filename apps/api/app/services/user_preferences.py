"""Merge account preferences blobs (color palettes first)."""

from __future__ import annotations

from typing import Any

from app.schemas import UserPreferences

_REPLACE_STORES = ("colorPalettes", "pointIcons", "polygonFills")


def _merge_workspace_views(
    existing: Any,
    incoming: Any,
) -> dict[str, Any]:
    """Per-project merge so a tab save does not wipe other projects."""
    out: dict[str, Any] = {}
    if isinstance(existing, dict):
        for key, value in existing.items():
            out[str(key)] = dict(value) if isinstance(value, dict) else value
    if not isinstance(incoming, dict):
        return out
    for project_id, view in incoming.items():
        pid = str(project_id)
        if view is None:
            out.pop(pid, None)
            continue
        if isinstance(view, dict):
            prev = out.get(pid)
            merged = dict(prev) if isinstance(prev, dict) else {}
            merged.update(view)
            out[pid] = merged
    return out


def merge_user_preferences(existing: dict | None, patch: UserPreferences) -> dict[str, Any]:
    """Shallow-merge top-level preference keys. Known stores replace when set."""
    base: dict[str, Any] = dict(existing or {})
    data = patch.model_dump(exclude_none=True)
    for key in _REPLACE_STORES:
        if key in data:
            base[key] = data[key]
    if "workspaceViews" in data:
        base["workspaceViews"] = _merge_workspace_views(
            base.get("workspaceViews"),
            data["workspaceViews"],
        )
    for key, value in data.items():
        if key in _REPLACE_STORES or key == "workspaceViews":
            continue
        base[key] = value
    return base
