"""Serve a hosted plug-in results site.

Owner requests use the same bearer auth as projects. Unlisted links carry a token
in the path so the frame can load files without the platform session cookie.
HTML opened as a top-level document redirects to the viewer. The viewer frames
this host with allow-scripts, allow-modals, allow-downloads, and allow-popups.
allow-same-origin is added only when the host is not the app host, so the
site's blob worker shares its origin and the session cookie is not sent.
"""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import Response
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import get_current_user
from app.config import get_settings
from app.db import get_db
from app.models import PluginRun, User
from app.plugins.paths import validate_run_id
from app.plugins.site_bundle import (
    RangeNotSatisfiable,
    bundle_origin,
    content_type_for,
    decide_access,
    resolve_range,
    security_headers,
    site_object_key,
)
from app.services.artifact_storage import get_artifact_storage
from app.services.project_access import accessible_project

router = APIRouter(tags=["plugin-results"])

_CORS = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
    "Access-Control-Allow-Headers": "Range",
    "Access-Control-Expose-Headers": "Accept-Ranges, Content-Range, Content-Length, Content-Type",
    "Access-Control-Max-Age": "600",
}


async def load_run(db: AsyncSession, run_id: str) -> PluginRun | None:
    try:
        validate_run_id(run_id)
    except ValueError:
        return None
    return await db.get(PluginRun, run_id)


def _preflight() -> Response:
    return Response(status_code=204, headers=_CORS)


def _redirect(run_id: str, token: str) -> Response:
    web = get_settings().public_web_url.rstrip("/")
    return Response(
        status_code=302,
        headers={
            "Location": f"{web}/plugin-results/{run_id}/view?t={token}",
            "Referrer-Policy": "no-referrer",
            "Cache-Control": "private, no-store",
            **_CORS,
        },
    )


async def _read(key: str, header: str | None) -> tuple[int, bytes, dict[str, str]]:
    storage = get_artifact_storage()
    path = storage.local_path(key)
    if path is not None:
        size = path.stat().st_size
        try:
            span = resolve_range(header, size)
        except RangeNotSatisfiable as exc:
            return 416, b"", {"Content-Range": f"bytes */{exc.size}", "Accept-Ranges": "bytes"}
        with path.open("rb") as handle:
            if span is None:
                body = handle.read()
                return 200, body, {"Accept-Ranges": "bytes"}
            start, end = span
            handle.seek(start)
            body = handle.read(end - start + 1)
            return 206, body, {"Accept-Ranges": "bytes", "Content-Range": f"bytes {start}-{end}/{size}"}
    try:
        data = await storage.get(key)
    except Exception as exc:
        raise HTTPException(status_code=404, detail="Not found") from exc
    try:
        span = resolve_range(header, len(data))
    except RangeNotSatisfiable as exc:
        return 416, b"", {"Content-Range": f"bytes */{exc.size}", "Accept-Ranges": "bytes"}
    if span is None:
        return 200, data, {"Accept-Ranges": "bytes"}
    start, end = span
    return (
        206,
        data[start : end + 1],
        {"Accept-Ranges": "bytes", "Content-Range": f"bytes {start}-{end}/{len(data)}"},
    )


async def _serve(
    request: Request,
    run_id: str,
    file_path: str,
    *,
    db: AsyncSession,
    token: str | None,
    user: User | None,
) -> Response:
    if request.method == "OPTIONS":
        return _preflight()
    row = await load_run(db, run_id)
    meta = row.result_site_json if row is not None and isinstance(row.result_site_json, dict) else None
    try:
        decide_access(meta, token=token, user_id=str(user.id) if user is not None else None)
    except PermissionError:
        raise HTTPException(status_code=404, detail="Not found") from None
    if user is not None and row is not None:
        await accessible_project(db, row.project_id, user)
    assert isinstance(meta, dict)
    rel = "index.html" if file_path.strip("/") == "" else file_path.strip("/")
    try:
        key = site_object_key(run_id, rel)
    except Exception as exc:
        raise HTTPException(status_code=404, detail="Not found") from exc
    origin = bundle_origin(request.headers.get("x-plugin-site-origin"), get_settings().public_web_url)
    used = token or str(meta.get("ownerToken") or "")
    if rel.endswith(".html") and request.headers.get("sec-fetch-dest") != "iframe":
        return _redirect(run_id, used)
    status, body, range_headers = await _read(key, request.headers.get("range"))
    headers = {**security_headers(meta, origin=origin), **range_headers, **_CORS}
    if request.method == "HEAD":
        body = b""
    return Response(content=body, status_code=status, media_type=content_type_for(rel), headers=headers)


@router.api_route("/plugin-results/{run_id}/s/{token}/{file_path:path}", methods=["GET", "HEAD", "OPTIONS"])
@router.api_route("/plugin-results/{run_id}/s/{token}", methods=["GET", "HEAD", "OPTIONS"])
async def serve_with_token(
    request: Request,
    run_id: str,
    token: str,
    file_path: str = "",
    db: AsyncSession = Depends(get_db),
) -> Response:
    return await _serve(request, run_id, file_path, db=db, token=token, user=None)


@router.api_route("/plugin-results/{run_id}/{file_path:path}", methods=["GET", "HEAD", "OPTIONS"])
@router.api_route("/plugin-results/{run_id}", methods=["GET", "HEAD", "OPTIONS"])
async def serve_for_owner(
    request: Request,
    run_id: str,
    file_path: str = "",
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> Response:
    return await _serve(request, run_id, file_path, db=db, token=None, user=user)
