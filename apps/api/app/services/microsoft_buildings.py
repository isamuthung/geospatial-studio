"""Compile Microsoft building footprints for one polygon layer.

The release is a set of static quadkey files, not a per-building API.
One job downloads the files that cover the layer, then keeps every building
that falls inside a polygon. A parcel with three buildings becomes three rows.
"""

from __future__ import annotations

import asyncio
import csv
import io
import json
import math
import time
import zlib
from datetime import UTC, datetime
from typing import Any
from uuid import UUID, uuid4

import httpx
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import SessionLocal
from app.models import CatalogSource, ProjectLayer

LINKS_URL = "https://bfppub.blob.core.windows.net/%24web/2026-08-13/dataset-links.csv"
BUILDINGS_REPO = "https://github.com/microsoft/GlobalMLBuildingFootprints"


def microsoft_buildings_citation() -> dict[str, object]:
    """Citation for the release this service downloads. Year comes from the links URL."""
    import re

    match = re.search(r"/((?:19|20)\d{2})-(\d{2}-\d{2})/", LINKS_URL)
    year = int(match.group(1)) if match else None
    version = f"{match.group(1)}-{match.group(2)}" if match else None
    citation: dict[str, object] = {
        "title": "Global ML Building Footprints",
        "publisher": "Microsoft",
        "url": BUILDINGS_REPO,
    }
    if year is not None:
        citation["year"] = year
    if version:
        citation["version"] = version
    return citation
QUADKEY_LEVEL = 9
MAX_QUADKEYS = 40
_BATCH = 250

_LINKS: list[dict[str, str]] | None = None
_JOBS: dict[str, dict[str, Any]] = {}
_LAYER_EXTENT: dict[str, list[float]] = {}
_LAYER_SQUARES: dict[str, dict[str, Any]] = {}
# Cells along the long side of the dataset. The overview uses this grid.
FOOTPRINT_CELLS = 96
_QUEUE: list[str] = []
_ACTIVE: str | None = None
_TASKS: set[asyncio.Task] = set()
_CONTROL: dict[str, str] = {}


def tile_xy(lat: float, lon: float, level: int) -> tuple[int, int]:
    """Bing Maps tile column and row. North is the smaller row."""
    lat = max(min(lat, 85.05112878), -85.05112878)
    sin_lat = math.sin(lat * math.pi / 180.0)
    n = 1 << level
    x = int((lon + 180.0) / 360.0 * n)
    y = int((0.5 - math.log((1 + sin_lat) / (1 - sin_lat)) / (4 * math.pi)) * n)
    return min(max(x, 0), n - 1), min(max(y, 0), n - 1)


def quadkey_of(x: int, y: int, level: int) -> str:
    digits: list[str] = []
    for i in range(level, 0, -1):
        digit = 0
        mask = 1 << (i - 1)
        if x & mask:
            digit += 1
        if y & mask:
            digit += 2
        digits.append(str(digit))
    return "".join(digits)


def quadkeys_for_bounds(
    west: float,
    south: float,
    east: float,
    north: float,
    level: int = QUADKEY_LEVEL,
) -> list[str]:
    x0, y_south = tile_xy(south, west, level)
    x1, y_north = tile_xy(north, east, level)
    keys: list[str] = []
    for x in range(min(x0, x1), max(x0, x1) + 1):
        for y in range(min(y_north, y_south), max(y_north, y_south) + 1):
            keys.append(quadkey_of(x, y, level))
    return keys


def job_snapshot(job_id: str) -> dict[str, Any] | None:
    job = _JOBS.get(job_id)
    return dict(job) if job else None


def jobs_for_project(project_id: UUID) -> list[dict[str, Any]]:
    pid = str(project_id)
    rows: list[dict[str, Any]] = []
    drop: list[str] = []
    for job in _JOBS.values():
        if job.get("projectId") != pid:
            continue
        status = str(job.get("status") or "")
        # A failed or cancelled run is listed once, then dropped, so it cannot
        # sit in the pane after the process keeps running.
        if status in ("error", "cancelled"):
            if job.get("_listed"):
                drop.append(str(job.get("id") or ""))
                continue
            job["_listed"] = True
        copy = dict(job)
        copy.pop("_listed", None)
        rows.append(copy)
    for job_id in drop:
        _JOBS.pop(job_id, None)
    rows.sort(key=lambda job: str(job.get("createdAt") or ""), reverse=True)
    return rows


def start_microsoft_buildings(
    project_id: UUID,
    source_layer_id: UUID,
    mode: str,
    limit: int | None = None,
    empty: str = "skip",
    feature_id: str | None = None,
    title: str | None = None,
    height_field: str | None = None,
    confidence_field: str | None = None,
    parcel_field: str | None = None,
    status_field: str | None = None,
    keep_fields: list[str] | None = None,
    area_fields: list[str] | None = None,
    overlap: str = "smallest",
    columns: list[dict[str, Any]] | None = None,
) -> str:
    # Each run inserts a new project layer. A repeat does not update an earlier one.
    if mode != "new":
        mode = "new"
    job_id = uuid4().hex
    _JOBS[job_id] = {
        "id": job_id,
        "projectId": str(project_id),
        "sourceLayerId": str(source_layer_id),
        "status": "queued",
        "phase": "queued",
        "message": "Queued",
        "tilesDone": 0,
        "tilesTotal": 0,
        "bytesDone": 0,
        "bytesTotal": 0,
        "buildings": 0,
        "mode": mode,
        "preview": bool(feature_id) or limit is not None,
        "limit": limit,
        "featureId": feature_id,
        "shapes": [],
        "empty": empty if empty == "keep" else "skip",
        "title": (title or "").strip()[:300],
        "heightField": (height_field or "").strip()[:80],
        "confidenceField": (confidence_field or "").strip()[:80],
        "parcelField": (parcel_field or "").strip()[:80],
        "statusField": (status_field or "").strip()[:80],
        "keepFields": _clean_keep(keep_fields),
        "areaFields": _clean_area(area_fields),
        "columns": _clean_columns(columns),
        "overlap": _clean_overlap(overlap),
        "rows": [],
        "layerId": None,
        "layerTitle": None,
        "createdAt": datetime.now(UTC).isoformat(),
    }
    _QUEUE.append(job_id)
    _pump()
    return job_id


def control_job(job_id: str, action: str) -> bool:
    """Stop a compile, or finish it with the buildings already downloaded."""
    job = _JOBS.get(job_id)
    if job is None or job.get("status") not in ("queued", "running"):
        return False
    if action not in ("cancel", "keep"):
        return False
    if job.get("status") == "queued":
        try:
            _QUEUE.remove(job_id)
        except ValueError:
            pass
        if action == "cancel":
            _set(job_id, status="cancelled", phase="cancelled", message="Cancelled")
        else:
            _set(
                job_id,
                status="done",
                phase="done",
                buildings=0,
                preview=False,
                message="Nothing saved yet",
            )
        return True
    _CONTROL[job_id] = action
    return True


