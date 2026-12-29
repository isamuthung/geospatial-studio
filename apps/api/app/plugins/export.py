"""Export plug-in inputs. These queries have no feature-count cap.

Vectors are written as a single GeoPackage layer named "data" in EPSG:4326.
Non-target vectors keep whole features that intersect the clip box. A
non-target layer the clip empties is still written, with the source fields and
no features, so the plug-in can leave those columns null. A target or required
layer with no features fails the export. The target slot is the full source.
Rasters are a native-grid window: same CRS, pixel size, and nodata, with no
warp and no resample.
"""

from __future__ import annotations

import json
import math
from pathlib import Path
from typing import Any
from uuid import UUID

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import CatalogSource, Project, ProjectLayer
from app.plugins.form import _assignments
from app.plugins.profiles import entry_radius
from app.plugins.manifest import Manifest, Slot
from app.plugins.paths import request_relpath, run_directory
from app.services.artifact_storage import get_artifact_storage
from app.services.clip import reads_catalog_tiles
from app.services.raster_clip import raster_window_key
from app.services.raster_ingest import raster_artifact_key, raster_meta_from_document
from app.services.vector_export import layer_geometry_type, write_vector_frame

# Streamed feature read. There is intentionally no LIMIT.
VECTOR_FEATURE_SQL = """
SELECT properties, ST_AsGeoJSON(geom) AS geojson
FROM {table}
WHERE {column} = CAST(:id AS uuid)
  AND geom IS NOT NULL
  {clip}
"""

VECTOR_KEYS_SQL = """
SELECT DISTINCT e.key AS name
FROM {table}
CROSS JOIN LATERAL jsonb_each(properties) AS e
WHERE {column} = CAST(:id AS uuid)
  AND geom IS NOT NULL
  {clip}
  AND left(e.key, 2) <> '__'
"""

VECTOR_TYPES_SQL = """
SELECT DISTINCT ST_GeometryType(geom) AS name
FROM {table}
WHERE {column} = CAST(:id AS uuid)
  AND geom IS NOT NULL
  {clip}
"""

CLIP_PREDICATE = """
  AND geom && ST_Envelope(ST_SetSRID(ST_GeomFromGeoJSON(:clip), 4326))
  AND ST_Intersects(geom, ST_SetSRID(ST_GeomFromGeoJSON(:clip), 4326))
"""

# Schema for a layer the clip emptied. A sample, not the export itself.
VECTOR_SAMPLE_KEYS_SQL = """
SELECT DISTINCT e.key AS name
FROM (
  SELECT properties
  FROM {table}
  WHERE {column} = CAST(:id AS uuid) AND properties IS NOT NULL
  LIMIT 50
) AS sample
CROSS JOIN LATERAL jsonb_each(sample.properties) AS e
WHERE left(e.key, 2) <> '__'
"""

VECTOR_SAMPLE_TYPE_SQL = """
SELECT ST_GeometryType(geom) AS name
FROM {table}
WHERE {column} = CAST(:id AS uuid) AND geom IS NOT NULL
LIMIT 1
"""

# A viewport-tile layer stores no rows. Its features are the catalog rows
# inside the project study area. There is no feature-count cap.
STUDY_SCOPE_SQL = """
  AND geom && (SELECT study_area FROM projects WHERE id = CAST(:project_id AS uuid))
  AND ST_Intersects(
    geom,
    (SELECT ST_MakeValid(study_area) FROM projects WHERE id = CAST(:project_id AS uuid))
  )
"""

_BATCH = 2000


class ExportError(Exception):
    def __init__(self, message: str) -> None:
        super().__init__(message)
        self.message = message


