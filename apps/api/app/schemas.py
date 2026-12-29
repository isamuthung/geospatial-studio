from datetime import datetime
from typing import Any, Literal
from uuid import UUID

from pydantic import BaseModel, EmailStr, Field, field_validator, model_validator


class ColorPaletteIn(BaseModel):
    id: str = Field(min_length=1, max_length=80)
    name: str = Field(min_length=1, max_length=120)
    kind: str = Field(min_length=1, max_length=40)
    colors: list[str] = Field(default_factory=list, max_length=32)
    featured: bool = False
    custom: bool = True
    updatedAt: str | None = None

    model_config = {"extra": "allow"}


class ColorPalettesStore(BaseModel):
    palettes: list[ColorPaletteIn] = Field(default_factory=list, max_length=40)
    preferredIds: dict[str, str] = Field(default_factory=dict)
    starredIds: list[str] = Field(default_factory=list, max_length=10)


class PointIconIn(BaseModel):
    id: str = Field(min_length=1, max_length=80)
    name: str = Field(min_length=1, max_length=120)
    folder: str = Field(default="custom", max_length=40)
    group: str = Field(default="custom", max_length=40)
    glyph: str = Field(default="upload", max_length=40)
    dataUrl: str | None = Field(default=None, max_length=250_000)
    custom: bool = True

    model_config = {"extra": "allow"}


class PointIconsStore(BaseModel):
    starredIds: list[str] = Field(default_factory=list, max_length=10)
    colors: dict[str, str] = Field(default_factory=dict)
    icons: list[PointIconIn] = Field(default_factory=list, max_length=40)

    model_config = {"extra": "allow"}


class PolygonFillIn(BaseModel):
    id: str = Field(min_length=1, max_length=80)
    name: str = Field(min_length=1, max_length=120)
    folder: str = Field(default="custom", max_length=40)
    group: str = Field(default="custom", max_length=40)
    fill: str = Field(min_length=4, max_length=16)
    pattern: str = Field(default="solid", max_length=40)
    custom: bool = True

    model_config = {"extra": "allow"}


class PolygonFillsStore(BaseModel):
    starredIds: list[str] = Field(default_factory=list, max_length=10)
    colors: dict[str, str] = Field(default_factory=dict)
    fills: list[PolygonFillIn] = Field(default_factory=list, max_length=40)

    model_config = {"extra": "allow"}


class WorkspaceViewPref(BaseModel):
    """Per-user last view on a project — not collaborative board truth."""

    activeTabId: str | None = None

    model_config = {"extra": "allow"}


class UserPreferences(BaseModel):
    """Extensible account prefs — palettes, point icons, polygon fills, avatar."""

    colorPalettes: ColorPalettesStore | None = None
    pointIcons: PointIconsStore | None = None
    polygonFills: PolygonFillsStore | None = None
    avatarColor: str | None = None
    avatarImage: bool | None = None
    avatarImageAt: str | None = None
    workspaceViews: dict[str, WorkspaceViewPref] | None = None

    model_config = {"extra": "allow"}

    @field_validator("avatarColor")
    @classmethod
    def _avatar_hex(cls, value: str | None) -> str | None:
        from app.services.collab import normalize_avatar_hex

        if value is None or not str(value).strip():
            return None
        cleaned = normalize_avatar_hex(value)
        if cleaned is None:
            raise ValueError("avatarColor must be a #rrggbb color")
        return cleaned


class UserOut(BaseModel):
    id: UUID
    email: EmailStr
    display_name: str | None = None
    membership_tier: str = "basic"
    billing_tag: str = "typical"
    role: str = "user"
    created_at: datetime
    preferences: dict = Field(default_factory=dict)
    avatar_color: str | None = None
    avatar_image: bool = False
    avatar_image_at: str | None = None
    # Effective policy snapshot (optional — filled by /auth/me)
    membership: dict | None = None

    model_config = {"from_attributes": True}

    @field_validator("preferences", mode="before")
    @classmethod
    def _prefs_dict(cls, v: object) -> dict:
        return v if isinstance(v, dict) else {}

    @model_validator(mode="after")
    def _avatar_color(self) -> "UserOut":
        from app.services.collab import avatar_color_from_prefs, avatar_image_from_prefs

        self.avatar_color = avatar_color_from_prefs(self.preferences, self.id)
        self.avatar_image, self.avatar_image_at = avatar_image_from_prefs(self.preferences)
        return self