def _halt(job_id: str) -> str | None:
    return _CONTROL.pop(job_id, None)


def _pump() -> None:
    global _ACTIVE
    if _ACTIVE is not None or not _QUEUE:
        return
    job_id = _QUEUE.pop(0)
    job = _JOBS.get(job_id)
    if job is None:
        _pump()
        return
    _ACTIVE = job_id
    _set(
        job_id,
        status="running",
        phase="starting",
        message="Looking up the area",
        startedAt=datetime.now(UTC).isoformat(),
    )
    task = asyncio.create_task(
        _guard_job(
            job_id,
            UUID(job["projectId"]),
            UUID(job["sourceLayerId"]),
            str(job["mode"]),
            job.get("limit"),
            str(job.get("empty") or "skip"),
            job.get("featureId"),
        )
    )
    _TASKS.add(task)
    task.add_done_callback(_TASKS.discard)


async def _guard_job(
    job_id: str,
    project_id: UUID,
    source_layer_id: UUID,
    mode: str,
    limit: int | None,
    empty: str,
    feature_id: str | None,
) -> None:
    global _ACTIVE
    try:
        await _run_job(
            job_id, project_id, source_layer_id, mode, limit, empty, feature_id
        )
    finally:
        _ACTIVE = None
        _pump()


def _set(job_id: str, **fields: Any) -> None:
    job = _JOBS.get(job_id)
    if job is not None:
        job.update(fields)


async def _links() -> list[dict[str, str]]:
    global _LINKS
    if _LINKS is not None:
        return _LINKS
    async with httpx.AsyncClient(timeout=httpx.Timeout(60.0), follow_redirects=True) as client:
        res = await client.get(LINKS_URL)
        res.raise_for_status()
    rows: list[dict[str, str]] = []
    for row in csv.DictReader(io.StringIO(res.text.lstrip("\ufeff"))):
        quad = (row.get("QuadKey") or row.get("quadkey") or "").strip()
        url = (row.get("Url") or row.get("url") or "").strip()
        if quad and url:
            rows.append({"quadkey": quad, "url": url})
    _LINKS = rows
    return rows


async def _run_job(
    job_id: str,
    project_id: UUID,
    source_layer_id: UUID,
    mode: str,
    limit: int | None,
    empty: str = "skip",
    feature_id: str | None = None,
) -> None:
    try:
        async with SessionLocal() as db:
            await _compile(
                db, job_id, project_id, source_layer_id, mode, limit, empty, feature_id
            )
    except Exception as exc:  # noqa: BLE001 — the pane shows this text
        _set(job_id, status="error", phase="error", message=str(exc)[:500] or "Could not compile buildings")


async def _drop_work(db: AsyncSession) -> None:
    await db.execute(text("DROP TABLE IF EXISTS ms_bldg"))
    await db.execute(text("DROP TABLE IF EXISTS ms_src"))


async def _compile(
    db: AsyncSession,
    job_id: str,
    project_id: UUID,
    source_layer_id: UUID,
    mode: str,
    limit: int | None,
    empty: str = "skip",
    feature_id: str | None = None,
) -> None:
    layer = await db.get(ProjectLayer, source_layer_id)
    if layer is None or layer.project_id != project_id:
        raise RuntimeError("That layer is not on this project")
    await db.execute(text("SET statement_timeout = 0"))
    await db.execute(text("DROP TABLE IF EXISTS ms_bldg"))
    await db.execute(text("DROP TABLE IF EXISTS ms_src"))
    stored = (
        await db.execute(
            text(
                """
                SELECT COUNT(*)::int AS n
                FROM project_layer_features
                WHERE project_layer_id = :lid AND geom IS NOT NULL
                """
            ),
            {"lid": str(layer.id)},
        )
    ).scalar_one()
    use_stored = int(stored or 0) > 0
    if not use_stored and not layer.catalog_source_id:
        raise RuntimeError("That layer has no polygons to search")
    focused = bool(feature_id)
    if focused:
        await _pick_feature(db, layer, feature_id or "", use_stored, project_id)
    elif limit is not None:
        await _pick_sample(db, layer, use_stored, project_id, limit)
    bounds = await _bounds(db, layer, use_stored, project_id, focused or limit is not None)
    if bounds is None:
        raise RuntimeError("That layer has no area to search")
    west, south, east, north = bounds
    wanted = set(quadkeys_for_bounds(west, south, east, north))
    if len(wanted) > MAX_QUADKEYS:
        raise RuntimeError(
            "That layer covers too many building files. Use a smaller polygon set."
        )
    links = await _links()
    files = [row for row in links if row["quadkey"] in wanted]
    if not files:
        raise RuntimeError("Microsoft has no building files for that area")
    _set(
        job_id,
        phase="download",
        tilesTotal=len(files),
        tilesDone=0,
        message=f"Fetching {len(files)} building files",
    )
    await db.execute(
        text(
            """
            CREATE TEMP TABLE ms_bldg (
              id bigserial PRIMARY KEY,
              geom geometry(Geometry, 4326),
              height double precision,
              confidence double precision
            ) ON COMMIT PRESERVE ROWS
            """
        )
    )
    loaded = 0
    kept = False
    for index, row in enumerate(files, start=1):
        halt = _halt(job_id)
        if halt == "cancel":
            await _drop_work(db)
            await db.rollback()
            _set(job_id, status="cancelled", phase="cancelled", message="Cancelled")
            return
        if halt == "keep":
            kept = True
            break
        loaded += await _load_quadkey(
            db,
            row["url"],
            west,
            south,
            east,
            north,
            job_id=job_id,
            file_index=index,
            file_total=len(files),
            loaded_before=loaded,
        )
        _set(
            job_id,
            tilesDone=index,
            buildings=loaded,
            message=f"File {index} of {len(files)} · {loaded:,} buildings in this area",
        )
        halt = _halt(job_id)
        if halt == "cancel":
            await _drop_work(db)
            await db.rollback()
            _set(job_id, status="cancelled", phase="cancelled", message="Cancelled")
            return
        if halt == "keep":
            kept = True
            break
    if kept and loaded == 0:
        await _drop_work(db)
        await db.rollback()
        _set(
            job_id,
            status="done",
            phase="done",
            buildings=0,
            message="Nothing saved yet",
        )
        return
    await db.execute(text("CREATE INDEX ms_bldg_gix ON ms_bldg USING GIST (geom)"))
    await db.execute(text("ANALYZE ms_bldg"))
    _set(job_id, phase="match", message="Matching buildings to polygons")
    if mode == "append":
        if not use_stored:
            raise RuntimeError(
                "Append needs rows already stored on that layer. Make a new layer instead."
            )
        count = await _append(db, layer.id, limited=focused or limit is not None)
        await db.execute(text("DROP TABLE IF EXISTS ms_bldg"))
        await db.execute(text("DROP TABLE IF EXISTS ms_src"))
        await db.commit()
        _set(
            job_id,
            status="done",
            phase="done",
            buildings=count,
            message=f"Added building fields to {layer.display_title}",
        )
        return
    labels = _labels(job_id)
    created = await _new_layer(
        db,
        project_id,
        layer,
        sample=focused or limit is not None,
        title=labels["title"] or None,
    )
    narrowed = focused or limit is not None
    raw_keep = (_JOBS.get(job_id) or {}).get("keepFields")
    keep_fields = raw_keep if isinstance(raw_keep, list) else None
    raw_area = (_JOBS.get(job_id) or {}).get("areaFields")
    area_fields = raw_area if isinstance(raw_area, list) else None
    raw_columns = (_JOBS.get(job_id) or {}).get("columns")
    columns = raw_columns if isinstance(raw_columns, list) else None
    overlap = _clean_overlap(str((_JOBS.get(job_id) or {}).get("overlap") or ""))
    count = await _insert_buildings(
        db,
        job_id,
        created.id,
        layer,
        use_stored,
        project_id,
        limited=narrowed,
        labels=labels,
        keep=keep_fields,
        area=area_fields,
        columns=columns,
        overlap=overlap,
    )
    if count is None:
        return
    if empty == "keep":
        count += await _insert_empty_polygons(
            db,
            created.id,
            labels=labels,
            keep=keep_fields,
            area=area_fields,
            columns=columns,
        )
    created.feature_count = count
    created.status = "clipped"
    created.clipped_at = datetime.now(UTC)
    if count >= 30_000:
        created.error_message = "VIEWPORT_TILES|polygon"
    if columns is not None and not (focused or limit is not None):
        plan = [labels["height"], labels["confidence"], labels["parcel"]]
        if empty == "keep":
            plan.append(labels["status"])
        plan.extend(column["label"] for column in columns)
        created.error_message = attach_field_plan(created.error_message, plan)
    rows, shapes = (
        await _sample_rows(db, created.id) if narrowed else ([], [])
    )
    await _drop_work(db)
    # A test draws buildings and then throws the rows away. Cancel does the
    # same. Only a finished compile, or Save, leaves a dataset on the project.
    preview_only = bool(focused or limit is not None)
    title = created.display_title
    if preview_only:
        await db.rollback()
        saved_id = None
    else:
        title = _title_with_stop(title, _stop_percent(job_id, kept))
        created.display_title = title
        await db.commit()
        saved_id = str(created.id)
    _set(
        job_id,
        status="done",
        phase="done",
        buildings=count,
        rows=rows,
        shapes=shapes,
        layerId=saved_id,
        layerTitle=None if preview_only else title,
        message=(
            f"Found {count:,} buildings"
            if preview_only
            else (
                f"Saved {count:,} buildings"
                if count
                else "No buildings fell inside those polygons"
            )
        ),
    )


