"""Unified lifecycle for maps, Collections, and hosted MapLibre services."""

from __future__ import annotations

import hashlib
import json
import secrets
from datetime import datetime, timezone
from typing import Any
from uuid import UUID, uuid4

from fastapi import HTTPException, status
from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import (
    ExportCollectionItem,
    ExportPublication,
    ExportPublicationVersion,
    ExportVersionFeature,
    ExportVersionLayer,
    User,
)

PUBLICATION_KINDS = {"map", "collection", "hosted_layer"}
VISIBILITIES = {"private", "unlisted", "public"}


def clean_slug(slug: str, prefix: str) -> str:
    clean = "".join(
        char if char.isalnum() or char in "-_" else "-"
        for char in (slug or "").strip()
    ).strip("-")[:120]
    return clean or f"{prefix}-{secrets.token_urlsafe(8).lower()}"


def content_hash(document: dict[str, Any]) -> str:
    raw = json.dumps(
        document, sort_keys=True, separators=(",", ":"), default=str
    ).encode("utf-8")
    return hashlib.sha256(raw).hexdigest()


def share_from_document(document: dict[str, Any]) -> tuple[str, bool, bool]:
    share = document.get("share")
    share = share if isinstance(share, dict) else {}
    visibility = str(share.get("visibility") or "private")
    if visibility not in VISIBILITIES:
        visibility = "private"
    require = bool(share.get("requireSiSignIn")) and visibility == "unlisted"
    show = bool(share.get("showInSearch")) and visibility == "public"
    return visibility, require, show


def can_view_publication(
    publication: ExportPublication,
    viewer: User | None,
    *,
    capability_key: str | None = None,
) -> bool:
    if viewer and viewer.id == publication.owner_id:
        return True
    if publication.status != "published":
        return False
    if publication.visibility == "private":
        return False
    if publication.visibility == "public":
        return True
    if publication.capability_key and capability_key == publication.capability_key:
        return not publication.require_si_sign_in or viewer is not None
    # Browser map/collection slugs remain capability-like for compatibility.
    if publication.kind in {"map", "collection"}:
        return not publication.require_si_sign_in or viewer is not None
    return False


def publication_path(publication: ExportPublication) -> str:
    if publication.kind == "map":
        return f"/m/{publication.slug}"
    if publication.kind == "collection":
        return f"/c/{publication.slug}"
    key = f"/t/{publication.capability_key}" if publication.capability_key else ""
    return f"/api/hosted-layers/{publication.slug}{key}"


async def get_owned_publication(
    db: AsyncSession,
    publication_id: UUID,
    user: User,
) -> ExportPublication:
    row = await db.get(ExportPublication, publication_id)
    if row is None:
        raise HTTPException(status_code=404, detail="Publication not found")
    if row.owner_id != user.id:
        raise HTTPException(status_code=403, detail="Not allowed")
    return row


async def current_version(
    db: AsyncSession,
    publication: ExportPublication,
) -> ExportPublicationVersion | None:
    if not publication.current_version_id:
        return None
    return await db.get(ExportPublicationVersion, publication.current_version_id)


async def _freeze_layers(
    db: AsyncSession,
    version: ExportPublicationVersion,
    document: dict[str, Any],
) -> None:
    if not isinstance(document.get("mapBlock"), dict):
        return
    map_block = document["mapBlock"]
    stack = map_block.get("stack") if isinstance(map_block.get("stack"), list) else []
    overlays = (
        document.get("overlays") if isinstance(document.get("overlays"), list) else []
    )
    overlay_by_layer: dict[str, dict[str, Any]] = {}
    for overlay in overlays:
        if isinstance(overlay, dict) and overlay.get("projectLayerId"):
            overlay_by_layer[str(overlay["projectLayerId"])] = overlay

    layer_ids = [
        str(item.get("projectLayerId"))
        for item in stack
        if isinstance(item, dict) and item.get("projectLayerId")
    ]
    for overlay in overlays:
        if isinstance(overlay, dict) and overlay.get("projectLayerId"):
            layer_id = str(overlay["projectLayerId"])
            if layer_id not in layer_ids:
                layer_ids.append(layer_id)

    styles = map_block.get("layerStyles")
    styles = styles if isinstance(styles, dict) else {}
    for index, layer_id in enumerate(layer_ids):
        stack_item = next(
            (
                item
                for item in stack
                if isinstance(item, dict)
                and str(item.get("projectLayerId")) == layer_id
            ),
            {},
        )
        overlay = overlay_by_layer.get(layer_id) or {}
        source_name = f"layer-{index + 1}"
        layer = ExportVersionLayer(
            id=uuid4(),
            version_id=version.id,
            source_layer_id=layer_id,
            source_layer_name=source_name,
            title=str(stack_item.get("title") or layer_id),
            sort_order=index,
            visible=bool(stack_item.get("visible", overlay.get("visible", True))),
            style=(
                styles.get(layer_id)
                if isinstance(styles.get(layer_id), dict)
                else overlay.get("style") or {}
            ),
            metadata_json={
                "color": overlay.get("color"),
                "kind": overlay.get("kind"),
            },
        )
        db.add(layer)
        await db.flush()
        data = overlay.get("data")
        features = data.get("features") if isinstance(data, dict) else []
        for feature in features if isinstance(features, list) else []:
            if not isinstance(feature, dict) or not isinstance(feature.get("geometry"), dict):
                continue
            db.add(
                ExportVersionFeature(
                    id=uuid4(),
                    version_layer_id=layer.id,
                    feature_key=(
                        str(feature.get("id"))[:200]
                        if feature.get("id") is not None
                        else None
                    ),
                    geometry=feature["geometry"],
                    properties=(
                        feature.get("properties")
                        if isinstance(feature.get("properties"), dict)
                        else {}
                    ),
                )
            )


