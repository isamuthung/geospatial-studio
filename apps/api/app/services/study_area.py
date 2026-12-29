"""Study-area geometry helpers (catalog study-boundary regions, radius buffer)."""

from __future__ import annotations

import json
import re
from typing import Any
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import CatalogSource, User, Visibility

COUNTIES_LAYER_ID = "LAY-L001"  # Legacy seed id only — not required at runtime
CITIES_LAYER_ID = "LAY-L002"  # Legacy seed id only — not required at runtime

# ArcGIS counties use COUNTY_NAM; seed schema used COUNTY_NAME — match both.
_COUNTY_NAME_KEYS = ("COUNTY_NAM", "COUNTY_NAME", "CountyName", "NAME")
_COMMON_NAME_KEYS = (
    *_COUNTY_NAME_KEYS,
    "CITY",
    "CITY_NAME",
    "City",
    "NAME",
    "Name",
    "label",
    "Label",
    "TITLE",
    "Title",
)
_SAFE_PROP = re.compile(r"^[A-Za-z_][A-Za-z0-9_]*$")


def normalize_county_name(raw: str) -> str:
    """Canonical display/match name: strip, drop trailing ' County'."""
    name = (raw or "").strip()
    if name.lower().endswith(" county"):
        name = name[: -len(" county")].strip()
    return name


def _county_name_key(raw: str) -> str:
    return normalize_county_name(raw).lower()


def _normalize_region_name(raw: str) -> str:
    """Strip whitespace; drop trailing County for county-like labels only."""
    return normalize_county_name(raw)


def _region_match_key(raw: str) -> str:
    return _normalize_region_name(raw).lower()


def _safe_property_keys(keys: list[str]) -> list[str]:
    out: list[str] = []
    for key in keys:
        k = (key or "").strip()
        if k and _SAFE_PROP.match(k) and k not in out:
            out.append(k)
    return out


_WEAK_NAME_PARTS = (
    "abbr",
    "fips",
    "short",
    "code",
    "objectid",
    "globalid",
    "sqmi",
    "population",
    "offshore",
    "domain",
    "shape__",
)


def _is_weak_name_key(key: str) -> bool:
    lower = key.lower()
    if lower in {"id", "fid", "objectid", "globalid"} or lower.endswith("_id"):
        return True
    if lower.endswith(("_num", "_number")):
        return True
    return any(part in lower for part in _WEAK_NAME_PARTS)


def _score_name_key(key: str, display: str) -> int:
    """Higher is a better region label. Negative keys are not labels."""
    if _is_weak_name_key(key):
        return -1
    lower = key.lower()
    nameish = any(
        token in lower
        for token in ("name", "nam", "city", "county", "title", "label", "place", "state")
    )
    if not nameish:
        return -1
    score = 10
    display_l = (display or "").strip().lower()
    if display and key == display:
        score += 1000
    elif display_l and (display_l in lower or lower in display_l):
        score += 400
    if lower.endswith(("_name", "_nam", "_city")) or lower in {
        "name",
        "city",
        "label",
        "title",
    }:
        score += 200
    if "place" in lower and "name" in lower:
        score += 80
    return score


def _curated_name_keys(source: CatalogSource) -> tuple[str, list[str]]:
    """displayField plus schema and common GIS name keys, curated order."""
    doc = source.document if isinstance(source.document, dict) else {}
    ordered: list[str] = []
    display = str(doc.get("displayField") or "").strip()
    if display:
        ordered.append(display)
    fields = doc.get("fields") if isinstance(doc.get("fields"), list) else []
    for field in fields:
        if not isinstance(field, dict):
            continue
        name = str(field.get("name") or "").strip()
        if not name:
            continue
        lower = name.lower()
        if any(
            token in lower
            for token in ("name", "city", "county", "title", "label", "place")
        ):
            ordered.append(name)
    ordered.extend(_COMMON_NAME_KEYS)
    return display, _safe_property_keys(ordered)


