"""Dataset AI column fills: point-in-polygon and attribute lookup (no new layers)."""

from __future__ import annotations

import json
import re
from typing import Any
from uuid import UUID

from fastapi import HTTPException, status
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import CatalogSource, ProjectLayer

SPATIAL_WITHIN_CAP = 500
LOOKUP_ITEM_CAP = 2000
LOOKUP_TABLE_CAP = 20000
UNIQUE_VALUES_CAP = 200
UNIQUE_VALUES_SCAN = 20000
PULL_ALL_CAP = 2000
_PROP_KEY_RE = re.compile(r"^[A-Za-z0-9_ ./-]{1,80}$")
_MISSING_POLYGON = (
    "Polygon layer is missing from this project. Add those polygons to a map "
    "once so they clip to the study area, then pick that layer again in From "
    "Polygon. Dataset AI reads stored layers — the New Dataset table does not "
    "need to be on the map."
)
POLYGON_OUTSIDE_LABEL = "Not Applicable"
POLYGON_OVERLAP_JOIN = ", "
_OVERLAP_MODES = frozenset({"empty", "join", "smallest", "largest"})
_MISS_MODES = frozenset({"empty", "label"})


def _safe_prop_key(raw: str, *, label: str) -> str:
    key = str(raw or "").strip()
    if not key or not _PROP_KEY_RE.match(key):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Invalid {label}",
        )
    return key


def _norm_key(raw: Any) -> str:
    return str(raw or "").strip().casefold()


def _norm_overlap_mode(raw: Any) -> str:
    key = str(raw or "").strip().casefold()
    if not key:
        return "join"
    return key if key in _OVERLAP_MODES else "join"


def _norm_miss_mode(raw: Any) -> str:
    key = str(raw or "").strip().casefold()
    if not key:
        return "label"
    return key if key in _MISS_MODES else "label"


def _unpack_contain_hit(item: Any) -> tuple[str | None, str | None, float | None]:
    if not isinstance(item, (list, tuple)) or len(item) < 2:
        return None, None, None
    pid = item[0]
    val = item[1]
    area: float | None = None
    if len(item) > 2 and item[2] is not None:
        try:
            area = float(item[2])
        except (TypeError, ValueError):
            area = None
    return (str(pid) if pid else None, val if val is None else str(val), area)


def collapse_contains_hits(
    groups: dict[str, list[Any]],
    *,
    overlap_mode: str = "join",
    miss_mode: str = "label",
) -> list[dict[str, Any]]:
    """Unique contain → value; 0 polygons → empty; 2+ distinct names → overlap.

    Multiple polygons with the same copied value (typical overlapping utility
    territories) still write that value. overlap_mode / miss_mode choose what
    to write when names disagree or the point is outside every polygon.
    """
    overlap_mode = _norm_overlap_mode(overlap_mode)
    miss_mode = _norm_miss_mode(miss_mode)
    out: list[dict[str, Any]] = []
    for point_id, pairs in groups.items():
        hits = [
            unpacked
            for unpacked in (_unpack_contain_hit(item) for item in pairs)
            if unpacked[0]
        ]
        values: list[str] = []
        seen: set[str] = set()
        named: list[tuple[str, str, float | None]] = []
        for pid, val, area in hits:
            text_val = str(val).strip() if val is not None else ""
            if not text_val:
                continue
            named.append((str(pid), text_val, area))
            key = text_val.casefold()
            if key in seen:
                continue
            seen.add(key)
            values.append(text_val)
        overlap_values = values[:8]
        if len(values) == 1:
            out.append(
                {
                    "id": point_id,
                    "status": "answered",
                    "value": values[0],
                    "featureId": named[0][0],
                    "overlapN": len(hits),
                    "overlapValues": overlap_values,
                }
            )
            continue
        if not values:
            if miss_mode == "label" and not hits:
                out.append(
                    {
                        "id": point_id,
                        "status": "answered",
                        "value": POLYGON_OUTSIDE_LABEL,
                        "overlapN": 0,
                        "overlapValues": [],
                    }
                )
                continue
            out.append(
                {
                    "id": point_id,
                    "status": "empty",
                    "value": None,
                    "overlapN": len(hits),
                    "overlapValues": [],
                }
            )
            continue
        if overlap_mode == "join":
            out.append(
                {
                    "id": point_id,
                    "status": "answered",
                    "value": POLYGON_OVERLAP_JOIN.join(values),
                    "featureId": named[0][0],
                    "overlapN": len(hits),
                    "overlapValues": overlap_values,
                }
            )
            continue
        if overlap_mode in {"smallest", "largest"}:
            with_area = [
                item for item in named if item[2] is not None and item[2] > 0
            ]
            if with_area:
                pick = (
                    min(with_area, key=lambda x: x[2] or 0)
                    if overlap_mode == "smallest"
                    else max(with_area, key=lambda x: x[2] or 0)
                )
                out.append(
                    {
                        "id": point_id,
                        "status": "answered",
                        "value": pick[1],
                        "featureId": pick[0],
                        "overlapN": len(hits),
                        "overlapValues": overlap_values,
                    }
                )
                continue
        out.append(
            {
                "id": point_id,
                "status": "overlap",
                "value": None,
                "overlapN": len(hits),
                "overlapValues": overlap_values,
            }
        )
    return out


