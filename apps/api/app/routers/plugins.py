"""Plug-in catalog and per-user connections. Secrets are never returned or logged."""

from __future__ import annotations

import re
from datetime import UTC, datetime
from pathlib import Path
from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import distinct, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import get_current_user
from app.config import get_settings
from app.db import get_db
from app.models import Plugin, PluginRun, User, UserPluginConnection
from app.plugins.client import (
    PluginAuthError,
    PluginClient,
    PluginClientError,
    PluginContractError,
    PluginUnreachable,
)
from app.plugins.archive import archive_plugin
from app.plugins.crypto import SecretsKeyError, decrypt_secret, encrypt_secret
from app.plugins.manifest import Manifest, ManifestError
from app.plugins.runner import cancel_run
from app.plugins.feature import plugins_are_enabled, require_plugins_enabled
from app.plugins.url_guard import PluginUrlRejected, assert_plugin_base_url
from app.services.artifact_storage import get_artifact_storage

router = APIRouter(prefix="/plugins", tags=["plugins"])


@router.get("/availability")
async def plugin_availability() -> dict[str, bool]:
    """Whether this API is offering plug-ins. The web UI follows this and nothing else."""
    return {"enabled": plugins_are_enabled()}


_SLUG = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$")


def identity_from_manifest(manifest: Manifest, base_url: str) -> dict[str, str]:
    """Catalog fields taken from a manifest. The slug is the manifest id."""
    slug = (manifest.id or "").strip()
    if _SLUG.fullmatch(slug) is None:
        raise ManifestError("The manifest id cannot be used as a plug-in id.")
    name = (manifest.name or "").strip()[:200] or slug
    return {
        "slug": slug,
        "name": name,
        "description": (manifest.description or "")[:8000],
        "default_base_url": base_url,
        "version": manifest.version,
    }


class ConnectionIn(BaseModel):
    baseUrl: str = Field(min_length=1, max_length=500)
    secret: str = Field(min_length=1, max_length=4000)


class ArchiveIn(BaseModel):
    deleteResultLayers: bool = False


def usable_connection(
    own: UserPluginConnection | None,
    shared: UserPluginConnection | None,
    *,
    share: bool,
) -> UserPluginConnection | None:
    """Prefer this user's connection. When registration is admin-only, fall back to one an admin connected."""

    def ready(row: UserPluginConnection | None) -> bool:
        return row is not None and row.status == "connected" and bool(row.manifest_json)

    if ready(own):
        return own
    if share and ready(shared):
        return shared
    return own


def normalize_base_url(raw: str) -> str:
    try:
        return assert_plugin_base_url(
            raw,
            allow_private=get_settings().plugin_allow_private_urls,
        )
    except PluginUrlRejected as exc:
        raise HTTPException(status_code=400, detail=exc.message) from exc


def viewer_may_remove(
    plugin: Plugin,
    *,
    viewer_id: UUID | None,
    viewer_is_admin: bool = False,
) -> bool:
    """Hide is allowed for the user who added the row, or a product admin. Archived rows are already hidden."""
    if plugin.archived_at is not None or viewer_id is None:
        return False
    if plugin.added_by is not None and plugin.added_by == viewer_id:
        return True
    return viewer_is_admin


def catalog_item(
    plugin: Plugin,
    connection: UserPluginConnection | None = None,
    *,
    viewer_id: UUID | None = None,
    viewer_is_admin: bool = False,
    past_runs: int = 0,
    past_projects: int = 0,
) -> dict:
    """Public catalog row. Connection status is filled in once a user connects."""
    status = connection.status if connection is not None else "not_connected"
    manifest = connection.manifest_json if connection is not None else None
    model = None
    if isinstance(manifest, dict) and isinstance(manifest.get("model"), dict):
        info = manifest["model"]
        model = {
            "version": info.get("version") or "",
            "trainedOn": info.get("trained_on"),
            "validationSummary": info.get("validation_summary"),
        }
    fetched = getattr(connection, "manifest_fetched_at", None) if connection is not None else None
    return {
        "id": str(plugin.id),
        "slug": plugin.slug,
        "name": plugin.name,
        "description": plugin.description,
        "defaultBaseUrl": plugin.default_base_url,
        "baseUrl": connection.base_url if connection is not None else None,
        "status": status,
        "statusMessage": connection.status_message if connection is not None else None,
        "pluginVersion": connection.plugin_version if connection is not None else None,
        "contractVersion": connection.contract_version if connection is not None else None,
        "manifestFetchedAt": fetched.isoformat() if fetched is not None else None,
        "removable": viewer_may_remove(
            plugin, viewer_id=viewer_id, viewer_is_admin=viewer_is_admin
        ),
        "archived": plugin.archived_at is not None,
        "pastRunCount": past_runs,
        "pastProjectCount": past_projects,
        "model": model,
        "manifest": _public_manifest(manifest) if isinstance(manifest, dict) else None,
    }