def _name_property_keys(
    source: CatalogSource, stored_keys: list[str] | None = None
) -> list[str]:
    """Prefer curated displayField, then field schema, then common GIS name keys.

    When ingested properties use different names than the catalog schema
    (displayField ``CITY`` but features store ``CDTFA_CITY``), rank the keys
    that are actually present so the region list is not empty.
    """
    display, curated = _curated_name_keys(source)
    if not stored_keys:
        return curated[:10]
    stored = _safe_property_keys(list(stored_keys))
    stored_set = set(stored)
    picked = [
        key
        for key in sorted(
            stored,
            key=lambda key: (-_score_name_key(key, display), key.lower()),
        )
        if _score_name_key(key, display) > 0
    ]
    merged: list[str] = []
    for key in [*curated, *picked]:
        if key not in stored_set or _score_name_key(key, display) <= 0:
            continue
        if key not in merged:
            merged.append(key)
    if not merged:
        return curated[:10]
    return merged[:10]


async def _stored_property_keys(db: AsyncSession, source_id: UUID) -> list[str]:
    result = await db.execute(
        text(
            """
            SELECT DISTINCT key
            FROM catalog_source_features AS f,
                 LATERAL jsonb_object_keys(f.properties) AS key
            WHERE f.source_id = :sid
            """
        ),
        {"sid": str(source_id)},
    )
    return [str(row[0]) for row in result if row[0]]


async def _resolved_name_keys(db: AsyncSession, source: CatalogSource) -> list[str]:
    try:
        stored = await _stored_property_keys(db, source.id)
    except Exception:  # noqa: BLE001 — missing keys fall back to the catalog schema
        stored = []
    return _name_property_keys(source, stored or None)


def _coalesce_sql(keys: list[str]) -> str:
    # NULLIF so empty property strings don't short-circuit COALESCE (Postgres
    # treats '' as non-null — a bad displayField would hide COUNTY_NAM).
    parts = [f"NULLIF(TRIM(BOTH FROM properties->>'{k}'), '')" for k in keys]
    if not parts:
        parts = ["NULLIF(TRIM(BOTH FROM properties->>'NAME'), '')"]
    return "COALESCE(" + ", ".join(parts) + ", '')"


def _is_ready_study_boundary(source: CatalogSource) -> bool:
    return (
        bool(source.study_boundary)
        and (source.ingest_status or "") == "ingested"
        and int(source.feature_count or 0) > 0
    )


def _default_boundary_rank(source: CatalogSource) -> tuple[int, int, int, str]:
    """Prefer county-like titles; soft-prefer legacy seed ids when still present."""
    title = (source.display_title or "").lower()
    countyish = 0 if ("county" in title or "counties" in title) else 1
    legacy = 0 if (source.layer_id or "") == COUNTIES_LAYER_ID else 1
    return (
        countyish,
        legacy,
        -int(source.feature_count or 0),
        (source.display_title or source.layer_id or ""),
    )


async def get_default_study_boundary_source(db: AsyncSession) -> CatalogSource:
    """Pick a ready public study-boundary source for county-style fallbacks.

    Catalog-driven: any ingested public ``studyBoundary`` source works. Layer ids
    are not hardcoded — ``LAY-L001`` is only a soft preference when that seed row
    still exists (local Docker fixtures).
    """
    result = await db.execute(
        select(CatalogSource).where(
            CatalogSource.study_boundary.is_(True),
            CatalogSource.visibility == Visibility.public,
            CatalogSource.status == "published",
            CatalogSource.ingest_status == "ingested",
        )
    )
    items = [s for s in result.scalars().all() if _is_ready_study_boundary(s)]
    if not items:
        raise HTTPException(
            status_code=400,
            detail=(
                "No ingested study-boundary dataset is ready. "
                "In Catalog, mark a polygon source as Study Boundary and ingest it "
                "(Public Catalog → Inspect → Load from API, or Private ingest)."
            ),
        )
    items.sort(key=_default_boundary_rank)
    return items[0]