async def create_version(
    db: AsyncSession,
    publication: ExportPublication,
    document: dict[str, Any],
) -> ExportPublicationVersion:
    latest = await db.scalar(
        select(func.max(ExportPublicationVersion.version_number)).where(
            ExportPublicationVersion.publication_id == publication.id
        )
    )
    version = ExportPublicationVersion(
        id=uuid4(),
        publication_id=publication.id,
        version_number=int(latest or 0) + 1,
        document=document,
        content_hash=content_hash(document),
    )
    db.add(version)
    await db.flush()
    if publication.kind in {"map", "hosted_layer"}:
        await _freeze_layers(db, version, document)
    publication.current_version_id = version.id
    return version


async def publish_document(
    db: AsyncSession,
    *,
    user: User,
    kind: str,
    slug: str,
    document: dict[str, Any],
    source_asset_id: UUID | None = None,
    metadata: dict[str, Any] | None = None,
) -> tuple[ExportPublication, ExportPublicationVersion]:
    if kind not in PUBLICATION_KINDS:
        raise HTTPException(status_code=400, detail="Invalid publication kind")
    prefix = {"map": "map", "collection": "collection", "hosted_layer": "layer"}[kind]
    clean = clean_slug(slug, prefix)
    row = await db.scalar(
        select(ExportPublication).where(
            ExportPublication.kind == kind,
            ExportPublication.slug == clean,
        )
    )
    if row and row.owner_id != user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Slug already owned by another user",
        )
    visibility, require, show = share_from_document(document)
    now = datetime.now(timezone.utc)
    title = str(document.get("title") or kind.replace("_", " ").title())[:300]
    if row is None:
        row = ExportPublication(
            id=uuid4(),
            owner_id=user.id,
            source_asset_id=source_asset_id,
            kind=kind,
            slug=clean,
            title=title,
            description=(
                str(document.get("description"))[:4000]
                if document.get("description")
                else None
            ),
            author=str(document.get("author"))[:200] if document.get("author") else None,
            status="published",
            visibility=visibility,
            require_si_sign_in=require,
            show_in_search=show,
            capability_key=(
                secrets.token_urlsafe(32)
                if visibility == "unlisted" and kind == "hosted_layer"
                else None
            ),
            metadata_json=metadata or {},
            published_at=now,
        )
        db.add(row)
        await db.flush()
    else:
        row.source_asset_id = source_asset_id or row.source_asset_id
        row.title = title
        row.description = (
            str(document.get("description"))[:4000]
            if document.get("description")
            else row.description
        )
        row.author = str(document.get("author"))[:200] if document.get("author") else row.author
        row.status = "published"
        row.visibility = visibility
        row.require_si_sign_in = require
        row.show_in_search = show
        row.offline_at = None
        row.published_at = now
        if visibility == "unlisted" and kind == "hosted_layer" and not row.capability_key:
            row.capability_key = secrets.token_urlsafe(32)
        row.metadata_json = {**(row.metadata_json or {}), **(metadata or {})}
    version = await create_version(db, row, document)
    await db.flush()
    return row, version


async def replace_collection_items(
    db: AsyncSession,
    collection: ExportPublication,
    items: list[tuple[ExportPublication, ExportPublicationVersion, str | None]],
) -> None:
    await db.execute(
        delete(ExportCollectionItem).where(
            ExportCollectionItem.collection_publication_id == collection.id
        )
    )
    for index, (map_pub, version, title) in enumerate(items):
        db.add(
            ExportCollectionItem(
                id=uuid4(),
                collection_publication_id=collection.id,
                map_publication_id=map_pub.id,
                map_version_id=version.id,
                sort_order=index,
                title_override=title,
            )
        )
    await db.flush()


async def set_offline(
    db: AsyncSession,
    publication: ExportPublication,
    offline: bool,
) -> None:
    publication.status = "offline" if offline else "published"
    publication.offline_at = datetime.now(timezone.utc) if offline else None
    await db.flush()


async def rotate_capability_key(
    db: AsyncSession,
    publication: ExportPublication,
) -> str:
    publication.capability_key = secrets.token_urlsafe(32)
    await db.flush()
    return publication.capability_key