async def _usage_map(db: AsyncSession, plugin_ids: list[UUID]) -> dict[UUID, tuple[int, int]]:
    if not plugin_ids:
        return {}
    rows = await db.execute(
        select(
            PluginRun.plugin_id,
            func.count(PluginRun.id),
            func.count(distinct(PluginRun.project_id)),
        )
        .where(PluginRun.plugin_id.in_(plugin_ids))
        .group_by(PluginRun.plugin_id)
    )
    return {plugin_id: (int(runs), int(projects)) for plugin_id, runs, projects in rows.all()}


async def _present(
    db: AsyncSession,
    plugin: Plugin,
    connection: UserPluginConnection | None,
    user: User,
) -> dict:
    usage = await _usage_map(db, [plugin.id])
    runs, projects = usage.get(plugin.id, (0, 0))
    return catalog_item(
        plugin,
        connection,
        viewer_id=user.id,
        viewer_is_admin=True,
        past_runs=runs,
        past_projects=projects,
    )


def _public_manifest(data: dict) -> dict:
    inputs = []
    for slot in data.get("inputs") or []:
        if not isinstance(slot, dict):
            continue
        short = slot.get("short_label")
        short_label = short.strip() if isinstance(short, str) else ""
        inputs.append(
            {
                "key": slot.get("key"),
                "label": slot.get("label"),
                "shortLabel": short_label or None,
                "description": slot.get("description") or "",
                "kind": slot.get("kind"),
                "geometry": slot.get("geometry"),
                "required": bool(slot.get("required")),
                "multiple": bool(slot.get("multiple")),
                "isTarget": bool(slot.get("is_target")),
                "contextRadiusM": slot.get("context_radius_m"),
                "fieldRoles": _public_roles(slot.get("field_roles")),
                "raster": slot.get("raster"),
                "profiles": _public_profiles(slot.get("profiles")),
                "reservedPrefixes": [
                    item for item in (slot.get("reserved_prefixes") or []) if isinstance(item, str)
                ],
            }
        )
    parameters = []
    for param in data.get("parameters") or []:
        if not isinstance(param, dict):
            continue
        short = param.get("short_label")
        short_label = short.strip() if isinstance(short, str) else ""
        parameters.append(
            {
                "key": param.get("key"),
                "label": param.get("label"),
                "shortLabel": short_label or None,
                "type": param.get("type"),
                "default": param.get("default"),
                "options": param.get("options"),
                "help": param.get("help"),
                "min": param.get("min"),
                "max": param.get("max"),
                "group": param.get("group"),
                "dependsOn": param.get("depends_on"),
                "visibleWhen": param.get("visible_when") or [],
            }
        )
    outputs = []
    for output in data.get("outputs") or []:
        if not isinstance(output, dict):
            continue
        outputs.append(
            {
                "key": output.get("key"),
                "kind": output.get("kind"),
                "geometry": output.get("geometry"),
                "description": output.get("description") or "",
                "label": output.get("label"),
                "units": output.get("units"),
            }
        )
    return {
        "inputs": inputs,
        "parameters": parameters,
        "outputs": outputs,
        "icon": _public_icon(data.get("icon")),
        "ui": _public_ui(data.get("ui")),
        "capabilities": [
            item for item in (data.get("capabilities") or []) if isinstance(item, str)
        ],
    }