async def _sample_rows(
    db: AsyncSession, layer_id: UUID
) -> tuple[list[dict[str, Any]], list[Any]]:
    result = await db.execute(
        text(
            """
            SELECT properties, ST_AsGeoJSON(geom)::json AS geometry
            FROM project_layer_features
            WHERE project_layer_id = :lid
            LIMIT 12
            """
        ),
        {"lid": str(layer_id)},
    )
    rows: list[dict[str, Any]] = []
    shapes: list[Any] = []
    for record in result.mappings():
        props = record["properties"] or {}
        if isinstance(props, str):
            props = json.loads(props)
        if isinstance(props, dict):
            rows.append(
                {
                    key: value
                    for key, value in props.items()
                    if not str(key).startswith("__")
                }
            )
            shapes.append(record["geometry"])
    return rows, shapes


def _empty_squares() -> dict[str, Any]:
    return {"type": "FeatureCollection", "features": []}


async def footprint_squares(db: AsyncSession, layer: ProjectLayer) -> dict[str, Any]:
    """Squares across the whole dataset, one picture for the overview map.

    Each polygon lights the cells its box covers. The grid is fine enough that
    the county reads as the footprint, not as one or two blocks.
    """
    key = str(layer.id)
    cached = _LAYER_SQUARES.get(key)
    if cached is not None:
        return cached
    stored = int(
        (
            await db.execute(
                text(
                    """
                    SELECT COUNT(*)::int FROM project_layer_features
                    WHERE project_layer_id = :lid AND geom IS NOT NULL
                    """
                ),
                {"lid": key},
            )
        ).scalar_one()
        or 0
    )
    if stored > 0:
        relation = "project_layer_features"
        where = "f.project_layer_id = CAST(:lid AS uuid)"
        params: dict[str, Any] = {"lid": key, "n": FOOTPRINT_CELLS}
    elif layer.catalog_source_id:
        relation = "catalog_source_features"
        where = "f.source_id = CAST(:sid AS uuid)"
        params = {"sid": str(layer.catalog_source_id), "lid": key, "n": FOOTPRINT_CELLS}
    else:
        return _empty_squares()
    try:
        await db.execute(text("SET LOCAL statement_timeout = '25s'"))
        records = (
            await db.execute(
                text(
                    f"""
                    WITH ext AS (
                      SELECT ST_Extent(f.geom) AS g
                      FROM {relation} f
                      WHERE {where} AND f.geom IS NOT NULL
                    ),
                    dims AS (
                      SELECT
                        ST_XMin(g) AS x0,
                        ST_YMin(g) AS y0,
                        GREATEST(ST_XMax(g) - ST_XMin(g), 1e-9) AS w,
                        GREATEST(ST_YMax(g) - ST_YMin(g), 1e-9) AS h
                      FROM ext
                      WHERE g IS NOT NULL
                    ),
                    grid AS (
                      SELECT
                        *,
                        CASE
                          WHEN w >= h THEN CAST(:n AS integer)
                          ELSE GREATEST(12, ROUND((CAST(:n AS double precision) * w / h))::int)
                        END AS nx,
                        CASE
                          WHEN h > w THEN CAST(:n AS integer)
                          ELSE GREATEST(12, ROUND((CAST(:n AS double precision) * h / w))::int)
                        END AS ny
                      FROM dims
                    )
                    SELECT DISTINCT
                      ix,
                      iy,
                      g.x0 AS x0,
                      g.y0 AS y0,
                      g.w / g.nx AS dx,
                      g.h / g.ny AS dy
                    FROM {relation} f
                    CROSS JOIN grid g
                    CROSS JOIN LATERAL generate_series(
                      GREATEST(0, FLOOR((ST_XMin(f.geom) - g.x0) / (g.w / g.nx))::int),
                      LEAST(
                        g.nx - 1,
                        FLOOR(((ST_XMax(f.geom) - g.x0) / (g.w / g.nx)) - 1e-9)::int
                      )
                    ) AS ix
                    CROSS JOIN LATERAL generate_series(
                      GREATEST(0, FLOOR((ST_YMin(f.geom) - g.y0) / (g.h / g.ny))::int),
                      LEAST(
                        g.ny - 1,
                        FLOOR(((ST_YMax(f.geom) - g.y0) / (g.h / g.ny)) - 1e-9)::int
                      )
                    ) AS iy
                    WHERE {where} AND f.geom IS NOT NULL
                    """
                ),
                params,
            )
        ).all()
    except Exception:
        await db.rollback()
        return _empty_squares()
    features: list[dict[str, Any]] = []
    for ix, iy, x0, y0, dx, dy in records:
        west = float(x0) + int(ix) * float(dx)
        south = float(y0) + int(iy) * float(dy)
        east = west + float(dx)
        north = south + float(dy)
        features.append(
            {
                "type": "Feature",
                "properties": {},
                "geometry": {
                    "type": "Polygon",
                    "coordinates": [[
                        [west, south],
                        [east, south],
                        [east, north],
                        [west, north],
                        [west, south],
                    ]],
                },
            }
        )
    body = {"type": "FeatureCollection", "features": features}
    _LAYER_SQUARES[key] = body
    return body


