"""Decide when a GeoTIFF color table is real (vs GDAL identity gray)."""

from __future__ import annotations

from typing import Any, Mapping

# Distinct hues for classified rasters that shipped without a color table.
# First slots read as Interface / Intermix / influence on a light basemap.
CLASS_PALETTE: list[tuple[int, int, int, int]] = [
    (230, 57, 70, 230),
    (255, 190, 11, 230),
    (251, 133, 0, 230),
    (6, 214, 160, 230),
    (17, 138, 178, 230),
    (7, 59, 76, 230),
    (131, 56, 236, 230),
    (255, 0, 110, 230),
    (76, 187, 23, 230),
    (0, 119, 182, 230),
    (214, 40, 40, 230),
    (247, 127, 0, 230),
]


def usable_colormap(
    raw: Mapping[Any, Any] | None,
) -> dict[int, tuple[int, int, int, int]] | None:
    """Return a paint table, or None when GDAL handed back identity gray / empty."""
    if not raw:
        return None
    colored: dict[int, tuple[int, int, int, int]] = {}
    identity = 0
    inspected = 0
    for value, color in raw.items():
        if not isinstance(color, (tuple, list)) or len(color) < 3:
            continue
        try:
            key = int(value)
        except (TypeError, ValueError):
            continue
        r, g, b = int(color[0]), int(color[1]), int(color[2])
        a = int(color[3]) if len(color) > 3 else 255
        r = max(0, min(255, r))
        g = max(0, min(255, g))
        b = max(0, min(255, b))
        a = max(0, min(255, a))
        inspected += 1
        if a == 0 or (r, g, b) == (0, 0, 0):
            continue
        if r == g == b == key:
            identity += 1
            continue
        colored[key] = (r, g, b, a)
    if inspected and identity >= max(2, inspected - 1):
        return None
    return colored or None


def colormap_from_src(src: Any) -> dict[int, tuple[int, int, int, int]] | None:
    try:
        return usable_colormap(src.colormap(1))
    except Exception:
        return None


def colormap_from_color_table(
    rows: list[Any] | None,
) -> dict[int, tuple[int, int, int, int]] | None:
    if not isinstance(rows, list):
        return None
    out: dict[int, tuple[int, int, int, int]] = {}
    for row in rows:
        if not isinstance(row, dict):
            continue
        try:
            key = int(row.get("value"))
        except (TypeError, ValueError):
            continue
        raw_color = str(row.get("color") or "").strip()
        if not raw_color.startswith("#") or len(raw_color) < 7:
            continue
        try:
            r = int(raw_color[1:3], 16)
            g = int(raw_color[3:5], 16)
            b = int(raw_color[5:7], 16)
        except ValueError:
            continue
        if (r, g, b) == (0, 0, 0):
            continue
        out[key] = (r, g, b, 230)
    return out or None


def color_table_rows(
    colormap: Mapping[int, tuple[int, int, int, int]] | None,
) -> list[dict[str, str]] | None:
    if not colormap:
        return None
    rows: list[dict[str, str]] = []
    for value, rgba in list(colormap.items())[:256]:
        r, g, b = int(rgba[0]), int(rgba[1]), int(rgba[2])
        rows.append({"value": str(int(value)), "color": f"#{r:02x}{g:02x}{b:02x}"})
    return rows or None


def _hsl_to_rgb(h: float, s: float, l: float) -> tuple[int, int, int]:
    h = h % 1.0
    s = max(0.0, min(1.0, s))
    l = max(0.0, min(1.0, l))

    def hue(p: float, q: float, t: float) -> float:
        if t < 0:
            t += 1
        if t > 1:
            t -= 1
        if t < 1 / 6:
            return p + (q - p) * 6 * t
        if t < 1 / 2:
            return q
        if t < 2 / 3:
            return p + (q - p) * (2 / 3 - t) * 6
        return p

    if s == 0:
        v = int(round(l * 255))
        return v, v, v
    q = l * (1 + s) if l < 0.5 else l + s - l * s
    p = 2 * l - q
    r = hue(p, q, h + 1 / 3)
    g = hue(p, q, h)
    b = hue(p, q, h - 1 / 3)
    return int(round(r * 255)), int(round(g * 255)), int(round(b * 255))


def color_for_class(key: int) -> tuple[int, int, int, int]:
    """Stable, saturated color for a class code when the file has no color table."""
    n = int(key) & 0xFFFFFFFF
    spread = ((n * 2654435761) & 0xFFFFFFFF) / 4294967295.0
    bucket = n % 8
    if bucket <= 3:
        h, s, l = 0.22 + spread * 0.16, 0.58, 0.36 + spread * 0.12
    elif bucket == 4:
        h, s, l = 0.08 + spread * 0.07, 0.48, 0.58 + spread * 0.12
    elif bucket == 5:
        h, s, l = 0.02 + spread * 0.05, 0.42, 0.66 + spread * 0.1
    elif bucket == 6:
        h, s, l = 0.55 + spread * 0.1, 0.52, 0.42 + spread * 0.1
    else:
        h, s, l = 0.95 + spread * 0.04, 0.22, 0.52 + spread * 0.1
    r, g, b = _hsl_to_rgb(h, s, l)
    return r, g, b, 230


def class_colormap(values: Any) -> dict[int, tuple[int, int, int, int]]:
    """One color per class code. The same code stays the same color in every tile."""
    out: dict[int, tuple[int, int, int, int]] = {}
    for value in values:
        try:
            key = int(value)
        except (TypeError, ValueError):
            continue
        if key == 0:
            continue
        out[key] = color_for_class(key)
    return out
