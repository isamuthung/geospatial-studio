"""Overlap: keep inner features that meet a boundary, without copying a huge layer.

A small inner layer is copied into project_layer_features. A large one keeps the
catalog source and stores the question on the layer. Tiles, identify, and the
attribute preview read that question. Inputs are not modified.
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any
from uuid import UUID, uuid4

from fastapi import HTTPException
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import CatalogSource, ProjectLayer
from app.viewport_tiles import (
    GEOJSON_DIRECT_MAX,
    RULES,
    VIEWPORT_TILES,
    geometry_family,
    viewport_tile_rule,
)

_MAX_METERS = 50_000.0
_PAGE = 500
_BATCH = 2000
_CLASS_RANK_EXPR = """
CASE lower(trim(b.properties ->> :transfer_field))
  WHEN 'very high' THEN 6
  WHEN 'veryhigh' THEN 6
  WHEN 'extreme' THEN 6
  WHEN 'high' THEN 5
  WHEN 'moderate' THEN 4
  WHEN 'medium' THEN 3
  WHEN 'low' THEN 2
  ELSE 0
END
"""
_CLASS_RANK = f"{_CLASS_RANK_EXPR} DESC"


@dataclass(frozen=True)
class OverlapPartner:
    """Another boundary. `combine` is how it joins the predicate so far: and / or."""

    combine: str
    layer_id: str
    source_id: str | None


@dataclass(frozen=True)
class OverlapColumn:
    """A field copied from one boundary. Unmatched features store a blank."""

    layer_id: str
    field: str
    as_name: str
    values: tuple[str, ...] = ()


@dataclass(frozen=True)
class OverlapSpec:
    mode: str
    meters: float | None
    boundary_layer_id: str
    boundary_source_id: str | None
    keep_fields: list[str] | None
    transfer_field: str | None
    transfer_as: str | None
    transfer_values: list[str] | None
    inner_source_id: str | None = None
    partners: tuple[OverlapPartner, ...] = ()
    extra_columns: tuple[OverlapColumn, ...] = ()
    # Value limit for the first added column when several boundaries are in play.
    # The match itself is not filtered by these; a miss leaves the column blank.
    scalar_values: tuple[str, ...] = ()

    @property
    def expand_degrees(self) -> float:
        if self.mode != "distance" or not self.meters:
            return 0.0
        return (self.meters / 111_320.0) * 1.15

    def to_json(self) -> dict[str, Any]:
        payload: dict[str, Any] = {
            "kind": "overlap",
            "mode": self.mode,
            "meters": self.meters,
            "boundaryLayerId": self.boundary_layer_id,
            "boundarySourceId": self.boundary_source_id,
            "keepFields": self.keep_fields,
            "transferField": self.transfer_field,
            "transferAs": self.transfer_as,
            "transferValues": self.transfer_values,
        }
        if self.partners:
            payload["partners"] = [
                {
                    "combine": partner.combine,
                    "layerId": partner.layer_id,
                    "sourceId": partner.source_id,
                }
                for partner in self.partners
            ]
        if self.extra_columns:
            payload["extraColumns"] = [
                {
                    "layerId": column.layer_id,
                    "field": column.field,
                    "as": column.as_name,
                    "values": list(column.values),
                }
                for column in self.extra_columns
            ]
        if self.scalar_values:
            payload["scalarValues"] = list(self.scalar_values)
        return payload


def supported_mode(inner_family: str, boundary_family: str) -> str | None:
    """within keeps features that fall in a polygon. distance is point to point."""
    if inner_family == "point" and boundary_family == "point":
        return "distance"
    if boundary_family == "polygon" and inner_family in {"point", "line", "polygon"}:
        return "within"
    return None


def encode_overlap_marker(family: str, spec: OverlapSpec) -> str:
    fam = family if family in RULES else "polygon"
    payload = json.dumps(spec.to_json(), separators=(",", ":"), ensure_ascii=False)
    return f"{VIEWPORT_TILES}|{fam}\n{payload}"


def overlap_spec_from_error(raw: str | None) -> OverlapSpec | None:
    text_raw = raw or ""
    if not text_raw.startswith(f"{VIEWPORT_TILES}|") or "\n" not in text_raw:
        return None
    _, _, payload = text_raw.partition("\n")
    try:
        data = json.loads(payload)
    except json.JSONDecodeError:
        return None
    if not isinstance(data, dict) or data.get("kind") != "overlap":
        return None
    boundary = str(data.get("boundaryLayerId") or "").strip()
    if not boundary:
        return None
    mode = str(data.get("mode") or "")
    if mode not in {"within", "distance"}:
        return None
    keep = data.get("keepFields")
    values = data.get("transferValues")
    meters = data.get("meters")
    partners = _partners_from_marker(data.get("partners"))
    extra_columns = _columns_from_marker(data.get("extraColumns"))
    scalar = data.get("scalarValues")
    return OverlapSpec(
        mode=mode,
        meters=float(meters) if isinstance(meters, (int, float)) else None,
        boundary_layer_id=boundary,
        boundary_source_id=(str(data["boundarySourceId"]) if data.get("boundarySourceId") else None),
        keep_fields=[str(item) for item in keep] if isinstance(keep, list) else None,
        transfer_field=(str(data["transferField"]) if data.get("transferField") else None),
        transfer_as=(str(data["transferAs"]) if data.get("transferAs") else None),
        transfer_values=[str(item) for item in values] if isinstance(values, list) else None,
        partners=partners,
        extra_columns=extra_columns,
        scalar_values=tuple(str(item) for item in scalar) if isinstance(scalar, list) else (),
    )


def _partners_from_marker(raw: Any) -> tuple[OverlapPartner, ...]:
    if not isinstance(raw, list):
        return ()
    partners: list[OverlapPartner] = []
    for item in raw[:5]:
        if not isinstance(item, dict):
            continue
        layer_id = str(item.get("layerId") or "").strip()
        if not layer_id:
            continue
        combine = "or" if str(item.get("combine") or "").lower() == "or" else "and"
        source = item.get("sourceId")
        partners.append(
            OverlapPartner(
                combine=combine,
                layer_id=layer_id,
                source_id=str(source) if source else None,
            )
        )
    return tuple(partners)


def _columns_from_marker(raw: Any) -> tuple[OverlapColumn, ...]:
    if not isinstance(raw, list):
        return ()
    columns: list[OverlapColumn] = []
    for item in raw[:8]:
        if not isinstance(item, dict):
            continue
        field = str(item.get("field") or "").strip()
        layer_id = str(item.get("layerId") or "").strip()
        as_name = str(item.get("as") or field).strip()
        if not field or not layer_id or not as_name:
            continue
        values = item.get("values")
        columns.append(
            OverlapColumn(
                layer_id=layer_id,
                field=field,
                as_name=as_name,
                values=tuple(str(value) for value in values) if isinstance(values, list) else (),
            )
        )
    return tuple(columns)


def overlap_marker_broken(raw: str | None) -> bool:
    """True only when this layer claims an overlap that cannot be read.

    A tile layer can store other JSON on the next line, such as a field plan
    or a derive filter. Those still draw. Unreadable JSON, or an overlap
    payload that is missing its boundary, does not.
    """
    text_raw = raw or ""
    if not text_raw.startswith(f"{VIEWPORT_TILES}|") or "\n" not in text_raw:
        return False
    if overlap_spec_from_error(text_raw) is not None:
        return False
    try:
        data = json.loads(text_raw.partition("\n")[2])
    except json.JSONDecodeError:
        return True
    if not isinstance(data, dict):
        return True
    return data.get("kind") == "overlap"


def shape_properties(
    props: dict[str, Any],
    spec: OverlapSpec,
    transfer_value: Any,
    extras: dict[str, Any] | None = None,
) -> dict[str, Any]:
    if spec.keep_fields is None:
        kept = dict(props)
    else:
        allowed = set(spec.keep_fields)
        kept = {key: value for key, value in props.items() if key in allowed}
    if spec.transfer_field:
        name = spec.transfer_as or spec.transfer_field
        rest = {key: value for key, value in kept.items() if key != name}
        kept = {name: transfer_value, **rest}
    for name, value in (extras or {}).items():
        rest = {key: item for key, item in kept.items() if key != name}
        kept = {name: value, **rest}
    return kept


def overlap_params(spec: OverlapSpec) -> dict[str, Any]:
    params: dict[str, Any] = {
        "boundary_layer": spec.boundary_layer_id,
        "boundary_source": spec.boundary_source_id or "00000000-0000-0000-0000-000000000000",
        "deg": spec.expand_degrees,
        "match_meters": spec.meters or 0,
        "transfer_field": spec.transfer_field or "",
        "transfer_as": spec.transfer_as or spec.transfer_field or "",
        "keep_fields": json.dumps(spec.keep_fields or []),
    }
    listed = spec.transfer_values or list(spec.scalar_values)
    for index, value in enumerate(listed):
        params[f"tv{index}"] = value
    for index, partner in enumerate(spec.partners):
        params[f"partner_layer_{index}"] = partner.layer_id
        params[f"partner_source_{index}"] = (
            partner.source_id or "00000000-0000-0000-0000-000000000000"
        )
    for index, column in enumerate(spec.extra_columns):
        params[f"xf{index}"] = column.field
        params[f"xas{index}"] = column.as_name
        for value_index, value in enumerate(column.values):
            params[f"xv{index}_{value_index}"] = value
    return params


def _boundary_from(spec: OverlapSpec) -> str:
    if spec.boundary_source_id:
        return (
            "catalog_source_features b "
            "WHERE b.source_id = CAST(:boundary_source AS uuid)"
        )
    return (
        "project_layer_features b "
        "WHERE b.project_layer_id = CAST(:boundary_layer AS uuid)"
    )


def _value_filter(spec: OverlapSpec) -> str:
    values = spec.transfer_values or []
    if not values:
        return ""
    slots = ", ".join(f":tv{index}" for index in range(len(values)))
    return f" AND b.properties ->> :transfer_field IN ({slots})"


def _match_sql(spec: OverlapSpec, feature: str, alias: str = "b") -> str:
    if spec.mode == "distance":
        return (
            f"{feature}.geom && ST_Expand({alias}.geom, :deg) "
            f"AND ST_DWithin({feature}.geom::geography, {alias}.geom::geography, :match_meters)"
        )
    return f"{feature}.geom && {alias}.geom AND ST_Intersects({feature}.geom, {alias}.geom)"


def _order_sql(
    spec: OverlapSpec,
    feature: str,
    alias: str = "b",
    field_param: str = "transfer_field",
    *,
    ranked: bool = False,
) -> str:
    if spec.mode == "distance":
        nearer = f"ST_Distance({feature}.geom::geography, {alias}.geom::geography) ASC"
    else:
        nearer = f"ST_Area(ST_Intersection({feature}.geom, {alias}.geom)) DESC"
    if ranked and alias == "b" and field_param == "transfer_field":
        return f"{_CLASS_RANK}, {nearer}"
    if ranked:
        rank = f"""
