"""Project analysis CRS.

Vectors stay in EPSG:4326. The map stays in EPSG:3857. This module only
picks the projected CRS used for buffers and other planar analysis.
"""

from __future__ import annotations

from typing import Any

# West, south, east, north. Covers the state, including the coast and the
# southeast corner, without pulling in Nevada or Oregon interiors.
CALIFORNIA_BBOX = (-124.6, 32.5, -114.0, 42.01)

US_SURVEY_FOOT_M = 0.3048006096012192
INTERNATIONAL_FOOT_M = 0.3048

GEOJSON_PROJECTED_MESSAGE = (
    "This GeoJSON appears to contain projected coordinates. "
    "Reproject to EPSG:4326 or upload a GeoPackage/Shapefile with its CRS."
)

CSV_XY_DEGREE_WARNING = (
    "Columns named x and y must be decimal degrees (WGS 84), "
    "not projected coordinates."
)

# Curated choices for California work. Custom EPSG codes are validated separately.
CURATED_ANALYSIS_CRS: tuple[dict[str, str | int], ...] = (
    {
        "epsg": 3310,
        "name": "NAD83 / California Albers",
        "units": "meters",
        "use": "Default for any California project. Equal-area, so best for zonal stats.",
    },
    {
        "epsg": 26911,
        "name": "NAD83 / UTM zone 11N",
        "units": "meters",
        "use": "Southern California, including LA County.",
    },
    {
        "epsg": 26910,
        "name": "NAD83 / UTM zone 10N",
        "units": "meters",
        "use": "Northern and Central Coast, including Santa Clara County.",
    },
    {
        "epsg": 2229,
        "name": "NAD83 / California zone 5 (US feet)",
        "units": "US feet",
        "use": "LA County State Plane. Mainly for exports county staff will open.",
    },
    {
        "epsg": 2227,
        "name": "NAD83 / California zone 3 (US feet)",
        "units": "US feet",
        "use": "Santa Clara and the Bay Area. Mainly for exports.",
    },
    {
        "epsg": 5070,
        "name": "NAD83 / CONUS Albers",
        "units": "meters",
        "use": "Native CRS of LANDFIRE and NLCD. Multi-state work.",
    },
)

CURATED_EPSG = frozenset(int(row["epsg"]) for row in CURATED_ANALYSIS_CRS)


def default_analysis_srid(lng: float | None, lat: float | None) -> int:
    """California centroids use EPSG:3310. Everywhere else uses a WGS 84 UTM zone."""
    if lng is None or lat is None:
        return 3310
    try:
        lng_f = float(lng)
        lat_f = float(lat)
    except (TypeError, ValueError):
        return 3310
    if not (-180.0 <= lng_f <= 180.0 and -90.0 <= lat_f <= 90.0):
        return 3310
    west, south, east, north = CALIFORNIA_BBOX
    if south <= lat_f <= north and west <= lng_f <= east:
        return 3310
    zone = int((lng_f + 180.0) / 6.0) + 1
    zone = min(60, max(1, zone))
    return (32600 if lat_f >= 0 else 32700) + zone


def _crs(srid: int):
    from pyproj import CRS

    try:
        return CRS.from_epsg(int(srid))
    except Exception as exc:
        raise ValueError(f"EPSG:{srid} is not a coordinate system PROJ recognizes.") from exc


def crs_meters_per_unit(srid: int) -> float:
    """Meters represented by one linear unit of this projected CRS."""
    crs = _crs(srid)
    if not crs.axis_info:
        return 1.0
    factor = float(crs.axis_info[0].unit_conversion_factor or 1.0)
    return factor if factor > 0 else 1.0


def _unit_is_meters_or_feet(factor: float) -> bool:
    return (
        abs(factor - 1.0) < 1e-6
        or abs(factor - INTERNATIONAL_FOOT_M) < 1e-6
        or abs(factor - US_SURVEY_FOOT_M) < 1e-8
    )


def _covers(area: Any, lng: float, lat: float) -> bool:
    if area is None:
        return False
    if not (float(area.south) <= lat <= float(area.north)):
        return False
    west = float(area.west)
    east = float(area.east)
    if west <= east:
        return west <= lng <= east
    return lng >= west or lng <= east