async def polygon_page(
    db: AsyncSession,
    layer: ProjectLayer,
    project_id: UUID,
    offset: int,
) -> dict[str, Any]:
    """One stored polygon, plus the extent of the whole layer."""
    stored = int(
        (
            await db.execute(
                text(
                    """
                    SELECT COUNT(*)::int FROM project_layer_features
                    WHERE project_layer_id = :lid AND geom IS NOT NULL
                    """
                ),
                {"lid": str(layer.id)},
            )
        ).scalar_one()
        or 0
    )
    cached_extent = _LAYER_EXTENT.get(str(layer.id))
    if stored > 0:
        total = stored
        relation = "project_layer_features"
        where = "project_layer_id = CAST(:lid AS uuid)"
        params: dict[str, Any] = {"lid": str(layer.id), "off": max(0, offset)}
    elif layer.catalog_source_id:
        total = int(layer.feature_count or 0)
        relation = "catalog_source_features"
        where = "source_id = CAST(:sid AS uuid)"
        params = {
            "sid": str(layer.catalog_source_id),
            "lid": str(layer.id),
            "off": max(0, offset),
        }
    else:
        return {"total": 0, "offset": 0, "featureId": None, "geometry": None, "extent": None, "bounds": None}
    if total <= 0:
        return {"total": 0, "offset": 0, "featureId": None, "geometry": None, "extent": None, "bounds": None}
    off = min(max(0, offset), total - 1)
    params["off"] = off
    extent_box = cached_extent
    if extent_box is None and stored <= 0 and layer.catalog_source_id:
        source = await db.get(CatalogSource, layer.catalog_source_id)
        box = source.bbox if source is not None else None
        if isinstance(box, list) and len(box) == 4 and all(isinstance(n, (int, float)) for n in box):
            extent_box = [float(n) for n in box]
            _LAYER_EXTENT[str(layer.id)] = extent_box
    if extent_box is None:
        extent = (
            await db.execute(
                text(
                    f"""
                    SELECT ST_XMin(ext) AS west, ST_YMin(ext) AS south,
                           ST_XMax(ext) AS east, ST_YMax(ext) AS north
                    FROM (SELECT ST_Extent(geom) AS ext FROM {relation} WHERE {where} AND geom IS NOT NULL) box
                    """
                ),
                params,
            )
        ).mappings().first()
        if extent is not None and extent["west"] is not None:
            extent_box = [
                float(extent["west"]),
                float(extent["south"]),
                float(extent["east"]),
                float(extent["north"]),
            ]
            _LAYER_EXTENT[str(layer.id)] = extent_box
    row = (
        await db.execute(
            text(
                f"""
                SELECT id::text AS feature_id,
                       properties,
                       ST_AsGeoJSON(geom)::json AS geometry,
                       ST_XMin(geom) AS west, ST_YMin(geom) AS south,
                       ST_XMax(geom) AS east, ST_YMax(geom) AS north
                FROM {relation}
                WHERE {where} AND geom IS NOT NULL
                ORDER BY id
                OFFSET :off LIMIT 1
                """
            ),
            params,
        )
    ).mappings().first()
    def box(record: Any) -> list[float] | None:
        if record is None or record["west"] is None:
            return None
        return [float(record["west"]), float(record["south"]), float(record["east"]), float(record["north"])]

    props = row["properties"] if row else None
    if isinstance(props, str):
        props = json.loads(props)
    if not isinstance(props, dict):
        props = {}
    return {
        "total": total,
        "offset": off,
        "featureId": row["feature_id"] if row else None,
        "geometry": row["geometry"] if row else None,
        "properties": {
            key: value
            for key, value in props.items()
            if not str(key).startswith("__")
        },
        "bounds": box(row),
        "extent": extent_box,
        "tiled": (layer.error_message or "").startswith("VIEWPORT_TILES|")
        or int(layer.feature_count or 0) >= 30_000,
    }


async def _pick_feature(
    db: AsyncSession,
    layer: ProjectLayer,
    feature_id: str,
    use_stored: bool,
    project_id: UUID,
) -> None:
    if use_stored:
        sql = """
            CREATE TEMP TABLE ms_src AS
            SELECT id, properties, geom
            FROM project_layer_features
            WHERE project_layer_id = CAST(:lid AS uuid)
              AND id = CAST(:fid AS uuid)
              AND geom IS NOT NULL
        """
        params: dict[str, Any] = {"lid": str(layer.id), "fid": feature_id}
    else:
        sql = """
            CREATE TEMP TABLE ms_src AS
            SELECT f.id, f.properties, f.geom
            FROM catalog_source_features f
            WHERE f.source_id = CAST(:sid AS uuid)
              AND f.id = CAST(:fid AS uuid)
              AND f.geom IS NOT NULL
        """
        params = {"sid": str(layer.catalog_source_id), "fid": feature_id}
    await db.execute(text(sql), params)
    found = (
        await db.execute(text("SELECT COUNT(*)::int FROM ms_src"))
    ).scalar_one()
    if int(found or 0) < 1:
        raise RuntimeError("That polygon is not on this dataset")


async def _pick_sample(
    db: AsyncSession,
    layer: ProjectLayer,
    use_stored: bool,
    project_id: UUID,
    limit: int,
) -> None:
    """A cluster of nearby polygons, so a sample stays inside one or two files."""
    if use_stored:
        sql = """
            CREATE TEMP TABLE ms_src AS
            SELECT id, properties, geom
            FROM project_layer_features
            WHERE project_layer_id = CAST(:lid AS uuid) AND geom IS NOT NULL
            ORDER BY ST_GeoHash(ST_Centroid(geom), 5)
            LIMIT :lim
        """
        params: dict[str, Any] = {"lid": str(layer.id), "lim": limit}
    else:
        sql = """
            CREATE TEMP TABLE ms_src AS
            SELECT f.id, f.properties, f.geom
            FROM catalog_source_features f
            CROSS JOIN (
              SELECT ST_MakeValid(study_area) AS g
              FROM projects WHERE id = CAST(:pid AS uuid)
            ) sa
            WHERE f.source_id = CAST(:sid AS uuid)
              AND f.geom && sa.g
              AND ST_Intersects(f.geom, sa.g)
            ORDER BY ST_GeoHash(ST_Centroid(f.geom), 5)
            LIMIT :lim
        """
        params = {
            "pid": str(project_id),
            "sid": str(layer.catalog_source_id),
            "lim": limit,
        }
    await db.execute(text(sql), params)