CASE lower(trim({alias}.properties ->> :{field_param}))
  WHEN 'very high' THEN 6
  WHEN 'veryhigh' THEN 6
  WHEN 'extreme' THEN 6
  WHEN 'high' THEN 5
  WHEN 'moderate' THEN 4
  WHEN 'medium' THEN 3
  WHEN 'low' THEN 2
  ELSE 0
END DESC
"""
        return f"{rank}, {nearer}"
    return nearer


def _partner_from(partner: OverlapPartner, index: int) -> str:
    alias = f"p{index}"
    if partner.source_id:
        return (
            f"catalog_source_features {alias} "
            f"WHERE {alias}.source_id = CAST(:partner_source_{index} AS uuid)"
        )
    return (
        f"project_layer_features {alias} "
        f"WHERE {alias}.project_layer_id = CAST(:partner_layer_{index} AS uuid)"
    )


def _exists_block(
    spec: OverlapSpec,
    feature: str,
    *,
    tile: bool,
    relation: str,
    alias: str,
    value_sql: str,
) -> str:
    tile_box = f" AND {alias}.geom && ST_Expand(env.g, :deg)" if tile else ""
    return f"""EXISTS (
        SELECT 1
        FROM {relation}
          AND {alias}.geom IS NOT NULL
          {tile_box}
          {value_sql}
          AND {_match_sql(spec, feature, alias)}
      )"""


def _partner_chain(spec: OverlapSpec, feature: str, *, tile: bool) -> str:
    parts: list[str] = []
    for index, partner in enumerate(spec.partners):
        op = "OR" if partner.combine == "or" else "AND"
        block = _exists_block(
            spec,
            feature,
            tile=tile,
            relation=_partner_from(partner, index),
            alias=f"p{index}",
            value_sql="",
        )
        parts.append(f"{op} {block}")
    return " ".join(parts)


def exists_clause(spec: OverlapSpec, feature: str, *, tile: bool) -> str:
    primary = _exists_block(
        spec,
        feature,
        tile=tile,
        relation=_boundary_from(spec),
        alias="b",
        value_sql=_value_filter(spec),
    )
    chain = _partner_chain(spec, feature, tile=tile)
    if not chain:
        return f" AND {primary} "
    return f" AND ({primary} {chain}) "


def _scalar_value_sql(spec: OverlapSpec) -> str:
    values = list(spec.scalar_values) or list(spec.transfer_values or [])
    if not values:
        return ""
    slots = ", ".join(f":tv{index}" for index in range(len(values)))
    return f" AND b.properties ->> :transfer_field IN ({slots})"


def transfer_scalar(spec: OverlapSpec, feature: str) -> str:
    if not spec.transfer_field:
        return "NULL::text"
    return f"""
      (
        SELECT b.properties ->> :transfer_field
        FROM {_boundary_from(spec)}
          AND b.geom IS NOT NULL
          {_scalar_value_sql(spec)}
          AND {_match_sql(spec, feature)}
        ORDER BY {_order_sql(spec, feature, ranked=True)}
        LIMIT 1
      )
    """


def _column_relation(spec: OverlapSpec, column: OverlapColumn) -> tuple[str, str]:
    if column.layer_id == spec.boundary_layer_id:
        return "b", _boundary_from(spec)
    for index, partner in enumerate(spec.partners):
        if partner.layer_id == column.layer_id:
            return f"p{index}", _partner_from(partner, index)
    return "b", _boundary_from(spec)


def _column_scalar(spec: OverlapSpec, column: OverlapColumn, index: int, feature: str) -> str:
    alias, relation = _column_relation(spec, column)
    value_sql = ""
    if column.values:
        slots = ", ".join(f":xv{index}_{value_index}" for value_index in range(len(column.values)))
        value_sql = f" AND {alias}.properties ->> :xf{index} IN ({slots})"
    return f"""
      (
        SELECT {alias}.properties ->> :xf{index}
        FROM {relation}
          AND {alias}.geom IS NOT NULL
          {value_sql}
          AND {_match_sql(spec, feature, alias)}
        ORDER BY {_order_sql(spec, feature, alias, f"xf{index}", ranked=True)}
        LIMIT 1
      )
    """


def _kept_sql(spec: OverlapSpec) -> str:
    if spec.keep_fields is None:
        base = "COALESCE(f.properties, '{}'::jsonb)"
    else:
        base = """
          (
            SELECT COALESCE(jsonb_object_agg(e.key, e.value), '{}'::jsonb)
            FROM jsonb_each(COALESCE(f.properties, '{}'::jsonb)) e
            WHERE e.key IN (
              SELECT jsonb_array_elements_text(CAST(:keep_fields AS jsonb))
            )
          )
        """
    pieces: list[str] = []
    names: list[str] = []
    if spec.transfer_field:
        pieces.append(f"CAST(:transfer_as AS text), {transfer_scalar(spec, 'f')}")
        names.append("CAST(:transfer_as AS text)")
    for index, column in enumerate(spec.extra_columns):
        pieces.append(f"CAST(:xas{index} AS text), {_column_scalar(spec, column, index, 'f')}")
        names.append(f"CAST(:xas{index} AS text)")
    if not pieces:
        return base
    # Added columns are stored first so the attribute table leads with them.
    minus = " - ".join(names)
    return f"jsonb_build_object({', '.join(pieces)}) || (({base}) - {minus})"


def _overview_mvt_tail() -> str:
    """One square per occupied cell. The cell is already decided, so it is not merged."""
    return """
        SELECT ST_AsMVT(features, :layer_name, 4096, 'geom')
        FROM (
          SELECT ST_AsMVTGeom(
            ST_Transform(g, 3857),
            ST_TileEnvelope(:z, :x, :y),
            4096,
            0,
            true
          ) AS geom
          FROM hit
          WHERE g IS NOT NULL
        ) features
        WHERE geom IS NOT NULL
        """


def viewport_overview_tile_sql(spec: OverlapSpec | None, attr_sql: str = "") -> str:
    """One staircase footprint for a tile.

    Occupied cells are axis-aligned and merged into one polygon. The map
    fills that polygon and strokes its edge, so the color is the inside of
    the outline. An overlap tile only keeps cells the boundary meets.
    """
    tail = _overview_mvt_tail()
    if spec is not None and spec.partners:
        boundary = _overview_boolean(spec)
    elif spec is None:
        boundary = ""
    elif spec.mode == "distance":
        boundary = f"""
          AND EXISTS (
            SELECT 1
            FROM {_boundary_from(spec)}
              AND b.geom IS NOT NULL
              AND b.geom && ST_Expand(c.g, :deg)
              {_value_filter(spec)}
          )
        """
    else:
        boundary = f"""
          AND EXISTS (
            SELECT 1
            FROM {_boundary_from(spec)}
              AND b.geom IS NOT NULL
              AND b.geom && c.g
              AND ST_Intersects(b.geom, c.g)
              {_value_filter(spec)}
          )
        """
    return f"""
        WITH box AS (
          SELECT ST_Envelope(study_area) AS g
          FROM projects
          WHERE id = CAST(:pid AS uuid)
        ),
        env AS (
          SELECT ST_Transform(ST_TileEnvelope(:z, :x, :y), 4326) AS g
        ),
        dims AS (
          SELECT
            ST_XMin(g) AS x0,
            ST_YMin(g) AS y0,
            (ST_XMax(g) - ST_XMin(g)) / CAST(:grid AS float) AS dx,
            (ST_YMax(g) - ST_YMin(g)) / CAST(:grid AS float) AS dy
          FROM env
        ),
        cells AS (
          SELECT ST_SetSRID(ST_MakeEnvelope(
            d.x0 + ix * d.dx,
            d.y0 + iy * d.dy,
            d.x0 + (ix + 1) * d.dx,
            d.y0 + (iy + 1) * d.dy
          ), 4326) AS g
          FROM dims d
          CROSS JOIN generate_series(0, CAST(:grid AS int) - 1) AS ix
          CROSS JOIN generate_series(0, CAST(:grid AS int) - 1) AS iy
        ),
        hit AS (
          SELECT c.g
          FROM cells c
          CROSS JOIN box
          WHERE c.g && box.g
            AND EXISTS (
              SELECT 1
              FROM catalog_source_features f
              WHERE f.geom && c.g
                AND f.source_id = CAST(:sid AS uuid)
                AND f.geom && box.g
                {("AND (" + attr_sql + ")") if attr_sql else ""}
              LIMIT 1
            )
            {boundary}
        )
        {tail}
        """


def _overview_boolean(spec: OverlapSpec) -> str:
    """Cell is drawn when the same And / Or of boundaries meets that cell."""

    def one(relation: str, alias: str) -> str:
        if spec.mode == "distance":
            touch = f"AND {alias}.geom && ST_Expand(c.g, :deg)"
        else:
            touch = f"AND {alias}.geom && c.g AND ST_Intersects({alias}.geom, c.g)"
        return f"""EXISTS (
            SELECT 1 FROM {relation}
              AND {alias}.geom IS NOT NULL
              {touch}
          )"""

    parts = [one(_boundary_from(spec), "b")]
    for index, partner in enumerate(spec.partners):
        op = "OR" if partner.combine == "or" else "AND"
        parts.append(f"{op} {one(_partner_from(partner, index), f'p{index}')}")
    return "AND (" + " ".join(parts) + ")"


def viewport_overlap_tile_sql(spec: OverlapSpec) -> str:
    return f"""
        WITH box AS (
          SELECT ST_Envelope(study_area) AS g
          FROM projects
          WHERE id = CAST(:pid AS uuid)
        ),
        env AS (
          SELECT ST_Transform(ST_TileEnvelope(:z, :x, :y), 4326) AS g
        )
        SELECT ST_AsMVT(features, :layer_name, 4096, 'geom')
        FROM (
          SELECT ST_AsMVTGeom(
            ST_Transform(f.geom, 3857),
            ST_TileEnvelope(:z, :x, :y),
            4096,
            64,
            true
          ) AS geom
          FROM catalog_source_features f
          CROSS JOIN box
          CROSS JOIN env
          WHERE f.source_id = CAST(:sid AS uuid)
            AND f.geom IS NOT NULL
            AND f.geom && env.g
            AND f.geom && box.g
            {exists_clause(spec, "f", tile=True)}
        ) features
        """


def identify_overlap_sql(spec: OverlapSpec) -> str:
    extra = ""
    for index, column in enumerate(spec.extra_columns):
        extra += f",\n               {_column_scalar(spec, column, index, 'f')} AS xfer_{index}"
    return f"""
        SELECT id::text AS feature_id,
               properties,
               ST_AsGeoJSON(geom)::json AS geometry,
               {transfer_scalar(spec, "f")} AS transfer_value
               {extra}
        FROM catalog_source_features f
        WHERE source_id = CAST(:sid AS uuid)
          AND geom && ST_Expand(ST_SetSRID(ST_MakePoint(:lng, :lat), 4326), :tol)
          AND (
            ST_Intersects(geom, ST_SetSRID(ST_MakePoint(:lng, :lat), 4326))
            OR ST_DWithin(
              geom::geography,
              ST_SetSRID(ST_MakePoint(:lng, :lat), 4326)::geography,
              :meters
            )
          )
          {exists_clause(spec, "f", tile=False)}
        ORDER BY ST_Distance(geom, ST_SetSRID(ST_MakePoint(:lng, :lat), 4326))
        LIMIT 1
        """


def attribute_overlap_sql(spec: OverlapSpec) -> str:
    """Matching rows from the boundary, a few hits per polygon, then stop.

    A full distinct of every parcel in the boundary does not finish in a request.
    Each boundary polygon probes the catalog index and keeps a small set. The
    outer limit is the attribute page.
    """
    if spec.transfer_field:
        transfer = "b.properties ->> :transfer_field"
    else:
        transfer = "NULL::text"
    if spec.boundary_source_id:
        relation = "catalog_source_features b"
        owner = "b.source_id = CAST(:boundary_source AS uuid)"
    else:
        relation = "project_layer_features b"
        owner = "b.project_layer_id = CAST(:boundary_layer AS uuid)"
    return f"""
        SELECT DISTINCT ON (hit.id)
               hit.id::text AS feature_id,
               hit.properties,
               {transfer} AS transfer_value
        FROM {relation}
        JOIN LATERAL (
          SELECT f.id, f.properties
          FROM catalog_source_features f
          WHERE f.source_id = CAST(:sid AS uuid)
            AND f.geom IS NOT NULL
            AND {_match_sql(spec, "f")}
          LIMIT 40
        ) hit ON true
        WHERE {owner}
          AND b.geom IS NOT NULL
          {_value_filter(spec)}
        ORDER BY hit.id
        LIMIT :lim
        """


def prepare_overlap_boundary_sql(spec: OverlapSpec) -> str:
    """Small pieces of the boundary so each parcel test can use the spatial index."""
    return f"""
        CREATE TEMP TABLE overlap_boundary ON COMMIT DROP AS
        SELECT ST_Subdivide(b.geom, 128) AS geom
        FROM {_boundary_from(spec)}
          AND b.geom IS NOT NULL
          {_value_filter(spec)}
    """


def copy_overlap_catalog_sql(spec: OverlapSpec) -> str:
    """Every inner catalog feature that meets the prepared boundary, kept whole."""
    primary = """
          EXISTS (
            SELECT 1
            FROM overlap_boundary b
            WHERE f.geom && b.geom
              AND ST_Intersects(f.geom, b.geom)
          )"""
    chain = _partner_chain(spec, "f", tile=False)
    predicate = primary if not chain else f"({primary} {chain})"
    return f"""
        INSERT INTO project_layer_features (id, project_layer_id, properties, geom)
        SELECT gen_random_uuid(), CAST(:new_id AS uuid), {_kept_sql(spec)}, f.geom
        FROM catalog_source_features f
        WHERE f.source_id = CAST(:inner_source AS uuid)
          AND f.geom IS NOT NULL
          AND f.geom && (
            SELECT ST_Envelope(study_area) FROM projects WHERE id = CAST(:pid AS uuid)
          )
          AND {predicate}
    """


def copy_overlap_batch_sql(spec: OverlapSpec, *, catalog: bool) -> str:
    """One page of matching features, copied in id order so the next page can continue."""
    if catalog:
        relation = """
          FROM catalog_source_features f
          WHERE f.source_id = CAST(:inner_source AS uuid)
            AND f.id > CAST(:after AS uuid)
            AND f.geom IS NOT NULL
            AND f.geom && (
              SELECT ST_Envelope(study_area) FROM projects WHERE id = CAST(:pid AS uuid)
            )
            AND ST_Intersects(
              f.geom,
              (SELECT study_area FROM projects WHERE id = CAST(:pid AS uuid))
            )
        """
    else:
        relation = """
          FROM project_layer_features f
          WHERE f.project_layer_id = CAST(:inner_id AS uuid)
            AND f.id > CAST(:after AS uuid)
            AND f.geom IS NOT NULL
        """
    return f"""
        WITH picked AS (
          SELECT f.id, f.properties, f.geom
          {relation}
            {exists_clause(spec, "f", tile=False)}
          ORDER BY f.id
          LIMIT :batch
        ),
        inserted AS (
          INSERT INTO project_layer_features (id, project_layer_id, properties, geom)
          SELECT gen_random_uuid(), CAST(:new_id AS uuid), {_kept_sql(spec)}, f.geom
          FROM picked f
          RETURNING 1
        )
        SELECT
          (SELECT count(*)::int FROM inserted) AS n,
          (SELECT max(id)::text FROM picked) AS last_id
        """


def materialize_overlap_sql(spec: OverlapSpec) -> str:
    if spec.inner_source_id:
        relation = """
          FROM catalog_source_features f
          WHERE f.source_id = CAST(:inner_source AS uuid)
            AND f.geom IS NOT NULL
            AND f.geom && (
              SELECT ST_Envelope(study_area) FROM projects WHERE id = CAST(:pid AS uuid)
            )
            AND ST_Intersects(
              f.geom,
              (SELECT study_area FROM projects WHERE id = CAST(:pid AS uuid))
            )
        """
    else:
        relation = """
          FROM project_layer_features f
          WHERE f.project_layer_id = CAST(:inner_id AS uuid)
            AND f.geom IS NOT NULL
        """
    return f"""
        WITH inserted AS (
          INSERT INTO project_layer_features (id, project_layer_id, properties, geom)
          SELECT
            gen_random_uuid(),
            CAST(:new_id AS uuid),
            {_kept_sql(spec)},
            f.geom
          {relation}
            {exists_clause(spec, "f", tile=False)}
          RETURNING 1
        )
        SELECT count(*)::int AS n FROM inserted
        """


def _clean_name_list(raw: Any, *, label: str, limit: int) -> list[str] | None:
    if raw is None:
        return None
    if not isinstance(raw, list):
        raise HTTPException(status_code=400, detail=f"{label} must be a list")
    names: list[str] = []
    for item in raw[:limit]:
        if not isinstance(item, str):
            continue
        name = item.strip()
        if not name or len(name) > 80:
            continue
        if name not in names:
            names.append(name)
    return names


def _to_meters(distance: float, units: str) -> float:
    unit = (units or "meters").lower()
    if unit in {"m", "meter", "meters", "metre", "metres"}:
        meters = distance
    elif unit in {"km", "kilometer", "kilometers", "kilometre", "kilometres"}:
        meters = distance * 1000.0
    elif unit in {"ft", "foot", "feet"}:
        meters = distance * 0.3048
    elif unit in {"mi", "mile", "miles"}:
        meters = distance * 1609.344
    else:
        raise HTTPException(status_code=400, detail="Use meters, kilometers, feet, or miles")
    if meters <= 0 or meters > _MAX_METERS:
        raise HTTPException(
            status_code=400,
            detail="Distance must be greater than 0 and at most 50 kilometers",
        )
    return meters


def _heavy(layer: ProjectLayer, family: str) -> bool:
    raw = layer.error_message or ""
    if raw.startswith(f"{VIEWPORT_TILES}|"):
        return True
    if not layer.catalog_source_id:
        return False
    return viewport_tile_rule(int(layer.feature_count or 0), family) is not None


def boundary_uses_own_rows(layer: Any) -> bool:
    """A derived layer is the dataset that was picked, not its parent catalog."""
    key = str(getattr(layer, "layer_key", "") or "")
    return (
        getattr(layer, "dimension", None) == "derived"
        or key.startswith("filter:")
        or key.startswith("overlap:")
    )


def inner_uses_tiles(layer: ProjectLayer, family: str, catalog_count: int) -> bool:
    """A large catalog source is drawn as tiles. Matching rows are still stored."""
    if _heavy(layer, family):
        return True
    return int(catalog_count or 0) >= GEOJSON_DIRECT_MAX


async def _family(db: AsyncSession, layer: ProjectLayer) -> str:
    raw = layer.error_message or ""
    if layer.catalog_source_id and (
        raw.startswith(f"{VIEWPORT_TILES}|")
        or int(layer.feature_count or 0) >= GEOJSON_DIRECT_MAX
    ):
        sql = """
            SELECT ST_GeometryType(geom) AS t
            FROM catalog_source_features
            WHERE source_id = CAST(:id AS uuid) AND geom IS NOT NULL
            LIMIT 1
        """
        ident = str(layer.catalog_source_id)
    else:
        sql = """
            SELECT ST_GeometryType(geom) AS t
            FROM project_layer_features
            WHERE project_layer_id = CAST(:id AS uuid) AND geom IS NOT NULL
            LIMIT 1
        """
        ident = str(layer.id)
    row = (await db.execute(text(sql), {"id": ident})).first()
    return geometry_family(row[0] if row else None)


async def _sample_keys(db: AsyncSession, layer: ProjectLayer, *, catalog: bool) -> set[str]:
    if catalog and layer.catalog_source_id:
        sql = """
            SELECT properties
            FROM catalog_source_features
            WHERE source_id = CAST(:id AS uuid) AND properties IS NOT NULL
            LIMIT 1
        """
        ident = str(layer.catalog_source_id)
    else:
        sql = """
            SELECT properties
            FROM project_layer_features
            WHERE project_layer_id = CAST(:id AS uuid) AND properties IS NOT NULL
            LIMIT 1
        """
        ident = str(layer.id)
    row = (await db.execute(text(sql), {"id": ident})).first()
    props = row[0] if row else None
    if isinstance(props, str):
        try:
            props = json.loads(props)
        except json.JSONDecodeError:
            props = None
    if not isinstance(props, dict):
        return set()
    return {str(key) for key in props.keys()}


async def _feature_count(db: AsyncSession, layer_id: UUID) -> int:
    value = await db.scalar(
        text(
            """
            SELECT count(*)::int
            FROM project_layer_features
            WHERE project_layer_id = CAST(:id AS uuid)
            """
        ),
        {"id": str(layer_id)},
    )
    return int(value or 0)


async def _extent(db: AsyncSession, source_id: UUID | None) -> list[float] | None:
    if source_id is None:
        return None
    src = await db.get(CatalogSource, source_id)
    raw = src.bbox if src is not None else None
    if not isinstance(raw, list) or len(raw) != 4:
        return None
    try:
        return [float(value) for value in raw]
    except (TypeError, ValueError):
        return None


def _layer_payload(
    layer: ProjectLayer,
    *,
    family: str,
    tiles: bool,
    extent: list[float] | None,
) -> dict[str, Any]:
    payload: dict[str, Any] = {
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
        "role": "overlap",
        "geometry_kind": family,
    }
    if tiles:
        payload["display_mode"] = "tiles"
        payload["tile_min_zoom"] = RULES[family].min_zoom if family in RULES else 13
        payload["extent"] = extent
    return payload


def _boundary_too_heavy(layer: ProjectLayer, family: str) -> bool:
    heavy = _heavy(layer, family)
    if boundary_uses_own_rows(layer) and int(layer.feature_count or 0) > 0:
        if not (layer.error_message or "").startswith(f"{VIEWPORT_TILES}|"):
            return False
    return heavy


async def _read_partners(
    db: AsyncSession,
    project_id: UUID,
    inner: ProjectLayer,
    boundary: ProjectLayer,
    mode: str,
    params: dict[str, Any],
) -> tuple[tuple[OverlapPartner, ...], list[tuple[str, str]]]:
    raw = params.get("partners")
    if not raw:
        return (), []
    if mode != "within":
        raise HTTPException(
            status_code=400,
            detail="Add another dataset only when the match is inside polygons",
        )
    if not isinstance(raw, list):
        raise HTTPException(status_code=400, detail="partners must be a list")
    seen = {str(inner.id), str(boundary.id)}
    partners: list[OverlapPartner] = []
    titles: list[tuple[str, str]] = []
    for item in raw[:5]:
        if not isinstance(item, dict):
            continue
        layer_id = str(item.get("layerId") or "").strip()
        if not layer_id:
            continue
        if layer_id in seen:
            raise HTTPException(status_code=400, detail="Each dataset can be used once")
        try:
            parsed = UUID(layer_id)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail="That added dataset is not on this project") from exc
        layer = await db.get(ProjectLayer, parsed)
        if layer is None or layer.project_id != project_id:
            raise HTTPException(status_code=400, detail="That added dataset is not on this project")
        family = await _family(db, layer)
        if family != "polygon":
            raise HTTPException(status_code=400, detail="Added datasets have to be polygons")
        heavy = _boundary_too_heavy(layer, family)
        if heavy:
            raise HTTPException(
                status_code=400,
                detail="That added boundary is too large. Put the large dataset on the inside",
            )
        if not heavy and await _feature_count(db, layer.id) <= 0:
            raise HTTPException(
                status_code=400,
                detail="An added boundary has no features yet. Add it to the map first",
            )
        own = await _feature_count(db, layer.id) if boundary_uses_own_rows(layer) else 0
        source_id = None if own > 0 else (str(layer.catalog_source_id) if layer.catalog_source_id else None)
        combine = "or" if str(item.get("combine") or "").lower() == "or" else "and"
        partners.append(OverlapPartner(combine=combine, layer_id=str(layer.id), source_id=source_id))
        titles.append((combine, layer.display_title))
        seen.add(str(layer.id))
    return tuple(partners), titles


def _unique_column_name(field: str, used: set[str]) -> str:
    name = field if field not in used else f"{field}_boundary"[:80]
    if name in used:
        suffix = 2
        while f"{field}_{suffix}"[:80] in used:
            suffix += 1
        name = f"{field}_{suffix}"[:80]
    used.add(name)
    return name


def _read_added_columns(
    params: dict[str, Any],
    *,
    primary_id: str,
    allowed_ids: set[str],
    pool: set[str],
    several: bool,
) -> tuple[str | None, str | None, list[str] | None, tuple[str, ...], tuple[OverlapColumn, ...]]:
    """First column stays on the spec. The rest are extra columns.

    `several` means more than one boundary, so a value list blanks the column
    instead of dropping the feature.
    """
    raw = params.get("columns")
    items: list[tuple[str, str, list[str] | None]] = []
    if isinstance(raw, list):
        for item in raw[:8]:
            if not isinstance(item, dict):
                continue
            field = str(item.get("field") or "").strip()
            layer_id = str(item.get("layerId") or "").strip()
            if not field and not layer_id:
                continue
            if not field or not layer_id:
                raise HTTPException(
                    status_code=400,
                    detail="Choose the dataset and the field to add, or remove that row",
                )
            if layer_id not in allowed_ids:
                raise HTTPException(
                    status_code=400,
                    detail="Add a field from one of the chosen boundaries",
                )
            if len(field) > 80:
                raise HTTPException(status_code=400, detail="That boundary field name is too long")
            values = _clean_name_list(item.get("values"), label="values", limit=24)
            if values is not None and len(values) == 0:
                raise HTTPException(status_code=400, detail="Choose at least one value")
            items.append((layer_id, field, values))
    else:
        transfer_raw = params.get("transferField")
        transfer_field = str(transfer_raw).strip() if isinstance(transfer_raw, str) else ""
        if transfer_field:
            if len(transfer_field) > 80:
                raise HTTPException(status_code=400, detail="That boundary field name is too long")
            values = _clean_name_list(params.get("transferValues"), label="transferValues", limit=24)
            if values is not None and len(values) == 0:
                raise HTTPException(status_code=400, detail="Choose at least one boundary value")
            items.append((primary_id, transfer_field, values))

    if not items:
        return None, None, None, (), ()

    used = set(pool)
    built = [
        OverlapColumn(
            layer_id=layer_id,
            field=field,
            as_name=_unique_column_name(field, used),
            values=tuple(values or ()),
        )
        for layer_id, field, values in items
    ]
    first = built[0]
    # A column from the primary boundary can use the original transfer path.
    # A column from a later boundary is stored with the other extra columns,
    # so the value is read from that dataset and left blank when it does not overlap.
    if first.layer_id != primary_id:
        return None, first.as_name, None, (), tuple(built)
    extras = built[1:]
    classic = not several and not extras
    transfer_values = list(first.values) if classic and first.values else None
    scalar_values = () if classic or not first.values else first.values
    return first.field, first.as_name, transfer_values, scalar_values, tuple(extras)


async def run_overlap(
    db: AsyncSession,
    *,
    project_id: UUID,
    inner: ProjectLayer,
    boundary: ProjectLayer,
    params: dict[str, Any],
) -> dict[str, Any]:
    if inner.id == boundary.id:
        raise HTTPException(status_code=400, detail="Choose two different datasets")
    if overlap_spec_from_error(inner.error_message) is not None:
        raise HTTPException(
            status_code=400,
            detail="Run Overlap on a source dataset. This one is already an Overlap result",
        )

    inner_family = await _family(db, inner)
    boundary_family = await _family(db, boundary)
    mode = supported_mode(inner_family, boundary_family)
    if mode is None:
        raise HTTPException(
            status_code=400,
            detail="That pair isn't available. Use a polygon boundary, or two point datasets",
        )

    meters: float | None = None
    if mode == "distance":
        try:
            distance = float(params.get("distance") or 0)
        except (TypeError, ValueError) as exc:
            raise HTTPException(status_code=400, detail="Distance must be a number") from exc
        meters = _to_meters(distance, str(params.get("units") or "meters"))

    keep_fields = _clean_name_list(params.get("keepFields"), label="keepFields", limit=80)
    if isinstance(params.get("keepFields"), list) and keep_fields == []:
        keep_fields = []
    partners, partner_titles = await _read_partners(db, project_id, inner, boundary, mode, params)

    boundary_heavy = _boundary_too_heavy(boundary, boundary_family)
    if mode == "within" and boundary_heavy:
        raise HTTPException(
            status_code=400,
            detail="That boundary is too large to test against. Put the large dataset on the inside",
        )
    if boundary_heavy and not boundary.catalog_source_id:
        raise HTTPException(
            status_code=400,
            detail="That boundary has no catalog source to match against",
        )

    catalog_count = 0
    if inner.catalog_source_id is not None:
        source = await db.get(CatalogSource, inner.catalog_source_id)
        catalog_count = int(source.feature_count or 0) if source is not None else 0
    inner_heavy = inner_uses_tiles(inner, inner_family, catalog_count)
    catalog_keys = inner_heavy and inner.catalog_source_id is not None
    keys = await _sample_keys(db, inner, catalog=catalog_keys)
    pool = set(keep_fields) if keep_fields is not None else keys
    allowed_ids = {str(boundary.id), *(partner.layer_id for partner in partners)}
    transfer_field, transfer_as, transfer_values, scalar_values, extra_columns = _read_added_columns(
        params,
        primary_id=str(boundary.id),
        allowed_ids=allowed_ids,
        pool=pool,
        several=bool(partners),
    )
    if keep_fields == [] and not transfer_field and not extra_columns:
        raise HTTPException(status_code=400, detail="Keep at least one field, or add a column")

    own_boundary = (
        await _feature_count(db, boundary.id) if boundary_uses_own_rows(boundary) else 0
    )
    spec = OverlapSpec(
        mode=mode,
        meters=meters,
        boundary_layer_id=str(boundary.id),
        # A derived layer's own rows are the polygons the user filtered.
        # Other boundaries keep catalog geometry when a project copy was simplified.
        boundary_source_id=(
            None
            if own_boundary > 0
            else (str(boundary.catalog_source_id) if boundary.catalog_source_id else None)
        ),
        inner_source_id=str(inner.catalog_source_id) if inner.catalog_source_id else None,
        keep_fields=keep_fields,
        transfer_field=transfer_field or None,
        transfer_as=transfer_as or None,
        transfer_values=transfer_values,
        partners=partners,
        extra_columns=extra_columns,
        scalar_values=scalar_values,
    )
    if inner_heavy and not inner.catalog_source_id:
        raise HTTPException(
            status_code=400,
            detail="This dataset is too large to copy, and it has no catalog source to draw from",
        )
    if not inner_heavy and await _feature_count(db, inner.id) <= 0:
        raise HTTPException(
            status_code=400,
            detail="The inner dataset has no features yet. Add it to the map first",
        )
    if not boundary_heavy and await _feature_count(db, boundary.id) <= 0:
        raise HTTPException(
            status_code=400,
            detail="The boundary dataset has no features yet. Add it to the map first",
        )

    boundary_label = boundary.display_title
    for combine, name in partner_titles:
        word = "or" if combine == "or" else "and"
        boundary_label = f"{boundary_label} {word} {name}"
    title = _title(
        inner.display_title,
        boundary.display_title,
        mode,
        meters,
        str(params.get("units") or "meters"),
        partner_titles,
    )
    units = str(params.get("units") or "meters")
    inner_count = await _stored_count(db, inner, heavy=inner_heavy)
    boundary_count = await _stored_count(db, boundary, heavy=boundary_heavy)
    detail = _run_detail(spec, units)

    if inner_heavy and inner.catalog_source_id is None:
        raise HTTPException(status_code=400, detail="This dataset has no catalog source to match")

    layer = _new_layer(
        project_id,
        inner,
        boundary,
        title,
        family=inner_family,
        spec=spec,
        feature_count=0,
        tiles=inner_heavy,
    )
    db.add(layer)
    await db.flush()
    try:
        count = await _copy_all(
            db,
            layer.id,
            spec,
            catalog=bool(inner_heavy and spec.inner_source_id),
            project_id=project_id,
            inner_id=inner.id,
        )
    except DBAPIError as exc:
        await db.rollback()
        raise HTTPException(
            status_code=504,
            detail="The match did not finish copying every feature",
        ) from exc
    if count <= 0:
        await db.rollback()
        return _run_response(
            title=title,
            title_a=inner.display_title,
            title_b=boundary_label,
            source_a=str(inner.id),
            source_b=str(boundary.id),
            inner_count=inner_count,
            boundary_count=boundary_count,
            matched=0,
            complete=True,
            detail=detail,
            mode=mode,
            layer=None,
            rows=[],
        )
    layer.feature_count = count
    page = await _copied_page(db, layer.id, spec.transfer_as)
    await db.commit()
    extent = await _extent(db, inner.catalog_source_id) if inner_heavy else None
    payload = _layer_payload(layer, family=inner_family, tiles=inner_heavy, extent=extent)
    return _run_response(
        title=title,
        title_a=inner.display_title,
        title_b=boundary_label,
        source_a=str(inner.id),
        source_b=str(boundary.id),
        inner_count=inner_count,
        boundary_count=boundary_count,
        matched=count,
        complete=True,
        detail=detail,
        mode=mode,
        layer=payload,
        rows=page,
    )


def _new_layer(
    project_id: UUID,
    inner: ProjectLayer,
    boundary: ProjectLayer,
    title: str,
    *,
    family: str,
    spec: OverlapSpec,
    feature_count: int,
    tiles: bool,
) -> ProjectLayer:
    return ProjectLayer(
        id=uuid4(),
        project_id=project_id,
        catalog_source_id=inner.catalog_source_id,
        catalog_layer_id=f"derived-{uuid4().hex[:12]}",
        layer_key=(
            f"overlap:{str(inner.id)[:8]}:{str(boundary.id)[:8]}"
            + (f"#{spec.transfer_as}" if spec.transfer_as else "")
        )[:300],
        dimension="derived",
        display_title=title[:300],
        status="clipped",
        sort_order=999,
        feature_count=feature_count,
        error_message=encode_overlap_marker(family, spec) if tiles else None,
        clipped_at=datetime.now(UTC),
    )


async def _stored_count(db: AsyncSession, layer: ProjectLayer, *, heavy: bool) -> int:
    stored = int(layer.feature_count or 0)
    if stored > 0 or heavy:
        return stored
    return await _feature_count(db, layer.id)


def _shape_row(record: Any, spec: OverlapSpec) -> dict[str, Any]:
    props = record["properties"] or {}
    if isinstance(props, str):
        props = json.loads(props)
    if not isinstance(props, dict):
        props = {}
    shaped = shape_properties(dict(props), spec, record.get("transfer_value"))
    shaped["__feature_id"] = record["feature_id"]
    return shaped


async def _match_page(db: AsyncSession, spec: OverlapSpec, source_id: UUID) -> list[dict[str, Any]]:
    await db.execute(text("SET LOCAL statement_timeout = '25s'"))
    result = await db.execute(
        text(attribute_overlap_sql(spec)),
        {"sid": str(source_id), "lim": _PAGE, **overlap_params(spec)},
    )
    return [_shape_row(record, spec) for record in result.mappings()]


async def _copy_catalog(
    db: AsyncSession,
    layer_id: UUID,
    spec: OverlapSpec,
    *,
    project_id: UUID,
) -> int:
    """Copy every catalog feature that meets the boundary. The count is that insert."""
    params = {
        "new_id": str(layer_id),
        "inner_source": spec.inner_source_id,
        "pid": str(project_id),
        **overlap_params(spec),
    }
    await db.execute(text("SET LOCAL statement_timeout = '600s'"))
    await db.execute(text("SET LOCAL enable_seqscan = off"))
    await db.execute(text("SET LOCAL enable_hashjoin = off"))
    await db.execute(text("SET LOCAL enable_mergejoin = off"))
    await db.execute(text(prepare_overlap_boundary_sql(spec)), params)
    await db.execute(text("CREATE INDEX overlap_boundary_gix ON overlap_boundary USING gist (geom)"))
    await db.execute(text("ANALYZE overlap_boundary"))
    await db.execute(text(copy_overlap_catalog_sql(spec)), params)
    stored = await db.scalar(
        text(
            """
            SELECT count(*)::int
            FROM project_layer_features
            WHERE project_layer_id = CAST(:new_id AS uuid)
            """
        ),
        params,
    )
    return int(stored or 0)


async def _copy_all(
    db: AsyncSession,
    layer_id: UUID,
    spec: OverlapSpec,
    *,
    catalog: bool,
    project_id: UUID,
    inner_id: UUID,
) -> int:
    """Copy every matching feature. A large catalog is matched through the boundary index."""
    if catalog:
        return await _copy_catalog(db, layer_id, spec, project_id=project_id)
    sql = copy_overlap_batch_sql(spec, catalog=False)
    params = {
        "new_id": str(layer_id),
        "inner_id": str(inner_id),
        "inner_source": spec.inner_source_id or "00000000-0000-0000-0000-000000000000",
        "pid": str(project_id),
        "batch": _BATCH,
        **overlap_params(spec),
    }
    copied = 0
    after = "00000000-0000-0000-0000-000000000000"
    while True:
        await db.execute(text("SET LOCAL statement_timeout = '40s'"))
        row = (
            await db.execute(text(sql), {**params, "after": after})
        ).first()
        n = int(row[0] or 0) if row else 0
        last = row[1] if row else None
        copied += n
        if n < _BATCH or not last:
            break
        after = str(last)
    return copied


async def _copied_page(
    db: AsyncSession,
    layer_id: UUID,
    lead_field: str | None,
) -> list[dict[str, Any]]:
    result = await db.execute(
        text(
            """
            SELECT id::text AS feature_id, properties
            FROM project_layer_features
            WHERE project_layer_id = CAST(:lid AS uuid)
            ORDER BY id
            LIMIT :lim
            """
        ),
        {"lid": str(layer_id), "lim": _PAGE},
    )
    rows: list[dict[str, Any]] = []
    for record in result.mappings():
        props = record["properties"] or {}
        if isinstance(props, str):
            props = json.loads(props)
        if not isinstance(props, dict):
            props = {}
        row = dict(props)
        if lead_field and lead_field in row:
            row = {lead_field: row.pop(lead_field), **row}
        row["__feature_id"] = record["feature_id"]
        rows.append(row)
    return rows


def _run_detail(spec: OverlapSpec, units: str) -> str:
    parts: list[str] = []
    if spec.mode == "distance" and spec.meters is not None:
        parts.append(f"Within {_distance_label(spec.meters, units)}")
    elif spec.partners:
        parts.append("Inside the chosen boundaries")
    else:
        parts.append("Inside the boundary")
    if spec.keep_fields:
        shown = ", ".join(spec.keep_fields[:8])
        parts.append(f"Kept fields: {shown}")
    else:
        parts.append("Same fields as the inner dataset")
    added = [spec.transfer_as] if spec.transfer_as else []
    added.extend(column.as_name for column in spec.extra_columns)
    if added:
        parts.append("Added " + ", ".join(added[:6]))
    if spec.transfer_values:
        parts.append("Values: " + ", ".join(spec.transfer_values[:6]))
    return ". ".join(parts)


def overlap_lead_field(layer_key: str | None) -> str | None:
    """Column added from the boundary, stored after # on an overlap layer key."""
    raw = layer_key or ""
    if not raw.startswith("overlap:") or "#" not in raw:
        return None
    name = raw.split("#", 1)[1].strip()
    return name or None


