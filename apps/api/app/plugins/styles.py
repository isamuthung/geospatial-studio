"""Turn a plug-in report's style hints into the map's existing symbology.

YlOrRd is the platform ramp ramp-ylorrd. A ramp the map does not have uses
the default sequential ramp. Hint types other than graduated and categorical
are skipped and named in the notes.
"""

from __future__ import annotations

import json
from functools import lru_cache
from pathlib import Path
from typing import Any

_DEFAULT_SEQUENTIAL = "ramp-viridis"
_DEFAULT_CATEGORICAL = "ramp-spectral"
_ALIASES = {"ylorrd": "ramp-ylorrd"}
_METHODS = {"equal", "quantile", "jenks", "defined", "stddev"}
_SIMPLE = {
    "fillColor": "#3d7ea6",
    "fillOpacity": 0.55,
    "strokeColor": "#1f4e68",
    "strokeWidth": 0.75,
    "strokeOpacity": 0.85,
    "strokeEnabled": True,
}


@lru_cache(maxsize=1)
def _ramps() -> dict[str, dict[str, Any]]:
    path = Path(__file__).with_name("platform_ramps.json")
    payload = json.loads(path.read_text(encoding="utf-8"))
    rows = payload.get("ramps") if isinstance(payload, dict) else None
    found: dict[str, dict[str, Any]] = {}
    if isinstance(rows, list):
        for row in rows:
            if isinstance(row, dict) and isinstance(row.get("id"), str):
                found[row["id"]] = row
    return found


def default_sequential_id() -> str:
    for ramp in _ramps().values():
        if ramp.get("defaultStarred"):
            return str(ramp["id"])
    return _DEFAULT_SEQUENTIAL


def resolve_ramp(name: str | None) -> tuple[str, bool]:
    """Return the platform ramp id and whether the requested name was known."""
    raw = (name or "").strip()
    if not raw:
        return default_sequential_id(), True
    key = raw.lower().replace("-", "").replace("_", "").replace(" ", "")
    aliased = _ALIASES.get(key)
    if aliased and aliased in _ramps():
        return aliased, True
    if raw in _ramps():
        return raw, True
    if f"ramp-{raw.lower()}" in _ramps():
        return f"ramp-{raw.lower()}", True
    fallback = default_sequential_id()
    return fallback, False


def sample_ramp(ramp_id: str, count: int) -> list[str]:
    ramp = _ramps().get(ramp_id) or _ramps().get(default_sequential_id()) or {}
    stops = [str(color) for color in ramp.get("stops") or ["#440154", "#fde725"]]
    n = max(2, min(12, int(count or 5)))
    if len(stops) == 1:
        return [stops[0]] * n
    colors = []
    for index in range(n):
        pos = 0 if n == 1 else index / (n - 1) * (len(stops) - 1)
        lo = int(pos)
        hi = min(len(stops) - 1, lo + 1)
        colors.append(_mix(stops[lo], stops[hi], pos - lo))
    return colors


def class_breaks(values: list[float], classes: int, method: str) -> tuple[list[float], str]:
    """Equal-interval or quantile edges. Other methods are drawn as equal intervals."""
    clean = sorted(value for value in values if isinstance(value, (int, float)) and value == value)
    n = max(2, min(12, int(classes or 5)))
    if len(set(clean)) < 2:
        return [], "equal"
    n = min(n, len(set(clean)))
    used = method if method in {"equal", "quantile"} else "equal"
    lo, hi = clean[0], clean[-1]
    if used == "quantile":
        edges = []
        for index in range(1, n):
            slot = int(round((len(clean) - 1) * index / n))
            edges.append(float(clean[min(slot, len(clean) - 1)]))
    else:
        step = (hi - lo) / n
        edges = [lo + step * index for index in range(1, n)]
    out: list[float] = []
    for edge in edges:
        if not out or edge > out[-1]:
            out.append(float(edge))
    return out, used


def geometry_kind(raw: str | None) -> str:
    text = (raw or "").upper()
    if "POINT" in text:
        return "circle"
    if "LINE" in text:
        return "line"
    return "fill"


def _coerce_hint_values(raw: Any) -> list[int | str]:
    """Keep ints and non-empty strings from a style-hint visible_values list."""
    if not isinstance(raw, list):
        return []
    out: list[int | str] = []
    for item in raw:
        if isinstance(item, bool):
            continue
        if isinstance(item, int):
            out.append(item)
        elif isinstance(item, float) and item == int(item):
            out.append(int(item))
        elif isinstance(item, str) and item.strip():
            out.append(item.strip())
    return out


def _apply_open_hints(style: dict[str, Any], hint: dict[str, Any]) -> None:
    """Attach optional open-on hints. Unknown hint keys are ignored."""
    visible = _coerce_hint_values(hint.get("visible_values"))
    if visible:
        style["visibleValues"] = visible
        categorical = style.get("categorical")
        if isinstance(categorical, dict):
            categorical["visibleValues"] = list(visible)
    hour = hint.get("show_hour")
    if isinstance(hour, bool):
        return
    if isinstance(hour, (int, float)) and hour == hour:
        style["showHour"] = float(hour)


def style_hint_options(report: dict[str, Any] | None) -> dict[str, dict[str, Any]]:
    """Per-layer open-on options from report style_hints (visible_values, show_hour).

    Unknown keys on a hint are ignored. Layers without those keys are omitted.
    """
    hints = report.get("style_hints") if isinstance(report, dict) else None
    if not isinstance(hints, list):
        return {}
    out: dict[str, dict[str, Any]] = {}
    for hint in hints:
        if not isinstance(hint, dict):
            continue
        layer = str(hint.get("layer") or "").strip()
        if not layer:
            continue
        row: dict[str, Any] = {}
        visible = _coerce_hint_values(hint.get("visible_values"))
        if visible:
            row["visible_values"] = visible
        hour = hint.get("show_hour")
        if isinstance(hour, (int, float)) and not isinstance(hour, bool) and hour == hour:
            row["show_hour"] = float(hour)
        if row:
            out[layer] = row
    return out


