"""Spatial analysis ops on project layer features (PostGIS + attribute math)."""

from __future__ import annotations

import json
import math
from typing import Any
from uuid import UUID, uuid4

from fastapi import HTTPException, status
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import ProjectLayer


# Buffer's Study Area choice. Not a project-layer UUID.
STUDY_AREA_INPUT = "__study_area__"

# Nested shells in city boundaries survive ST_MakeValid and break intersection.
_STUDY_AREA_GEOM_SQL = """
ST_Multi(
  ST_UnaryUnion(
    ST_CollectionExtract(ST_MakeValid(study_area), 3)
  )
)
"""


async def _layer(db: AsyncSession, project_id: UUID, layer_id: UUID) -> ProjectLayer:
    row = await db.get(ProjectLayer, layer_id)
    if row is None or row.project_id != project_id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Layer not found")
    return row


async def materialize_study_area_layer(db: AsyncSession, project_id: UUID) -> ProjectLayer:
    """One polygon layer of the project study area, so Buffer and Clip can use it.

    Study-boundary catalogs cannot be staged as map layers. The boundary chosen
    at onboarding still lives on the project, and Toolbox reads project layers.
    """
    existing = (
        await db.execute(
            text(
                """
                SELECT id FROM project_layers
                WHERE project_id = :pid AND layer_key = 'study-area'
                LIMIT 1
                """
            ),
            {"pid": str(project_id)},
        )
    ).first()
    if existing is not None:
        row = await db.get(ProjectLayer, existing.id)
        if row is not None:
            await _store_study_area_geom(db, project_id, row.id)
            return row
    name = (
        await db.scalar(
            text(
                """
                SELECT COALESCE(NULLIF(btrim(county_name), ''), 'Study Area')
                FROM projects
                WHERE id = :pid AND study_area IS NOT NULL
                """
            ),
            {"pid": str(project_id)},
        )
    )
    if not name:
        raise HTTPException(status_code=400, detail="This project has no study area")
    title = str(name)[:300]
    layer = ProjectLayer(
        id=uuid4(),
        project_id=project_id,
        catalog_source_id=None,
        catalog_layer_id=f"study-area-{uuid4().hex[:12]}",
        layer_key="study-area",
        dimension="boundary",
        display_title=title,
        status="clipped",
        sort_order=0,
        feature_count=1,
        lineage={"tool": "study-area"},
    )
    db.add(layer)
    await db.flush()
    await _store_study_area_geom(db, project_id, layer.id, title=title)
    return layer


async def _store_study_area_geom(
    db: AsyncSession,
    project_id: UUID,
    layer_id: UUID,
    *,
    title: str | None = None,
) -> None:
    """Write one valid polygon. Replace a previous copy that was still invalid."""
    geom = _STUDY_AREA_GEOM_SQL
    if title is None:
        updated = await db.execute(
            text(
                f"""
                UPDATE project_layer_features
                SET geom = (
                  SELECT {geom}
                  FROM projects
                  WHERE id = :pid AND study_area IS NOT NULL
                )
                WHERE project_layer_id = :lid
                """
            ),
            {"pid": str(project_id), "lid": str(layer_id)},
        )
        if not updated.rowcount:
            raise HTTPException(status_code=400, detail="This project has no study area")
    else:
        inserted = await db.execute(
            text(
                f"""
                INSERT INTO project_layer_features (id, project_layer_id, properties, geom)
                SELECT gen_random_uuid(),
                       CAST(:lid AS uuid),
                       jsonb_build_object('name', CAST(:name AS text)),
                       {geom}
                FROM projects
                WHERE id = :pid AND study_area IS NOT NULL
                """
            ),
            {"lid": str(layer_id), "pid": str(project_id), "name": title},
        )
        if not inserted.rowcount:
            raise HTTPException(status_code=400, detail="This project has no study area")
    valid = await db.scalar(
        text(
            """
            SELECT ST_IsValid(geom)
            FROM project_layer_features
            WHERE project_layer_id = :lid
            LIMIT 1
            """
        ),
        {"lid": str(layer_id)},
    )
    if not valid:
        raise HTTPException(status_code=400, detail="Study area geometry is not valid")


def _meters(distance: float, units: str) -> float:
    u = (units or "meters").lower()
    if u in ("m", "meters", "metre", "metres"):
        return distance
    if u in ("km", "kilometers", "kilometres"):
        return distance * 1000.0
    if u in ("ft", "feet"):
        return distance * 0.3048
    if u in ("mi", "miles"):
        return distance * 1609.344
    return distance


