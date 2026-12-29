"""Class names stored on a raster.

GDAL's standard places for them, in order:

1. Raster attribute table. Thematic grids (land cover, vegetation) keep one
   row per class code, with a value column, a count, optional red/green/blue,
   and the other columns the file defines.
2. Category names. One label per pixel value, on the band.
3. Nothing. A continuous grid or an unlabeled classified grid has codes only.

Colors come from the band color table, or from red/green/blue columns on the
attribute table. This module does not look up an outside legend.
"""

from __future__ import annotations

import ctypes
import os
from functools import lru_cache
from typing import Any

MAX_ATTRIBUTE_COLUMNS = 12
MAX_CLASSES = 50000

_VALUE_NAMES = {"value", "pixel value", "classvalue", "class_value"}
_COUNT_NAMES = {"count", "pixel count", "pixelcount"}
_RED_NAMES = {"red", "r"}
_GREEN_NAMES = {"green", "g"}
_BLUE_NAMES = {"blue", "b"}
_ALPHA_NAMES = {"alpha", "opacity"}
_ID_NAMES = {"objectid", "oid", "fid", "rowid"}

# GDALRATFieldUsage
_GFU_COUNT = 1
_GFU_NAME = 2
_GFU_MIN = 3
_GFU_MAX = 4
_GFU_MINMAX = 5
_GFU_RED = 6
_GFU_GREEN = 7
_GFU_BLUE = 8
_GFU_ALPHA = 9


def empty_legend() -> dict[str, Any]:
    return {"columns": [], "entries": {}, "source": "none", "charts": []}


def extract_classification(dataset_name: str) -> dict[str, Any]:
    """Read class attributes and embedded colors from a GDAL dataset name."""
    name = (dataset_name or "").strip()
    if not name:
        return {"legend": empty_legend(), "colors": None}
    try:
        return _extract(name)
    except Exception:
        return {"legend": empty_legend(), "colors": None}


def legend_from_arcgis_table(table: dict | None) -> dict[str, Any]:
    """Same column rules for an ImageServer rasterAttributeTable payload.

    That table is part of the service dataset, not a separate crosswalk.
    """
    if not isinstance(table, dict):
        return empty_legend()
    features = table.get("features")
    if not isinstance(features, list) or not features:
        return empty_legend()
    keys: list[str] = []
    seen: set[str] = set()
    declared = table.get("fields")
    if isinstance(declared, list):
        for field in declared:
            if not isinstance(field, dict):
                continue
            name = str(field.get("name") or "").strip()
            if name and name.lower() not in seen:
                seen.add(name.lower())
                keys.append(name)
    for feature in features:
        attrs = feature.get("attributes") if isinstance(feature, dict) else None
        if not isinstance(attrs, dict):
            continue
        for key in attrs:
            name = str(key).strip()
            if name and name.lower() not in seen:
                seen.add(name.lower())
                keys.append(name)
    columns = [(name, _role_from_name(name)) for name in keys]
    rows: list[dict[str, str]] = []
    for feature in features:
        attrs = feature.get("attributes") if isinstance(feature, dict) else None
        if not isinstance(attrs, dict):
            continue
        rows.append({key: _cell(attrs.get(key)) for key in keys})
        if len(rows) >= MAX_CLASSES:
            break
    legend, _colors = build_legend(columns, rows, source="attribute_table")
    return legend


