"""Clip catalog features to project study_area (Tier III materialize)."""

from __future__ import annotations

import asyncio
import hashlib
import json
import logging
import math
from collections import OrderedDict
from datetime import UTC, datetime
from typing import Any
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import bindparam, select, text
from sqlalchemy.exc import DBAPIError, SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncSession

from app.lifecycle_errors import (
    CATALOG_SOURCE_NOT_FOUND,
    CLIP_SQL_FAILED,
    EMPTY_CLIP,
    LAYER_NO_CATALOG_SOURCE,
    STUDY_AREA_REQUIRED,
    TIER_II_NOT_INGESTED,
    encode_layer_error,
    structured_http,
)
from app.models import CatalogSource, Project, ProjectLayer
from app.services.boundary_cut import cut_ctes
from app.services.microsoft_buildings import apply_field_plan

log = logging.getLogger(__name__)
from app.services.overlap import (
    attribute_overlap_sql,
    exists_clause,
    identify_overlap_sql,
    overlap_lead_field,
    overlap_marker_broken,
    overlap_params,
    overlap_spec_from_error,
    shape_properties,
    viewport_overlap_tile_sql,
    viewport_overview_tile_sql,
)
from app.viewport_tiles import (
    OVERVIEW_MIN_ZOOM,
    RULES,
    VIEWPORT_TILES,
    ViewportTileRule,
    attribute_preview_limit,
    draws_as_tiles,
    geometry_family,
    overview_grid_size,
    parse_viewport_tile_marker,
    viewport_tile_rule,
)

VIEWPORT_TILE_SOURCE_LAYER = "features"


async def _catalog_schema_fields(db: AsyncSession, layer: ProjectLayer) -> list[str]:
    """Field names from the catalog document when no feature row has been read."""
    source = await db.get(CatalogSource, layer.catalog_source_id)
    doc = source.document if source is not None and isinstance(source.document, dict) else {}
    raw = doc.get("fields") if isinstance(doc.get("fields"), list) else []
    names: list[str] = []
    for item in raw:
        if isinstance(item, dict):
            name = str(item.get("name") or "").strip()
        else:
            name = str(item or "").strip()
        if name and name not in names:
            names.append(name)
    return names


def attribute_preview_sql() -> str:
    """First rows for a viewport-tile layer. No ORDER BY — that would sort the source.

    The caller turns sequential scans off for this statement so Postgres uses
    ``ix_catalog_source_features_source_id`` and stops at LIMIT. A plain scan
    can read hundreds of thousands of other sources' rows before it hits this one.
    """
    return """
        SELECT id::text AS feature_id, properties
        FROM catalog_source_features
        WHERE source_id = CAST(:sid AS uuid)
        LIMIT :lim
    """


# Squares start here. From this zoom through 10, every large polygon layer
# uses one footprint. Wider than this stays blank.
SQUARE_MIN_ZOOM = 7


def outlines_from_zoom(detail: bool) -> int:
    """First zoom that draws each feature.

    Squares stay at the previous size. The finer square step is skipped, and
    the next zoom is the features. Detailed starts one zoom sooner than Fast.
    """
    return 13 if detail else 14


def clump_grid_divisor(zoom: int, detail: bool = False) -> int:
    """Steps across a tile. Same zoom and detail always share one value.

    512 is about one screen pixel. Wider zooms snap a little more so the
    union can finish, and every tile at that zoom snaps the same amount.
    """
    z = int(zoom)
    if detail:
        if z >= 12:
            return 512
        if z >= 10:
            return 256
        return 128
    if z >= 13:
        return 512
    if z >= 11:
        return 256
    return 128


def viewport_clump_tile_sql() -> str:
    """One fill for a packed tile: the real polygons, unioned.

    Neighbors closer than the snap distance become a single shape. The
    boundary is their outer edge, not a cell staircase. Nothing else is
    generated for this tile.
    """
    return """
        WITH box AS (
          SELECT ST_Envelope(study_area) AS g
          FROM projects
          WHERE id = CAST(:pid AS uuid)
        ),
        env AS (
          SELECT ST_Transform(ST_TileEnvelope(:z, :x, :y), 4326) AS g
        ),
        tol AS (
          SELECT GREATEST(
            (ST_XMax(g) - ST_XMin(g)) / CAST(:div AS float),
            0.00000001
          ) AS px
          FROM env
        ),
        clump AS (
          SELECT ST_Union(ST_ClipByBox2D(f.geom, env.g), tol.px) AS g
          FROM catalog_source_features f
          CROSS JOIN env
          CROSS JOIN box
          CROSS JOIN tol
          WHERE f.source_id = CAST(:sid AS uuid)
            AND f.geom IS NOT NULL
            AND f.geom && env.g
            AND f.geom && box.g
        )
        SELECT
          (
            SELECT ST_AsMVT(features, :layer_name, 4096, 'geom')
            FROM (
              SELECT ST_AsMVTGeom(
                ST_Transform(g, 3857),
                ST_TileEnvelope(:z, :x, :y),
                4096,
                0,
                true
              ) AS geom
              FROM clump
              WHERE g IS NOT NULL AND NOT ST_IsEmpty(g)
            ) features
            WHERE geom IS NOT NULL
          ) AS mvt,
          (
            SELECT ST_AsBinary(g)
            FROM clump
            WHERE g IS NOT NULL AND NOT ST_IsEmpty(g)
          ) AS wkb
        """


def viewport_clump_merge_sql() -> str:
    """Union four smaller clumps into this tile. The snap matches this zoom."""
    return """
        WITH env AS (
          SELECT ST_Transform(ST_TileEnvelope(:z, :x, :y), 4326) AS g
        ),
        tol AS (
          SELECT GREATEST(
            (ST_XMax(g) - ST_XMin(g)) / CAST(:div AS float),
            0.00000001
          ) AS px
          FROM env
        ),
        kids AS (
          SELECT ST_GeomFromWKB(decode(w, 'hex'), 4326) AS g
          FROM (VALUES (:w0), (:w1), (:w2), (:w3)) AS t(w)
          WHERE w IS NOT NULL AND w <> ''
        ),
        clump AS (
          SELECT ST_Union(g, tol.px) AS g
          FROM kids
          CROSS JOIN tol
        )
        SELECT
          (
            SELECT ST_AsMVT(features, :layer_name, 4096, 'geom')
            FROM (
              SELECT ST_AsMVTGeom(
                ST_Transform(g, 3857),
                ST_TileEnvelope(:z, :x, :y),
                4096,
                0,
                true
              ) AS geom
              FROM clump
              WHERE g IS NOT NULL AND NOT ST_IsEmpty(g)
            ) features
            WHERE geom IS NOT NULL
          ) AS mvt,
          (
            SELECT ST_AsBinary(g)
            FROM clump
            WHERE g IS NOT NULL AND NOT ST_IsEmpty(g)
          ) AS wkb
        """


# Smaller pieces are cached so the next zoom is already done when you move in.
# Only a few database unions run at once, so finished tiles can draw while
# the rest are still going.
_TILE_CACHE: OrderedDict[tuple, tuple[bytes, bytes | None]] = OrderedDict()
_TILE_CACHE_MAX = 480
_TILE_INFLIGHT: dict[tuple, asyncio.Task] = {}
# While a view is locked, only this zoom may use the tile slots for that layer.
_FOCUS_ZOOM: dict[str, int] = {}
# One budget for every map tile. Tile builds run on their own database pool
# (TileSessionLocal), so the request pool stays free for sheets, analysis, and
# the attribute table. A built tile is cached, so the next zoom fetches it.
from app.config import get_settings as _get_settings

_TILE_SLOTS = asyncio.Semaphore(max(2, _get_settings().tile_render_slots))
_WIDE_SLOTS = _TILE_SLOTS
# A locked zoom draws only its own tiles, several at once, so the screen fills together.
_FOCUS_SLOTS = asyncio.Semaphore(8)
_PREFETCH_LEFT = 0
_PREFETCH_CAP = 2
# Direct unions below this zoom are the small pieces. Wider tiles reuse them.
_CLUMP_LEAF_ZOOM = 13


def _cache_get(key: tuple) -> tuple[bytes, bytes | None] | None:
    hit = _TILE_CACHE.get(key)
    if hit is None:
        return None
    _TILE_CACHE.move_to_end(key)
    return hit


def _cache_put(key: tuple, mvt: bytes, wkb: bytes | None) -> None:
    _TILE_CACHE[key] = (mvt, wkb)
    _TILE_CACHE.move_to_end(key)
    while len(_TILE_CACHE) > _TILE_CACHE_MAX:
        _TILE_CACHE.popitem(last=False)


def _tile_store_key(key: tuple) -> str:
    digest = hashlib.sha1(repr(key).encode()).hexdigest()
    return f"mvt:3:{digest}"


async def _recall_tile(key: tuple) -> bytes | None:
    """A tile built earlier. Memory first, then Redis, so a zoom is a fetch."""
    hit = _cache_get(key)
    if hit is not None:
        return hit[0]
    try:
        from app.services.redis_cache import redis_cache

        raw = await redis_cache.get(_tile_store_key(key))
    except Exception:
        return None
    if not isinstance(raw, bytes):
        return None
    body = b"" if raw == b"-" else raw
    _cache_put(key, body, None)
    return body


async def _remember_tile(key: tuple, mvt: bytes) -> None:
    _cache_put(key, mvt, None)
    try:
        from app.services.redis_cache import redis_cache

        await redis_cache.setex(_tile_store_key(key), 60 * 60 * 12, mvt if mvt else b"-")
    except Exception:
        return


def _prefer_zoom(sid: str, z: int) -> None:
    """Drop tile builds for every other zoom of this layer."""
    _FOCUS_ZOOM[sid] = z
    for key, task in list(_TILE_INFLIGHT.items()):
        if len(key) < 4 or str(key[1]) != sid:
            continue
        kz = key[2]
        if isinstance(kz, int) and kz != z and not task.done():
            task.cancel()


def _clear_focus(sid: str) -> None:
    _FOCUS_ZOOM.pop(sid, None)


def _as_bytes(value: Any) -> bytes:
    if not value:
        return b""
    return bytes(value)


async def _leaf_query(sql: str, params: dict[str, Any], timeout_s: str) -> tuple[bytes, bytes | None] | None:
    from app.db import TileSessionLocal

    async with _TILE_SLOTS:
        async with TileSessionLocal() as db:
            try:
                await db.execute(text(f"SET LOCAL statement_timeout = '{timeout_s}'"))
                row = (await db.execute(text(sql), params)).one()
            except DBAPIError:
                await db.rollback()
                return None
    mvt = _as_bytes(row[0])
    wkb = bytes(row[1]) if row[1] else None
    return mvt, wkb


async def _clump_of(
    pid: str,
    sid: str,
    z: int,
    x: int,
    y: int,
    detail: bool,
) -> tuple[bytes, bytes | None]:
    """One packed fill, built from four smaller fills when the tile is wide."""
    div = clump_grid_divisor(z, detail)
    key = ("clump", sid, z, x, y, div)
    hit = _cache_get(key)
    if hit is not None:
        return hit

    async def build() -> tuple[bytes, bytes | None]:
        again = _cache_get(key)
        if again is not None:
            return again
        if z >= _CLUMP_LEAF_ZOOM:
            got = await _leaf_query(
                viewport_clump_tile_sql(),
                {
                    "pid": pid,
                    "sid": sid,
                    "z": z,
                    "x": x,
                    "y": y,
                    "div": div,
                    "layer_name": VIEWPORT_TILE_SOURCE_LAYER,
                },
                "8s",
            )
        else:
            kids = await asyncio.gather(
                *[
                    _clump_of(pid, sid, z + 1, x * 2 + dx, y * 2 + dy, detail)
                    for dx in (0, 1)
                    for dy in (0, 1)
                ]
            )
            hexes = [(kid[1].hex() if kid[1] else "") for kid in kids]
            if not any(hexes):
                got = (b"", None)
            else:
                got = await _leaf_query(
                    viewport_clump_merge_sql(),
                    {
                        "z": z,
                        "x": x,
                        "y": y,
                        "div": div,
                        "layer_name": VIEWPORT_TILE_SOURCE_LAYER,
                        "w0": hexes[0],
                        "w1": hexes[1],
                        "w2": hexes[2],
                        "w3": hexes[3],
                    },
                    "4s",
                )
        if got is None:
            return b"", None
        _cache_put(key, got[0], got[1])
        return got

    task = _TILE_INFLIGHT.get(key)
    if task is None:
        task = asyncio.create_task(build())
        _TILE_INFLIGHT[key] = task
        task.add_done_callback(lambda _t, k=key: _TILE_INFLIGHT.pop(k, None))
    return await asyncio.shield(task)


async def _full_tile(
    pid: str,
    sid: str,
    z: int,
    x: int,
    y: int,
    attr_sql: str = "",
    attr_params: dict | None = None,
    extra_sql: str = "",
) -> bytes:
    from app.services.derive_filter import filter_salt

    salt = filter_salt(f"{attr_sql}|{extra_sql}", attr_params or {})
    key = ("full2", sid, z, x, y, salt) if salt else ("full2", sid, z, x, y)
    remembered = await _recall_tile(key)
    if remembered is not None:
        return remembered

    task = _TILE_INFLIGHT.get(key)
    if task is None:
        async def run() -> tuple[bytes, bytes | None]:
            from app.db import TileSessionLocal

            try:
                async with _TILE_SLOTS:
                    async with TileSessionLocal() as db:
                        try:
                            await db.execute(text("SET LOCAL statement_timeout = '12s'"))
                            await db.execute(text("SET LOCAL enable_seqscan = off"))
                            payload = await db.scalar(
                                text(viewport_tile_sql(attr_sql, extra_sql)),
                                {
                                    "pid": pid,
                                    "sid": sid,
                                    "z": z,
                                    "x": x,
                                    "y": y,
                                    "layer_name": VIEWPORT_TILE_SOURCE_LAYER,
                                    **(attr_params or {}),
                                },
                            )
                        except SQLAlchemyError:
                            await db.rollback()
                            return b"", None
            except SQLAlchemyError:
                return b"", None
            mvt = _as_bytes(payload)
            await _remember_tile(key, mvt)
            return mvt, None

        task = asyncio.create_task(run())
        _TILE_INFLIGHT[key] = task
        task.add_done_callback(lambda _t, k=key: _TILE_INFLIGHT.pop(k, None))
    try:
        mvt, _wkb = await asyncio.shield(task)
    except SQLAlchemyError:
        return b""
    return mvt


