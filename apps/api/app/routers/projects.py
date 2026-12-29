from datetime import UTC, datetime
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response, status
from pydantic import BaseModel
from sqlalchemy import bindparam, func, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import get_current_user
from app.db import get_db
from app.models import (
    CatalogSource,
    GroupProject,
    Project,
    ProjectGroup,
    ProjectLayer,
    User,
)
from app.services.catalog_stage import require_group_member
from app.services.unique_names import (
    assert_project_folder_name_available,
    assert_project_name_available,
)
from app.services.design_revisions import (
    apply_revision_to_snapshot,
    can_restore_design,
    checkpoint_snapshot_designs,
    group_role_for_project,
    list_revisions,
    maybe_checkpoint_tab,
    revision_authors,
)
from app.models import ProjectDesignRevision
from app.schemas import (
    ProjectCreate,
    ProjectGroupCreate,
    ProjectGroupOut,
    ProjectGroupUpdate,
    ProjectLayerAddOut,
    ProjectLayerAddRequest,
    ProjectLayerClipOut,
    ProjectLayerClipRequest,
    ProjectLayerOut,
    ProjectLibraryOut,
    ProjectOnboardRequest,
    ProjectOut,
    ProjectUpdate,
    WorkflowMaterializeRowOut,
    WorkflowMaterializeRowRequest,
    WorkspaceStateOut,
    WorkspaceStatePut,
    DesignRevisionPut,
    DesignRevisionOut,
    DesignRevisionDetailOut,
)
from app.services.workflow_materialize import materialize_workflow_row
from app.catalog_ingest import geometry_kind_from_summary
from app.viewport_tiles import RULES, draws_as_tiles, geometry_family
from app.services.clip import (
    clip_project_layer,
    clip_project_layers,
    get_layer_attributes,
    get_layer_chart,
    sample_layer_properties,
    get_layer_export_geojson,
    get_layer_geojson,
)
from app.services.layer_response_cache import cached_layer_json
from app.services.live_refresh import (
    is_live_document,
    last_refreshed_at,
    live_data_version,
    refresh_live_source,
    source_is_live,
)
from app.services.onboarding import (
    onboarding_completed_payload,
    projects_cap_for_user,
    seed_project_layers,
    seed_workspace_state,
    selection_cap_for_user,
)
from app.services.study_area import (
    boundary_feature_polygon_geojson,
    county_polygon_geojson,
    get_boundary_source_for_user,
    get_study_area_display_geojson,
    get_study_area_geojson,
    normalize_county_name,
    radius_polygon_geojson,
    set_project_geometries,
    validate_and_normalize_study_polygon,
)
from app.services.spatial_ops import (
    register_filter_derived_layer,
    run_spatial_question,
    run_spatial_tool,
)
from app.services.clean_ai import register_clean_ai_layer
from app.services.project_access import (
    accessible_project,
    project_is_collaborative,
    shared_project_ids,
)
from app.services.workspace import (
    delete_project_layer_rows,
    release_project_layer_catalog_slot,
    add_project_layer,
    board_with_extra_removals,
    get_or_create_workspace_state,
    put_workspace_snapshot,
    record_clipped_layers_on_map,
)

router = APIRouter(prefix="/projects", tags=["projects"])


async def _owned_project(
    db: AsyncSession,
    project_id: UUID,
    user: User,
    *,
    with_layers: bool = False,
    owner_only: bool = False,
    require_edit: bool = False,
) -> Project:
    return await accessible_project(
        db,
        project_id,
        user,
        with_layers=with_layers,
        owner_only=owner_only,
        require_edit=require_edit,
    )


def _catalog_geometry_kind(doc: dict) -> str | None:
    raw = doc.get("geometryKind")
    if raw in {"point", "line", "polygon", "mixed"}:
        return str(raw)
    return None


async def _feature_geometry_kinds(
    db: AsyncSession, layer_ids: list[UUID]
) -> dict[str, str | None]:
    """Dominant PostGIS geometry per clipped/derived project layer."""
    if not layer_ids:
        return {}
    result = await db.execute(
        text(
            """
            SELECT project_layer_id AS lid,
                   ST_GeometryType(geom) AS geom_type,
                   COUNT(*)::int AS n
            FROM project_layer_features
            WHERE project_layer_id IN :ids
            GROUP BY project_layer_id, ST_GeometryType(geom)
            """
        ).bindparams(bindparam("ids", expanding=True)),
        {"ids": layer_ids},
    )
    by_layer: dict[str, dict[str, int]] = {}
    for row in result.mappings():
        lid = str(row["lid"])
        by_layer.setdefault(lid, {})[str(row["geom_type"])] = int(row["n"])
    return {
        lid: geometry_kind_from_summary(summary)
        for lid, summary in by_layer.items()
    }


async def _feature_bboxes(
    db: AsyncSession, layer_ids: list[UUID]
) -> dict[str, list[float]]:
    """[west, south, east, north] of stored features. Skips tile-only layers."""
    if not layer_ids:
        return {}
    result = await db.execute(
        text(
            """
            SELECT project_layer_id AS lid,
                   ST_XMin(ST_Extent(geom)) AS west,
                   ST_YMin(ST_Extent(geom)) AS south,
                   ST_XMax(ST_Extent(geom)) AS east,
                   ST_YMax(ST_Extent(geom)) AS north
            FROM project_layer_features
            WHERE project_layer_id IN :ids AND geom IS NOT NULL
            GROUP BY project_layer_id
            """
        ).bindparams(bindparam("ids", expanding=True)),
        {"ids": layer_ids},
    )
    out: dict[str, list[float]] = {}
    for row in result.mappings():
        if row["west"] is None:
            continue
        out[str(row["lid"])] = [
            float(row["west"]),
            float(row["south"]),
            float(row["east"]),
            float(row["north"]),
        ]
    return out


def _layer_extent(
    layer: ProjectLayer,
    feature_bbox: dict[str, list[float]],
    bbox_by_source: dict,
    coverage_by_source: dict,
) -> list[float] | None:
    """Stored features when this layer has its own rows; otherwise the catalog box for tiles and rasters."""
    own = feature_bbox.get(str(layer.id))
    if own:
        return own
    if not layer.catalog_source_id:
        return None
    tiles = (layer.error_message or "").startswith("VIEWPORT_TILES|")
    coverage = coverage_by_source.get(layer.catalog_source_id)
    raster = coverage in {"raster", "image"}
    if not tiles and not raster:
        return None
    return bbox_by_source.get(layer.catalog_source_id)


def _plugin_field_text(lineage: dict | None) -> tuple[dict[str, str] | None, dict[str, str] | None]:
    """Report descriptions become the aliases and descriptions shown for a plug-in layer."""
    fields = lineage.get("fields") if isinstance(lineage, dict) else None
    if not isinstance(fields, list):
        return None, None
    aliases: dict[str, str] = {}
    descriptions: dict[str, str] = {}
    for field in fields:
        if not isinstance(field, dict):
            continue
        name = field.get("name")
        description = field.get("description")
        if isinstance(name, str) and name.strip() and isinstance(description, str) and description.strip():
            aliases[name.strip()] = description.strip()
            descriptions[name.strip()] = description.strip()
    return (aliases or None), (descriptions or None)


def _plugin_coverage_kind(layer: ProjectLayer) -> str | None:
    if not (layer.layer_key or "").startswith("plugin:"):
        return None
    lineage = layer.lineage if isinstance(layer.lineage, dict) else None
    kind = lineage.get("coverageKind") if lineage else None
    return kind if kind in {"raster", "vector"} else None


