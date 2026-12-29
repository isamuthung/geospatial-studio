"""Toolbox Clip: cut a target layer to chosen polygons, or to a field condition.

This is not the study-area clip. The mask is one or more polygon features
from a boundary dataset. A preview lists each polygon and whether the target
has anything inside it. The run refuses when any chosen polygon is empty.
"""

from __future__ import annotations

import json
from datetime import UTC, datetime
from typing import Any
from uuid import UUID, uuid4

from fastapi import HTTPException
from sqlalchemy import bindparam, text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import AsyncSession

from app.catalog_serialize import catalog_coverage_kind
from app.models import CatalogSource, ProjectLayer
from app.services.clip import draws_from_stored_rows
from app.services.derive_filter import attribute_clause
from app.viewport_tiles import parse_viewport_tile_marker

_POLYGON_TYPES = ("ST_Polygon", "ST_MultiPolygon")
_MAX_POLYGONS = 200
_MAX_PICKS = 40


def clip_layer_title(target: str, labels: list[str]) -> str:
    """Name the result after the one polygon, or after how many were used."""
    base = (target or "Layer").strip() or "Layer"
    if len(labels) == 1 and labels[0].strip():
        title = f"{base} clipped to {labels[0].strip()}"
    elif len(labels) > 1:
        title = f"{base} clipped to {len(labels)} polygons"
    else:
        title = f"{base} clipped"
    return title[:300]


def _parse_feature_ids(raw: Any) -> list[str]:
    if not isinstance(raw, list) or not raw:
        raise HTTPException(status_code=400, detail="Pick at least one polygon")
    if len(raw) > _MAX_PICKS:
        raise HTTPException(
            status_code=400,
            detail="Pick at most 40 polygons. Use a condition for a larger set",
        )
    out: list[str] = []
    seen: set[str] = set()
    for item in raw:
        try:
            parsed = str(UUID(str(item)))
        except (TypeError, ValueError) as exc:
            raise HTTPException(status_code=400, detail="A polygon id is not valid") from exc
        if parsed in seen:
            continue
        seen.add(parsed)
        out.append(parsed)
    return out


def _label_field(raw: Any) -> str:
    field = str(raw or "").strip()
    if not field or len(field) > 120:
        return ""
    return field


def _use_own_rows(layer: ProjectLayer, own_count: int) -> bool:
    """Same id space as the attribute table the polygon dropdown reads."""
    if own_count <= 0:
        return False
    if not layer.catalog_source_id or draws_from_stored_rows(layer):
        return True
    if parse_viewport_tile_marker(layer.error_message) is not None:
        return False
    return True


def _family(geom_type: str | None) -> str:
    token = (geom_type or "").lower()
    if "point" in token:
        return "point"
    if "line" in token:
        return "line"
    return "polygon"


async def _own_count(db: AsyncSession, layer_id: UUID) -> int:
    await db.execute(text("SET LOCAL statement_timeout = '15s'"))
    value = await db.scalar(
        text(
            """
            SELECT count(*)::int
            FROM project_layer_features
            WHERE project_layer_id = CAST(:lid AS uuid)
            """
        ),
        {"lid": str(layer_id)},
    )
    return int(value or 0)


async def _relation(
    db: AsyncSession, layer: ProjectLayer, prefix: str
) -> tuple[str, str, dict[str, Any]]:
    own = await _own_count(db, layer.id)
    if _use_own_rows(layer, own):
        return (
            "project_layer_features",
            f"project_layer_id = CAST(:{prefix}lid AS uuid)",
            {f"{prefix}lid": str(layer.id)},
        )
    if layer.catalog_source_id:
        return (
            "catalog_source_features",
            f"source_id = CAST(:{prefix}sid AS uuid)",
            {f"{prefix}sid": str(layer.catalog_source_id)},
        )
    raise HTTPException(status_code=400, detail="That layer has no features")


async def _require_polygons(
    db: AsyncSession, table: str, where: str, params: dict[str, Any]
) -> None:
    await db.execute(text("SET LOCAL statement_timeout = '15s'"))
    kind = await db.scalar(
        text(
            f"""
            SELECT ST_GeometryType(geom)
            FROM {table}
            WHERE {where} AND geom IS NOT NULL
            LIMIT 1
            """
        ),
        params,
    )
    if kind not in _POLYGON_TYPES:
        raise HTTPException(status_code=400, detail="Boundary must be a polygon dataset")