def mvt_attribute(attr: str | None) -> tuple[str, str]:
    """A validated class field, as a SELECT expression and as its output name.

    Tile features otherwise carry only geometry, so a categorical style has
    nothing to match and every feature falls back to the plain fill.
    """
    import re

    name = (attr or "").strip()
    if not re.fullmatch(r"[A-Za-z_][A-Za-z0-9_]{0,63}", name):
        return "", ""
    return f"(f.properties->>'{name}') AS \"{name}\"", f"\"{name}\""


def viewport_focus_tile_sql(
    attr_sql: str = "", extra_sql: str = "", column: str = ""
) -> str:
    """Parcel shapes for one locked tile. Clipped to the tile, not redrawn as squares.

    The search box is a little larger than the tile so a shape that crosses
    the edge is still in this tile. Other zooms are not built from here.
    """
    return f"""
        WITH env AS (
          SELECT ST_Transform(ST_TileEnvelope(:z, :x, :y), 4326) AS g
        ),
        box AS (
          SELECT ST_Envelope(study_area) AS g
          FROM projects
          WHERE id = CAST(:pid AS uuid)
        )
        SELECT ST_AsMVT(features, :layer_name, 4096, 'geom')
        FROM (
          SELECT
            f.id::text AS __feature_id,
            {column + "," if column else ""}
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
            256,
            true
          ) AS geom
          FROM catalog_source_features f
          CROSS JOIN env
          CROSS JOIN box
          WHERE f.source_id = CAST(:sid AS uuid)
            AND f.geom IS NOT NULL
            AND f.geom && ST_Expand(env.g, (360.0 / power(2.0, :z)) / 8.0)
            AND f.geom && box.g
            {("AND (" + attr_sql + ")") if attr_sql else ""}
            {extra_sql}
        ) features
        WHERE geom IS NOT NULL
        """


def _kick_finer_tiles(
    pid: str,
    sid: str,
    z: int,
    x: int,
    y: int,
    detail: bool,
    attr_sql: str = "",
    attr_params: dict | None = None,
    extra_sql: str = "",
) -> None:
    """Warm the next zoom and the tiles beside this one, so a pan is not a coarser tile."""
    global _PREFETCH_LEFT
    from app.services.derive_filter import filter_salt

    salt = filter_salt(f"{attr_sql}|{extra_sql}", attr_params or {})
    if _FOCUS_ZOOM.get(sid) is not None:
        return

    async def one(nz: int, cx: int, cy: int, outlines: bool) -> None:
        global _PREFETCH_LEFT
        try:
            if outlines:
                await _full_tile(pid, sid, nz, cx, cy, attr_sql, attr_params, extra_sql)
            else:
                await _wide_tile(pid, sid, nz, cx, cy, attr_sql, attr_params, extra_sql)
        except Exception:
            return
        finally:
            _PREFETCH_LEFT -= 1

    def schedule(nz: int, cx: int, cy: int) -> None:
        global _PREFETCH_LEFT
        if (
            _PREFETCH_LEFT >= _PREFETCH_CAP
            or _TILE_SLOTS.locked()
            or nz > 16
            or cx < 0
            or cy < 0
        ):
            return
        outlines = nz >= outlines_from_zoom(detail)
        if outlines:
            kind = ("full2", sid, nz, cx, cy, salt) if salt else ("full2", sid, nz, cx, cy)
        else:
            kind = (
                ("sq-fp", sid, nz, cx, cy)
                if not salt and uses_fine_squares(nz)
                else ("sq4", sid, nz, cx, cy, wide_grid(nz), salt)
                if salt
                else ("sq4", sid, nz, cx, cy, wide_grid(nz))
            )
        if kind in _TILE_CACHE or kind in _TILE_INFLIGHT:
            return
        _PREFETCH_LEFT += 1
        asyncio.create_task(one(nz, cx, cy, outlines))

    if z >= outlines_from_zoom(detail):
        for dx, dy in (
            (-1, -1), (-1, 0), (-1, 1),
            (0, -1), (0, 1),
            (1, -1), (1, 0), (1, 1),
        ):
            schedule(z, x + dx, y + dy)
    nz = z + 1
    for dx in (0, 1):
        for dy in (0, 1):
            schedule(nz, x * 2 + dx, y * 2 + dy)


def wide_grid(zoom: int) -> int:
    """Squares across a zoomed-out tile.

    Every square zoom uses the same 12-across grid. A finer grid at the
    middle zooms was finishing empty. The next zoom draws each feature.
    """
    del zoom
    return 12


# Through this zoom, large polygon layers draw the same fine footprint as the
# Microsoft Buildings overview: cells along the long side of the dataset, not
# twelve squares across a tile. Closer than this, one tile is already that small.
_FINE_SQUARE_MAX_ZOOM = 10
_FINE_CELL_COUNT = 96
_FINE_CELLS_CACHE: dict[str, list[tuple[float, float, float, float]]] = {}
_FINE_CELLS_TASKS: dict[str, asyncio.Task] = {}


def uses_fine_squares(zoom: int) -> bool:
    """True when a square tile should use the dataset footprint, not a 12-grid."""
    return SQUARE_MIN_ZOOM <= zoom <= _FINE_SQUARE_MAX_ZOOM


def _tile_lonlat(z: int, x: int, y: int) -> tuple[float, float, float, float]:
    """West, south, east, north of one web-mercator tile, in degrees."""
    n = float(2 ** z)
    west = x / n * 360.0 - 180.0
    east = (x + 1) / n * 360.0 - 180.0

    def lat(row: float) -> float:
        merc = math.pi * (1.0 - 2.0 * row / n)
        return math.degrees(math.atan(math.sinh(merc)))

    return west, lat(float(y + 1)), east, lat(float(y))


def _fine_cells_sql(relation: str, where: str) -> str:
    """Occupied cells across the whole dataset.

    One pass snaps each feature's box to a single cell. Expanding every
    polygon across every cell it touches does not finish on a large copy,
    and the map then has nothing to draw. Fast mode keeps this coarser cell.
    """
    return f"""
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
          LEAST(
            g.nx - 1,
            GREATEST(0, FLOOR((ST_XMin(f.geom) - g.x0) / (g.w / g.nx))::int)
          ) AS ix,
          LEAST(
            g.ny - 1,
            GREATEST(0, FLOOR((ST_YMin(f.geom) - g.y0) / (g.h / g.ny))::int)
          ) AS iy,
          g.x0 AS x0,
          g.y0 AS y0,
          g.w / g.nx AS dx,
          g.h / g.ny AS dy
        FROM {relation} f
        CROSS JOIN grid g
        WHERE {where} AND f.geom IS NOT NULL
        """


async def _build_fine_cells(kind: str, ident: str) -> list[tuple[float, float, float, float]]:
    if kind == "stored":
        relation = "project_layer_features"
        where = "f.project_layer_id = CAST(:lid AS uuid)"
        params: dict[str, Any] = {"lid": ident, "n": _FINE_CELL_COUNT}
    else:
        relation = "catalog_source_features"
        where = "f.source_id = CAST(:sid AS uuid)"
        params = {"sid": ident, "n": _FINE_CELL_COUNT}
    from app.db import SessionLocal

    async with SessionLocal() as db:
        await db.execute(text("SET LOCAL statement_timeout = '45s'"))
        records = (
            await db.execute(text(_fine_cells_sql(relation, where)), params)
        ).all()
    cells: list[tuple[float, float, float, float]] = []
    for ix, iy, x0, y0, dx, dy in records:
        west = float(x0) + int(ix) * float(dx)
        south = float(y0) + int(iy) * float(dy)
        cells.append((west, south, west + float(dx), south + float(dy)))
    log.info("fine squares %s %s: %s cells", kind, ident, len(cells))
    return cells


async def _fine_cells(
    kind: str, ident: str
) -> list[tuple[float, float, float, float]] | None:
    """Squares for this dataset, built once and shared by every tile.

    None means the picture could not be built. Callers draw the coarser
    twelve-across squares so the map still shows where the features are.
    """
    key = f"{kind}:{ident}"
    cached = _FINE_CELLS_CACHE.get(key)
    if cached is not None:
        return cached
    task = _FINE_CELLS_TASKS.get(key)
    if task is None:
        task = asyncio.create_task(_build_fine_cells(kind, ident))
        _FINE_CELLS_TASKS[key] = task

        def _done(finished: asyncio.Task, cache_key: str = key) -> None:
            _FINE_CELLS_TASKS.pop(cache_key, None)
            if finished.cancelled():
                return
            try:
                _FINE_CELLS_CACHE[cache_key] = finished.result()
            except Exception:
                return

        task.add_done_callback(_done)
    try:
        return await asyncio.shield(task)
    except asyncio.CancelledError:
        return None
    except SQLAlchemyError as exc:
        log.warning("fine squares unavailable for %s %s: %s", kind, ident, exc)
        return None


async def _cell_tile(
    key: tuple,
    z: int,
    x: int,
    y: int,
    cells: list[tuple[float, float, float, float]],
) -> bytes:
    """One map tile cut from the dataset footprint."""
    remembered = await _recall_tile(key)
    if remembered is not None:
        return remembered
    task = _TILE_INFLIGHT.get(key)
    if task is None:
        async def run() -> bytes:
            west, south, east, north = _tile_lonlat(z, x, y)
            hits = [
                {"w": cell_west, "s": cell_south, "e": cell_east, "n": cell_north}
                for cell_west, cell_south, cell_east, cell_north in cells
                if cell_east >= west
                and cell_west <= east
                and cell_north >= south
                and cell_south <= north
            ]
            if not hits:
                await _remember_tile(key, b"")
                return b""
            from app.db import SessionLocal

            try:
                async with SessionLocal() as db:
                    await db.execute(text("SET LOCAL statement_timeout = '8s'"))
                    payload = await db.scalar(
                            text(
                                """
                                SELECT ST_AsMVT(features, :layer_name, 4096, 'geom')
                                FROM (
                                  SELECT ST_AsMVTGeom(
                                    ST_Transform(
                                      ST_MakeEnvelope(c.w, c.s, c.e, c.n, 4326),
                                      3857
                                    ),
                                    ST_TileEnvelope(:z, :x, :y),
                                    4096,
                                    64,
                                    true
                                  ) AS geom
                                  FROM jsonb_to_recordset(CAST(:cells AS jsonb))
                                    AS c(w float8, s float8, e float8, n float8)
                                ) features
                                WHERE geom IS NOT NULL
                                """
                            ),
                            {
                                "z": z,
                                "x": x,
                                "y": y,
                                "layer_name": VIEWPORT_TILE_SOURCE_LAYER,
                                "cells": json.dumps(hits),
                            },
                        )
            except SQLAlchemyError:
                return b""
            mvt = _as_bytes(payload)
            if mvt:
                await _remember_tile(key, mvt)
            return mvt

        task = asyncio.create_task(run())
        _TILE_INFLIGHT[key] = task
        task.add_done_callback(lambda _t, k=key: _TILE_INFLIGHT.pop(k, None))
    try:
        return await asyncio.shield(task)
    except (SQLAlchemyError, asyncio.CancelledError):
        return b""


def viewport_coverage_tile_sql(
    attr_sql: str = "",
    extra_sql: str = "",
    *,
    require_feature: bool = True,
) -> str:
    """Squares for a zoomed-out tile, cut to the study-area outline.

    The envelope only rejects cells that cannot meet the boundary. A cell
    that crosses the outline is cut to that outline. Each square still stops
    at the first feature whose box meets it.
    """
    return f"""
        WITH sa AS MATERIALIZED (
          SELECT
            ST_MakeValid(study_area) AS g,
            ST_Envelope(study_area) AS box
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
            (ST_XMax(g) - ST_XMin(g)) / CAST(:div AS float) AS dx,
            (ST_YMax(g) - ST_YMin(g)) / CAST(:div AS float) AS dy
          FROM env
        ),
        cells AS (
          SELECT
            ST_SetSRID(ST_MakeEnvelope(
              d.x0 + ix * d.dx,
              d.y0 + iy * d.dy,
              d.x0 + (ix + 1) * d.dx,
              d.y0 + (iy + 1) * d.dy
            ), 4326) AS g
          FROM dims d
          CROSS JOIN generate_series(0, CAST(:div AS int) - 1) AS ix
          CROSS JOIN generate_series(0, CAST(:div AS int) - 1) AS iy
        ),
        hit AS (
          SELECT ST_Intersection(c.g, sa.g) AS g
          FROM cells c
          CROSS JOIN sa
          WHERE c.g && sa.box
            AND ST_Intersects(c.g, sa.g)
            {"""AND CAST(:sid AS uuid) IS NOT NULL""" if not require_feature else f'''
            AND EXISTS (
              SELECT 1
              FROM catalog_source_features f
              WHERE f.geom && ST_Expand(c.g, (360.0 / power(2.0, :z)) / 24.0)
                AND f.source_id = CAST(:sid AS uuid)
                AND f.geom && sa.box
                AND f.geom && sa.g
                {("AND (" + attr_sql + ")") if attr_sql else ""}
                {extra_sql}
              LIMIT 1
            )
            '''}
        )
        SELECT ST_AsMVT(features, :layer_name, 4096, 'geom')
        FROM (
          SELECT ST_AsMVTGeom(
            ST_Transform(g, 3857),
            ST_TileEnvelope(:z, :x, :y),
            4096,
            128,
            true
          ) AS geom
          FROM hit
        ) features
        WHERE geom IS NOT NULL
        """