def validate_analysis_srid(
    srid: int,
    lng: float | None,
    lat: float | None,
) -> None:
    """Reject a CRS that is not projected, not meters/US feet, or misses the study area."""
    try:
        code = int(srid)
    except (TypeError, ValueError) as exc:
        raise ValueError("Enter an EPSG code, such as 3310.") from exc
    if code <= 0:
        raise ValueError("Enter an EPSG code, such as 3310.")
    crs = _crs(code)
    if not crs.is_projected:
        raise ValueError(
            f"EPSG:{code} is not a projected coordinate system. "
            "Analysis needs meters or US feet, not longitude and latitude."
        )
    factor = crs_meters_per_unit(code)
    unit_name = crs.axis_info[0].unit_name if crs.axis_info else "unknown"
    if not _unit_is_meters_or_feet(factor):
        raise ValueError(
            f"EPSG:{code} uses {unit_name}. "
            "Analysis coordinate systems must use meters or US feet."
        )
    if lng is None or lat is None:
        if code not in CURATED_EPSG:
            raise ValueError(
                "Add a study area before choosing a custom EPSG code."
            )
        return
    area = crs.area_of_use
    if area is None:
        raise ValueError(
            f"EPSG:{code} has no area of use, so it cannot be checked against the study area."
        )
    if not _covers(area, float(lng), float(lat)):
        raise ValueError(
            f"EPSG:{code} ({crs.name}) does not cover this study area."
        )


def describe_analysis_crs(srid: int | None) -> dict[str, Any]:
    """Name, PROJ string, and unit label for the map cursor. Never raises."""
    code = int(srid or 3310)
    curated = next((row for row in CURATED_ANALYSIS_CRS if int(row["epsg"]) == code), None)
    name = str(curated["name"]) if curated else f"EPSG:{code}"
    unit = str(curated["units"]) if curated else "meters"
    proj4 = None
    try:
        crs = _crs(code)
        name = crs.name or name
        proj4 = crs.to_proj4() or None
        factor = crs_meters_per_unit(code)
        if abs(factor - 1.0) < 1e-6:
            unit = "meters"
        elif _unit_is_meters_or_feet(factor):
            unit = "US feet"
    except Exception:
        proj4 = None
    return {
        "epsg": code,
        "name": name,
        "units": unit,
        "proj4": proj4,
    }


def meters_from_distance(distance: float, units: str) -> float:
    u = (units or "meters").lower()
    if u in ("m", "meters", "metre", "metres"):
        return float(distance)
    if u in ("km", "kilometers", "kilometres"):
        return float(distance) * 1000.0
    if u in ("ft", "feet", "foot"):
        return float(distance) * INTERNATIONAL_FOOT_M
    if u in ("mi", "miles"):
        return float(distance) * 1609.344
    return float(distance)


def buffer_distance_in_crs(distance: float, units: str, srid: int) -> float:
    """User distance converted into the linear unit of the analysis CRS."""
    meters = meters_from_distance(distance, units)
    per_unit = crs_meters_per_unit(srid)
    return meters / per_unit


def csv_xy_degree_warning(lat_field: str | None, lon_field: str | None) -> str | None:
    def norm(name: str | None) -> str:
        import re

        return re.sub(r"[^a-z0-9]+", "_", str(name or "").strip().lower()).strip("_")

    lat = norm(lat_field)
    lon = norm(lon_field)
    if {lat, lon} == {"x", "y"}:
        return CSV_XY_DEGREE_WARNING
    return None


def reject_projected_geojson_coordinates(features: list[Any]) -> None:
    """GeoJSON is WGS 84. Numbers outside ±180 / ±90 are a projected CRS."""

    def walk(coords: Any) -> None:
        if not isinstance(coords, (list, tuple)) or not coords:
            return
        first = coords[0]
        if isinstance(first, (int, float)):
            if len(coords) < 2:
                return
            x = float(coords[0])
            y = float(coords[1])
            if x < -180.0 or x > 180.0 or y < -90.0 or y > 90.0:
                raise ValueError(GEOJSON_PROJECTED_MESSAGE)
            return
        for part in coords:
            walk(part)

    for feature in features:
        if not isinstance(feature, dict):
            continue
        geom = feature.get("geometry")
        if not isinstance(geom, dict):
            continue
        walk(geom.get("coordinates"))


def reject_frame_outside_wgs84(frame: Any) -> None:
    """After reprojection, longitude and latitude must fit WGS 84."""
    if frame is None or getattr(frame, "empty", True):
        return
    try:
        minx, miny, maxx, maxy = (float(v) for v in frame.total_bounds)
    except Exception:
        return
    if minx < -180.0 or maxx > 180.0 or miny < -90.0 or maxy > 90.0:
        raise ValueError(GEOJSON_PROJECTED_MESSAGE)
