"""Ephemeral per-row Workflow materialization — clip Tier II without mutating project Tier III store."""

from __future__ import annotations

import json
from typing import Any, Literal
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.lifecycle_errors import (
    EMPTY_CLIP,
    STUDY_AREA_REQUIRED,
    TIER_II_NOT_INGESTED,
    structured_http,
)
from app.models import Project, ProjectLayer
from app.services.boundary_cut import cut_ctes
from app.services.clip import _require_ingested_source, owns_its_rows
from app.services.study_area import (
    get_study_area_geojson,
    normalize_county_name,
    resolve_named_boundary_polygon,
    validate_and_normalize_study_polygon,
)

ClipMode = Literal["county", "project", "geometry"]


def _study_area_feature_collection(
    *,
    label: str,
    study_area_key: str,
    geometry: dict[str, Any],
    clip_mode: ClipMode,
) -> dict[str, Any]:
    return {
        "type": "FeatureCollection",
        "features": [
            {
                "type": "Feature",
                "properties": {
                    "study_area_key": study_area_key,
                    "study_area_label": label,
                    "clip_mode": clip_mode,
                },
                "geometry": geometry,
            }
        ],
    }


async def _resolve_clip_geometry(
    db: AsyncSession,
    project: Project,
    *,
    clip_mode: ClipMode,
    county_name: str | None,
    geometry: dict[str, Any] | None,
) -> tuple[dict[str, Any], str]:
    """Return (GeoJSON geometry, display label) for the clip boundary."""
    if clip_mode == "project":
        geom = await get_study_area_geojson(db, project.id)
        if not geom:
            raise structured_http(
                400,
                code=STUDY_AREA_REQUIRED,
                message="Project has no study area geometry",
                action="Complete onboarding with a county or drawn boundary first",
            )
        label = (project.county_name or "").strip() or "Project Study Area"
        return geom, label

    if clip_mode == "geometry":
        if not geometry:
            raise HTTPException(status_code=400, detail="geometry is required for geometry clip_mode")
        norm = await validate_and_normalize_study_polygon(db, geometry)
        label = "Custom Study Area"
        return norm, label

    name = normalize_county_name(county_name or "")
    if not name:
        raise HTTPException(status_code=404, detail="Unknown county")
    county_geom = await resolve_named_boundary_polygon(db, project, name)
    return county_geom, name


# One layer for one study area. Past this a layer is cut short, and the run says so.
WORKFLOW_FEATURE_LIMIT = 50_000


_BOUNDARY_CTE = """
    clip AS MATERIALIZED (
      SELECT ST_MakeValid(ST_SetSRID(ST_GeomFromGeoJSON(:geom), 4326)) AS g
    )
"""
_AS_FEATURES = """
    SELECT COALESCE(properties, '{}'::jsonb) AS properties,
           ST_AsGeoJSON(g, 7)::json AS geometry
    FROM cut
    WHERE g IS NOT NULL AND NOT ST_IsEmpty(g)
    ORDER BY id
    LIMIT :lim
"""


def _inside(relation: str, owner: str) -> str:
    return f"""
        SELECT f.id, f.properties, f.geom
        FROM {relation} f
        CROSS JOIN clip
        WHERE {owner} AND f.geom IS NOT NULL AND f.geom && clip.g
    """


def clip_rows_sql(relation: str, owner: str) -> str:
    return f"WITH {_BOUNDARY_CTE}, {cut_ctes(_inside(relation, owner), 'clip')} {_AS_FEATURES}"


def buffer_rows_sql(*, dissolve: bool) -> str:
    """The Buffer tool, run on this study area's own features.

    Same steps as the project: cut the source to the boundary, buffer it in the
    analysis coordinate system, then cut the zones to the boundary for the map.
    """
    source = _inside("catalog_source_features", "f.source_id = CAST(:sid AS uuid)")
    zone = "ST_Buffer(ST_Transform(g, CAST(:srid AS integer)), CAST(:dist AS float8), 16)"
    kept = "FROM cut WHERE g IS NOT NULL AND NOT ST_IsEmpty(g)"
    zones = (
        f"SELECT 1 AS id, '{{}}'::jsonb AS properties, "
        f"ST_Transform(ST_UnaryUnion(ST_Collect({zone})), 4326) AS geom {kept}"
        if dissolve
        else f"SELECT id, properties, ST_Transform({zone}, 4326) AS geom {kept}"
    )
    return f"""
        WITH {_BOUNDARY_CTE},
        zones AS MATERIALIZED (WITH {cut_ctes(source, 'clip')} {zones}),
        {cut_ctes("SELECT id, properties, geom FROM zones WHERE geom IS NOT NULL", 'clip')}
        {_AS_FEATURES}
    """


async def _buffer_plan(
    db: AsyncSession, project: Project, layer: ProjectLayer
) -> tuple[str, dict[str, Any]] | None:
    """How to redo a buffer elsewhere. None when its input is itself a result."""
    from app.services.analysis_crs import buffer_distance_in_crs

    lineage = layer.lineage if isinstance(layer.lineage, dict) else {}
    if lineage.get("tool") != "buffer":
        return None
    try:
        source_id = UUID(str(lineage.get("sourceLayerId")))
        srid = int(lineage["analysisSrid"])
        distance = buffer_distance_in_crs(
            float(lineage["distance"]), str(lineage.get("units") or "meters"), srid
        )
    except (KeyError, TypeError, ValueError):
        return None
    source = await db.get(ProjectLayer, source_id)
    if (
        source is None
        or source.project_id != project.id
        or source.catalog_source_id is None
        or owns_its_rows(source)
        or (source.layer_key or "").startswith("filter:")
    ):
        return None
    return (
        buffer_rows_sql(dissolve=lineage.get("style") == "dissolve"),
        {"sid": str(source.catalog_source_id), "srid": srid, "dist": distance},
    )