def _selector(params: dict[str, Any]) -> tuple[str, dict[str, Any], bool]:
    if params.get("mode") == "condition":
        condition = params.get("condition") if isinstance(params.get("condition"), dict) else {}
        rules = condition.get("rules") if isinstance(condition.get("rules"), list) else []
        clause, bound = attribute_clause(
            {"combine": condition.get("combine"), "rules": rules[:8]},
            alias="b",
        )
        if not clause:
            raise HTTPException(status_code=400, detail="Add a condition")
        return f"({clause})", bound, False
    ids = _parse_feature_ids(params.get("featureIds"))
    return "b.id::text IN :ids", {"ids": ids}, True


async def _is_raster(
    db: AsyncSession, layer: ProjectLayer
) -> tuple[bool, CatalogSource | None]:
    if not layer.catalog_source_id:
        return False, None
    source = await db.get(CatalogSource, layer.catalog_source_id)
    if source is None:
        return False, None
    return catalog_coverage_kind(source) == "raster", source


def _raster_bounds(source: CatalogSource) -> tuple[float, float, float, float] | None:
    from app.services.raster_ingest import raster_meta_from_document

    doc = source.document if isinstance(source.document, dict) else {}
    meta = raster_meta_from_document(doc)
    for raw in (meta.get("bounds"), meta.get("extent"), doc.get("extent")):
        if not isinstance(raw, (list, tuple)) or len(raw) != 4:
            continue
        try:
            west, south, east, north = (float(raw[0]), float(raw[1]), float(raw[2]), float(raw[3]))
        except (TypeError, ValueError):
            continue
        if west < east and south < north:
            return west, south, east, north
    return None


def _hit_sql(raster: bool) -> str:
    if raster:
        return """
            ST_Intersects(
              b.geom,
              ST_MakeEnvelope(
                CAST(:west AS float8),
                CAST(:south AS float8),
                CAST(:east AS float8),
                CAST(:north AS float8),
                4326
              )
            )
        """
    return """
        EXISTS (
          SELECT 1
          FROM {target_table} t
          WHERE {target_where}
            AND t.geom && b.geom
            AND ST_Intersects(t.geom, b.geom)
        )
    """


async def _polygons(
    db: AsyncSession,
    *,
    boundary: ProjectLayer,
    target: ProjectLayer,
    params: dict[str, Any],
    raster_bounds: tuple[float, float, float, float] | None,
) -> list[dict[str, Any]]:
    table, where, located = await _relation(db, boundary, "b_")
    await _require_polygons(db, table, where, located)
    selector, extra, expanding = _selector(params)
    label = _label_field(params.get("labelField"))
    bound: dict[str, Any] = {**located, **extra, "label_field": label}
    hit = _hit_sql(raster_bounds is not None)
    if raster_bounds is None:
        target_table, target_where, target_params = await _relation(db, target, "t_")
        hit = hit.format(target_table=target_table, target_where=target_where)
        bound.update(target_params)
    else:
        west, south, east, north = raster_bounds
        bound.update({"west": west, "south": south, "east": east, "north": north})
    sql = f"""
        SELECT b.id::text AS feature_id,
               COALESCE(
                 NULLIF(BTRIM(b.properties ->> :label_field), ''),
                 LEFT(b.id::text, 8)
               ) AS label,
               ({hit}) AS hit
        FROM {table} b
        WHERE {where}
          AND ST_GeometryType(b.geom) IN ('ST_Polygon', 'ST_MultiPolygon')
          AND {selector}
        ORDER BY 2
        LIMIT {_MAX_POLYGONS + 1}
    """
    statement = text(sql)
    if expanding:
        statement = statement.bindparams(bindparam("ids", expanding=True))
    await db.execute(text("SET LOCAL statement_timeout = '25s'"))
    try:
        result = await db.execute(statement, bound)
    except DBAPIError as exc:
        await db.rollback()
        raise HTTPException(status_code=504, detail="The polygon check did not finish") from exc
    rows = list(result.mappings())
    if len(rows) > _MAX_POLYGONS:
        raise HTTPException(
            status_code=400,
            detail="That matches more than 200 polygons. Narrow it",
        )
    if expanding and len(rows) < len(extra.get("ids") or []):
        raise HTTPException(
            status_code=400,
            detail="One of those polygons is not in that dataset",
        )
    return [
        {
            "featureId": row["feature_id"],
            "label": str(row["label"] or ""),
            "empty": not bool(row["hit"]),
        }
        for row in rows
    ]


def _empty_detail(rows: list[dict[str, Any]]) -> str | None:
    empty = [row for row in rows if row.get("empty")]
    if not empty:
        return None
    extra = len(empty) - 1
    detail = f"No target data in {empty[0].get('label') or 'that polygon'}"
    if extra == 1:
        detail += " and 1 other polygon"
    elif extra > 1:
        detail += f" and {extra} other polygons"
    return detail


