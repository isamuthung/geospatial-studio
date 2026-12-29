"""When a catalog layer is too large to copy, the map draws tiles instead.

The switch is by geometry family, not by a layer name. Mixed or unknown
geometry uses the polygon limit, because a polygon in the set is what makes
a full copy fail.
"""

from __future__ import annotations

from dataclasses import dataclass

VIEWPORT_TILES = "VIEWPORT_TILES"


@dataclass(frozen=True)
class ViewportTileRule:
    family: str
    min_features: int
    min_zoom: int


# Attribute table (and anything else that reads rows through it) shows a
# preview. It does not sort or copy the full catalog table.
PREVIEW_ROW_CAP = 1000


def attribute_preview_limit(requested: int) -> int:
    return max(1, min(int(requested), PREVIEW_ROW_CAP))


# Simplified tiles start at the most zoomed-out view. There is no bounding-box
# step before them. Individual features take over once the tile is small enough.
OVERVIEW_MIN_ZOOM = 0


def overview_grid_size(zoom: int) -> int:
    """Cells across one tile for points and lines.

    The last overview zoom stays at the previous size. Features replace it
    on the next zoom instead of a finer grid.
    """
    if zoom <= 8:
        return 24
    return 32


# Polygons at or under this count are painted as simplified shapes. Larger
# layers use square tiles from the first zoom.
GEOJSON_DIRECT_MAX = 30_000


# Points are cheap to clip until the set is huge. Lines sit in between.
# Polygons (parcels, buildings, any dense area layer) switch earliest.
RULES: dict[str, ViewportTileRule] = {
    "point": ViewportTileRule("point", 80_000, 11),
    "line": ViewportTileRule("line", 40_000, 12),
    "polygon": ViewportTileRule("polygon", GEOJSON_DIRECT_MAX, 13),
}


def geometry_family(raw: str | None) -> str:
    """point, line, or polygon. Mixed and unknown use the polygon rule."""
    t = (raw or "").strip().lower()
    if t.startswith("st_"):
        t = t[3:]
    if "point" in t:
        return "point"
    if "line" in t:
        return "line"
    if "polygon" in t or t in {"poly", "fill", "area"}:
        return "polygon"
    return "polygon"


def viewport_tile_rule(feature_count: int, geometry: str | None) -> ViewportTileRule | None:
    rule = RULES[geometry_family(geometry)]
    if int(feature_count) >= rule.min_features:
        return rule
    return None


def draws_as_tiles(
    feature_count: int,
    *,
    already: bool = False,
    geometry: str | None = None,
) -> bool:
    """True only when the count is past that geometry family's tile limit.

    A few thousand polygons stay real shapes. Unknown geometry uses the
    polygon limit, which is the earliest switch.
    """
    if already:
        return True
    return viewport_tile_rule(int(feature_count), geometry) is not None


def parse_viewport_tile_marker(error_message: str | None) -> ViewportTileRule | None:
    raw = error_message or ""
    prefix = f"{VIEWPORT_TILES}|"
    if not raw.startswith(prefix):
        return None
    token = raw[len(prefix) :].strip().lower()
    # Family is the first word. An Overlap spec may follow on the next line.
    family = token.split()[0].split("|")[0] if token else ""
    if family in RULES:
        return RULES[family]
    return RULES["polygon"]