async def _register_derived_layer(
    db: AsyncSession,
    *,
    project_id: UUID,
    title: str,
    source_layer: ProjectLayer,
    meta: dict[str, Any],
    feature_count: int,
) -> ProjectLayer:
    layer = ProjectLayer(
        id=uuid4(),
        project_id=project_id,
        catalog_source_id=source_layer.catalog_source_id,
        catalog_layer_id=f"derived-{uuid4().hex[:12]}",
        layer_key=f"derived:{title}",
        dimension="derived",
        display_title=title,
        status="clipped",
        sort_order=999,
        feature_count=feature_count,
        error_message=None,
    )
    # stash meta on error_message JSON? Better: use a side channel via response.
    # Store lineage in layer_key + display; client gets meta in API response.
    db.add(layer)
    await db.flush()
    return layer


async def run_spatial_tool(
    db: AsyncSession,
    *,
    project_id: UUID,
    tool: str,
    layer_id: UUID,
    candidate_layer_id: UUID | None,
    params: dict[str, Any],
    output: str | None = None,
) -> dict[str, Any]:
    src = await _layer(db, project_id, layer_id)

    if tool == "buffer":
        result = await _buffer(db, project_id, src, params)
    elif tool == "dissolve":
        result = await _dissolve(db, project_id, src, params)
    elif tool == "find_nearest":
        if not candidate_layer_id:
            raise HTTPException(status_code=400, detail="candidateLayerId required")
        cand = await _layer(db, project_id, candidate_layer_id)
        result = await _find_nearest(db, project_id, src, cand, params)
    elif tool == "match_within_distance":
        if not candidate_layer_id:
            raise HTTPException(status_code=400, detail="candidateLayerId required")
        cand = await _layer(db, project_id, candidate_layer_id)
        result = await _match_within_distance(db, project_id, src, cand, params)
    elif tool == "overlap_keep":
        if not candidate_layer_id:
            raise HTTPException(status_code=400, detail="candidateLayerId required")
        cand = await _layer(db, project_id, candidate_layer_id)
        from app.services.overlap import run_overlap

        result = await run_overlap(
            db,
            project_id=project_id,
            inner=src,
            boundary=cand,
            params=params if isinstance(params, dict) else {},
        )
    elif tool == "clip":
        if not candidate_layer_id:
            raise HTTPException(status_code=400, detail="candidateLayerId required")
        cand = await _layer(db, project_id, candidate_layer_id)
        from app.services.feature_clip import run_feature_clip

        result = await run_feature_clip(
            db,
            project_id=project_id,
            target=src,
            boundary=cand,
            params=params if isinstance(params, dict) else {},
        )
    elif tool == "spatial_aggregate":
        if not candidate_layer_id:
            raise HTTPException(status_code=400, detail="candidateLayerId (summary) required")
        cand = await _layer(db, project_id, candidate_layer_id)
        result = await _spatial_aggregate(db, project_id, src, cand, params)
    elif tool in ("ratio", "percent_change", "z_score"):
        result = await _field_math(db, project_id, src, tool, params)
    elif tool == "summary_stats":
        result = await _summary_stats(db, src, params)
    else:
        raise HTTPException(status_code=400, detail=f"Tool not ready: {tool}")

    if output:
        result["output"] = output
    elif "output" not in result:
        result["output"] = "table" if tool == "summary_stats" else "layer"
    return result


# Question-mode operationId → legacy tool id.
_QUESTION_OPERATION_MAP: dict[str, str] = {
    "clip": "clip",
    "buffer": "buffer",
    "dissolve": "dissolve",
    "find_nearest": "find_nearest",
    "match_within_distance": "match_within_distance",
    "count_points_in_polygons": "spatial_aggregate",
    "spatial_aggregate": "spatial_aggregate",
    "summary_stats": "summary_stats",
    "ratio": "ratio",
    "percent_change": "percent_change",
    "z_score": "z_score",
}

_READY_TOOLS = frozenset(_QUESTION_OPERATION_MAP.values())


def _normalize_operation_id(raw: str) -> str:
    """Accept snake / kebab / spaced / mixed-case ids from the client."""
    return (
        str(raw or "")
        .strip()
        .lower()
        .replace("-", "_")
        .replace(" ", "_")
    )


def _resolve_question_tool(body: dict[str, Any]) -> str | None:
    candidates = [
        body.get("operationId"),
        body.get("operation_id"),
        body.get("tool"),
    ]
    for raw in candidates:
        if not raw:
            continue
        key = _normalize_operation_id(str(raw))
        if key in _QUESTION_OPERATION_MAP:
            return _QUESTION_OPERATION_MAP[key]
        if key in _READY_TOOLS:
            return key
    return None


