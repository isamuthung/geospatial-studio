"""Compatibility routes for standalone maps and Collections.

Storage is unified in export_publications/export_publication_versions while
existing /maps and /map-collections API contracts and public links remain.
"""

from __future__ import annotations

from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import LOCAL_USER_EMAIL, get_current_user
from app.db import get_db
from app.models import (
    ExportCollectionItem,
    ExportAsset,
    ExportPublication,
    ExportPublicationVersion,
    Project,
    ProjectLayer,
    User,
)
from app.schemas import (
    MapCollectionOut,
    MapCollectionPublishIn,
    MapPublicationOut,
    MapPublishIn,
)
from app.services.clip import get_layer_export_geojson, get_layer_geojson
from app.services.published_map_tiles import (
    geometry_family,
    layer_size_sample,
    polygon_min_zoom,
    published_layer_tile,
    should_serve_as_tiles,
    tile_template,
)
from app.services.export_publications import (
    can_view_publication,
    publish_document,
    replace_collection_items,
)

router = APIRouter(tags=["published-maps"])


async def get_optional_user(user: User = Depends(get_current_user)) -> User | None:
    return user


async def _version(
    db: AsyncSession, row: ExportPublication
) -> ExportPublicationVersion:
    version = (
        await db.get(ExportPublicationVersion, row.current_version_id)
        if row.current_version_id
        else None
    )
    if version is None:
        raise HTTPException(status_code=404, detail="Published version not found")
    return version


def _project_meta(row: ExportPublication) -> tuple[UUID | None, str | None]:
    meta = row.metadata_json or {}
    raw_id = meta.get("projectId") or meta.get("legacyProjectId")
    try:
        project_id = UUID(str(raw_id)) if raw_id else None
    except ValueError:
        project_id = None
    return project_id, meta.get("projectName") or meta.get("legacyProjectName")


def _slim_document_for_response(document: dict) -> dict:
    """Avoid returning multi-MB GeoJSON blobs in publish responses."""
    slim = dict(document or {})
    overlays = slim.get("overlays")
    if isinstance(overlays, list):
        slim["overlays"] = [
            {
                **ov,
                "data": {
                    "type": "FeatureCollection",
                    "features": [],
                    "featureCount": len((ov.get("data") or {}).get("features") or [])
                    if isinstance(ov.get("data"), dict)
                    else 0,
                },
            }
            if isinstance(ov, dict)
            else ov
            for ov in overlays
        ]
    return slim


def _inspect_fields_from_features(features: list) -> list[str]:
    field_names: set[str] = set()
    for feat in features[:80]:
        if not isinstance(feat, dict):
            continue
        props = feat.get("properties")
        if not isinstance(props, dict):
            continue
        for key in props:
            if isinstance(key, str) and not key.startswith("__"):
                field_names.add(key)
    return sorted(field_names)


def _layer_on_document(document: dict, layer_id: str) -> bool:
    overlays = document.get("overlays")
    if not isinstance(overlays, list):
        return False
    want = layer_id.lower()
    for overlay in overlays:
        if isinstance(overlay, dict) and str(overlay.get("projectLayerId") or "").lower() == want:
            return True
    return False


def _as_tile_overlay(
    overlay: dict,
    *,
    slug: str,
    layer_id: UUID,
    feature_count: int,
    sample_bytes: int,
    geom_type: str | None,
) -> dict | None:
    """Point a large layer at tiles. Smaller layers, and missing samples, stay embedded."""
    if sample_bytes <= 0 or feature_count <= 0:
        return None
    if not should_serve_as_tiles(feature_count, feature_count * sample_bytes):
        return None
    family = geometry_family(geom_type)
    next_ov = dict(overlay)
    next_ov["kind"] = "vector"
    next_ov["vectorGeometry"] = family
    next_ov["vectorAttributes"] = True
    next_ov["vectorTiles"] = [tile_template(slug, str(layer_id))]
    next_ov["data"] = {"type": "FeatureCollection", "features": []}
    if family == "polygon":
        next_ov["vectorMinZoom"] = polygon_min_zoom(next_ov.get("vectorMinZoom"))
    return next_ov


