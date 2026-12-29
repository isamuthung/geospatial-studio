"""Save a derived layer as an ingested private catalog source.

Each project gets one private folder, created the first time a derived
layer is saved. Later derived layers from that project go in the same folder.
"""

from __future__ import annotations

import json
from typing import Any
from uuid import UUID, uuid4

from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import CatalogFolder, CatalogSource, Project, ProjectLayer, Visibility


def catalog_source_id_from_marker(raw: str | None) -> UUID | None:
    text_raw = raw or ""
    if not text_raw.startswith("{"):
        return None
    try:
        data = json.loads(text_raw)
    except json.JSONDecodeError:
        return None
    if not isinstance(data, dict):
        return None
    value = data.get("catalogSourceId")
    if not value:
        return None
    try:
        return UUID(str(value))
    except ValueError:
        return None


def remember_catalog_source(raw: str, source_id: UUID) -> str:
    data = json.loads(raw)
    if not isinstance(data, dict):
        data = {}
    data["catalogSourceId"] = str(source_id)
    return json.dumps(data, separators=(",", ":"))


def _geometry_kind(label: str | None) -> str:
    text_label = (label or "").upper()
    if "POINT" in text_label:
        return "point"
    if "LINE" in text_label:
        return "line"
    if "POLYGON" in text_label:
        return "polygon"
    return "polygon"


def _field_docs(properties: Any) -> list[dict[str, str]]:
    if not isinstance(properties, dict):
        return []
    fields: list[dict[str, str]] = []
    for key in properties:
        name = str(key).strip()
        if not name or name.startswith("__"):
            continue
        fields.append(
            {"name": name, "alias": "", "type": "string", "description": ""}
        )
    return fields


async def _project_folder(db: AsyncSession, project: Project) -> CatalogFolder:
    meta = dict(project.meta or {})
    raw_id = meta.get("catalogFolderId")
    if raw_id:
        try:
            folder = await db.get(CatalogFolder, UUID(str(raw_id)))
        except ValueError:
            folder = None
        if (
            folder is not None
            and folder.scope == "private"
            and folder.owner_id == project.owner_id
            and folder.archived_at is None
        ):
            return folder
    label = (project.name or "Project").strip()[:120] or "Project"
    existing = list(
        (
            await db.execute(
                select(CatalogFolder).where(
                    CatalogFolder.scope == "private",
                    CatalogFolder.owner_id == project.owner_id,
                    CatalogFolder.archived_at.is_(None),
                )
            )
        ).scalars().all()
    )
    taken = {row.name.casefold() for row in existing}
    candidate = label
    number = 2
    while candidate.casefold() in taken:
        suffix = f" {number}"
        candidate = f"{label[: 120 - len(suffix)]}{suffix}"
        number += 1
    folder = CatalogFolder(
        id=uuid4(),
        name=candidate,
        parent_id=None,
        scope="private",
        owner_id=project.owner_id,
        group_id=None,
        created_by=project.owner_id,
    )
    db.add(folder)
    await db.flush()
    project.meta = {**meta, "catalogFolderId": str(folder.id)}
    return folder


async def _load_or_create_source(
    db: AsyncSession,
    project: Project,
    layer: ProjectLayer,
    folder: CatalogFolder,
) -> CatalogSource:
    existing_id = catalog_source_id_from_marker(layer.error_message)
    source = await db.get(CatalogSource, existing_id) if existing_id else None
    title = (layer.display_title or "Derived layer").strip()[:300] or "Derived layer"
    if (
        source is not None
        and source.created_by == project.owner_id
        and source.visibility == Visibility.private
    ):
        source.display_title = title
        source.folder_id = folder.id
        return source
    layer_id = f"PRIV-{uuid4().hex[:12]}".upper()
    source = CatalogSource(
        id=uuid4(),
        layer_id=layer_id,
        display_title=title,
        original_title=title,
        description=f"Derived in {project.name}.",
        layer_key=None,
        source_type="spatial",
        dimension=None,
        groups=[],
        study_boundary=False,
        validated=False,
        status="published",
        visibility=Visibility.private,
        document={
            "layerId": layer_id,
            "displayTitle": title,
            "description": f"Derived in {project.name}.",
            "sourceType": "spatial",
            "coverageKind": "vector",
            "derivedFrom": {
                "projectId": str(project.id),
                "projectLayerId": str(layer.id),
            },
        },
        ingest_status="ingested",
        feature_count=0,
        created_by=project.owner_id,
        folder_id=folder.id,
    )
    db.add(source)
    await db.flush()
    return source


async def _drop_empty_folders(db: AsyncSession, folder_ids: list[UUID]) -> None:
    """Remove a project folder once its derived layers are gone.

    A folder that still holds another layer, or a nested folder, stays.
    Public folders are never removed here.
    """
    seen: set[UUID] = set()
    for folder_id in folder_ids:
        if folder_id in seen:
            continue
        seen.add(folder_id)
        folder = await db.get(CatalogFolder, folder_id)
        if folder is None or folder.scope == "public":
            continue
        held = int(
            await db.scalar(
                text(
                    """
                    SELECT count(*)::int FROM catalog_sources
                    WHERE folder_id = CAST(:id AS uuid)
                    """
                ),
                {"id": str(folder_id)},
            )
            or 0
        )
        nested = int(
            await db.scalar(
                text(
                    """
                    SELECT count(*)::int FROM catalog_folders
                    WHERE parent_id = CAST(:id AS uuid)
                    """
                ),
                {"id": str(folder_id)},
            )
            or 0
        )
        if held == 0 and nested == 0:
            await db.delete(folder)