def distinct_property_values(
    rows: list[dict[str, Any]],
    field: str,
    *,
    cap: int = UNIQUE_VALUES_CAP,
) -> tuple[list[str], bool]:
    """Case-insensitive unique names, original casing, sorted, capped."""
    key_l = str(field or "").strip().casefold()
    if not key_l:
        return [], False
    seen: set[str] = set()
    out: list[str] = []
    for props in rows:
        if not isinstance(props, dict):
            continue
        raw = None
        for k, v in props.items():
            if str(k).casefold() == key_l:
                raw = v
                break
        text = str(raw).strip() if raw is not None else ""
        if not text:
            continue
        fold = text.casefold()
        if fold in seen:
            continue
        seen.add(fold)
        out.append(text)
    out.sort(key=str.casefold)
    truncated = len(out) > cap
    return out[:cap], truncated


def all_property_values(
    rows: list[dict[str, Any]],
    field: str,
    *,
    cap: int = PULL_ALL_CAP,
) -> tuple[list[str], bool]:
    """Every non-empty value, original order."""
    key_l = str(field or "").strip().casefold()
    if not key_l:
        return [], False
    out: list[str] = []
    for props in rows:
        if not isinstance(props, dict):
            continue
        raw = None
        for k, v in props.items():
            if str(k).casefold() == key_l:
                raw = v
                break
        text = str(raw).strip() if raw is not None else ""
        if not text:
            continue
        out.append(text)
    truncated = len(out) > cap
    return out[:cap], truncated


def match_lookup_rows(
    items: list[tuple[str, str]],
    table: list[tuple[str, str]],
) -> list[dict[str, Any]]:
    """VLOOKUP: unique key → value; missing or ambiguous lookup keys → unmatched."""
    buckets: dict[str, list[str]] = {}
    for raw_key, raw_val in table:
        k = _norm_key(raw_key)
        if not k:
            continue
        v = str(raw_val).strip() if raw_val is not None else ""
        buckets.setdefault(k, []).append(v)

    unique: dict[str, str] = {}
    ambiguous: set[str] = set()
    for k, vals in buckets.items():
        distinct = list(dict.fromkeys(vals))
        if len(distinct) == 1:
            unique[k] = distinct[0]
        else:
            ambiguous.add(k)

    out: list[dict[str, Any]] = []
    for row_id, raw_key in items:
        k = _norm_key(raw_key)
        if not k:
            out.append(
                {
                    "id": row_id,
                    "status": "unmatched",
                    "value": None,
                    "matchedKey": "",
                }
            )
            continue
        if k in ambiguous:
            out.append(
                {
                    "id": row_id,
                    "status": "unmatched",
                    "value": None,
                    "matchedKey": k,
                }
            )
            continue
        if k not in unique:
            out.append(
                {
                    "id": row_id,
                    "status": "unmatched",
                    "value": None,
                    "matchedKey": k,
                }
            )
            continue
        val = unique[k]
        if not val:
            out.append(
                {
                    "id": row_id,
                    "status": "unmatched",
                    "value": None,
                    "matchedKey": k,
                }
            )
            continue
        out.append(
            {
                "id": row_id,
                "status": "answered",
                "value": val,
                "matchedKey": k,
            }
        )
    return out