async def _hydrate_one_overlay(
    db: AsyncSession,
    project: Project,
    overlay: dict,
    *,
    slug: str | None = None,
) -> dict:
    next_ov = dict(overlay)
    if next_ov.get("kind") == "markers":
        return next_ov
    layer_raw = next_ov.get("projectLayerId")
    if not layer_raw:
        return next_ov
    try:
        layer_id = UUID(str(layer_raw))
    except ValueError:
        return next_ov
    layer = await db.get(ProjectLayer, layer_id)
    if layer is not None and layer.project_id == project.id and slug:
        sample_bytes, geom_type = await layer_size_sample(db, str(layer_id))
        tiled = _as_tile_overlay(
            next_ov,
            slug=slug,
            layer_id=layer_id,
            feature_count=int(layer.feature_count or 0),
            sample_bytes=sample_bytes,
            geom_type=geom_type,
        )
        if tiled is not None:
            return tiled
    try:
        geojson = await get_layer_export_geojson(db, project, layer_id)
    except Exception:
        try:
            geojson = await get_layer_geojson(
                db, project, layer_id, simplify=None, limit=50_000
            )
        except Exception:
            return next_ov
    features_out = geojson.get("features") or []
    if not isinstance(features_out, list) or not features_out:
        return next_ov
    next_ov["data"] = {
        "type": "FeatureCollection",
        "features": features_out,
    }
    field_names = _inspect_fields_from_features(features_out)
    if field_names:
        inspect = (
            dict(next_ov["inspect"])
            if isinstance(next_ov.get("inspect"), dict)
            else {}
        )
        if not inspect.get("allFields"):
            inspect["allFields"] = field_names
        if inspect.get("visibleFields") is None:
            inspect["visibleFields"] = field_names
        next_ov["inspect"] = inspect
    return next_ov


async def _hydrate_map_document(
    db: AsyncSession,
    *,
    project_id: UUID | None,
    document: dict,
    user: User | None = None,
    require_owner: bool = True,
    slug: str | None = None,
) -> dict:
    """Replace data-overlay GeoJSON with export-LOD catalog (or clip) geometry."""
    if not project_id:
        return document
    project = await db.get(Project, project_id)
    if project is None:
        return document
    if require_owner and (user is None or project.owner_id != user.id):
        return document
    overlays = document.get("overlays")
    if not isinstance(overlays, list):
        return document
    hydrated: list = []
    for overlay in overlays:
        if isinstance(overlay, dict):
            hydrated.append(
                await _hydrate_one_overlay(db, project, overlay, slug=slug)
            )
        else:
            hydrated.append(overlay)
    out = dict(document)
    out["overlays"] = hydrated
    return out


_PLACEHOLDER_AUTHORS = {
    "geospatial intelligence user",
    "geospatial-intelligence user",
    # Back-compat: maps authored before the Geospatial rename.
    "spatial intelligence user",
    "spatial-intelligence user",
}


def _usable_author(value: str | None) -> str | None:
    name = (value or "").strip()
    if name and name.lower() not in _PLACEHOLDER_AUTHORS:
        return name
    return None


def _fallback_author(user: User | None) -> str | None:
    if user is None:
        return None
    named = _usable_author(user.display_name)
    if named or user.email == LOCAL_USER_EMAIL:
        return named
    return (
        (user.email or "").strip().split("@")[0] or None
    )


async def _resolved_author(db: AsyncSession, row: ExportPublication) -> str | None:
    stored = _usable_author(row.author)
    if stored:
        return stored
    owner = await db.get(User, row.owner_id)
    return _fallback_author(owner) or stored


async def _map_out(
    row: ExportPublication,
    version: ExportPublicationVersion,
    viewer: User | None,
    db: AsyncSession | None = None,
) -> MapPublicationOut:
    project_id, project_name = _project_meta(row)
    author = row.author
    if db is not None:
        author = await _resolved_author(db, row)
    return MapPublicationOut(
        id=row.id,
        slug=row.slug,
        title=row.title,
        visibility=row.visibility,
        requireSiSignIn=row.require_si_sign_in,
        showInSearch=row.show_in_search,
        publishedAt=row.published_at or row.created_at,
        updatedAt=row.updated_at,
        projectId=project_id,
        projectName=project_name,
        ownerId=row.owner_id,
        isOwner=bool(viewer and viewer.id == row.owner_id),
        document=version.document or {},
        description=row.description,
        author=author,
        status=row.status,
        version=version.version_number,
    )