async def _bounds(
    db: AsyncSession,
    layer: ProjectLayer,
    use_stored: bool,
    project_id: UUID,
    limited: bool = False,
) -> tuple[float, float, float, float] | None:
    if limited:
        sql = """
            SELECT ST_XMin(ext) AS west, ST_YMin(ext) AS south,
                   ST_XMax(ext) AS east, ST_YMax(ext) AS north
            FROM (SELECT ST_Extent(geom) AS ext FROM ms_src) box
        """
        params: dict[str, Any] = {}
    elif use_stored:
        sql = """
            SELECT ST_XMin(ext) AS west, ST_YMin(ext) AS south,
                   ST_XMax(ext) AS east, ST_YMax(ext) AS north
            FROM (
              SELECT ST_Extent(geom) AS ext
              FROM project_layer_features
              WHERE project_layer_id = :lid AND geom IS NOT NULL
            ) box
        """
        params: dict[str, Any] = {"lid": str(layer.id)}
    else:
        sql = """
            SELECT ST_XMin(ext) AS west, ST_YMin(ext) AS south,
                   ST_XMax(ext) AS east, ST_YMax(ext) AS north
            FROM (
              SELECT ST_Extent(ST_Intersection(f.geom, sa.g)) AS ext
              FROM catalog_source_features f
              CROSS JOIN (
                SELECT ST_MakeValid(study_area) AS g
                FROM projects WHERE id = CAST(:pid AS uuid)
              ) sa
              WHERE f.source_id = CAST(:sid AS uuid)
                AND f.geom && sa.g
                AND ST_Intersects(f.geom, sa.g)
            ) box
        """
        params = {"pid": str(project_id), "sid": str(layer.catalog_source_id)}
    row = (await db.execute(text(sql), params)).mappings().first()
    if row is None or row["west"] is None:
        return None
    return (float(row["west"]), float(row["south"]), float(row["east"]), float(row["north"]))


async def _load_quadkey(
    db: AsyncSession,
    url: str,
    west: float,
    south: float,
    east: float,
    north: float,
    *,
    job_id: str,
    file_index: int,
    file_total: int,
    loaded_before: int,
) -> int:
    loaded = 0
    seen = 0
    pad = 0.0004
    box = (west - pad, south - pad, east + pad, north + pad)
    geoms: list[str] = []
    heights: list[float | None] = []
    confidences: list[float | None] = []

    async def flush() -> int:
        if not geoms:
            return 0
        n = len(geoms)
        await db.execute(
            text(
                """
                INSERT INTO ms_bldg (geom, height, confidence)
                SELECT ST_MakeValid(ST_SetSRID(ST_GeomFromGeoJSON(g), 4326)), h, c
                FROM unnest(CAST(:geoms AS text[]), CAST(:heights AS float8[]), CAST(:confs AS float8[]))
                  AS t(g, h, c)
                WHERE g IS NOT NULL
                  AND ST_Intersects(
                    ST_SetSRID(ST_GeomFromGeoJSON(g), 4326),
                    ST_MakeEnvelope(:west, :south, :east, :north, 4326)
                  )
                """
            ),
            {
                "geoms": geoms,
                "heights": heights,
                "confs": confidences,
                "west": west,
                "south": south,
                "east": east,
                "north": north,
            },
        )
        geoms.clear()
        heights.clear()
        confidences.clear()
        return n

    decoder = zlib.decompressobj(16 + zlib.MAX_WBITS)
    pending = ""
    read = 0
    reported = 0.0
    async with httpx.AsyncClient(timeout=httpx.Timeout(60.0, read=300.0), follow_redirects=True) as client:
        async with client.stream("GET", url) as res:
            res.raise_for_status()
            total = int(res.headers.get("content-length") or 0)
            _set(job_id, bytesDone=0, bytesTotal=total)
            async for chunk in res.aiter_bytes(1024 * 64):
                if _CONTROL.get(job_id) in ("cancel", "keep"):
                    break
                read += len(chunk)
                now = time.monotonic()
                if now - reported >= 0.4:
                    reported = now
                    _set(job_id, bytesDone=read, bytesTotal=total)
                pending += decoder.decompress(chunk).decode("utf-8", errors="replace")
                while "\n" in pending:
                    line, pending = pending.split("\n", 1)
                    seen += 1
                    _take_feature(line, geoms, heights, confidences, box)
                    if len(geoms) >= _BATCH:
                        loaded += await flush()
                        _set(
                            job_id,
                            buildings=loaded_before + loaded,
                            message=(
                                f"File {file_index} of {file_total}"
                                f" · {loaded_before + loaded:,} buildings in this area"
                            ),
                        )
                    elif seen % 4000 == 0:
                        kept = loaded_before + loaded + len(geoms)
                        _set(
                            job_id,
                            buildings=kept,
                            message=(
                                f"File {file_index} of {file_total}"
                                f" · {kept:,} buildings in this area"
                            ),
                        )
    tail = decoder.flush()
    if tail:
        pending += tail.decode("utf-8", errors="replace")
    if pending.strip():
        _take_feature(pending, geoms, heights, confidences, box)
    loaded += await flush()
    return loaded


def _overlaps_box(
    geom: dict[str, Any],
    west: float,
    south: float,
    east: float,
    north: float,
) -> bool:
    minx = miny = float("inf")
    maxx = maxy = float("-inf")

    def walk(node: Any) -> None:
        nonlocal minx, miny, maxx, maxy
        if not isinstance(node, list) or not node:
            return
        if isinstance(node[0], (int, float)):
            x = float(node[0])
            y = float(node[1]) if len(node) > 1 and isinstance(node[1], (int, float)) else None
            if y is None:
                return
            if x < minx:
                minx = x
            if x > maxx:
                maxx = x
            if y < miny:
                miny = y
            if y > maxy:
                maxy = y
            return
        for child in node:
            walk(child)

    walk(geom.get("coordinates"))
    if minx == float("inf"):
        return False
    return maxx >= west and minx <= east and maxy >= south and miny <= north