async def run_spatial_question(
    db: AsyncSession,
    *,
    project_id: UUID,
    body: dict[str, Any],
) -> dict[str, Any]:
    """Execute a question-first spatial payload by mapping onto ready tools."""
    operation_id = str(body.get("operationId") or body.get("tool") or "")
    raw_layer_inputs = body.get("layerInputs")
    layer_inputs = (
        [
            item
            for item in raw_layer_inputs
            if isinstance(item, dict) and item.get("layerId")
        ]
        if isinstance(raw_layer_inputs, list)
        else []
    )
    primary_layer_id = body.get("primaryLayerId") or body.get("layerId") or (
        layer_inputs[0]["layerId"] if layer_inputs else None
    )
    if not operation_id or not primary_layer_id:
        raise HTTPException(
            status_code=400,
            detail="operationId and at least one layer input required",
        )

    tool = _resolve_question_tool(body)
    if not tool:
        raise HTTPException(
            status_code=400,
            detail=f"Operation not ready: {operation_id}",
        )
    if str(primary_layer_id) == STUDY_AREA_INPUT:
        if tool != "buffer":
            raise HTTPException(
                status_code=400,
                detail="Study Area is an input for Buffer",
            )
        study = await materialize_study_area_layer(db, project_id)
        primary_layer_id = str(study.id)

    related = (
        body.get("relatedLayerId")
        or body.get("candidateLayerId")
        or (layer_inputs[1]["layerId"] if len(layer_inputs) > 1 else None)
    )
    measure = body.get("measure") or {}
    summarize = body.get("summarize") or {}
    calculate = body.get("calculate") or {}
    output = str(body.get("output") or "layer")

    params: dict[str, Any] = {}
    if isinstance(measure, dict):
        if measure.get("distance") is not None:
            params["distance"] = measure.get("distance")
        if measure.get("units"):
            params["units"] = measure.get("units")
        if measure.get("style"):
            params["style"] = measure.get("style")
        if measure.get("maxNearest") is not None:
            params["maxNearest"] = measure.get("maxNearest")
        if measure.get("groupField"):
            params["groupField"] = measure.get("groupField")
        if measure.get("geometryPriority"):
            params["geometryPriority"] = measure.get("geometryPriority")
        if measure.get("matchRule"):
            params["matchRule"] = measure.get("matchRule")
    if isinstance(summarize, dict):
        if summarize.get("op"):
            params["operation"] = summarize.get("op")
        if summarize.get("field"):
            params["valueField"] = summarize.get("field")
        if summarize.get("resultField"):
            params["resultField"] = summarize.get("resultField")
    if isinstance(calculate, dict):
        if calculate.get("newFieldName"):
            params["newFieldName"] = calculate.get("newFieldName")
        if calculate.get("expression"):
            params["expression"] = calculate.get("expression")
        if calculate.get("numerator"):
            params["numerator"] = calculate.get("numerator")
        if calculate.get("denominator"):
            params["denominator"] = calculate.get("denominator")
        if calculate.get("valueField"):
            params["valueField"] = calculate.get("valueField")
        if calculate.get("resultField"):
            params["resultField"] = calculate.get("resultField")

    # Preserve the complete ordered layer/condition model in the question
    # contract. Ready Phase 1 adapters currently consume their first one or
    # two layer roles; later multi-layer operations can consume the same list.
    _ = layer_inputs
    _ = body.get("primaryConditions")
    _ = body.get("relatedConditions")
    _ = body.get("predicate")

    needs_related = tool in (
        "find_nearest",
        "spatial_aggregate",
        "match_within_distance",
    )
    if needs_related and not related:
        raise HTTPException(status_code=400, detail="relatedLayerId required")

    return await run_spatial_tool(
        db,
        project_id=project_id,
        tool=tool,
        layer_id=UUID(str(primary_layer_id)),
        candidate_layer_id=UUID(str(related)) if related else None,
        params=params,
        output=output,
    )


async def _copy_features_from_sql(
    db: AsyncSession,
    *,
    new_layer_id: UUID,
    sql: str,
    bind: dict[str, Any],
) -> int:
    # Insert selected geometries into project_layer_features
    # Note: geom column exists via raw SQL in clip migration
    result = await db.execute(
        text(
            f"""
            INSERT INTO project_layer_features (id, project_layer_id, properties, geom, created_at)
            SELECT gen_random_uuid(), :new_layer_id, props, geom, now()
            FROM ({sql}) q
            """
        ),
        {**bind, "new_layer_id": str(new_layer_id)},
    )
    await db.flush()
    return result.rowcount or 0