async def get_counties_source(db: AsyncSession) -> CatalogSource:
    """Compatibility alias — resolves the default study-boundary catalog source."""
    return await get_default_study_boundary_source(db)


async def get_boundary_source_for_user(
    db: AsyncSession,
    source_id: UUID,
    user: User,
) -> CatalogSource:
    """Return an ingested study-boundary source the user may use for onboarding."""
    result = await db.execute(
        select(CatalogSource).where(CatalogSource.id == source_id)
    )
    source = result.scalar_one_or_none()
    if source is None:
        raise HTTPException(status_code=404, detail="Boundary source not found")
    allowed = (
        source.visibility == Visibility.public and source.status == "published"
    ) or (
        source.visibility == Visibility.private and source.created_by == user.id
    )
    if not allowed:
        raise HTTPException(status_code=404, detail="Boundary source not found")
    if not bool(source.study_boundary):
        raise HTTPException(
            status_code=400,
            detail="Source is not marked as a study boundary in the catalog",
        )
    if source.ingest_status != "ingested" or int(source.feature_count or 0) <= 0:
        raise HTTPException(
            status_code=400,
            detail="Boundary source has no ingested features yet",
        )
    return source


async def list_county_names(db: AsyncSession) -> list[dict[str, Any]]:
    """One option per county (dedupe multipart / duplicate features by name)."""
    source = await get_counties_source(db)
    return await list_boundary_region_names(db, source)


async def list_boundary_region_names(
    db: AsyncSession, source: CatalogSource
) -> list[dict[str, Any]]:
    """Distinct region labels from an ingested study-boundary source."""
    keys = await _resolved_name_keys(db, source)
    name_expr = _coalesce_sql(keys)
    result = await db.execute(
        text(
            f"""
            SELECT
              id::text AS feature_id,
              COALESCE({name_expr}) AS name,
              NULLIF(TRIM(COALESCE(properties->>'COUNTY_FIPS', '')), '') AS county_fips,
              NULLIF(TRIM(COALESCE(properties->>'COUNTY_NUM', '')), '') AS county_num
            FROM catalog_source_features
            WHERE source_id = :sid
            ORDER BY 2 ASC, id ASC
            """
        ),
        {"sid": str(source.id)},
    )
    by_key: dict[str, dict[str, Any]] = {}
    for row in result.mappings():
        raw_name = (row["name"] or "").strip()
        if not raw_name:
            continue
        canonical = _normalize_region_name(raw_name)
        if not canonical:
            continue
        key = _region_match_key(canonical)
        fips = row["county_fips"] or row["county_num"]
        fips_str = str(fips).strip() if fips else None
        existing = by_key.get(key)
        if existing is None:
            by_key[key] = {
                "name": canonical,
                "countyNum": fips_str,
                "fips": fips_str,
                "featureId": row["feature_id"],
            }
            continue
        if not existing.get("fips") and fips_str:
            existing["fips"] = fips_str
            existing["countyNum"] = fips_str
            existing["featureId"] = row["feature_id"]
    return sorted(by_key.values(), key=lambda c: c["name"].lower())


async def county_polygon_geojson(db: AsyncSession, county_name: str) -> dict[str, Any]:
    source = await get_counties_source(db)
    return await boundary_feature_polygon_geojson(db, source, county_name)