class UserUpdate(BaseModel):
    display_name: str | None = Field(default=None, max_length=120)
    preferences: UserPreferences | None = None


class MembershipBillingUserOut(BaseModel):
    """Roster row for Membership Billing admin table."""

    id: UUID
    email: EmailStr
    display_name: str | None = None
    base_tier: str
    effective_tier: str
    billing_tag: str
    program_mode: str  # beta | trial | paid | typical
    referral_count: int = 0
    referral_cap: int = 5
    days_remaining: int | None = None
    grant_ends_at: str | None = None
    billing_status: str  # none | stripe | unpaid
    stripe_customer_id: str | None = None
    created_at: datetime


# --- Projects ---


class ProjectCreate(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    description: str | None = Field(default=None, max_length=5000)
    group_id: UUID | None = None


class ProjectUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=200)
    description: str | None = None
    archived: bool | None = None
    group_id: UUID | None = None
    clear_group: bool | None = None
    analysis_srid: int | None = Field(default=None, ge=1, le=1000000)


class ProjectGroupCreate(BaseModel):
    name: str = Field(min_length=1, max_length=120)


class ProjectGroupUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    archived: bool | None = None
    # Clear every project's membership and delete the group (projects kept).
    dissolve: bool | None = None


class ProjectGroupOut(BaseModel):
    id: UUID
    name: str
    archived_at: datetime | None = None
    project_count: int = 0
    created_at: datetime
    updated_at: datetime

    model_config = {"from_attributes": True}


class ProjectLayerOut(BaseModel):
    id: UUID
    catalog_source_id: UUID | None = None
    catalog_layer_id: str
    layer_key: str | None = None
    dimension: str | None = None
    display_title: str
    status: str
    sort_order: int = 0
    error_message: str | None = None
    error_code: str | None = None
    feature_count: int = 0
    clipped_at: datetime | None = None
    """Catalog source field used as the map-selection title."""
    display_field: str | None = None
    """Map of source field name → alias for attribute UI."""
    field_aliases: dict[str, str] | None = None
    """Map of source field name → description from catalog field schema."""
    field_descriptions: dict[str, str] | None = None
    """True when catalog refresh interval is shorter than one day."""
    is_live: bool = False
    live_data_version: int = 0
    """ISO timestamp from catalog liveData.lastRefreshedAt when the source is live."""
    catalog_last_refreshed_at: str | None = None
    """Curated bibliographic citation from catalog artifact.citation (landing page)."""
    citation: str | None = None
    """Dataset title for the citation, which can differ from the layer name."""
    citation_title: str | None = None
    """Publisher / agency for spatial-dataset citations."""
    citation_publisher: str | None = None
    """Canonical landing-page URL to cite (not a local file)."""
    citation_url: str | None = None
    """Publication or update year when known (string)."""
    citation_year: str | None = None
    """License text when the catalog records one."""
    citation_license: str | None = None
    """Date the dataset was retrieved, YYYY-MM-DD."""
    citation_accessed: str | None = None
    """Dataset version when it is not just a year, such as LF 2025."""
    citation_version: str | None = None
    """How this layer was made from the cited dataset, such as clipped to study area."""
    citation_note: str | None = None
    """Dominant geometry: point | line | polygon | mixed."""
    geometry_kind: str | None = None
    """vector (default), raster, or image — catalog coverageKind, not a DB column."""
    coverage_kind: str | None = None
    """Analysis CRS and inputs recorded when a derived layer was created."""
    lineage: dict | None = None
    """Optional inspect card. Null keeps the default field list."""
    card_template: dict | None = None
    """Public ImageServer tile URL when coverage_kind is image."""
    image_tile_template: str | None = None
    """tiles when the map should request vector tiles instead of a GeoJSON clip."""
    display_mode: str | None = None
    """Zoom where individual features replace the footprint. Set for display_mode=tiles."""
    tile_min_zoom: int | None = None
    """[minLng, minLat, maxLng, maxLat] footprint while individual features are zoomed out."""
    extent: list[float] | None = None

    model_config = {"from_attributes": True}

    @model_validator(mode="after")
    def _split_error(self) -> "ProjectLayerOut":
        raw = self.error_message
        if raw and "|" in raw:
            code, msg = raw.split("|", 1)
            self.error_code = code.strip() or None
            self.error_message = msg.strip() or None
        if self.error_code == "VIEWPORT_TILES":
            from app.viewport_tiles import parse_viewport_tile_marker

            rule = parse_viewport_tile_marker(raw)
            self.display_mode = "tiles"
            self.tile_min_zoom = rule.min_zoom if rule is not None else 13
            self.error_code = None
            self.error_message = None
        return self