async def _project_analysis_srid(db: AsyncSession, project_id: UUID) -> int:
    from app.services.analysis_crs import default_analysis_srid

    row = (
        await db.execute(
            text(
                """
                SELECT analysis_srid,
                       COALESCE(ST_X(ST_Centroid(study_area)), center_lng) AS lng,
                       COALESCE(ST_Y(ST_Centroid(study_area)), center_lat) AS lat
                FROM projects
                WHERE id = :pid
                """
            ),
            {"pid": str(project_id)},
        )
    ).one()
    srid = int(row.analysis_srid or 0)
    if srid <= 0:
        srid = default_analysis_srid(row.lng, row.lat)
    return srid


async def _buffer(
    db: AsyncSession, project_id: UUID, src: ProjectLayer, params: dict[str, Any]
) -> dict[str, Any]:
    from app.services.analysis_crs import buffer_distance_in_crs

    units = str(params.get("units") or "meters")
    distance = float(params.get("distance") or 0)
    style = str(params.get("style") or "overlap")
    srid = await _project_analysis_srid(db, project_id)
    dist = buffer_distance_in_crs(distance, units, srid)
    title = f"Buffer · {src.display_title}"
    lineage = {
        "tool": "buffer",
        "sourceLayerId": str(src.id),
        "analysisSrid": srid,
        "distance": distance,
        "units": units,
        "style": style,
    }
    new = await _register_derived_layer(
        db,
        project_id=project_id,
        title=title,
        source_layer=src,
        meta=lineage,
        feature_count=0,
    )
    new.lineage = lineage
    from app.services.source_citation import NOTE_BUFFER, stamp_derived_citation

    await stamp_derived_citation(db, new, src, NOTE_BUFFER, tool="buffer")
    # Buffer in the project analysis CRS, then store the result as WGS 84.
    # 16 segments per quarter circle keeps a 100 m circle within 0.5% of πr².
    # PostGIS defaults to 8, which is about 0.6% small.
    if style == "dissolve":
        sql = """
            SELECT '{}'::jsonb AS props,
                   ST_Transform(
                     ST_UnaryUnion(
                       ST_Collect(
                         ST_Buffer(ST_Transform(f.geom, CAST(:srid AS integer)), CAST(:dist AS float8), 16)
                       )
                     ),
                     4326
                   ) AS geom
            FROM project_layer_features f
            WHERE f.project_layer_id = :src_id
        """
    else:
        sql = """
            SELECT f.properties AS props,
                   ST_Transform(
                     ST_Buffer(ST_Transform(f.geom, CAST(:srid AS integer)), CAST(:dist AS float8), 16),
                     4326
                   ) AS geom
            FROM project_layer_features f
            WHERE f.project_layer_id = :src_id
        """
    count = await _copy_features_from_sql(
        db,
        new_layer_id=new.id,
        sql=sql,
        bind={"src_id": str(src.id), "dist": dist, "srid": srid},
    )
    new.feature_count = count
    await db.commit()
    await db.refresh(new)
    return {
        "message": f"Buffered {count} feature(s)",
        "analysisSrid": srid,
        "distance": distance,
        "units": units,
        "layer": {
            "id": str(new.id),
            "title": new.display_title,
            "feature_count": new.feature_count,
            "dimension": "derived",
            "lineage": lineage,
        },
    }


async def _dissolve(
    db: AsyncSession, project_id: UUID, src: ProjectLayer, params: dict[str, Any]
) -> dict[str, Any]:
    group = (params.get("groupField") or "").strip()
    title = f"Dissolve · {src.display_title}"
    new = await _register_derived_layer(
        db,
        project_id=project_id,
        title=title,
        source_layer=src,
        meta={"tool": "dissolve", "sourceLayerId": str(src.id)},
        feature_count=0,
    )
    if group:
        sql = """
            SELECT jsonb_build_object(:gkey, f.properties ->> :gkey) AS props,
                   ST_UnaryUnion(ST_Collect(ST_MakeValid(f.geom))) AS geom
            FROM project_layer_features f
            WHERE f.project_layer_id = :src_id
            GROUP BY f.properties ->> :gkey
        """
        bind: dict[str, Any] = {"src_id": str(src.id), "gkey": group}
    else:
        sql = """
            SELECT '{}'::jsonb AS props,
                   ST_UnaryUnion(ST_Collect(ST_MakeValid(f.geom))) AS geom
            FROM project_layer_features f
            WHERE f.project_layer_id = :src_id
        """
        bind = {"src_id": str(src.id)}
    count = await _copy_features_from_sql(db, new_layer_id=new.id, sql=sql, bind=bind)
    new.feature_count = count
    await db.commit()
    await db.refresh(new)
    return {
        "message": f"Dissolved into {count} feature(s)",
        "layer": {
            "id": str(new.id),
            "title": new.display_title,
            "feature_count": count,
            "dimension": "derived",
        },
    }