async def clip_geometry(
    db: AsyncSession,
    project: Project,
    targets: list[tuple[str, UUID]],
    radius_m: float | None,
) -> dict[str, Any]:
    """Box for a non-target slot. A null radius uses the study area."""
    if radius_m is None:
        row = (
            await db.execute(
                text(
                    """
                    SELECT ST_AsGeoJSON(study_area)::json AS geometry
                    FROM projects
                    WHERE id = CAST(:pid AS uuid) AND study_area IS NOT NULL
                    """
                ),
                {"pid": str(project.id)},
            )
        ).mappings().first()
        geometry = row["geometry"] if row else None
        if not isinstance(geometry, dict):
            raise ExportError("This project has no study area to clip against.")
        return geometry

    srid = int(project.analysis_srid or 0)
    if srid <= 0 or srid == 4326:
        raise ExportError("The project analysis CRS must be a projected meter CRS.")
    parts: list[str] = []
    params: dict[str, Any] = {"srid": srid, "radius": float(radius_m)}
    for index, (kind, item_id) in enumerate(targets):
        table, column, read_id, scope = await _vector_read(db, project, kind, item_id)
        parts.append(
            f"SELECT geom FROM {table} "
            f"WHERE {column} = CAST(:id{index} AS uuid) AND geom IS NOT NULL {scope}"
        )
        params[f"id{index}"] = str(read_id)
        if scope:
            params["project_id"] = str(project.id)
    if not parts:
        raise ExportError("The target slot has no layer.")
    statement = text(
        f"""
        WITH feats AS (
          {" UNION ALL ".join(parts)}
        )
        SELECT ST_AsGeoJSON(
          ST_Transform(
            ST_Expand(
              ST_Transform(ST_SetSRID(ST_Envelope(ST_Collect(geom)), 4326), CAST(:srid AS integer)),
              CAST(:radius AS double precision)
            ),
            4326
          )
        )::json AS geometry
        FROM feats
        """
    )
    row = (await db.execute(statement, params)).mappings().first()
    geometry = row["geometry"] if row else None
    if not isinstance(geometry, dict):
        raise ExportError("The target layer has no features to measure a clip from.")
    return geometry


async def export_inputs(
    db: AsyncSession,
    project: Project,
    manifest: Manifest,
    config: dict[str, Any],
    jobs_root: Path,
    run_id: str,
    *,
    names: dict[str, str],
) -> None:
    """Write inputs/{slot}/{index}.gpkg|tif under the run folder."""
    run_dir = run_directory(jobs_root, run_id)
    targets = _target_sources(manifest, config)
    for slot in manifest.inputs:
        rows = _assignments(config, slot.key)
        if not rows:
            continue
        clip = None
        if slot.kind != "any" and not slot.is_target:
            clip = await clip_geometry(db, project, targets, slot.context_radius_m)
        for index, row in enumerate(rows):
            layer_kind = row.get("layerKind") or slot.kind
            if layer_kind not in {"raster", "vector"}:
                layer_kind = "raster" if slot.kind == "raster" else "vector"
            if slot.kind == "any" and not slot.is_target:
                clip = await clip_geometry(db, project, targets, entry_radius(slot, row.get("profile")))
            extension = "tif" if layer_kind == "raster" else "gpkg"
            rel = request_relpath(run_id, "inputs", slot.key, f"{index}.{extension}")
            dest = (jobs_root / rel).resolve()
            if run_dir not in dest.parents:
                raise ExportError("An input path left the run folder.")
            dest.parent.mkdir(parents=True, exist_ok=True)
            kind = row["sourceKind"]
            source_id = UUID(str(row["sourceId"]))
            if layer_kind == "raster":
                await _export_raster(db, project, kind, source_id, clip, dest)
            else:
                field_map = row.get("fieldMap") if isinstance(row.get("fieldMap"), dict) else {}
                keep = [str(value) for value in field_map.values() if isinstance(value, str) and value]
                await _export_vector(
                    db,
                    project,
                    kind,
                    source_id,
                    clip,
                    dest,
                    label=slot.label or slot.key,
                    allow_empty=not slot.is_target and not slot.required,
                    keep_fields=keep,
                )
            title = await _source_title(db, project, kind, source_id)
            names[f"{kind}:{source_id}"] = title
            names[f"{kind}:{row['sourceId']}"] = title


async def _source_title(db: AsyncSession, project: Project, kind: str, source_id: UUID) -> str:
    if kind == "project_layer":
        layer = await db.get(ProjectLayer, source_id)
        if layer is None or layer.project_id != project.id:
            raise ExportError("A project layer is no longer available.")
        return layer.display_title
    source = await db.get(CatalogSource, source_id)
    if source is None:
        raise ExportError("A catalog source is no longer available.")
    return source.display_title