def _catalog_square_sql() -> str:
    """One pass of parcel boxes snapped to the square grid. Used below the close zoom."""
    return """
        WITH env AS (
          SELECT ST_Transform(ST_TileEnvelope(:z, :x, :y), 4326) AS g
        ),
        dims AS (
          SELECT
            ST_XMin(g) AS x0,
            ST_YMin(g) AS y0,
            (ST_XMax(g) - ST_XMin(g)) / CAST(:div AS float) AS dx,
            (ST_YMax(g) - ST_YMin(g)) / CAST(:div AS float) AS dy
          FROM env
        ),
        occ AS (
          SELECT DISTINCT
            LEAST(
              CAST(:div AS int) - 1,
              GREATEST(0, FLOOR((ST_XMin(f.geom) - d.x0) / d.dx)::int)
            ) AS ix,
            LEAST(
              CAST(:div AS int) - 1,
              GREATEST(0, FLOOR((ST_YMin(f.geom) - d.y0) / d.dy)::int)
            ) AS iy
          FROM catalog_source_features f
          CROSS JOIN dims d
          CROSS JOIN env
          WHERE f.source_id = CAST(:sid AS uuid)
            AND f.geom && env.g
        )
        SELECT ST_AsMVT(features, :layer_name, 4096, 'geom')
        FROM (
          SELECT ST_AsMVTGeom(
            ST_Transform(
              ST_SetSRID(ST_MakeEnvelope(
                d.x0 + o.ix * d.dx,
                d.y0 + o.iy * d.dy,
                d.x0 + (o.ix + 1) * d.dx,
                d.y0 + (o.iy + 1) * d.dy
              ), 4326),
              3857
            ),
            ST_TileEnvelope(:z, :x, :y),
            4096,
            64,
            true
          ) AS geom
          FROM occ o
          CROSS JOIN dims d
        ) features
        WHERE geom IS NOT NULL
        """


async def _wide_tile(
    pid: str,
    sid: str,
    z: int,
    x: int,
    y: int,
    attr_sql: str = "",
    attr_params: dict | None = None,
    extra_sql: str = "",
    squares: bool = False,
) -> bytes:
    """One simplified polygon for this zoom. A short query on its own slots.

    The packed real-edge tiles do not use this path and do not wait on it.
    """
    if z < SQUARE_MIN_ZOOM:
        return b""
    # Zoom 7 through 10 is the dataset footprint for every unfiltered polygon
    # layer, whether the rows live in the catalog or in a saved copy. A filter
    # stays on the twelve-across grid. A footprint that is not ready yet does
    # too, so the tile is not left blank.
    if uses_fine_squares(z) and not attr_sql and not extra_sql:
        cells = await _fine_cells("catalog", sid)
        if cells:
            return await _cell_tile(("sq-fp", sid, z, x, y), z, x, y, cells)
    div = wide_grid(z)
    from app.services.derive_filter import filter_salt

    salt = filter_salt(f"{attr_sql}|{extra_sql}", attr_params or {})
    # Only a filter, or a dataset with no footprint, still uses the older grid.
    # Zoom 7 of that fallback is the study-area picture.
    footprint = z <= 7 and not squares and not attr_sql and not extra_sql
    # Middle zooms (about 8 through 13) use one index pass, not a cell-by-cell scan.
    fast_squares = not footprint and not attr_sql and not extra_sql
    key = (
        ("sq-foot", sid, z, x, y, div, salt)
        if footprint and salt
        else ("sq-foot", sid, z, x, y, div)
        if footprint
        else ("sq4", sid, z, x, y, div, salt)
        if salt
        else ("sq4", sid, z, x, y, div)
    )
    coverage_sql = (
        _catalog_square_sql()
        if fast_squares
        else viewport_coverage_tile_sql(
            attr_sql, extra_sql, require_feature=not footprint
        )
    )
    remembered = await _recall_tile(key)
    if remembered is not None:
        return remembered

    task = _TILE_INFLIGHT.get(key)
    if task is None:
        async def run() -> tuple[bytes, bytes | None] | None:
            from app.db import TileSessionLocal

            try:
                async with _WIDE_SLOTS:
                    async with TileSessionLocal() as db:
                        try:
                            await db.execute(
                                text(
                                    "SET LOCAL statement_timeout = '6s'"
                                    if fast_squares
                                    else "SET LOCAL statement_timeout = '20s'"
                                )
                            )
                            await db.execute(text("SET LOCAL enable_seqscan = off"))
                            payload = await db.scalar(
                                text(coverage_sql),
                                {
                                    "pid": pid,
                                    "sid": sid,
                                    "z": z,
                                    "x": x,
                                    "y": y,
                                    "div": div,
                                    "layer_name": VIEWPORT_TILE_SOURCE_LAYER,
                                    **(attr_params or {}),
                                },
                            )
                        except SQLAlchemyError:
                            await db.rollback()
                            if not fast_squares:
                                return b"", None
                            try:
                                payload = await db.scalar(
                                    text(
                                        viewport_coverage_tile_sql(
                                            require_feature=False
                                        )
                                    ),
                                    {
                                        "pid": pid,
                                        "sid": sid,
                                        "z": z,
                                        "x": x,
                                        "y": y,
                                        "div": div,
                                        "layer_name": VIEWPORT_TILE_SOURCE_LAYER,
                                    },
                                )
                            except SQLAlchemyError:
                                await db.rollback()
                                return None
            except SQLAlchemyError:
                return None
            mvt = _as_bytes(payload)
            await _remember_tile(key, mvt)
            return mvt, None

        task = asyncio.create_task(run())
        _TILE_INFLIGHT[key] = task
        task.add_done_callback(lambda _t, k=key: _TILE_INFLIGHT.pop(k, None))
    try:
        done = await asyncio.shield(task)
    except SQLAlchemyError:
        return b""
    if not done:
        return b""
    mvt, _wkb = done
    return mvt


async def _focus_tile(
    pid: str,
    sid: str,
    z: int,
    x: int,
    y: int,
    attr_sql: str = "",
    attr_params: dict | None = None,
    extra_sql: str = "",
    column: str = "",
) -> bytes:
    """Parcels for the locked zoom only. Older zooms are cancelled."""
    from app.services.derive_filter import filter_salt

    _prefer_zoom(sid, z)
    salt = filter_salt(f"{attr_sql}|{extra_sql}", attr_params or {})
    key = ("focus3", sid, z, x, y, salt, column)
    remembered = await _recall_tile(key)
    if remembered is not None:
        return remembered

    task = _TILE_INFLIGHT.get(key)
    if task is None:
        async def run() -> bytes:
            if _FOCUS_ZOOM.get(sid) != z:
                return b""
            from app.db import TileSessionLocal

            try:
                async with _FOCUS_SLOTS:
                    if _FOCUS_ZOOM.get(sid) != z:
                        return b""
                    async with TileSessionLocal() as db:
                        try:
                            await db.execute(text("SET LOCAL statement_timeout = '12s'"))
                            await db.execute(text("SET LOCAL enable_seqscan = off"))
                            payload = await db.scalar(
                                text(viewport_focus_tile_sql(attr_sql, extra_sql, column)),
                                {
                                    "pid": pid,
                                    "sid": sid,
                                    "z": z,
                                    "x": x,
                                    "y": y,
                                    "layer_name": VIEWPORT_TILE_SOURCE_LAYER,
                                    **(attr_params or {}),
                                },
                            )
                        except SQLAlchemyError:
                            await db.rollback()
                            return b""
            except SQLAlchemyError:
                return b""
            if _FOCUS_ZOOM.get(sid) != z:
                return b""
            mvt = _as_bytes(payload)
            if mvt:
                await _remember_tile(key, mvt)
            return mvt

        task = asyncio.create_task(run())
        _TILE_INFLIGHT[key] = task
        task.add_done_callback(lambda _t, k=key: _TILE_INFLIGHT.pop(k, None))
    try:
        return await asyncio.shield(task)
    except (SQLAlchemyError, asyncio.CancelledError):
        return b""


def _stored_square_sql() -> str:
    """Large squares for a saved overlap, from the parcels already on that layer.

    One pass over the features in the tile. No per-cell boundary test, so the
    zoomed-out picture shows up instead of coming back empty.
    """
    return """
        WITH env AS (
          SELECT ST_Transform(ST_TileEnvelope(:z, :x, :y), 4326) AS g
        ),
        dims AS (
          SELECT
            ST_XMin(g) AS x0,
            ST_YMin(g) AS y0,
            (ST_XMax(g) - ST_XMin(g)) / CAST(:div AS float) AS dx,
            (ST_YMax(g) - ST_YMin(g)) / CAST(:div AS float) AS dy
          FROM env
        ),
        occ AS (
          SELECT DISTINCT
            LEAST(
              CAST(:div AS int) - 1,
              GREATEST(0, FLOOR((ST_XMin(f.geom) - d.x0) / d.dx)::int)
            ) AS ix,
            LEAST(
              CAST(:div AS int) - 1,
              GREATEST(0, FLOOR((ST_YMin(f.geom) - d.y0) / d.dy)::int)
            ) AS iy
          FROM project_layer_features f
          CROSS JOIN dims d
          CROSS JOIN env
          WHERE f.project_layer_id = CAST(:lid AS uuid)
            AND f.geom && env.g
        )
        SELECT ST_AsMVT(features, :layer_name, 4096, 'geom')
        FROM (
          SELECT ST_AsMVTGeom(
            ST_Transform(
              ST_SetSRID(ST_MakeEnvelope(
                d.x0 + o.ix * d.dx,
                d.y0 + o.iy * d.dy,
                d.x0 + (o.ix + 1) * d.dx,
                d.y0 + (o.iy + 1) * d.dy
              ), 4326),
              3857
            ),
            ST_TileEnvelope(:z, :x, :y),
            4096,
            64,
            true
          ) AS geom
          FROM occ o
          CROSS JOIN dims d
        ) features
        WHERE geom IS NOT NULL
        """


def _stored_focus_sql(column: str = "") -> str:
    """Parcel outlines for one tile, from the overlap rows already saved."""
    return f"""
        WITH env AS (
          SELECT ST_Transform(ST_TileEnvelope(:z, :x, :y), 4326) AS g
        )
        SELECT ST_AsMVT(features, :layer_name, 4096, 'geom')
        FROM (
          SELECT
            f.id::text AS __feature_id,
            {column + "," if column else ""}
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
              256,
              true
            ) AS geom
          FROM project_layer_features f
          CROSS JOIN env
          WHERE f.project_layer_id = CAST(:lid AS uuid)
            AND f.geom && ST_Expand(env.g, (360.0 / power(2.0, :z)) / 8.0)
        ) features
        WHERE geom IS NOT NULL
        """


async def _stored_polygon_tile(
    pid: str,
    lid: str,
    z: int,
    x: int,
    y: int,
    detail: bool,
    focus: bool,
    squares: bool = False,
    column: str = "",
) -> bytes:
    """Draw a saved overlap from its own rows. Do not rescan the parent catalog."""
    # The services maps keep the square grid when zoomed in. The workspace
    # switches to each parcel at the outline zoom.
    outlines = (not squares) and (focus or z >= outlines_from_zoom(detail))
    if not outlines and z < SQUARE_MIN_ZOOM:
        return b""
    if not outlines and uses_fine_squares(z):
        cells = await _fine_cells("stored", lid)
        if cells:
            return await _cell_tile(("ov-fp", lid, z, x, y), z, x, y, cells)
    if outlines:
        _prefer_zoom(lid, z)
    key = ("ov-focus3", lid, z, x, y, column) if outlines else ("ov-sq2", lid, z, x, y, wide_grid(z))
    remembered = await _recall_tile(key)
    if remembered is not None:
        return remembered
    task = _TILE_INFLIGHT.get(key)
    if task is None:
        async def run() -> bytes:
            if outlines and _FOCUS_ZOOM.get(lid) != z:
                return b""
            from app.db import TileSessionLocal

            slots = _FOCUS_SLOTS if outlines else _TILE_SLOTS
            try:
                async with slots:
                    if outlines and _FOCUS_ZOOM.get(lid) != z:
                        return b""
                    async with TileSessionLocal() as db:
                        try:
                            await db.execute(text("SET LOCAL statement_timeout = '8s'"))
                            await db.execute(text("SET LOCAL enable_seqscan = off"))
                            payload = await db.scalar(
                                text(_stored_focus_sql(column) if outlines else _stored_square_sql()),
                                {
                                    "pid": pid,
                                    "lid": lid,
                                    "z": z,
                                    "x": x,
                                    "y": y,
                                    "div": wide_grid(z),
                                    "layer_name": VIEWPORT_TILE_SOURCE_LAYER,
                                },
                            )
                        except SQLAlchemyError:
                            await db.rollback()
                            return b""
            except SQLAlchemyError:
                return b""
            mvt = _as_bytes(payload)
            if mvt:
                await _remember_tile(key, mvt)
            return mvt

        task = asyncio.create_task(run())
        _TILE_INFLIGHT[key] = task
        task.add_done_callback(lambda _t, k=key: _TILE_INFLIGHT.pop(k, None))
    try:
        return await asyncio.shield(task)
    except (SQLAlchemyError, asyncio.CancelledError):
        return b""


async def cached_polygon_tile(
    pid: str,
    sid: str,
    z: int,
    x: int,
    y: int,
    detail: bool,
    attr_sql: str = "",
    attr_params: dict | None = None,
    extra_sql: str = "",
    focus: bool = False,
    squares: bool = False,
    column: str = "",
) -> bytes:
    """Squares while browsing. A locked zoom draws parcels and drops other zooms."""
    if focus and not squares:
        return await _focus_tile(
            pid, sid, z, x, y, attr_sql, attr_params, extra_sql, column
        )
    _clear_focus(sid)
    # The services preview keeps squares at the close zooms, where the workspace
    # map has already switched to each parcel.
    if squares or z < outlines_from_zoom(detail):
        return await _wide_tile(
            pid, sid, z, x, y, attr_sql, attr_params, extra_sql, squares=squares
        )
    body = await _full_tile(pid, sid, z, x, y, attr_sql, attr_params, extra_sql)
    _kick_finer_tiles(pid, sid, z, x, y, detail, attr_sql, attr_params, extra_sql)
    return body