async def _find_nearest(
    db: AsyncSession,
    project_id: UUID,
    src: ProjectLayer,
    cand: ProjectLayer,
    params: dict[str, Any],
) -> dict[str, Any]:
    k = max(1, int(params.get("maxNearest") or 1))
    title = f"Nearest · {src.display_title} → {cand.display_title}"
    new = await _register_derived_layer(
        db,
        project_id=project_id,
        title=title,
        source_layer=src,
        meta={"tool": "find_nearest", "sourceLayerId": str(src.id)},
        feature_count=0,
    )
    sql = """
        SELECT jsonb_build_object(
                 'source_id', s.id::text,
                 'candidate_id', c.id::text,
                 'distance_m', ST_Distance(s.geom::geography, c.geom::geography)
               ) AS props,
               ST_MakeLine(ST_Centroid(s.geom), ST_Centroid(c.geom)) AS geom
        FROM project_layer_features s
        CROSS JOIN LATERAL (
            SELECT c.*
            FROM project_layer_features c
            WHERE c.project_layer_id = :cand_id
            ORDER BY s.geom <-> c.geom
            LIMIT :k
        ) c
        WHERE s.project_layer_id = :src_id
    """
    count = await _copy_features_from_sql(
        db,
        new_layer_id=new.id,
        sql=sql,
        bind={"src_id": str(src.id), "cand_id": str(cand.id), "k": k},
    )
    new.feature_count = count
    await db.commit()
    await db.refresh(new)
    return {
        "message": f"Found {count} nearest link(s)",
        "layer": {
            "id": str(new.id),
            "title": new.display_title,
            "feature_count": count,
            "dimension": "derived",
        },
    }


def _layer_payload(layer: ProjectLayer) -> dict[str, Any]:
    return {
        "id": str(layer.id),
        "title": layer.display_title,
        "feature_count": int(layer.feature_count or 0),
        "dimension": layer.dimension or "derived",
        "status": layer.status or "clipped",
        "display_title": layer.display_title,
        "catalog_layer_id": layer.catalog_layer_id,
        "catalog_source_id": (
            str(layer.catalog_source_id) if layer.catalog_source_id else None
        ),
        "layer_key": layer.layer_key,
        "sort_order": int(layer.sort_order or 0),
    }