def _take_feature(
    line: str,
    geoms: list[str],
    heights: list[float | None],
    confidences: list[float | None],
    box: tuple[float, float, float, float] | None = None,
) -> None:
    raw = line.strip()
    if not raw:
        return
    try:
        feat = json.loads(raw)
    except json.JSONDecodeError:
        return
    geom = feat.get("geometry") if isinstance(feat, dict) else None
    if not isinstance(geom, dict) or geom.get("type") not in {"Polygon", "MultiPolygon"}:
        return
    if box is not None and not _overlaps_box(geom, *box):
        return
    props = feat.get("properties") if isinstance(feat.get("properties"), dict) else {}
    geoms.append(json.dumps(geom))
    heights.append(_num(props.get("height")))
    confidences.append(_num(props.get("confidence")))


def _num(value: Any) -> float | None:
    if isinstance(value, bool) or value is None:
        return None
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    if number < 0:
        return None
    return number


def _stop_percent(job_id: str, kept: bool) -> int:
    """100 when the files all finish. The file percent when Save stopped it early."""
    if not kept:
        return 100
    job = _JOBS.get(job_id) or {}
    total = int(job.get("tilesTotal") or 0)
    done = int(job.get("tilesDone") or 0)
    if total <= 0:
        return 0
    return max(0, min(99, int(round(100 * done / total))))


def _title_with_stop(base: str, percent: int) -> str:
    """Dataset name, then the percent the compile stopped at."""
    name = (base or "Microsoft Buildings").strip() or "Microsoft Buildings"
    mark = f"{percent}%"
    if name.endswith(mark):
        return name[:300]
    return f"{name} · {mark}"[:300]


def _labels(job_id: str) -> dict[str, str]:
    job = _JOBS.get(job_id) or {}

    def pick(key: str, default: str) -> str:
        raw = str(job.get(key) or "").strip()
        return raw[:80] if raw else default

    return {
        "title": str(job.get("title") or "").strip()[:300],
        "height": pick("heightField", "building_height_m"),
        "confidence": pick("confidenceField", "building_confidence"),
        "parcel": pick("parcelField", "source_feature_id"),
        "status": pick("statusField", "building_status"),
    }


def _clean_columns(raw: list[dict[str, Any]] | None) -> list[dict[str, str]] | None:
    """Attribute-table columns, in that order. None means the older field lists."""
    if raw is None:
        return None
    out: list[dict[str, str]] = []
    seen: set[str] = set()
    for item in raw:
        if not isinstance(item, dict):
            continue
        name = str(item.get("name") or "").strip()[:80]
        label = str(item.get("label") or name).strip()[:80] or name
        if not name or not label or name.startswith("__") or label.startswith("__"):
            continue
        mark = label.lower()
        if mark in seen:
            continue
        seen.add(mark)
        kind = "polygon_area" if item.get("kind") == "polygon_area" else "passthrough"
        column = {"name": name, "label": label, "kind": kind}
        if kind == "polygon_area":
            column["unit"] = "m2" if item.get("unit") == "m2" else "ft2"
        out.append(column)
        if len(out) >= 200:
            break
    return out


def field_plan(error_message: str | None) -> list[str]:
    """Column order saved with a buildings dataset."""
    raw = error_message or ""
    line = raw.split("\n", 1)[1].strip() if "\n" in raw else raw.strip()
    if not line.startswith("{"):
        return []
    try:
        data = json.loads(line)
    except json.JSONDecodeError:
        return []
    fields = data.get("fields") if isinstance(data, dict) else None
    if not isinstance(fields, list):
        return []
    return [
        str(name)
        for name in fields
        if isinstance(name, str) and name and not name.startswith("__")
    ]


def attach_field_plan(error_message: str | None, fields: list[str]) -> str:
    payload = json.dumps({"fields": fields}, ensure_ascii=False, separators=(",", ":"))
    head = (error_message or "").split("\n", 1)[0].strip()
    if head.startswith("{"):
        head = ""
    return f"{head}\n{payload}" if head else payload


def apply_field_plan(fields: list[str], error_message: str | None) -> list[str]:
    plan = field_plan(error_message)
    if not plan:
        return fields
    have = set(fields)
    ordered = [name for name in plan if name in have]
    covered = set(ordered)
    return ordered + [name for name in fields if name not in covered]


def _clean_keep(raw: list[str] | None) -> list[str] | None:
    """None means every field on the chosen polygon. A list is those names only."""
    if raw is None:
        return None
    out: list[str] = []
    seen: set[str] = set()
    for item in raw:
        key = str(item or "").strip()[:80]
        if not key or key.startswith("__") or key in seen:
            continue
        seen.add(key)
        out.append(key)
        if len(out) >= 200:
            break
    return out


_SQFT_PER_SQM = 1 / (0.3048 ** 2)


def _area_unit(name: str) -> str | None:
    key = " ".join(name.strip().lower().replace("²", "2").split())
    if "square meter" in key or key.endswith("(m2)"):
        return "m2"
    if (
        "square footage" in key
        or "square feet" in key
        or "sq ft" in key
        or "sqft" in key
        or key.endswith("(ft2)")
    ):
        return "ft2"
    return None


def _clean_area(raw: list[str] | None) -> list[str]:
    """Area columns from the attribute table. Other names are ignored."""
    out: list[str] = []
    seen: set[str] = set()
    for item in raw or []:
        key = str(item or "").strip()[:80]
        if _area_unit(key) is None:
            continue
        mark = key.lower()
        if mark in seen:
            continue
        seen.add(mark)
        out.append(key)
        if len(out) >= 4:
            break
    return out


def _area_overlay_sql(names: list[str] | None) -> tuple[str, dict[str, Any]]:
    """Polygon area under the attribute-table column name.

    A stored property of the same name is left as it is.
    """
    cleaned = _clean_area(names)
    if not cleaned:
        return "'{}'::jsonb", {}
    parts: list[str] = []
    params: dict[str, Any] = {}
    for index, name in enumerate(cleaned):
        unit = _area_unit(name) or "ft2"
        params[f"area_key_{index}"] = name
        params[f"area_scale_{index}"] = _SQFT_PER_SQM if unit == "ft2" else 1.0
        parts.append(
            "CASE WHEN COALESCE(p.properties, '{}'::jsonb) ? CAST(:area_key_{i} AS text) "
            "THEN '{}'::jsonb ELSE jsonb_build_object("
            "CAST(:area_key_{i} AS text), "
            "CASE WHEN ST_GeometryType(p.geom) IN ('ST_Polygon', 'ST_MultiPolygon') "
            "THEN to_jsonb(ROUND((ST_Area(p.geom::geography) * :area_scale_{i})::numeric, 2)) "
            "ELSE 'null'::jsonb END) END".replace("{i}", str(index))
        )
    return " || ".join(parts), params


def _clean_overlap(raw: str | None) -> str:
    """Which polygon keeps a building that meets more than one."""
    if raw in ("largest", "each"):
        return raw
    return "smallest"


_MATCH_PAGE = 4000