# Zoomed-out map uses the simplified project copy. From this zoom up, tiles
# are the original catalog vertices.
SOURCE_DETAIL_ZOOM = 11


def catalog_detail_tile_sql(attr_sql: str = "") -> str:
    """Full-resolution catalog polygons for one tile. No simplify."""
    return f"""
        WITH env AS (
          SELECT ST_Transform(ST_TileEnvelope(:z, :x, :y), 4326) AS g
        ),
        box AS (
          SELECT ST_Envelope(study_area) AS g
          FROM projects
          WHERE id = CAST(:pid AS uuid)
        )
        SELECT ST_AsMVT(features, :layer_name, 4096, 'geom')
        FROM (
          SELECT ST_AsMVTGeom(
            ST_Transform(ST_ClipByBox2D(f.geom, env.g), 3857),
            ST_TileEnvelope(:z, :x, :y),
            4096,
            64,
            true
          ) AS geom
          FROM catalog_source_features f
          CROSS JOIN env
          CROSS JOIN box
          WHERE f.source_id = CAST(:sid AS uuid)
            AND f.geom IS NOT NULL
            AND f.geom && env.g
            AND f.geom && box.g
            {("AND (" + attr_sql + ")") if attr_sql else ""}
        ) features
        WHERE geom IS NOT NULL
        """


def viewport_tile_sql(
    attr_sql: str = "", extra_sql: str = "", column: str = "", alias: str = ""
) -> str:
    """One tile of features cut to the study-area polygon.

    The index still uses the envelope. The drawn shape is the intersection,
    so a polygon that crosses the boundary is cut and keeps its fields.
    """
    return f"""
        WITH sa AS (
          SELECT
            ST_MakeValid(study_area) AS g,
            ST_Envelope(study_area) AS box
          FROM projects
          WHERE id = CAST(:pid AS uuid)
        ),
        env AS (
          SELECT ST_Transform(ST_TileEnvelope(:z, :x, :y), 4326) AS g
        ),
        cut AS (
          SELECT
            {column + "," if column else ""}
            CASE
              WHEN ST_Dimension(f.geom) = 0 THEN ST_Intersection(f.geom, sa.g)
              ELSE ST_CollectionExtract(
                ST_MakeValid(ST_Intersection(f.geom, sa.g)),
                (ST_Dimension(f.geom) + 1)::int
              )
            END AS g
          FROM catalog_source_features f
          CROSS JOIN sa
          CROSS JOIN env
          WHERE f.source_id = CAST(:sid AS uuid)
            AND f.geom IS NOT NULL
            AND f.geom && ST_Expand(env.g, (360.0 / power(2.0, :z)) / 8.0)
            AND f.geom && sa.box
            AND f.geom && sa.g
            {("AND (" + attr_sql + ")") if attr_sql else ""}
            {extra_sql}
        )
        SELECT ST_AsMVT(features, :layer_name, 4096, 'geom')
        FROM (
          SELECT {alias + "," if alias else ""} ST_AsMVTGeom(
            ST_Transform(
              ST_SimplifyPreserveTopology(
                cut.g,
                (360.0 / power(2.0, :z)) / 4096.0
              ),
              3857
            ),
            ST_TileEnvelope(:z, :x, :y),
            4096,
            256,
            true
          ) AS geom
          FROM cut
          WHERE cut.g IS NOT NULL
            AND NOT ST_IsEmpty(cut.g)
        ) features
        WHERE geom IS NOT NULL
        """


def viewport_identify_sql(attr_sql: str = "") -> str:
    """The smallest feature under the click, cut to the study area, with its fields."""
    return f"""
        WITH sa AS (
          SELECT ST_MakeValid(study_area) AS g
          FROM projects
          WHERE id = CAST(:pid AS uuid)
        ),
        hit AS (
          SELECT id::text AS feature_id, properties, geom
          FROM catalog_source_features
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
            {("AND (" + attr_sql + ")") if attr_sql else ""}
          ORDER BY ST_Area(geom::geography) ASC NULLS LAST
          LIMIT 1
        )
        SELECT
          hit.feature_id,
          hit.properties,
          ST_AsGeoJSON(
            CASE
              WHEN ST_Dimension(hit.geom) = 0 THEN ST_Intersection(hit.geom, sa.g)
              ELSE ST_CollectionExtract(
                ST_MakeValid(ST_Intersection(hit.geom, sa.g)),
                (ST_Dimension(hit.geom) + 1)::int
              )
            END
          )::json AS geometry
        FROM hit
        CROSS JOIN sa
    """


def _point_clip_sql() -> str:
    """Points inside the exact boundary.

    A simplified outline dropped points near the edge, so the project counted
    fewer than its own exports. PostGIS prepares the one materialized boundary,
    which keeps nationwide points fast without thinning it.
    """
    return """
        WITH sa AS MATERIALIZED (
          SELECT
            ST_MakeValid(study_area) AS g,
            ST_Expand(ST_Envelope(study_area), 0.02) AS box
          FROM projects
          WHERE id = CAST(:pid AS uuid)
        )
        INSERT INTO project_layer_features (id, project_layer_id, properties, geom)
        SELECT
          gen_random_uuid(),
          CAST(:lid AS uuid),
          COALESCE(f.properties, '{}'::jsonb),
          f.geom
        FROM catalog_source_features f
        CROSS JOIN sa
        WHERE f.source_id = CAST(:sid AS uuid)
          AND f.geom IS NOT NULL
          AND f.geom && sa.box
          AND ST_Intersects(f.geom, sa.g)
        """


_STUDY_AREA_CTE = """
        sa AS MATERIALIZED (
          SELECT ST_MakeValid(study_area) AS g
          FROM projects
          WHERE id = CAST(:pid AS uuid)
        )
"""
_CATALOG_IN_STUDY_AREA = """
        SELECT f.id, f.properties, f.geom
        FROM catalog_source_features f
        CROSS JOIN sa
        WHERE f.source_id = CAST(:sid AS uuid)
          AND f.geom IS NOT NULL
          AND f.geom && sa.g
"""


def _shape_clip_sql() -> str:
    """Lines and polygons cut to the exact boundary.

    Stored shapes keep their vertices: lengths and areas are measured on them,
    and the map thins its own copy.
    """
    return f"""
        WITH {_STUDY_AREA_CTE},
        {cut_ctes(_CATALOG_IN_STUDY_AREA)}
        INSERT INTO project_layer_features (id, project_layer_id, properties, geom)
        SELECT
          gen_random_uuid(),
          CAST(:lid AS uuid),
          COALESCE(cut.properties, '{{}}'::jsonb),
          cut.g
        FROM cut
        WHERE cut.g IS NOT NULL
          AND NOT ST_IsEmpty(cut.g)
        """


async def _source_is_points(db: AsyncSession, source_id: UUID) -> bool:
    row = (
        await db.execute(
            text(
                """
                SELECT ST_Dimension(geom) AS d
                FROM catalog_source_features
                WHERE source_id = CAST(:sid AS uuid) AND geom IS NOT NULL
                LIMIT 1
                """
            ),
            {"sid": str(source_id)},
        )
    ).mappings().first()
    return bool(row and int(row["d"]) == 0)


def clip_failure_message(exc: BaseException) -> str:
    """Short user-facing clip error — never the SQLAlchemy SQL dump."""
    orig = getattr(exc, "orig", None)
    raw = str(orig) if orig is not None else str(exc)
    kind = type(orig or exc).__name__
    if "statement timeout" in raw.lower() or "QueryCanceled" in kind:
        return "Clip timed out after 120s. Retry this layer — nationwide points should finish in seconds."
    if orig is not None:
        return f"PostGIS clip failed: {orig}"[:240]
    if "SQL:" in raw:
        return f"PostGIS clip failed: {kind}"
    return f"PostGIS clip failed: {raw}"[:240]


async def _owned_layer(
    db: AsyncSession, project: Project, layer_id: UUID
) -> ProjectLayer:
    result = await db.execute(
        select(ProjectLayer).where(
            ProjectLayer.id == layer_id,
            ProjectLayer.project_id == project.id,
        )
    )
    layer = result.scalar_one_or_none()
    if layer is None:
        raise HTTPException(status_code=404, detail="Project layer not found")
    return layer


async def _require_ingested_source(
    db: AsyncSession, layer: ProjectLayer
) -> CatalogSource:
    if not layer.catalog_source_id:
        msg = "Layer has no catalog source"
        raise structured_http(
            400,
            code=LAYER_NO_CATALOG_SOURCE,
            message=msg,
        )

    src = await db.get(CatalogSource, layer.catalog_source_id)
    if src is None:
        msg = "Catalog source not found"
        raise structured_http(
            400,
            code=CATALOG_SOURCE_NOT_FOUND,
            message=msg,
        )

    from app.catalog_serialize import catalog_coverage_kind, catalog_source_is_ready

    coverage = catalog_coverage_kind(src)
    if coverage in {"raster", "image"}:
        if catalog_source_is_ready(src):
            return src
        noun = "image" if coverage == "image" else "raster coverage"
        msg = (
            f"{src.layer_id} {noun} is not ready yet "
            f"(status={src.ingest_status or 'none'})."
        )
        # Leave the project row staged. Marking it error made the next add
        # delete the layer, and the map block no longer matched a project row.
        raise structured_http(
            400,
            code=TIER_II_NOT_INGESTED,
            message=msg,
            catalogLayerId=src.layer_id,
            action="Catalog → Ingest this raster, then Add To Map",
        )

    if src.ingest_status != "ingested" or int(src.feature_count or 0) <= 0:
        msg = (
            f"{src.display_title} is not loaded yet. "
            "Open Catalog, find it, and load it first."
        )
        action = "Catalog → open the source → Load"
        raise structured_http(
            400,
            code=TIER_II_NOT_INGESTED,
            message=msg,
            catalogLayerId=src.layer_id,
            action=action,
        )
    return src


async def _geometry_family_for_source(db: AsyncSession, src: CatalogSource) -> str:
    doc = src.document if isinstance(src.document, dict) else {}
    raw = doc.get("geometryKind")
    if isinstance(raw, str) and raw.strip():
        return geometry_family(raw)
    row = (
        await db.execute(
            text(
                """
                SELECT ST_GeometryType(geom) AS t
                FROM catalog_source_features
                WHERE source_id = CAST(:sid AS uuid) AND geom IS NOT NULL
                LIMIT 1
                """
            ),
            {"sid": str(src.id)},
        )
    ).first()
    return geometry_family(row[0] if row and row[0] else None)


async def _mark_viewport_tile_layer(
    db: AsyncSession,
    layer: ProjectLayer,
    feature_count: int,
    rule: ViewportTileRule,
) -> ProjectLayer:
    """Remember the catalog count and let the map request tiles. No row copy."""
    await db.execute(
        text("DELETE FROM project_layer_features WHERE project_layer_id = :lid"),
        {"lid": str(layer.id)},
    )
    layer.feature_count = int(feature_count)
    layer.clipped_at = datetime.now(UTC)
    layer.status = "clipped"
    layer.error_message = encode_layer_error(VIEWPORT_TILES, rule.family)
    await db.flush()
    return layer


async def _tile_rule(db: AsyncSession, layer: ProjectLayer) -> ViewportTileRule | None:
    """Marked tile layers, plus any stored layer too big for one GeoJSON file."""
    from app.services.derive_filter import derive_condition, filter_uses_tiles, is_filter_layer

    if is_filter_layer(layer):
        if (
            not layer.catalog_source_id
            or derive_condition(layer.error_message) is None
            or not filter_uses_tiles(int(layer.feature_count or 0))
        ):
            return None
        src = await db.get(CatalogSource, layer.catalog_source_id)
        if src is None:
            return None
        from app.catalog_serialize import catalog_coverage_kind

        if catalog_coverage_kind(src) in {"raster", "image"}:
            return None
        return RULES[await _geometry_family_for_source(db, src)]
    rule = parse_viewport_tile_marker(layer.error_message)
    if rule is not None:
        return rule
    if not layer.catalog_source_id:
        return None
    src = await db.get(CatalogSource, layer.catalog_source_id)
    if src is None:
        return None
    from app.catalog_serialize import catalog_coverage_kind

    if catalog_coverage_kind(src) in {"raster", "image"}:
        return None
    family = await _geometry_family_for_source(db, src)
    if not draws_as_tiles(int(layer.feature_count or 0), geometry=family):
        return None
    return RULES[family]


def draws_from_stored_rows(layer: ProjectLayer) -> bool:
    """These layers keep their own polygons, so tiles and clicks read those rows."""
    key = layer.layer_key or ""
    if int(layer.feature_count or 0) <= 0:
        return False
    return key.startswith("overlap:") or key.startswith("service:microsoft-buildings")


_OWN_ROW_KEYS = (
    "derived:",
    "clip:",
    "overlap:",
    "service:",
    "plugin:",
    "clean-ai:",
    "search-ai:",
)


def owns_its_rows(layer: ProjectLayer) -> bool:
    """A tool made these features. The catalog source is only where they came from.

    Reading the catalog for one of these returns the input, not the result: a
    buffer came back as the plain lines it was drawn around.
    """
    key = layer.layer_key or ""
    return int(layer.feature_count or 0) > 0 and key.startswith(_OWN_ROW_KEYS)