def _target_sources(manifest: Manifest, config: dict[str, Any]) -> list[tuple[str, UUID]]:
    slot = next((item for item in manifest.inputs if item.is_target), None)
    if slot is None:
        raise ExportError("The manifest has no target slot.")
    found: list[tuple[str, UUID]] = []
    for row in _assignments(config, slot.key):
        found.append((str(row["sourceKind"]), UUID(str(row["sourceId"]))))
    if not found:
        raise ExportError(f"{slot.label or slot.key} needs a layer.")
    return found


async def _vector_read(
    db: AsyncSession,
    project: Project,
    kind: str,
    source_id: UUID,
) -> tuple[str, str, UUID, str]:
    """Table, id column, id, and an optional study-area predicate. No LIMIT."""
    if kind == "project_layer":
        layer = await db.get(ProjectLayer, source_id)
        if layer is None or layer.project_id != project.id:
            raise ExportError("A project layer is no longer available.")
        if layer.catalog_source_id is not None and (
            reads_catalog_tiles(layer) or int(layer.feature_count or 0) <= 0
        ):
            return "catalog_source_features", "source_id", layer.catalog_source_id, STUDY_SCOPE_SQL
        return "project_layer_features", "project_layer_id", source_id, ""
    if kind == "catalog_source":
        return "catalog_source_features", "source_id", source_id, ""
    raise ExportError("Unknown source.")


async def _export_vector(
    db: AsyncSession,
    project: Project,
    kind: str,
    source_id: UUID,
    clip: dict[str, Any] | None,
    dest: Path,
    *,
    label: str,
    allow_empty: bool = False,
    keep_fields: list[str] | None = None,
) -> None:
    table, column, read_id, scope = await _vector_read(db, project, kind, source_id)
    clip_sql = CLIP_PREDICATE if clip is not None else ""
    params: dict[str, Any] = {"id": str(read_id)}
    if scope:
        params["project_id"] = str(project.id)
    if clip is not None:
        params["clip"] = json.dumps(clip)
    keys_sql = text(VECTOR_KEYS_SQL.format(table=table, column=column, clip=scope + clip_sql))
    types_sql = text(VECTOR_TYPES_SQL.format(table=table, column=column, clip=scope + clip_sql))
    feature_sql = text(VECTOR_FEATURE_SQL.format(table=table, column=column, clip=scope + clip_sql))
    columns = [
        str(row["name"])
        for row in (await db.execute(keys_sql, params)).mappings()
        if row["name"]
    ]
    geometry_type = layer_geometry_type(
        str(row["name"])
        for row in (await db.execute(types_sql, params)).mappings()
        if row["name"]
    )
    result = await db.stream(feature_sql, params)
    wrote = False
    batch_props: list[dict[str, Any]] = []
    batch_geoms: list[dict[str, Any]] = []

    def flush() -> None:
        nonlocal wrote
        if not batch_geoms:
            return
        _write_gpkg_batch(
            dest, columns, batch_props, batch_geoms, append=wrote, geometry_type=geometry_type
        )
        wrote = True
        batch_props.clear()
        batch_geoms.clear()

    async for row in result.mappings():
        geometry = row["geojson"]
        if isinstance(geometry, str):
            geometry = json.loads(geometry)
        if not isinstance(geometry, dict):
            continue
        raw = row["properties"] if isinstance(row["properties"], dict) else {}
        batch_props.append({name: _cell(raw.get(name)) for name in columns})
        batch_geoms.append(geometry)
        if len(batch_geoms) >= _BATCH:
            flush()
    flush()
    if not wrote:
        if not allow_empty:
            raise ExportError(f"{label} has no features in the area this slot uses.")
        columns, geometry_type = await _empty_schema(db, table, column, read_id)
        for name in keep_fields or []:
            if name not in columns:
                columns.append(name)
        write_empty_vector(dest, columns, geometry_type)