def _public_roles(raw: Any) -> list[dict]:
    return [
        {
            "key": role.get("key"),
            "label": role.get("label"),
            "type": role.get("type"),
            "required": bool(role.get("required")),
            "suggest": role.get("suggest") or [],
            "categories": role.get("categories"),
        }
        for role in (raw or [])
        if isinstance(role, dict)
    ]


def _public_profiles(raw: Any) -> list[dict]:
    profiles = []
    for profile in raw or []:
        if not isinstance(profile, dict):
            continue
        short = profile.get("short_label")
        short_label = short.strip() if isinstance(short, str) else ""
        profiles.append(
            {
                "id": profile.get("id"),
                "label": profile.get("label"),
                "shortLabel": short_label or None,
                "help": profile.get("help"),
                "accepts": profile.get("accepts") or [],
                "fallbackFor": profile.get("fallback_for") or [],
                "fieldRoles": _public_roles(profile.get("field_roles")),
                "parameters": [
                    {
                        "key": param.get("key"),
                        "label": param.get("label"),
                        "shortLabel": (param.get("short_label") or "").strip() or None
                        if isinstance(param.get("short_label"), str)
                        else None,
                        "type": param.get("type"),
                        "default": param.get("default"),
                        "options": param.get("options"),
                        "help": param.get("help"),
                        "min": param.get("min"),
                        "max": param.get("max"),
                        "group": None,
                        "dependsOn": None,
                        "visibleWhen": param.get("visible_when") or [],
                    }
                    for param in (profile.get("parameters") or [])
                    if isinstance(param, dict)
                ],
                "contextRadiusM": profile.get("context_radius_m") if "context_radius_m" in profile else None,
                "defaultPrefix": profile.get("default_prefix"),
            }
        )
    return profiles


def _public_icon(icon: object) -> dict | None:
    if not isinstance(icon, dict):
        return None
    svg = icon.get("svg") if isinstance(icon.get("svg"), str) else None
    png = icon.get("png_base64") if isinstance(icon.get("png_base64"), str) else None
    accent = icon.get("accent") if isinstance(icon.get("accent"), str) else None
    if not (svg or png):
        return None
    return {"svg": svg, "pngBase64": png, "accent": accent}


def _public_ui(ui: object) -> dict | None:
    if not isinstance(ui, dict):
        return None
    tabs = ui.get("tabs") if isinstance(ui.get("tabs"), list) else []
    presets = ui.get("presets") if isinstance(ui.get("presets"), list) else []
    widgets = ui.get("widgets") if isinstance(ui.get("widgets"), dict) else {}
    if not tabs and not presets and not widgets:
        return None
    return {"tabs": tabs, "presets": presets, "widgets": widgets}


async def _plugin_or_404(db: AsyncSession, plugin_id: UUID, *, allow_archived: bool = False) -> Plugin:
    plugin = await db.get(Plugin, plugin_id)
    if plugin is None:
        raise HTTPException(status_code=404, detail="Plug-in not found")
    if plugin.archived_at is not None and not allow_archived:
        raise HTTPException(status_code=404, detail="Plug-in not found")
    return plugin


def _refuse_archived(plugin: Plugin) -> None:
    if plugin.archived_at is not None:
        raise HTTPException(status_code=409, detail="This plug-in is archived.")


async def _connection_for(
    db: AsyncSession, user_id: UUID, plugin_id: UUID
) -> UserPluginConnection | None:
    return await db.scalar(
        select(UserPluginConnection).where(
            UserPluginConnection.user_id == user_id,
            UserPluginConnection.plugin_id == plugin_id,
        )
    )


async def _probe(base_url: str, secret: str, client: PluginClient) -> tuple[str, str | None, Manifest | None]:
    try:
        await client.health(base_url)
    except PluginUnreachable:
        return "unreachable", "The plug-in did not respond.", None
    try:
        manifest = await client.manifest(base_url, secret)
    except PluginAuthError:
        return "auth_failed", "The secret was rejected.", None
    except PluginUnreachable:
        return "unreachable", "The plug-in did not respond.", None
    except PluginContractError as exc:
        return "incompatible", exc.message, None
    except PluginClientError as exc:
        return "incompatible", exc.message, None
    return "connected", None, manifest


