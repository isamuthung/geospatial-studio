"""SHA-256 payload identity for catalog files and ArcGIS layer URLs.

Hashes are unique among successful ingestions inside one catalog scope (a
user's private library, the public catalog, or one Group catalog). Failed
empty rows do not count. Successful rasters and images (ingested,
coverageKind raster or image) count even with zero PostGIS features so a
second copy of the same GeoTIFF or ImageServer is
blocked. The same file may exist in private and public at the same time.
"""

from __future__ import annotations

import hashlib
from uuid import UUID

from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.catalog_document import normalize_arcgis_service_url
from app.models import CatalogSource, Visibility


class DuplicatePayloadError(ValueError):
    def __init__(self, match: CatalogSource, *, kind: str = "file"):
        self.match = match
        self.kind = kind
        title = match.display_title or match.layer_id
        if kind == "api":
            message = f"That Layer Link Is Already In This Catalog: {title}"
        else:
            message = f"That File Is Already In This Catalog: {title}"
        super().__init__(message)


def layer_payload_digest(file_digest: str, layer: str | None) -> str:
    """Same file, different geodatabase layer, is a different catalog source."""
    name = (layer or "").strip()
    base = (file_digest or "").strip().lower()
    if not name or len(base) != 64:
        return base
    return hashlib.sha256(f"{base}|{name}".encode("utf-8")).hexdigest()


def hash_file_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def hash_api_url(url: str) -> str:
    raw = (url or "").strip()
    if not raw:
        raise ValueError("Layer link is empty")
    try:
        norm = normalize_arcgis_service_url(raw).lower()
    except Exception:
        norm = raw.rstrip("/\\").lower()
    return hashlib.sha256(f"api|{norm}".encode("utf-8")).hexdigest()


def _as_visibility(value: Visibility | str | None) -> Visibility:
    if isinstance(value, Visibility):
        return value
    raw = str(value or "private").strip().lower()
    if raw == "public":
        return Visibility.public
    if raw == "group":
        return Visibility.group
    return Visibility.private


async def find_payload_duplicate(
    db: AsyncSession,
    *,
    payload_hash: str,
    visibility: Visibility | str,
    owner_id: UUID | None,
    group_id: UUID | None,
    exclude_id: UUID | None,
) -> CatalogSource | None:
    digest = (payload_hash or "").strip().lower()
    if len(digest) != 64:
        return None
    vis = _as_visibility(visibility)
    stmt = select(CatalogSource).where(
        CatalogSource.payload_hash == digest,
        CatalogSource.ingest_status == "ingested",
        or_(
            CatalogSource.feature_count > 0,
            CatalogSource.document["coverageKind"].astext.in_(["raster", "image"]),
        ),
    )
    if vis is Visibility.public:
        stmt = stmt.where(CatalogSource.visibility == Visibility.public)
    elif vis is Visibility.group:
        if group_id is None:
            return None
        stmt = stmt.where(
            CatalogSource.visibility == Visibility.group,
            CatalogSource.group_id == group_id,
        )
    else:
        if owner_id is None:
            return None
        stmt = stmt.where(
            CatalogSource.visibility == Visibility.private,
            CatalogSource.created_by == owner_id,
        )
    if exclude_id is not None:
        stmt = stmt.where(CatalogSource.id != exclude_id)
    return (await db.execute(stmt.limit(1))).scalar_one_or_none()


async def apply_payload_hash(
    db: AsyncSession,
    source: CatalogSource,
    payload_hash: str,
    *,
    kind: str = "file",
    visibility: Visibility | str | None = None,
    owner_id: UUID | None = None,
    group_id: UUID | None = None,
) -> None:
    digest = (payload_hash or "").strip().lower()
    if len(digest) != 64:
        raise ValueError("Payload hash is invalid")
    vis = visibility if visibility is not None else source.visibility
    owner = owner_id if owner_id is not None else source.created_by
    group = group_id if group_id is not None else getattr(source, "group_id", None)
    await _release_unsuccessful_payload_hashes(
        db,
        payload_hash=digest,
        visibility=vis,
        owner_id=owner,
        group_id=group,
        exclude_id=source.id,
    )
    match = await find_payload_duplicate(
        db,
        payload_hash=digest,
        visibility=vis,
        owner_id=owner,
        group_id=group,
        exclude_id=source.id,
    )
    if match is not None:
        raise DuplicatePayloadError(match, kind=kind)
    source.payload_hash = digest


async def _release_unsuccessful_payload_hashes(
    db: AsyncSession,
    *,
    payload_hash: str,
    visibility: Visibility | str | None,
    owner_id: UUID | None,
    group_id: UUID | None,
    exclude_id: UUID | None,
) -> None:
    """Drop hashes on failed / empty / timed-out rows so the same file can retry."""
    vis = _as_visibility(visibility)
    stmt = select(CatalogSource).where(
        CatalogSource.payload_hash == payload_hash,
        CatalogSource.ingest_status.notin_(("ingested", "ingesting")),
    )
    if vis is Visibility.public:
        stmt = stmt.where(CatalogSource.visibility == Visibility.public)
    elif vis is Visibility.group:
        if group_id is None:
            return
        stmt = stmt.where(
            CatalogSource.visibility == Visibility.group,
            CatalogSource.group_id == group_id,
        )
    else:
        if owner_id is None:
            return
        stmt = stmt.where(
            CatalogSource.visibility == Visibility.private,
            CatalogSource.created_by == owner_id,
        )
    if exclude_id is not None:
        stmt = stmt.where(CatalogSource.id != exclude_id)
    for row in (await db.execute(stmt)).scalars().all():
        row.payload_hash = None