async def _empty_schema(
    db: AsyncSession,
    table: str,
    column: str,
    read_id: UUID,
) -> tuple[list[str], str | None]:
    """Field names and geometry type from a few source rows, ignoring the clip."""
    params = {"id": str(read_id)}
    keys_sql = text(VECTOR_SAMPLE_KEYS_SQL.format(table=table, column=column))
    type_sql = text(VECTOR_SAMPLE_TYPE_SQL.format(table=table, column=column))
    columns = [
        str(row["name"])
        for row in (await db.execute(keys_sql, params)).mappings()
        if row["name"]
    ]
    geometry_type = layer_geometry_type(
        str(row["name"])
        for row in (await db.execute(type_sql, params)).mappings()
        if row["name"]
    )
    return columns, geometry_type


def write_empty_vector(dest: Path, columns: list[str], geometry_type: str | None) -> None:
    """A GeoPackage the plug-in can open when the clip contains no features."""
    import geopandas as gpd
    import pandas as pd

    data = {name: pd.Series(dtype="object") for name in columns}
    frame = gpd.GeoDataFrame(
        data,
        geometry=gpd.GeoSeries([], crs="EPSG:4326"),
        crs="EPSG:4326",
    )
    write_vector_frame(
        frame,
        dest,
        driver="GPKG",
        layer="data",
        geometry_type=geometry_type or "Unknown",
    )


def _cell(value: Any) -> Any:
    if isinstance(value, bool) or value is None or isinstance(value, (str, int)):
        return value
    if isinstance(value, float):
        return None if math.isnan(value) else value
    return json.dumps(value, default=str)


def _write_gpkg_batch(
    dest: Path,
    columns: list[str],
    props: list[dict[str, Any]],
    geometries: list[dict[str, Any]],
    *,
    append: bool,
    geometry_type: str | None = None,
) -> None:
    import geopandas as gpd
    from shapely.geometry import shape

    frame = gpd.GeoDataFrame(
        props,
        geometry=[shape(item) for item in geometries],
        crs="EPSG:4326",
    )
    for name in columns:
        if name not in frame.columns:
            frame[name] = None
    if columns:
        frame = frame[columns + ["geometry"]]
    write_vector_frame(
        frame,
        dest,
        driver="GPKG",
        layer="data",
        mode="a" if append else "w",
        geometry_type=geometry_type,
    )


def _project_layer_is_raster(layer: ProjectLayer) -> bool:
    lineage = layer.lineage if isinstance(layer.lineage, dict) else {}
    if lineage.get("coverageKind") == "raster":
        return True
    return (layer.dimension or "").lower() == "raster"


async def _export_raster(
    db: AsyncSession,
    project: Project,
    kind: str,
    source_id: UUID,
    clip: dict[str, Any] | None,
    dest: Path,
) -> None:
    """Window a catalog COG or a project-layer GeoTIFF (clipped window / plug-in output)."""
    path: Path | None = None
    if kind == "project_layer":
        layer = await db.get(ProjectLayer, source_id)
        if layer is None or layer.project_id != project.id:
            raise ExportError("A raster layer is no longer available.")
        if layer.catalog_source_id is not None:
            source_id = layer.catalog_source_id
        elif _project_layer_is_raster(layer):
            key = raster_window_key(project.id, layer.id)
            storage = get_artifact_storage()
            path = storage.local_path(key)
            cleanup: Path | None = None
            if path is None or not path.is_file():
                raw = await storage.get(key)
                if not raw:
                    raise ExportError("A raster layer is no longer available.")
                import tempfile

                tmp = tempfile.NamedTemporaryFile(suffix=".tif", delete=False)
                tmp.write(raw)
                tmp.close()
                path = Path(tmp.name)
                cleanup = path
            bounds = _bounds(clip) if clip is not None else await _study_bounds(db, project)
            try:
                window_raster(path, dest, bounds)
            finally:
                if cleanup is not None:
                    cleanup.unlink(missing_ok=True)
            return
        else:
            raise ExportError("A raster layer is no longer available.")
    elif kind != "catalog_source":
        raise ExportError("Raster slots use a catalog raster.")
    source = await db.get(CatalogSource, source_id)
    if source is None:
        raise ExportError("A raster source is no longer available.")
    meta = raster_meta_from_document(source.document if isinstance(source.document, dict) else {})
    if str(meta.get("mode") or "") == "live":
        raise ExportError("A live raster service cannot be sent to a plug-in. Use a stored GeoTIFF.")
    key = str(meta.get("artifactKey") or raster_artifact_key(source.id)).strip()
    path = get_artifact_storage().local_path(key)
    if path is None:
        raise ExportError("The raster file is not on this machine.")
    bounds = _bounds(clip) if clip is not None else await _study_bounds(db, project)
    window_raster(path, dest, bounds)