async def boundary_feature_polygon_geojson(
    db: AsyncSession, source: CatalogSource, feature_name: str
) -> dict[str, Any]:
    """Union geometries for a named region in a study-boundary source."""
    name = _normalize_region_name(feature_name)
    if not name:
        raise HTTPException(status_code=400, detail="featureName is required")
    keys = await _resolved_name_keys(db, source)
    name_expr = _coalesce_sql(keys)
    # Collapse internal whitespace so "San  Bernardino" still matches.
    result = await db.execute(
        text(
            f"""
            SELECT ST_AsGeoJSON(ST_UnaryUnion(ST_Collect(ST_MakeValid(geom))))::json AS geometry
            FROM catalog_source_features
            WHERE source_id = :sid
              AND (
                LOWER(TRIM(BOTH FROM regexp_replace(
                  regexp_replace(
                    COALESCE({name_expr}, ''),
                    '\\s+', ' ', 'g'
                  ),
                  '\\s+County$', '', 'i'
                ))) = LOWER(:name)
              )
            """
        ),
        {"sid": str(source.id), "name": name},
    )
    row = result.mappings().first()
    if not row or not row["geometry"]:
        raise HTTPException(status_code=400, detail=f"Region not found: {name}")
    return row["geometry"]


def boundary_source_id_from_project(project: Any) -> UUID | None:
    """Catalog study-boundary source id stored at onboarding (if any)."""
    ob = project.onboarding if isinstance(getattr(project, "onboarding", None), dict) else {}
    raw = ob.get("boundarySourceId") or ob.get("boundary_source_id")
    if not raw:
        return None
    try:
        return UUID(str(raw))
    except (TypeError, ValueError):
        return None


async def resolve_named_boundary_polygon(
    db: AsyncSession,
    project: Any,
    region_name: str,
) -> dict[str, Any]:
    """Resolve a county/region polygon for Workflow clips.

    Prefer the project's catalog boundary source (same dataset used in Scope),
    then fall back to any ready public study-boundary catalog source.
    Surfaces the underlying ingest/match error.
    """
    name = normalize_county_name(region_name or "")
    if not name:
        raise HTTPException(status_code=404, detail="Unknown county")

    errors: list[str] = []
    sid = boundary_source_id_from_project(project)
    if sid is not None:
        result = await db.execute(select(CatalogSource).where(CatalogSource.id == sid))
        source = result.scalar_one_or_none()
        if source is None:
            errors.append("Project boundary dataset is missing from the catalog")
        elif source.ingest_status != "ingested" or int(source.feature_count or 0) <= 0:
            errors.append("Project boundary dataset has no ingested features")
        else:
            try:
                return await boundary_feature_polygon_geojson(db, source, name)
            except HTTPException as exc:
                errors.append(str(exc.detail))

    try:
        return await county_polygon_geojson(db, name)
    except HTTPException as exc:
        errors.append(str(exc.detail))
        detail = errors[-1] if errors else f"Unknown county: {name}"
        if "not found" in detail.lower() or detail.lower().startswith("region not found"):
            hint = "; ".join(errors) if len(errors) > 1 else detail
            raise HTTPException(
                status_code=404,
                detail=f"Unknown county: {name} ({hint})",
            ) from exc
        raise HTTPException(status_code=404, detail=detail) from exc



async def radius_polygon_geojson(
    db: AsyncSession, *, lng: float, lat: float, radius_miles: float
) -> dict[str, Any]:
    if radius_miles <= 0 or radius_miles > 500:
        raise HTTPException(status_code=400, detail="radius_miles must be between 0 and 500")
    if not (-180 <= lng <= 180 and -90 <= lat <= 90):
        raise HTTPException(status_code=400, detail="Invalid center lat/lng")
    meters = float(radius_miles) * 1609.344
    result = await db.execute(
        text(
            """
            SELECT ST_AsGeoJSON(
              ST_Buffer(
                ST_SetSRID(ST_MakePoint(:lng, :lat), 4326)::geography,
                :meters
              )::geometry
            )::json AS geometry
            """
        ),
        {"lng": lng, "lat": lat, "meters": meters},
    )
    row = result.mappings().one()
    return row["geometry"]


# ~ area of a 10-mile radius circle — shared max for drawn study shapes
MAX_STUDY_AREA_SQ_MILES = 314.16


