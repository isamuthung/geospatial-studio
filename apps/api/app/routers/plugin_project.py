"""Project plug-in form: sources, fields, distinct values, presets, and validate."""

from __future__ import annotations

from datetime import UTC, datetime
from pathlib import Path
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import Response
from pydantic import BaseModel, Field
from sqlalchemy import and_, bindparam, or_, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import get_current_user
from app.catalog_ingest import geometry_kind_from_summary
from app.catalog_serialize import catalog_coverage_kind
from app.db import get_db
from app.models import (
    CatalogSource,
    MapPublication,
    Plugin,
    PluginPreset,
    PluginRun,
    Project,
    ProjectLayer,
    User,
    UserPluginConnection,
    Visibility,
)
from app.plugins.client import PluginClient, PluginClientError, PluginUnreachable
from app.plugins.crypto import SecretsKeyError, decrypt_secret
from app.plugins.form import (
    build_job_request,
    catalog_ids_from_layers,
    file_pending_report,
    form_issues,
)
from app.plugins.manifest import ManifestError, Profile, parse_manifest
from app.plugins.profiles import fallback_profile, prefix_ok, profile_accepts, propose_prefix
from app.plugins.run_delete import (
    RemovalBlocked,
    document_uses_layer,
    output_layer_ids,
    reference_not_on_project,
    removal_preview,
    remove_plugin_run,
    run_in_project,
)
from app.plugins.runner import cancel_run, create_run, launch, layer_summaries, public_run
from app.plugins.site_bundle import public_results_site, share_record
from app.services.artifact_storage import get_artifact_storage
from app.services.clip import reads_catalog_tiles
from app.services.project_access import accessible_project, user_group_ids
from app.config import get_settings
from app.plugins.feature import require_plugins_enabled
from app.routers.plugins import usable_connection

router = APIRouter(prefix="/projects/{project_id}/plugins", tags=["plugins"])

_FIELD_SAMPLE = """
SELECT e.key AS name, jsonb_typeof(e.value) AS typ, COUNT(*)::int AS n
FROM (
    SELECT properties
    FROM {table}
    WHERE {column} = :id
    LIMIT 200
) sampled
CROSS JOIN LATERAL jsonb_each(sampled.properties) AS e
GROUP BY e.key, jsonb_typeof(e.value)
"""

_VALUE_SQL = """
SELECT value, n FROM (
    SELECT properties ->> :field AS value, COUNT(*)::int AS n
    FROM {table}
    WHERE {column} = :id
    GROUP BY 1
) counted
WHERE value IS NOT NULL AND value <> ''
ORDER BY n DESC, value
LIMIT 501
"""