async def project_layers_to_out(
    db: AsyncSession, layers: list[ProjectLayer]
) -> list[ProjectLayerOut]:
    """Serialize project layers with catalog aliases, descriptions, and live flags."""
    from app.services.derive_filter import filter_uses_tiles, is_filter_layer

    source_meta: dict[
        UUID,
        tuple[
            str | None,
            dict[str, str],
            dict[str, str],
            bool,
            int,
            str | None,
            str | None,
            str | None,
            str | None,
            str | None,
        ],
    ] = {}
    source_ids = [l.catalog_source_id for l in layers if l.catalog_source_id]
    catalog_geom: dict[UUID, str] = {}
    coverage_by_source: dict[UUID, str] = {}
    image_template_by_source: dict[UUID, str] = {}
    bbox_by_source: dict[UUID, list[float]] = {}
    catalogs_by_id: dict[UUID, CatalogSource] = {}
    if source_ids:
        src_result = await db.execute(
            select(CatalogSource).where(CatalogSource.id.in_(source_ids))
        )
        for src in src_result.scalars().all():
            catalogs_by_id[src.id] = src
            doc = src.document if isinstance(src.document, dict) else {}
            display_field = str(doc.get("displayField") or "").strip() or None
            aliases: dict[str, str] = {}
            descriptions: dict[str, str] = {}
            raw_fields = doc.get("fields") if isinstance(doc.get("fields"), list) else []
            for f in raw_fields:
                if not isinstance(f, dict):
                    continue
                name = str(f.get("name") or "").strip()
                if not name:
                    continue
                alias = str(f.get("alias") or name).strip() or name
                aliases[name] = alias
                desc = str(f.get("description") or "").strip()
                if desc:
                    descriptions[name] = desc
            artifact = doc.get("artifact") if isinstance(doc.get("artifact"), dict) else {}
            provenance = (
                doc.get("provenance") if isinstance(doc.get("provenance"), dict) else {}
            )
            citation = str(artifact.get("citation") or "").strip() or None
            citation_publisher = (
                str(
                    provenance.get("agency")
                    or provenance.get("publisher")
                    or doc.get("publisher")
                    or ""
                ).strip()
                or None
            )
            citation_url = (
                str(
                    provenance.get("canonicalUrl")
                    or doc.get("webPage")
                    or provenance.get("sourceDocumentUrl")
                    or ""
                ).strip()
                or None
            )
            citation_year = (
                str(
                    artifact.get("publishedDate")
                    or doc.get("dataLastUpdated")
                    or ""
                ).strip()[:4]
                or None
            )
            if citation_year and not citation_year.isdigit():
                citation_year = None
            source_meta[src.id] = (
                display_field,
                aliases,
                descriptions,
                is_live_document(doc),
                live_data_version(doc),
                citation,
                citation_publisher,
                citation_url,
                citation_year,
                last_refreshed_at(doc),
            )
            from app.catalog_serialize import catalog_coverage_kind

            coverage_by_source[src.id] = catalog_coverage_kind(src)
            from app.services.live_raster import image_export_template

            image_doc = doc.get("image") if isinstance(doc.get("image"), dict) else {}
            service = str(image_doc.get("serviceUrl") or "").strip()
            if coverage_by_source[src.id] == "image" and service:
                image_template_by_source[src.id] = image_export_template(service)
            raw_bbox = src.bbox if isinstance(src.bbox, list) else None
            if raw_bbox and len(raw_bbox) == 4:
                try:
                    bbox_by_source[src.id] = [float(v) for v in raw_bbox]
                except (TypeError, ValueError):
                    pass
            catalog_kind = _catalog_geometry_kind(doc)
            if catalog_kind:
                catalog_geom[src.id] = catalog_kind

    geom_by_layer: dict[str, str | None] = {}
    missing_geom: list[UUID] = []
    for layer in layers:
        kind = (
            catalog_geom.get(layer.catalog_source_id)
            if layer.catalog_source_id
            else None
        )
        if kind:
            geom_by_layer[str(layer.id)] = kind
        elif (
            layer.catalog_source_id
            and coverage_by_source.get(layer.catalog_source_id) in {"raster", "image"}
        ):
            geom_by_layer[str(layer.id)] = None
        else:
            missing_geom.append(layer.id)
    if missing_geom:
        geom_by_layer.update(await _feature_geometry_kinds(db, missing_geom))
    copied_ids = [
        layer.id
        for layer in layers
        if not (layer.error_message or "").startswith("VIEWPORT_TILES|")
    ]
    feature_bbox = await _feature_bboxes(db, copied_ids)

    from app.services.source_citation import resolve_layer_citation

    layers_by_id = {str(layer.id): layer for layer in layers}
    layer_outs: list[ProjectLayerOut] = []
    for layer in layers:
        display_field = None
        field_aliases: dict[str, str] | None = None
        field_descriptions: dict[str, str] | None = None
        is_live = False
        live_ver = 0
        citation = None
        citation_title = None
        citation_publisher = None
        citation_url = None
        citation_year = None
        citation_license = None
        citation_accessed = None
        citation_version = None
        citation_note = None
        catalog_last_refreshed = None
        if layer.catalog_source_id and layer.catalog_source_id in source_meta:
            (
                display_field,
                aliases,
                descriptions,
                is_live,
                live_ver,
                citation,
                citation_publisher,
                citation_url,
                citation_year,
                catalog_last_refreshed,
            ) = source_meta[layer.catalog_source_id]
            # A service compile stores its own rows. Catalog aliases belong to
            # the dataset the compile started from, and the sheet would open
            # that schema first. Labels for copied fields still come from the
            # row keys; the attributes response sets the column order.
            if (layer.layer_key or "").startswith("service:"):
                display_field = None
            else:
                field_aliases = aliases or None
            field_descriptions = descriptions or None
        elif (layer.layer_key or "").startswith("plugin:"):
            field_aliases, field_descriptions = _plugin_field_text(layer.lineage)
        key = layer.layer_key or ""
        blocked = (layer.dimension or "") in {"service", "plugin"} or key.startswith(
            ("service:", "plugin:")
        )
        structured = resolve_layer_citation(layer, catalogs_by_id, layers_by_id)
        if structured:
            citation_title = structured.get("title")
            citation_publisher = structured.get("publisher")
            citation_url = structured.get("url")
            year = structured.get("year")
            citation_year = str(year) if year is not None else None
            citation_license = structured.get("license")
            citation_accessed = structured.get("accessed")
            citation_version = structured.get("version")
            citation_note = structured.get("note")
            if citation_note or blocked:
                citation = None
        elif blocked:
            citation = None
            citation_title = None
            citation_publisher = None
            citation_url = None
            citation_year = None
        layer_outs.append(
            ProjectLayerOut(
                id=layer.id,
                catalog_source_id=layer.catalog_source_id,
                catalog_layer_id=layer.catalog_layer_id,
                layer_key=layer.layer_key,
                dimension=layer.dimension,
                display_title=layer.display_title,
                status=layer.status,
                sort_order=layer.sort_order,
                error_message=layer.error_message,
                feature_count=layer.feature_count,
                clipped_at=layer.clipped_at,
                display_field=display_field,
                field_aliases=field_aliases,
                field_descriptions=field_descriptions,
                is_live=is_live,
                live_data_version=live_ver,
                catalog_last_refreshed_at=catalog_last_refreshed,
                citation=citation,
                citation_title=citation_title,
                citation_publisher=citation_publisher,
                citation_url=citation_url,
                citation_year=citation_year,
                citation_license=citation_license,
                citation_accessed=citation_accessed,
                citation_version=citation_version,
                citation_note=citation_note,
                geometry_kind=geom_by_layer.get(str(layer.id)),
                lineage=layer.lineage if isinstance(layer.lineage, dict) else None,
                card_template=layer.card_template if isinstance(layer.card_template, dict) else None,
                coverage_kind=(
                    coverage_by_source.get(layer.catalog_source_id)
                    if layer.catalog_source_id
                    else _plugin_coverage_kind(layer)
                ),
                image_tile_template=(
                    image_template_by_source.get(layer.catalog_source_id)
                    if layer.catalog_source_id
                    else None
                ),
                extent=_layer_extent(
                    layer,
                    feature_bbox,
                    bbox_by_source,
                    coverage_by_source,
                ),
            )
        )
        built = layer_outs[-1]
        coverage = (
            coverage_by_source.get(layer.catalog_source_id)
            if layer.catalog_source_id
            else None
        )
        tile_layer = (
            filter_uses_tiles(int(layer.feature_count or 0))
            if is_filter_layer(layer)
            else draws_as_tiles(
                int(layer.feature_count or 0),
                geometry=geom_by_layer.get(str(layer.id)),
            )
        )
        if (
            built.display_mode != "tiles"
            and layer.catalog_source_id
            and coverage not in {"raster", "image"}
            and tile_layer
        ):
            built.display_mode = "tiles"
            built.tile_min_zoom = RULES[
                geometry_family(geom_by_layer.get(str(layer.id)))
            ].min_zoom
        if coverage == "raster" and built.tile_min_zoom is None:
            from app.services.raster_tiles import raster_display_zoom

            native = raster_display_zoom(layer.project_id, layer.id)
            if native is not None:
                built.tile_min_zoom = native
    return layer_outs