def overlap_run_summary(*, matched: int | None, complete: bool, page: int) -> str:
    if complete and matched == 0:
        return "No features matched. No layer was added."
    if complete and matched is not None:
        return f"Kept {matched:,} features."
    if page <= 0:
        return "The layer is on the map. The kept count is still loading."
    return f"Kept at least {page:,}. The table shows the first {page:,}."


def _run_response(
    *,
    title: str,
    title_a: str,
    title_b: str,
    source_a: str,
    source_b: str,
    inner_count: int,
    boundary_count: int,
    matched: int | None,
    complete: bool,
    detail: str,
    mode: str,
    layer: dict[str, Any] | None,
    rows: list[dict[str, Any]],
) -> dict[str, Any]:
    outcome = "layer" if layer is not None else "empty"
    summary = overlap_run_summary(matched=matched, complete=complete, page=len(rows))
    fields: list[str] = []
    seen: set[str] = set()
    for row in rows:
        for key in row:
            if key.startswith("__") or key in seen:
                continue
            seen.add(key)
            fields.append(key)
    message = summary if outcome == "empty" else f"Added {title}. {summary}"
    return {
        "message": message,
        "output": "record",
        "outcome": outcome,
        "run": {
            "tool": "overlap_keep",
            "title": title,
            "titleA": title_a,
            "titleB": title_b,
            "sourceALayerId": source_a,
            "sourceBLayerId": source_b,
            "innerCount": inner_count,
            "boundaryCount": boundary_count,
            "matchedCount": matched,
            "matchedComplete": complete,
            "mode": mode,
            "summary": summary,
            "detail": detail,
            "resultLabel": "Kept",
        },
        "layer": layer,
        "layers": [layer] if layer else [],
        "attributes": {"fields": fields, "rows": rows},
    }


def _title(
    inner: str,
    boundary: str,
    mode: str,
    meters: float | None,
    units: str,
    partners: list[tuple[str, str]] | None = None,
) -> str:
    if mode == "distance" and meters is not None:
        shown = _distance_label(meters, units)
        return f"{inner} within {shown} of {boundary}"
    if not partners:
        return f"{inner} in {boundary}"
    phrase = boundary
    for combine, name in partners:
        word = "or" if combine == "or" else "and"
        phrase = f"{phrase} {word} {name}"
    return f"{inner} in {phrase}"


def _distance_label(meters: float, units: str) -> str:
    unit = (units or "meters").lower()
    if unit in {"km", "kilometer", "kilometers", "kilometre", "kilometres"}:
        value = meters / 1000.0
        suffix = "km"
    elif unit in {"ft", "foot", "feet"}:
        value = meters / 0.3048
        suffix = "ft"
    elif unit in {"mi", "mile", "miles"}:
        value = meters / 1609.344
        suffix = "mi"
    else:
        value = meters
        suffix = "m"
    text_value = f"{value:g}"
    return f"{text_value} {suffix}"