def reads_catalog_tiles(layer: ProjectLayer) -> bool:
    """Viewport tiles with no stored result read the catalog inside the study area.

    A result that stored its own features keeps those rows, even when the layer
    is also marked for map tiles and still points at the source catalog.
    """
    tiled = (layer.error_message or "").startswith("VIEWPORT_TILES|")
    if not tiled or layer.catalog_source_id is None:
        return False
    return not draws_from_stored_rows(layer)


async def project_layer_vector_tile(
    db: AsyncSession,
    project: Project,
    layer: ProjectLayer,
    z: int,
    x: int,
    y: int,
    *,
    detail: bool = False,
    focus: bool = False,
    squares: bool = False,
    attr: str | None = None,
) -> bytes:
    """MVT for a viewport-tile layer.

    Polygon tiles below the outline zoom are one union of the real shapes.
    Wide tiles are built from smaller ones, and those smaller ones stay cached
    for the next zoom. Every tile at a zoom uses the same snap.
    """
    column, alias = mvt_attribute(attr)
    rule = await _tile_rule(db, layer)
    if rule is None:
        if not layer.catalog_source_id or z < SOURCE_DETAIL_ZOOM:
            return b""
        try:
            await db.execute(text("SET LOCAL statement_timeout = '12s'"))
            payload = await db.scalar(
                text(catalog_detail_tile_sql()),
                {
                    "pid": str(project.id),
                    "sid": str(layer.catalog_source_id),
                    "z": z,
                    "x": x,
                    "y": y,
                    "layer_name": VIEWPORT_TILE_SOURCE_LAYER,
                },
            )
        except DBAPIError:
            await db.rollback()
            return b""
        if not payload:
            return b""
        return bytes(payload)
    if not layer.catalog_source_id:
        raise HTTPException(status_code=404, detail="This layer is not drawn as tiles")
    if z < OVERVIEW_MIN_ZOOM:
        return b""
    spec = overlap_spec_from_error(layer.error_message)
    if overlap_marker_broken(layer.error_message):
        return b""
    # Detailed draws each feature one zoom sooner than Fast.
    feature_zoom = rule.min_zoom if not detail else max(OVERVIEW_MIN_ZOOM, rule.min_zoom - 1)
    params = {
        "pid": str(project.id),
        "sid": str(layer.catalog_source_id),
        "z": z,
        "x": x,
        "y": y,
        "layer_name": VIEWPORT_TILE_SOURCE_LAYER,
    }
    # Polygons: full outlines from a fixed zoom, and one shared snap below that.
    # Wide tiles are four smaller ones, so pieces can draw as they finish and
    # the next zoom is already cached. Lines and points keep the overview.
    from app.services.derive_filter import (
        attribute_clause,
        derive_condition,
        filter_rows_stored,
    )

    attr_sql, attr_params = attribute_clause(derive_condition(layer.error_message))
    # Every polygon layer uses the same squares-then-outlines switch, including
    # a derived filter and an overlap result. The boundary test is just a filter.
    if rule.family == "polygon" and (
        draws_from_stored_rows(layer) or filter_rows_stored(layer.error_message)
    ):
        await db.close()
        try:
            return await _stored_polygon_tile(
                str(project.id),
                str(layer.id),
                z,
                x,
                y,
                detail,
                focus,
                squares,
                column,
            )
        except SQLAlchemyError:
            return b""
    if rule.family == "polygon":
        extra_sql = exists_clause(spec, "f", tile=True) if spec is not None else ""
        extra_params = overlap_params(spec) if spec is not None else {}
        # The request connection is only for the layer lookup. The tile build
        # takes its own connection from the shared budget.
        await db.close()
        try:
            return await cached_polygon_tile(
                str(project.id),
                str(layer.catalog_source_id),
                z,
                x,
                y,
                detail,
                attr_sql,
                {**attr_params, **extra_params},
                extra_sql,
                focus,
                squares,
                column,
            )
        except SQLAlchemyError:
            return b""
    try:
        if z < feature_zoom:
            await db.execute(text("SET LOCAL statement_timeout = '8s'"))
            await db.execute(text("SET LOCAL enable_seqscan = off"))
            await db.execute(text("SET LOCAL enable_bitmapscan = off"))
            grid = overview_grid_size(z) if spec is None else min(32, overview_grid_size(z))
            payload = await db.scalar(
                text(viewport_overview_tile_sql(spec, attr_sql)),
                {
                    **params,
                    "grid": grid,
                    **(overlap_params(spec) if spec is not None else {}),
                    **attr_params,
                },
            )
            if not payload:
                return b""
            return bytes(payload)
        coarse_detail = detail and z < rule.min_zoom
        await db.execute(
            text("SET LOCAL statement_timeout = '45s'" if coarse_detail else "SET LOCAL statement_timeout = '20s'")
        )
        if spec is not None:
            payload = await db.scalar(
                text(viewport_overlap_tile_sql(spec)),
                {**params, **overlap_params(spec)},
            )
        else:
            payload = await db.scalar(
                text(viewport_tile_sql(attr_sql, "", column, alias)),
                {**params, **attr_params},
            )
        if not payload:
            return b""
        return bytes(payload)
    except SQLAlchemyError:
        await db.rollback()
        return b""


def _identify_tolerance(zoom: float, lat: float) -> tuple[float, float]:
    """Click slop in meters, and the same distance in degrees for the index box."""
    clamped = max(0.0, min(float(zoom), 22.0))
    mpp = 156543.03392 * math.cos(math.radians(lat)) / (2**clamped)
    meters = max(2.0, min(40.0, mpp * 8.0))
    return meters, meters / 111_320.0


def _identify_row(row: Any) -> dict[str, Any]:
    props = row["properties"] or {}
    if isinstance(props, str):
        props = json.loads(props)
    return {
        "featureId": row["feature_id"],
        "properties": dict(props),
        "geometry": row["geometry"],
    }


async def _identify_feature_row(
    db: AsyncSession,
    layer: ProjectLayer,
    feature_id: str,
) -> dict[str, Any] | None:
    """Fields for the parcel that was drawn, looked up by the id baked into the tile."""
    try:
        UUID(feature_id)
    except ValueError:
        return None
    from app.services.derive_filter import filter_rows_stored

    if draws_from_stored_rows(layer) or filter_rows_stored(layer.error_message):
        sql = """
            SELECT f.id::text AS feature_id, f.properties,
              ST_AsGeoJSON(f.geom)::json AS geometry
            FROM project_layer_features f
            WHERE f.id = CAST(:fid AS uuid)
              AND f.project_layer_id = CAST(:lid AS uuid)
            LIMIT 1
            """
        params: dict[str, Any] = {"fid": feature_id, "lid": str(layer.id)}
    elif layer.catalog_source_id:
        sql = """
            SELECT f.id::text AS feature_id, f.properties,
              ST_AsGeoJSON(f.geom)::json AS geometry
            FROM catalog_source_features f
            WHERE f.id = CAST(:fid AS uuid)
              AND f.source_id = CAST(:sid AS uuid)
            LIMIT 1
            """
        params = {"fid": feature_id, "sid": str(layer.catalog_source_id)}
    else:
        return None
    await db.execute(text("SET LOCAL statement_timeout = '3s'"))
    row = (await db.execute(text(sql), params)).mappings().first()
    if row is None:
        return None
    return _identify_row(row)


async def identify_viewport_feature(
    db: AsyncSession,
    project: Project,
    layer: ProjectLayer,
    lng: float,
    lat: float,
    zoom: float,
    feature_id: str | None = None,
) -> dict[str, Any]:
    """Properties for the catalog feature under a click on a tile layer."""
    if feature_id:
        found = await _identify_feature_row(db, layer, feature_id)
        if found is not None:
            return found
    from app.services.derive_filter import filter_rows_stored

    if draws_from_stored_rows(layer) or filter_rows_stored(layer.error_message):
        meters, tol = _identify_tolerance(zoom, lat)
        await db.execute(text("SET LOCAL statement_timeout = '5s'"))
        await db.execute(text("SET LOCAL enable_seqscan = off"))
        row = (
            await db.execute(
                text(
                    """
                    SELECT f.id::text AS feature_id, f.properties,
                      ST_AsGeoJSON(f.geom)::json AS geometry
                    FROM project_layer_features f
                    WHERE f.project_layer_id = CAST(:lid AS uuid)
                      AND f.geom && ST_Expand(ST_SetSRID(ST_MakePoint(:lng, :lat), 4326), :tol)
                      AND ST_Intersects(f.geom, ST_SetSRID(ST_MakePoint(:lng, :lat), 4326))
                    ORDER BY ST_Area(f.geom) ASC NULLS LAST
                    LIMIT 1
                    """
                ),
                {"lid": str(layer.id), "lng": lng, "lat": lat, "tol": tol},
            )
        ).mappings().first()
        if row is None:
            return {"featureId": None, "properties": {}, "geometry": None}
        props = row["properties"] or {}
        if isinstance(props, str):
            props = json.loads(props)
        return {
            "featureId": row["feature_id"],
            "properties": dict(props),
            "geometry": row["geometry"],
        }
    if await _tile_rule(db, layer) is None or not layer.catalog_source_id:
        raise HTTPException(status_code=404, detail="This layer is not drawn as tiles")
    if not (-180.0 <= lng <= 180.0 and -90.0 <= lat <= 90.0):
        raise HTTPException(status_code=400, detail="Click is outside the map")
    meters, tol = _identify_tolerance(zoom, lat)
    from app.services.derive_filter import attribute_clause, derive_condition

    spec = overlap_spec_from_error(layer.error_message)
    if overlap_marker_broken(layer.error_message):
        return {"featureId": None, "properties": {}}
    attr_sql, attr_params = attribute_clause(derive_condition(layer.error_message), alias="")
    await db.execute(text("SET LOCAL statement_timeout = '8s'" if spec else "SET LOCAL statement_timeout = '5s'"))
    await db.execute(text("SET LOCAL enable_seqscan = off"))
    params: dict[str, Any] = {
        "pid": str(project.id),
        "sid": str(layer.catalog_source_id),
        "lng": lng,
        "lat": lat,
        "tol": tol,
        "meters": meters,
    }
    if spec is not None:
        params.update(overlap_params(spec))
        sql = identify_overlap_sql(spec)
    else:
        sql = viewport_identify_sql(attr_sql)
        params.update(attr_params)
    row = (await db.execute(text(sql), params)).mappings().first()
    if row is None:
        return {"featureId": None, "properties": {}, "geometry": None}
    props = row["properties"] or {}
    if isinstance(props, str):
        props = json.loads(props)
    props = dict(props)
    if spec is not None:
        extras = {
            column.as_name: row.get(f"xfer_{index}")
            for index, column in enumerate(spec.extra_columns)
        }
        props = shape_properties(
            props,
            spec,
            row.get("transfer_value"),
            extras or None,
        )
    geometry = row.get("geometry")
    if isinstance(geometry, str):
        try:
            geometry = json.loads(geometry)
        except json.JSONDecodeError:
            geometry = None
    return {"featureId": row["feature_id"], "properties": props, "geometry": geometry}


async def clip_project_layer(
    db: AsyncSession, project: Project, layer_id: UUID
) -> ProjectLayer:
    """Intersect catalog source features with project study_area; store clipped features."""
    layer = await _owned_layer(db, project, layer_id)
    from app.services.derive_filter import ensure_filter_layer, is_filter_layer

    if is_filter_layer(layer):
        return await ensure_filter_layer(db, project, layer)
    # Already a large tile layer. Do not recount or delete; the route records
    # which map it belongs on.
    if (
        layer.status == "clipped"
        and (layer.feature_count or 0) > 0
        and (layer.error_message or "").startswith(f"{VIEWPORT_TILES}|")
    ):
        return layer
    await _require_ingested_source(db, layer)

    # Ensure study area exists
    sa = await db.execute(
        text("SELECT study_area IS NOT NULL AS ok FROM projects WHERE id = :pid"),
        {"pid": str(project.id)},
    )
    if not sa.mappings().first()["ok"]:
        msg = "Project has no study area"
        raise structured_http(
            400,
            code=STUDY_AREA_REQUIRED,
            message=msg,
            action="Complete onboarding with a county or radius boundary first",
        )

    from app.catalog_serialize import catalog_coverage_kind

    src = await db.get(CatalogSource, layer.catalog_source_id) if layer.catalog_source_id else None
    coverage = catalog_coverage_kind(src) if src is not None else "vector"
    if src is not None and coverage == "raster":
        from app.services.raster_clip import clip_raster_project_layer

        return await clip_raster_project_layer(db, project, layer, src)
    if src is not None and coverage == "image":
        from app.services.raster_clip import clip_image_project_layer

        return await clip_image_project_layer(db, project, layer, src)

    own_count = int(
        await db.scalar(
            text(
                """
                SELECT count(*)::int
                FROM project_layer_features
                WHERE project_layer_id = :id
                """
            ),
            {"id": str(layer.id)},
        )
        or 0
    )
    # A copied result is sized by its own rows. A small derive or analysis
    # stays an ordinary layer even when the parent catalog is large.
    src_count = int(src.feature_count or 0) if src is not None else 0
    if own_count > 0:
        src_count = 0
    if src is not None and src_count > 0:
        family = await _geometry_family_for_source(db, src)
        rule = viewport_tile_rule(src_count, family)
        if rule is not None:
            return await _mark_viewport_tile_layer(db, layer, src_count, rule)

    # NOTE: never use :param::uuid — asyncpg treats it as invalid SQL.
    if layer.catalog_source_id and await _source_is_points(
        db, layer.catalog_source_id
    ):
        clip_sql = _point_clip_sql()
    else:
        clip_sql = _shape_clip_sql()
    # Drop the previous copy before the new clip. A failure must not put that
    # copy back, and a delete can free the catalog slot while this runs.
    await db.execute(
        text("DELETE FROM project_layer_features WHERE project_layer_id = :lid"),
        {"lid": str(layer.id)},
    )
    layer.feature_count = 0
    await db.commit()
    try:
        await db.refresh(layer)
    except Exception as exc:
        raise structured_http(
            404,
            code="LAYER_REMOVED",
            message="Layer was removed",
        ) from exc
    if str(layer.catalog_layer_id or "").startswith("deleted:") or layer.status == "deleting":
        raise structured_http(
            404,
            code="LAYER_REMOVED",
            message="Layer was removed",
        )
    try:
        await db.execute(text("SET LOCAL statement_timeout = '120s'"))
        async with db.begin_nested():
            insert = await db.execute(
                text(clip_sql),
                {
                    "lid": str(layer.id),
                    "sid": str(layer.catalog_source_id),
                    "pid": str(project.id),
                },
            )
            count = insert.rowcount or 0
            if count < 0:
                c = await db.execute(
                    text(
                        "SELECT COUNT(*)::int AS n FROM project_layer_features WHERE project_layer_id = :lid"
                    ),
                    {"lid": str(layer.id)},
                )
                count = int(c.mappings().first()["n"])
    except Exception as exc:
        msg = clip_failure_message(exc)
        # Roll back only this statement. A session-wide rollback here used to
        # erase the other layers clipped in the same request.
        await _mark_clip_failed(db, layer.id, msg)
        raise structured_http(
            400,
            code=CLIP_SQL_FAILED,
            message=msg,
            catalogLayerId=layer.catalog_layer_id,
        ) from exc

    layer.feature_count = count
    layer.clipped_at = datetime.now(UTC)
    if count == 0:
        src_count = 0
        if layer.catalog_source_id:
            src_row = await db.execute(
                text(
                    "SELECT feature_count FROM catalog_sources WHERE id = CAST(:sid AS uuid)"
                ),
                {"sid": str(layer.catalog_source_id)},
            )
            src_count = int(src_row.scalar() or 0)
        if src_count > 0:
            msg = (
                f"No features intersect the study area "
                f"({src_count:,} features in source)"
            )
        else:
            msg = "No features intersect the study area"
        layer.status = "clipped"
        layer.error_message = encode_layer_error(EMPTY_CLIP, msg)
    else:
        layer.status = "clipped"
        layer.error_message = None
    await db.flush()
    return layer