async def _next_sort(db: AsyncSession, project_id: UUID) -> int:
    value = await db.scalar(
        text(
            """
            SELECT COALESCE(MAX(sort_order), 0) + 1
            FROM project_layers
            WHERE project_id = CAST(:pid AS uuid)
            """
        ),
        {"pid": str(project_id)},
    )
    return int(value or 1)


def _layer_payload(
    layer: ProjectLayer,
    *,
    family: str | None,
    coverage: str,
    extent: list[float] | None,
) -> dict[str, Any]:
    return {
        "id": str(layer.id),
        "title": layer.display_title,
        "display_title": layer.display_title,
        "featureCount": layer.feature_count,
        "feature_count": layer.feature_count,
        "status": layer.status,
        "catalog_layer_id": layer.catalog_layer_id,
        "catalog_source_id": str(layer.catalog_source_id) if layer.catalog_source_id else None,
        "layer_key": layer.layer_key,
        "dimension": layer.dimension,
        "sort_order": layer.sort_order,
        "geometry_kind": family,
        "coverage_kind": coverage,
        "extent": extent,
    }


def _run_body(
    *,
    layer: ProjectLayer,
    target: ProjectLayer,
    boundary: ProjectLayer,
    rows: list[dict[str, Any]],
    matched: int,
    coverage: str,
    family: str | None,
    extent: list[float] | None,
    mode: str,
) -> dict[str, Any]:
    title = layer.display_title
    summary = f"Clipped to {len(rows)} polygon" + ("" if len(rows) == 1 else "s")
    payload = _layer_payload(layer, family=family, coverage=coverage, extent=extent)
    return {
        "message": f"Added {title}. {summary}",
        "output": "record",
        "outcome": "layer",
        "preview": False,
        "run": {
            "tool": "clip",
            "title": title,
            "titleA": target.display_title,
            "titleB": boundary.display_title,
            "sourceALayerId": str(target.id),
            "sourceBLayerId": str(boundary.id),
            "innerCount": int(target.feature_count or 0),
            "boundaryCount": len(rows),
            "matchedCount": matched,
            "matchedComplete": True,
            "mode": mode,
            "summary": summary,
            "detail": summary,
            "resultLabel": "Clipped",
        },
        "layer": payload,
        "layers": [payload],
    }


async def _insert_vector(
    db: AsyncSession,
    *,
    layer_id: UUID,
    target: ProjectLayer,
    boundary: ProjectLayer,
    params: dict[str, Any],
) -> int:
    target_table, target_where, target_params = await _relation(db, target, "t_")
    boundary_table, boundary_where, boundary_params = await _relation(db, boundary, "b_")
    selector, extra, expanding = _selector(params)
    bound = {
        **target_params,
        **boundary_params,
        **extra,
        "new_id": str(layer_id),
    }
    sql = f"""
        INSERT INTO project_layer_features (id, project_layer_id, properties, geom)
        SELECT gen_random_uuid(),
               CAST(:new_id AS uuid),
               COALESCE(cut.properties, '{{}}'::jsonb),
               cut.geom
        FROM (
          SELECT t.properties,
                 CASE
                   WHEN ST_GeometryType(t.geom) IN ('ST_Point', 'ST_MultiPoint')
                     THEN ST_CollectionExtract(
                       ST_MakeValid(ST_Intersection(ST_MakeValid(t.geom), ST_MakeValid(mask.geom))), 1
                     )
                   -- A line the mask fully covers is kept as is: GEOS 3.9's overlay can
                   -- return an empty intersection for some straight segments inside it.
                   WHEN ST_GeometryType(t.geom) IN ('ST_LineString', 'ST_MultiLineString')
                        AND ST_CoveredBy(t.geom, mask.geom)
                     THEN ST_Multi(t.geom)
                   WHEN ST_GeometryType(t.geom) IN ('ST_LineString', 'ST_MultiLineString')
                     THEN ST_CollectionExtract(
                       ST_MakeValid(ST_Intersection(ST_MakeValid(t.geom), ST_MakeValid(mask.geom))), 2
                     )
                   ELSE ST_CollectionExtract(
                     ST_MakeValid(ST_Intersection(ST_MakeValid(t.geom), ST_MakeValid(mask.geom))), 3
                   )
                 END AS geom
          FROM {target_table} t
          CROSS JOIN (
            SELECT ST_UnaryUnion(ST_Collect(ST_MakeValid(b.geom))) AS geom
            FROM {boundary_table} b
            WHERE {boundary_where}
              AND ST_GeometryType(b.geom) IN ('ST_Polygon', 'ST_MultiPolygon')
              AND {selector}
          ) mask
          WHERE {target_where}
            AND mask.geom IS NOT NULL
            AND t.geom && mask.geom
            AND ST_Intersects(t.geom, mask.geom)
        ) cut
        WHERE cut.geom IS NOT NULL AND NOT ST_IsEmpty(cut.geom)
    """
    statement = text(sql)
    if expanding:
        statement = statement.bindparams(bindparam("ids", expanding=True))
    await db.execute(text("SET LOCAL statement_timeout = '120s'"))
    await db.execute(statement, bound)
    stored = await db.scalar(
        text(
            """
            SELECT count(*)::int
            FROM project_layer_features
            WHERE project_layer_id = CAST(:new_id AS uuid)
            """
        ),
        {"new_id": str(layer_id)},
    )
    return int(stored or 0)


