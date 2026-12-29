"""Read-only coordinate description for a project layer."""

from __future__ import annotations

from typing import Any


def _datum_name(epsg: int | None) -> str | None:
    if not epsg:
        return None
    try:
        from pyproj import CRS

        crs = CRS.from_epsg(int(epsg))
        datum = getattr(crs, "datum", None)
        name = getattr(datum, "name", None) if datum is not None else None
        return str(name) if name else None
    except Exception:
        return None


def _crs_name(epsg: int | None) -> str | None:
    if not epsg:
        return None
    try:
        from pyproj import CRS

        return CRS.from_epsg(int(epsg)).name
    except Exception:
        return f"EPSG:{epsg}"


def layer_coordinate_info(
    *,
    document: dict | None,
    coverage_kind: str | None,
    geometry_kind: str | None,
    lineage: dict | None,
) -> dict[str, Any]:
    doc = document if isinstance(document, dict) else {}
    raster = doc.get("raster") if isinstance(doc.get("raster"), dict) else {}
    image = doc.get("image") if isinstance(doc.get("image"), dict) else {}
    kind = (coverage_kind or doc.get("coverageKind") or "vector").strip().lower()
    source_epsg = doc.get("sourceEpsg")
    if source_epsg is None and raster.get("nativeEpsg") is not None:
        source_epsg = raster.get("nativeEpsg")
    if source_epsg is None and image.get("wkid") is not None:
        source_epsg = image.get("wkid")
    try:
        source_code = int(source_epsg) if source_epsg is not None else None
    except (TypeError, ValueError):
        source_code = None

    if kind == "raster":
        stored = raster.get("nativeEpsg") or source_code
        try:
            stored_code = int(stored) if stored is not None else None
        except (TypeError, ValueError):
            stored_code = None
        pixel = raster.get("pixelSize") or raster.get("cellSize")
    else:
        stored_code = 4326
        pixel = None

    made_with = None
    if isinstance(lineage, dict) and lineage.get("analysisSrid") is not None:
        try:
            made_with = int(lineage["analysisSrid"])
        except (TypeError, ValueError):
            made_with = None

    return {
        "coverageKind": kind,
        "geometryKind": geometry_kind,
        "sourceEpsg": source_code,
        "sourceCrs": _crs_name(source_code),
        "storedEpsg": stored_code,
        "storedCrs": _crs_name(stored_code) or ("WGS 84" if stored_code == 4326 else None),
        "datum": _datum_name(source_code or stored_code),
        "pixelSize": pixel if isinstance(pixel, list) else None,
        "rasterKind": raster.get("rasterKind") if kind == "raster" else None,
        "nodata": raster.get("nodata") if kind == "raster" else None,
        "dtype": raster.get("dtype") if kind == "raster" else None,
        "analysisSrid": made_with,
        "distance": lineage.get("distance") if isinstance(lineage, dict) else None,
        "units": lineage.get("units") if isinstance(lineage, dict) else None,
    }