def _match_page_sql(props: str, overlap: str) -> str:
    """One page of buildings. The winner is chosen before any parcel measure.

    Square footage uses geography area. That stays on the rows that are kept,
    so a building that touches several parcels does not measure every one.
    """
    if overlap == "each":
        winner = """
          SELECT b.id AS bid, b.geom AS bgeom, b.height, b.confidence,
                 p.id AS pid, p.properties, p.geom AS pgeom
          FROM page b
          JOIN ms_poly p
            ON b.geom && p.geom AND ST_Intersects(b.geom, p.geom)
        """
    else:
        direction = "DESC" if overlap == "largest" else "ASC"
        winner = f"""
          SELECT DISTINCT ON (b.id)
                 b.id AS bid, b.geom AS bgeom, b.height, b.confidence,
                 p.id AS pid, p.properties, p.geom AS pgeom
          FROM page b
          JOIN ms_poly p
            ON b.geom && p.geom AND ST_Intersects(b.geom, p.geom)
          ORDER BY b.id, p.area {direction}, p.id
        """
    return f"""
        WITH page AS MATERIALIZED (
          SELECT id, geom, height, confidence
          FROM ms_bldg
          WHERE id > :cursor
          ORDER BY id
          LIMIT :batch
        ),
        winner AS MATERIALIZED (
          {winner}
        ),
        shaped AS (
          SELECT b.geom AS geom, {props} AS props
          FROM winner w,
               LATERAL (
                 SELECT w.bid AS id, w.bgeom AS geom, w.height, w.confidence
               ) b,
               LATERAL (
                 SELECT w.pid AS id, w.properties, w.pgeom AS geom
               ) p
        ),
        ins AS (
          INSERT INTO project_layer_features (id, project_layer_id, properties, geom)
          SELECT gen_random_uuid(), CAST(:out AS uuid), props, geom
          FROM shaped
          RETURNING 1
        )
        SELECT
          (SELECT count(*)::int FROM ins) AS inserted,
          (SELECT max(id) FROM page) AS tail,
          (SELECT count(*)::int FROM page) AS scanned
    """


def _building_match_sql(props: str, source_sql: str, overlap: str) -> str:
    """One building, several polygons: smallest, largest, or a row for each."""
    if overlap == "each":
        return (
            f"SELECT {props} AS props, b.geom"
            " FROM ms_bldg b"
            f" JOIN ({source_sql}) p"
            " ON b.geom && p.geom AND ST_Intersects(b.geom, p.geom)"
        )
    direction = "DESC" if overlap == "largest" else "ASC"
    return (
        "SELECT DISTINCT ON (b.id)"
        f" {props} AS props, b.geom"
        " FROM ms_bldg b"
        f" JOIN ({source_sql}) p"
        " ON b.geom && p.geom AND ST_Intersects(b.geom, p.geom)"
        f" ORDER BY b.id, ST_Area(p.geom) {direction}, p.id"
    )


def _explicit_column_sql(columns: list[dict[str, str]]) -> tuple[str, dict[str, Any]]:
    """One jsonb object per checked attribute-table column, in that order."""
    if not columns:
        return "'{}'::jsonb", {}
    parts: list[str] = []
    params: dict[str, Any] = {}
    for index, column in enumerate(columns):
        params[f"col_key_{index}"] = column["label"]
        if column["kind"] == "polygon_area":
            params[f"col_scale_{index}"] = (
                _SQFT_PER_SQM if column.get("unit") != "m2" else 1.0
            )
            parts.append(
                "jsonb_build_object(CAST(:col_key_{i} AS text), "
                "CASE WHEN ST_GeometryType(p.geom) IN ('ST_Polygon', 'ST_MultiPolygon') "
                "THEN to_jsonb(ROUND((ST_Area(p.geom::geography) * :col_scale_{i})::numeric, 2)) "
                "ELSE 'null'::jsonb END)".replace("{i}", str(index))
            )
            continue
        params[f"col_src_{index}"] = column["name"]
        parts.append(
            "jsonb_build_object(CAST(:col_key_{i} AS text), "
            "COALESCE(p.properties, '{}'::jsonb) -> CAST(:col_src_{i} AS text))".replace(
                "{i}", str(index)
            )
        )
    return " || ".join(parts), params


def _copied_props_sql(extras: str, keep: list[str] | None) -> str:
    gate = ""
    if keep is not None:
        gate = " AND e.key = ANY(CAST(:keep_keys AS text[]))"
    return (
        "COALESCE(("
        " SELECT jsonb_object_agg(e.key, e.value)"
        " FROM jsonb_each(COALESCE(p.properties, '{}'::jsonb)) e"
        " WHERE left(e.key, 2) <> '__'"
        + gate
        + "), '{}'::jsonb) || "
        + extras
    )


async def _new_layer(
    db: AsyncSession,
    project_id: UUID,
    source: ProjectLayer,
    *,
    sample: bool = False,
    title: str | None = None,
) -> ProjectLayer:
    if not title:
        title = (
            f"Buildings sample in {source.display_title}"
            if sample
            else f"Buildings in {source.display_title}"
        )
    layer = ProjectLayer(
        id=uuid4(),
        project_id=project_id,
        catalog_source_id=source.catalog_source_id,
        catalog_layer_id=f"service-{uuid4().hex[:12]}",
        layer_key=f"service:microsoft-buildings:{source.id}"[:300],
        dimension="service",
        display_title=title[:300],
        status="clipped",
        sort_order=999,
        feature_count=0,
        clipped_at=datetime.now(UTC),
        lineage={"tool": "service", "sourceLayerId": str(source.id), "citation": microsoft_buildings_citation()},
    )
    db.add(layer)
    await db.flush()
    return layer


async def _stage_match_polygons(
    db: AsyncSession,
    source: ProjectLayer,
    use_stored: bool,
    project_id: UUID,
    *,
    limited: bool,
) -> None:
    """Copy the polygons once, with a cheap area and a spatial index."""
    await db.execute(text("DROP TABLE IF EXISTS ms_poly"))
    if limited:
        sql = """
            CREATE TEMP TABLE ms_poly ON COMMIT DROP AS
            SELECT id, properties, geom, ST_Area(geom) AS area
            FROM ms_src
            WHERE geom IS NOT NULL
        """
        params: dict[str, Any] = {}
    elif use_stored:
        sql = """
            CREATE TEMP TABLE ms_poly ON COMMIT DROP AS
            SELECT id, properties, geom, ST_Area(geom) AS area
            FROM project_layer_features
            WHERE project_layer_id = CAST(:src AS uuid) AND geom IS NOT NULL
        """
        params = {"src": str(source.id)}
    else:
        sql = """
            CREATE TEMP TABLE ms_poly ON COMMIT DROP AS
            SELECT f.id, f.properties, f.geom, ST_Area(f.geom) AS area
            FROM catalog_source_features f
            CROSS JOIN (
              SELECT ST_MakeValid(study_area) AS g
              FROM projects WHERE id = CAST(:pid AS uuid)
            ) sa
            WHERE f.source_id = CAST(:sid AS uuid)
              AND f.geom && sa.g
              AND ST_Intersects(f.geom, sa.g)
        """
        params = {
            "sid": str(source.catalog_source_id),
            "pid": str(project_id),
        }
    await db.execute(text(sql), params)
    await db.execute(text("CREATE INDEX ms_poly_gix ON ms_poly USING GIST (geom)"))
    await db.execute(text("ANALYZE ms_poly"))