def _apply_probe(
    row: UserPluginConnection,
    *,
    base_url: str,
    secret_encrypted: str,
    status: str,
    message: str | None,
    manifest: Manifest | None,
) -> None:
    row.base_url = base_url
    row.secret_encrypted = secret_encrypted
    row.status = status
    row.status_message = message
    if manifest is None:
        if status != "unreachable":
            row.manifest_json = None
            row.manifest_fetched_at = None
            row.contract_version = None
            row.plugin_version = None
        return
    row.manifest_json = manifest.model_dump(mode="json")
    row.manifest_fetched_at = datetime.now(UTC)
    row.contract_version = manifest.contract_version
    row.plugin_version = manifest.version
    row.status_message = None


@router.post("")
async def add_plugin(
    body: ConnectionIn,
    _: None = Depends(require_plugins_enabled),
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict:
    """Create a catalog row from GET /manifest, then connect this user.

    GET /health is only a liveness check. id, name, description, and version
    come from the manifest.
    """
    base_url = normalize_base_url(body.baseUrl)
    secret = body.secret.strip()
    if not secret:
        raise HTTPException(status_code=400, detail="Enter the plug-in secret.")
    try:
        encrypted = encrypt_secret(secret, get_settings().plugin_secrets_key)
    except SecretsKeyError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    status, message, manifest = await _probe(base_url, secret, PluginClient())
    if manifest is None or status != "connected":
        raise HTTPException(status_code=400, detail=message or "The plug-in could not be added.")
    try:
        identity = identity_from_manifest(manifest, base_url)
    except ManifestError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    plugin = await db.scalar(select(Plugin).where(Plugin.slug == identity["slug"]))
    if plugin is None:
        plugin = Plugin(
            slug=identity["slug"],
            name=identity["name"],
            description=identity["description"],
            default_base_url=identity["default_base_url"],
            added_by=user.id,
        )
        db.add(plugin)
        await db.flush()
    else:
        plugin.name = identity["name"]
        plugin.description = identity["description"]
        plugin.default_base_url = identity["default_base_url"]
        plugin.archived_at = None
    row = await _connection_for(db, user.id, plugin.id)
    if row is None:
        row = UserPluginConnection(
            user_id=user.id,
            plugin_id=plugin.id,
            base_url=base_url,
            secret_encrypted=encrypted,
            status="connected",
        )
        db.add(row)
    _apply_probe(
        row,
        base_url=base_url,
        secret_encrypted=encrypted,
        status="connected",
        message=None,
        manifest=manifest,
    )
    await db.commit()
    await db.refresh(plugin)
    await db.refresh(row)
    return await _present(db, plugin, row, user)


@router.get("")
async def list_plugins(
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> list[dict]:
    plugins = (
        await db.execute(
            select(Plugin)
            .where(Plugin.archived_at.is_(None))
            .order_by(Plugin.name)
        )
    ).scalars().all()
    links = (
        await db.execute(
            select(UserPluginConnection).where(UserPluginConnection.user_id == user.id)
        )
    ).scalars().all()
    by_plugin = {link.plugin_id: link for link in links}
    usage = await _usage_map(db, [plugin.id for plugin in plugins])
    admin = True
    share = get_settings().plugin_add_requires_admin
    shared_by: dict[UUID, UserPluginConnection] = {}
    if share and plugins:
        shared_rows = (
            await db.execute(
                select(UserPluginConnection).where(
                    UserPluginConnection.status == "connected",
                    UserPluginConnection.plugin_id.in_([plugin.id for plugin in plugins]),
                )
            )
        ).scalars().all()
        for row in shared_rows:
            shared_by.setdefault(row.plugin_id, row)
    return [
        catalog_item(
            plugin,
            usable_connection(by_plugin.get(plugin.id), shared_by.get(plugin.id), share=share),
            viewer_id=user.id,
            viewer_is_admin=admin,
            past_runs=usage.get(plugin.id, (0, 0))[0],
            past_projects=usage.get(plugin.id, (0, 0))[1],
        )
        for plugin in plugins
    ]


@router.put("/{plugin_id}/connection")
async def connect_plugin(
    plugin_id: UUID,
    body: ConnectionIn,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict:
    plugin = await _plugin_or_404(db, plugin_id)
    base_url = normalize_base_url(body.baseUrl)
    secret = body.secret.strip()
    if not secret:
        raise HTTPException(status_code=400, detail="Enter the plug-in secret.")
    try:
        encrypted = encrypt_secret(secret, get_settings().plugin_secrets_key)
    except SecretsKeyError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    status, message, manifest = await _probe(base_url, secret, PluginClient())
    row = await _connection_for(db, user.id, plugin.id)
    if row is None:
        row = UserPluginConnection(
            user_id=user.id,
            plugin_id=plugin.id,
            base_url=base_url,
            secret_encrypted=encrypted,
            status=status,
        )
        db.add(row)
    _apply_probe(
        row,
        base_url=base_url,
        secret_encrypted=encrypted,
        status=status,
        message=message,
        manifest=manifest,
    )
    await db.commit()
    await db.refresh(row)
    return await _present(db, plugin, row, user)


@router.post("/{plugin_id}/refresh")
async def refresh_plugin(
    plugin_id: UUID,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict:
    plugin = await _plugin_or_404(db, plugin_id)
    row = await _connection_for(db, user.id, plugin.id)
    if row is None:
        raise HTTPException(status_code=404, detail="This plug-in is not connected.")
    try:
        secret = decrypt_secret(row.secret_encrypted, get_settings().plugin_secrets_key)
    except SecretsKeyError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    status, message, manifest = await _probe(row.base_url, secret, PluginClient())
    _apply_probe(
        row,
        base_url=row.base_url,
        secret_encrypted=row.secret_encrypted,
        status=status,
        message=message,
        manifest=manifest,
    )
    await db.commit()
    await db.refresh(row)
    return await _present(db, plugin, row, user)


@router.delete("/{plugin_id}/connection")
async def disconnect_plugin(
    plugin_id: UUID,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict:
    plugin = await _plugin_or_404(db, plugin_id)
    row = await _connection_for(db, user.id, plugin.id)
    if row is not None:
        await db.delete(row)
        await db.commit()
    return await _present(db, plugin, None, user)


@router.delete("/{plugin_id}")
async def remove_plugin(
    plugin_id: UUID,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict:
    """Hide the catalog row. Runs, presets, connections, and result layers stay."""
    plugin = await _plugin_or_404(db, plugin_id)
    if not viewer_may_remove(
        plugin,
        viewer_id=user.id,
        viewer_is_admin=True,
    ):
        raise HTTPException(
            status_code=403,
            detail="Only a product admin or the user who added this plug-in can remove it.",
        )
    usage = await _usage_map(db, [plugin.id])
    runs, projects = usage.get(plugin.id, (0, 0))
    plugin.archived_at = datetime.now(UTC)
    await db.commit()
    await db.refresh(plugin)
    return {
        "ok": True,
        "id": str(plugin.id),
        "archivedAt": plugin.archived_at.isoformat(),
        "pastRuns": runs,
        "pastProjects": projects,
    }


@router.post("/{plugin_id}/archive")
async def archive_plugin_route(
    plugin_id: UUID,
    body: ArchiveIn,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict:
    """Hide a plug-in and delete its runs and connections. Product roles only, unless the dev setting is off."""
    plugin = await _plugin_or_404(db, plugin_id, allow_archived=True)
    if plugin.archived_at is not None:
        return {
            "id": str(plugin.id),
            "slug": plugin.slug,
            "archivedAt": plugin.archived_at.isoformat(),
            "removedRuns": 0,
            "removedConnections": 0,
            "deletedResultLayers": body.deleteResultLayers,
        }
    from app.routers.plugin_project import _delete_result_layers, _published_map_titles

    return await archive_plugin(
        db,
        plugin,
        storage=get_artifact_storage(),
        jobs_root=Path(get_settings().plugin_jobs_root),
        delete_result_layers=body.deleteResultLayers,
        delete_layers=_delete_result_layers,
        cancel=cancel_run,
        published_map_titles_for=_published_map_titles,
    )