# A clip that is waiting on catalog ingest, or that never started, must stay
# ``staged``. Marking it ``error`` made the next Add Layer delete the row.
_KEEP_STAGED_ON_FAILURE = {
    TIER_II_NOT_INGESTED,
    STUDY_AREA_REQUIRED,
    LAYER_NO_CATALOG_SOURCE,
    CATALOG_SOURCE_NOT_FOUND,
}


async def _mark_clip_failed(db: AsyncSession, layer_id: UUID, message: str) -> None:
    """Record this layer's SQL failure without discarding sibling clips."""

    async def _write() -> None:
        fresh = await db.get(ProjectLayer, layer_id)
        if fresh is None or str(fresh.catalog_layer_id or "").startswith("deleted:"):
            return
        fresh.status = "error"
        fresh.feature_count = 0
        fresh.error_message = encode_layer_error(CLIP_SQL_FAILED, message)
        await db.commit()

    try:
        await _write()
    except Exception:
        await db.rollback()
        await _write()


async def clip_project_layers(
    db: AsyncSession, project: Project, layer_ids: list[UUID]
) -> list[ProjectLayer]:
    """Clip each layer independently — one failure must not erase prior successes.

    Raises HTTP 400 only when every requested layer hard-fails.
    """
    out: list[ProjectLayer] = []
    errors: list[Any] = []
    for lid in layer_ids:
        try:
            layer = await clip_project_layer(db, project, lid)
            await db.commit()
            try:
                await db.refresh(layer)
            except Exception:
                pass
            out.append(layer)
        except HTTPException as exc:
            detail = exc.detail
            errors.append(detail)
            code = str(detail.get("code") or "") if isinstance(detail, dict) else ""
            # Not ingested yet: leave the row staged and go on to the next layer.
            if code in _KEEP_STAGED_ON_FAILURE:
                continue
            try:
                layer = await _owned_layer(db, project, lid)
                if isinstance(detail, dict):
                    msg = str(detail.get("message") or "Clip failed")
                    layer.error_message = encode_layer_error(code or "CLIP_FAILED", msg)
                else:
                    layer.error_message = (
                        detail if isinstance(detail, str) else "Clip failed"
                    )
                layer.status = "error"
                await db.commit()
                out.append(layer)
            except HTTPException:
                pass
            except Exception:
                await db.rollback()

    if not out:
        raise HTTPException(
            status_code=400,
            detail=errors[0] if len(errors) == 1 else {"code": "CLIP_FAILED", "message": "Clip failed", "errors": errors},
        )
    if errors and all(l.status == "error" for l in out):
        raise HTTPException(
            status_code=400,
            detail=errors[0] if len(errors) == 1 else {"code": "CLIP_FAILED", "message": "All clips failed", "errors": errors},
        )
    return out


async def get_layer_view_geojson(
    db: AsyncSession,
    project: Project,
    layer_id: UUID,
    *,
    west: float,
    south: float,
    east: float,
    north: float,
) -> dict[str, Any]:
    """Original catalog vertices inside the current map view, with attributes.

    The zoomed-out map uses the simplified project copy. This is the same
    features at the resolution that was ingested, clipped to the view.
    """
    layer = await _owned_layer(db, project, layer_id)
    stored = int(
        await db.scalar(
            text(
                """
                SELECT count(*)::int
                FROM project_layer_features
                WHERE project_layer_id = CAST(:lid AS uuid)
                """
            ),
            {"lid": str(layer.id)},
        )
        or 0
    )
    if stored:
        relation = "project_layer_features f"
        owner = "f.project_layer_id = CAST(:sid AS uuid)"
        ident = str(layer.id)
        limit_sql = "" if stored <= 40_000 else "LIMIT 20000"
    elif layer.catalog_source_id:
        relation = "catalog_source_features f"
        owner = "f.source_id = CAST(:sid AS uuid)"
        ident = str(layer.catalog_source_id)
        limit_sql = "LIMIT 8000"
    else:
        relation = "project_layer_features f"
        owner = "f.project_layer_id = CAST(:sid AS uuid)"
        ident = str(layer.id)
        limit_sql = ""
    pad_x = max((east - west) * 0.08, 0.001)
    pad_y = max((north - south) * 0.08, 0.001)
    await db.execute(text("SET LOCAL statement_timeout = '20s'"))
    result = await db.execute(
        text(
            f"""
            SELECT f.id::text AS id,
                   f.properties,
                   ST_AsGeoJSON(
                     CASE
                       WHEN ST_Dimension(f.geom) <= 0 THEN f.geom
                       WHEN ST_Dimension(f.geom) = 1 THEN ST_CollectionExtract(
                         ST_MakeValid(ST_ClipByBox2D(
                           f.geom,
                           ST_MakeEnvelope(:west, :south, :east, :north, 4326)
                         )),
                         2
                       )
                       ELSE ST_CollectionExtract(
                         ST_MakeValid(ST_ClipByBox2D(
                           f.geom,
                           ST_MakeEnvelope(:west, :south, :east, :north, 4326)
                         )),
                         3
                       )
                     END
                   )::json AS geometry
            FROM {relation}
            WHERE {owner}
              AND f.geom IS NOT NULL
              AND f.geom && ST_MakeEnvelope(:west, :south, :east, :north, 4326)
            {limit_sql}
            """
        ),
        {
            "sid": ident,
            "west": west - pad_x,
            "south": south - pad_y,
            "east": east + pad_x,
            "north": north + pad_y,
        },
    )
    features = []
    for row in result.mappings():
        geom = row["geometry"]
        if not geom or geom.get("type") in {None, "GeometryCollection"}:
            continue
        if geom.get("type") == "Polygon" and not geom.get("coordinates"):
            continue
        features.append(
            {
                "type": "Feature",
                "id": row["id"],
                "properties": row["properties"] or {},
                "geometry": geom,
            }
        )
    return {
        "type": "FeatureCollection",
        "features": features,
        "layerId": str(layer.id),
        "displayTitle": layer.display_title,
    }


async def _catalog_overview_geojson(
    db: AsyncSession,
    project: Project,
    layer: ProjectLayer,
    *,
    limit: int,
) -> dict[str, Any] | None:
    """Every clipped feature for the zoomed-out map, with its fields.

    Shapes stay separate so class colors and clicks match the attribute table.
    A heavy ring is thinned. Nothing is dissolved or cut to the county box.
    """
    del project, limit
    await db.execute(text("SET LOCAL statement_timeout = '25s'"))
    try:
        result = await db.execute(
            text(
                """
                SELECT id::text AS id,
                       properties,
                       ST_AsGeoJSON(
                         CASE
                           WHEN ST_Dimension(geom) = 0 THEN geom
                           WHEN ST_NPoints(geom) > 500 THEN
                             ST_SimplifyPreserveTopology(geom, 0.00015)
                           ELSE geom
                         END,
                         6
                       )::json AS geometry
                FROM project_layer_features
                WHERE project_layer_id = CAST(:lid AS uuid)
                  AND geom IS NOT NULL
                """
            ),
            {"lid": str(layer.id)},
        )
    except DBAPIError:
        await db.rollback()
        return None
    features = []
    for row in result.mappings():
        geom = row["geometry"]
        if not geom or geom.get("type") in {None, "GeometryCollection"}:
            continue
        features.append(
            {
                "type": "Feature",
                "id": row["id"],
                "properties": row["properties"] or {},
                "geometry": geom,
            }
        )
    if not features:
        return None
    return {
        "type": "FeatureCollection",
        "features": features,
        "status": layer.status,
        "featureCount": int(layer.feature_count or len(features)),
        "layerId": str(layer.id),
        "displayTitle": layer.display_title,
        "empty": False,
        "overview": True,
    }


async def get_layer_geojson(
    db: AsyncSession,
    project: Project,
    layer_id: UUID,
    *,
    simplify: float | None = 0.0002,
    limit: int | None = None,
) -> dict[str, Any]:
    """Display-LOD FeatureCollection for MapLibre."""
    layer = await _owned_layer(db, project, layer_id)
    from app.services.derive_filter import fill_filter_layer_if_empty

    layer = await fill_filter_layer_if_empty(db, project, layer)
    src = None
    if layer.catalog_source_id:
        src = await db.get(CatalogSource, layer.catalog_source_id)
        from app.catalog_serialize import catalog_coverage_kind

        if src is not None and catalog_coverage_kind(src) in {"raster", "image"}:
            empty = int(layer.feature_count or 0) == 0
            err = layer.error_message
            err_code = None
            err_msg = err
            if err and "|" in err:
                err_code, err_msg = err.split("|", 1)
            return {
                "type": "FeatureCollection",
                "features": [],
                "coverageKind": catalog_coverage_kind(src),
                "status": layer.status,
                "featureCount": int(layer.feature_count or 0),
                "layerId": str(layer.id),
                "displayTitle": layer.display_title,
                "errorMessage": err_msg,
                "errorCode": err_code,
                "empty": empty,
            }
    raw_err = layer.error_message or ""
    saved_filter = (layer.layer_key or "").startswith("filter:")
    if saved_filter:
        from app.services.derive_filter import FILTER_GEOJSON_MAX, filter_uses_tiles

        if filter_uses_tiles(int(layer.feature_count or 0)) and layer.catalog_source_id:
            return {
                "type": "FeatureCollection",
                "features": [],
                "status": layer.status,
                "featureCount": int(layer.feature_count or 0),
                "layerId": str(layer.id),
                "displayTitle": layer.display_title,
                "displayMode": "tiles",
                "empty": False,
            }
        limit = FILTER_GEOJSON_MAX
    elif raw_err.startswith(f"{VIEWPORT_TILES}|") or (
        layer.catalog_source_id
        and draws_as_tiles(
            int(layer.feature_count or 0),
            geometry=await _geometry_family_for_source(db, src) if src is not None else None,
        )
    ):
        # The map paints tiles. A caller that asks for a limited set, such as
        # search or export, still needs the stored building rows, not the
        # catalog dataset this compile started from.
        if not (draws_from_stored_rows(layer) and limit is not None):
            return {
                "type": "FeatureCollection",
                "features": [],
                "status": layer.status,
                "featureCount": int(layer.feature_count or 0),
                "layerId": str(layer.id),
                "displayTitle": layer.display_title,
                "displayMode": "tiles",
                "empty": False,
            }

    if layer.status not in {"clipped", "ready"} and int(layer.feature_count or 0) == 0:
        err = layer.error_message
        err_code = None
        err_msg = err
        if err and "|" in err:
            err_code, err_msg = err.split("|", 1)
        if not err_code:
            err_code = "NOT_CLIPPED"
            err_msg = err_msg or "Layer has not been clipped to the study area yet"
        return {
            "type": "FeatureCollection",
            "features": [],
            "status": layer.status,
            "featureCount": int(layer.feature_count or 0),
            "layerId": str(layer.id),
            "displayTitle": layer.display_title,
            "errorMessage": err_msg,
            "errorCode": err_code,
            "empty": True,
        }

    if limit is None:
        family = (
            await _geometry_family_for_source(db, src) if src is not None else "polygon"
        )
        # Every copied feature, simplified. The tile path already returned above.
        limit = RULES[family].min_features

    await db.execute(text("SET LOCAL statement_timeout = '25s'"))
    if simplify and simplify > 0:
        geom_sql = (
            "COALESCE("
            "ST_AsGeoJSON(ST_SimplifyPreserveTopology(geom, :tol), 6)::json, "
            "ST_AsGeoJSON(geom, 6)::json"
            ")"
        )
    else:
        geom_sql = "ST_AsGeoJSON(geom, 7)::json"

    result = await db.execute(
        text(
            f"""
            SELECT id::text AS id, properties, {geom_sql} AS geometry
            FROM project_layer_features
            WHERE project_layer_id = :lid AND geom IS NOT NULL
            ORDER BY ST_Area(geom) DESC NULLS LAST
            LIMIT :lim
            """
        ),
        {
            "lid": str(layer.id),
            "tol": simplify or 0,
            "lim": limit,
        },
    )
    features = []
    for row in result.mappings():
        if not row["geometry"]:
            continue
        features.append(
            {
                "type": "Feature",
                "id": row["id"],
                "properties": row["properties"] or {},
                "geometry": row["geometry"],
            }
        )
    err = layer.error_message
    err_code = None
    err_msg = err
    if err and "|" in err:
        err_code, err_msg = err.split("|", 1)
    return {
        "type": "FeatureCollection",
        "features": features,
        "status": layer.status,
        "featureCount": layer.feature_count,
        "layerId": str(layer.id),
        "displayTitle": layer.display_title,
        "errorMessage": err_msg,
        "errorCode": err_code,
        "empty": len(features) == 0,
    }