async def _vector_meta(
    db: AsyncSession, layer_id: UUID
) -> tuple[str, list[float] | None]:
    params = {"lid": str(layer_id)}
    kind = await db.scalar(
        text(
            """
            SELECT ST_GeometryType(geom)
            FROM project_layer_features
            WHERE project_layer_id = CAST(:lid AS uuid) AND geom IS NOT NULL
            GROUP BY ST_GeometryType(geom)
            ORDER BY count(*) DESC
            LIMIT 1
            """
        ),
        params,
    )
    box = (
        await db.execute(
            text(
                """
                SELECT ST_XMin(ST_Extent(geom)) AS west,
                       ST_YMin(ST_Extent(geom)) AS south,
                       ST_XMax(ST_Extent(geom)) AS east,
                       ST_YMax(ST_Extent(geom)) AS north
                FROM project_layer_features
                WHERE project_layer_id = CAST(:lid AS uuid) AND geom IS NOT NULL
                """
            ),
            params,
        )
    ).mappings().first()
    extent = None
    if box is not None and box["west"] is not None:
        extent = [float(box["west"]), float(box["south"]), float(box["east"]), float(box["north"])]
    return _family(str(kind) if kind else None), extent


async def _mask_geojson(
    db: AsyncSession,
    boundary: ProjectLayer,
    params: dict[str, Any],
) -> tuple[dict[str, Any], tuple[float, float, float, float]]:
    table, where, located = await _relation(db, boundary, "b_")
    selector, extra, expanding = _selector(params)
    bound = {**located, **extra}
    sql = f"""
        SELECT ST_AsGeoJSON(ST_UnaryUnion(ST_Collect(ST_MakeValid(b.geom)))) AS geom,
               ST_XMin(ST_Extent(b.geom)) AS west,
               ST_YMin(ST_Extent(b.geom)) AS south,
               ST_XMax(ST_Extent(b.geom)) AS east,
               ST_YMax(ST_Extent(b.geom)) AS north
        FROM {table} b
        WHERE {where}
          AND ST_GeometryType(b.geom) IN ('ST_Polygon', 'ST_MultiPolygon')
          AND {selector}
    """
    statement = text(sql)
    if expanding:
        statement = statement.bindparams(bindparam("ids", expanding=True))
    await db.execute(text("SET LOCAL statement_timeout = '60s'"))
    row = (await db.execute(statement, bound)).mappings().first()
    if row is None or not row["geom"] or row["west"] is None:
        raise HTTPException(status_code=400, detail="No polygons matched")
    geom = json.loads(row["geom"]) if isinstance(row["geom"], str) else row["geom"]
    if not isinstance(geom, dict):
        raise HTTPException(status_code=400, detail="No polygons matched")
    return geom, (
        float(row["west"]),
        float(row["south"]),
        float(row["east"]),
        float(row["north"]),
    )