async def _study_bounds(db: AsyncSession, project: Project) -> tuple[float, float, float, float]:
    row = (
        await db.execute(
            text(
                """
                SELECT ST_XMin(study_area) AS west, ST_YMin(study_area) AS south,
                       ST_XMax(study_area) AS east, ST_YMax(study_area) AS north
                FROM projects
                WHERE id = CAST(:pid AS uuid) AND study_area IS NOT NULL
                """
            ),
            {"pid": str(project.id)},
        )
    ).mappings().first()
    if not row or row["west"] is None:
        raise ExportError("This project has no study area to clip against.")
    return (float(row["west"]), float(row["south"]), float(row["east"]), float(row["north"]))


def _bounds(geometry: dict[str, Any]) -> tuple[float, float, float, float]:
    from shapely.geometry import shape

    minx, miny, maxx, maxy = shape(geometry).bounds
    return (float(minx), float(miny), float(maxx), float(maxy))


def window_raster(
    src_path: Path,
    dest_path: Path,
    bounds_wgs84: tuple[float, float, float, float],
) -> dict[str, Any]:
    """Write the native-grid window that covers a WGS 84 box. No reprojection."""
    import rasterio
    from rasterio.windows import Window, from_bounds
    from rasterio.warp import transform_bounds

    west, south, east, north = bounds_wgs84
    with rasterio.open(src_path) as src:
        if src.crs is None:
            raise ExportError("The raster has no CRS.")
        try:
            left, bottom, right, top = transform_bounds(
                "EPSG:4326", src.crs, west, south, east, north, densify_pts=21
            )
        except Exception as exc:
            raise ExportError("The clip box could not be placed on the raster grid.") from exc
        window = from_bounds(left, bottom, right, top, transform=src.transform)
        window = window.intersection(Window(0, 0, src.width, src.height))
        window = window.round_offsets().round_lengths()
        if window.width < 1 or window.height < 1:
            raise ExportError("The raster does not cover this slot's area.")
        data = src.read(window=window)
        transform = src.window_transform(window)
        width = int(window.width)
        height = int(window.height)
        profile = src.profile.copy()
        profile.update(
            driver="GTiff",
            height=height,
            width=width,
            transform=transform,
            crs=src.crs,
            nodata=src.nodata,
            compress="deflate",
        )
        tiled = width >= 16 and height >= 16
        if tiled:
            profile.update(tiled=True, blockxsize=16, blockysize=16)
        else:
            profile.update(tiled=False)
            profile.pop("blockxsize", None)
            profile.pop("blockysize", None)
        colormap = None
        try:
            colormap = src.colormap(1)
        except Exception:
            colormap = None
        dest_path.parent.mkdir(parents=True, exist_ok=True)
        with rasterio.open(dest_path, "w", **profile) as dst:
            dst.write(data)
            if colormap:
                try:
                    dst.write_colormap(1, colormap)
                except Exception:
                    pass
        with rasterio.open(dest_path) as dst:
            return {
                "crs": dst.crs.to_string() if dst.crs else None,
                "sourceCrs": src.crs.to_string(),
                "pixelWidth": float(dst.transform.a),
                "pixelHeight": float(dst.transform.e),
                "sourcePixelWidth": float(src.transform.a),
                "sourcePixelHeight": float(src.transform.e),
                "nodata": dst.nodata,
                "sourceNodata": src.nodata,
                "width": dst.width,
                "height": dst.height,
            }


def assigned_slots(manifest: Manifest, config: dict[str, Any]) -> list[tuple[Slot, list[dict[str, Any]]]]:
    return [(slot, _assignments(config, slot.key)) for slot in manifest.inputs]
