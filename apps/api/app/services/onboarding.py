"""Onboarding: seed project_layers + workspace_state snapshot stub."""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Any
from uuid import UUID, uuid4

from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Project, ProjectLayer, ProjectWorkspaceState
from app.services.catalog_stage import resolve_stageable_catalog_source

BASIC_SOURCE_CAP = 20


def _cap_from_layers_limit(lim: object) -> int | None:
    """None = unlimited. Mirrors layersPerProject (≥1000 or <0 → Unlimited)."""
    try:
        n = int(lim)  # type: ignore[arg-type]
    except (TypeError, ValueError):
        return BASIC_SOURCE_CAP
    if n < 0 or n >= 1000:
        return None
    return n


async def selection_cap_for_user(db: AsyncSession, user) -> int | None:
    """Effective layersPerProject from DB policy (or defaults)."""
    from app.services.membership import effective_membership

    eff = await effective_membership(db, user)
    lim = (eff.get("limits") or {}).get("layersPerProject", BASIC_SOURCE_CAP)
    return _cap_from_layers_limit(lim)


async def projects_cap_for_user(db: AsyncSession, user) -> int | None:
    from app.services.membership import effective_membership

    eff = await effective_membership(db, user)
    lim = (eff.get("limits") or {}).get("projectsPerUser", -1)
    return _cap_from_layers_limit(lim)  # same unlimited rule


async def seed_project_layers(
    db: AsyncSession,
    project: Project,
    selected_source_ids: list[UUID],
    *,
    user,
    collab_group_id: UUID | None = None,
) -> list[ProjectLayer]:
    if not selected_source_ids:
        return []

    layers: list[ProjectLayer] = []
    seen: set[UUID] = set()
    for sid in selected_source_ids:
        s = await resolve_stageable_catalog_source(
            db, sid, user, collab_group_id=collab_group_id
        )
        if s.id in seen:
            continue
        seen.add(s.id)
        layer = ProjectLayer(
            id=uuid4(),
            project_id=project.id,
            catalog_source_id=s.id,
            catalog_layer_id=s.layer_id,
            layer_key=s.layer_key,
            dimension=s.dimension,
            display_title=s.display_title,
            status="staged",
            sort_order=len(layers),
        )
        db.add(layer)
        layers.append(layer)
    return layers


def build_workspace_snapshot(layers: list[ProjectLayer]) -> dict[str, Any]:
    """Seed v2 workspace snapshot used by Phase A board UI."""
    from app.services.workspace import build_workspace_snapshot_v2

    return build_workspace_snapshot_v2(layers)


async def seed_workspace_state(
    db: AsyncSession, project: Project, layers: list[ProjectLayer]
) -> ProjectWorkspaceState:
    state = ProjectWorkspaceState(
        id=uuid4(),
        project_id=project.id,
        snapshot=build_workspace_snapshot(layers),
    )
    db.add(state)
    return state


def onboarding_completed_payload(
    selected_source_ids: list[UUID],
    *,
    boundary_source_id: UUID | None = None,
) -> dict[str, Any]:
    payload: dict[str, Any] = {
        "completed": True,
        "selectedSourceIds": [str(i) for i in selected_source_ids],
        "completedAt": datetime.now(UTC).isoformat(),
    }
    if boundary_source_id is not None:
        payload["boundarySourceId"] = str(boundary_source_id)
    return payload
