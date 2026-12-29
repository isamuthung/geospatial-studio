"""Prefixes and profile choice for slots of kind `any`. No plug-in-specific rules."""

from __future__ import annotations

import re
from typing import Any

from app.plugins.manifest import Profile

_PREFIX = re.compile(r"^[a-z][a-z0-9_]{0,15}$")
_RASTER = {"raster_continuous", "raster_categorical"}
_VECTOR = {"polygon", "line", "point"}


def prefix_ok(value: str) -> bool:
    return bool(_PREFIX.fullmatch(value or ""))


def derive_prefix(name: str, taken: set[str]) -> str:
    """A free prefix from a layer name. `taken` includes reserved prefixes."""
    text = re.sub(r"[^a-z0-9]+", "_", (name or "").lower())
    text = re.sub(r"^[^a-z]+", "", text).strip("_")
    if not text:
        text = "layer"
    text = text[:16].rstrip("_") or "layer"
    if text not in taken and prefix_ok(text):
        return text
    number = 2
    while number < 1000:
        suffix = f"_{number}"
        base = text[: 16 - len(suffix)].rstrip("_") or "l"
        candidate = f"{base}{suffix}"[:16]
        if candidate not in taken and prefix_ok(candidate):
            return candidate
        number += 1
    return "layer"


def accept_kinds(layer_kind: str, geometry: str | None) -> set[str]:
    if layer_kind == "raster":
        return set(_RASTER)
    if geometry in _VECTOR:
        return {geometry}
    return set(_VECTOR)


def profile_accepts(profile: Profile, layer_kind: str, geometry: str | None) -> bool:
    return bool(accept_kinds(layer_kind, geometry) & set(profile.accepts))


def fallback_profile(profiles: list[Profile], layer_kind: str, geometry: str | None) -> Profile | None:
    kinds = accept_kinds(layer_kind, geometry)
    for profile in profiles:
        if kinds & set(profile.fallback_for) and profile_accepts(profile, layer_kind, geometry):
            return profile
    for profile in profiles:
        if profile_accepts(profile, layer_kind, geometry):
            return profile
    return None


def propose_prefix(name: str, default_prefix: str | None, taken: set[str]) -> str:
    if default_prefix and prefix_ok(default_prefix) and default_prefix not in taken:
        return default_prefix
    return derive_prefix(name, taken)


def entry_radius(slot: Any, profile_id: str | None) -> float | None:
    """Clip radius for one entry. A profile's own radius wins, including null (the study area)."""
    profile = next((item for item in slot.profiles if isinstance(item, Profile) and item.id == profile_id), None)
    if profile is not None and "context_radius_m" in profile.model_fields_set:
        return profile.context_radius_m
    return slot.context_radius_m