async def _match_within_distance(
    db: AsyncSession,
    project_id: UUID,
    layer_a: ProjectLayer,
    layer_b: ProjectLayer,
    params: dict[str, Any],
) -> dict[str, Any]:
    """1:1 nearest match of A→B within distance → Matched / Only A / Only B."""
    dist_m = _meters(
        float(params.get("distance") or 10),
        str(params.get("units") or "miles"),
    )
    if dist_m <= 0:
        raise HTTPException(status_code=400, detail="Distance must be positive")
    priority = str(params.get("geometryPriority") or "a").lower()
    if priority not in ("a", "b", "midpoint"):
        priority = "a"

    if priority == "b":
        geom_sql = "m.b_geom"
    elif priority == "midpoint":
        geom_sql = (
            "ST_LineInterpolatePoint("
            "ST_MakeLine(ST_Centroid(m.a_geom), ST_Centroid(m.b_geom)), 0.5)"
        )
    else:
        geom_sql = "m.a_geom"

    matched = await _register_derived_layer(
        db,
        project_id=project_id,
        title=f"Matched · {layer_a.display_title} × {layer_b.display_title}",
        source_layer=layer_a,
        meta={"tool": "match_within_distance", "role": "matched"},
        feature_count=0,
    )
    only_a = await _register_derived_layer(
        db,
        project_id=project_id,
        title=f"Only A · {layer_a.display_title}",
        source_layer=layer_a,
        meta={"tool": "match_within_distance", "role": "only_a"},
        feature_count=0,
    )
    only_b = await _register_derived_layer(
        db,
        project_id=project_id,
        title=f"Only B · {layer_b.display_title}",
        source_layer=layer_b,
        meta={"tool": "match_within_distance", "role": "only_b"},
        feature_count=0,
    )

    # Greedy 1:1: nearest B within N per A, then keep each B at most once
    # (closest A wins when two A's claim the same B).
    # cand_n = how many B's were within distance for that A (before 1:1).
    matches_cte = """
        WITH candidates AS (
          SELECT
            a.id AS a_id,
            a.properties AS a_props,
            a.geom AS a_geom,
            b.id AS b_id,
            b.properties AS b_props,
            b.geom AS b_geom,
            ST_Distance(a.geom::geography, b.geom::geography) AS dist_m,
            COUNT(*) OVER (PARTITION BY a.id) AS cand_n,
            ROW_NUMBER() OVER (
              PARTITION BY a.id
              ORDER BY a.geom <-> b.geom, b.id
            ) AS rn_a
          FROM project_layer_features a
          INNER JOIN project_layer_features b
            ON b.project_layer_id = CAST(:b_id AS uuid)
           AND ST_DWithin(
             a.geom::geography,
             b.geom::geography,
             CAST(:dist_m AS double precision)
           )
          WHERE a.project_layer_id = CAST(:a_id AS uuid)
        ),
        best_per_a AS (
          SELECT * FROM candidates WHERE rn_a = 1
        ),
        ranked_b AS (
          SELECT
            *,
            ROW_NUMBER() OVER (
              PARTITION BY b_id
              ORDER BY dist_m, a_id
            ) AS rn_b
          FROM best_per_a
        )
        SELECT *
        FROM ranked_b
        WHERE rn_b = 1
    """

    matched_sql = f"""
        SELECT
          (
            m.a_props
            || COALESCE((
                 SELECT jsonb_object_agg('b_' || e.key, e.value)
                 FROM jsonb_each(COALESCE(m.b_props, '{{}}'::jsonb)) AS e
               ), '{{}}'::jsonb)
            || jsonb_build_object(
                 'match_distance_m', m.dist_m,
                 'match_distance_mi', m.dist_m / 1609.344,
                 'match_priority', CAST(:priority AS text),
                 'match_candidates_n', m.cand_n,
                 'match_needs_review', (m.cand_n > 1),
                 'a_feature_id', m.a_id::text,
                 'b_feature_id', m.b_id::text,
                 'a_layer_title', CAST(:a_title AS text),
                 'b_layer_title', CAST(:b_title AS text),
                 'source_a_layer_id', CAST(:a_id AS text),
                 'source_b_layer_id', CAST(:b_id AS text),
                 'match_distance_threshold_m', CAST(:dist_m AS double precision)
               )
          ) AS props,
          {geom_sql} AS geom
        FROM ({matches_cte}) m
    """
    matched_count = await _copy_features_from_sql(
        db,
        new_layer_id=matched.id,
        sql=matched_sql,
        bind={
            "a_id": str(layer_a.id),
            "b_id": str(layer_b.id),
            "dist_m": dist_m,
            "priority": priority,
            "a_title": layer_a.display_title or "A",
            "b_title": layer_b.display_title or "B",
        },
    )
    matched.feature_count = matched_count

    # Ambiguity count only — no separate Needs Review map layer.
    needs_review_count = int(
        (
            await db.execute(
                text(
                    f"""
                    SELECT COUNT(*)::int AS n
                    FROM ({matches_cte}) m
                    WHERE m.cand_n > 1
                    """
                ),
                {
                    "a_id": str(layer_a.id),
                    "b_id": str(layer_b.id),
                    "dist_m": dist_m,
                },
            )
        ).scalar()
        or 0
    )

    only_a_sql = f"""
        SELECT
          COALESCE(a.properties, '{{}}'::jsonb)
            || jsonb_build_object('a_feature_id', a.id::text) AS props,
          a.geom AS geom
        FROM project_layer_features a
        WHERE a.project_layer_id = CAST(:a_id AS uuid)
          AND NOT EXISTS (
            SELECT 1 FROM ({matches_cte}) m WHERE m.a_id = a.id
          )
    """
    only_a_count = await _copy_features_from_sql(
        db,
        new_layer_id=only_a.id,
        sql=only_a_sql,
        bind={
            "a_id": str(layer_a.id),
            "b_id": str(layer_b.id),
            "dist_m": dist_m,
        },
    )
    only_a.feature_count = only_a_count

    only_b_sql = f"""
        SELECT
          COALESCE(b.properties, '{{}}'::jsonb)
            || jsonb_build_object('b_feature_id', b.id::text) AS props,
          b.geom AS geom
        FROM project_layer_features b
        WHERE b.project_layer_id = CAST(:b_id AS uuid)
          AND NOT EXISTS (
            SELECT 1 FROM ({matches_cte}) m WHERE m.b_id = b.id
          )
    """
    only_b_count = await _copy_features_from_sql(
        db,
        new_layer_id=only_b.id,
        sql=only_b_sql,
        bind={
            "a_id": str(layer_a.id),
            "b_id": str(layer_b.id),
            "dist_m": dist_m,
        },
    )
    only_b.feature_count = only_b_count

    # Stash lineage for review session (JSON in error_message while status=clipped).
    lineage = {
        "tool": "match_within_distance",
        "source_a_layer_id": str(layer_a.id),
        "source_b_layer_id": str(layer_b.id),
        "matched_layer_id": str(matched.id),
        "only_a_layer_id": str(only_a.id),
        "only_b_layer_id": str(only_b.id),
        "distance_m": dist_m,
        "units": str(params.get("units") or "miles"),
        "geometry_priority": priority,
    }
    matched.error_message = json.dumps({"match_lineage": lineage})
    only_a.error_message = matched.error_message
    only_b.error_message = matched.error_message

    await db.commit()
    await db.refresh(matched)
    await db.refresh(only_a)
    await db.refresh(only_b)

    layers = [
        {**_layer_payload(matched), "role": "matched"},
        {**_layer_payload(only_a), "role": "only_a"},
        {**_layer_payload(only_b), "role": "only_b"},
    ]
    units = str(params.get("units") or "miles")
    return {
        "message": (
            f"Match within {dist_m / 1609.344:.2f} mi — "
            f"{matched_count} matched, {needs_review_count} need review, "
            f"{only_a_count} only A, {only_b_count} only B"
        ),
        "layer": layers[0],
        "layers": layers,
        "statistics": {
            "matched": matched_count,
            "needs_review": needs_review_count,
            "only_a": only_a_count,
            "only_b": only_b_count,
            "distance_m": dist_m,
            "units": units,
            "geometry_priority": priority,
            "source_a_layer_id": str(layer_a.id),
            "source_b_layer_id": str(layer_b.id),
            "title_a": layer_a.display_title,
            "title_b": layer_b.display_title,
        },
        "lineage": lineage,
        "output": "layer",
    }