def build_legend(
    columns: list[tuple[str, str]],
    rows: list[dict[str, str]],
    *,
    source: str,
) -> tuple[dict[str, Any], dict[int, tuple[int, int, int, int]] | None]:
    """Turn role-tagged columns into a legend and an optional color map.

    Roles are value, count, red, green, blue, alpha, name, attribute.
    """
    value_name = next((name for name, role in columns if role == "value"), None)
    if not value_name:
        return empty_legend(), None
    red = next((name for name, role in columns if role == "red"), None)
    green = next((name for name, role in columns if role == "green"), None)
    blue = next((name for name, role in columns if role == "blue"), None)
    alpha = next((name for name, role in columns if role == "alpha"), None)

    attributes = [
        (index, name, role)
        for index, (name, role) in enumerate(columns)
        if role in {"name", "attribute"}
    ]
    kept_rows: list[tuple[str, dict[str, str]]] = []
    for row in rows:
        code = _code(row.get(value_name, ""))
        if not code:
            continue
        kept_rows.append((code, row))
        if len(kept_rows) >= MAX_CLASSES:
            break
    if not kept_rows:
        return empty_legend(), None

    chosen = _choose_attribute_columns(attributes, kept_rows)
    if not chosen and source != "categories":
        colors = _colors(kept_rows, red, green, blue, alpha)
        return empty_legend(), colors or None

    names = [name for _index, name, _role in chosen]
    entries: dict[str, list[str]] = {}
    for code, row in kept_rows:
        entries[code] = [_cell(row.get(name)) for _index, name, _role in chosen]
    legend = {
        "columns": names,
        "entries": entries,
        "source": source if names else "none",
        "charts": choose_charts(names, entries),
    }
    if not names:
        legend = empty_legend()
    return legend, _colors(kept_rows, red, green, blue, alpha) or None


def choose_charts(columns: list[str], entries: dict[str, list[str]]) -> list[str]:
    """Coarsest useful column, then the finest. Near-unique ids are skipped."""
    if not columns or not entries:
        return []
    total = len(entries)
    usable: list[tuple[int, int, str]] = []
    for index, name in enumerate(columns):
        distinct = {
            values[index].strip()
            for values in entries.values()
            if index < len(values) and values[index].strip()
        }
        count = len(distinct)
        if count >= 2:
            usable.append((count, index, name))
    if not usable:
        return []
    grouped = [
        item
        for item in usable
        if total < 4 or item[0] / total < 0.9
    ]
    pool = grouped or usable
    pool.sort()
    name_columns = {
        name
        for name in columns
        if name.lower() in {"class", "name", "classname", "class_name"}
        or (name.upper().endswith("NAME") and "SOURCE" not in name.upper())
    }
    named = [item for item in pool if item[2] in name_columns]
    # Name columns are the labels. With three or more, chart the two most
    # specific and leave a coarser rollup in the column picker.
    if len(named) >= 2:
        named.sort()
        chosen = named[-2:] if len(named) >= 3 else named
        coarse = chosen[0][2]
        fine = chosen[-1][2]
    else:
        coarse = pool[0][2]
        fine = pool[-1][2]
    if coarse == fine:
        return [coarse]
    return [coarse, fine]


def _choose_attribute_columns(
    attributes: list[tuple[int, str, str]],
    rows: list[tuple[str, dict[str, str]]],
) -> list[tuple[int, str, str]]:
    useful = []
    for index, name, role in attributes:
        if any(_cell(row.get(name)) for _code, row in rows):
            useful.append((index, name, role))
    if len(useful) <= MAX_ATTRIBUTE_COLUMNS:
        return useful

    def sort_key(item: tuple[int, str, str]) -> tuple[int, int, int]:
        index, name, role = item
        distinct = len({_cell(row.get(name)) for _code, row in rows if _cell(row.get(name))})
        return (0 if role == "name" else 1, distinct, index)

    picked = sorted(useful, key=sort_key)[:MAX_ATTRIBUTE_COLUMNS]
    picked.sort(key=lambda item: item[0])
    return picked


def _colors(
    rows: list[tuple[str, dict[str, str]]],
    red: str | None,
    green: str | None,
    blue: str | None,
    alpha: str | None,
) -> dict[int, tuple[int, int, int, int]]:
    if not (red and green and blue):
        return {}
    out: dict[int, tuple[int, int, int, int]] = {}
    for code, row in rows:
        channels = [_channel(row.get(name, "")) for name in (red, green, blue)]
        if any(channel is None for channel in channels):
            continue
        opacity = _channel(row.get(alpha, "")) if alpha else 255
        if opacity is None:
            opacity = 255
        out[int(code)] = (channels[0], channels[1], channels[2], opacity)  # type: ignore[misc]
    if not out or not any(rgb[:3] != (0, 0, 0) for rgb in out.values()):
        return {}
    return out