async def remove_project_derived_catalog(db: AsyncSession, project: Project) -> None:
    """Drop private and group copies saved from this project, and an empty folder."""
    from app.catalog_ingest import delete_catalog_source

    pid = str(project.id)
    rows = list(
        (
            await db.execute(
                select(CatalogSource).where(
                    CatalogSource.document["derivedFrom"]["projectId"].astext == pid
                )
            )
        ).scalars().all()
    )
    folder_ids: list[UUID] = []
    raw_folder = (project.meta or {}).get("catalogFolderId")
    if raw_folder:
        try:
            folder_ids.append(UUID(str(raw_folder)))
        except ValueError:
            pass
    for source in rows:
        visibility = getattr(source.visibility, "value", source.visibility)
        if visibility == "public":
            continue
        if source.folder_id:
            folder_ids.append(source.folder_id)
        await delete_catalog_source(db, source)
    await _drop_empty_folders(db, folder_ids)


async def purge_orphaned_derived_catalog(db: AsyncSession) -> list[UUID]:
    """Derived catalog rows whose project is already gone.

    They would still appear when adding a private or group layer.
    """
    from app.catalog_ingest import delete_catalog_source

    found = await db.execute(
        text(
            """
            SELECT id::text AS id, folder_id::text AS folder_id
            FROM catalog_sources
            WHERE COALESCE(document->'derivedFrom'->>'projectId', '') <> ''
              AND visibility IN ('private', 'group')
              AND NOT EXISTS (
                SELECT 1 FROM projects p
                WHERE p.id::text = catalog_sources.document->'derivedFrom'->>'projectId'
              )
            """
        )
    )
    folder_ids: list[UUID] = []
    removed: list[UUID] = []
    for row in found.mappings():
        source_id = UUID(row["id"])
        source = await db.get(CatalogSource, source_id)
        if source is None:
            continue
        if row["folder_id"]:
            folder_ids.append(UUID(row["folder_id"]))
        await delete_catalog_source(db, source)
        removed.append(source_id)
    await _drop_empty_folders(db, folder_ids)
    return removed


async def publish_derived_catalog(
    db: AsyncSession,
    project: Project,
    layer: ProjectLayer,
) -> CatalogSource | None:
    """Copy this derived layer into the owner's private catalog.

    No-op when the layer has no stored rows. Layers drawn as filtered tiles
    stay project layers until their rows are copied.
    """
    own = int(
        await db.scalar(
            text(
                """
                SELECT count(*)::int FROM project_layer_features
                WHERE project_layer_id = CAST(:id AS uuid)
                """
            ),
            {"id": str(layer.id)},
        )
        or 0
    )
    if own <= 0 or project.owner_id is None:
        return None
    folder = await _project_folder(db, project)
    source = await _load_or_create_source(db, project, layer, folder)
    await db.execute(text("SET LOCAL statement_timeout = '90s'"))
    await db.execute(
        text(
            """
            DELETE FROM catalog_source_features
            WHERE source_id = CAST(:sid AS uuid)
            """
        ),
        {"sid": str(source.id)},
    )
    await db.execute(
        text(
            """
            INSERT INTO catalog_source_features (id, source_id, properties, geom)
            SELECT gen_random_uuid(), CAST(:sid AS uuid),
                   COALESCE(properties, '{}'::jsonb), geom
            FROM project_layer_features
            WHERE project_layer_id = CAST(:lid AS uuid)
              AND geom IS NOT NULL
            """
        ),
        {"sid": str(source.id), "lid": str(layer.id)},
    )
    copied = int(
        await db.scalar(
            text(
                """
                SELECT count(*)::int FROM catalog_source_features
                WHERE source_id = CAST(:sid AS uuid)
                """
            ),
            {"sid": str(source.id)},
        )
        or 0
    )
    sample = (
        await db.execute(
            text(
                """
                SELECT properties, ST_GeometryType(geom) AS gtype
                FROM catalog_source_features
                WHERE source_id = CAST(:sid AS uuid)
                LIMIT 1
                """
            ),
            {"sid": str(source.id)},
        )
    ).mappings().first()
    extent = (
        await db.execute(
            text(
                """
                SELECT ST_XMin(ext) AS west, ST_YMin(ext) AS south,
                       ST_XMax(ext) AS east, ST_YMax(ext) AS north
                FROM (
                  SELECT ST_Extent(geom) AS ext
                  FROM catalog_source_features
                  WHERE source_id = CAST(:sid AS uuid)
                ) box
                """
            ),
            {"sid": str(source.id)},
        )
    ).mappings().first()
    kind = _geometry_kind(sample["gtype"] if sample else None)
    fields = _field_docs(sample["properties"] if sample else None)
    doc = dict(source.document or {})
    doc.update(
        {
            "layerId": source.layer_id,
            "displayTitle": source.display_title,
            "description": source.description,
            "sourceType": "spatial",
            "coverageKind": "vector",
            "geometryKind": kind,
            "fields": fields,
            "derivedFrom": {
                "projectId": str(project.id),
                "projectLayerId": str(layer.id),
            },
        }
    )
    source.document = doc
    source.ingest_status = "ingested"
    source.feature_count = copied
    source.status = "published"
    source.folder_id = folder.id
    if extent and extent["west"] is not None:
        source.bbox = [
            float(extent["west"]),
            float(extent["south"]),
            float(extent["east"]),
            float(extent["north"]),
        ]
    layer.catalog_source_id = source.id
    if (layer.error_message or "").startswith("{"):
        layer.error_message = remember_catalog_source(layer.error_message or "", source.id)
    await db.flush()
    return source