async def _spatial_aggregate(
    db: AsyncSession,
    project_id: UUID,
    area: ProjectLayer,
    summary: ProjectLayer,
    params: dict[str, Any],
) -> dict[str, Any]:
    op = str(params.get("operation") or "count").lower()
    value_field = str(params.get("valueField") or "")
    label = {"sum": "Sum", "avg": "Average", "min": "Minimum"}.get(op, "Maximum")
    if op == "count" or not value_field:
        label = "Count"
    title = f"{label} · {summary.display_title} in {area.display_title}"
    new = await _register_derived_layer(
        db,
        project_id=project_id,
        title=title,
        source_layer=area,
        meta={"tool": "spatial_aggregate"},
        feature_count=0,
    )
    if op == "count" or not value_field:
        agg = "COUNT(s.id)"
    elif op == "sum":
        agg = f"SUM(NULLIF(s.properties->>:value_field,'')::float)"
    elif op == "avg":
        agg = f"AVG(NULLIF(s.properties->>:value_field,'')::float)"
    elif op == "min":
        agg = f"MIN(NULLIF(s.properties->>:value_field,'')::float)"
    else:
        agg = f"MAX(NULLIF(s.properties->>:value_field,'')::float)"

    sql = f"""
        SELECT a.properties || jsonb_build_object('{label}', {agg}) AS props,
               a.geom AS geom
        FROM project_layer_features a
        LEFT JOIN project_layer_features s
          ON s.project_layer_id = :sum_id AND ST_Intersects(a.geom, s.geom)
        WHERE a.project_layer_id = :area_id
        GROUP BY a.id, a.properties, a.geom
    """
    count = await _copy_features_from_sql(
        db,
        new_layer_id=new.id,
        sql=sql,
        bind={
            "area_id": str(area.id),
            "sum_id": str(summary.id),
            **({"value_field": value_field} if agg != "COUNT(s.id)" else {}),
        },
    )
    new.feature_count = count
    await db.commit()
    await db.refresh(new)
    return {
        "message": f"Aggregated into {count} polygon(s)",
        "layer": {
            "id": str(new.id),
            "title": new.display_title,
            "feature_count": count,
            "dimension": "derived",
        },
    }


async def _load_props(db: AsyncSession, layer_id: UUID) -> list[dict[str, Any]]:
    rows = (
        await db.execute(
            text(
                """
                SELECT id::text AS id, properties
                FROM project_layer_features
                WHERE project_layer_id = :lid
                """
            ),
            {"lid": str(layer_id)},
        )
    ).mappings().all()
    return [{"id": r["id"], "properties": dict(r["properties"] or {})} for r in rows]