def _geom_as_4326(expr: str) -> str:
    """Normalize project/catalog geoms to lon/lat, including unlabeled Web Mercator."""
    return f"""
    CASE
      WHEN ST_SRID({expr}) IN (3857, 900913) THEN ST_Transform({expr}, 4326)
      WHEN COALESCE(ST_SRID({expr}), 0) = 0
           AND (
             ST_XMax({expr}) > 180 OR ST_XMin({expr}) < -180
             OR ST_YMax({expr}) > 90 OR ST_YMin({expr}) < -90
           )
        THEN ST_Transform(ST_SetSRID({expr}, 3857), 4326)
      WHEN COALESCE(ST_SRID({expr}), 0) IN (0, 4326) THEN ST_SetSRID({expr}, 4326)
      ELSE ST_Transform({expr}, 4326)
    END
    """


def _valid_poly_4326(expr: str) -> str:
    """Lon/lat polygon safe for ST_Covers (clip leftovers are often invalid)."""
    return (
        f"ST_CollectionExtract(ST_MakeValid({_geom_as_4326(expr)}), 3)"
    )


def _prop_value_sql(props_expr: str) -> str:
    return f"""
    NULLIF(trim((
      SELECT e.value
      FROM jsonb_each_text({props_expr}) AS e
      WHERE lower(e.key) = lower(:name_field)
      LIMIT 1
    )), '')
    """


async def _project_layer(
    db: AsyncSession, project_id: UUID, layer_id: UUID
) -> ProjectLayer:
    row = await db.get(ProjectLayer, layer_id)
    if row is None or row.project_id != project_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Layer is missing from this project",
        )
    return row


async def _resolve_polygon_layer(
    db: AsyncSession,
    *,
    project_id: UUID,
    polygon_layer_id: UUID | None,
    catalog_layer_id: str | None,
) -> tuple[ProjectLayer | None, UUID | None]:
    """Return (project layer if any, catalog_source_features.source_id if we can query)."""
    row: ProjectLayer | None = None
    if polygon_layer_id is not None:
        found = await db.get(ProjectLayer, polygon_layer_id)
        if found is not None and found.project_id == project_id:
            row = found
    cat = (catalog_layer_id or "").strip()
    if row is None and cat:
        row = (
            await db.execute(
                select(ProjectLayer)
                .where(
                    ProjectLayer.project_id == project_id,
                    ProjectLayer.catalog_layer_id == cat,
                )
                .order_by(ProjectLayer.feature_count.desc())
            )
        ).scalars().first()
    source_id: UUID | None = row.catalog_source_id if row else None
    if source_id is None:
        cat = (cat or (row.catalog_layer_id if row else "") or "").strip()
        if cat:
            source_id = (
                await db.execute(
                    select(CatalogSource.id).where(CatalogSource.layer_id == cat)
                )
            ).scalar_one_or_none()
    return row, source_id


def _parse_points(raw: list[Any]) -> list[dict[str, Any]]:
    points: list[dict[str, Any]] = []
    for item in raw:
        if not isinstance(item, dict):
            continue
        pid = str(item.get("id") or "").strip()
        try:
            lng = float(item.get("lng"))
            lat = float(item.get("lat"))
        except (TypeError, ValueError):
            continue
        if not pid or not (-180 <= lng <= 180) or not (-90 <= lat <= 90):
            continue
        points.append({"id": pid[:200], "lng": lng, "lat": lat})
        if len(points) >= SPATIAL_WITHIN_CAP:
            break
    return points