def _extract(dataset_name: str) -> dict[str, Any]:
    gdal = _gdal()
    # OF_RASTER. A plain GDALOpen on a FileGDB misses the attribute table.
    handle = gdal.GDALOpenEx(os.fsencode(dataset_name), 0x02, None, None, None)
    if not handle:
        return {"legend": empty_legend(), "colors": None}
    try:
        band = gdal.GDALGetRasterBand(handle, 1)
        if not band:
            return {"legend": empty_legend(), "colors": None}
        legend, colors = _from_rat(gdal, band)
        if legend.get("columns") or colors:
            return {"legend": legend, "colors": colors}
        categories = _category_names(gdal, band)
        if categories:
            legend, _ignored = build_legend(
                [("Value", "value"), ("Class", "name")],
                categories,
                source="categories",
            )
            return {"legend": legend, "colors": None}
        return {"legend": empty_legend(), "colors": None}
    finally:
        gdal.GDALClose(handle)


def _from_rat(gdal: Any, band: int) -> tuple[dict[str, Any], dict | None]:
    rat = gdal.GDALGetDefaultRAT(band)
    if not rat:
        return empty_legend(), None
    width = int(gdal.GDALRATGetColumnCount(rat))
    height = int(gdal.GDALRATGetRowCount(rat))
    if width <= 0 or height <= 0:
        return empty_legend(), None
    meta: list[tuple[str, str]] = []
    for index in range(width):
        raw_name = gdal.GDALRATGetNameOfCol(rat, index) or b""
        name = raw_name.decode("utf-8", "replace").strip() or f"Column {index + 1}"
        usage = int(gdal.GDALRATGetUsageOfCol(rat, index))
        meta.append((name, _role_from_usage(name, usage)))
    if not any(role == "value" for _name, role in meta):
        return empty_legend(), None
    rows: list[dict[str, str]] = []
    limit = min(height, MAX_CLASSES)
    for row_index in range(limit):
        row: dict[str, str] = {}
        for col_index, (name, _role) in enumerate(meta):
            raw = gdal.GDALRATGetValueAsString(rat, row_index, col_index)
            row[name] = raw.decode("utf-8", "replace").strip() if raw else ""
        rows.append(row)
    return build_legend(meta, rows, source="attribute_table")


def _category_names(gdal: Any, band: int) -> list[dict[str, str]]:
    pointer = gdal.GDALGetRasterCategoryNames(band)
    if not pointer:
        return []
    rows: list[dict[str, str]] = []
    index = 0
    while index <= MAX_CLASSES:
        item = pointer[index]
        if not item:
            break
        label = item.decode("utf-8", "replace").strip()
        if index > 0 and label:
            rows.append({"Value": str(index), "Class": label})
        index += 1
    return rows


def _role_from_usage(name: str, usage: int) -> str:
    # GFU_Min is a class minimum. GFU_MinMax is the class value on an Esri table.
    if usage in {_GFU_MIN, _GFU_MINMAX}:
        return "value"
    if usage == _GFU_COUNT:
        return "count"
    if usage == _GFU_RED:
        return "red"
    if usage == _GFU_GREEN:
        return "green"
    if usage == _GFU_BLUE:
        return "blue"
    if usage == _GFU_ALPHA:
        return "alpha"
    if usage == _GFU_MAX:
        return "count"
    if usage == _GFU_NAME:
        named = _role_from_name(name)
        return named if named != "attribute" else "name"
    return _role_from_name(name)


def _role_from_name(name: str) -> str:
    key = " ".join(name.lower().replace("_", " ").split())
    compact = key.replace(" ", "")
    if key in _VALUE_NAMES or compact in _VALUE_NAMES:
        return "value"
    if key in _COUNT_NAMES or compact in _COUNT_NAMES:
        return "count"
    if key in _RED_NAMES:
        return "red"
    if key in _GREEN_NAMES:
        return "green"
    if key in _BLUE_NAMES:
        return "blue"
    if key in _ALPHA_NAMES:
        return "alpha"
    if compact in _ID_NAMES:
        return "count"
    return "attribute"