async def _field_math(
    db: AsyncSession,
    project_id: UUID,
    src: ProjectLayer,
    tool: str,
    params: dict[str, Any],
) -> dict[str, Any]:
    result_field = str(params.get("resultField") or params.get("newFieldName") or "result")
    rows = await _load_props(db, src.id)
    title = f"{tool} · {src.display_title}"
    new = await _register_derived_layer(
        db,
        project_id=project_id,
        title=title,
        source_layer=src,
        meta={"tool": tool},
        feature_count=0,
    )

    values: list[float] = []
    if tool == "z_score":
        vf = str(params.get("valueField") or "")
        for r in rows:
            try:
                values.append(float(r["properties"].get(vf)))
            except (TypeError, ValueError):
                pass
        mean = sum(values) / len(values) if values else 0.0
        var = (
            sum((v - mean) ** 2 for v in values) / len(values) if values else 0.0
        )
        std = math.sqrt(var) if var > 0 else 1.0

    count = 0
    for r in rows:
        props = dict(r["properties"])
        try:
            if tool == "ratio":
                num = float(props.get(str(params.get("numerator") or "")) or 0)
                den = float(props.get(str(params.get("denominator") or "")) or 0)
                props[result_field] = (num / den) if den else None
            elif tool == "percent_change":
                initial = float(props.get(str(params.get("numerator") or params.get("initial") or "")) or 0)
                final = float(props.get(str(params.get("denominator") or params.get("final") or "")) or 0)
                props[result_field] = ((final - initial) / initial * 100.0) if initial else None
            elif tool == "z_score":
                vf = str(params.get("valueField") or "")
                v = float(props.get(vf))
                props[result_field] = (v - mean) / std
        except Exception:
            props[result_field] = None

        await db.execute(
            text(
                """
                INSERT INTO project_layer_features (id, project_layer_id, properties, geom, created_at)
                SELECT gen_random_uuid(), :nl, CAST(:props AS jsonb), f.geom, now()
                FROM project_layer_features f
                WHERE f.id = CAST(:fid AS uuid)
                """
            ),
            {
                "nl": str(new.id),
                "props": __import__("json").dumps(props),
                "fid": r["id"],
            },
        )
        count += 1

    new.feature_count = count
    await db.commit()
    await db.refresh(new)
    return {
        "message": f"Computed {result_field} on {count} feature(s)",
        "layer": {
            "id": str(new.id),
            "title": new.display_title,
            "feature_count": count,
            "dimension": "derived",
        },
    }


async def _summary_stats(
    db: AsyncSession, src: ProjectLayer, params: dict[str, Any]
) -> dict[str, Any]:
    rows = await _load_props(db, src.id)
    vf = str(params.get("valueField") or "")
    op = str(params.get("operation") or "count").lower()
    nums: list[float] = []
    for r in rows:
        if not vf:
            continue
        try:
            nums.append(float(r["properties"].get(vf)))
        except (TypeError, ValueError):
            pass
    stats: dict[str, Any] = {"count": len(rows)}
    if nums:
        stats.update(
            {
                "sum": sum(nums),
                "avg": sum(nums) / len(nums),
                "min": min(nums),
                "max": max(nums),
            }
        )
    value = stats.get(op, stats["count"])
    return {
        "message": f"Summary {op}={value}",
        "statistics": stats,
        "table": {
            "fields": ["metric", "value"],
            "rows": [{"metric": k, "value": v} for k, v in stats.items()],
        },
    }


async def register_filter_derived_layer(
    db: AsyncSession,
    *,
    project_id: UUID,
    title: str,
    source_layer_id: UUID,
    condition: dict[str, Any],
    feature_count: int = 0,
    defer_copy: bool = False,
) -> ProjectLayer:
    src = await _layer(db, project_id, source_layer_id)
    # Cap check
    existing = (
        await db.execute(
            text("SELECT COUNT(*) FROM project_layers WHERE project_id = :pid"),
            {"pid": str(project_id)},
        )
    ).scalar_one()
    if int(existing) >= 200:
        raise HTTPException(status_code=400, detail="Layer limit reached")

    from app.models import Project
    from app.services.derive_filter import ensure_filter_layer, stage_filter_copy

    rules = condition.get("rules") if isinstance(condition, dict) else None
    if not isinstance(rules, list) or not any(
        isinstance(rule, dict) and str(rule.get("field") or "").strip() for rule in rules
    ):
        raise HTTPException(status_code=400, detail="Add at least one condition")

    layer = ProjectLayer(
        id=uuid4(),
        project_id=project_id,
        catalog_source_id=src.catalog_source_id,
        catalog_layer_id=f"derived-filter-{uuid4().hex[:10]}",
        layer_key=f"filter:{src.id}",
        dimension="derived",
        display_title=title,
        status="staged",
        sort_order=int(existing) + 1,
        feature_count=0,
        error_message=json.dumps(
            {"derived": True, "sourceLayerId": str(src.id), "condition": condition}
        ),
    )
    db.add(layer)
    await db.flush()
    from app.services.source_citation import NOTE_FILTER, stamp_derived_citation

    await stamp_derived_citation(db, layer, src, NOTE_FILTER, tool="filter")
    project = await db.get(Project, project_id)
    if project is None:
        raise HTTPException(status_code=404, detail="Project not found")
    if defer_copy:
        layer = await stage_filter_copy(db, project, layer)
        await db.commit()
        await db.refresh(layer)
        return layer
    layer = await ensure_filter_layer(db, project, layer)
    await db.commit()
    await db.refresh(layer)
    return layer