async def _insert_buildings(
    db: AsyncSession,
    job_id: str,
    layer_id: UUID,
    source: ProjectLayer,
    use_stored: bool,
    project_id: UUID,
    *,
    limited: bool = False,
    labels: dict[str, str] | None = None,
    keep: list[str] | None = None,
    area: list[str] | None = None,
    columns: list[dict[str, str]] | None = None,
    overlap: str = "smallest",
) -> int | None:
    """One row per building. The geometry is the whole footprint, never cut up.

    Any shared point counts, including a corner touch. When several polygons
    meet that footprint, Smallest or Largest keeps one of them. Each writes a
    row for every polygon that meets it. Equal area goes to the polygon id.
    A test loads one polygon, so every building that meets it is kept.
    """
    names = labels or _labels("")
    building_sql = """jsonb_build_object(
          CAST(:height_key AS text), b.height,
          CAST(:confidence_key AS text), b.confidence,
          CAST(:parcel_key AS text), p.id::text
        )"""
    if columns is not None:
        copied_sql, area_params = _explicit_column_sql(columns)
        props = f"({building_sql}) || ({copied_sql})"
    else:
        area_sql, area_params = _area_overlay_sql(area)
        props = (
            "("
            + _copied_props_sql(building_sql, keep)
            + ") || ("
            + area_sql
            + ")"
        )
    label_params = {
        "height_key": names["height"],
        "confidence_key": names["confidence"],
        "parcel_key": names["parcel"],
    }
    await _stage_match_polygons(
        db, source, use_stored, project_id, limited=limited
    )
    params: dict[str, Any] = {
        "out": str(layer_id),
        "batch": _MATCH_PAGE,
        **label_params,
    }
    if columns is None and keep is not None:
        params["keep_keys"] = keep
    params.update(area_params)
    total = int(
        (
            await db.execute(text("SELECT COUNT(*)::int FROM ms_bldg"))
        ).scalar_one()
        or 0
    )
    _set(
        job_id,
        phase="match",
        tilesDone=0,
        tilesTotal=max(total, 1),
        buildings=0,
        message="Matching buildings to polygons",
    )
    page_sql = text(_match_page_sql(props, _clean_overlap(overlap)))
    saved = 0
    scanned = 0
    cursor = 0
    while True:
        if _halt(job_id) == "cancel":
            await _drop_work(db)
            await db.rollback()
            _set(job_id, status="cancelled", phase="cancelled", message="Cancelled")
            return None
        row = (
            await db.execute(page_sql, {**params, "cursor": cursor})
        ).one()
        page_count = int(row.scanned or 0)
        if page_count <= 0:
            break
        saved += int(row.inserted or 0)
        scanned += page_count
        cursor = int(row.tail or cursor)
        _set(job_id, tilesDone=scanned, buildings=saved)
    return saved


async def _insert_empty_polygons(
    db: AsyncSession,
    layer_id: UUID,
    *,
    labels: dict[str, str] | None = None,
    keep: list[str] | None = None,
    area: list[str] | None = None,
    columns: list[dict[str, str]] | None = None,
) -> int:
    """One row per polygon that no building touches.

    A polygon that only meets a building kept by a smaller neighbor is not
    empty, and it does not receive that building, so it has no row here.
    """
    names = labels or _labels("")
    label_params = {
        "parcel_key": names["parcel"],
        "status_key": names["status"],
    }
    params: dict[str, Any] = {"out": str(layer_id), **label_params}
    source_sql = "SELECT id, properties, geom FROM ms_poly"
    status_sql = """jsonb_build_object(
          CAST(:parcel_key AS text), p.id::text,
          CAST(:status_key AS text), 'No buildings found'
        )"""
    if columns is not None:
        copied_sql, area_params = _explicit_column_sql(columns)
        props = f"({status_sql}) || ({copied_sql})"
    else:
        area_sql, area_params = _area_overlay_sql(area)
        props = (
            "("
            + _copied_props_sql(status_sql, keep)
            + ") || ("
            + area_sql
            + ")"
        )
    if columns is None and keep is not None:
        params["keep_keys"] = keep
    params.update(area_params)
    await db.execute(
        text(
            f"""
            INSERT INTO project_layer_features (id, project_layer_id, properties, geom)
            SELECT gen_random_uuid(), CAST(:out AS uuid), {props}, p.geom
            FROM ({source_sql}) p
            WHERE NOT EXISTS (
              SELECT 1 FROM ms_bldg b
              WHERE b.geom && p.geom AND ST_Intersects(b.geom, p.geom)
            )
            """
        ),
        params,
    )
    return int(
        (
            await db.execute(
                text(
                    """
                    SELECT COUNT(*)::int FROM project_layer_features
                    WHERE project_layer_id = :lid
                      AND properties->>(CAST(:status_key AS text)) = 'No buildings found'
                    """
                ),
                {"lid": str(layer_id), "status_key": names["status"]},
            )
        ).scalar_one()
        or 0
    )


async def _append(db: AsyncSession, source_id: UUID, *, limited: bool = False) -> int:
    sample = "AND p.id IN (SELECT id FROM ms_src)" if limited else ""
    await db.execute(text("SET LOCAL enable_seqscan = off"))
    await db.execute(
        text(
            f"""
            UPDATE project_layer_features AS parcel
            SET properties = COALESCE(parcel.properties, '{{}}'::jsonb) || jsonb_build_object(
              'building_count', COALESCE(hit.n, 0),
              'buildings', COALESCE(hit.buildings, '[]'::jsonb)
            )
            FROM (
              SELECT p.id,
                COUNT(b.id)::int AS n,
                jsonb_agg(
                  jsonb_build_object(
                    'height_m', b.height,
                    'confidence', b.confidence,
                    'footprint', ST_AsGeoJSON(b.geom)::json
                  )
                  ORDER BY b.id
                ) FILTER (WHERE b.id IS NOT NULL) AS buildings
              FROM project_layer_features p
              LEFT JOIN ms_bldg b
                ON b.geom && p.geom AND ST_Intersects(b.geom, p.geom)
              WHERE p.project_layer_id = CAST(:src AS uuid)
                {sample}
              GROUP BY p.id
            ) hit
            WHERE parcel.id = hit.id
            """
        ),
        {"src": str(source_id)},
    )
    total = (
        await db.execute(
            text(
                """
                SELECT COALESCE(SUM((properties->>'building_count')::int), 0)::int
                FROM project_layer_features
                WHERE project_layer_id = CAST(:src AS uuid)
                """
            ),
            {"src": str(source_id)},
        )
    ).scalar_one()
    return int(total or 0)