async def project_to_out(
    db: AsyncSession, project: Project
) -> ProjectOut:
    layers = list(getattr(project, "layers", None) or [])
    if not layers and project.id:
        # refresh relationship if not loaded
        await db.refresh(project, attribute_names=["layers", "workspace_state"])
        layers = list(project.layers or [])

    layer_outs = await project_layers_to_out(db, layers)
    feature_count_total = sum(max(0, int(layer.feature_count or 0)) for layer in layer_outs)

    study = await get_study_area_geojson(db, project.id)
    study_display = await get_study_area_display_geojson(db, project.id)
    ws = getattr(project, "workspace_state", None)
    group_name: str | None = None
    if project.group_id:
        # Never touch project.group — lazy load raises MissingGreenlet under async.
        grp = await db.get(ProjectGroup, project.group_id)
        if grp is not None:
            group_name = grp.name
    boundary_source_id: UUID | None = None
    ob = project.onboarding if isinstance(project.onboarding, dict) else {}
    raw_bsid = ob.get("boundarySourceId") or ob.get("boundary_source_id")
    if raw_bsid:
        try:
            boundary_source_id = UUID(str(raw_bsid))
        except (TypeError, ValueError):
            boundary_source_id = None
    from app.services.analysis_crs import describe_analysis_crs

    analysis = describe_analysis_crs(int(getattr(project, "analysis_srid", None) or 3310))
    return ProjectOut(
        id=project.id,
        owner_id=project.owner_id,
        name=project.name,
        description=project.description,
        archived_at=project.archived_at,
        group_id=project.group_id,
        group_name=group_name,
        mode=project.mode,
        boundary_type=project.boundary_type,
        county_name=project.county_name,
        county_fips=project.county_fips,
        center_lat=project.center_lat,
        center_lng=project.center_lng,
        radius_km=project.radius_km,
        radius_miles=project.radius_miles,
        analysis_srid=int(analysis["epsg"]),
        analysis_crs_name=analysis["name"],
        analysis_crs_proj4=analysis["proj4"],
        analysis_crs_unit=analysis["units"],
        boundary_source_id=boundary_source_id,
        onboarding=project.onboarding,
        study_area=study,
        study_area_display=study_display or study,
        layers=layer_outs,
        layer_count=len(layer_outs),
        feature_count_total=feature_count_total,
        workspace_seeded=ws is not None,
        collaborative=await project_is_collaborative(db, project.id),
        collab_group_ids=(
            await _collab_group_ids_for_projects(db, [project.id])
        ).get(project.id, []),
        created_at=project.created_at,
        updated_at=project.updated_at,
    )


async def _owned_group(
    db: AsyncSession, group_id: UUID, user: User
) -> ProjectGroup:
    result = await db.execute(
        select(ProjectGroup).where(
            ProjectGroup.id == group_id, ProjectGroup.owner_id == user.id
        )
    )
    group = result.scalar_one_or_none()
    if group is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Group not found")
    return group


async def group_to_out(db: AsyncSession, group: ProjectGroup) -> ProjectGroupOut:
    archived_clause = (
        Project.archived_at.is_not(None)
        if group.archived_at is not None
        else Project.archived_at.is_(None)
    )
    count = await db.scalar(
        select(func.count())
        .select_from(Project)
        .where(Project.group_id == group.id, archived_clause)
    )
    return ProjectGroupOut(
        id=group.id,
        name=group.name,
        archived_at=group.archived_at,
        project_count=int(count or 0),
        created_at=group.created_at,
        updated_at=group.updated_at,
    )


async def _group_project_counts(
    db: AsyncSession, group_ids: list[UUID], *, archived: bool
) -> dict[UUID, int]:
    if not group_ids:
        return {}
    archived_clause = (
        Project.archived_at.is_not(None) if archived else Project.archived_at.is_(None)
    )
    result = await db.execute(
        select(Project.group_id, func.count())
        .where(Project.group_id.in_(group_ids), archived_clause)
        .group_by(Project.group_id)
    )
    return {gid: int(n) for gid, n in result.all() if gid is not None}