class ProjectLibraryOut(BaseModel):
    """Home / library table row — no study area, layers, or workspace snapshot."""

    id: UUID
    owner_id: UUID
    name: str
    description: str | None
    archived_at: datetime | None
    group_id: UUID | None = None
    group_name: str | None = None
    mode: str | None = None
    layer_count: int = 0
    feature_count_total: int = 0
    shared: bool = False
    shared_group_name: str | None = None
    collab_group_ids: list[UUID] = Field(default_factory=list)
    created_at: datetime
    updated_at: datetime

    model_config = {"from_attributes": True}


class ProjectOut(BaseModel):
    id: UUID
    owner_id: UUID
    name: str
    description: str | None
    archived_at: datetime | None
    group_id: UUID | None = None
    group_name: str | None = None
    mode: str | None = None
    boundary_type: str | None = None
    county_name: str | None = None
    county_fips: str | None = None
    center_lat: float | None = None
    center_lng: float | None = None
    radius_km: float | None = None
    radius_miles: float | None = None
    # Projected CRS for buffers and raster summaries. Does not change storage or the map.
    analysis_srid: int = 3310
    analysis_crs_name: str | None = None
    analysis_crs_proj4: str | None = None
    analysis_crs_unit: str | None = None
    # Catalog study-boundary source for Workflow region lists (boundary_type=catalog).
    boundary_source_id: UUID | None = None
    # When boundary is the US States pair: detailed | fast; else null.
    onboarding: dict | None = None
    study_area: dict | None = None
    study_area_display: dict | None = None
    layers: list[ProjectLayerOut] = Field(default_factory=list)
    layer_count: int = 0
    feature_count_total: int = 0
    workspace_seeded: bool = False
    membership_tier: str | None = None
    # Shared to a Groups room — not a personal Home folder.
    collaborative: bool = False
    collab_group_ids: list[UUID] = Field(default_factory=list)
    created_at: datetime
    updated_at: datetime

    model_config = {"from_attributes": True}


class WorkspaceStateOut(BaseModel):
    projectId: UUID
    snapshot: dict
    updatedAt: datetime | None = None


class WorkspaceStatePut(BaseModel):
    snapshot: dict
    expectedUpdatedAt: datetime | None = None


class ProjectLayerAddRequest(BaseModel):
    sourceId: UUID


class ProjectLayerAddOut(BaseModel):
    layer: ProjectLayerOut
    snapshot: dict


class ProjectLayerClipRequest(BaseModel):
    layerIds: list[UUID] = Field(default_factory=list)
    mapBlockId: str | None = Field(default=None, max_length=80)


class ProjectLayerClipOut(BaseModel):
    layers: list[ProjectLayerOut]
    snapshot: dict | None = None


class WorkflowMaterializeRowRequest(BaseModel):
    study_area_key: str = Field(min_length=1, max_length=120)
    layer_ids: list[UUID] | None = None
    clip_mode: Literal["county", "project", "geometry"] = "county"
    county_name: str | None = Field(default=None, max_length=120)
    geometry: dict | None = None


class WorkflowMaterializeRowOut(BaseModel):
    study_area: str
    county_name: str
    clip_mode: str = "county"
    study_area_geojson: dict
    layers: list[dict]
    feature_counts: dict[str, int]
    # Layers left out or cut short, in words the run log can show.
    warnings: list[str] = Field(default_factory=list)