def style_for_hint(
    hint: dict[str, Any],
    *,
    values: list[float],
    geometry: str,
) -> tuple[dict[str, Any] | None, str]:
    """One hint becomes a layer style, or a note when it cannot be drawn."""
    layer = str(hint.get("layer") or "layer")
    kind = str(hint.get("type") or "").strip().lower()
    field = str(hint.get("field") or "").strip()
    if kind not in {"graduated", "categorical"}:
        label = kind or "empty"
        return None, f"Skipped a {label} style on {layer}."
    if not field:
        return None, f"Skipped a {kind} style on {layer} because it names no field."
    ramp_id, known = resolve_ramp(hint.get("ramp") if isinstance(hint.get("ramp"), str) else None)
    ramp_note = ""
    if isinstance(hint.get("ramp"), str) and hint["ramp"].strip() and not known:
        ramp_note = f" The report asked for {hint['ramp'].strip()}, so the default sequential ramp is used."
    if kind == "categorical":
        style = {
            "mode": "categorical",
            "geometry": geometry,
            "simple": dict(_SIMPLE),
            "opacityMultiplier": 1,
            "categorical": {
                "field": field,
                "colors": {},
                "defaultColor": "#d4d4d8",
                "paletteId": ramp_id if isinstance(hint.get("ramp"), str) and hint["ramp"].strip() else _DEFAULT_CATEGORICAL,
                "assignment": "family",
            },
        }
        if isinstance(hint.get("ramp"), str) and hint["ramp"].strip() and not known:
            style["categorical"]["paletteId"] = ramp_id
        _apply_open_hints(style, hint)
        return style, f"{layer} is colored by {field}.{ramp_note}"
    classes = hint.get("classes")
    try:
        count = int(classes) if classes is not None else 5
    except (TypeError, ValueError):
        count = 5
    method = str(hint.get("method") or "equal").strip().lower()
    if method not in _METHODS:
        method = "equal"
    breaks, used = class_breaks(values, count, method)
    if len(breaks) < 1:
        return None, f"{layer} has no numeric values for {field}, so it kept the plain fill."
    method_note = ""
    if method not in {"equal", "quantile"}:
        method_note = " Equal intervals stand in for the requested method."
    style = {
        "mode": "graduated",
        "geometry": geometry,
        "simple": dict(_SIMPLE),
        "opacityMultiplier": 1,
        "graduated": {
            "field": field,
            "method": used,
            "classes": len(breaks) + 1,
            "channel": "color",
            "palette": sample_ramp(ramp_id, len(breaks) + 1),
            "paletteId": ramp_id,
            "breaks": breaks,
        },
    }
    _apply_open_hints(style, hint)
    return style, f"{layer} is shaded by {field}.{ramp_note}{method_note}"


def styles_from_report(
    report: dict[str, Any] | None,
    *,
    layer_names: set[str],
    values_for: dict[str, list[float]],
    geometry_for: dict[str, str],
) -> tuple[dict[str, dict[str, Any]], list[str]]:
    hints = report.get("style_hints") if isinstance(report, dict) else None
    if not isinstance(hints, list):
        return {}, []
    styles: dict[str, dict[str, Any]] = {}
    notes: list[str] = []
    for hint in hints:
        if not isinstance(hint, dict):
            notes.append("Skipped a style hint that was not an object.")
            continue
        layer = str(hint.get("layer") or "").strip()
        if layer not in layer_names:
            notes.append(f"Skipped a style hint for {layer or 'a layer'} that is not in the results.")
            continue
        style, note = style_for_hint(
            hint,
            values=values_for.get(layer) or [],
            geometry=geometry_for.get(layer) or "fill",
        )
        if style is not None:
            styles[layer] = style
        if note:
            notes.append(note)
    return styles, notes


def write_layer_styles(
    snap: dict[str, Any],
    map_id: str | None,
    styles: dict[str, dict[str, Any]],
) -> dict[str, Any]:
    """Put styles on the map card that received the result layers."""
    if not map_id or not styles:
        return snap
    tabs: list[Any] = []
    for tab in snap.get("tabs") or []:
        if not isinstance(tab, dict):
            tabs.append(tab)
            continue
        copied = dict(tab)
        maps: list[Any] = []
        for raw in copied.get("mapBlocks") or []:
            if not isinstance(raw, dict):
                maps.append(raw)
                continue
            block = dict(raw)
            if str(block.get("id") or "") == map_id:
                bag = dict(block.get("layerStyles") or {})
                bag.update(styles)
                block["layerStyles"] = bag
            maps.append(block)
        copied["mapBlocks"] = maps
        tabs.append(copied)
    return {**snap, "tabs": tabs}


def _mix(left: str, right: str, t: float) -> str:
    a = _rgb(left)
    b = _rgb(right)
    mixed = tuple(round(a[i] + (b[i] - a[i]) * t) for i in range(3))
    return "#" + "".join(f"{channel:02x}" for channel in mixed)


def _rgb(color: str) -> tuple[int, int, int]:
    text = color.strip().lstrip("#")
    if len(text) != 6:
        return (128, 128, 128)
    try:
        return (int(text[0:2], 16), int(text[2:4], 16), int(text[4:6], 16))
    except ValueError:
        return (128, 128, 128)