@router.get("/groups", response_model=list[ProjectGroupOut])
async def list_project_groups(
    archived: bool = Query(default=False),
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> list[ProjectGroupOut]:
    stmt = select(ProjectGroup).where(ProjectGroup.owner_id == user.id)
    if archived:
        stmt = stmt.where(ProjectGroup.archived_at.is_not(None))
    else:
        stmt = stmt.where(ProjectGroup.archived_at.is_(None))
    stmt = stmt.order_by(ProjectGroup.name.asc())
    result = await db.execute(stmt)
    groups = list(result.scalars().all())
    counts = await _group_project_counts(
        db, [g.id for g in groups], archived=archived
    )
    # Empty folders stay until Home archives or removes them. Onboarding can
    # create a folder before it has a project.
    return [
        ProjectGroupOut(
            id=g.id,
            name=g.name,
            archived_at=g.archived_at,
            project_count=counts.get(g.id, 0),
            created_at=g.created_at,
            updated_at=g.updated_at,
        )
        for g in groups
    ]


@router.post("/groups", response_model=ProjectGroupOut, status_code=status.HTTP_201_CREATED)
async def create_project_group(
    body: ProjectGroupCreate,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> ProjectGroupOut:
    name = body.name.strip()
    if not name:
        raise HTTPException(status_code=400, detail="Group name is required")
    await assert_project_folder_name_available(db, owner_id=user.id, name=name)
    group = ProjectGroup(id=uuid4(), owner_id=user.id, name=name)
    db.add(group)
    await db.commit()
    await db.refresh(group)
    return await group_to_out(db, group)


@router.patch("/groups/{group_id}", response_model=None)
async def update_project_group(
    group_id: UUID,
    body: ProjectGroupUpdate,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
):
    group = await _owned_group(db, group_id, user)

    if body.dissolve is True:
        result = await db.execute(
            select(Project).where(
                Project.group_id == group.id, Project.owner_id == user.id
            )
        )
        for project in result.scalars().all():
            project.group_id = None
        await db.delete(group)
        await db.commit()
        return Response(status_code=status.HTTP_204_NO_CONTENT)

    if body.name is not None:
        name = body.name.strip()
        if not name:
            raise HTTPException(status_code=400, detail="Group name is required")
        if group.archived_at is None or body.archived is False:
            await assert_project_folder_name_available(
                db, owner_id=user.id, name=name, exclude_id=group.id
            )
        group.name = name
    if body.archived is True:
        now = datetime.now(UTC)
        group.archived_at = now
        # Soft-archive every project in the group
        result = await db.execute(
            select(Project).where(
                Project.group_id == group.id, Project.owner_id == user.id
            )
        )
        for project in result.scalars().all():
            if project.archived_at is None:
                project.archived_at = now
    elif body.archived is False:
        await assert_project_folder_name_available(
            db, owner_id=user.id, name=group.name, exclude_id=group.id
        )
        group.archived_at = None
        result = await db.execute(
            select(Project).where(
                Project.group_id == group.id, Project.owner_id == user.id
            )
        )
        for project in result.scalars().all():
            await assert_project_name_available(
                db, owner_id=user.id, name=project.name, exclude_id=project.id
            )
            project.archived_at = None
    await db.commit()
    await db.refresh(group)
    return await group_to_out(db, group)


@router.delete("/groups/{group_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_project_group(
    group_id: UUID,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> None:
    """Delete an archived group and all projects inside it."""
    group = await _owned_group(db, group_id, user)
    if group.archived_at is None:
        raise HTTPException(
            status_code=400,
            detail="Archive the group before deleting it",
        )
    result = await db.execute(
        select(Project).where(
            Project.group_id == group.id, Project.owner_id == user.id
        )
    )
    for project in result.scalars().all():
        await db.delete(project)
    await db.delete(group)
    await db.commit()


async def _library_layer_stats(
    db: AsyncSession, project_ids: list[UUID]
) -> dict[UUID, tuple[int, int]]:
    """project_id → (layer_count, feature_count_total)."""
    if not project_ids:
        return {}
    result = await db.execute(
        select(
            ProjectLayer.project_id,
            func.count(ProjectLayer.id),
            func.coalesce(func.sum(ProjectLayer.feature_count), 0),
        )
        .where(ProjectLayer.project_id.in_(project_ids))
        .group_by(ProjectLayer.project_id)
    )
    return {pid: (int(n), int(total)) for pid, n, total in result.all()}


async def _collab_group_ids_for_projects(
    db: AsyncSession, project_ids: list[UUID]
) -> dict[UUID, list[UUID]]:
    if not project_ids:
        return {}
    result = await db.execute(
        select(GroupProject.project_id, GroupProject.group_id).where(
            GroupProject.project_id.in_(project_ids)
        )
    )
    mapping: dict[UUID, list[UUID]] = {}
    for pid, gid in result.all():
        mapping.setdefault(pid, []).append(gid)
    return mapping


@router.get("", response_model=list[ProjectLibraryOut])
async def list_projects(
    archived: bool = Query(default=False),
    group_id: UUID | None = Query(default=None),
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> list[ProjectLibraryOut]:
    """Home Projects: the user's own projects that are not in a collaboration Group."""
    stmt = (
        select(Project, ProjectGroup.name)
        .outerjoin(ProjectGroup, Project.group_id == ProjectGroup.id)
        .where(Project.owner_id == user.id)
    )
    if archived:
        stmt = stmt.where(Project.archived_at.is_not(None))
    else:
        stmt = stmt.where(Project.archived_at.is_(None))
    if group_id is not None:
        stmt = stmt.where(Project.group_id == group_id)
    stmt = stmt.order_by(Project.updated_at.desc())
    result = await db.execute(stmt)
    rows = list(result.all())
    shared_ids = set(await shared_project_ids(db, user.id))
    if shared_ids:
        rows = [row for row in rows if row[0].id not in shared_ids]
    stats = await _library_layer_stats(db, [project.id for project, _name in rows])
    collab_ids = await _collab_group_ids_for_projects(
        db, [project.id for project, _name in rows]
    )
    outs: list[ProjectLibraryOut] = []
    for project, group_name in rows:
        layer_count, feature_count_total = stats.get(project.id, (0, 0))
        shared = project.owner_id != user.id
        outs.append(
            ProjectLibraryOut(
                id=project.id,
                owner_id=project.owner_id,
                name=project.name,
                description=project.description,
                archived_at=project.archived_at,
                group_id=project.group_id,
                group_name=group_name,
                mode=project.mode,
                layer_count=layer_count,
                feature_count_total=feature_count_total,
                shared=shared,
                shared_group_name="Shared" if shared else None,
                collab_group_ids=collab_ids.get(project.id, []),
                created_at=project.created_at,
                updated_at=project.updated_at,
            )
        )
    return outs


@router.post("", response_model=ProjectOut, status_code=status.HTTP_201_CREATED)
async def create_project(
    body: ProjectCreate,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> ProjectOut:
    """Legacy thin create (name only). Prefer POST /projects/onboard for study-area projects."""
    projects_cap = await projects_cap_for_user(db, user)
    if projects_cap is not None:
        active = await db.scalar(
            select(func.count())
            .select_from(Project)
            .where(Project.owner_id == user.id, Project.archived_at.is_(None))
        ) or 0
        if int(active) >= projects_cap:
            raise HTTPException(
                status_code=400,
                detail=f"This app allows up to {projects_cap} projects. Archive one to create another.",
            )

    await assert_project_name_available(db, owner_id=user.id, name=body.name)
    project = Project(
        id=uuid4(),
        owner_id=user.id,
        name=body.name.strip(),
        description=(body.description.strip() if body.description else None),
        mode="bottom_up",
        analysis_srid=3310,
    )
    db.add(project)
    await db.commit()
    project = await _owned_project(db, project.id, user, with_layers=True)
    return await project_to_out(db, project)


@router.post("/onboard", response_model=ProjectOut, status_code=status.HTTP_201_CREATED)
async def onboard_project(
    body: ProjectOnboardRequest,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> ProjectOut:
    """Atomic create: study area + staged layers + workspace stub. Only called on Finish."""
    mode = (body.mode or "bottom_up").strip().lower()
    if mode != "bottom_up":
        raise HTTPException(
            status_code=400,
            detail="Only Study Area (bottom_up) is available; Top-Down is coming soon",
        )

    projects_cap = await projects_cap_for_user(db, user)
    if projects_cap is not None:
        active = await db.scalar(
            select(func.count())
            .select_from(Project)
            .where(Project.owner_id == user.id, Project.archived_at.is_(None))
        ) or 0
        if int(active) >= projects_cap:
            raise HTTPException(
                status_code=400,
                detail=f"This app allows up to {projects_cap} projects. Archive one to create another.",
            )

    cap = await selection_cap_for_user(db, user)
    if cap is not None and len(body.selectedSourceIds) > cap:
        raise HTTPException(
            status_code=400,
            detail=f"A project can use up to {cap} catalog sources. Deselect some to continue.",
        )

    collab_group_id = body.collab_group_id
    if collab_group_id is not None:
        await require_group_member(db, collab_group_id, user)

    boundary = body.boundary or {}
    btype = str(boundary.get("type") or "").strip().lower()
    if btype not in {"county", "catalog"}:
        raise HTTPException(
            status_code=400,
            detail="Study boundary must come from a catalog dataset",
        )

    county_name: str | None = None
    center_lat: float | None = None
    center_lng: float | None = None
    radius_miles: float | None = None
    location_lng: float | None = None
    location_lat: float | None = None
    source_id: UUID | None = None

    if btype == "county":
        county_name = normalize_county_name(str(boundary.get("countyName") or ""))
        if not county_name:
            raise HTTPException(status_code=400, detail="countyName is required")
        study_geom = await county_polygon_geojson(db, county_name)
    elif btype == "catalog":
        raw_sid = boundary.get("sourceId") or boundary.get("source_id")
        try:
            source_id = UUID(str(raw_sid))
        except (TypeError, ValueError) as exc:
            raise HTTPException(
                status_code=400, detail="sourceId is required for catalog boundary"
            ) from exc
        feature_name = str(
            boundary.get("featureName")
            or boundary.get("feature_name")
            or boundary.get("countyName")
            or ""
        ).strip()
        if not feature_name:
            raise HTTPException(status_code=400, detail="featureName is required")
        source = await get_boundary_source_for_user(db, source_id, user)
        study_geom = await boundary_feature_polygon_geojson(db, source, feature_name)
        county_name = normalize_county_name(feature_name)
    elif btype == "radius" and "geometry" not in boundary:
        try:
            center_lat = float(boundary["centerLat"])
            center_lng = float(boundary["centerLng"])
            radius_miles = float(boundary["radiusMiles"])
        except (KeyError, TypeError, ValueError) as e:
            raise HTTPException(
                status_code=400,
                detail="radius boundary requires centerLat, centerLng, radiusMiles",
            ) from e
        study_geom = await radius_polygon_geojson(
            db, lng=center_lng, lat=center_lat, radius_miles=radius_miles
        )
        location_lng = center_lng
        location_lat = center_lat
    else:
        # square | rectangle | hexagons | polygon | radius-with-geometry
        geom = boundary.get("geometry")
        if not isinstance(geom, dict):
            raise HTTPException(
                status_code=400,
                detail=f"{btype} boundary requires a GeoJSON geometry",
            )
        study_geom = await validate_and_normalize_study_polygon(db, geom)
        try:
            center_lat = float(boundary.get("centerLat")) if boundary.get("centerLat") is not None else None
            center_lng = float(boundary.get("centerLng")) if boundary.get("centerLng") is not None else None
        except (TypeError, ValueError):
            center_lat = center_lng = None
        if center_lat is not None and center_lng is not None:
            location_lat = center_lat
            location_lng = center_lng
        # Persist as polygon for clipping; keep original type for UX
        if btype == "radius":
            try:
                radius_miles = float(boundary.get("radiusMiles") or 0) or None
            except (TypeError, ValueError):
                radius_miles = None

    await assert_project_name_available(db, owner_id=user.id, name=body.name)
    from shapely.geometry import shape

    from app.services.analysis_crs import default_analysis_srid

    try:
        centroid = shape(study_geom).centroid
        analysis_srid = default_analysis_srid(float(centroid.x), float(centroid.y))
    except Exception:
        analysis_srid = 3310
    project = Project(
        id=uuid4(),
        owner_id=user.id,
        name=body.name.strip(),
        description=(body.description.strip() if body.description else None),
        mode=mode,
        analysis_srid=analysis_srid,
        boundary_type=btype,
        county_name=county_name,
        center_lat=center_lat,
        center_lng=center_lng,
        radius_miles=radius_miles,
        radius_km=(radius_miles * 1.609344) if radius_miles is not None else None,
        onboarding=onboarding_completed_payload(
            body.selectedSourceIds,
            boundary_source_id=source_id,
        ),
    )

    group_id = body.group_id
    if group_id is None and (body.group_name or "").strip():
        await assert_project_folder_name_available(
            db, owner_id=user.id, name=body.group_name or ""
        )
        group = ProjectGroup(
            id=uuid4(),
            owner_id=user.id,
            name=body.group_name.strip(),
        )
        db.add(group)
        await db.flush()
        group_id = group.id
    elif group_id is not None:
        await _owned_group(db, group_id, user)
    project.group_id = group_id

    db.add(project)
    await db.flush()

    await set_project_geometries(
        db,
        project.id,
        study_area_geojson=study_geom,
        location_lng=location_lng,
        location_lat=location_lat,
    )

    layers = await seed_project_layers(
        db,
        project,
        body.selectedSourceIds,
        user=user,
        collab_group_id=collab_group_id,
    )
    await seed_workspace_state(db, project, layers)
    await db.commit()

    project = await _owned_project(db, project.id, user, with_layers=True)
    return await project_to_out(db, project)


@router.get("/{project_id}", response_model=ProjectOut)
async def get_project(
    project_id: UUID,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> ProjectOut:
    project = await _owned_project(db, project_id, user, with_layers=True)
    return await project_to_out(db, project)


@router.get("/{project_id}/workspace", response_model=WorkspaceStateOut)
async def get_workspace(
    project_id: UUID,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> WorkspaceStateOut:
    project = await _owned_project(db, project_id, user, with_layers=False)
    state = await get_or_create_workspace_state(db, project)
    await db.commit()
    return WorkspaceStateOut(
        projectId=project.id,
        snapshot=state.snapshot if isinstance(state.snapshot, dict) else {},
        updatedAt=getattr(state, "updated_at", None),
    )


@router.put("/{project_id}/workspace", response_model=WorkspaceStateOut)
async def put_workspace(
    project_id: UUID,
    body: WorkspaceStatePut,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> WorkspaceStateOut:
    project = await _owned_project(db, project_id, user, with_layers=True, require_edit=True)
    # Lock the row first so two overlapping saves cannot both pass the etag check.
    state = await get_or_create_workspace_state(db, project, lock=True)
    current = getattr(state, "updated_at", None)
    stale = False
    if body.expectedUpdatedAt is not None and current is not None:
        cur = current.astimezone(UTC).replace(microsecond=0)
        exp = body.expectedUpdatedAt.astimezone(UTC).replace(microsecond=0)
        stale = cur != exp
    existing = state.snapshot if isinstance(state.snapshot, dict) else None
    incoming = body.snapshot if isinstance(body.snapshot, dict) else {}
    if stale:
        # The older request may be the one that deleted the layer. Keep that
        # deletion on the board that already won, and do not replace that board.
        merged = (
            board_with_extra_removals(existing, incoming)
            if isinstance(existing, dict)
            else None
        )
        if merged is None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail={
                    "code": "STALE_WORKSPACE",
                    "message": "Workspace changed. Reload this object.",
                    "updatedAt": current.isoformat() if current is not None else None,
                },
            )
        snap = await put_workspace_snapshot(db, project, merged)
    else:
        snap = await put_workspace_snapshot(db, project, body.snapshot)
    await db.commit()
    try:
        await checkpoint_snapshot_designs(
            db,
            project_id=project_id,
            snapshot=snap if isinstance(snap, dict) else {},
            user_id=user.id,
        )
        await db.commit()
    except Exception:
        await db.rollback()
    state = await get_or_create_workspace_state(db, project)
    updated = getattr(state, "updated_at", None)
    return WorkspaceStateOut(
        projectId=project.id,
        snapshot=snap,
        updatedAt=updated,
    )


def _revision_out(
    row: ProjectDesignRevision,
    *,
    names: dict,
    can_restore: bool,
) -> DesignRevisionOut:
    uid = row.created_by
    return DesignRevisionOut(
        id=row.id,
        tabId=row.tab_id,
        format=row.format,
        createdAt=row.created_at,
        createdBy=uid,
        displayName=names.get(uid) if uid else None,
        canRestore=can_restore,
    )


@router.get(
    "/{project_id}/tabs/{tab_id}/revisions",
    response_model=list[DesignRevisionOut],
)
async def list_design_revisions(
    project_id: UUID,
    tab_id: str,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> list[DesignRevisionOut]:
    project = await _owned_project(db, project_id, user)
    collaborative = await project_is_collaborative(db, project_id)
    rows = await list_revisions(db, project_id, tab_id)
    names = await revision_authors(db, rows)
    role = await group_role_for_project(db, project_id, user.id)
    restore = can_restore_design(
        project=project,
        user=user,
        group_role=role,
        collaborative=collaborative,
    )
    return [_revision_out(row, names=names, can_restore=restore) for row in rows]


@router.post(
    "/{project_id}/tabs/{tab_id}/revisions",
    response_model=DesignRevisionOut | None,
)
async def post_design_revision(
    project_id: UUID,
    tab_id: str,
    body: DesignRevisionPut,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> DesignRevisionOut | None:
    project = await _owned_project(db, project_id, user, require_edit=True)
    collaborative = await project_is_collaborative(db, project_id)
    fmt = str((body.document or {}).get("format") or "docs")
    row = await maybe_checkpoint_tab(
        db,
        project_id=project_id,
        tab_id=tab_id,
        fmt=fmt,
        document=body.document,
        user_id=user.id,
        force=body.force,
    )
    await db.commit()
    if row is None:
        return None
    names = await revision_authors(db, [row])
    role = await group_role_for_project(db, project_id, user.id)
    restore = can_restore_design(
        project=project,
        user=user,
        group_role=role,
        collaborative=collaborative,
    )
    return _revision_out(row, names=names, can_restore=restore)


@router.get(
    "/{project_id}/tabs/{tab_id}/revisions/{rev_id}",
    response_model=DesignRevisionDetailOut,
)
async def get_design_revision(
    project_id: UUID,
    tab_id: str,
    rev_id: UUID,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> DesignRevisionDetailOut:
    project = await _owned_project(db, project_id, user)
    collaborative = await project_is_collaborative(db, project_id)
    row = await db.get(ProjectDesignRevision, rev_id)
    if row is None or row.project_id != project_id or row.tab_id != tab_id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not found")
    names = await revision_authors(db, [row])
    role = await group_role_for_project(db, project_id, user.id)
    restore = can_restore_design(
        project=project,
        user=user,
        group_role=role,
        collaborative=collaborative,
    )
    base = _revision_out(row, names=names, can_restore=restore)
    return DesignRevisionDetailOut(
        **base.model_dump(),
        document=row.document if isinstance(row.document, dict) else {},
    )


@router.post(
    "/{project_id}/tabs/{tab_id}/revisions/{rev_id}/restore",
    response_model=WorkspaceStateOut,
)
async def restore_design_revision(
    project_id: UUID,
    tab_id: str,
    rev_id: UUID,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> WorkspaceStateOut:
    project = await _owned_project(db, project_id, user, require_edit=True)
    collaborative = await project_is_collaborative(db, project_id)
    role = await group_role_for_project(db, project_id, user.id)
    if not can_restore_design(
        project=project,
        user=user,
        group_role=role,
        collaborative=collaborative,
    ):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only a Group Admin can restore.",
        )
    row = await db.get(ProjectDesignRevision, rev_id)
    if row is None or row.project_id != project_id or row.tab_id != tab_id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not found")
    if not isinstance(row.document, dict):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Empty revision")
    state = await get_or_create_workspace_state(db, project)
    current = state.snapshot if isinstance(state.snapshot, dict) else {}
    next_snap = apply_revision_to_snapshot(current, tab_id, row.document)
    snap = await put_workspace_snapshot(db, project, next_snap)
    await db.commit()
    state = await get_or_create_workspace_state(db, project)
    updated = getattr(state, "updated_at", None)
    return WorkspaceStateOut(projectId=project.id, snapshot=snap, updatedAt=updated)


@router.post(
    "/{project_id}/layers",
    response_model=ProjectLayerAddOut,
    status_code=status.HTTP_201_CREATED,
)
async def add_layer(
    project_id: UUID,
    body: ProjectLayerAddRequest,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> ProjectLayerAddOut:
    project = await _owned_project(db, project_id, user, with_layers=True, require_edit=True)
    layer_cap = await selection_cap_for_user(db, user)
    layer, snap = await add_project_layer(
        db,
        project,
        source_id=body.sourceId,
        layers_cap=layer_cap,
        user=user,
    )
    await db.commit()
    outs = await project_layers_to_out(db, [layer])
    return ProjectLayerAddOut(layer=outs[0], snapshot=snap)


@router.post("/{project_id}/layers/clip", response_model=ProjectLayerClipOut)
async def clip_layers(
    project_id: UUID,
    body: ProjectLayerClipRequest,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> ProjectLayerClipOut:
    if not body.layerIds:
        raise HTTPException(status_code=400, detail="layerIds is required")
    project = await _owned_project(db, project_id, user, with_layers=True, require_edit=True)
    layers = await clip_project_layers(db, project, body.layerIds)
    layer_outs = await project_layers_to_out(db, layers)
    # Reload the board after the clip. The row loaded at request start is stale
    # and used to wipe a map stack the client had just saved.
    state = await get_or_create_workspace_state(db, project, lock=True)
    snap = state.snapshot if isinstance(state.snapshot, dict) else {}
    snap = record_clipped_layers_on_map(
        snap,
        [
            {
                "id": str(layer.id),
                "title": layer.display_title,
                "status": layer.status,
            }
            for layer in layers
        ],
        body.mapBlockId,
    )
    state.snapshot = snap
    await db.commit()
    return ProjectLayerClipOut(layers=layer_outs, snapshot=snap)


@router.post(
    "/{project_id}/layers/{layer_id}/refresh",
    response_model=ProjectLayerOut,
)
async def refresh_project_layer(
    project_id: UUID,
    layer_id: UUID,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> ProjectLayerOut:
    """Pull latest Tier II for a live catalog source, then re-clip this project layer."""
    project = await _owned_project(db, project_id, user, with_layers=True, require_edit=True)
    layer = await db.get(ProjectLayer, layer_id)
    if layer is None or layer.project_id != project.id:
        raise HTTPException(status_code=404, detail="Project layer not found")
    if layer.catalog_source_id is None:
        raise HTTPException(
            status_code=400,
            detail="Only catalog-backed layers can be refreshed",
        )
    if not await source_is_live(db, layer.catalog_source_id):
        raise HTTPException(
            status_code=400,
            detail="Catalog source is not live",
        )
    source = await db.get(CatalogSource, layer.catalog_source_id)
    if source is None:
        raise HTTPException(status_code=404, detail="Catalog source not found")
    try:
        await refresh_live_source(db, source)
    except Exception as exc:
        raise HTTPException(
            status_code=502,
            detail=f"Live refresh failed: {exc}",
        ) from exc
    layer = await clip_project_layer(db, project, layer_id)
    await db.commit()
    outs = await project_layers_to_out(db, [layer])
    return outs[0]


@router.get("/{project_id}/layers/{layer_id}/geojson")
async def layer_geojson(
    request: Request,
    project_id: UUID,
    layer_id: UUID,
    lod: str = Query("display"),
    west: float | None = None,
    south: float | None = None,
    east: float | None = None,
    north: float | None = None,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> Response:
    project = await _owned_project(db, project_id, user, with_layers=True)
    return await cached_layer_json(
        request,
        db,
        project_id=project_id,
        layer_id=layer_id,
        variant=f"geojson:{lod}:{west}:{south}:{east}:{north}",
        build=lambda: _layer_geojson(db, project, layer_id, lod, west, south, east, north),
    )


async def _layer_geojson(
    db: AsyncSession,
    project: Project,
    layer_id: UUID,
    lod: str,
    west: float | None,
    south: float | None,
    east: float | None,
    north: float | None,
) -> dict:
    if lod == "export":
        return await get_layer_export_geojson(db, project, layer_id)
    if lod == "overview":
        from app.services.clip import _catalog_overview_geojson as catalog_overview_geojson

        layer = next((item for item in project.layers or [] if item.id == layer_id), None)
        if layer is not None:
            overview = await catalog_overview_geojson(db, project, layer, limit=80)
            if overview is not None:
                return overview
        return await get_layer_geojson(db, project, layer_id)
    if lod == "view" and None not in (west, south, east, north):
        from app.services.clip import get_layer_view_geojson as layer_view_geojson

        return await layer_view_geojson(
            db,
            project,
            layer_id,
            west=float(west),
            south=float(south),
            east=float(east),
            north=float(north),
        )
    return await get_layer_geojson(db, project, layer_id)


class LayerExportIn(BaseModel):
    format: str = "geojson"
    epsg: int | None = None


@router.get("/{project_id}/layers/{layer_id}/coordinate-info")
async def layer_coordinate_info_route(
    project_id: UUID,
    layer_id: UUID,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict:
    """Original CRS, stored CRS, datum, and raster cell size. Read only."""
    project = await _owned_project(db, project_id, user, with_layers=False)
    layer = await db.get(ProjectLayer, layer_id)
    if layer is None or layer.project_id != project.id:
        raise HTTPException(status_code=404, detail="Project layer not found")
    source = None
    if layer.catalog_source_id is not None:
        source = await db.get(CatalogSource, layer.catalog_source_id)
    from app.services.coordinate_info import layer_coordinate_info as build_info

    doc = source.document if source is not None else None
    coverage = None
    if isinstance(doc, dict):
        coverage = doc.get("coverageKind")
    return build_info(
        document=doc if isinstance(doc, dict) else None,
        coverage_kind=str(coverage) if coverage else None,
        geometry_kind=None,
        lineage=layer.lineage if isinstance(layer.lineage, dict) else None,
    )


@router.post("/{project_id}/layers/{layer_id}/export")
async def export_layer(
    project_id: UUID,
    layer_id: UUID,
    body: LayerExportIn,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> Response:
    """Download the layer. GeoJSON stays EPSG:4326. Other formats use the chosen CRS."""
    project = await _owned_project(db, project_id, user, with_layers=True)
    layer = await db.get(ProjectLayer, layer_id)
    if layer is None or layer.project_id != project.id:
        raise HTTPException(status_code=404, detail="Project layer not found")
    from app.services.layer_export import export_project_layer

    payload, media, filename = await export_project_layer(
        db,
        project,
        layer,
        fmt=body.format,
        epsg=body.epsg,
    )
    return Response(
        content=payload,
        media_type=media,
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get("/{project_id}/layers/{layer_id}/raster-colors")
async def layer_raster_colors(
    project_id: UUID,
    layer_id: UUID,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict:
    project = await _owned_project(db, project_id, user, with_layers=False)
    layer_ok = await db.execute(
        select(ProjectLayer.id).where(
            ProjectLayer.id == layer_id,
            ProjectLayer.project_id == project.id,
        )
    )
    if layer_ok.scalar_one_or_none() is None:
        raise HTTPException(status_code=404, detail="Project layer not found")
    from app.services.raster_legend import legend_for_codes, legend_view
    from app.services.raster_tiles import raster_study_color_share

    result = await raster_study_color_share(db, project.id, layer_id)
    layer = await db.get(ProjectLayer, layer_id)
    source = None
    if layer is not None and layer.catalog_source_id is not None:
        source = await db.get(CatalogSource, layer.catalog_source_id)
    result.update(await legend_view(db, source, user))
    codes = {
        str(row.get("value"))
        for row in (result.get("palette") or [])
        if isinstance(row, dict) and row.get("value") is not None
    }
    if isinstance(result.get("legend"), dict):
        result["legend"] = legend_for_codes(result["legend"], codes)
    return result


@router.get("/{project_id}/layers/{layer_id}/raster/{z}/{x}/{y}")
async def layer_raster_tile(
    project_id: UUID,
    layer_id: UUID,
    z: int,
    x: int,
    y: int,
    mode: str = Query(default="close"),
    ramp: str = Query(default=""),
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> Response:
    project = await _owned_project(db, project_id, user, with_layers=False)
    layer_ok = await db.execute(
        select(ProjectLayer.id).where(
            ProjectLayer.id == layer_id,
            ProjectLayer.project_id == project.id,
        )
    )
    if layer_ok.scalar_one_or_none() is None:
        raise HTTPException(status_code=404, detail="Project layer not found")
    from app.services.raster_tiles import project_layer_tile_png

    render_mode = "wide" if mode == "wide" else "close"
    render_ramp = ramp if ramp in {"terrain", "fuel-family"} else ""
    png = await project_layer_tile_png(
        project.id, layer_id, z, x, y, db, mode=render_mode, ramp=render_ramp
    )
    return Response(
        content=png,
        media_type="image/png",
        headers={"Cache-Control": "private, max-age=3600"},
    )


@router.get("/{project_id}/layers/{layer_id}/tiles/{z}/{x}/{y}.mvt")
async def layer_vector_tile(
    project_id: UUID,
    layer_id: UUID,
    z: int,
    x: int,
    y: int,
    detail: bool = Query(default=False),
    focus: bool = Query(default=False),
    squares: bool = Query(default=False),
    attr: str = Query(default=""),
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> Response:
    """Catalog vector tile for a layer too large to copy into the project."""
    project = await _owned_project(db, project_id, user, with_layers=False)
    layer = await db.get(ProjectLayer, layer_id)
    if layer is None or layer.project_id != project.id:
        raise HTTPException(status_code=404, detail="Project layer not found")
    from app.services.clip import project_layer_vector_tile

    from sqlalchemy.exc import SQLAlchemyError

    try:
        body = await project_layer_vector_tile(
            db, project, layer, z, x, y, detail=detail, focus=focus, squares=squares, attr=attr or None
        )
    except SQLAlchemyError:
        return Response(status_code=204, headers={"Cache-Control": "private, max-age=15"})
    if not body:
        return Response(status_code=204, headers={"Cache-Control": "private, max-age=15"})
    return Response(
        content=body,
        media_type="application/vnd.mapbox-vector-tile",
        headers={"Cache-Control": "private, max-age=3600"},
    )


class RasterSummaryIn(BaseModel):
    zoneLayerId: str | None = None


@router.post("/{project_id}/layers/{layer_id}/raster-summary")
async def layer_raster_summary(
    project_id: UUID,
    layer_id: UUID,
    body: RasterSummaryIn,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict:
    """Class names, colors, and area shares inside a polygon or the study area."""
    project = await _owned_project(db, project_id, user, with_layers=False)
    layer = await db.get(ProjectLayer, layer_id)
    if layer is None or layer.project_id != project.id:
        raise HTTPException(status_code=404, detail="Project layer not found")
    from app.services.live_raster import live_spec_for_layer, summarize_live_raster, zone_geojson_3857

    spec = await live_spec_for_layer(db, layer)
    if spec is None:
        from app.services.raster_summary import summarize_cog_layer

        try:
            return await summarize_cog_layer(
                db,
                project_id=project.id,
                layer=layer,
                zone_layer_id=body.zoneLayerId,
            )
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
    try:
        geom = await zone_geojson_3857(
            db, project_id=project.id, zone_layer_id=body.zoneLayerId
        )
        return await summarize_live_raster(db, spec=spec, geom_geojson=geom)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


class CardTemplateIn(BaseModel):
    template: dict | None = None


@router.put("/{project_id}/layers/{layer_id}/card-template")
async def put_layer_card_template(
    project_id: UUID,
    layer_id: UUID,
    body: CardTemplateIn,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict:
    """Store or clear the inspect card for one project layer."""
    from app.services.card_template import parse_card_template

    project = await _owned_project(db, project_id, user, require_edit=True)
    layer = await db.get(ProjectLayer, layer_id)
    if layer is None or layer.project_id != project.id:
        raise HTTPException(status_code=404, detail="Project layer not found")
    try:
        stored = parse_card_template(body.template)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    layer.card_template = stored
    await db.commit()
    return {"card_template": stored}


@router.delete(
    "/{project_id}/layers/{layer_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
async def delete_layer(
    project_id: UUID,
    layer_id: UUID,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> None:
    """Drop a project layer and its clipped features. Re-adding the catalog source is allowed."""
    project = await _owned_project(db, project_id, user, require_edit=True)
    result = await db.execute(
        select(ProjectLayer).where(
            ProjectLayer.id == layer_id,
            ProjectLayer.project_id == project.id,
        )
    )
    layer = result.scalar_one_or_none()
    if layer is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Layer not found")
    from app.services.raster_clip import delete_raster_window

    await delete_raster_window(project.id, layer.id)
    # Commit the catalog-slot release first. Feature cleanup can follow, and
    # Add Layer can stage a new row without waiting on that cleanup.
    await release_project_layer_catalog_slot(db, [layer.id])
    await db.commit()
    try:
        await delete_project_layer_rows(db, [layer.id])
        await db.commit()
    except Exception:
        await db.rollback()


@router.get("/{project_id}/layers/{layer_id}/identify")
async def layer_identify(
    project_id: UUID,
    layer_id: UUID,
    lng: float = Query(),
    lat: float = Query(),
    zoom: float = Query(default=16, ge=0, le=24),
    feature_id: str | None = Query(default=None, alias="featureId"),
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict:
    """Fields for the feature under a click. Large layers are not copied onto the map."""
    project = await _owned_project(db, project_id, user, with_layers=False)
    layer = await db.get(ProjectLayer, layer_id)
    if layer is None or layer.project_id != project.id:
        raise HTTPException(status_code=404, detail="Project layer not found")
    from app.services.clip import identify_viewport_feature

    return await identify_viewport_feature(
        db, project, layer, lng, lat, zoom, feature_id=feature_id
    )


@router.get("/{project_id}/layers/{layer_id}/attributes")
async def layer_attributes(
    request: Request,
    project_id: UUID,
    layer_id: UUID,
    limit: int = Query(default=1000, ge=1, le=20000),
    offset: int = Query(default=0, ge=0),
    measure: str | None = Query(default=None),
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> Response:
    project = await _owned_project(db, project_id, user, with_layers=True)
    area = measure if measure in {"square_feet", "square_meters", "area"} else None
    return await cached_layer_json(
        request,
        db,
        project_id=project_id,
        layer_id=layer_id,
        variant=f"attributes:{limit}:{offset}:{area}",
        build=lambda: get_layer_attributes(
            db, project, layer_id, limit=limit, offset=offset, measure=area
        ),
    )


@router.get("/{project_id}/layers/{layer_id}/chart")
async def layer_chart(
    project_id: UUID,
    layer_id: UUID,
    field: str = Query(min_length=1),
    chartType: str = Query(default="categorical"),
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict:
    project = await _owned_project(db, project_id, user, with_layers=True)
    return await get_layer_chart(
        db, project, layer_id, field=field, chart_type=chartType
    )


@router.get("/{project_id}/layers/{layer_id}/sample")
async def layer_sample(
    project_id: UUID,
    layer_id: UUID,
    limit: int = Query(default=2000, ge=1, le=5000),
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict:
    """Random stored rows, so a sheet formula can be charted beyond the loaded page."""
    project = await _owned_project(db, project_id, user, with_layers=False)
    return await sample_layer_properties(db, project, layer_id, limit=limit)


@router.post("/{project_id}/layers/{layer_id}/filter-count")
async def layer_filter_count(
    project_id: UUID,
    layer_id: UUID,
    body: dict,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict:
    """True match count for a derive filter, from stored rows."""
    from app.services.derive_filter import count_source_filter

    project = await _owned_project(db, project_id, user, with_layers=False)
    layer = await db.get(ProjectLayer, layer_id)
    if layer is None or layer.project_id != project.id:
        raise HTTPException(status_code=404, detail="Project layer not found")
    condition = body.get("condition") if isinstance(body.get("condition"), dict) else {}
    try:
        return await count_source_filter(db, layer, condition)
    except Exception as exc:
        from sqlalchemy.exc import DBAPIError

        if isinstance(exc, DBAPIError):
            await db.rollback()
            raise HTTPException(
                status_code=504,
                detail="The match count did not finish",
            ) from exc
        raise


@router.post("/{project_id}/layers/derived")
async def create_derived_layer(
    project_id: UUID,
    body: dict,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict:
    project = await _owned_project(db, project_id, user, with_layers=True, require_edit=True)
    source_id = body.get("sourceLayerId")
    title = str(body.get("title") or "Derived layer")
    condition = body.get("condition") or {}
    feature_count = int(body.get("featureCount") or 0)
    if not source_id:
        raise HTTPException(status_code=400, detail="sourceLayerId required")
    defer_copy = body.get("deferCopy") is True
    layer = await register_filter_derived_layer(
        db,
        project_id=project.id,
        title=title,
        source_layer_id=UUID(str(source_id)),
        condition=condition if isinstance(condition, dict) else {},
        feature_count=feature_count,
        defer_copy=defer_copy,
    )
    # Deriving saves a copy into the owner's private catalog (under the
    # project's folder) so it survives the project layer being deleted. The
    # publish no-ops for tile-only derives that have no stored rows yet.
    # A deferred copy publishes on its last batch, once the rows exist.
    # A catalog hiccup must never block the derive itself.
    if defer_copy:
        outs = await project_layers_to_out(db, [layer])
        return outs[0].model_dump(mode="json")
    try:
        from app.services.derived_catalog import publish_derived_catalog

        await publish_derived_catalog(db, project, layer)
        await db.commit()
    except Exception:
        await db.rollback()
    try:
        await db.refresh(layer)
    except Exception:
        pass
    outs = await project_layers_to_out(db, [layer])
    return outs[0].model_dump(mode="json")


@router.post("/{project_id}/layers/{layer_id}/derive-step")
async def derive_copy_step(
    project_id: UUID,
    layer_id: UUID,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict:
    """Copy the next page of a deferred derive and report progress."""
    from sqlalchemy.exc import DBAPIError

    from app.services.derive_filter import copy_derive_step

    project = await _owned_project(db, project_id, user, with_layers=False, require_edit=True)
    layer = await db.get(ProjectLayer, layer_id)
    if layer is None or layer.project_id != project.id:
        raise HTTPException(status_code=404, detail="Project layer not found")
    try:
        result = await copy_derive_step(db, project, layer)
        await db.commit()
    except DBAPIError as exc:
        await db.rollback()
        raise HTTPException(
            status_code=504,
            detail="The copy paused on this batch.",
        ) from exc
    return result


@router.post("/{project_id}/layers/clean-ai")
async def create_clean_ai_layer(
    project_id: UUID,
    body: dict,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict:
    """Persist a Clean AI FeatureCollection as a feature-backed derived layer."""
    project = await _owned_project(db, project_id, user, with_layers=True, require_edit=True)
    title = str(body.get("title") or "Clean AI layer")
    lineage = body.get("lineage") if isinstance(body.get("lineage"), dict) else {}
    features: list = []
    fc = body.get("featureCollection")
    if isinstance(fc, dict) and isinstance(fc.get("features"), list):
        features = fc["features"]
    elif isinstance(body.get("features"), list):
        features = body["features"]
    raw_existing = body.get("existingLayerId") or body.get("existing_layer_id")
    existing_layer_id: UUID | None = None
    if raw_existing:
        try:
            existing_layer_id = UUID(str(raw_existing))
        except ValueError as exc:
            raise HTTPException(
                status_code=400, detail="existingLayerId is not a valid id"
            ) from exc
    layer = await register_clean_ai_layer(
        db,
        project_id=project_id,
        title=title,
        features=features,
        lineage=lineage,
        existing_layer_id=existing_layer_id,
    )
    if body.get("publishCatalog") is True:
        from app.services.derived_catalog import publish_derived_catalog

        await publish_derived_catalog(db, project, layer)
        await db.commit()
        await db.refresh(layer)
    outs = await project_layers_to_out(db, [layer])
    return {"layer": outs[0].model_dump(mode="json")}


@router.post("/{project_id}/spatial/run")
async def spatial_run(
    project_id: UUID,
    body: dict,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict:
    project = await _owned_project(db, project_id, user, with_layers=True, require_edit=True)
    mode = str(body.get("mode") or "").lower()
    if mode == "question" or body.get("operationId"):
        return await run_spatial_question(
            db,
            project_id=project.id,
            body=body,
        )

    tool = str(body.get("tool") or "")
    layer_id = body.get("layerId")
    if not tool or not layer_id:
        raise HTTPException(status_code=400, detail="tool and layerId required")
    cand = body.get("candidateLayerId")
    return await run_spatial_tool(
        db,
        project_id=project.id,
        tool=tool,
        layer_id=UUID(str(layer_id)),
        candidate_layer_id=UUID(str(cand)) if cand else None,
        params=body.get("params") or {},
        output=body.get("output"),
    )


@router.get("/{project_id}/spatial/match-review")
async def spatial_match_review_queue(
    project_id: UUID,
    matchedLayerId: UUID = Query(...),
    includeAll: bool = Query(False),
    focusFeatureId: UUID | None = Query(None),
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict:
    await _owned_project(db, project_id, user, with_layers=False)
    from app.services.match_review import match_review_queue

    return await match_review_queue(
        db,
        project_id=project_id,
        matched_layer_id=matchedLayerId,
        include_all=includeAll,
        focus_feature_id=focusFeatureId,
    )


@router.post("/{project_id}/spatial/match-review/resolve")
async def spatial_match_review_resolve(
    project_id: UUID,
    body: dict,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict:
    await _owned_project(db, project_id, user, with_layers=False, require_edit=True)
    from app.services.match_review import match_review_resolve

    return await match_review_resolve(db, project_id=project_id, body=body or {})


async def _delete_group_if_empty(
    db: AsyncSession, group_id: UUID | None, user: User
) -> None:
    """Remove a project group once it has no member projects left."""
    if group_id is None:
        return
    remaining = await db.scalar(
        select(func.count())
        .select_from(Project)
        .where(Project.group_id == group_id)
    )
    if int(remaining or 0) > 0:
        return
    group = await db.scalar(
        select(ProjectGroup).where(
            ProjectGroup.id == group_id, ProjectGroup.owner_id == user.id
        )
    )
    if group is not None:
        await db.delete(group)


@router.patch("/{project_id}", response_model=ProjectOut)
async def update_project(
    project_id: UUID,
    body: ProjectUpdate,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> ProjectOut:
    project = await _owned_project(
        db, project_id, user, with_layers=True, owner_only=True
    )
    next_name = body.name.strip() if body.name is not None else project.name
    staying_active = body.archived is False or (
        body.archived is not True and project.archived_at is None
    )
    if (body.name is not None or body.archived is False) and staying_active:
        await assert_project_name_available(
            db, owner_id=user.id, name=next_name, exclude_id=project.id
        )
    if body.name is not None:
        project.name = next_name
    if body.description is not None:
        project.description = body.description.strip() or None
    vacated_group_id: UUID | None = None
    if body.clear_group:
        vacated_group_id = project.group_id
        project.group_id = None
    elif body.group_id is not None:
        await _owned_group(db, body.group_id, user)
        if project.group_id != body.group_id:
            vacated_group_id = project.group_id
        project.group_id = body.group_id
    if body.archived is True:
        project.archived_at = datetime.now(UTC)
    elif body.archived is False:
        project.archived_at = None
    if body.analysis_srid is not None:
        from app.services.analysis_crs import validate_analysis_srid

        row = (
            await db.execute(
                text(
                    """
                    SELECT COALESCE(ST_X(ST_Centroid(study_area)), center_lng) AS lng,
                           COALESCE(ST_Y(ST_Centroid(study_area)), center_lat) AS lat
                    FROM projects
                    WHERE id = :pid
                    """
                ),
                {"pid": str(project.id)},
            )
        ).one()
        lng = float(row.lng) if row.lng is not None else None
        lat = float(row.lat) if row.lat is not None else None
        try:
            validate_analysis_srid(int(body.analysis_srid), lng, lat)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        project.analysis_srid = int(body.analysis_srid)
    await db.flush()
    await _delete_group_if_empty(db, vacated_group_id, user)
    await db.commit()
    project = await _owned_project(db, project_id, user, with_layers=True)
    return await project_to_out(db, project)


@router.post(
    "/{project_id}/workflow/materialize-row",
    response_model=WorkflowMaterializeRowOut,
)
async def workflow_materialize_row(
    project_id: UUID,
    body: WorkflowMaterializeRowRequest,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> WorkflowMaterializeRowOut:
    """Ephemeral per-county clip for Workflow runs — does not overwrite project Tier III clips."""
    project = await _owned_project(db, project_id, user, with_layers=True, require_edit=True)
    data = await materialize_workflow_row(
        db,
        project,
        study_area_key=body.study_area_key,
        layer_ids=body.layer_ids,
        clip_mode=body.clip_mode,
        county_name=body.county_name,
        geometry=body.geometry,
    )
    return WorkflowMaterializeRowOut(**data)


@router.delete("/{project_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_project(
    project_id: UUID,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> None:
    project = await _owned_project(db, project_id, user, owner_only=True)
    from app.services.derived_catalog import remove_project_derived_catalog

    await remove_project_derived_catalog(db, project)
    await db.delete(project)
    await db.commit()