async def _clip_raster(
    db: AsyncSession,
    *,
    project_id: UUID,
    layer: ProjectLayer,
    source: CatalogSource,
    boundary: ProjectLayer,
    params: dict[str, Any],
) -> None:
    from app.services.artifact_storage import get_artifact_storage
    from app.services.raster_clip import raster_window_key, window_raster_bytes
    from app.services.raster_detect import RasterIngestNotReady
    from app.services.raster_ingest import raster_artifact_key, raster_meta_from_document

    meta = raster_meta_from_document(source.document if isinstance(source.document, dict) else {})
    if str(meta.get("mode") or "") == "live":
        raise HTTPException(
            status_code=400,
            detail="Clip a file raster. This one is a live map service",
        )
    key = str(meta.get("artifactKey") or raster_artifact_key(source.id)).strip()
    if not key:
        raise HTTPException(status_code=400, detail="That raster has no file to clip")
    geom, envelope = await _mask_geojson(db, boundary, params)
    storage = get_artifact_storage()
    try:
        raw = await storage.get(key)
    except Exception as exc:
        raise HTTPException(status_code=400, detail="That raster file could not be read") from exc
    try:
        cropped = window_raster_bytes(
            raw,
            envelope,
            color_table=meta.get("colorTable"),
            mask_geojson=geom,
        )
    except RasterIngestNotReady as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    if not cropped:
        raise HTTPException(status_code=400, detail="No raster cells fall inside those polygons")
    await storage.put(raster_window_key(project_id, layer.id), cropped, "image/tiff")


async def run_feature_clip(
    db: AsyncSession,
    *,
    project_id: UUID,
    target: ProjectLayer,
    boundary: ProjectLayer,
    params: dict[str, Any],
) -> dict[str, Any]:
    if target.id == boundary.id:
        raise HTTPException(status_code=400, detail="Choose a target and a different polygon boundary")
    body = params if isinstance(params, dict) else {}
    raster, source = await _is_raster(db, target)
    if raster and source is not None:
        from app.services.raster_ingest import raster_meta_from_document

        meta = raster_meta_from_document(
            source.document if isinstance(source.document, dict) else {}
        )
        if str(meta.get("mode") or "") == "live":
            raise HTTPException(
                status_code=400,
                detail="Clip a file raster. This one is a live map service",
            )
    bounds = _raster_bounds(source) if raster and source is not None else None
    if raster and bounds is None:
        raise HTTPException(status_code=400, detail="That raster has no extent to clip to")
    try:
        rows = await _polygons(
            db,
            boundary=boundary,
            target=target,
            params=body,
            raster_bounds=bounds,
        )
    except HTTPException:
        raise
    except DBAPIError as exc:
        await db.rollback()
        raise HTTPException(status_code=504, detail="The polygon check did not finish") from exc
    if body.get("preview"):
        return {"preview": True, "output": "preview", "entries": rows}
    if not rows:
        raise HTTPException(status_code=400, detail="No polygons matched")
    empty = _empty_detail(rows)
    if empty:
        raise HTTPException(status_code=400, detail=empty)

    mode = "condition" if body.get("mode") == "condition" else "entries"
    labels = [str(row.get("label") or "") for row in rows]
    layer = ProjectLayer(
        id=uuid4(),
        project_id=project_id,
        catalog_source_id=target.catalog_source_id if raster else None,
        catalog_layer_id=f"derived-{uuid4().hex[:12]}",
        layer_key=f"clip:{str(target.id)[:8]}:{str(boundary.id)[:8]}"[:300],
        dimension="derived",
        display_title=clip_layer_title(target.display_title, labels),
        status="clipped",
        sort_order=await _next_sort(db, project_id),
        feature_count=0,
        error_message=None,
        clipped_at=datetime.now(UTC),
        lineage={"tool": "clip", "sourceLayerId": str(target.id)},
    )
    db.add(layer)
    await db.flush()
    from app.services.source_citation import NOTE_CLIP, stamp_derived_citation

    await stamp_derived_citation(db, layer, target, NOTE_CLIP, tool="clip")
    try:
        if raster and source is not None:
            await _clip_raster(
                db,
                project_id=project_id,
                layer=layer,
                source=source,
                boundary=boundary,
                params=body,
            )
            layer.feature_count = 1
            family = None
            extent = [bounds[0], bounds[1], bounds[2], bounds[3]] if bounds else None
            matched = 1
        else:
            stored = await _insert_vector(
                db,
                layer_id=layer.id,
                target=target,
                boundary=boundary,
                params=body,
            )
            if stored <= 0:
                raise HTTPException(
                    status_code=400,
                    detail="No target data inside those polygons",
                )
            layer.feature_count = stored
            family, extent = await _vector_meta(db, layer.id)
            matched = stored
        await db.commit()
    except HTTPException:
        await db.rollback()
        raise
    except DBAPIError as exc:
        await db.rollback()
        raise HTTPException(status_code=504, detail="Clip did not finish") from exc
    except Exception:
        await db.rollback()
        raise
    return _run_body(
        layer=layer,
        target=target,
        boundary=boundary,
        rows=rows,
        matched=matched,
        coverage="raster" if raster else "vector",
        family=family,
        extent=extent,
        mode=mode,
    )