async def spatial_within(
    db: AsyncSession,
    *,
    project_id: UUID,
    polygon_layer_id: UUID | None,
    name_field: str,
    points_raw: list[Any],
    catalog_layer_id: str | None = None,
    overlap_mode: str = "join",
    miss_mode: str = "label",
) -> dict[str, Any]:
    name_field = _safe_prop_key(name_field, label="name field")
    points = _parse_points(points_raw)
    if not points:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No valid points to test (need id, lng, lat)",
        )

    layer, catalog_source_id = await _resolve_polygon_layer(
        db,
        project_id=project_id,
        polygon_layer_id=polygon_layer_id,
        catalog_layer_id=catalog_layer_id,
    )
    feature_n = 0
    if layer is not None:
        feature_n = int(
            (
                await db.execute(
                    text(
                        """
                        SELECT COUNT(*)::int AS n
                        FROM project_layer_features
                        WHERE project_layer_id = CAST(:lid AS uuid)
                          AND geom IS NOT NULL
                        """
                    ),
                    {"lid": str(layer.id)},
                )
            ).scalar()
            or 0
        )

    if feature_n > 0 and layer is not None:
        poly_from = """
            SELECT
                poly.id::text AS polygon_id,
                {_value} AS value,
                {_geom} AS geom
            FROM project_layer_features poly
            WHERE poly.project_layer_id = CAST(:lid AS uuid)
              AND poly.geom IS NOT NULL
        """.format(
            _value=_prop_value_sql("poly.properties"),
            _geom=_valid_poly_4326("poly.geom"),
        )
        params: dict[str, Any] = {
            "points": json.dumps(points),
            "lid": str(layer.id),
            "name_field": name_field,
        }
    elif catalog_source_id is not None:
        # Pull the catalog dataset ∩ study area — Dataset AI does not read map view.
        poly_from = """
            SELECT
                f.id::text AS polygon_id,
                {_value} AS value,
                {_geom} AS geom
            FROM catalog_source_features f
            CROSS JOIN sa
            WHERE f.source_id = CAST(:sid AS uuid)
              AND f.geom IS NOT NULL
              AND sa.g IS NOT NULL
              AND f.geom && sa.g
              AND ST_Intersects(f.geom, sa.g)
        """.format(
            _value=_prop_value_sql("f.properties"),
            _geom=_valid_poly_4326("f.geom"),
        )
        params = {
            "points": json.dumps(points),
            "sid": str(catalog_source_id),
            "pid": str(project_id),
            "name_field": name_field,
        }
    else:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=_MISSING_POLYGON,
        )

    sql = text(
        f"""
        WITH sa AS (
            SELECT study_area AS g
            FROM projects
            WHERE id = CAST(:pid AS uuid)
        ),
        pts AS (
            SELECT
                t.id,
                ST_SetSRID(ST_MakePoint(t.lng, t.lat), 4326) AS geom
            FROM jsonb_to_recordset(CAST(:points AS jsonb))
                AS t(id text, lng double precision, lat double precision)
        ),
        poly AS (
            {poly_from}
        )
        SELECT
            pts.id AS point_id,
            poly.polygon_id,
            poly.value,
            CASE
              WHEN poly.geom IS NULL THEN NULL
              ELSE ST_Area(poly.geom::geography)
            END AS area_m2
        FROM pts
        LEFT JOIN poly
          ON poly.geom IS NOT NULL
         AND NOT ST_IsEmpty(poly.geom)
         AND (
              ST_Covers(poly.geom, pts.geom)
           OR ST_Intersects(poly.geom, pts.geom)
         )
        """
    )
    bind = {"pid": str(project_id), **params}
    rows = (await db.execute(sql, bind)).mappings().all()

    groups: dict[str, list[tuple[str | None, str | None, float | None]]] = {
        p["id"]: [] for p in points
    }
    for r in rows:
        pid = str(r["point_id"] or "")
        if pid not in groups:
            groups[pid] = []
        poly_id = r["polygon_id"]
        area_raw = r.get("area_m2")
        try:
            area = float(area_raw) if area_raw is not None else None
        except (TypeError, ValueError):
            area = None
        groups[pid].append(
            (
                str(poly_id) if poly_id else None,
                str(r["value"]) if r["value"] is not None else None,
                area,
            )
        )

    hits = collapse_contains_hits(
        groups,
        overlap_mode=overlap_mode,
        miss_mode=miss_mode,
    )
    answered = sum(1 for h in hits if h["status"] == "answered")
    overlap = sum(1 for h in hits if h["status"] == "overlap")
    empty = sum(1 for h in hits if h["status"] == "empty")
    return {
        "hits": hits,
        "cap": SPATIAL_WITHIN_CAP,
        "answered": answered,
        "overlap": overlap,
        "empty": empty,
    }


