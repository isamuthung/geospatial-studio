"""Declare one OGR geometry type for a vector export.

A GeoPackage layer is created from the first write. A later batch that mixes
Polygon with MultiPolygon (or the line and point equivalents) otherwise inserts
the multi type into a single-type layer. The type is chosen from the whole
dataset, and single parts are promoted when the family is mixed.
"""

from __future__ import annotations

from collections.abc import Iterable
from pathlib import Path
from typing import Any

_CANONICAL = {
    "point": "Point",
    "multipoint": "MultiPoint",
    "linestring": "LineString",
    "multilinestring": "MultiLineString",
    "linearring": "LineString",
    "polygon": "Polygon",
    "multipolygon": "MultiPolygon",
}

_FAMILIES = (
    frozenset({"Point", "MultiPoint"}),
    frozenset({"LineString", "MultiLineString"}),
    frozenset({"Polygon", "MultiPolygon"}),
)

_MULTI = frozenset({"MultiPoint", "MultiLineString", "MultiPolygon"})


def layer_geometry_type(names: Iterable[str | None]) -> str | None:
    """OGR type for these geometry names.

    A single type is kept. Point with MultiPoint, LineString with
    MultiLineString, or Polygon with MultiPolygon becomes the Multi type.
    Any other mix is Unknown. Empty input returns None.
    """
    found: set[str] = set()
    for name in names:
        kind = _canonical_geometry_type(name)
        if kind:
            found.add(kind)
    if not found:
        return None
    if "Unknown" in found:
        return "Unknown"
    for family in _FAMILIES:
        if found <= family:
            if len(found) == 1:
                return next(iter(found))
            return next(item for item in family if item.startswith("Multi"))
    return "Unknown"


def write_vector_frame(
    frame: Any,
    path: Path,
    *,
    driver: str | None = None,
    layer: str | None = None,
    mode: str = "w",
    geometry_type: str | None = None,
) -> str | None:
    """Write one frame. ``geometry_type`` is the type of the whole dataset.

    When it is omitted, the type is taken from this frame. A Multi type
    promotes single parts so an earlier all-single batch still matches a
    later multi feature.
    """
    declared = geometry_type
    if declared is None:
        declared = layer_geometry_type(frame.geometry.geom_type)
    kwargs: dict[str, Any] = {"mode": mode}
    if driver:
        kwargs["driver"] = driver
    if layer:
        kwargs["layer"] = layer
    if declared:
        kwargs["geometry_type"] = declared
        kwargs["promote_to_multi"] = declared in _MULTI
    frame.to_file(path, **kwargs)
    return declared


def _canonical_geometry_type(name: str | None) -> str | None:
    if name is None:
        return None
    text = str(name).strip().lower().replace(" ", "").replace("_", "")
    if text.startswith("st"):
        text = text[2:]
    if text.startswith("3d"):
        text = text[2:]
    for suffix in ("zm", "z", "m"):
        stem = text[: -len(suffix)]
        if text.endswith(suffix) and stem in _CANONICAL:
            text = stem
            break
    if not text or text in {"none", "null", "empty", "geometry"}:
        return None
    if text in {"unknown", "geometrycollection"}:
        return "Unknown"
    return _CANONICAL.get(text, "Unknown")