def _collection_out(
    row: ExportPublication,
    version: ExportPublicationVersion,
    viewer: User | None,
    document: dict | None = None,
) -> MapCollectionOut:
    project_id, project_name = _project_meta(row)
    return MapCollectionOut(
        id=row.id,
        slug=row.slug,
        title=row.title,
        visibility=row.visibility,
        requireSiSignIn=row.require_si_sign_in,
        showInSearch=row.show_in_search,
        publishedAt=row.published_at or row.created_at,
        updatedAt=row.updated_at,
        projectId=project_id,
        projectName=project_name,
        ownerId=row.owner_id,
        isOwner=bool(viewer and viewer.id == row.owner_id),
        document=document if document is not None else (version.document or {}),
        description=row.description,
        author=row.author,
        status=row.status,
        version=version.version_number,
    )


@router.post("/maps/{slug}/publish", response_model=MapPublicationOut)
async def publish_map(
    slug: str,
    body: MapPublishIn,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> MapPublicationOut:
    source_asset_id = None
    source_block_id = body.document.get("sourceMapBlockId")
    if body.projectId and source_block_id:
        source_asset_id = await db.scalar(
            select(ExportAsset.id).where(
                ExportAsset.owner_id == user.id,
                ExportAsset.project_id == body.projectId,
                ExportAsset.source_block_id == str(source_block_id),
                ExportAsset.asset_type == "map",
                ExportAsset.active.is_(True),
            )
        )
    try:
        document = await _hydrate_map_document(
            db,
            project_id=body.projectId,
            document=dict(body.document),
            user=user,
            slug=slug,
        )
        if not str(document.get("author") or "").strip():
            document["author"] = _fallback_author(user)
        row, version = await publish_document(
            db,
            user=user,
            kind="map",
            slug=slug,
            document=document,
            source_asset_id=source_asset_id,
            metadata={
                "projectId": str(body.projectId) if body.projectId else None,
                "projectName": body.projectName,
            },
        )
        # Flush in publish_document expires server onupdate cols (updated_at).
        await db.refresh(row)
        out = await _map_out(row, version, user, db)
        out.document = _slim_document_for_response(out.document)
        await db.commit()
        return out
    except HTTPException:
        await db.rollback()
        raise
    except Exception as exc:
        await db.rollback()
        raise HTTPException(
            status_code=500,
            detail=f"Publish Failed: {exc.__class__.__name__}: {exc}",
        ) from exc


@router.get("/maps/{slug}", response_model=MapPublicationOut)
async def get_map(
    slug: str,
    version: int | None = None,
    db: AsyncSession = Depends(get_db),
    viewer: User | None = Depends(get_optional_user),
) -> MapPublicationOut:
    row = await db.scalar(
        select(ExportPublication).where(
            ExportPublication.kind == "map", ExportPublication.slug == slug
        )
    )
    if row is None:
        raise HTTPException(status_code=404, detail="Map not found")
    if not can_view_publication(row, viewer):
        raise HTTPException(status_code=403, detail="Not allowed to view this map")
    selected_version = (
        await db.scalar(
            select(ExportPublicationVersion).where(
                ExportPublicationVersion.publication_id == row.id,
                ExportPublicationVersion.version_number == version,
            )
        )
        if version is not None
        else await _version(db, row)
    )
    if selected_version is None:
        raise HTTPException(status_code=404, detail="Map version not found")
    out = await _map_out(row, selected_version, viewer, db)
    project_id, _project_name = _project_meta(row)
    out.document = await _hydrate_map_document(
        db,
        project_id=project_id,
        document=dict(out.document or {}),
        require_owner=False,
        slug=slug,
    )
    return out


@router.get("/maps/{slug}/layers/{layer_id}/tiles/{z}/{x}/{y}.mvt")
async def map_layer_tile(
    slug: str,
    layer_id: UUID,
    z: int,
    x: int,
    y: int,
    db: AsyncSession = Depends(get_db),
    viewer: User | None = Depends(get_optional_user),
    focus: str | None = Query(default=None),
) -> Response:
    """Public tile for one layer on a map the viewer is allowed to open."""
    # Close-zoom requests append focus=1. Every published tile already has attributes.
    _ = focus
    row = await db.scalar(
        select(ExportPublication).where(
            ExportPublication.kind == "map", ExportPublication.slug == slug
        )
    )
    if row is None:
        raise HTTPException(status_code=404, detail="Map not found")
    if not can_view_publication(row, viewer):
        raise HTTPException(status_code=403, detail="Not allowed to view this map")
    version = await _version(db, row)
    if version is None or not _layer_on_document(version.document or {}, str(layer_id)):
        raise HTTPException(status_code=404, detail="Layer not on this map")
    project_id, _project_name = _project_meta(row)
    layer = await db.get(ProjectLayer, layer_id)
    if layer is None or project_id is None or layer.project_id != project_id:
        raise HTTPException(status_code=404, detail="Layer not on this map")
    payload = await published_layer_tile(db, str(layer_id), z, x, y)
    if not payload:
        return Response(status_code=204)
    return Response(content=payload, media_type="application/vnd.mapbox-vector-tile")


@router.get("/maps", response_model=list[MapPublicationOut])
async def list_my_maps(
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> list[MapPublicationOut]:
    rows = (
        await db.scalars(
            select(ExportPublication)
            .where(
                ExportPublication.owner_id == user.id,
                ExportPublication.kind == "map",
            )
            .order_by(ExportPublication.updated_at.desc())
        )
    ).all()
    return [
        await _map_out(row, await _version(db, row), user, db) for row in rows
    ]


@router.post("/map-collections/{slug}/publish", response_model=MapCollectionOut)
async def publish_collection(
    slug: str,
    body: MapCollectionPublishIn,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> MapCollectionOut:
    row, version = await publish_document(
        db,
        user=user,
        kind="collection",
        slug=slug,
        document=body.document,
        metadata={
            "projectId": str(body.projectId) if body.projectId else None,
            "projectName": body.projectName,
        },
    )
    resolved: list[tuple[ExportPublication, ExportPublicationVersion, str | None]] = []
    for item in body.document.get("items") or []:
        if not isinstance(item, dict) or not item.get("mapSlug"):
            continue
        map_row = await db.scalar(
            select(ExportPublication).where(
                ExportPublication.owner_id == user.id,
                ExportPublication.kind == "map",
                ExportPublication.slug == str(item["mapSlug"]),
            )
        )
        if map_row and map_row.current_version_id:
            map_version = await db.get(
                ExportPublicationVersion, map_row.current_version_id
            )
            if map_version:
                resolved.append((map_row, map_version, item.get("title")))
    await replace_collection_items(db, row, resolved)
    # Flush expires server onupdate cols (updated_at) — refresh before response.
    await db.refresh(row)
    out = _collection_out(row, version, user)
    await db.commit()
    return out


@router.get("/map-collections/{slug}", response_model=MapCollectionOut)
async def get_collection(
    slug: str,
    db: AsyncSession = Depends(get_db),
    viewer: User | None = Depends(get_optional_user),
) -> MapCollectionOut:
    row = await db.scalar(
        select(ExportPublication).where(
            ExportPublication.kind == "collection",
            ExportPublication.slug == slug,
        )
    )
    if row is None:
        raise HTTPException(status_code=404, detail="Collection not found")
    if not can_view_publication(row, viewer):
        raise HTTPException(
            status_code=403, detail="Not allowed to view this collection"
        )
    version = await _version(db, row)
    document = dict(version.document or {})
    document_items = [
        dict(item) for item in document.get("items") or [] if isinstance(item, dict)
    ]
    frozen = (
        await db.execute(
            select(
                ExportCollectionItem.sort_order,
                ExportPublicationVersion.version_number,
            )
            .join(
                ExportPublicationVersion,
                ExportPublicationVersion.id == ExportCollectionItem.map_version_id,
            )
            .where(ExportCollectionItem.collection_publication_id == row.id)
            .order_by(ExportCollectionItem.sort_order)
        )
    ).all()
    for sort_order, version_number in frozen:
        if 0 <= sort_order < len(document_items):
            document_items[sort_order]["mapVersion"] = version_number
    document["items"] = document_items
    return _collection_out(row, version, viewer, document)


@router.get("/map-collections", response_model=list[MapCollectionOut])
async def list_my_collections(
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> list[MapCollectionOut]:
    rows = (
        await db.scalars(
            select(ExportPublication)
            .where(
                ExportPublication.owner_id == user.id,
                ExportPublication.kind == "collection",
            )
            .order_by(ExportPublication.updated_at.desc())
        )
    ).all()
    return [
        _collection_out(row, await _version(db, row), user) for row in rows
    ]
