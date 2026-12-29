"""CSV → Point FeatureCollection for catalog ingest.

Detects common latitude/longitude column names; admin may override.
Points only — lines/polygons are not derived from CSV.
"""

from __future__ import annotations

import csv
import io
import re
from typing import Any

# Normalized header → role. Order within each role is preference.
_LAT_NAMES = frozenset(
    {
        "lat",
        "latitude",
        "y",
        "y_coord",
        "ycoord",
        "point_y",
        "pointy",
        "lat_dd",
        "latitude_dd",
        "latdd",
        "declat",
        "dec_lat",
    }
)
_LON_NAMES = frozenset(
    {
        "lon",
        "lng",
        "long",
        "longitude",
        "x",
        "x_coord",
        "xcoord",
        "point_x",
        "pointx",
        "lon_dd",
        "long_dd",
        "longitude_dd",
        "londd",
        "declon",
        "dec_lon",
        "declong",
    }
)


def _norm_header(name: str) -> str:
    return re.sub(r"[^a-z0-9]+", "_", str(name or "").strip().lower()).strip("_")


def detect_lat_lon_columns(columns: list[str]) -> tuple[str | None, str | None]:
    """Return (lat_col, lon_col) using exact header names from `columns`."""
    by_norm: dict[str, str] = {}
    for col in columns:
        key = _norm_header(col)
        if key and key not in by_norm:
            by_norm[key] = col

    lat = next((by_norm[n] for n in _LAT_NAMES if n in by_norm), None)
    lon = next((by_norm[n] for n in _LON_NAMES if n in by_norm), None)

    # Prefer paired LATITUDE/LONGITUDE over generic x/y when both exist.
    if "latitude" in by_norm and "longitude" in by_norm:
        return by_norm["latitude"], by_norm["longitude"]
    if "lat" in by_norm and ("lon" in by_norm or "lng" in by_norm or "long" in by_norm):
        lon_pref = by_norm.get("lon") or by_norm.get("lng") or by_norm.get("long")
        return by_norm["lat"], lon_pref

    return lat, lon


def _decode_csv_text(data: bytes) -> str:
    for encoding in ("utf-8-sig", "utf-8", "cp1252", "latin-1"):
        try:
            return data.decode(encoding)
        except UnicodeDecodeError:
            continue
    return data.decode("utf-8", errors="replace")


def peek_csv_points(data: bytes) -> dict[str, Any]:
    """Parse header row and suggest lat/lon columns without building features."""
    if not data:
        raise ValueError("CSV upload is empty")
    text = _decode_csv_text(data)
    reader = csv.DictReader(io.StringIO(text))
    if not reader.fieldnames:
        raise ValueError("CSV has no header row")
    columns = [str(c).strip() for c in reader.fieldnames if str(c).strip()]
    if not columns:
        raise ValueError("CSV has no usable column headers")
    if len(set(columns)) != len(columns):
        raise ValueError("CSV has duplicate column headers")
    suggested_lat, suggested_lon = detect_lat_lon_columns(columns)
    # Count data rows cheaply (excluding header).
    row_count = sum(1 for _ in reader)
    from app.services.analysis_crs import csv_xy_degree_warning

    return {
        "columns": columns,
        "suggestedLatField": suggested_lat,
        "suggestedLonField": suggested_lon,
        "rowCount": row_count,
        "coordinateWarning": csv_xy_degree_warning(suggested_lat, suggested_lon),
    }


def _parse_coord(raw: Any) -> float | None:
    if raw is None:
        return None
    text = str(raw).strip()
    if not text or text.lower() in {"nan", "none", "null", "na", "n/a"}:
        return None
    try:
        return float(text)
    except ValueError:
        return None


def csv_bytes_to_point_geojson(
    data: bytes,
    *,
    lat_field: str,
    lon_field: str,
) -> dict[str, Any]:
    """Build a WGS84 Point FeatureCollection from CSV lat/lon columns."""
    # Local import avoids circular dependency with catalog_ingest.
    from app.catalog_ingest import (
        sanitize_feature_collection,
        sanitize_feature_properties,
    )

    if not data:
        raise ValueError("CSV upload is empty")
    lat_field = str(lat_field or "").strip()
    lon_field = str(lon_field or "").strip()
    if not lat_field or not lon_field:
        raise ValueError("Latitude and longitude column names are required")
    if lat_field == lon_field:
        raise ValueError("Latitude and longitude must be different columns")

    text = _decode_csv_text(data)
    reader = csv.DictReader(io.StringIO(text))
    if not reader.fieldnames:
        raise ValueError("CSV has no header row")
    columns = [str(c).strip() for c in reader.fieldnames if str(c).strip()]
    if lat_field not in columns:
        raise ValueError(f"Latitude column '{lat_field}' not found in CSV headers")
    if lon_field not in columns:
        raise ValueError(f"Longitude column '{lon_field}' not found in CSV headers")

    features: list[dict[str, Any]] = []
    skipped = 0
    for row in reader:
        if not isinstance(row, dict):
            skipped += 1
            continue
        lat = _parse_coord(row.get(lat_field))
        lon = _parse_coord(row.get(lon_field))
        if lat is None or lon is None:
            skipped += 1
            continue
        if not (-90.0 <= lat <= 90.0) or not (-180.0 <= lon <= 180.0):
            skipped += 1
            continue
        props = {
            key: value
            for key, value in row.items()
            if key is not None and str(key).strip()
        }
        props[lat_field] = lat
        props[lon_field] = lon
        features.append(
            {
                "type": "Feature",
                "properties": sanitize_feature_properties(props),
                "geometry": {"type": "Point", "coordinates": [lon, lat]},
            }
        )

    if not features:
        raise ValueError(
            "CSV produced no valid points. Check latitude/longitude columns "
            f"('{lat_field}', '{lon_field}') and that values are numeric WGS84."
            + (f" Skipped {skipped:,} rows." if skipped else "")
        )

    return sanitize_feature_collection(
        {"type": "FeatureCollection", "features": features}
    )


def resolve_csv_lat_lon(
    columns: list[str],
    *,
    lat_field: str | None = None,
    lon_field: str | None = None,
) -> tuple[str, str]:
    """Resolve admin override or auto-detect; raise if unresolved."""
    suggested_lat, suggested_lon = detect_lat_lon_columns(columns)
    lat = str(lat_field or "").strip() or suggested_lat
    lon = str(lon_field or "").strip() or suggested_lon
    if not lat or not lon:
        raise ValueError(
            "Could not detect latitude/longitude columns. "
            "Choose them explicitly before ingest "
            f"(headers: {', '.join(columns[:12])}{'…' if len(columns) > 12 else ''})."
        )
    if lat not in columns:
        raise ValueError(f"Latitude column '{lat}' not found in CSV headers")
    if lon not in columns:
        raise ValueError(f"Longitude column '{lon}' not found in CSV headers")
    return lat, lon
