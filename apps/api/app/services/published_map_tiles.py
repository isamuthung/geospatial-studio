"""Vector tiles for published-map layers that are too large to embed.

Any project layer can cross the threshold. The decision uses feature count and
a one-feature size sample. It does not look at plug-in names or field names.
"""

from __future__ import annotations

import re

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

EMBED_MAX_FEATURES = 5_000
EMBED_MAX_BYTES = 2 * 1024 * 1024
# One low zoom would put every polygon in a single tile. Start at the zoom
# where a neighborhood view splits them up.
POLYGON_TILE_MIN_ZOOM = 14
_KEY = re.compile(r"^[A-Za-z_][A-Za-z0-9_]{0,62}$")
_PROPERTY_CAP = 80
_property_cache: dict[str, list[tuple[str, str]]] = {}


def should_serve_as_tiles(feature_count: int, byte_estimate: int) -> bool:
    """True when embedding the layer would pass either size threshold."""
    return feature_count > EMBED_MAX_FEATURES or byte_estimate > EMBED_MAX_BYTES


def geometry_family(geom_type: str | None) -> str:
    text_value = (geom_type or "").lower()
    if "point" in text_value:
        return "point"
    if "line" in text_value:
        return "line"
    return "polygon"


def polygon_min_zoom(current: object) -> int:
    """Polygon tiles start at POLYGON_TILE_MIN_ZOOM, or higher when the overlay asks."""
    if isinstance(current, bool) or not isinstance(current, (int, float)):
        return POLYGON_TILE_MIN_ZOOM
    return max(POLYGON_TILE_MIN_ZOOM, int(current))


def tile_template(slug: str, layer_id: str) -> str:
    return f"/api/maps/{slug}/layers/{layer_id}/tiles/{{z}}/{{x}}/{{y}}.mvt"


async def layer_size_sample(
    db: AsyncSession,
    layer_id: str,
) -> tuple[int, str | None]:
    """Bytes of one stored feature, and its geometry type name. Zero when empty."""
    row = (
        await db.execute(
            text(
                """
                SELECT
                  octet_length(properties::text) + octet_length(ST_AsGeoJSON(geom)),
                  ST_GeometryType(geom)
                FROM project_layer_features
                WHERE project_layer_id = CAST(:id AS uuid)
                  AND geom IS NOT NULL
                LIMIT 1
                """
            ),
            {"id": layer_id},
        )
    ).first()
    if row is None:
        return 0, None
    return int(row[0] or 0), (str(row[1]) if row[1] else None)


def _value_kind(value: object) -> str:
    if isinstance(value, bool):
        return "bool"
    if isinstance(value, (int, float)):
        return "number"
    return "text"


async def _property_columns(db: AsyncSession, layer_id: str) -> list[tuple[str, str]]:
    cached = _property_cache.get(layer_id)
    if cached is not None:
        return cached
    row = (
        await db.execute(
            text(
                """
                SELECT properties
                FROM project_layer_features
                WHERE project_layer_id = CAST(:id AS uuid)
                LIMIT 1
                """
            ),
            {"id": layer_id},
        )
    ).first()
    props = row[0] if row is not None and isinstance(row[0], dict) else {}
    columns: list[tuple[str, str]] = []
    for key, value in props.items():
        if not isinstance(key, str) or key.startswith("__") or _KEY.fullmatch(key) is None:
            continue
        columns.append((key, _value_kind(value)))
        if len(columns) >= _PROPERTY_CAP:
            break
    _property_cache[layer_id] = columns
    return columns


def _select_list(columns: list[tuple[str, str]]) -> str:
    pieces = ["f.id::text AS __feature_id"]
    for key, kind in columns:
        if kind == "number":
            pieces.append(
                "CASE WHEN jsonb_typeof(f.properties->'{key}') = 'number' "
                "THEN (f.properties->>'{key}')::double precision END AS \"{key}\"".format(key=key)
            )
        elif kind == "bool":
            pieces.append(
                "CASE WHEN jsonb_typeof(f.properties->'{key}') = 'boolean' "
                "THEN (f.properties->>'{key}')::boolean END AS \"{key}\"".format(key=key)
            )
        else:
            pieces.append("f.properties->>'{key}' AS \"{key}\"".format(key=key))
    return ", ".join(pieces)


async def published_layer_tile(
    db: AsyncSession,
    layer_id: str,
    z: int,
    x: int,
    y: int,
) -> bytes:
    """MVT for one stored project layer. Attributes are included so cards and styles work."""
    if z < 0 or z > 22 or x < 0 or y < 0 or x >= 2**z or y >= 2**z:
        return b""
    columns = await _property_columns(db, layer_id)
    statement = text(
        f"""
        WITH env AS (
          SELECT ST_Transform(ST_TileEnvelope(:z, :x, :y), 4326) AS g
        )
        SELECT ST_AsMVT(features, 'features', 4096, 'geom')
        FROM (
          SELECT
            {_select_list(columns)},
            ST_AsMVTGeom(
              ST_Transform(
                ST_Simplify(
                  ST_ClipByBox2D(f.geom, env.g),
                  GREATEST((360.0 / power(2.0, :z)) / 256.0, 0.00000001)
                ),
                3857
              ),
              ST_TileEnvelope(:z, :x, :y),
              4096,
              64,
              true
            ) AS geom
          FROM project_layer_features f
          CROSS JOIN env
          WHERE f.project_layer_id = CAST(:lid AS uuid)
            AND f.geom && ST_Expand(env.g, (360.0 / power(2.0, :z)) / 8.0)
        ) features
        WHERE geom IS NOT NULL
        """
    )
    payload = (
        await db.execute(statement, {"z": z, "x": x, "y": y, "lid": layer_id})
    ).scalar()
    if not payload:
        return b""
    return bytes(payload)