async def validate_and_normalize_study_polygon(
    db: AsyncSession, geometry: dict[str, Any]
) -> dict[str, Any]:
    """Accept client-drawn Polygon/MultiPolygon; enforce max area; return GeoJSON geometry."""
    if not isinstance(geometry, dict) or geometry.get("type") not in {
        "Polygon",
        "MultiPolygon",
    }:
        raise HTTPException(
            status_code=400,
            detail="geometry must be a GeoJSON Polygon or MultiPolygon",
        )
    result = await db.execute(
        text(
            """
            SELECT
              ST_AsGeoJSON(
                ST_MakeValid(
                  ST_CollectionExtract(
                    ST_UnaryUnion(ST_MakeValid(ST_SetSRID(ST_GeomFromGeoJSON(:geom), 4326))),
                    3
                  )
                )
              )::json AS geometry,
              ST_Area(
                ST_MakeValid(
                  ST_CollectionExtract(
                    ST_UnaryUnion(ST_MakeValid(ST_SetSRID(ST_GeomFromGeoJSON(:geom), 4326))),
                    3
                  )
                )::geography
              ) / 1609.344 / 1609.344 AS area_sq_mi
            """
        ),
        {"geom": json.dumps(geometry)},
    )
    row = result.mappings().one()
    area = float(row["area_sq_mi"] or 0)
    if area <= 0:
        raise HTTPException(status_code=400, detail="Study geometry has no area")
    if area > MAX_STUDY_AREA_SQ_MILES + 0.5:
        raise HTTPException(
            status_code=400,
            detail=f"Study area exceeds max ~{MAX_STUDY_AREA_SQ_MILES:.0f} sq mi (got {area:.1f})",
        )
    return row["geometry"]


async def set_project_geometries(
    db: AsyncSession,
    project_id: UUID,
    *,
    study_area_geojson: dict[str, Any],
    location_lng: float | None = None,
    location_lat: float | None = None,
) -> None:
    params: dict[str, Any] = {
        "pid": str(project_id),
        "geom": json.dumps(study_area_geojson),
    }
    if location_lng is not None and location_lat is not None:
        await db.execute(
            text(
                """
                UPDATE projects SET
                  study_area = ST_SetSRID(ST_GeomFromGeoJSON(:geom), 4326),
                  location = ST_SetSRID(ST_MakePoint(:lng, :lat), 4326)
                WHERE id = :pid
                """
            ),
            {**params, "lng": location_lng, "lat": location_lat},
        )
    else:
        await db.execute(
            text(
                """
                UPDATE projects SET
                  study_area = ST_SetSRID(ST_GeomFromGeoJSON(:geom), 4326),
                  location = ST_Centroid(ST_SetSRID(ST_GeomFromGeoJSON(:geom), 4326))
                WHERE id = :pid
                """
            ),
            params,
        )


async def get_study_area_geojson(db: AsyncSession, project_id: UUID) -> dict | None:
    """Full-fidelity study area geometry (ops / clip lane)."""
    result = await db.execute(
        text(
            """
            SELECT ST_AsGeoJSON(ST_CollectionExtract(study_area, 3))::json AS geometry
            FROM projects WHERE id = :pid
            """
        ),
        {"pid": str(project_id)},
    )
    row = result.mappings().first()
    if not row:
        return None
    return row["geometry"]


async def get_study_area_display_geojson(
    db: AsyncSession, project_id: UUID, *, tolerance: float = 0.0003
) -> dict | None:
    """Display-LOD outline for MapLibre (does not overwrite full study_area)."""
    result = await db.execute(
        text(
            """
            SELECT ST_AsGeoJSON(
              ST_SimplifyPreserveTopology(
                ST_CollectionExtract(study_area, 3),
                :tol
              )
            )::json AS geometry
            FROM projects WHERE id = :pid
            """
        ),
        {"pid": str(project_id), "tol": tolerance},
    )
    row = result.mappings().first()
    if not row:
        return None
    return row["geometry"] or await get_study_area_geojson(db, project_id)