async def _clip_layers_to_geometry(
    db: AsyncSession,
    project: Project,
    layers: list[ProjectLayer],
    clip_geom: dict[str, Any],
    *,
    own_area: bool,
) -> tuple[list[dict[str, Any]], dict[str, int], list[str]]:
    """Clip layers to a GeoJSON geometry; return layer payloads, counts, and problems.

    ``own_area`` is the project's own study area. A tool result was calculated
    there and is read as stored. Anywhere else it is recalculated, or left out
    with a reason: its stored rows describe a different place.
    """
    out_layers: list[dict[str, Any]] = []
    feature_counts: dict[str, int] = {}
    problems: list[str] = []
    geom_json = json.dumps(clip_geom)

    for layer in layers:
        params: dict[str, Any] = {"geom": geom_json, "lim": WORKFLOW_FEATURE_LIMIT + 1}
        if owns_its_rows(layer):
            if own_area:
                sql = clip_rows_sql(
                    "project_layer_features", "f.project_layer_id = CAST(:lid AS uuid)"
                )
                params["lid"] = str(layer.id)
            else:
                plan = await _buffer_plan(db, project, layer)
                if plan is None:
                    problems.append(
                        f"{layer.display_title}: left out. This result was calculated for the "
                        "project's study area and cannot be recalculated for another one yet."
                    )
                    continue
                sql = plan[0]
                params.update(plan[1])
        elif not layer.catalog_source_id:
            continue
        else:
            try:
                src = await _require_ingested_source(db, layer)
            except HTTPException as exc:
                problems.append(str(exc.detail))
                continue
            from app.catalog_serialize import catalog_coverage_kind

            if catalog_coverage_kind(src) in {"raster", "image"}:
                problems.append(f"{layer.display_title}: left out. Workflows do not clip rasters.")
                continue
            sql = clip_rows_sql("catalog_source_features", "f.source_id = CAST(:sid AS uuid)")
            params["sid"] = str(src.id)

        try:
            async with db.begin_nested():
                rows = (await db.execute(text(sql), params)).mappings().all()
        except Exception as exc:
            from app.services.clip import clip_failure_message

            problems.append(f"{layer.display_title}: {clip_failure_message(exc)}")
            continue

        if len(rows) > WORKFLOW_FEATURE_LIMIT:
            rows = rows[:WORKFLOW_FEATURE_LIMIT]
            problems.append(
                f"{layer.display_title}: only the first {WORKFLOW_FEATURE_LIMIT:,} features are included."
            )
        features = [
            {"type": "Feature", "properties": row["properties"] or {}, "geometry": row["geometry"]}
            for row in rows
            if row["geometry"]
        ]
        feature_counts[str(layer.id)] = len(features)
        out_layers.append(
            {
                "project_layer_id": str(layer.id),
                "layer_key": layer.layer_key,
                "display_title": layer.display_title,
                "feature_count": len(features),
                "geojson": {"type": "FeatureCollection", "features": features},
            }
        )

    return out_layers, feature_counts, problems


async def materialize_workflow_row(
    db: AsyncSession,
    project: Project,
    *,
    study_area_key: str,
    layer_ids: list[UUID] | None = None,
    clip_mode: ClipMode = "county",
    county_name: str | None = None,
    geometry: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Clip project catalog layers to a study boundary; return FeatureCollections (no Tier III write)."""
    clip_geom, label = await _resolve_clip_geometry(
        db,
        project,
        clip_mode=clip_mode,
        county_name=county_name,
        geometry=geometry,
    )

    q = select(ProjectLayer).where(ProjectLayer.project_id == project.id)
    if layer_ids:
        q = q.where(ProjectLayer.id.in_(layer_ids))
    result = await db.execute(q.order_by(ProjectLayer.sort_order))
    layers = list(result.scalars().all())
    if not layers:
        raise structured_http(
            409,
            code=TIER_II_NOT_INGESTED,
            message="No project layers to materialize for this Workflow row",
        )

    out_layers, feature_counts, hard_errors = await _clip_layers_to_geometry(
        db, project, layers, clip_geom, own_area=clip_mode == "project"
    )

    if not out_layers and hard_errors:
        raise structured_http(
            409,
            code=TIER_II_NOT_INGESTED,
            message=hard_errors[0] if len(hard_errors) == 1 else "Tier II materialize failed",
        )

    if out_layers and all(l["feature_count"] == 0 for l in out_layers):
        raise structured_http(
            409,
            code=EMPTY_CLIP,
            message=f"No features intersect {label}",
        )

    study_area_geojson = _study_area_feature_collection(
        label=label,
        study_area_key=study_area_key,
        geometry=clip_geom,
        clip_mode=clip_mode,
    )

    return {
        "study_area": study_area_key,
        "county_name": label,
        "clip_mode": clip_mode,
        "study_area_geojson": study_area_geojson,
        "layers": out_layers,
        "feature_counts": feature_counts,
        "warnings": hard_errors,
    }
