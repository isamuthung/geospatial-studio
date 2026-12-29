"""Reuse the encoded answer for a project layer until its rows change.

A map or table request used to rebuild every feature each time. The answer is
now kept compressed, keyed by a fingerprint of what it was built from, so an
unchanged layer is a lookup and a changed one can never return old rows.
"""

from __future__ import annotations

import asyncio
import gzip
import hashlib
import json
from collections import OrderedDict
from collections.abc import Awaitable, Callable
from typing import Any
from uuid import UUID

from fastapi import Request, Response
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

MAX_BYTES = 128 * 1024 * 1024
_CACHE: OrderedDict[str, bytes] = OrderedDict()
_cache_bytes = 0


def clear() -> None:
    global _cache_bytes
    _CACHE.clear()
    _cache_bytes = 0


def _get(key: str) -> bytes | None:
    body = _CACHE.get(key)
    if body is not None:
        _CACHE.move_to_end(key)
    return body


def _put(key: str, body: bytes) -> None:
    global _cache_bytes
    if len(body) > MAX_BYTES // 4:
        return
    old = _CACHE.pop(key, None)
    _cache_bytes += len(body) - (len(old) if old else 0)
    _CACHE[key] = body
    while _cache_bytes > MAX_BYTES:
        _, dropped = _CACHE.popitem(last=False)
        _cache_bytes -= len(dropped)


async def layer_fingerprint(db: AsyncSession, project_id: UUID, layer_id: UUID) -> str | None:
    """Changes whenever the layer record or any of its stored rows change.

    ``xmin`` is the transaction that wrote a row, so an edit is seen without
    every writer having to remember to bump a version. None means the layer
    keeps no rows of its own and its answer must be built each time.
    """
    row = (
        await db.execute(
            text(
                """
                SELECT l.xmin::text AS layer_tx, p.xmin::text AS project_tx,
                       (SELECT xmin::text FROM catalog_sources c
                        WHERE c.id = l.catalog_source_id) AS source_tx,
                       f.n, f.newest, f.total
                FROM project_layers l
                JOIN projects p ON p.id = l.project_id
                CROSS JOIN LATERAL (
                  SELECT count(*) AS n,
                         max(xmin::text::bigint) AS newest,
                         sum(xmin::text::bigint) AS total
                  FROM project_layer_features
                  WHERE project_layer_id = l.id
                ) f
                WHERE l.id = CAST(:lid AS uuid) AND l.project_id = CAST(:pid AS uuid)
                """
            ),
            {"lid": str(layer_id), "pid": str(project_id)},
        )
    ).one_or_none()
    if row is None or not row.n:
        return None
    return ":".join(str(part) for part in row)


def _plain(value: Any) -> Any:
    return value.isoformat() if hasattr(value, "isoformat") else str(value)


def _encode(data: dict[str, Any]) -> bytes:
    raw = json.dumps(data, separators=(",", ":"), ensure_ascii=False, default=_plain)
    return gzip.compress(raw.encode(), compresslevel=3)


def _reply(request: Request, body: bytes, headers: dict[str, str]) -> Response:
    if "gzip" in request.headers.get("accept-encoding", ""):
        return Response(
            body,
            media_type="application/json",
            headers={**headers, "Content-Encoding": "gzip"},
        )
    return Response(gzip.decompress(body), media_type="application/json", headers=headers)


async def cached_layer_json(
    request: Request,
    db: AsyncSession,
    *,
    project_id: UUID,
    layer_id: UUID,
    variant: str,
    build: Callable[[], Awaitable[dict[str, Any]]],
) -> Response:
    """Answer from the cache, with 304 when the browser already has this version."""
    before = await layer_fingerprint(db, project_id, layer_id)
    headers = {"Cache-Control": "private, no-cache", "Vary": "Accept-Encoding"}
    key = ""
    if before is not None:
        key = hashlib.sha256(f"1|{layer_id}|{variant}|{before}".encode()).hexdigest()
        headers["ETag"] = f'W/"{key[:32]}"'
        if headers["ETag"] in request.headers.get("if-none-match", ""):
            return Response(status_code=304, headers=headers)
        body = _get(key)
        if body is not None:
            return _reply(request, body, headers)

    data = await build()
    # Encoding a large layer takes long enough to stall every other request.
    body = await asyncio.to_thread(_encode, data)
    if before is not None:
        # A write during the build would pair new rows with the old key.
        if await layer_fingerprint(db, project_id, layer_id) == before:
            _put(key, body)
        else:
            headers.pop("ETag", None)
    return _reply(request, body, headers)