class PresetIn(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    config: dict


class ConfigIn(BaseModel):
    config: dict


class ShareSiteIn(BaseModel):
    acknowledgePropertyData: bool = False


class DeleteRunIn(BaseModel):
    deleteResultLayers: bool = True
    acknowledgePublishedMaps: bool = False


class SuggestIn(BaseModel):
    slot: str
    sourceKind: str = "project_layer"
    sourceId: str
    takenPrefixes: list[str] = Field(default_factory=list)


def _public_preset(row: PluginPreset) -> dict:
    return {
        "id": str(row.id),
        "name": row.name,
        "isAutosave": row.is_autosave,
        "config": row.config_json if isinstance(row.config_json, dict) else {},
        "updatedAt": row.updated_at.isoformat() if row.updated_at else None,
    }


async def _project(db: AsyncSession, project_id: UUID, user: User) -> Project:
    return await accessible_project(db, project_id, user, require_edit=True)


async def _connected(db: AsyncSession, user: User, plugin_id: UUID) -> tuple[Plugin, UserPluginConnection]:
    plugin = await db.get(Plugin, plugin_id)
    if plugin is None or plugin.archived_at is not None:
        raise HTTPException(status_code=404, detail="Plug-in not found")
    own = await db.scalar(
        select(UserPluginConnection).where(
            UserPluginConnection.user_id == user.id,
            UserPluginConnection.plugin_id == plugin_id,
        )
    )
    shared = None
    if get_settings().plugin_add_requires_admin:
        shared = await db.scalar(
            select(UserPluginConnection).where(
                UserPluginConnection.plugin_id == plugin_id,
                UserPluginConnection.status == "connected",
            )
        )
    connection = usable_connection(
        own,
        shared,
        share=get_settings().plugin_add_requires_admin,
    )
    if connection is None or connection.status != "connected" or not connection.manifest_json:
        raise HTTPException(status_code=409, detail="Connect this plug-in before configuring it.")
    return plugin, connection


def _manifest_or_409(connection: UserPluginConnection):
    try:
        return parse_manifest(connection.manifest_json)
    except ManifestError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc


async def _can_read_catalog(db: AsyncSession, item: CatalogSource, user: User) -> bool:
    vis = item.visibility.value if hasattr(item.visibility, "value") else str(item.visibility)
    if vis == "public" and item.status == "published":
        return True
    if vis == "private" and item.created_by == user.id:
        return True
    if vis == "group" and item.group_id is not None:
        groups = await user_group_ids(db, user.id)
        return item.group_id in groups
    return False


async def _on_project(db: AsyncSession, project: Project, source_id: UUID) -> bool:
    found = await db.scalar(
        select(ProjectLayer.id).where(
            ProjectLayer.project_id == project.id,
            ProjectLayer.catalog_source_id == source_id,
        )
    )
    return found is not None


def _feature_read(layer: ProjectLayer) -> tuple[str, str, UUID]:
    """A project layer that only points at a catalog source reads that source.

    Viewport-tile layers do this, and so does catalog data added to the project
    before any features are copied onto the layer.
    """
    if layer.catalog_source_id is not None and (
        reads_catalog_tiles(layer) or int(layer.feature_count or 0) <= 0
    ):
        return "catalog_source_features", "source_id", layer.catalog_source_id
    return "project_layer_features", "project_layer_id", layer.id


async def _layer_or_404(db: AsyncSession, project: Project, layer_id: UUID) -> ProjectLayer:
    layer = await db.get(ProjectLayer, layer_id)
    if layer is None or layer.project_id != project.id:
        raise HTTPException(status_code=404, detail="Layer not found")
    return layer


async def _catalog_or_404(db: AsyncSession, user: User, source_id: UUID) -> CatalogSource:
    item = await db.get(CatalogSource, source_id)
    if item is None or not await _can_read_catalog(db, item, user):
        raise HTTPException(status_code=404, detail="Catalog source not found")
    return item


def _source_pair(source_kind: str, source_id: str) -> tuple[str, UUID]:
    if source_kind not in {"project_layer", "catalog_source"}:
        raise HTTPException(status_code=400, detail="Choose a project layer or a catalog source.")
    try:
        parsed = UUID(source_id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail="That layer id is not valid.") from exc
    return source_kind, parsed


def _raster_size(document: dict) -> tuple[int | None, int | None]:
    raster = document.get("raster") if isinstance(document, dict) else None
    if not isinstance(raster, dict):
        return None, None
    width = raster.get("width")
    height = raster.get("height")
    return (
        int(width) if isinstance(width, int) else None,
        int(height) if isinstance(height, int) else None,
    )


def _family_from_rows(rows: list) -> dict[str, str | None]:
    grouped: dict[str, dict[str, int]] = {}
    for row in rows:
        grouped.setdefault(str(row["sid"]), {})[str(row["geom_type"])] = int(row["n"])
    return {sid: geometry_kind_from_summary(summary) for sid, summary in grouped.items()}


def _marker_family(error_message: str | None) -> str | None:
    """Geometry family stored on a viewport-tile layer that has no local features."""
    raw = error_message or ""
    marker = "VIEWPORT_TILES|"
    if not raw.startswith(marker):
        return None
    family = raw[len(marker):].split("\n", 1)[0].strip()
    if family in {"point", "line", "polygon", "mixed"}:
        return family
    return None


@router.get("/sources")
async def list_plugin_sources(
    project_id: UUID,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> list[dict]:
    project = await _project(db, project_id, user)
    layers = (
        await db.execute(
            select(ProjectLayer)
            .where(ProjectLayer.project_id == project.id)
            .order_by(ProjectLayer.display_title.asc())
        )
    ).scalars().all()
    layer_ids = [layer.id for layer in layers]
    layer_geometry: dict[str, str | None] = {}
    if layer_ids:
        result = await db.execute(
            text(
                """
                SELECT project_layer_id AS sid, ST_GeometryType(geom) AS geom_type, COUNT(*)::int AS n
                FROM project_layer_features
                WHERE project_layer_id IN :ids
                GROUP BY project_layer_id, ST_GeometryType(geom)
                """
            ).bindparams(bindparam("ids", expanding=True)),
            {"ids": layer_ids},
        )
        layer_geometry = _family_from_rows(list(result.mappings()))

    groups = await user_group_ids(db, user.id)
    attached_ids = [layer.catalog_source_id for layer in layers if layer.catalog_source_id is not None]
    access = [
        and_(CatalogSource.visibility == Visibility.public, CatalogSource.status == "published"),
        and_(CatalogSource.visibility == Visibility.private, CatalogSource.created_by == user.id),
    ]
    if groups:
        access.append(
            and_(CatalogSource.visibility == Visibility.group, CatalogSource.group_id.in_(groups))
        )
    visible = or_(*access)
    if attached_ids:
        visible = or_(visible, CatalogSource.id.in_(attached_ids))
    catalog = (
        await db.execute(
            select(CatalogSource)
            .where(CatalogSource.source_type == "spatial", visible)
            .order_by(CatalogSource.display_title.asc())
        )
    ).scalars().all()

    usable = []
    need_geometry: list[UUID] = []
    for item in catalog:
        kind = catalog_coverage_kind(item)
        document = item.document if isinstance(item.document, dict) else {}
        if kind == "raster":
            if (item.ingest_status or "") != "ingested":
                continue
            usable.append((item, "raster", None))
            continue
        if kind != "vector" or int(item.feature_count or 0) <= 0:
            continue
        geometry = document.get("geometryKind")
        if geometry not in {"point", "line", "polygon", "mixed"}:
            need_geometry.append(item.id)
            geometry = None
        usable.append((item, "vector", geometry))

    if need_geometry:
        result = await db.execute(
            text(
                """
                SELECT source_id AS sid, ST_GeometryType(geom) AS geom_type, COUNT(*)::int AS n
                FROM catalog_source_features
                WHERE source_id IN :ids
                GROUP BY source_id, ST_GeometryType(geom)
                """
            ).bindparams(bindparam("ids", expanding=True)),
            {"ids": need_geometry},
        )
        discovered = _family_from_rows(list(result.mappings()))
        usable = [
            (item, kind, discovered.get(str(item.id), geometry) if geometry is None and kind == "vector" else geometry)
            for item, kind, geometry in usable
        ]

    rows: list[dict] = []
    catalog_by_id = {item.id: item for item in catalog}
    catalog_geometry = {str(item.id): geometry for item, kind, geometry in usable if kind == "vector"}
    catalog_counts = {item.id: int(item.feature_count or 0) for item, kind, _geometry in usable}
    for layer in layers:
        source = catalog_by_id.get(layer.catalog_source_id) if layer.catalog_source_id else None
        coverage = catalog_coverage_kind(source) if source is not None else "vector"
        if coverage == "raster":
            document = source.document if source is not None and isinstance(source.document, dict) else {}
            width, height = _raster_size(document)
            rows.append(
                {
                    "sourceKind": "project_layer",
                    "sourceId": str(layer.id),
                    "name": layer.display_title,
                    "kind": "raster",
                    "geometry": None,
                    "featureCount": None,
                    "rasterWidth": width,
                    "rasterHeight": height,
                }
            )
            continue
        geometry = layer_geometry.get(str(layer.id))
        feature_count = int(layer.feature_count or 0)
        if geometry is None:
            geometry = _marker_family(layer.error_message)
        if geometry is None and source is not None and feature_count <= 0:
            geometry = catalog_geometry.get(str(source.id))
            feature_count = catalog_counts.get(source.id, feature_count)
        rows.append(
            {
                "sourceKind": "project_layer",
                "sourceId": str(layer.id),
                "name": layer.display_title,
                "kind": "vector",
                "geometry": geometry,
                "featureCount": feature_count,
                "rasterWidth": None,
                "rasterHeight": None,
            }
        )
    for item, kind, geometry in usable:
        document = item.document if isinstance(item.document, dict) else {}
        width, height = _raster_size(document) if kind == "raster" else (None, None)
        rows.append(
            {
                "sourceKind": "catalog_source",
                "sourceId": str(item.id),
                "name": item.display_title,
                "kind": kind,
                "geometry": geometry if kind == "vector" else None,
                "featureCount": int(item.feature_count or 0) if kind == "vector" else None,
                "rasterWidth": width,
                "rasterHeight": height,
            }
        )
    return rows


async def _field_rows(db: AsyncSession, table: str, column: str, source_id: UUID) -> list[dict]:
    if table not in {"project_layer_features", "catalog_source_features"}:
        raise HTTPException(status_code=400, detail="Unknown source.")
    if column not in {"project_layer_id", "source_id"}:
        raise HTTPException(status_code=400, detail="Unknown source.")
    result = await db.execute(
        text(_FIELD_SAMPLE.format(table=table, column=column)),
        {"id": source_id},
    )
    best: dict[str, tuple[int, str]] = {}
    for row in result.mappings():
        name = str(row["name"] or "")
        if not name or name.startswith("__"):
            continue
        count = int(row["n"])
        current = best.get(name)
        if current is None or count > current[0]:
            best[name] = (count, _json_type(str(row["typ"] or "")))
    return [{"name": name, "type": typ} for name, (_count, typ) in sorted(best.items())]


def _json_type(raw: str) -> str:
    if raw == "number":
        return "number"
    if raw == "boolean":
        return "boolean"
    return "string"


@router.get("/fields")
async def list_plugin_fields(
    project_id: UUID,
    source_kind: str = Query(alias="sourceKind"),
    source_id: str = Query(alias="sourceId"),
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> list[dict]:
    project = await _project(db, project_id, user)
    kind, parsed = _source_pair(source_kind, source_id)
    if kind == "project_layer":
        layer = await _layer_or_404(db, project, parsed)
        table, column, read_id = _feature_read(layer)
        return await _field_rows(db, table, column, read_id)
    item = await _catalog_or_404(db, user, parsed)
    curated = []
    document = item.document if isinstance(item.document, dict) else {}
    raw_fields = document.get("fields") if isinstance(document.get("fields"), list) else []
    for field in raw_fields:
        if isinstance(field, dict) and field.get("name"):
            curated.append(
                {"name": str(field["name"]), "type": str(field.get("type") or "string")}
            )
    discovered = await _field_rows(db, "catalog_source_features", "source_id", parsed)
    names = {row["name"] for row in curated}
    return curated + [row for row in discovered if row["name"] not in names]


@router.get("/values")
async def list_plugin_values(
    project_id: UUID,
    source_kind: str = Query(alias="sourceKind"),
    source_id: str = Query(alias="sourceId"),
    field: str = Query(min_length=1, max_length=200),
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict:
    project = await _project(db, project_id, user)
    kind, parsed = _source_pair(source_kind, source_id)
    if kind == "project_layer":
        layer = await _layer_or_404(db, project, parsed)
        table, column, parsed = _feature_read(layer)
    else:
        await _catalog_or_404(db, user, parsed)
        table, column = "catalog_source_features", "source_id"
    result = await db.execute(
        text(_VALUE_SQL.format(table=table, column=column)),
        {"id": parsed, "field": field},
    )
    rows = list(result.mappings())
    truncated = len(rows) > 500
    values = [
        {"value": str(row["value"]), "count": int(row["n"])}
        for row in rows[:500]
    ]
    return {"values": values, "truncated": truncated}


@router.get("/{plugin_id}/presets")
async def list_presets(
    project_id: UUID,
    plugin_id: UUID,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict:
    project = await _project(db, project_id, user)
    await _connected(db, user, plugin_id)
    rows = (
        await db.execute(
            select(PluginPreset)
            .where(
                PluginPreset.project_id == project.id,
                PluginPreset.plugin_id == plugin_id,
                PluginPreset.user_id == user.id,
            )
            .order_by(PluginPreset.is_autosave.desc(), PluginPreset.name.asc())
        )
    ).scalars().all()
    last = next((row for row in rows if row.is_autosave), None)
    named = [row for row in rows if not row.is_autosave]
    return {
        "last": _public_preset(last) if last is not None else None,
        "presets": [_public_preset(row) for row in named],
    }


@router.put("/{plugin_id}/presets/last")
async def save_last_preset(
    project_id: UUID,
    plugin_id: UUID,
    body: ConfigIn,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict:
    project = await _project(db, project_id, user)
    await _connected(db, user, plugin_id)
    row = await db.scalar(
        select(PluginPreset).where(
            PluginPreset.project_id == project.id,
            PluginPreset.plugin_id == plugin_id,
            PluginPreset.user_id == user.id,
            PluginPreset.is_autosave.is_(True),
        )
    )
    if row is None:
        row = PluginPreset(
            project_id=project.id,
            plugin_id=plugin_id,
            user_id=user.id,
            name="Last used",
            config_json=body.config,
            is_autosave=True,
        )
        db.add(row)
    else:
        row.config_json = body.config
        row.updated_at = datetime.now(UTC)
    await db.commit()
    return {"ok": True}


@router.post("/{plugin_id}/presets")
async def save_named_preset(
    project_id: UUID,
    plugin_id: UUID,
    body: PresetIn,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict:
    project = await _project(db, project_id, user)
    await _connected(db, user, plugin_id)
    name = body.name.strip()
    if not name:
        raise HTTPException(status_code=400, detail="Name the preset.")
    row = await db.scalar(
        select(PluginPreset).where(
            PluginPreset.project_id == project.id,
            PluginPreset.plugin_id == plugin_id,
            PluginPreset.user_id == user.id,
            PluginPreset.is_autosave.is_(False),
            PluginPreset.name == name,
        )
    )
    if row is None:
        row = PluginPreset(
            project_id=project.id,
            plugin_id=plugin_id,
            user_id=user.id,
            name=name,
            config_json=body.config,
            is_autosave=False,
        )
        db.add(row)
    else:
        row.config_json = body.config
        row.updated_at = datetime.now(UTC)
    await db.commit()
    await db.refresh(row)
    return _public_preset(row)


@router.delete("/{plugin_id}/presets/{preset_id}")
async def delete_preset(
    project_id: UUID,
    plugin_id: UUID,
    preset_id: UUID,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict:
    project = await _project(db, project_id, user)
    row = await db.get(PluginPreset, preset_id)
    if (
        row is None
        or row.project_id != project.id
        or row.plugin_id != plugin_id
        or row.user_id != user.id
        or row.is_autosave
    ):
        raise HTTPException(status_code=404, detail="Preset not found")
    await db.delete(row)
    await db.commit()
    return {"ok": True}


@router.post("/{plugin_id}/profiles/suggest")
async def suggest_layer_profile(
    project_id: UUID,
    plugin_id: UUID,
    body: SuggestIn,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict:
    """Ask the plug-in which profile fits a project layer. A miss uses the slot fallback."""
    project = await _project(db, project_id, user)
    _plugin, connection = await _connected(db, user, plugin_id)
    manifest = _manifest_or_409(connection)
    slot = next((item for item in manifest.inputs if item.key == body.slot and item.kind == "any"), None)
    if slot is None:
        raise HTTPException(status_code=404, detail="This plug-in has no layer list with that name.")
    if body.sourceKind != "project_layer":
        raise HTTPException(status_code=400, detail="Add the layer to the project first.")
    try:
        layer_id = UUID(body.sourceId)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail="Unknown layer.") from exc
    layer = await _layer_or_404(db, project, layer_id)
    meta = await _suggest_metadata(db, layer)
    profiles = [item for item in slot.profiles if isinstance(item, Profile)]
    fallback = fallback_profile(profiles, meta["kind"], meta["geometry"])
    taken = {item for item in body.takenPrefixes if isinstance(item, str)}
    taken.update(slot.reserved_prefixes or [])
    local_prefix = propose_prefix(
        layer.display_title,
        fallback.default_prefix if fallback is not None else None,
        taken,
    )
    suggestion = None
    try:
        secret = decrypt_secret(connection.secret_encrypted, get_settings().plugin_secrets_key)
        suggestion = await PluginClient().suggest_profile(
            connection.base_url,
            secret,
            {
                "slot": slot.key,
                "name": meta["name"],
                "kind": meta["kind"],
                "geometry": meta["geometry"],
                "fields": meta["fields"],
                "raster": meta["raster"],
                "sample_values": meta["sample_values"],
                "taken_prefixes": sorted(taken),
            },
        )
    except (PluginClientError, PluginUnreachable, SecretsKeyError):
        suggestion = None
    chosen = fallback
    raw_map: dict = {}
    raw_values: dict = {}
    raw_options: dict = {}
    alternatives: list[str] = []
    reasons: list[str] = []
    prefix = local_prefix
    used_fallback = True
    if isinstance(suggestion, dict):
        match = next((item for item in profiles if item.id == suggestion.get("profile")), None)
        if match is not None and profile_accepts(match, meta["kind"], meta["geometry"]):
            chosen = match
            used_fallback = False
            raw_map = suggestion.get("field_map") if isinstance(suggestion.get("field_map"), dict) else {}
            raw_values = suggestion.get("value_map") if isinstance(suggestion.get("value_map"), dict) else {}
            raw_options = suggestion.get("options") if isinstance(suggestion.get("options"), dict) else {}
            offered = suggestion.get("prefix")
            if isinstance(offered, str) and prefix_ok(offered) and offered not in taken:
                prefix = offered
            else:
                prefix = propose_prefix(layer.display_title, match.default_prefix, taken)
            for item in suggestion.get("alternatives") or []:
                if isinstance(item, dict) and isinstance(item.get("profile"), str):
                    alternatives.append(item["profile"])
            reasons = [item for item in (suggestion.get("reasons") or []) if isinstance(item, str)]
    if chosen is None:
        raise HTTPException(status_code=409, detail="No profile accepts this layer.")
    return {
        "profile": chosen.id,
        "prefix": prefix,
        "fieldMap": {str(key): str(value) for key, value in raw_map.items() if isinstance(key, str) and isinstance(value, str)},
        "valueMap": raw_values if isinstance(raw_values, dict) else {},
        "options": raw_options if isinstance(raw_options, dict) else {},
        "alternatives": alternatives,
        "reasons": reasons,
        "fallback": used_fallback,
    }


async def _suggest_metadata(db: AsyncSession, layer: ProjectLayer) -> dict:
    """Metadata the contract allows. No features, geometries, or pixels."""
    source = await db.get(CatalogSource, layer.catalog_source_id) if layer.catalog_source_id else None
    coverage = catalog_coverage_kind(source) if source is not None else "vector"
    if coverage == "raster":
        from app.services.raster_ingest import raster_meta_from_document

        document = source.document if source is not None and isinstance(source.document, dict) else {}
        meta = raster_meta_from_document(document)
        epsg = meta.get("nativeEpsg")
        crs = f"EPSG:{int(epsg)}" if isinstance(epsg, int) and not isinstance(epsg, bool) else None
        if crs is None and isinstance(meta.get("crs"), str):
            crs = meta["crs"]

        def number(value: object) -> float | None:
            if isinstance(value, bool) or not isinstance(value, (int, float)):
                return None
            return float(value)

        band_count = meta.get("bandCount")
        return {
            "name": layer.display_title,
            "kind": "raster",
            "geometry": None,
            "fields": [],
            "raster": {
                "dtype": meta.get("dtype") if isinstance(meta.get("dtype"), str) else None,
                "nodata": number(meta.get("nodata")),
                "min": number(meta.get("min")),
                "max": number(meta.get("max")),
                "band_count": int(band_count) if isinstance(band_count, int) and not isinstance(band_count, bool) else None,
                "crs": crs,
            },
            "sample_values": {},
        }
    table, column, read_id = _feature_read(layer)
    fields = await _field_rows(db, table, column, read_id)
    contract_fields = [
        {"name": row["name"], "type": _suggest_field_type(str(row.get("type") or ""))}
        for row in fields
    ]
    samples: dict[str, list[str]] = {}
    string_fields = [row["name"] for row in contract_fields if row["type"] == "string"][:5]
    if table not in {"project_layer_features", "catalog_source_features"} or column not in {
        "project_layer_id",
        "source_id",
    }:
        string_fields = []
    for name in string_fields:
        result = await db.execute(
            text(
                f"""
                SELECT DISTINCT LEFT(properties->>:field, 100) AS value
                FROM {table}
                WHERE {column} = CAST(:id AS uuid)
                  AND COALESCE(properties->>:field, '') <> ''
                LIMIT 50
                """
            ),
            {"id": str(read_id), "field": name},
        )
        values = [str(row["value"]) for row in result.mappings() if row["value"]]
        if values:
            samples[name] = values
    geometry = await _dominant_geometry(db, table, column, read_id)
    return {
        "name": layer.display_title,
        "kind": "vector",
        "geometry": geometry,
        "fields": contract_fields,
        "raster": None,
        "sample_values": samples,
    }


def _suggest_field_type(raw: str) -> str:
    if raw in {"string", "integer", "number", "date", "boolean"}:
        return raw
    return "other"


async def _dominant_geometry(db: AsyncSession, table: str, column: str, source_id: UUID) -> str | None:
    if table not in {"project_layer_features", "catalog_source_features"}:
        return None
    if column not in {"project_layer_id", "source_id"}:
        return None
    result = await db.execute(
        text(
            f"""
            SELECT ST_GeometryType(geom) AS geom_type, COUNT(*)::int AS n
            FROM {table}
            WHERE {column} = CAST(:id AS uuid) AND geom IS NOT NULL
            GROUP BY ST_GeometryType(geom)
            """
        ),
        {"id": str(source_id)},
    )
    summary = {str(row["geom_type"]): int(row["n"]) for row in result.mappings()}
    if not summary:
        return None
    return geometry_kind_from_summary(summary)


@router.post("/{plugin_id}/check")
async def check_plugin_inputs(
    project_id: UUID,
    plugin_id: UUID,
    body: ConfigIn,
    _: None = Depends(require_plugins_enabled),
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict:
    project = await _project(db, project_id, user)
    _plugin, connection = await _connected(db, user, plugin_id)
    manifest = _manifest_or_409(connection)
    config = body.config if isinstance(body.config, dict) else {}
    known_fields, distinct, missing, names = await _lookups(db, project, user, manifest, config)
    issues = form_issues(
        manifest,
        config,
        known_fields=known_fields,
        distinct_values=distinct,
        missing_sources=missing,
    )
    if issues:
        return {"ok": False, "issues": issues, "note": None, "plugin": None}
    try:
        secret = decrypt_secret(connection.secret_encrypted, get_settings().plugin_secrets_key)
    except SecretsKeyError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    await db.refresh(project, attribute_names=["layers"])
    from app.services.source_citation import citations_for_request, job_context

    layers = list(project.layers or [])
    request = build_job_request(
        manifest,
        config,
        names=names,
        catalog_ids=catalog_ids_from_layers(layers),
        citations=await citations_for_request(db, layers, config),
        context=job_context(project, config.get("runLabel") if isinstance(config, dict) else None),
    )
    try:
        report = await PluginClient().validate(connection.base_url, secret, request)
    except PluginUnreachable:
        return {
            "ok": False,
            "issues": ["The plug-in did not respond."],
            "note": None,
            "plugin": None,
        }
    except PluginClientError as exc:
        return {"ok": False, "issues": [exc.message], "note": None, "plugin": None}
    ready, plugin_issues, note = file_pending_report(report if isinstance(report, dict) else {})
    return {
        "ok": ready and not plugin_issues,
        "issues": plugin_issues,
        "note": note,
        "plugin": report if isinstance(report, dict) else None,
    }


@router.get("/{plugin_id}/runs")
async def list_plugin_runs(
    project_id: UUID,
    plugin_id: UUID,
    _: None = Depends(require_plugins_enabled),
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> list[dict]:
    project = await _project(db, project_id, user)
    rows = (
        await db.execute(
            select(PluginRun)
            .where(
                PluginRun.project_id == project.id,
                PluginRun.plugin_id == plugin_id,
            )
            .order_by(PluginRun.created_at.desc())
            .limit(40)
        )
    ).scalars().all()
    return [public_run(row) for row in rows]


@router.post("/{plugin_id}/runs")
async def start_plugin_run(
    project_id: UUID,
    plugin_id: UUID,
    body: ConfigIn,
    _: None = Depends(require_plugins_enabled),
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict:
    project = await _project(db, project_id, user)
    plugin, connection = await _connected(db, user, plugin_id)
    manifest = _manifest_or_409(connection)
    config = body.config if isinstance(body.config, dict) else {}
    known_fields, distinct, missing, _names = await _lookups(db, project, user, manifest, config)
    issues = form_issues(
        manifest,
        config,
        known_fields=known_fields,
        distinct_values=distinct,
        missing_sources=missing,
    )
    if issues:
        raise HTTPException(status_code=400, detail=" ".join(issues))
    row = await create_run(
        db,
        project_id=project.id,
        plugin=plugin,
        user_id=user.id,
        connection=connection,
        config=config,
    )
    launch(row.id)
    return public_run(row)


@router.get("/{plugin_id}/runs/{run_id}")
async def get_plugin_run(
    project_id: UUID,
    plugin_id: UUID,
    run_id: str,
    _: None = Depends(require_plugins_enabled),
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict:
    project = await _project(db, project_id, user)
    row = await _owned_run(db, project.id, plugin_id, user, run_id)
    return public_run(row, await layer_summaries(db, row))


@router.get("/{plugin_id}/runs/{run_id}/removal")
async def preview_plugin_run_removal(
    project_id: UUID,
    plugin_id: UUID,
    run_id: str,
    _: None = Depends(require_plugins_enabled),
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict:
    project = await _project(db, project_id, user)
    row = await _owned_run(db, project.id, plugin_id, user, run_id)
    titles = await _published_map_titles(db, project.id, output_layer_ids(row))
    return removal_preview(row, titles)


@router.delete("/{plugin_id}/runs/{run_id}", status_code=204)
async def delete_plugin_run(
    project_id: UUID,
    plugin_id: UUID,
    run_id: str,
    body: DeleteRunIn,
    _: None = Depends(require_plugins_enabled),
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> None:
    project = await _project(db, project_id, user)
    row = await _owned_run(db, project.id, plugin_id, user, run_id)
    titles = await _published_map_titles(db, project.id, output_layer_ids(row))
    try:
        await remove_plugin_run(
            db,
            row,
            storage=get_artifact_storage(),
            jobs_root=Path(get_settings().plugin_jobs_root),
            delete_result_layers=body.deleteResultLayers,
            acknowledge_published_maps=body.acknowledgePublishedMaps,
            published_map_titles=titles if body.deleteResultLayers else [],
            delete_layers=_delete_result_layers,
            cancel=cancel_run,
        )
    except RemovalBlocked as exc:
        names = ", ".join(exc.titles)
        raise HTTPException(
            status_code=409,
            detail=f"These layers are on a published map: {names}",
        ) from None


@router.post("/{plugin_id}/runs/{run_id}/cancel")
async def cancel_plugin_run(
    project_id: UUID,
    plugin_id: UUID,
    run_id: str,
    _: None = Depends(require_plugins_enabled),
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict:
    project = await _project(db, project_id, user)
    row = await _owned_run(db, project.id, plugin_id, user, run_id)
    row = await cancel_run(db, row)
    return public_run(row, await layer_summaries(db, row))


@router.get("/{plugin_id}/runs/{run_id}/site")
async def download_plugin_site(
    project_id: UUID,
    plugin_id: UUID,
    run_id: str,
    _: None = Depends(require_plugins_enabled),
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> Response:
    project = await _project(db, project_id, user)
    row = await _owned_run(db, project.id, plugin_id, user, run_id)
    meta = row.result_site_json if isinstance(row.result_site_json, dict) else None
    key = meta.get("zipKey") if isinstance(meta, dict) else None
    if not isinstance(key, str) or not key:
        raise HTTPException(status_code=404, detail="This run has no results bundle")
    try:
        data = await get_artifact_storage().get(key)
    except Exception as exc:
        raise HTTPException(status_code=404, detail="This run has no results bundle") from exc
    return Response(
        content=data,
        media_type="application/zip",
        headers={"Content-Disposition": 'attachment; filename="site.zip"'},
    )


@router.post("/{plugin_id}/runs/{run_id}/site/share")
async def share_plugin_site(
    project_id: UUID,
    plugin_id: UUID,
    run_id: str,
    body: ShareSiteIn,
    _: None = Depends(require_plugins_enabled),
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict:
    project = await _project(db, project_id, user)
    row = await _owned_run(db, project.id, plugin_id, user, run_id)
    meta = dict(row.result_site_json) if isinstance(row.result_site_json, dict) else None
    if meta is None or meta.get("ready") is not True:
        raise HTTPException(status_code=404, detail="This run has no results map")
    try:
        share = share_record(
            meta,
            user_id=str(user.id),
            acknowledge=body.acknowledgePropertyData,
            now=datetime.now(UTC).isoformat(),
        )
    except PermissionError:
        raise HTTPException(
            status_code=400,
            detail="This results map includes property data. Confirm before creating a link.",
        ) from None
    if meta.get("share") != share:
        meta["share"] = share
        row.result_site_json = meta
        await db.commit()
    described = public_results_site(row.id, meta) or {}
    return {
        "shareUrl": described.get("shareUrl"),
        "sharedBy": share.get("sharedBy"),
        "sharedAt": share.get("sharedAt"),
        "containsPropertyData": meta.get("containsPropertyData") is True,
    }


async def _owned_run(
    db: AsyncSession,
    project_id: UUID,
    plugin_id: UUID,
    _user: User,
    run_id: str,
) -> PluginRun:
    row = await db.get(PluginRun, run_id)
    if not run_in_project(row, project_id=project_id, plugin_id=plugin_id):
        raise HTTPException(status_code=404, detail="Run not found")
    return row


async def _published_map_titles(db: AsyncSession, project_id: UUID, layer_ids: list[str]) -> list[str]:
    if not layer_ids:
        return []
    want = {item.lower() for item in layer_ids}
    rows = (
        await db.execute(select(MapPublication).where(MapPublication.project_id == project_id))
    ).scalars().all()
    return [
        row.title
        for row in rows
        if document_uses_layer(row.document if isinstance(row.document, dict) else {}, want)
    ]


async def _delete_result_layers(db: AsyncSession, project_id: UUID, layer_ids: list[str]) -> None:
    from app.services.raster_clip import delete_raster_window
    from app.services.workspace import delete_project_layer_rows, release_project_layer_catalog_slot

    parsed: list[UUID] = []
    for raw in layer_ids:
        try:
            parsed.append(UUID(str(raw)))
        except ValueError:
            continue
    if not parsed:
        return
    found = (
        await db.execute(
            select(ProjectLayer).where(
                ProjectLayer.id.in_(parsed),
                ProjectLayer.project_id == project_id,
            )
        )
    ).scalars().all()
    ids = [layer.id for layer in found]
    for layer_id in ids:
        await delete_raster_window(project_id, layer_id)
    if not ids:
        return
    await release_project_layer_catalog_slot(db, ids)
    await db.commit()
    await delete_project_layer_rows(db, ids)
    await db.commit()


async def _lookups(
    db: AsyncSession,
    project: Project,
    _user: User,
    manifest,
    config: dict,
) -> tuple[dict[str, set[str]], dict[str, list[str]], set[str], dict[str, str]]:
    known_fields: dict[str, set[str]] = {}
    distinct: dict[str, list[str]] = {}
    missing: set[str] = set()
    names: dict[str, str] = {}
    for slot in manifest.inputs:
        raw = config.get("slots") if isinstance(config.get("slots"), dict) else {}
        rows = raw.get(slot.key) if isinstance(raw, dict) else None
        if not isinstance(rows, list):
            continue
        for item in rows:
            if not isinstance(item, dict):
                continue
            kind = item.get("sourceKind")
            source_id = item.get("sourceId")
            if not isinstance(source_id, str) or not source_id.strip():
                continue
            if kind != "project_layer":
                missing.add(f"{kind}:{source_id.strip()}")
                continue
            try:
                parsed = UUID(source_id.strip())
            except ValueError:
                missing.add(f"{kind}:{source_id.strip()}")
                continue
            key = f"{kind}:{parsed}"
            layer = await db.get(ProjectLayer, parsed)
            if layer is None or reference_not_on_project(kind, layer.project_id, project.id):
                missing.add(key)
                missing.add(f"{kind}:{source_id.strip()}")
                continue
            names[key] = layer.display_title
            layer_kind = item.get("layerKind")
            wants_fields = slot.kind == "vector" or (slot.kind == "any" and layer_kind != "raster")
            if wants_fields and key not in known_fields:
                table, column, read_id = _feature_read(layer)
                fields = await _field_rows(db, table, column, read_id)
                known_fields[key] = {field["name"] for field in fields}
            if key not in known_fields:
                continue
            if slot.kind == "any":
                profile = next(
                    (
                        candidate
                        for candidate in slot.profiles
                        if getattr(candidate, "id", None) == item.get("profile")
                    ),
                    None,
                )
                roles = profile.field_roles if profile is not None else []
            elif slot.kind == "vector":
                roles = slot.field_roles
            else:
                continue
            field_map = item.get("fieldMap") if isinstance(item.get("fieldMap"), dict) else {}
            for role in roles:
                if role.type != "category":
                    continue
                chosen = field_map.get(role.key)
                if not isinstance(chosen, str) or not chosen.strip():
                    continue
                table, column, read_id = _feature_read(layer)
                result = await db.execute(
                    text(_VALUE_SQL.format(table=table, column=column)),
                    {"id": read_id, "field": chosen},
                )
                values = [str(row["value"]) for row in list(result.mappings())[:500]]
                distinct[f"{key}:{chosen}"] = values
    return known_fields, distinct, missing, names