def _parse_lookup_items(raw: list[Any]) -> list[tuple[str, str]]:
    items: list[tuple[str, str]] = []
    for item in raw:
        if not isinstance(item, dict):
            continue
        rid = str(item.get("id") or "").strip()
        key = str(item.get("key") if item.get("key") is not None else "")
        if not rid:
            continue
        items.append((rid[:200], key[:400]))
        if len(items) >= LOOKUP_ITEM_CAP:
            break
    return items


async def lookup_values(
    db: AsyncSession,
    *,
    project_id: UUID,
    lookup_layer_id: UUID,
    lookup_key_field: str,
    lookup_value_field: str,
    items_raw: list[Any],
) -> dict[str, Any]:
    await _project_layer(db, project_id, lookup_layer_id)
    key_field = _safe_prop_key(lookup_key_field, label="lookup key field")
    value_field = _safe_prop_key(lookup_value_field, label="lookup value field")
    items = _parse_lookup_items(items_raw)
    if not items:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No lookup keys to match",
        )

    sql = text(
        """
        SELECT properties
        FROM project_layer_features
        WHERE project_layer_id = CAST(:lid AS uuid)
        LIMIT :lim
        """
    )
    rows = (
        await db.execute(
            sql,
            {"lid": str(lookup_layer_id), "lim": LOOKUP_TABLE_CAP},
        )
    ).mappings().all()
    table: list[tuple[str, str]] = []
    for r in rows:
        props = dict(r["properties"] or {})
        table.append(
            (
                str(props.get(key_field) if props.get(key_field) is not None else ""),
                str(
                    props.get(value_field)
                    if props.get(value_field) is not None
                    else ""
                ),
            )
        )

    hits = match_lookup_rows(items, table)
    answered = sum(1 for h in hits if h["status"] == "answered")
    unmatched = sum(1 for h in hits if h["status"] == "unmatched")
    return {
        "hits": hits,
        "cap": LOOKUP_ITEM_CAP,
        "answered": answered,
        "unmatched": unmatched,
    }


async def unique_field_values(
    db: AsyncSession,
    *,
    project_id: UUID,
    layer_id: UUID,
    field: str,
    mode: str = "unique",
) -> dict[str, Any]:
    await _project_layer(db, project_id, layer_id)
    name_field = _safe_prop_key(field, label="field")
    pull_mode = "all" if str(mode or "").strip().lower() == "all" else "unique"
    cap = PULL_ALL_CAP if pull_mode == "all" else UNIQUE_VALUES_CAP
    sql = text(
        """
        SELECT properties
        FROM project_layer_features
        WHERE project_layer_id = CAST(:lid AS uuid)
        LIMIT :lim
        """
    )
    rows = (
        await db.execute(
            sql,
            {"lid": str(layer_id), "lim": UNIQUE_VALUES_SCAN},
        )
    ).mappings().all()
    props_list = [dict(r["properties"] or {}) for r in rows]
    if pull_mode == "all":
        values, truncated = all_property_values(
            props_list,
            name_field,
            cap=cap,
        )
    else:
        values, truncated = distinct_property_values(
            props_list,
            name_field,
            cap=cap,
        )
    return {
        "values": values,
        "count": len(values),
        "truncated": truncated or len(rows) >= UNIQUE_VALUES_SCAN,
        "cap": cap,
        "mode": pull_mode,
    }