def _code(raw: str) -> str | None:
    text = (raw or "").strip()
    if not text:
        return None
    try:
        value = int(float(text))
    except ValueError:
        return None
    if value <= 0 or value > 2_000_000_000:
        return None
    return str(value)


def _cell(raw: object) -> str:
    if raw is None:
        return ""
    text = " ".join(str(raw).split()).strip()
    if text.lower() in {"none", "null"}:
        return ""
    return text[:200]


def _channel(raw: str) -> int | None:
    text = (raw or "").strip()
    if not text:
        return None
    try:
        number = float(text)
    except ValueError:
        return None
    if 0 <= number <= 1:
        number *= 255
    return max(0, min(255, int(round(number))))


def _open_gdal(libs: Any) -> Any:
    """Load the GDAL shared library rasterio shipped, on Windows or Linux."""
    if getattr(libs, "is_dir", lambda: False)():
        windows = sorted(libs.glob("gdal-*.dll"))
        if windows:
            return ctypes.WinDLL(str(windows[0]))
        shared = sorted([*libs.glob("libgdal-*.so*"), *libs.glob("libgdal.so*")])
        if shared:
            return ctypes.CDLL(str(shared[0]))
    for name in ("libgdal.so", "gdal"):
        try:
            return ctypes.CDLL(name)
        except OSError:
            continue
    raise OSError("GDAL library was not found next to rasterio")


@lru_cache(maxsize=1)
def _gdal() -> Any:
    import rasterio
    from pathlib import Path

    libs = Path(rasterio.__file__).resolve().parent.parent / "rasterio.libs"
    gdal = _open_gdal(libs)
    gdal.GDALAllRegister()
    gdal.GDALOpen.restype = ctypes.c_void_p
    gdal.GDALOpen.argtypes = [ctypes.c_char_p, ctypes.c_int]
    gdal.GDALOpenEx.restype = ctypes.c_void_p
    gdal.GDALOpenEx.argtypes = [
        ctypes.c_char_p,
        ctypes.c_uint,
        ctypes.c_void_p,
        ctypes.c_void_p,
        ctypes.c_void_p,
    ]
    gdal.GDALClose.argtypes = [ctypes.c_void_p]
    gdal.GDALGetRasterBand.restype = ctypes.c_void_p
    gdal.GDALGetRasterBand.argtypes = [ctypes.c_void_p, ctypes.c_int]
    gdal.GDALGetDefaultRAT.restype = ctypes.c_void_p
    gdal.GDALGetDefaultRAT.argtypes = [ctypes.c_void_p]
    gdal.GDALRATGetColumnCount.restype = ctypes.c_int
    gdal.GDALRATGetColumnCount.argtypes = [ctypes.c_void_p]
    gdal.GDALRATGetRowCount.restype = ctypes.c_int
    gdal.GDALRATGetRowCount.argtypes = [ctypes.c_void_p]
    gdal.GDALRATGetNameOfCol.restype = ctypes.c_char_p
    gdal.GDALRATGetNameOfCol.argtypes = [ctypes.c_void_p, ctypes.c_int]
    gdal.GDALRATGetUsageOfCol.restype = ctypes.c_int
    gdal.GDALRATGetUsageOfCol.argtypes = [ctypes.c_void_p, ctypes.c_int]
    gdal.GDALRATGetValueAsString.restype = ctypes.c_char_p
    gdal.GDALRATGetValueAsString.argtypes = [ctypes.c_void_p, ctypes.c_int, ctypes.c_int]
    gdal.GDALGetRasterCategoryNames.restype = ctypes.POINTER(ctypes.c_char_p)
    gdal.GDALGetRasterCategoryNames.argtypes = [ctypes.c_void_p]
    return gdal