# Publish / static-export LOD. Clip storage may already be coarsened for
# statewide timeouts (~0.005°); this reads catalog vertices and thins only
# very heavy rings (~9m), then falls back to the stored clip.
EXPORT_SIMPLIFY = 0.00008
EXPORT_VERTEX_GATE = 4000
EXPORT_FEATURE_LIMIT = 50_000
EXPORT_STATEMENT_TIMEOUT = "12s"


def _export_catalog_sql() -> str:
    """Catalog features cut to the study area, at publish detail."""
    return f"""
        WITH {_STUDY_AREA_CTE},
        {cut_ctes(_CATALOG_IN_STUDY_AREA)}
        SELECT
          properties,
          ST_AsGeoJSON(
            CASE
              WHEN ST_NPoints(g) > :gate THEN
                ST_MakeValid(ST_SimplifyPreserveTopology(g, :tol))
              ELSE g
            END,
            7
          )::json AS geometry
        FROM cut
        WHERE g IS NOT NULL AND NOT ST_IsEmpty(g)
        ORDER BY id
        LIMIT :lim
        """


async def get_layer_export_geojson(
    db: AsyncSession,
    project: Project,
    layer_id: UUID,
) -> dict[str, Any]:
    """Higher-fidelity FeatureCollection for hosted publish and static zips."""
    layer = await _owned_layer(db, project, layer_id)
    if (layer.layer_key or "").startswith("filter:"):
        from app.services.derive_filter import read_filtered_features

        features = await read_filtered_features(
            db,
            project,
            layer,
            simplify=EXPORT_SIMPLIFY,
            limit=EXPORT_FEATURE_LIMIT,
        )
        return {
            "type": "FeatureCollection",
            "features": features,
            "status": layer.status,
            "featureCount": layer.feature_count,
            "layerId": str(layer.id),
            "displayTitle": layer.display_title,
            "empty": len(features) == 0,
            "lod": "export",
        }

    async def _clip_fallback() -> dict[str, Any]:
        return await get_layer_geojson(
            db, project, layer_id, simplify=None, limit=EXPORT_FEATURE_LIMIT
        )

    if owns_its_rows(layer) or not layer.catalog_source_id:
        exported = await get_layer_geojson(
            db,
            project,
            layer_id,
            simplify=EXPORT_SIMPLIFY,
            limit=EXPORT_FEATURE_LIMIT,
        )
        exported["lod"] = "export"
        return exported
    try:
        async with db.begin_nested():
            await db.execute(
                text(f"SET LOCAL statement_timeout = '{EXPORT_STATEMENT_TIMEOUT}'")
            )
            result = await db.execute(
                text(_export_catalog_sql()),
                {
                    "pid": str(project.id),
                    "sid": str(layer.catalog_source_id),
                    "tol": EXPORT_SIMPLIFY,
                    "gate": EXPORT_VERTEX_GATE,
                    "lim": EXPORT_FEATURE_LIMIT,
                },
            )
            rows = list(result.mappings())
    except Exception:
        return await _clip_fallback()
    features: list[dict[str, Any]] = []
    for row in rows:
        if not row["geometry"]:
            continue
        features.append(
            {
                "type": "Feature",
                "properties": row["properties"] or {},
                "geometry": row["geometry"],
            }
        )
    if not features:
        return await _clip_fallback()
    return {
        "type": "FeatureCollection",
        "features": features,
        "status": layer.status,
        "featureCount": layer.feature_count,
        "layerId": str(layer.id),
        "displayTitle": layer.display_title,
        "empty": False,
        "lod": "export",
    }


def _service_lead_fields(layer: ProjectLayer) -> tuple[str, ...]:
    """Building columns sit in front of the polygon fields they were copied from."""
    if (layer.layer_key or "").startswith("service:microsoft-buildings"):
        return (
            "building_height_m",
            "building_confidence",
            "source_feature_id",
            "source_parcel_id",
            "building_status",
        )
    return ()


def _lead_fields(fields: list[str], lead: tuple[str, ...]) -> list[str]:
    front = [name for name in lead if name in fields]
    if not front:
        return fields
    return front + [name for name in fields if name not in set(front)]


# International foot: 1 ft = 0.3048 m exactly, so this is ft² per m².
SQFT_PER_SQM = 1 / (0.3048 ** 2)
FT_PER_M = 1 / 0.3048
AREA_MEASURES = frozenset({"square_feet", "square_meters", "area"})


async def _stamp_square_feet(
    db: AsyncSession,
    rows: list[dict[str, Any]],
) -> None:
    """Ellipsoid area, line length, and polygon perimeter for each stored shape.

    Geography measures follow the WGS84 vertices already on the row. Area is
    blank on a point or a line. Length is blank on a point or a polygon.
    Perimeter is blank except on a polygon. Hundredths are finer than typical
    vertices, so each value is rounded there. One foot is 0.3048 meters exactly.
    """
    ids = [str(row.get("__feature_id") or "") for row in rows]
    ids = [feature_id for feature_id in ids if feature_id]
    if not ids:
        return
    found_ft: dict[str, float] = {}
    found_m: dict[str, float] = {}
    found_len_ft: dict[str, float] = {}
    found_len_m: dict[str, float] = {}
    found_per_ft: dict[str, float] = {}
    found_per_m: dict[str, float] = {}
    try:
        await db.execute(text("SET LOCAL statement_timeout = '20s'"))
        pending = ids
        for table in ("project_layer_features", "catalog_source_features"):
            if not pending:
                break
            result = await db.execute(
                text(
                    f"""
                    SELECT id::text AS feature_id,
                           CASE
                             WHEN ST_GeometryType(geom) IN (
                               'ST_Polygon', 'ST_MultiPolygon'
                             )
                             THEN ROUND(
                               (ST_Area(geom::geography) * :ft)::numeric,
                               2
                             )
                             ELSE NULL
                           END AS square_feet,
                           CASE
                             WHEN ST_GeometryType(geom) IN (
                               'ST_Polygon', 'ST_MultiPolygon'
                             )
                             THEN ROUND(ST_Area(geom::geography)::numeric, 2)
                             ELSE NULL
                           END AS square_meters,
                           CASE
                             WHEN ST_GeometryType(geom) IN (
                               'ST_LineString', 'ST_MultiLineString'
                             )
                             THEN ROUND(
                               (ST_Length(geom::geography) * :ft_per_m)::numeric,
                               2
                             )
                             ELSE NULL
                           END AS length_feet,
                           CASE
                             WHEN ST_GeometryType(geom) IN (
                               'ST_LineString', 'ST_MultiLineString'
                             )
                             THEN ROUND(ST_Length(geom::geography)::numeric, 2)
                             ELSE NULL
                           END AS length_meters,
                           CASE
                             WHEN ST_GeometryType(geom) IN (
                               'ST_Polygon', 'ST_MultiPolygon'
                             )
                             THEN ROUND(
                               (ST_Perimeter(geom::geography) * :ft_per_m)::numeric,
                               2
                             )
                             ELSE NULL
                           END AS perimeter_feet,
                           CASE
                             WHEN ST_GeometryType(geom) IN (
                               'ST_Polygon', 'ST_MultiPolygon'
                             )
                             THEN ROUND(ST_Perimeter(geom::geography)::numeric, 2)
                             ELSE NULL
                           END AS perimeter_meters
                    FROM {table}
                    WHERE id IN :ids
                    """
                ).bindparams(bindparam("ids", expanding=True)),
                {"ids": pending, "ft": SQFT_PER_SQM, "ft_per_m": FT_PER_M},
            )
            hit: set[str] = set()
            for record in result.mappings():
                feature_id = str(record["feature_id"])
                hit.add(feature_id)
                area_ft = record["square_feet"]
                area_m = record["square_meters"]
                if area_ft is not None:
                    found_ft[feature_id] = float(area_ft)
                if area_m is not None:
                    found_m[feature_id] = float(area_m)
                if record["length_feet"] is not None:
                    found_len_ft[feature_id] = float(record["length_feet"])
                if record["length_meters"] is not None:
                    found_len_m[feature_id] = float(record["length_meters"])
                if record["perimeter_feet"] is not None:
                    found_per_ft[feature_id] = float(record["perimeter_feet"])
                if record["perimeter_meters"] is not None:
                    found_per_m[feature_id] = float(record["perimeter_meters"])
            pending = [feature_id for feature_id in pending if feature_id not in hit]
    except DBAPIError:
        await db.rollback()
        return
    for row in rows:
        feature_id = str(row.get("__feature_id") or "")
        area_ft = found_ft.get(feature_id)
        area_m = found_m.get(feature_id)
        if area_ft is not None:
            row["__square_feet"] = area_ft
        if area_m is not None:
            row["__square_meters"] = area_m
        length_ft = found_len_ft.get(feature_id)
        length_m = found_len_m.get(feature_id)
        perimeter_ft = found_per_ft.get(feature_id)
        perimeter_m = found_per_m.get(feature_id)
        if length_ft is not None:
            row["__length_feet"] = length_ft
        if length_m is not None:
            row["__length_meters"] = length_m
        if perimeter_ft is not None:
            row["__perimeter_feet"] = perimeter_ft
        if perimeter_m is not None:
            row["__perimeter_meters"] = perimeter_m


def _attribute_table(result: Any) -> tuple[list[dict[str, Any]], list[str]]:
    rows: list[dict[str, Any]] = []
    for r in result.mappings():
        props = dict(r["properties"] or {})
        props["__feature_id"] = r["feature_id"]
        rows.append(props)
    fields: list[str] = []
    seen: set[str] = set()
    for props in rows:
        for key in props.keys():
            if key.startswith("__") or key in seen:
                continue
            seen.add(key)
            fields.append(key)
    return rows, fields