class ProjectOnboardRequest(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    description: str | None = Field(default=None, max_length=5000)
    mode: str = Field(default="bottom_up")
    boundary: dict
    selectedSourceIds: list[UUID] = Field(default_factory=list)
    group_id: UUID | None = None
    group_name: str | None = Field(default=None, max_length=120)
    collab_group_id: UUID | None = None


class CountyOptionOut(BaseModel):
    name: str
    countyNum: str | None = None
    fips: str | None = None
    featureId: str | None = None


# --- Catalog (rich sources) ---


class CatalogFieldDef(BaseModel):
    name: str
    alias: str = ""
    type: str = "string"
    description: str = ""


class CatalogPublicInspectOut(BaseModel):
    """User-facing inspect subset (no admin load/edit controls)."""

    id: UUID
    layerId: str
    displayTitle: str
    originalTitle: str | None = None
    description: str | None = None
    dimension: str | None = None
    publisher: str | None = None
    webPage: str | None = None
    fields: list[CatalogFieldDef] = Field(default_factory=list)
    displayField: str | None = None
    studyBoundary: bool = False
    accessKind: str = "file"
    featureCount: int = 0
    apiServiceUrl: str | None = None
    ingestStatus: str = "empty"
    ingestProgress: dict | None = None
    isLive: bool = False
    refreshIntervalMinutes: int | None = None
    lastRefreshedAt: str | None = None
    liveDataVersion: int = 0
    dateDownloaded: str | None = None
    dataLastUpdated: str | None = None
    license: str | None = None
    datasetVersion: str | None = None
    coverageKind: str | None = None
    rasterMode: str | None = None
    rasterRows: list[dict[str, str]] = Field(default_factory=list)
    """public or private when this inspect is a catalog source."""
    visibility: str | None = None
    """Folder path in the catalog, when the source is filed."""
    folderName: str | None = None


class CatalogIngestionMeta(BaseModel):
    frequency: str | None = None
    script: str | None = None
    lastRun: str | None = None
    notes: str | None = None


class CatalogSourceOut(BaseModel):
    id: UUID
    layerId: str
    displayTitle: str
    originalTitle: str | None = None
    description: str | None = None
    layerKey: str | None = None
    sourceType: str
    dimension: str | None = None
    groups: list[str] = Field(default_factory=list)
    studyBoundary: bool = False
    validated: bool = False
    status: str
    visibility: str = "public"
    document: dict
    apiServiceUrl: str | None = None
    accessKind: str = "file"  # api | file — derived
    ingestStatus: str = "empty"
    featureCount: int = 0
    fieldCount: int = 0
    """Dominant geometry: point | line | polygon | mixed (cached on ingest)."""
    geometryKind: str | None = None
    lastIngestError: dict | None = None
    ingestProgress: dict | None = None
    storageBytes: int | None = None
    estimatedBytes: int | None = None
    upstreamFeatureCount: int | None = None
    isLive: bool = False
    refreshIntervalMinutes: int | None = None
    lastRefreshedAt: str | None = None
    liveDataVersion: int = 0
    bbox: list[float] | None = None
    artifactPath: str | None = None
    createdBy: UUID | None = None
    groupId: UUID | None = None
    folderId: UUID | None = None
    payloadHash: str | None = None
    createdAt: datetime
    updatedAt: datetime

    model_config = {"from_attributes": True}


class CatalogFolderCreate(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    parentId: UUID | None = None


class CatalogFolderUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    archived: bool | None = None
    dissolve: bool | None = None


class CatalogFolderAssign(BaseModel):
    sourceIds: list[UUID] = Field(min_length=1, max_length=200)


class CatalogFolderOut(BaseModel):
    id: UUID
    name: str
    parentId: UUID | None = None
    scope: Literal["public", "private", "group"]
    ownerId: UUID | None = None
    groupId: UUID | None = None
    archivedAt: datetime | None = None
    layerCount: int = 0
    depth: int = 1
    createdAt: datetime
    updatedAt: datetime

    model_config = {"from_attributes": True}


class CatalogGeojsonIngest(BaseModel):
    geojson: dict


class CatalogPreviewOut(BaseModel):
    features: list[dict]
    featureCount: int
    ingestStatus: str
    bbox: list[float] | None = None


class CatalogInspectOut(BaseModel):
    source: CatalogSourceOut
    fields: list[CatalogFieldDef] = Field(default_factory=list)
    columns: list[str] = Field(default_factory=list)
    rows: list[dict] = Field(default_factory=list)
    rowLimit: int = 200
    truncated: bool = False
    geometryTypes: dict[str, int] = Field(default_factory=dict)


class CatalogAiMetadataRequest(BaseModel):
    text: str = Field(min_length=20, max_length=50_000)
    accessPageUrl: str | None = Field(default=None, max_length=2_000)
    apiServiceUrl: str | None = Field(default=None, max_length=2_000)
    accessMode: str | None = Field(default=None, max_length=32)


class CatalogAiFieldRequest(BaseModel):
    context: str = Field(default="", max_length=50_000)
    fields: list[dict] = Field(default_factory=list, max_length=500)


class CatalogAiSuggestionOut(BaseModel):
    id: UUID
    field: str
    value: Any = None
    confidence: float
    evidence: list[dict] = Field(default_factory=list)
    status: str = "suggested"


class CatalogAiResultOut(BaseModel):
    runId: UUID
    values: dict
    suggestions: list[CatalogAiSuggestionOut] = Field(default_factory=list)
    model: str
    promptVersion: str


class CatalogAiReviewRequest(BaseModel):
    suggestionIds: list[UUID] = Field(default_factory=list, max_length=500)
    status: str


class CatalogBulkIngestRequest(BaseModel):
    sourceIds: list[UUID] | None = None
    studyBoundaryOnly: bool = False
    """When true, ingest every published public source that has an apiServiceUrl."""
    allApi: bool = False


class CatalogBulkIngestResult(BaseModel):
    results: list[CatalogSourceOut]
    errors: list[dict] = Field(default_factory=list)


class CatalogApiSizeEstimateRequest(BaseModel):
    apiServiceUrl: str = Field(min_length=8, max_length=2_000)


class CatalogApiSizeEstimateOut(BaseModel):
    featureCount: int | None = None
    estimatedBytes: int | None = None
    sampleBytes: int | None = None
    sampleFeatureCount: int = 0
    estimated: bool = True


# Legacy thin DTOs kept for type imports during transition (unused by new routes)


# --- Finance ---


class FinanceCategoryDef(BaseModel):
    key: str
    label: str
    color: str = "#a1a1aa"


class FinanceBudgetLineOut(BaseModel):
    category: str
    periodYm: str
    amountCents: int


class FinanceCategorySpend(BaseModel):
    category: str
    label: str
    color: str
    amountCents: int
    budgetCents: int | None = None


class StorymapPublishIn(BaseModel):
    document: dict
    projectId: UUID | None = None
    projectName: str | None = None


class StorymapPublicationOut(BaseModel):
    slug: str
    title: str
    visibility: str
    requireSiSignIn: bool = False
    showInSearch: bool = False
    allowDuplication: bool = False
    publishedAt: datetime
    updatedAt: datetime
    projectId: UUID | None = None
    projectName: str | None = None
    ownerId: UUID
    isOwner: bool = False
    document: dict


class StorymapOwnedAssetOut(BaseModel):
    projectId: UUID
    projectName: str
    blockId: str
    kind: str
    title: str
    snapshot: dict | None = None


class StorymapOwnedAssetsOut(BaseModel):
    assets: list[StorymapOwnedAssetOut] = Field(default_factory=list)


class StorymapDraftOut(BaseModel):
    projectId: UUID
    projectName: str
    tabId: str
    tabTitle: str
    title: str
    slug: str
    updatedAt: datetime | None = None
    published: bool = False


class StorymapLibraryOut(BaseModel):
    drafts: list[StorymapDraftOut] = Field(default_factory=list)
    published: list[StorymapPublicationOut] = Field(default_factory=list)


class MapPublishIn(BaseModel):
    document: dict
    projectId: UUID | None = None
    projectName: str | None = None


class MapPublicationOut(BaseModel):
    id: UUID | None = None
    slug: str
    title: str
    visibility: str
    requireSiSignIn: bool = False
    showInSearch: bool = False
    publishedAt: datetime
    updatedAt: datetime
    projectId: UUID | None = None
    projectName: str | None = None
    ownerId: UUID
    isOwner: bool = False
    document: dict
    description: str | None = None
    author: str | None = None
    status: str = "published"
    version: int = 1


class MapCollectionPublishIn(BaseModel):
    document: dict
    projectId: UUID | None = None
    projectName: str | None = None


class MapCollectionOut(BaseModel):
    id: UUID | None = None
    slug: str
    title: str
    visibility: str
    requireSiSignIn: bool = False
    showInSearch: bool = False
    publishedAt: datetime
    updatedAt: datetime
    projectId: UUID | None = None
    projectName: str | None = None
    ownerId: UUID
    isOwner: bool = False
    document: dict
    description: str | None = None
    author: str | None = None
    status: str = "published"
    version: int = 1

class StaticTemplateCreate(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    description: str = ""
    format: str | None = Field(default=None, max_length=32)
    makePublic: bool = False
    layout: dict = Field(default_factory=dict)
    category: str | None = Field(default=None, max_length=80)
    tags: list[str] | None = None
    notes: str | None = None
    thumbnailDataUrl: str | None = None


class StaticTemplateOut(BaseModel):
    id: str
    name: str
    description: str = ""
    format: str | None = None
    visibility: Literal['private', 'public'] = 'private'
    reviewStatus: str = 'none'
    ownerUserId: str | None = None
    layout: dict = Field(default_factory=dict)
    category: str | None = None
    tags: list[str] | None = None
    notes: str | None = None
    thumbnailDataUrl: str | None = None
    createdAt: datetime
    updatedAt: datetime


class StaticTemplateReviewIn(BaseModel):
    decision: Literal['approved', 'rejected']
    category: str | None = Field(default=None, max_length=80)
    tags: list[str] | None = None
    notes: str | None = None


class WorkflowLibraryEntryIn(BaseModel):
    workflowId: str = Field(min_length=1, max_length=40)
    projectId: str = Field(min_length=1, max_length=40)
    projectName: str = Field(default='', max_length=200)
    name: str = Field(min_length=1, max_length=200)
    format: str = Field(default='frame', max_length=32)
    status: str = Field(default='draft', max_length=40)
    lastRunStatus: str | None = None
    lastRunAt: str | None = None
    updatedAt: str | None = None
    revive: bool = False


class WorkflowLibraryEntryOut(BaseModel):
    workflowId: str
    projectId: str
    projectName: str = ''
    name: str
    format: str = 'frame'
    status: str = 'draft'
    lastRunStatus: str | None = None
    lastRunAt: str | None = None
    updatedAt: str


class WorkflowScheduleIn(BaseModel):
    enabled: bool = False
    interval: str = Field(default='daily', max_length=16)


class WorkflowScheduleOut(BaseModel):
    id: str
    workflowId: str
    projectId: str = ''
    interval: str = 'daily'
    enabled: bool = False
    nextRunAt: str | None = None
    timezone: str = 'UTC'


class CollabGroupMemberOut(BaseModel):
    user_id: UUID
    display_name: str
    email_masked: str
    role: str
    avatar_color: str | None = None
    avatar_image: bool = False


class CollabProjectMemberRoleOut(BaseModel):
    user_id: UUID
    role: str


class CollabGroupTabOut(BaseModel):
    id: str
    title: str
    type: str
    editor_user_ids: list[str] | None = None


class CollabWorkspacePolicy(BaseModel):
    allowAddTabs: bool = True
    allowAddLayers: bool = True
    allowAddMapBlocks: bool = True
    allowAddSources: bool = True


class CollabGroupProjectOut(BaseModel):
    project_id: UUID
    name: str
    owner_id: UUID
    member_roles: list[CollabProjectMemberRoleOut] = Field(default_factory=list)
    tabs: list[CollabGroupTabOut] = Field(default_factory=list)


class GroupInviteOut(BaseModel):
    id: UUID
    email: str
    status: str
    invite_url: str | None = None
    created_at: datetime


class CollabInviteBatch(BaseModel):
    emails: list[str] = Field(default_factory=list, max_length=12)
    user_ids: list[UUID] = Field(default_factory=list, max_length=12)
    send_email: bool = False

    @model_validator(mode="after")
    def require_targets(self) -> "CollabInviteBatch":
        if not self.emails and not self.user_ids:
            raise ValueError("Enter at least one person")
        return self


class CollabInviteResult(BaseModel):
    email: str
    action: Literal["added", "invited", "skipped"]
    reason: str | None = None
    user_id: UUID | None = None
    display_name: str | None = None
    invite_id: UUID | None = None
    invite_url: str | None = None
    emailed: bool = False


class DesignRevisionPut(BaseModel):
    document: dict
    force: bool = False


class DesignRevisionOut(BaseModel):
    id: UUID
    tabId: str
    format: str
    createdAt: datetime
    createdBy: UUID | None = None
    displayName: str | None = None
    canRestore: bool = False


class DesignRevisionDetailOut(DesignRevisionOut):
    document: dict
