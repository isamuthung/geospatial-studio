"""Export a project layer in a chosen format and CRS.

GeoJSON is always EPSG:4326. Other vector formats and GeoTIFF use the
requested projected CRS, defaulting to the project's analysis CRS.
"""

from __future__ import annotations

import io
import json
import zipfile
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import Any
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import CatalogSource, Project, ProjectLayer
from app.services.analysis_crs import validate_analysis_srid


async def _centroid(db: AsyncSession, project: Project) -> tuple[float | None, float | None]:
    from sqlalchemy import text

    row = (
        await db.execute(
            text(
                """
                SELECT COALESCE(ST_X(ST_Centroid(study_area)), center_lng) AS lng,
                       COALESCE(ST_Y(ST_Centroid(study_area)), center_lat) AS lat
                FROM projects
                WHERE id = :pid
                """
            ),
            {"pid": str(project.id)},
        )
    ).one()
    lng = float(row.lng) if row.lng is not None else None
    lat = float(row.lat) if row.lat is not None else None
    return lng, lat


async def export_project_layer(
    db: AsyncSession,
    project: Project,
    layer: ProjectLayer,
    *,
    fmt: str,
    epsg: int | None,
) -> tuple[bytes, str, str]:
    """Return file bytes, media type, and download filename."""
    kind = (fmt or "geojson").strip().lower()
    lng, lat = await _centroid(db, project)
    target = int(epsg or project.analysis_srid or 3310)
    if kind != "geojson":
        try:
            validate_analysis_srid(target, lng, lat)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    source = None
    if layer.catalog_source_id is not None:
        source = await db.get(CatalogSource, layer.catalog_source_id)
    doc = source.document if source is not None and isinstance(source.document, dict) else {}
    coverage = str(doc.get("coverageKind") or "").lower()
    raster = doc.get("raster") if isinstance(doc.get("raster"), dict) else {}
    if coverage == "raster" or kind in {"tif", "tiff", "geotiff"}:
        if kind not in {"tif", "tiff", "geotiff"}:
            raise HTTPException(
                status_code=400,
                detail="Raster layers export as GeoTIFF.",
            )
        payload = await _export_geotiff(project.id, layer.id, raster, target)
        stem = _stem(layer.display_title)
        return payload, "image/tiff", f"{stem}.tif"

    if kind not in {"geojson", "gpkg", "geopackage", "shp", "shapefile", "csv"}:
        raise HTTPException(status_code=400, detail="Choose GeoPackage, Shapefile, GeoJSON, CSV, or GeoTIFF.")

    from app.services.clip import get_layer_export_geojson

    collection = await get_layer_export_geojson(db, project, layer.id)
    features = collection.get("features") if isinstance(collection, dict) else None
    if not isinstance(features, list) or not features:
        raise HTTPException(status_code=400, detail="This layer has no features to export.")

    if kind == "geojson":
        body = {
            "type": "FeatureCollection",
            "features": features,
            "crs": {"type": "name", "properties": {"name": "EPSG:4326"}},
        }
        raw = json.dumps(body).encode("utf-8")
        return raw, "application/geo+json", f"{_stem(layer.display_title)}.geojson"

    import geopandas as gpd

    frame = gpd.GeoDataFrame.from_features(features, crs="EPSG:4326")
    frame = frame.to_crs(epsg=target)
    stem = _stem(layer.display_title)
    if kind == "csv":
        if not set(frame.geom_type.unique()).issubset({"Point", "MultiPoint"}):
            raise HTTPException(
                status_code=400,
                detail="CSV export is for point layers. Choose GeoPackage or Shapefile.",
            )
        return _points_csv(frame), "text/csv", f"{stem}.csv"
    if kind in {"gpkg", "geopackage"}:
        return _write_gpkg(frame, stem), "application/geopackage+sqlite3", f"{stem}.gpkg"
    return _write_shapefile_zip(frame, stem), "application/zip", f"{stem}-shapefile.zip"


def _stem(title: str) -> str:
    cleaned = "".join(ch if ch.isalnum() or ch in "-_" else "-" for ch in (title or "layer"))
    cleaned = cleaned.strip("-") or "layer"
    return cleaned[:80]


def _points_csv(frame) -> bytes:
    rows = frame.copy()
    rows["x"] = rows.geometry.x
    rows["y"] = rows.geometry.y
    table = rows.drop(columns=rows.geometry.name)
    buf = io.StringIO()
    table.to_csv(buf, index=False)
    return buf.getvalue().encode("utf-8")


def _write_gpkg(frame, stem: str) -> bytes:
    from app.services.vector_export import write_vector_frame

    with TemporaryDirectory() as directory:
        path = Path(directory) / f"{stem}.gpkg"
        write_vector_frame(frame, path, driver="GPKG")
        return path.read_bytes()


def _write_shapefile_zip(frame, stem: str) -> bytes:
    from app.services.vector_export import write_vector_frame

    with TemporaryDirectory() as directory:
        folder = Path(directory)
        write_vector_frame(frame, folder / f"{stem}.shp")
        blob = io.BytesIO()
        with zipfile.ZipFile(blob, "w", compression=zipfile.ZIP_DEFLATED) as zf:
            for path in folder.iterdir():
                zf.write(path, arcname=path.name)
        return blob.getvalue()


async def _export_geotiff(
    project_id: UUID,
    layer_id: UUID,
    raster_meta: dict[str, Any],
    target_epsg: int,
) -> bytes:
    from rasterio.io import MemoryFile

    from app.services.artifact_storage import get_artifact_storage
    from app.services.raster_clip import raster_window_key
    from app.services.raster_zonal import warp_dataset_bytes

    storage = get_artifact_storage()
    key = raster_window_key(project_id, layer_id)
    try:
        data = await storage.get(key)
    except Exception as exc:
        raise HTTPException(
            status_code=400,
            detail="Add this raster to the map before exporting it.",
        ) from exc
    kind = str(raster_meta.get("rasterKind") or "categorical")
    with MemoryFile(data) as mem:
        with mem.open() as src:
            if src.crs is None:
                raise HTTPException(
                    status_code=400,
                    detail="Define the CRS on the GeoTIFF before upload.",
                )
            try:
                same = src.crs.to_epsg() == int(target_epsg)
            except Exception:
                same = False
            if same:
                return data
            return warp_dataset_bytes(src, int(target_epsg), kind)