async def get_layer_attributes(
    db: AsyncSession,
    project: Project,
    layer_id: UUID,
    *,
    limit: int = 1000,
    offset: int = 0,
    measure: str | None = None,
) -> dict[str, Any]:
    layer = await _owned_layer(db, project, layer_id)
    from app.services.derive_filter import fill_filter_layer_if_empty

    layer = await fill_filter_layer_if_empty(db, project, layer)
    from app.services.derive_filter import (
        copied_rows_readable,
        derive_condition,
        filter_uses_tiles,
        is_filter_layer,
        read_filtered_attributes,
    )

    if is_filter_layer(layer) and copied_rows_readable(layer.error_message):
        result = await db.execute(
            text(
                """
                SELECT id::text AS feature_id, properties
                FROM project_layer_features
                WHERE project_layer_id = CAST(:lid AS uuid)
                ORDER BY id
                OFFSET :off
                LIMIT :lim
                """
            ),
            {"lid": str(layer.id), "lim": limit, "off": offset},
        )
        rows, fields = _attribute_table(result)
        total = int(layer.feature_count or 0)
        if measure in AREA_MEASURES:
            await _stamp_square_feet(db, rows)
        return {
            "layerId": str(layer.id),
            "displayTitle": layer.display_title,
            "fields": fields,
            "rows": rows,
            "truncated": offset + len(rows) < total,
            "totalFeatures": total,
        }
    if (
        is_filter_layer(layer)
        and filter_uses_tiles(int(layer.feature_count or 0))
        and derive_condition(layer.error_message) is not None
    ):
        raw_rows = await read_filtered_attributes(db, project, layer, limit=limit)
        rows: list[dict[str, Any]] = []
        for record in raw_rows:
            props = record.get("properties") or {}
            if isinstance(props, str):
                props = json.loads(props)
            shaped = dict(props)
            shaped["__feature_id"] = record.get("feature_id")
            rows.append(shaped)
        fields: list[str] = []
        seen: set[str] = set()
        for props in rows:
            for key in props.keys():
                if key.startswith("__") or key in seen:
                    continue
                seen.add(key)
                fields.append(key)
        if measure in AREA_MEASURES:
            await _stamp_square_feet(db, rows)
        return {
            "layerId": str(layer.id),
            "displayTitle": layer.display_title,
            "fields": fields,
            "rows": rows,
            "truncated": int(layer.feature_count or 0) > len(rows),
            "totalFeatures": int(layer.feature_count or 0),
        }
    if draws_from_stored_rows(layer):
        result = await db.execute(
            text(
                """
                SELECT id::text AS feature_id, properties
                FROM project_layer_features
                WHERE project_layer_id = CAST(:lid AS uuid)
                ORDER BY id
                OFFSET :off
                LIMIT :lim
                """
            ),
            {"lid": str(layer.id), "lim": limit, "off": offset},
        )
        rows, fields = _attribute_table(result)
        total = int(layer.feature_count or 0)
        if measure in AREA_MEASURES:
            await _stamp_square_feet(db, rows)
        return {
            "layerId": str(layer.id),
            "displayTitle": layer.display_title,
            "fields": apply_field_plan(
                _lead_fields(fields, _service_lead_fields(layer)),
                layer.error_message,
            ),
            "rows": rows,
            "truncated": offset + len(rows) < total,
            "totalFeatures": total,
        }
    preview = parse_viewport_tile_marker(layer.error_message) is not None
    spec = overlap_spec_from_error(layer.error_message) if preview else None
    stored_overlap = 0
    if spec is not None:
        stored_overlap = int(
            await db.scalar(
                text(
                    """
                    SELECT count(*)::int
                    FROM project_layer_features
                    WHERE project_layer_id = CAST(:lid AS uuid)
                    """
                ),
                {"lid": str(layer.id)},
            )
            or 0
        )
    if spec is not None and stored_overlap > 0:
        result = await db.execute(
            text(
                """
                SELECT id::text AS feature_id, properties
                FROM project_layer_features
                WHERE project_layer_id = CAST(:lid AS uuid)
                ORDER BY id
                OFFSET :off
                LIMIT :lim
                """
            ),
            {"lid": str(layer.id), "lim": limit, "off": offset},
        )
        rows, fields = _attribute_table(result)
        total = stored_overlap
        lead = spec.transfer_as or spec.transfer_field or overlap_lead_field(layer.layer_key)
        if lead and any(lead in row for row in rows):
            rows = [
                {lead: row[lead], **{key: value for key, value in row.items() if key != lead}}
                if lead in row
                else row
                for row in rows
            ]
            fields = [lead] + [name for name in fields if name != lead]
        if measure in AREA_MEASURES:
            await _stamp_square_feet(db, rows)
        return {
            "layerId": str(layer.id),
            "displayTitle": layer.display_title,
            "fields": fields,
            "rows": rows,
            "truncated": offset + len(rows) < total,
            "totalFeatures": total,
        }
    if preview and spec is not None and layer.catalog_source_id:
        lim = attribute_preview_limit(limit)
        await db.execute(text("SET LOCAL statement_timeout = '25s'"))
        try:
            result = await db.execute(
                text(attribute_overlap_sql(spec)),
                {
                    "sid": str(layer.catalog_source_id),
                    "lim": lim,
                    **overlap_params(spec),
                },
            )
        except DBAPIError as exc:
            await db.rollback()
            raise HTTPException(
                status_code=504,
                detail="The attribute table did not finish loading",
            ) from exc
        rows = []
        for record in result.mappings():
            props = record["properties"] or {}
            if isinstance(props, str):
                props = json.loads(props)
            shaped = shape_properties(dict(props), spec, record.get("transfer_value"))
            shaped["__feature_id"] = record["feature_id"]
            rows.append(shaped)
        fields: list[str] = []
        seen: set[str] = set()
        for props in rows:
            for key in props.keys():
                if key.startswith("__") or key in seen:
                    continue
                seen.add(key)
                fields.append(key)
    elif preview:
        lim = attribute_preview_limit(limit)
        if layer.catalog_source_id and not overlap_marker_broken(layer.error_message):
            await db.execute(text("SET LOCAL enable_seqscan = off"))
            await db.execute(text("SET LOCAL statement_timeout = '15s'"))
            result = await db.execute(
                text(attribute_preview_sql()),
                {"sid": str(layer.catalog_source_id), "lim": lim},
            )
            await db.execute(text("SET LOCAL enable_seqscan = on"))
            rows, fields = _attribute_table(result)
        else:
            rows, fields = [], []
    else:
        result = await db.execute(
            text(
                """
                SELECT id::text AS feature_id, properties
                FROM project_layer_features
                WHERE project_layer_id = :lid
                ORDER BY id
                LIMIT :lim
                """
            ),
            {"lid": str(layer.id), "lim": limit},
        )
        rows, fields = _attribute_table(result)
    if not fields and layer.catalog_source_id:
        fields = await _catalog_schema_fields(db, layer)
    lead = (spec.transfer_as or spec.transfer_field) if spec is not None else overlap_lead_field(layer.layer_key)
    if lead and any(lead in row for row in rows):
        rows = [
            {lead: row[lead], **{key: value for key, value in row.items() if key != lead}}
            if lead in row
            else row
            for row in rows
        ]
        fields = [lead] + [name for name in fields if name != lead]
    if measure in AREA_MEASURES:
        await _stamp_square_feet(db, rows)
    match_preview = spec is not None
    payload: dict[str, Any] = {
        "layerId": str(layer.id),
        "displayTitle": layer.display_title,
        "fields": fields,
        "rows": rows,
        "truncated": False if match_preview else layer.feature_count > len(rows),
        "totalFeatures": layer.feature_count,
    }
    if preview:
        payload["preview"] = True
    if match_preview:
        payload["matchPreview"] = True
    return payload


_NUMERIC_SQL = r"^-?[0-9]+(\.[0-9]+)?([eE][-+]?[0-9]+)?$"


def _chart_num_label(n: float) -> str:
    if not math.isfinite(n):
        return str(n)
    abs_n = abs(n)
    if abs_n >= 1000:
        return f"{n:,.0f}"
    if abs_n >= 10:
        return f"{n:.1f}".rstrip("0").rstrip(".")
    text_n = f"{n:.4f}".rstrip("0").rstrip(".")
    return text_n or "0"


async def _chart_row_source(
    db: AsyncSession, layer: ProjectLayer
) -> tuple[str, dict[str, Any]] | None:
    """Where a layer's rows actually live, same choice as a derive count.

    A full clip is copied onto the project layer. A tile layer keeps the
    catalog count and is read from the study area instead.
    """
    await db.execute(text("SET LOCAL statement_timeout = '25s'"))
    own = int(
        await db.scalar(
            text(
                """
                SELECT count(*)::int
                FROM project_layer_features
                WHERE project_layer_id = CAST(:lid AS uuid)
                """
            ),
            {"lid": str(layer.id)},
        )
        or 0
    )
    stored = int(layer.feature_count or 0)
    copied = (
        "FROM project_layer_features f WHERE f.project_layer_id = CAST(:lid AS uuid)",
        {"lid": str(layer.id)},
    )
    if own > 0 and (stored <= 0 or own >= stored):
        return copied
    if layer.catalog_source_id:
        return (
            """
            FROM catalog_source_features f
            CROSS JOIN (
              SELECT ST_Envelope(study_area) AS g
              FROM projects WHERE id = CAST(:pid AS uuid)
            ) box
            WHERE f.source_id = CAST(:sid AS uuid)
              AND f.geom IS NOT NULL
              AND f.geom && box.g
            """,
            {"pid": str(layer.project_id), "sid": str(layer.catalog_source_id)},
        )
    if own > 0:
        return copied
    return None


async def _chart_all_stored_rows(
    db: AsyncSession,
    layer: ProjectLayer,
    field: str,
    *,
    bins: int = 10,
) -> dict[str, Any] | None:
    """Counts for one field across every stored feature, not the first page."""
    source = await _chart_row_source(db, layer)
    if source is None:
        return None
    source_sql, source_params = source
    stats = (
        await db.execute(
            text(
                f"""
                WITH raw AS (
                  SELECT NULLIF(btrim(f.properties ->> :field), '') AS v
                  {source_sql}
                )
                SELECT
                  count(*)::int AS total,
                  count(*) FILTER (WHERE v IS NULL)::int AS empty_count,
                  count(*) FILTER (WHERE v ~ :num)::int AS numeric_count,
                  min(CASE WHEN v ~ :num THEN v::float8 END) AS lo,
                  max(CASE WHEN v ~ :num THEN v::float8 END) AS hi
                FROM raw
                """
            ),
            {**source_params, "field": field, "num": _NUMERIC_SQL},
        )
    ).one()
    total = int(stats.total or 0)
    numeric_count = int(stats.numeric_count or 0)
    empty_count = int(stats.empty_count or 0)
    populated = max(0, total - empty_count)
    numeric = populated > 0 and numeric_count >= populated * 0.8 and stats.lo is not None
    if numeric:
        lo = float(stats.lo)
        hi = float(stats.hi)
        if lo == hi or not math.isfinite(lo) or not math.isfinite(hi):
            return {
                "layerId": str(layer.id),
                "field": field,
                "chartType": "histogram",
                "coverage": "all",
                "total": total,
                "bins": [{"label": _chart_num_label(lo), "count": numeric_count}],
            }
        n_bins = max(4, min(bins, 12))
        # width_bucket puts the upper bound in an extra bucket; nudge hi so
        # the maximum value stays in the last range.
        span = hi - lo
        hi_edge = hi + span * 1e-9
        grouped = (
            await db.execute(
                text(
                    f"""
                    SELECT width_bucket((f.properties ->> :field)::float8, :lo, :hi, :bins) AS bucket,
                           count(*)::int AS n
                    {source_sql}
                      AND NULLIF(btrim(f.properties ->> :field), '') ~ :num
                    GROUP BY 1
                    ORDER BY 1
                    """
                ),
                {
                    **source_params,
                    "field": field,
                    "num": _NUMERIC_SQL,
                    "lo": lo,
                    "hi": hi_edge,
                    "bins": n_bins,
                },
            )
        ).all()
        counts = {int(row.bucket): int(row.n) for row in grouped}
        width = span / n_bins
        out_bins = []
        for i in range(1, n_bins + 1):
            start = lo + (i - 1) * width
            end = hi if i == n_bins else lo + i * width
            out_bins.append(
                {
                    "label": f"{_chart_num_label(start)}–{_chart_num_label(end)}",
                    "count": counts.get(i, 0) + (counts.get(0, 0) if i == 1 else 0),
                }
            )
        extra = counts.get(n_bins + 1, 0)
        if extra and out_bins:
            out_bins[-1]["count"] += extra
        if empty_count > 0:
            out_bins.append({"label": "(empty)", "count": empty_count})
        out_bins = [item for item in out_bins if item["count"] > 0]
        return {
            "layerId": str(layer.id),
            "field": field,
            "chartType": "histogram",
            "coverage": "all",
            "total": total,
            "bins": out_bins,
        }

    grouped = (
        await db.execute(
            text(
                f"""
                SELECT COALESCE(NULLIF(btrim(f.properties ->> :field), ''), '(empty)') AS label,
                       count(*)::int AS n
                {source_sql}
                GROUP BY 1
                ORDER BY n DESC, label
                LIMIT 13
                """
            ),
            {**source_params, "field": field},
        )
    ).all()
    top = [{"label": str(row.label), "count": int(row.n)} for row in grouped[:12]]
    shown = sum(item["count"] for item in top)
    other = total - shown
    if other > 0:
        top.append({"label": "Other", "count": other})
    return {
        "layerId": str(layer.id),
        "field": field,
        "chartType": "categorical",
        "coverage": "all",
        "total": total,
        "bins": top,
    }


async def get_layer_chart(
    db: AsyncSession,
    project: Project,
    layer_id: UUID,
    *,
    field: str,
    chart_type: str = "categorical",
    limit_bins: int = 24,
) -> dict[str, Any]:
    layer = await _owned_layer(db, project, layer_id)
    try:
        full = await _chart_all_stored_rows(db, layer, field, bins=min(limit_bins, 12))
    except DBAPIError:
        await db.rollback()
        full = None
    if full is not None:
        return full
    attrs = await get_layer_attributes(db, project, layer_id, limit=2000)
    values = []
    for row in attrs["rows"]:
        if field in row:
            values.append(row[field])

    if chart_type == "histogram":
        nums = []
        for v in values:
            try:
                nums.append(float(v))
            except (TypeError, ValueError):
                continue
        if not nums:
            return {
                "layerId": str(layer_id),
                "field": field,
                "chartType": "histogram",
                "bins": [],
            }
        lo, hi = min(nums), max(nums)
        if lo == hi:
            return {
                "layerId": str(layer_id),
                "field": field,
                "chartType": "histogram",
                "bins": [{"label": str(lo), "count": len(nums)}],
            }
        n = min(limit_bins, 12)
        width = (hi - lo) / n
        bins = [
            {
                "label": f"{lo + i * width:.3g}–{lo + (i + 1) * width:.3g}",
                "count": 0,
            }
            for i in range(n)
        ]
        for x in nums:
            idx = min(n - 1, int((x - lo) / width))
            bins[idx]["count"] += 1
        return {
            "layerId": str(layer_id),
            "field": field,
            "chartType": "histogram",
            "bins": bins,
        }

    # categorical counts
    counts: dict[str, int] = {}
    for v in values:
        key = "null" if v is None else str(v)
        counts[key] = counts.get(key, 0) + 1
    items = sorted(counts.items(), key=lambda kv: (-kv[1], kv[0]))[:limit_bins]
    return {
        "layerId": str(layer_id),
        "field": field,
        "chartType": "categorical",
        "bins": [{"label": k, "count": c} for k, c in items],
    }


async def sample_layer_properties(
    db: AsyncSession,
    project: Project,
    layer_id: UUID,
    *,
    limit: int = 2000,
) -> dict[str, Any]:
    """A random slice of stored properties, for columns that are not in PostGIS."""
    layer = await _owned_layer(db, project, layer_id)
    try:
        source = await _chart_row_source(db, layer)
    except DBAPIError:
        await db.rollback()
        source = None
    if source is None:
        attrs = await get_layer_attributes(db, project, layer_id, limit=limit)
        rows = attrs.get("rows") or []
        return {
            "rows": rows,
            "total": int(attrs.get("totalFeatures") or len(rows)),
            "coverage": "page",
        }
    source_sql, source_params = source
    try:
        total = int(
            await db.scalar(text(f"SELECT count(*)::int {source_sql}"), source_params) or 0
        )
        result = await db.execute(
            text(
                f"""
                SELECT f.properties AS properties
                {source_sql}
                ORDER BY random()
                LIMIT :lim
                """
            ),
            {**source_params, "lim": limit},
        )
    except DBAPIError:
        await db.rollback()
        attrs = await get_layer_attributes(db, project, layer_id, limit=limit)
        rows = attrs.get("rows") or []
        return {
            "rows": rows,
            "total": int(attrs.get("totalFeatures") or len(rows)),
            "coverage": "page",
        }
    rows: list[dict[str, Any]] = []
    for record in result.mappings():
        props = record["properties"] or {}
        if isinstance(props, str):
            props = json.loads(props)
        if isinstance(props, dict):
            rows.append(dict(props))
    return {"rows": rows, "total": total, "coverage": "sample"}
