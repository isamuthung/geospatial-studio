/** Unified project workspace snapshot (version 2 + spatial-robust panes). */

import type { AttrTableSession } from "@/lib/attr-table-session";
import {
  normalizeBasicAnalysisJobDraft,
  type BasicAnalysisJobDraft,
} from "@/lib/basic-analysis-job";
import { TOOLBOX_RUNNABLE_IDS } from "@/lib/toolbox/catalog";
import {
  emptyDocsAiSession,
  normalizeDocsAiBundle,
  normalizeDocsAiSession,
  displayDocsAiTabTitle,
  DOCS_AI_TAB_TITLE,
  type DocsAiSession,
} from "@/lib/docs-ai";
import {
  ensureDesignTabFolders,
  fileEntriesOutsideDesignFolders,
  normalizeLibraryFolders,
  pickDefaultCitationDestFolderId,
  pruneDuplicateLibraryRootTrees,
  pruneOrphanDesignTabFolders,
  unfileEntriesFromFolders,
  type DesignTabFolderRef,
  type LibraryFolder,
} from "@/lib/library-folders";
import {
  emptySearchAiSession,
  normalizeSearchAiSession,
  type SearchAiSession,
} from "@/lib/search-ai";
import {
  emptyResearchAiSession,
  normalizeResearchAiSession,
  RESEARCH_AI_TAB_TITLE,
  type ResearchAiSession,
} from "@/lib/research-ai";
import {
  sheetLiveTitle,
  emptySheetSession,
  SHEET_DEFAULT_TITLE,
  normalizeSheetSession,
  type SheetSession,
} from "@/lib/sheet-document";
import {
  canonicalWorkspaceTabType,
  paneRecord,
  tabSessionPayload,
} from "@/lib/feature-ids";
import type { BoardViewport } from "@/lib/board-viewport";
import {
  boardContentOrigin,
  DEFAULT_BOARD,
  layerBlockPosition,
  nearestZoomLevel,
} from "@/lib/board-viewport";
import { rankFieldsForDisplay } from "@/lib/field-priority";
import {
  defaultChartConfig,
  getStyleDefaults,
  normalizeChartType,
  type ChartConfig,
  type ChartStyle,
  type ChartType,
} from "@/lib/chart-model";
import {
  createEmptyDesignDocument,
  defaultDesignTabTitle,
  designFormatLabel,
  normalizeDesignDocument,
  type DesignDocument,
} from "@/lib/design-document";
import type { LayerCondition, LayerBlockKind } from "@/lib/layer-filter";
import type { FigureDerive } from "@/lib/design-figure";
import type { LayerMarkersByLayer } from "@/lib/layer-markers";
import { normalizeLayerMarkersByLayer } from "@/lib/layer-markers";
import type { LayerStyleSpec } from "@/lib/symbology-schema";
import { migrateLegacyDefaultLayerStyle } from "@/lib/symbology-schema";
import {
  DEFAULT_MAP_POINT_SIZE_PRESET,
  normalizeMapPointSizePreset,
  type MapPointSizePreset,
} from "@/lib/map-point-size";
import { normalizeBasemapId } from "@/lib/basemap-tiles";
import {
  normalizeCoordinateDisplay,
  normalizeDesignPageSizePref,
  normalizeNumberDateFormat,
  type CoordinateDisplay,
  type DesignPageSizePref,
  type NumberDateFormat,
} from "@/lib/project-format";
import {
  normalizeWorkflowDefinition,
  type WorkflowDefinition,
} from "@/lib/workflow";

export type FloatingPaneGeometry = {
  x: number;
  y: number;
  w: number;
  h: number;
};

export type WorkspaceTabType =
  | "map"
  | "design"
  | "upload"
  | "docs-ai"
  | "citations"
  | "search-ai"
  | "research-ai"
  | "clean-ai"
  | "symbology"
  | "spatial-tools"
  | "attribute-table"
  /** Retired Results Table — stripped on snapshot load. */
  | "match-table"
  | "workflow";

export const NON_ADDABLE_TAB_TYPES: WorkspaceTabType[] = [
  "symbology",
  "spatial-tools",
  "attribute-table",
  "upload",
  "docs-ai",
  "search-ai",
  "research-ai",
  "clean-ai",
  "workflow",
];

export type LayerBlock = {
  id: string;
  type: "layer";
  projectLayerId?: string | null;
  sourceId?: string | null;
  layerId: string;
  dimension?: string | null;
  title: string;
  status: string;
  x: number;
  y: number;
  w: number;
  h: number;
  /** Board stacking order (higher paints above). */
  z?: number;
  showOnMap?: boolean;
  /** catalog = staged/clipped source; filter = derived condition block */
  kind?: LayerBlockKind;
  /** Source layer block / project layer this filter derives from */
  sourceLayerId?: string | null;
  /** Human-readable title of the source layer (persisted for UI) */
  sourceTitle?: string | null;
  condition?: LayerCondition | null;
  /** Registered synthetic project layer once materialized */
  derivedLayerId?: string | null;
  /**
   * A copy made while the same layer stays on a map. It stays on the board
   * and can be dragged like any other layer card.
   */
  boardCopy?: boolean;
  detailsOpen?: boolean;
  /** Attribute table / exports — subset of property fields after Derive column strip. */
  attrVisibleFields?: string[];
};

export type MapStackEntry = {
  projectLayerId: string;
  visible: boolean;
  title?: string;
  /** Draw from this zoom. Absent means no minimum. */
  minZoom?: number;
  /** Hide at this zoom and closer. Absent means no maximum. */
  maxZoom?: number;
};

export type MapBlock = {
  id: string;
  type: "map";
  title: string;
  x: number;
  y: number;
  w: number;
  h: number;
  /** Board stacking order (higher paints above). */
  z?: number;
  overlayLayerIds?: string[];
  stack?: MapStackEntry[];
  basemap?: string;
  /**
   * Keyed CARTO vector when true (default). False opts this card — and its
   * Design embeds / published copy — into OpenFreeMap.
   */
  useCarto?: boolean;
  /**
   * Legacy label. Tiles stay Web Mercator.
   */
  coordinateSystem?: "web_mercator" | "wgs84";
  /** Kept so older boards still load. The map no longer shows a cursor readout. */
  cursorFormat?: "lnglat" | "analysis";
  /**
   * Per-map symbology (keyed by projectLayerId).
   * Independent per map card — Design embeds follow the bound map only.
   */
  layerStyles?: Record<string, LayerStyleSpec>;
  /** Per-map layer opacity (0–1), independent of other map cards. */
  blockOpacity?: Record<string, number>;
  /**
   * Per-map raster paint. Close-Up is the default and is omitted.
   * Wide View averages colors so the study area reads when zoomed out.
   * A second map card can keep Close-Up for the same layer.
   */
  rasterRender?: Record<string, "close" | "wide">;
  /**
   * Optional paint ramp for a continuous or classed raster on this card.
   * Absent keeps the file color table, or the default yellow–red stretch.
   * terrain: elevation-style green → tan → white.
   * fuel-family: LANDFIRE FBFM40 codes grouped into fuel families.
   */
  rasterRamp?: Record<string, "terrain" | "fuel-family">;
  /**
   * When set, this card overrides the workspace “hide outside study area”
   * mask. Absent follows the workspace setting.
   */
  hideOutsideStudyArea?: boolean;
  /**
   * Condition / extreme markers keyed by projectLayerId.
   * Independent per map card — Design embeds follow the bound map.
   */
  layerMarkers?: LayerMarkersByLayer;
  /**
   * When true, this map can be picked into Storymaps from other projects
   * owned by the same user.
   */
  sharedForStorymaps?: boolean;
  /**
   * Workspace map chrome point size (Tiny → Huge). Default Medium.
   * Applies to simple point layers on this map card.
   */
  pointSizePreset?: MapPointSizePreset;
  /**
   * Set only when an analysis run creates this block. A normal map never
   * has this, and nothing in the add-map path can set it.
   */
  kind?: "analysis";
  /** Side panel for an analysis block. Ignored unless kind is analysis. */
  analysisPanel?: AnalysisPanel | null;
  /**
   * Legacy UI hint from early Basic Analysis maps. Not a side attachment.
   * Still read for old snapshots.
   */
  role?: "analysis" | null;
};

/** Side panel owned by an analysis block. Not a board attachment on a normal map. */
export type AnalysisPanel = {
  tool: string;
  titleA: string;
  titleB: string;
  resultLayerId: string;
  sourceALayerId?: string | null;
  sourceBLayerId?: string | null;
  /** ISO time the run finished. Empty while the run is still open. */
  completedAt?: string | null;
  /** running until the layer is inserted. Older blocks omit this and are finished. */
  status?: "running" | "done" | "error";
  run: AnalysisRunRecord;
};

export type TableRowSelectionCriteria = {
  /**
   * How these rows were chosen. Workflow rematerializes with the same rule
   * (e.g. top-N by sortField) rather than freezing arbitrary feature ids.
   */
  mode: "manual" | "sorted-top";
  sortField?: string;
  sortDir?: "asc" | "desc";
  /** Take first N rows after sort (e.g. top 3 by MW capacity). */
  take?: number;
  /** Original visible-table row indices when mode is manual. */
  sourceIndices?: number[];
};

export type TableLayout = "grid" | "property";
/** Property tables: Field|Value rows, or pivoted wide (fields as columns). */
export type TablePropertyOrientation = "vertical" | "horizontal";

export type TableBlock = {
  id: string;
  type: "table";
  title: string;
  projectLayerId: string;
  x: number;
  y: number;
  w: number;
  h: number;
  /** Board stacking order (higher paints above). */
  z?: number;
  /** Exposed to Storymaps in other owned projects when true. */
  sharedForStorymaps?: boolean;
  /** Subset of fields to show (column strip / property rows). */
  visibleFields?: string[];
  /** Frozen row snapshot for board/Design (e.g. Move Row / Add as Table). */
  snapshotRows?: Record<string, unknown>[];
  /** Why these rows were selected — Workflow rematerialization hint. */
  selectionCriteria?: TableRowSelectionCriteria;
  /**
   * `property` = single-feature Field|Value presentation (Add as Table).
   * `grid` / omitted = standard multi-row attribute table.
   */
  layout?: TableLayout;
  /** Only for layout === "property". Default vertical. */
  propertyOrientation?: TablePropertyOrientation;
};

export type ChartBlock = {
  id: string;
  type: "chart";
  title: string;
  projectLayerId: string;
  /** Legacy category / measure field */
  field?: string;
  categoryField?: string;
  valueField?: string;
  chartType: ChartType | "categorical" | "histogram";
  chartConfig?: ChartConfig;
  style?: ChartStyle;
  z?: number;
  x: number;
  y: number;
  w: number;
  h: number;
  /**
   * Frozen sheet rows (Sheets Visualize). Design / Storymap embeds read
   * these instead of fetching a layer when present.
   */
  snapshotRows?: Record<string, unknown>[];
  /** Exposed to Storymaps in other owned projects when true. */
  sharedForStorymaps?: boolean;
};

export type NoteBlock = {
  id: string;
  type: "note";
  text: string;
  x: number;
  y: number;
  w: number;
  h: number;
  color?: string;
  /** Board stacking order (higher paints above). */
  z?: number;
};

/** Big-number KPI on the map board — same derive model as Design Figures. */
export type FigureBlock = {
  id: string;
  type: "figure";
  title: string;
  projectLayerId: string;
  /** Optional caption under / above the value. */
  label?: string;
  figureDerive: FigureDerive;
  z?: number;
  x: number;
  y: number;
  w: number;
  h: number;
  /** Exposed to Storymaps in other owned projects when true. */
  sharedForStorymaps?: boolean;
};

/** One analysis run, including a run that kept nothing and added no layer. */
export type AnalysisRunRecord = {
  outcome: "layer" | "empty" | "summary";
  innerCount: number;
  boundaryCount: number;
  matchedCount: number | null;
  matchedComplete: boolean;
  summary: string;
  detail: string;
  resultLabel?: string;
};

/** Match Within Distance (and later tools) summary card — board attachment on a normal map. */
export type AnalysisResultsBlock = {
  id: string;
  type: "analysis-results";
  title: string;
  tool: "match_within_distance" | string;
  /** Host map this results attachment couples to (SSOT for pairing). */
  mapBlockId?: string | null;
  titleA: string;
  titleB: string;
  sourceALayerId?: string | null;
  sourceBLayerId?: string | null;
  matchedLayerId: string;
  onlyALayerId: string;
  onlyBLayerId: string;
  distanceM: number;
  /** Units used when the analysis was run (for Match Table formatting). */
  distanceUnits?: "meters" | "kilometers" | "feet" | "miles" | string | null;
  /** Present on toolbox runs. Older match cards keep the Venn and leave this empty. */
  run?: AnalysisRunRecord | null;
  stats: {
    matched: number;
    only_a: number;
    only_b: number;
    needs_review: number;
  };
  z?: number;
  x: number;
  y: number;
  w: number;
  h: number;
};

/** Camera bookmark on the live map (managed pane — max 20). */
export type SavedMapView = {
  id: string;
  title: string;
  mapBlockId: string;
  /** Map card title at save time (for grouping when maps are renamed/removed). */
  mapTitle?: string;
  center: [number, number];
  zoom: number;
  bearing?: number;
  pitch?: number;
  layerVisibility: Record<string, boolean>;
  createdAt: string;
};

export const MAX_SAVED_MAP_VIEWS = 20;

export type PlaceholderBlock =
  | TableBlock
  | ChartBlock
  | NoteBlock
  | FigureBlock
  | AnalysisResultsBlock;

export type WorkspaceTab = {
  id: string;
  type: WorkspaceTabType;
  title: string;
  closable: boolean;
  layerBlocks: LayerBlock[];
  mapBlocks: MapBlock[];
  otherBlocks: PlaceholderBlock[];
  /** For attribute-table docked tabs */
  attributeTableId?: string;
  /** Design tab document — Frame / Docs / Presentation / Storymap */
  design?: DesignDocument;
  /** Project-local uploaded file (PDF / CSV / image) */
  uploadFileId?: string;
  uploadKind?: "pdf" | "csv" | "image";
  uploadFilename?: string;
  /** Sources tab — library / Hunt / reader (type docs-ai). */
  docsAi?: DocsAiSession;
  /** Locate (Find Coordinates) — legacy Search AI tab. */
  searchAi?: SearchAiSession;
  /** Research AI — chat RAG over Bundle folders. */
  researchAi?: ResearchAiSession;
  /** Sheets (internal type clean-ai). */
  cleanAi?: SheetSession;
  /**
   * Standalone Citations tab (one per project).
   * `activeDocsTabId` — Docs Design Style targets.
   * `sourceDocsTabId` — legacy link; still accepted on load.
   * `paneSection` — left controls tab (Folders / Style); survives tab switches.
   */
  citations?: {
    activeDocsTabId?: string | null;
    sourceDocsTabId?: string | null;
    paneSection?: "add" | "style";
  };
};

export type PanePlacement = "closed" | "floating" | "docked-tab";

export type PaneState = {
  placement: PanePlacement;
  geometry: FloatingPaneGeometry;
  /** Acting-on / target layer for tools */
  actingLayerId?: string | null;
  /**
   * Last Basic Analysis run summary so Verify Layers / stats survive
   * dock ↔ float remounts and pane close/reopen in-session.
   */
  lastRun?: {
    message?: string;
    stats?: Record<string, number | string>;
    layers?: {
      id: string;
      title: string;
      featureCount?: number;
      role?: string;
    }[];
  } | null;
  /** In-progress / completed Basic Analysis wizard (survives close until Reset). */
  jobDraft?: BasicAnalysisJobDraft | null;
  /**
   * Toolbox library vs an open tool. `null` = library. Pane id stays
   * `spatial-tools` for snapshot compatibility.
   */
  activeToolId?: string | null;
  /** True after the user drags or resizes the pane. Until then, open on the right. */
  geometryPlaced?: boolean;
};

export type AttributeTablePlacement = "overlay" | "float" | "tab";

export type AttributeTableState = {
  id: string;
  projectLayerId: string;
  title: string;
  placement: AttributeTablePlacement;
  geometry?: FloatingPaneGeometry;
  session?: AttrTableSession;
  /** Column strip for derived / extracted tables. */
  visibleFields?: string[];
  /** Host map — one workbook per map, layers as sheets. */
  mapBlockId?: string | null;
  /** Shared Sheets workbook for this map (or this table). */
  cleanAi?: SheetSession;
  /** Analysis Results table — switches among matched / only A / only B. */
  analysisResults?: {
    matchedLayerId: string;
    onlyALayerId: string;
    onlyBLayerId: string;
    activeViewId: "matched" | "only_a" | "only_b";
  } | null;
};

export type MapUiState = {
  layerStyles: Record<string, LayerStyleSpec>;
  highlightedFeatureIndicesByLayer: Record<string, number[]>;
  stackOrder?: string[];
  blockVisibility?: Record<string, boolean>;
  blockOpacity?: Record<string, number>;
  showMapLabels?: boolean;
  hideOutsideStudyArea?: boolean;
  /** Draw the study-area outline on the map. Default true. */
  showStudyAreaBoundary?: boolean;
  /** Fast | Detail | Full display LOD per project layer id */
  displayLodByLayer?: Record<string, "fast" | "detail" | "full">;
  /** Notes written in the metadata pane, keyed by project layer id. */
  layerMetadata?: Record<string, LayerMetadataNote>;
};

export type LayerMetadataNote = {
  description?: string;
  fieldDescriptions?: Record<string, string>;
};

export type MapCamera = {
  center: [number, number];
  zoom: number;
} | null;

export type WorkspaceSnapshot = {
  version: 2;
  activeTabId: string;
  /** Last map/workspace layout, restored when the project reloads. */
  viewMode?: "split" | "map-full" | "board-full";
  board: BoardViewport;
  mapCamera: MapCamera;
  tabs: WorkspaceTab[];
  /**
   * Tabs closed from the strip (X) but kept in the project.
   * Reopen from Contents; permanent Delete only lives there.
   */
  libraryTabs?: WorkspaceTab[];
  /**
   * Board block ids (map / layer / chart / table / note) removed from the
   * canvas with Remove — still listed in Contents until deleted there.
   */
  boardRemovedIds?: string[];
  /**
   * Project layer ids the user removed. A reload must not show them again,
   * even when the server delete has not finished.
   */
  removedProjectLayerIds?: string[];
  /**
   * Service compiles whose attribute table has been opened.
   * A finished job stays in the list; the ribbon notice clears once this id is here.
   */
  seenServiceLayerIds?: string[];
  seededFromOnboarding?: boolean;
  panes?: {
    symbology: PaneState;
    "spatial-tools": PaneState;
  };
  attributeTables?: AttributeTableState[];
  mapUi?: MapUiState;
  /** Workspace chrome sizing — compact is current default; standard is slightly larger */
  chromeDensity?: "compact" | "standard";
  /** Measurement preference for design custom sizes, radius display, etc. */
  measurementSystem?: "metric" | "imperial";
  /** Basemap for newly created map blocks. Existing maps keep their own. */
  defaultBasemap?: string;
  /** Docs / Canvas page size. `follow` uses Letter (imperial) or A4 (metric). */
  defaultDesignPageSize?: DesignPageSizePref;
  /** Sheets, inspect, and similar numeric/date labels. */
  numberDateFormat?: NumberDateFormat;
  /** Lat/lng labels. Map tiles stay Web Mercator. */
  coordinateDisplay?: CoordinateDisplay;
  /**
   * When opening Symbology, switch workspace to a locked 50/50 map|board split
   * and place the pane on the right. Default true; toggle in Project Settings → Behavior.
   */
  symbologyOpensSplit?: boolean;
  /**
   * Zoom the map when a point is clicked (polygons / lines highlight only).
   * Default true. Project Settings → Behavior.
   */
  zoomOnFeatureClick?: boolean;
  /**
   * Target MapLibre zoom when zoomOnFeatureClick is on (same level every click).
   * Preset keys: 0.5 subtle · 1 slight · 1.5 medium (default) · 2.5 strong · 4 close.
   */
  featureClickZoomNudge?: 0.5 | 1 | 1.5 | 2.5 | 4;
  /**
   * Design page zoom uses discrete steps (like the board canvas).
   * Default true; disable in Project Settings → Behavior for continuous zoom.
   */
  designZoomStepped?: boolean;
  /**
   * Show live word count in the Docs editor corner.
   * Default true; disable in Project Settings → Display.
   */
  docsShowWordCount?: boolean;
  /**
   * Browser spell check on Design text (Frame, Docs, Presentation, Storymap).
   * Default true; disable in Project Settings → Display.
   */
  spellCheckEnabled?: boolean;
  /**
   * Show Workflow / Scripts tip banners (Design highlight strip + Scope “Got It”).
   * Default false; enable in Project Settings → Display.
   */
  showAutomationHints?: boolean;
  /**
   * Prefer catalog field aliases in workspace field pickers / tables.
   * Default true; disable in Project Settings → Display to show raw names.
   */
  useFieldAlias?: boolean;
  /** Selecting a Map tab switches layout to map|workspace split. Default true. */
  mapTabOpensSplit?: boolean;
  /** Selecting a Design tab switches layout to board fullscreen. Default true. */
  designTabOpensBoardFull?: boolean;
  /**
   * Open in Sheets after Basic Analysis fills the workspace (board-full).
   * Default true; turn off in Project Settings → Behavior for 50/50 with the map.
   */
  analysisSheetsOpensBoardFull?: boolean;
  /**
   * Source AI: also text-extract PDFs when Bundling.
   * Default false — PDFs stay in the native PDF viewer.
   */
  sourceAiBundlePdfs?: boolean;
  /**
   * Search AI Test sample mode.
   * Project Settings → Behavior. Default percent (3%).
   */
  searchAiTestSampleMode?: "percent" | "absolute";
  /** Percent of filtered entries for Test (1–100). Default 3. */
  searchAiTestSamplePercent?: number;
  /** Absolute entry count for Test when mode is absolute. Default 10. */
  searchAiTestSampleCount?: number;
  /** Default Discover effort; Research composer can override per chat. */
  researchEffort?: "quick" | "standard" | "deep";
  /** Sheets Locate: Places then Nominatim (default) or Nominatim only. */
  locateProvider?: "places_then_nominatim" | "nominatim";
  /**
   * Workspace vector Light/Dark. Does not change published `/m` `/s` / zip.
   * CARTO only when NEXT_PUBLIC_CARTO_BASEMAP_API_KEY is set.
   */
  workspaceVectorBasemap?: "carto" | "openfreemap";
  /** Live map camera bookmarks (max 20) — managed via Saved Views pane. */
  savedMapViews?: SavedMapView[];
  /** Joined tab pairs (exactly 2 tabs each). Multiple pairs allowed. */
  tabSplits?: TabSplitPair[];
  /** @deprecated migrated into tabSplits */
  tabSplit?: TabSplitPair | null;
  /** Workflow definitions bound to Design tabs in this project. */
  workflows?: WorkflowDefinition[];
  /** Saved Editor compositions (covers / diagrams) insertable into Docs. */
  editorLibrary?: import("@/lib/design-document").DesignEditorAsset[];
  /**
   * Project-shared citation library (Docs / Source AI / Citations tab).
   * Each Docs Design keeps its own `worksCitedIds` into this list.
   */
  citationsLibrary?: import("@/lib/design-document").DesignCitation[];
  /** Completed Source AI Bundles kept after Reset Hunt (Manage Bundles in Contents). */
  docsAiLibrary?: import("@/lib/docs-ai").DocsAiLibraryEntry[];
  /** Shared folders for Bundles + Citations libraries. */
  libraryFolders?: LibraryFolder[];
  /**
   * Where new cites file. `null` = Unfiled. Omitted until the first Design
   * tab exists, then defaults to that tab’s library folder.
   */
  citationDestFolderId?: string | null;
  /** When set, floating Scope pane is open for this workflow. */
  activeWorkflowId?: string | null;
  /** Map card currently driving the left MapLibre view (and symbology writes). */
  activeMapBlockId?: string | null;
};

export type TabSplitPair = {
  id: string;
  leftId: string;
  rightId: string;
  ratio: number;
};

export function isBoardBlockVisible(
  snap: WorkspaceSnapshot,
  blockId: string,
): boolean {
  return !(snap.boardRemovedIds || []).includes(blockId);
}

/** Map cards shown in Contents (on-board, map tabs, including parked library tabs). */
export function contentsVisibleMapBlocks(snap: WorkspaceSnapshot): MapBlock[] {
  const seen = new Set<string>();
  const out: MapBlock[] = [];
  for (const tab of [...snap.tabs, ...(snap.libraryTabs || [])]) {
    if (tab.type !== "map") continue;
    for (const m of tab.mapBlocks || []) {
      if (!m?.id || seen.has(m.id)) continue;
      if (!isBoardBlockVisible(snap, m.id)) continue;
      seen.add(m.id);
      out.push(m);
    }
  }
  return out;
}

/** Every map card in the project, including off-board, for already-bound embeds. */
export function allWorkspaceMapBlocks(snap: WorkspaceSnapshot): MapBlock[] {
  const seen = new Set<string>();
  const out: MapBlock[] = [];
  for (const tab of [...snap.tabs, ...(snap.libraryTabs || [])]) {
    if (tab.type !== "map") continue;
    for (const m of tab.mapBlocks || []) {
      if (!m?.id || seen.has(m.id)) continue;
      seen.add(m.id);
      out.push(m);
    }
  }
  return out;
}

function nid(prefix: string) {
  return `${prefix}-${Math.random().toString(36).slice(2, 10)}`;
}

export function emptyMapTab(id = "map-1"): WorkspaceTab {
  return {
    id,
    type: "map",
    title: "Map",
    closable: false,
    layerBlocks: [],
    mapBlocks: [],
    otherBlocks: [],
  };
}

/** Default strip title for a new tab: "Untitled Frame", "Untitled Sheets", … */
export function untitledWorkspaceTabTitle(kind: string): string {
  const label = kind.trim() || "Tab";
  if (/^untitled\b/i.test(label)) return label;
  return `Untitled ${label}`;
}

export const CITATIONS_TAB_TITLE = "Citations";

/**
 * One-per-project tabs keep the product name (Sources, Research AI, …),
 * not "Untitled Sources". Custom renames are left alone.
 */
export function displaySingletonTabTitle(
  canonical: string,
  stored: string,
  formerNames: readonly string[] = [],
): string {
  const name = canonical.trim() || "Tab";
  const t = (stored || "").trim();
  if (!t) return name;
  for (const cand of [name, ...formerNames]) {
    const esc = cand.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    if (new RegExp(`^${esc}$`, "i").test(t)) return name;
    if (new RegExp(`^untitled\\s+${esc}(?:\\s+\\d+)?$`, "i").test(t)) return name;
    if (new RegExp(`^${esc}\\s+\\d+$`, "i").test(t)) return name;
  }
  return t;
}

/**
 * Pick a project-unique tab title. If `desired` is free, return it;
 * otherwise append " 2", " 3", … (e.g. Overlap Analysis Map → Overlap Analysis Map 2).
 */
export function uniqueWorkspaceTabTitle(
  desired: string,
  existingTitles: Iterable<string>,
): string {
  const base = desired.trim() || "Untitled";
  const taken = new Set<string>();
  for (const t of existingTitles) {
    const s = String(t || "")
      .trim()
      .toLowerCase();
    if (s) taken.add(s);
  }
  if (!taken.has(base.toLowerCase())) return base;
  let n = 2;
  while (taken.has(`${base} ${n}`.toLowerCase())) n += 1;
  return `${base} ${n}`;
}

/** Titles from open strip + Contents library (rename uniqueness uses both). */
export function workspaceTabTitles(snap: WorkspaceSnapshot): string[] {
  return [...snap.tabs, ...(snap.libraryTabs || [])].map((t) => t.title);
}

/**
 * Pick a project-unique block title (maps, layers, charts, notes, etc.).
 * Same numbering rules as {@link uniqueWorkspaceTabTitle}.
 */
export function uniqueWorkspaceBlockTitle(
  desired: string,
  existingTitles: Iterable<string>,
): string {
  return uniqueWorkspaceTabTitle(desired, existingTitles);
}

/**
 * Pick a project-unique map block title (across all tabs).
 * Same numbering rules as {@link uniqueWorkspaceTabTitle}.
 * @deprecated Prefer {@link uniqueWorkspaceBlockTitle} with {@link projectBlockTitles}.
 */
export function uniqueMapBlockTitle(
  desired: string,
  existingTitles: Iterable<string>,
): string {
  return uniqueWorkspaceTabTitle(desired, existingTitles);
}

export type ProjectBlockTitleExclude = {
  mapBlockId?: string;
  layerBlockId?: string;
  otherBlockId?: string;
  /** Exclude stack / layer titles tied to this project layer id. */
  projectLayerId?: string;
};

/** All board block titles across every workspace tab (optionally skip one). */
export function projectBlockTitles(
  snap: WorkspaceSnapshot,
  exclude?: ProjectBlockTitleExclude,
): string[] {
  const out: string[] = [];
  for (const t of [...snap.tabs, ...(snap.libraryTabs || [])]) {
    for (const m of t.mapBlocks || []) {
      if (exclude?.mapBlockId && m.id === exclude.mapBlockId) continue;
      out.push(m.title);
      for (const s of m.stack || []) {
        if (
          exclude?.projectLayerId &&
          s.projectLayerId === exclude.projectLayerId
        ) {
          continue;
        }
        if (s.title) out.push(s.title);
      }
    }
    for (const b of t.layerBlocks || []) {
      if (exclude?.layerBlockId && b.id === exclude.layerBlockId) continue;
      if (
        exclude?.projectLayerId &&
        b.projectLayerId === exclude.projectLayerId
      ) {
        continue;
      }
      out.push(b.title);
    }
    for (const b of t.otherBlocks || []) {
      if (exclude?.otherBlockId && b.id === exclude.otherBlockId) continue;
      if ("title" in b && b.title) out.push(String(b.title));
    }
  }
  return out;
}

/** Map block titles across every workspace tab (optionally skip one id). */
export function projectMapBlockTitles(
  snap: WorkspaceSnapshot,
  excludeMapBlockId?: string,
): string[] {
  const out: string[] = [];
  for (const t of [...snap.tabs, ...(snap.libraryTabs || [])]) {
    for (const m of t.mapBlocks || []) {
      if (excludeMapBlockId && m.id === excludeMapBlockId) continue;
      out.push(m.title);
    }
  }
  return out;
}

export type ProjectMapBlockTarget = {
  mapBlockId: string;
  tabId: string;
  tabTitle: string;
  mapTitle: string;
  /** Unique display label: "Tab Title · Map Title". */
  label: string;
};

/** Every map block in the project for Export-as-Layer pickers. */
export function listProjectMapBlockTargets(
  snap: WorkspaceSnapshot,
): ProjectMapBlockTarget[] {
  const out: ProjectMapBlockTarget[] = [];
  for (const t of snap.tabs) {
    for (const m of t.mapBlocks || []) {
      const tabTitle = (t.title || "Tab").trim() || "Tab";
      const mapTitle = (m.title || "Map").trim() || "Map";
      out.push({
        mapBlockId: m.id,
        tabId: t.id,
        tabTitle,
        mapTitle,
        label: `${tabTitle} · ${mapTitle}`,
      });
    }
  }
  return out;
}

export function emptyDesignTab(
  format: import("@/lib/design-document").DesignFormat = "frame",
  opts?: {
    id?: string;
    title?: string;
    pageSizeId?: import("@/lib/design-document").DesignPageSizeId;
    pageWidth?: number;
    pageHeight?: number;
    projectName?: string | null;
    theme?: import("@/lib/storymap-document").StorymapThemeId;
  },
): WorkspaceTab {
  const doc = createEmptyDesignDocument(format, opts?.pageSizeId, {
    width: opts?.pageWidth,
    height: opts?.pageHeight,
  }, { projectName: opts?.projectName, theme: opts?.theme });
  // Keep Storymap document title in sync with the name chosen at create time.
  if (format === "storymap" && doc.storymap && opts?.title?.trim()) {
    const title = opts.title.trim();
    doc.storymap = {
      ...doc.storymap,
      title,
      blocks: doc.storymap.blocks.map((b) =>
        b.kind === "introduction" ? { ...b, title } : b,
      ),
    };
  }
  return {
    id: opts?.id || nid("tab-design"),
    type: "design",
    title: opts?.title || defaultDesignTabTitle(format),
    closable: true,
    layerBlocks: [],
    mapBlocks: [],
    otherBlocks: [],
    design: doc,
  };
}

export function listDesignTabsForFolders(
  tabs: WorkspaceTab[],
  libraryTabs?: WorkspaceTab[] | null,
): DesignTabFolderRef[] {
  const out: DesignTabFolderRef[] = [];
  for (const t of [...tabs, ...(libraryTabs || [])]) {
    if (t.type !== "design" || !t.design) continue;
    if (t.design.format === "editor") continue;
    const title =
      (t.title || t.design.storymap?.title || "Design").trim() || "Design";
    out.push({
      id: t.id,
      title,
      format: t.design.format,
    });
  }
  return out;
}

/**
 * Keep a library folder per Design tab. First load with a Design tab files
 * existing citations into that folder and sets cite destination.
 */
export function applyDesignLibraryFolders(
  snap: WorkspaceSnapshot,
): WorkspaceSnapshot {
  const tabs = listDesignTabsForFolders(snap.tabs, snap.libraryTabs);
  let folders = ensureDesignTabFolders(snap.libraryFolders || [], tabs);
  const pruned = pruneOrphanDesignTabFolders(
    folders,
    tabs.map((t) => t.id),
  );
  folders = pruned.folders;
  const destWasSet = snap.citationDestFolderId !== undefined;
  let dest: string | null | undefined = destWasSet
    ? snap.citationDestFolderId || null
    : undefined;
  if (dest && !folders.some((f) => f.id === dest)) {
    dest = destWasSet ? null : undefined;
  }
  let citations = snap.citationsLibrary || [];
  let bundles = snap.docsAiLibrary || [];
  let citesChanged = false;
  let bundlesChanged = false;
  if (pruned.removedIds.size) {
    const nextCites = unfileEntriesFromFolders(citations, pruned.removedIds);
    if (nextCites !== citations) {
      citations = nextCites;
      citesChanged = true;
    }
    const nextBundles = unfileEntriesFromFolders(bundles, pruned.removedIds);
    if (nextBundles !== bundles) {
      bundles = nextBundles;
      bundlesChanged = true;
    }
  }
  if (!destWasSet) {
    const picked = pickDefaultCitationDestFolderId(
      folders,
      tabs,
      snap.activeTabId,
    );
    if (picked) {
      dest = picked;
      const next = fileEntriesOutsideDesignFolders(
        citations,
        picked,
        folders,
      );
      if (next !== citations) {
        citations = next;
        citesChanged = true;
      }
    }
  }
  const foldersChanged = folders !== (snap.libraryFolders || []);
  const destChanged = dest !== snap.citationDestFolderId;
  if (!foldersChanged && !destChanged && !citesChanged && !bundlesChanged) {
    return snap;
  }
  return {
    ...snap,
    libraryFolders: folders,
    ...(dest !== undefined ? { citationDestFolderId: dest } : {}),
    citationsLibrary: citesChanged ? citations : snap.citationsLibrary,
    docsAiLibrary: bundlesChanged ? bundles : snap.docsAiLibrary,
  };
}

export function emptyUploadTab(opts: {
  id?: string;
  uploadFileId: string;
  uploadKind: "pdf" | "csv" | "image";
  uploadFilename: string;
}): WorkspaceTab {
  const base =
    opts.uploadFilename.replace(/\.[^.]+$/, "").trim() || "Upload";
  return {
    id: opts.id || nid("tab-upload"),
    type: "upload",
    title: base.length > 28 ? `${base.slice(0, 27)}…` : base,
    closable: true,
    layerBlocks: [],
    mapBlocks: [],
    otherBlocks: [],
    uploadFileId: opts.uploadFileId,
    uploadKind: opts.uploadKind,
    uploadFilename: opts.uploadFilename,
  };
}

export function emptyDocsAiTab(opts: {
  id?: string;
  sourceDocsTabId: string;
  title?: string;
  stage?: import("@/lib/docs-ai").DocsAiSession["stage"];
  libraryFocusFolderId?: string | null;
}): WorkspaceTab {
  const docsAi = emptyDocsAiSession(opts.sourceDocsTabId, {
    stage: opts.stage,
  });
  if (opts.libraryFocusFolderId) {
    docsAi.libraryFocusFolderId = opts.libraryFocusFolderId;
  }
  return {
    id: opts.id || nid("tab-docs-ai"),
    type: "docs-ai",
    title: opts.title || DOCS_AI_TAB_TITLE,
    closable: true,
    layerBlocks: [],
    mapBlocks: [],
    otherBlocks: [],
    docsAi,
  };
}

export function emptyCitationsTab(opts?: {
  id?: string;
  title?: string;
  activeDocsTabId?: string | null;
  /** @deprecated use activeDocsTabId */
  sourceDocsTabId?: string | null;
  paneSection?: "add" | "style";
}): WorkspaceTab {
  const active =
    opts?.activeDocsTabId ?? opts?.sourceDocsTabId ?? null;
  return {
    id: opts?.id || nid("tab-citations"),
    type: "citations",
    title: opts?.title || CITATIONS_TAB_TITLE,
    closable: true,
    layerBlocks: [],
    mapBlocks: [],
    otherBlocks: [],
    citations: {
      activeDocsTabId: active,
      sourceDocsTabId: active,
      paneSection: opts?.paneSection || "add",
    },
  };
}

export function emptySearchAiTab(opts?: {
  id?: string;
  title?: string;
}): WorkspaceTab {
  return {
    id: opts?.id || nid("tab-search-ai"),
    type: "search-ai",
    title: opts?.title || untitledWorkspaceTabTitle("Locate"),
    closable: true,
    layerBlocks: [],
    mapBlocks: [],
    otherBlocks: [],
    searchAi: emptySearchAiSession(),
  };
}

export function emptyResearchAiTab(opts?: {
  id?: string;
  title?: string;
  researchAi?: ResearchAiSession;
}): WorkspaceTab {
  return {
    id: opts?.id || nid("tab-research-ai"),
    type: "research-ai",
    title: opts?.title || RESEARCH_AI_TAB_TITLE,
    closable: true,
    layerBlocks: [],
    mapBlocks: [],
    otherBlocks: [],
    researchAi: opts?.researchAi || emptyResearchAiSession(),
  };
}

export function emptySheetTab(opts?: {
  id?: string;
  title?: string;
  cleanAi?: SheetSession;
}): WorkspaceTab {
  return {
    id: opts?.id || nid("tab-sheets"),
    type: "clean-ai",
    title: opts?.title || SHEET_DEFAULT_TITLE,
    closable: true,
    layerBlocks: [],
    mapBlocks: [],
    otherBlocks: [],
    cleanAi: opts?.cleanAi || emptySheetSession({ title: opts?.title || SHEET_DEFAULT_TITLE }),
  };
}

export function emptySnapshot(): WorkspaceSnapshot {
  const tab = emptyMapTab();
  return {
    version: 2,
    activeTabId: tab.id,
    viewMode: "split",
    board: { ...DEFAULT_BOARD },
    mapCamera: null,
    tabs: [tab],
    libraryTabs: [],
    boardRemovedIds: [],
    removedProjectLayerIds: [],
    panes: defaultPanes(),
    attributeTables: [],
    mapUi: emptyMapUi(),
    chromeDensity: "compact",
    measurementSystem: "imperial",
    defaultBasemap: "positron",
    defaultDesignPageSize: "follow",
    numberDateFormat: "us",
    coordinateDisplay: "decimal",
    symbologyOpensSplit: true,
    zoomOnFeatureClick: true,
    featureClickZoomNudge: 1.5,
    designZoomStepped: true,
    docsShowWordCount: true,
    spellCheckEnabled: true,
    showAutomationHints: false,
    useFieldAlias: true,
    mapTabOpensSplit: true,
    designTabOpensBoardFull: true,
    analysisSheetsOpensBoardFull: true,
    sourceAiBundlePdfs: false,
    searchAiTestSampleMode: "percent",
    searchAiTestSamplePercent: 3,
    searchAiTestSampleCount: 10,
    researchEffort: "standard",
    locateProvider: "places_then_nominatim",
    workspaceVectorBasemap: "carto",
    savedMapViews: [],
    workflows: [],
    editorLibrary: [],
    citationsLibrary: [],
    docsAiLibrary: [],
    libraryFolders: [],
    activeWorkflowId: null,
    activeMapBlockId: null,
  };
}

export function emptyMapUi(): MapUiState {
  return {
    layerStyles: {},
    highlightedFeatureIndicesByLayer: {},
    stackOrder: [],
    blockVisibility: {},
    blockOpacity: {},
    showMapLabels: true,
    hideOutsideStudyArea: false,
    showStudyAreaBoundary: true,
    displayLodByLayer: {},
    layerMetadata: {},
  };
}

/**
 * Whether hydrate should pause autosave (amber banner).
 *
 * Historical failure: workspace GET failed, the client mounted emptySnapshot(),
 * autosaved, and wiped Neon while project_layers survived. Fail-closed workspace
 * GET and the API PUT 409 now cover that. Off-board project layers (plug-in
 * inputs and results) are legitimate when no map card shows them, so their
 * presence must not pause autosave.
 */
export function snapshotLooksSparse(
  _snapshot: WorkspaceSnapshot,
  _projectLayerCount: number,
): boolean {
  return false;
}

/** True when the board has no map stacks, layer cards, or other real tabs. */
export function boardContentIsEmpty(snapshot: WorkspaceSnapshot): boolean {
  for (const t of snapshot.tabs || []) {
    if (t.type === "design" || t.design) return false;
    if (t.type === "docs-ai" || t.type === "citations") return false;
    if (t.type === "upload") return false;
    if (t.type === "research-ai") return false;
    if (t.type === "search-ai") {
      const s = t.searchAi;
      if (
        s?.runId ||
        s?.uploadFileId ||
        (s?.previewRows && s.previewRows.length > 0) ||
        (s?.sourceRowCount ?? 0) > 0 ||
        s?.runStatus === "completed" ||
        s?.runStatus === "running" ||
        s?.runStatus === "pending" ||
        s?.stage === "review" ||
        s?.stage === "configure"
      ) {
        return false;
      }
    }
    if (t.type === "clean-ai") {
      const c = t.cleanAi;
      if (
        (c?.sources && c.sources.length > 0) ||
        (c?.outputFields && c.outputFields.length > 0) ||
        c?.outputLayerId
      ) {
        return false;
      }
    }
    if ((t.layerBlocks || []).length > 0) return false;
    if ((t.otherBlocks || []).length > 0) return false;
    for (const m of t.mapBlocks || []) {
      if ((m.stack || []).length > 0) return false;
    }
  }
  if ((snapshot.libraryTabs || []).length > 0) return false;
  if ((snapshot.docsAiLibrary || []).length > 0) return false;
  if ((snapshot.citationsLibrary || []).length > 0) return false;
  if ((snapshot.editorLibrary || []).length > 0) return false;
  if ((snapshot.workflows || []).length > 0) return false;
  if ((snapshot.libraryFolders || []).length > 0) return false;
  return true;
}

export function defaultSpatialToolsGeometry(): FloatingPaneGeometry {
  const w = 380;
  const h = 460;
  const y = 72;
  if (typeof window === "undefined") return { x: 10000, y, w, h };
  return {
    x: Math.max(8, window.innerWidth - w - 20),
    y,
    w,
    h,
  };
}

export function defaultPanes(): NonNullable<WorkspaceSnapshot["panes"]> {
  return {
    symbology: {
      placement: "closed",
      geometry: { x: 48, y: 72, w: 560, h: 580 },
    },
    "spatial-tools": {
      placement: "closed",
      geometry: defaultSpatialToolsGeometry(),
    },
  };
}

/**
 * Basic Analysis / floating symbology are session UI — never restore open on
 * hard reload, and never persist open placement to the server.
 */
export function withEphemeralPanesClosed(
  snap: WorkspaceSnapshot,
): WorkspaceSnapshot {
  const panes = snap.panes || defaultPanes();
  const tools = panes["spatial-tools"] || defaultPanes()["spatial-tools"];
  let jobDraft = tools.jobDraft ?? null;
  if (jobDraft?.status === "in_progress") {
    jobDraft = {
      ...jobDraft,
      status: tools.lastRun ? "completed" : "new",
    };
  }
  return {
    ...snap,
    panes: {
      ...panes,
      symbology: {
        ...panes.symbology,
        placement:
          panes.symbology.placement === "floating"
            ? "closed"
            : panes.symbology.placement,
      },
      "spatial-tools": {
        ...tools,
        placement: "closed",
        jobDraft,
      },
    },
  };
}

export function normalizeSnapshot(raw: unknown): WorkspaceSnapshot {
  if (!raw || typeof raw !== "object") return emptySnapshot();
  const s = raw as Record<string, unknown>;
  const version = Number(s.version || 1);

  if (version >= 2 && Array.isArray(s.tabs)) {
    let tabs = (s.tabs as Record<string, unknown>[])
      .filter((t) => t?.type !== "live-services")
      .map((t, ti) => normalizeTab(t, ti));
    // One Citations tab per project (legacy could create one per Docs).
    const citeTabs = tabs.filter((t) => t.type === "citations");
    if (citeTabs.length > 1) {
      const keepId = citeTabs[0]!.id;
      tabs = tabs.filter(
        (t) => t.type !== "citations" || t.id === keepId,
      );
    }
    // Results Table (`match-table`) retired — Open in Sheets is the grid.
    tabs = tabs.filter((t) => t.type !== "match-table");
    if (!tabs.length) tabs = emptySnapshot().tabs;
    const activeTabId =
      typeof s.activeTabId === "string" && tabs.some((t) => t.id === s.activeTabId)
        ? s.activeTabId
        : tabs.find((t) => t.type === "map")?.id || tabs[0]?.id || "map-1";
    const board = (s.board as BoardViewport) || DEFAULT_BOARD;
    const libraryTabs = Array.isArray(s.libraryTabs)
      ? (s.libraryTabs as Record<string, unknown>[])
          .filter((t) => t?.type !== "live-services")
          .map((t, ti) => normalizeTab(t, ti + 1000))
          .filter((t) => t.type !== "match-table")
      : [];
    const boardRemovedIds = Array.isArray(s.boardRemovedIds)
      ? (s.boardRemovedIds as unknown[])
          .map((id) => String(id))
          .filter(Boolean)
      : [];
    const removedProjectLayerIds = Array.isArray(s.removedProjectLayerIds)
      ? (s.removedProjectLayerIds as unknown[])
          .map((id) => String(id))
          .filter(Boolean)
      : [];
    const seenServiceLayerIds = Array.isArray(s.seenServiceLayerIds)
      ? (s.seenServiceLayerIds as unknown[])
          .map((id) => String(id))
          .filter(Boolean)
      : [];
    // Sanitize board numbers only — do NOT clamp to a default viewport size.
    // Clamping requires the live board size and belongs in updateBoard / resize.
    const zoomRaw = Number(board.zoom);
    const destRaw = s.citationDestFolderId;
    const citationDestFolderId = Object.prototype.hasOwnProperty.call(
      s,
      "citationDestFolderId",
    )
      ? typeof destRaw === "string" && destRaw
        ? destRaw
        : null
      : undefined;
    const normalized: WorkspaceSnapshot = {
      version: 2,
      activeTabId,
      viewMode:
        s.viewMode === "map-full" || s.viewMode === "board-full"
          ? s.viewMode
          : "split",
      board: {
        panX: Number(board.panX) || 0,
        panY: Number(board.panY) || 0,
        zoom: nearestZoomLevel(Number.isFinite(zoomRaw) ? zoomRaw : 1),
      },
      mapCamera: (s.mapCamera as MapCamera) ?? null,
      tabs: tabs.length ? tabs : [emptyMapTab()],
      libraryTabs,
      boardRemovedIds,
      removedProjectLayerIds,
      seenServiceLayerIds,
      seededFromOnboarding: Boolean(s.seededFromOnboarding),
      panes: normalizePanes(s.panes),
      attributeTables: normalizeAttributeTables(s.attributeTables),
      mapUi: normalizeMapUi(s.mapUi),
      chromeDensity: s.chromeDensity === "standard" ? "standard" : "compact",
      measurementSystem: s.measurementSystem === "metric" ? "metric" : "imperial",
      defaultBasemap: normalizeBasemapId(
        typeof s.defaultBasemap === "string" ? s.defaultBasemap : null,
      ),
      defaultDesignPageSize: normalizeDesignPageSizePref(s.defaultDesignPageSize),
      numberDateFormat: normalizeNumberDateFormat(s.numberDateFormat),
      coordinateDisplay: normalizeCoordinateDisplay(s.coordinateDisplay),
      symbologyOpensSplit: s.symbologyOpensSplit !== false,
      zoomOnFeatureClick: s.zoomOnFeatureClick !== false,
      featureClickZoomNudge: normalizeFeatureClickZoomNudge(
        s.featureClickZoomNudge ?? s.featureClickZoom,
      ),
      designZoomStepped: s.designZoomStepped !== false,
      docsShowWordCount: s.docsShowWordCount !== false,
      spellCheckEnabled: s.spellCheckEnabled !== false,
      showAutomationHints: s.showAutomationHints === true,
      useFieldAlias: s.useFieldAlias !== false,
      mapTabOpensSplit: s.mapTabOpensSplit !== false,
      designTabOpensBoardFull: s.designTabOpensBoardFull !== false,
      analysisSheetsOpensBoardFull: s.analysisSheetsOpensBoardFull !== false,
      sourceAiBundlePdfs: s.sourceAiBundlePdfs === true,
      searchAiTestSampleMode:
        s.searchAiTestSampleMode === "absolute" ? "absolute" : "percent",
      searchAiTestSamplePercent: (() => {
        const n = Number(s.searchAiTestSamplePercent);
        if (!Number.isFinite(n)) return 3;
        return Math.min(100, Math.max(1, Math.round(n)));
      })(),
      searchAiTestSampleCount: (() => {
        const n = Number(s.searchAiTestSampleCount);
        if (!Number.isFinite(n)) return 10;
        return Math.min(500, Math.max(1, Math.round(n)));
      })(),
      researchEffort:
        s.researchEffort === "quick" || s.researchEffort === "deep"
          ? s.researchEffort
          : "standard",
      locateProvider:
        s.locateProvider === "nominatim"
          ? "nominatim"
          : "places_then_nominatim",
      workspaceVectorBasemap:
        s.workspaceVectorBasemap === "openfreemap" ? "openfreemap" : "carto",
      savedMapViews: normalizeSavedMapViews(s.savedMapViews),
      tabSplits: normalizeTabSplits(s.tabSplits, s.tabSplit, tabs),
      workflows: normalizeWorkflows(s.workflows),
      editorLibrary: normalizeEditorLibrary(s.editorLibrary),
      citationsLibrary: migrateCitationsLibrary(
        s.citationsLibrary,
        tabs,
        libraryTabs,
      ),
      ...(() => {
        const docsAiLibrary = normalizeDocsAiLibrary(s.docsAiLibrary);
        const pruned = pruneDuplicateLibraryRootTrees(
          normalizeLibraryFolders(s.libraryFolders),
          docsAiLibrary,
        );
        return {
          docsAiLibrary: pruned.library,
          libraryFolders: pruned.folders,
        };
      })(),
      citationDestFolderId,
      activeWorkflowId:
        typeof s.activeWorkflowId === "string" ? s.activeWorkflowId : null,
      activeMapBlockId:
        typeof s.activeMapBlockId === "string" ? s.activeMapBlockId : null,
    };
    return applyDesignLibraryFolders(normalized);
  }

  const oldTabs = Array.isArray(s.tabs) ? (s.tabs as Record<string, unknown>[]) : [];
  const tabs = oldTabs.map((t, ti) => {
    const blocks = Array.isArray(t.layerBlocks) ? t.layerBlocks : [];
    return {
      id: String(t.id || `map-${ti + 1}`),
      type: "map" as const,
      title: "Map",
      closable: ti !== 0,
      layerBlocks: blocks.map((b, i) => normalizeLayerBlock(b as Record<string, unknown>, i)),
      mapBlocks: [
        {
          id: `mb-map-${ti + 1}`,
          type: "map" as const,
          title: "Map 1",
          x: 48,
          y: 48,
          w: 320,
          h: 280,
          overlayLayerIds: [],
          stack: [],
          basemap: "positron",
        },
      ],
      otherBlocks: [] as PlaceholderBlock[],
    };
  });
  if (!tabs.length) return emptySnapshot();
  let active =
    (typeof s.activeTabId === "string" && s.activeTabId) ||
    (typeof s.activeTab === "string" && s.activeTab) ||
    tabs[0].id;
  if (active === "map") active = tabs[0].id;
  return {
    version: 2,
    activeTabId: tabs.some((t) => t.id === active) ? active : tabs[0].id,
    board: { ...DEFAULT_BOARD },
    mapCamera: null,
    tabs,
    libraryTabs: [],
    boardRemovedIds: [],
    removedProjectLayerIds: [],
    seededFromOnboarding: Boolean(s.seededFromOnboarding),
    panes: defaultPanes(),
    attributeTables: [],
    mapUi: emptyMapUi(),
    chromeDensity: "compact",
    measurementSystem: "imperial",
    defaultBasemap: "positron",
    defaultDesignPageSize: "follow",
    numberDateFormat: "us",
    coordinateDisplay: "decimal",
    symbologyOpensSplit: true,
    zoomOnFeatureClick: true,
    featureClickZoomNudge: 1.5,
    designZoomStepped: true,
    docsShowWordCount: true,
    spellCheckEnabled: true,
    showAutomationHints: false,
    useFieldAlias: true,
    mapTabOpensSplit: true,
    designTabOpensBoardFull: true,
    analysisSheetsOpensBoardFull: true,
    sourceAiBundlePdfs: false,
    searchAiTestSampleMode: "percent",
    searchAiTestSamplePercent: 3,
    searchAiTestSampleCount: 10,
    researchEffort: "standard",
    locateProvider: "places_then_nominatim",
    workspaceVectorBasemap: "carto",
    savedMapViews: [],
    workflows: [],
    editorLibrary: [],
    citationsLibrary: [],
    docsAiLibrary: [],
    libraryFolders: [],
    activeWorkflowId: null,
    activeMapBlockId: null,
  };
}

function normalizeWorkflows(raw: unknown): WorkflowDefinition[] {
  if (!Array.isArray(raw)) return [];
  const out: WorkflowDefinition[] = [];
  for (const item of raw) {
    const w = normalizeWorkflowDefinition(item);
    if (w) out.push(w);
  }
  return out;
}

function normalizeEditorLibrary(
  raw: unknown,
): import("@/lib/design-document").DesignEditorAsset[] {
  if (!Array.isArray(raw)) return [];
  const out: import("@/lib/design-document").DesignEditorAsset[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const a = item as Record<string, unknown>;
    const id = typeof a.id === "string" ? a.id : "";
    const uploadFileId =
      typeof a.uploadFileId === "string" ? a.uploadFileId : "";
    if (!id || !uploadFileId) continue;
    out.push({
      id,
      name: typeof a.name === "string" && a.name.trim() ? a.name.trim() : "Canvas",
      uploadFileId,
      pageWidth: Number(a.pageWidth) || 816,
      pageHeight: Number(a.pageHeight) || 1056,
      sourceTabId:
        typeof a.sourceTabId === "string" ? a.sourceTabId : null,
      sourceDocsTabId:
        typeof a.sourceDocsTabId === "string" ? a.sourceDocsTabId : null,
      createdAt:
        typeof a.createdAt === "string"
          ? a.createdAt
          : new Date().toISOString(),
    });
  }
  return out;
}

function normalizeDocsAiLibrary(
  raw: unknown,
): import("@/lib/docs-ai").DocsAiLibraryEntry[] {
  if (!Array.isArray(raw)) return [];
  const out: import("@/lib/docs-ai").DocsAiLibraryEntry[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const a = item as Record<string, unknown>;
    const id = typeof a.id === "string" ? a.id : "";
    if (!id || !a.bundle) continue;
    const bundle = normalizeDocsAiBundle(a.bundle, id);
    if (!bundle) continue;
    out.push({
      id,
      title:
        typeof a.title === "string" && a.title.trim()
          ? a.title.trim()
          : bundle.title || "Bundle",
      pageUrl: typeof a.pageUrl === "string" ? a.pageUrl : bundle.pageUrl,
      createdAt:
        typeof a.createdAt === "string" ? a.createdAt : new Date().toISOString(),
      sourceDocsTabId:
        typeof a.sourceDocsTabId === "string" ? a.sourceDocsTabId : null,
      folderId: typeof a.folderId === "string" ? a.folderId : null,
      starred: a.starred === true,
      mediaKind: (() => {
        const k = a.mediaKind;
        if (
          k === "webpage" ||
          k === "pdf" ||
          k === "document" ||
          k === "text" ||
          k === "image" ||
          k === "video" ||
          k === "audio"
        ) {
          return k;
        }
        return undefined;
      })(),
      uploadFileId: typeof a.uploadFileId === "string" ? a.uploadFileId : null,
      uploadFilename:
        typeof a.uploadFilename === "string" ? a.uploadFilename : null,
      bundle,
    });
  }
  return out;
}

function normalizeCitationEntry(
  raw: unknown,
): import("@/lib/design-document").DesignCitation | null {
  if (!raw || typeof raw !== "object") return null;
  const c = raw as Record<string, unknown>;
  const id = typeof c.id === "string" && c.id ? c.id : "";
  if (!id) return null;
  const title =
    typeof c.title === "string" && c.title.trim() ? c.title.trim() : "Untitled";
  return {
    id,
    title,
    url: typeof c.url === "string" ? c.url : null,
    authors: typeof c.authors === "string" ? c.authors : null,
    year: typeof c.year === "string" ? c.year : null,
    siteName: typeof c.siteName === "string" ? c.siteName : null,
    accessedAt: typeof c.accessedAt === "string" ? c.accessedAt : null,
    quote: typeof c.quote === "string" ? c.quote : null,
    quotePage: typeof c.quotePage === "number" ? c.quotePage : null,
    sourceUploadId:
      typeof c.sourceUploadId === "string" ? c.sourceUploadId : null,
    sourceFilename:
      typeof c.sourceFilename === "string" ? c.sourceFilename : null,
    bundleId: typeof c.bundleId === "string" ? c.bundleId : null,
    sourceId: typeof c.sourceId === "string" ? c.sourceId : null,
    blockIndex: typeof c.blockIndex === "number" ? c.blockIndex : null,
    charStart: typeof c.charStart === "number" ? c.charStart : null,
    charEnd: typeof c.charEnd === "number" ? c.charEnd : null,
    kind: c.kind === "media" ? "media" : c.kind === "quote" ? "quote" : null,
    mediaUrl: typeof c.mediaUrl === "string" ? c.mediaUrl : null,
    mediaCaption: typeof c.mediaCaption === "string" ? c.mediaCaption : null,
    mediaUploadId:
      typeof c.mediaUploadId === "string" ? c.mediaUploadId : null,
    folderId: typeof c.folderId === "string" ? c.folderId : null,
    createdAt:
      typeof c.createdAt === "string" && c.createdAt
        ? c.createdAt
        : new Date().toISOString(),
  };
}

/** Project library + one-time migrate from legacy per-Design `design.citations`. */
function migrateCitationsLibrary(
  raw: unknown,
  tabs: WorkspaceTab[],
  libraryTabs: WorkspaceTab[],
): import("@/lib/design-document").DesignCitation[] {
  const byId = new Map<string, import("@/lib/design-document").DesignCitation>();
  // Explicit array (including empty) is SSOT — never re-merge design.citations
  // on every normalize, or Delete all / Delete selected cannot stick.
  if (Array.isArray(raw)) {
    for (const item of raw) {
      const c = normalizeCitationEntry(item);
      if (c) byId.set(c.id, c);
    }
    return Array.from(byId.values()).sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt),
    );
  }
  for (const t of [...tabs, ...libraryTabs]) {
    const list = t.design?.citations;
    if (!Array.isArray(list)) continue;
    for (const item of list) {
      const c = normalizeCitationEntry(item);
      if (c && !byId.has(c.id)) byId.set(c.id, c);
    }
  }
  return Array.from(byId.values()).sort((a, b) =>
    b.createdAt.localeCompare(a.createdAt),
  );
}

function normalizeSavedMapViews(raw: unknown): SavedMapView[] {
  if (!Array.isArray(raw)) return [];
  const out: SavedMapView[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const v = item as Record<string, unknown>;
    const center = Array.isArray(v.center) ? v.center : null;
    if (!center || center.length < 2) continue;
    const lon = Number(center[0]);
    const lat = Number(center[1]);
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue;
    const zoom = Number(v.zoom);
    if (!Number.isFinite(zoom)) continue;
    const layerVisibility =
      v.layerVisibility && typeof v.layerVisibility === "object"
        ? (v.layerVisibility as Record<string, boolean>)
        : {};
    out.push({
      id: String(v.id || nid("sv")),
      title: String(v.title || "View"),
      mapBlockId: String(v.mapBlockId || ""),
      mapTitle:
        typeof v.mapTitle === "string" && v.mapTitle.trim()
          ? v.mapTitle.trim()
          : undefined,
      center: [lon, lat],
      zoom,
      bearing:
        typeof v.bearing === "number" && Number.isFinite(v.bearing)
          ? v.bearing
          : undefined,
      pitch:
        typeof v.pitch === "number" && Number.isFinite(v.pitch)
          ? v.pitch
          : undefined,
      layerVisibility,
      createdAt:
        typeof v.createdAt === "string" && v.createdAt
          ? v.createdAt
          : new Date().toISOString(),
    });
    if (out.length >= MAX_SAVED_MAP_VIEWS) break;
  }
  return out;
}

function normalizeTab(t: Record<string, unknown>, ti: number): WorkspaceTab {
  const type = (canonicalWorkspaceTabType(t.type) ||
    (t.type as WorkspaceTabType) ||
    "map") as WorkspaceTabType;
  const layers = Array.isArray(t.layerBlocks) ? t.layerBlocks : [];
  const maps = Array.isArray(t.mapBlocks) ? t.mapBlocks : [];
  const others = Array.isArray(t.otherBlocks) ? t.otherBlocks : [];
  return {
    id: String(t.id || `tab-${ti + 1}`),
    type,
    title:
      type === "clean-ai"
        ? sheetLiveTitle(String(t.title || SHEET_DEFAULT_TITLE))
        : type === "docs-ai"
            ? displayDocsAiTabTitle(String(t.title || DOCS_AI_TAB_TITLE))
            : type === "research-ai"
              ? displaySingletonTabTitle(
                  RESEARCH_AI_TAB_TITLE,
                  String(t.title || ""),
                  ["Research AI"],
                )
              : type === "citations"
                ? displaySingletonTabTitle(
                    CITATIONS_TAB_TITLE,
                    String(t.title || ""),
                  )
                : String(t.title || (type === "map" ? "Map" : "Tab")),
    closable: type === "map" && ti === 0 ? false : Boolean(t.closable ?? type !== "map"),
    layerBlocks: layers.map((b, i) => normalizeLayerBlock(b as Record<string, unknown>, i)),
    mapBlocks: maps.map((b, i) => normalizeMapBlock(b as Record<string, unknown>, i)),
    otherBlocks: others
      .map((b, i) => normalizeOther(b as Record<string, unknown>, i))
      .filter(Boolean) as PlaceholderBlock[],
    attributeTableId: t.attributeTableId ? String(t.attributeTableId) : undefined,
    design: type === "design" ? normalizeDesignDocument(t.design) : undefined,
    uploadFileId: t.uploadFileId ? String(t.uploadFileId) : undefined,
    uploadKind:
      t.uploadKind === "pdf" || t.uploadKind === "csv" || t.uploadKind === "image"
        ? t.uploadKind
        : undefined,
    uploadFilename: t.uploadFilename ? String(t.uploadFilename) : undefined,
    docsAi:
      type === "docs-ai"
        ? normalizeDocsAiSession(tabSessionPayload(t, "docs-ai")) ||
          emptyDocsAiSession(
            typeof t.docsAi === "object" &&
              t.docsAi &&
              typeof (t.docsAi as { sourceDocsTabId?: unknown }).sourceDocsTabId ===
                "string"
              ? String((t.docsAi as { sourceDocsTabId: string }).sourceDocsTabId)
              : "",
          )
        : undefined,
    searchAi:
      type === "search-ai"
        ? normalizeSearchAiSession(tabSessionPayload(t, "search-ai"))
        : undefined,
    researchAi:
      type === "research-ai"
        ? normalizeResearchAiSession(tabSessionPayload(t, "research-ai"))
        : undefined,
    cleanAi:
      type === "clean-ai"
        ? normalizeSheetSession(tabSessionPayload(t, "clean-ai"))
        : undefined,
    citations:
      type === "citations"
        ? (() => {
            const raw =
              typeof t.citations === "object" && t.citations
                ? (t.citations as {
                    activeDocsTabId?: unknown;
                    sourceDocsTabId?: unknown;
                    paneSection?: unknown;
                  })
                : null;
            const active =
              typeof raw?.activeDocsTabId === "string" && raw.activeDocsTabId
                ? raw.activeDocsTabId
                : typeof raw?.sourceDocsTabId === "string" && raw.sourceDocsTabId
                  ? raw.sourceDocsTabId
                  : null;
            const paneSection =
              raw?.paneSection === "style" ? "style" : "add";
            return {
              activeDocsTabId: active,
              sourceDocsTabId: active,
              paneSection,
            };
          })()
        : undefined,
  };
}

/** Ensure a singleton workspace tab for a docked pane type; switches activeTabId to it. */
export function ensureDockedPaneTab(
  snap: WorkspaceSnapshot,
  type: Extract<
    WorkspaceTabType,
    "symbology" | "spatial-tools" | "attribute-table"
  >,
  title: string,
  opts?: { attributeTableId?: string },
): WorkspaceSnapshot {
  const match = snap.tabs.find((t) => {
    if (t.type !== type) return false;
    if (type === "attribute-table" && opts?.attributeTableId) {
      return t.attributeTableId === opts.attributeTableId;
    }
    return true;
  });
  if (match) {
    return {
      ...snap,
      activeTabId: match.id,
    };
  }
  const id = nid(`tab-${type}`);
  const tab: WorkspaceTab = {
    id,
    type,
    title: uniqueWorkspaceTabTitle(title, workspaceTabTitles(snap)),
    closable: true,
    layerBlocks: [],
    mapBlocks: [],
    otherBlocks: [],
    attributeTableId: opts?.attributeTableId,
  };
  return { ...snap, tabs: [...snap.tabs, tab], activeTabId: id };
}

/** Remove docked pane tab(s) and fall back to a map tab. */
export function closeDockedPaneTab(
  snap: WorkspaceSnapshot,
  type: WorkspaceTabType,
  opts?: { attributeTableId?: string },
): WorkspaceSnapshot {
  const tabs = snap.tabs.filter((t) => {
    if (t.type !== type) return true;
    if (type === "attribute-table" && opts?.attributeTableId) {
      return t.attributeTableId !== opts.attributeTableId;
    }
    return false;
  });
  const mapTab = tabs.find((t) => t.type === "map");
  const activeTabId =
    tabs.some((t) => t.id === snap.activeTabId)
      ? snap.activeTabId
      : mapTab?.id || tabs[0]?.id || snap.activeTabId;
  return { ...snap, tabs: tabs.length ? tabs : snap.tabs, activeTabId };
}

function normalizeLayerBlock(b: Record<string, unknown>, i: number): LayerBlock {
  const pos = layerBlockPosition(i);
  return {
    id: String(b.id || nid("lb")),
    type: "layer",
    projectLayerId: (b.projectLayerId as string) ?? null,
    sourceId: (b.sourceId as string) ?? null,
    layerId: String(b.layerId || ""),
    dimension: (b.dimension as string) ?? null,
    title: String(b.title || b.layerId || "Layer"),
    status: String(b.status || "staged"),
    x: Number(b.x ?? pos.x),
    y: Number(b.y ?? pos.y),
    w: Number(b.w ?? pos.w),
    h: Number(b.h ?? 52),
    showOnMap: Boolean(b.showOnMap),
    kind: b.kind === "filter" ? "filter" : "catalog",
    sourceLayerId: (b.sourceLayerId as string) ?? null,
    sourceTitle: (b.sourceTitle as string) ?? null,
    condition: (b.condition as LayerCondition) ?? null,
    derivedLayerId: (b.derivedLayerId as string) ?? null,
    boardCopy: b.boardCopy === true ? true : undefined,
    detailsOpen: Boolean(b.detailsOpen),
  };
}

function normalizeFeatureClickZoomNudge(
  raw: unknown,
): 0.5 | 1 | 1.5 | 2.5 | 4 {
  const n = Number(raw);
  if (n === 0.5 || n === 1 || n === 1.5 || n === 2.5 || n === 4) return n;
  // Migrate old absolute zoom presets → nearest preset key
  if (n === 7 || n === 12) return 0.5;
  if (n === 8 || n === 13 || n === 14) return 1;
  if (n === 9 || n === 15) return 1.5;
  if (n === 11) return 2.5;
  if (n === 16) return 4;
  return 1.5;
}

/** Absolute MapLibre zoom for each click-zoom preset (same every click). */
export function featureClickTargetZoom(
  preset: 0.5 | 1 | 1.5 | 2.5 | 4 | undefined,
): number {
  switch (preset) {
    case 0.5:
      return 7.5;
    case 1:
      return 8.5;
    case 2.5:
      return 11;
    case 4:
      return 13;
    case 1.5:
    default:
      return 9;
  }
}

function clampTabletPaneGeom(
  geom: FloatingPaneGeometry | undefined,
  defaults: FloatingPaneGeometry,
): FloatingPaneGeometry {
  if (!geom) return defaults;
  if (geom.w > 400 || geom.h > 460) {
    return { ...defaults, x: geom.x ?? defaults.x, y: geom.y ?? defaults.y };
  }
  return {
    x: geom.x ?? defaults.x,
    y: geom.y ?? defaults.y,
    w: geom.w ?? defaults.w,
    h: geom.h ?? defaults.h,
  };
}

function normalizePanes(raw: unknown): NonNullable<WorkspaceSnapshot["panes"]> {
  const d = defaultPanes();
  if (!raw || typeof raw !== "object") return d;
  const r = raw as Record<string, Partial<PaneState>>;
  const tools = paneRecord(r, "spatial-tools");
  return {
    symbology: {
      placement: (r.symbology?.placement as PanePlacement) || "closed",
      geometry: clampTabletPaneGeom(
        r.symbology?.geometry as FloatingPaneGeometry | undefined,
        d.symbology.geometry,
      ),
      actingLayerId: r.symbology?.actingLayerId ?? null,
    },
    "spatial-tools": {
      placement: (tools?.placement as PanePlacement) || "closed",
      geometry: clampTabletPaneGeom(
        tools?.geometry as FloatingPaneGeometry | undefined,
        d["spatial-tools"].geometry,
      ),
      geometryPlaced: tools?.geometryPlaced === true,
      actingLayerId: tools?.actingLayerId ?? null,
      lastRun: normalizeSpatialLastRun(tools?.lastRun),
      jobDraft: normalizeBasicAnalysisJobDraft(
        (tools as { jobDraft?: unknown } | undefined)?.jobDraft,
      ),
      activeToolId: normalizeToolboxActiveToolId(
        (tools as { activeToolId?: unknown } | undefined)?.activeToolId,
      ),
    },
  };
}

function normalizeToolboxActiveToolId(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  return TOOLBOX_RUNNABLE_IDS.some((id) => id === raw) ? raw : null;
}

function normalizeSpatialLastRun(
  raw: unknown,
): NonNullable<WorkspaceSnapshot["panes"]>["spatial-tools"]["lastRun"] {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const layers: {
    id: string;
    title: string;
    featureCount?: number;
    role?: string;
  }[] = [];
  if (Array.isArray(r.layers)) {
    for (const item of r.layers) {
      if (!item || typeof item !== "object") continue;
      const L = item as Record<string, unknown>;
      const id = String(L.id || "");
      if (!id) continue;
      layers.push({
        id,
        title: String(L.title || "Layer"),
        featureCount:
          typeof L.featureCount === "number" ? L.featureCount : undefined,
        role: typeof L.role === "string" ? L.role : undefined,
      });
    }
  }
  const stats =
    r.stats && typeof r.stats === "object"
      ? (r.stats as Record<string, number | string>)
      : undefined;
  if (!layers.length && !stats) return null;
  return {
    message: typeof r.message === "string" ? r.message : undefined,
    stats,
    layers: layers.length ? layers : undefined,
  };
}

function normalizeAttributeTables(raw: unknown): AttributeTableState[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((t, i) => {
    const r = t as Record<string, unknown>;
    return {
      id: String(r.id || nid("at")),
      projectLayerId: String(r.projectLayerId || ""),
      title: String(r.title || `Table ${i + 1}`),
      placement:
        r.placement === "tab"
          ? "tab"
          : r.placement === "overlay"
            ? "float" /* legacy overlay → popup */
            : "float",
      geometry: r.geometry as FloatingPaneGeometry | undefined,
      session: r.session as AttrTableSession | undefined,
      visibleFields: Array.isArray(r.visibleFields)
        ? (r.visibleFields as string[]).filter((x) => typeof x === "string")
        : undefined,
      mapBlockId:
        typeof r.mapBlockId === "string" && r.mapBlockId.trim()
          ? r.mapBlockId.trim()
          : undefined,
      cleanAi:
        r.cleanAi && typeof r.cleanAi === "object"
          ? normalizeSheetSession(r.cleanAi)
          : undefined,
    };
  });
}

function normalizeMapUi(raw: unknown): MapUiState {
  const empty = emptyMapUi();
  if (!raw || typeof raw !== "object") return empty;
  const r = raw as Partial<MapUiState>;
  const layerStylesIn =
    (r.layerStyles as MapUiState["layerStyles"]) || {};
  const layerStyles: MapUiState["layerStyles"] = {};
  for (const [id, st] of Object.entries(layerStylesIn)) {
    if (st && typeof st === "object") {
      layerStyles[id] = migrateLegacyDefaultLayerStyle(st as LayerStyleSpec);
    }
  }
  return {
    layerStyles,
    highlightedFeatureIndicesByLayer:
      (r.highlightedFeatureIndicesByLayer as MapUiState["highlightedFeatureIndicesByLayer"]) ||
      {},
    stackOrder: Array.isArray(r.stackOrder) ? (r.stackOrder as string[]) : [],
    blockVisibility: (r.blockVisibility as Record<string, boolean>) || {},
    blockOpacity: (r.blockOpacity as Record<string, number>) || {},
    showMapLabels: r.showMapLabels !== false,
    hideOutsideStudyArea: Boolean(r.hideOutsideStudyArea),
    showStudyAreaBoundary: r.showStudyAreaBoundary !== false,
    displayLodByLayer:
      (r.displayLodByLayer as MapUiState["displayLodByLayer"]) || {},
    layerMetadata: normalizeLayerMetadata(r.layerMetadata),
  };
}

function normalizeLayerMetadata(raw: unknown): MapUiState["layerMetadata"] {
  if (!raw || typeof raw !== "object") return {};
  const out: NonNullable<MapUiState["layerMetadata"]> = {};
  for (const [id, note] of Object.entries(raw as Record<string, unknown>)) {
    if (!id || !note || typeof note !== "object") continue;
    const n = note as LayerMetadataNote;
    const fieldDescriptions: Record<string, string> = {};
    if (n.fieldDescriptions && typeof n.fieldDescriptions === "object") {
      for (const [key, value] of Object.entries(n.fieldDescriptions)) {
        if (key && typeof value === "string") fieldDescriptions[key] = value;
      }
    }
    out[id] = {
      description: typeof n.description === "string" ? n.description : "",
      fieldDescriptions,
    };
  }
  return out;
}

function normalizeTabSplits(
  raw: unknown,
  legacy: unknown,
  tabs: WorkspaceTab[],
): TabSplitPair[] {
  const out: TabSplitPair[] = [];
  const seen = new Set<string>();
  const push = (pair: { leftId: string; rightId: string; ratio?: number; id?: string }) => {
    const leftId = String(pair.leftId || "");
    const rightId = String(pair.rightId || "");
    if (!leftId || !rightId || leftId === rightId) return;
    if (!tabs.some((t) => t.id === leftId) || !tabs.some((t) => t.id === rightId))
      return;
    if (seen.has(leftId) || seen.has(rightId)) return;
    seen.add(leftId);
    seen.add(rightId);
    out.push({
      id: String(pair.id || `split-${leftId}-${rightId}`),
      leftId,
      rightId,
      ratio: Math.min(0.75, Math.max(0.25, Number(pair.ratio) || 0.5)),
    });
  };

  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (item && typeof item === "object") {
        push(item as { leftId: string; rightId: string; ratio?: number; id?: string });
      }
    }
  }
  if (legacy && typeof legacy === "object") {
    push(legacy as { leftId: string; rightId: string; ratio?: number; id?: string });
  }
  return out;
}

/** Find the join pair that contains this tab, if any. */
export function findTabSplitPair(
  splits: TabSplitPair[] | undefined,
  tabId: string,
): TabSplitPair | null {
  return (splits || []).find(
    (p) => p.leftId === tabId || p.rightId === tabId,
  ) || null;
}

/** Strip items: lone tabs or a joined pair (left shown as anchor in tab order). */
export function buildTabStripItems(tabs: WorkspaceTab[], splits: TabSplitPair[]): Array<
  | { kind: "tab"; tab: WorkspaceTab }
  | { kind: "pair"; pair: TabSplitPair; left: WorkspaceTab; right: WorkspaceTab }
> {
  const covered = new Set<string>();
  for (const p of splits) {
    covered.add(p.leftId);
    covered.add(p.rightId);
  }
  const pairByLeft = new Map(splits.map((p) => [p.leftId, p]));
  const pairByRight = new Map(splits.map((p) => [p.rightId, p]));
  const items: Array<
    | { kind: "tab"; tab: WorkspaceTab }
    | { kind: "pair"; pair: TabSplitPair; left: WorkspaceTab; right: WorkspaceTab }
  > = [];
  const emittedPairs = new Set<string>();

  for (const tab of tabs) {
    const asLeft = pairByLeft.get(tab.id);
    if (asLeft && !emittedPairs.has(asLeft.id)) {
      const left = tabs.find((t) => t.id === asLeft.leftId);
      const right = tabs.find((t) => t.id === asLeft.rightId);
      if (left && right) {
        items.push({ kind: "pair", pair: asLeft, left, right });
        emittedPairs.add(asLeft.id);
      }
      continue;
    }
    const asRight = pairByRight.get(tab.id);
    if (asRight) {
      // Right member appears with the pair when we hit left (or if left already passed).
      if (!emittedPairs.has(asRight.id)) {
        const left = tabs.find((t) => t.id === asRight.leftId);
        const right = tabs.find((t) => t.id === asRight.rightId);
        if (left && right) {
          items.push({ kind: "pair", pair: asRight, left, right });
          emittedPairs.add(asRight.id);
        }
      }
      continue;
    }
    if (!covered.has(tab.id)) {
      items.push({ kind: "tab", tab });
    }
  }
  return items;
}

export type TabStripItemKey =
  | { kind: "tab"; id: string }
  | { kind: "pair"; id: string };

export function stripItemKey(
  item:
    | { kind: "tab"; tab: WorkspaceTab }
    | { kind: "pair"; pair: TabSplitPair },
): string {
  return item.kind === "pair" ? `pair:${item.pair.id}` : `tab:${item.tab.id}`;
}

export function parseStripItemKey(key: string): TabStripItemKey | null {
  if (key.startsWith("pair:")) return { kind: "pair", id: key.slice(5) };
  if (key.startsWith("tab:")) return { kind: "tab", id: key.slice(4) };
  return null;
}

/** Reorder tabs so strip items move as units (joined pairs stay together). */
export function reorderTabsByStripKey(
  tabs: WorkspaceTab[],
  splits: TabSplitPair[],
  fromKey: string,
  toKey: string,
  edge: "before" | "after",
): WorkspaceTab[] {
  if (fromKey === toKey) return tabs;
  const items = buildTabStripItems(tabs, splits);
  const fromIdx = items.findIndex((it) => stripItemKey(it) === fromKey);
  const toIdx = items.findIndex((it) => stripItemKey(it) === toKey);
  if (fromIdx < 0 || toIdx < 0) return tabs;

  const next = [...items];
  const [moved] = next.splice(fromIdx, 1);
  if (!moved) return tabs;
  let insertAt = next.findIndex((it) => stripItemKey(it) === toKey);
  if (insertAt < 0) return tabs;
  if (edge === "after") insertAt += 1;
  next.splice(insertAt, 0, moved);

  const orderIds: string[] = [];
  for (const it of next) {
    if (it.kind === "pair") {
      orderIds.push(it.left.id, it.right.id);
    } else {
      orderIds.push(it.tab.id);
    }
  }
  const byId = new Map(tabs.map((t) => [t.id, t]));
  const ordered: WorkspaceTab[] = [];
  for (const id of orderIds) {
    const t = byId.get(id);
    if (t) {
      ordered.push(t);
      byId.delete(id);
    }
  }
  // Preserve any tabs that somehow weren't in the strip
  for (const t of tabs) {
    if (byId.has(t.id)) ordered.push(t);
  }
  return ordered;
}

function optionalZoom(value: unknown): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
  return Math.min(24, Math.max(0, value));
}

function normalizeMapBlock(b: Record<string, unknown>, i: number): MapBlock {
  const overlayLayerIds = Array.isArray(b.overlayLayerIds)
    ? (b.overlayLayerIds as string[])
    : [];
  const stackRaw = Array.isArray(b.stack) ? (b.stack as Record<string, unknown>[]) : [];
  const stackSeen = new Set<string>();
  const stack: MapStackEntry[] = [];
  const stackSource =
    stackRaw.length > 0
      ? stackRaw.map((s) => {
          const minZoom = optionalZoom(s.minZoom);
          const maxZoom = optionalZoom(s.maxZoom);
          return {
            projectLayerId: String(s.projectLayerId || ""),
            visible: s.visible !== false,
            title: s.title ? String(s.title) : undefined,
            ...(minZoom != null ? { minZoom } : {}),
            ...(maxZoom != null ? { maxZoom } : {}),
          };
        })
      : overlayLayerIds.map((id) => ({ projectLayerId: id, visible: true }));
  for (const entry of stackSource) {
    if (!entry.projectLayerId || stackSeen.has(entry.projectLayerId)) continue;
    stackSeen.add(entry.projectLayerId);
    stack.push(entry);
  }
  const analysisPanel =
    b.kind === "analysis" ? normalizeAnalysisPanel(b.analysisPanel) : undefined;
  const resultId = analysisPanel?.resultLayerId || "";
  if (resultId && !stackSeen.has(resultId)) {
    stackSeen.add(resultId);
    stack.unshift({ projectLayerId: resultId, visible: true });
  }
  const layerStylesRaw =
    b.layerStyles && typeof b.layerStyles === "object"
      ? (b.layerStyles as Record<string, unknown>)
      : null;
  const layerStyles = layerStylesRaw
    ? (Object.fromEntries(
        Object.entries(layerStylesRaw)
          .filter(([, v]) => v && typeof v === "object")
          .map(([k, v]) => [
            k,
            migrateLegacyDefaultLayerStyle(v as LayerStyleSpec),
          ]),
      ) as MapBlock["layerStyles"])
    : undefined;
  const opacityRaw =
    b.blockOpacity && typeof b.blockOpacity === "object"
      ? (b.blockOpacity as Record<string, unknown>)
      : null;
  const blockOpacity = opacityRaw
    ? (Object.fromEntries(
        Object.entries(opacityRaw)
          .map(([k, v]) => [k, Number(v)] as const)
          .filter(([, v]) => Number.isFinite(v)),
      ) as Record<string, number>)
    : undefined;
  const renderRaw =
    b.rasterRender && typeof b.rasterRender === "object"
      ? (b.rasterRender as Record<string, unknown>)
      : null;
  const rasterRender = renderRaw
    ? (Object.fromEntries(
        Object.entries(renderRaw)
          .filter(([, v]) => v === "wide" || v === "close")
          .map(([k, v]) => [k, v === "wide" ? "wide" : "close"]),
      ) as Record<string, "close" | "wide">)
    : undefined;
  const rampRaw =
    b.rasterRamp && typeof b.rasterRamp === "object"
      ? (b.rasterRamp as Record<string, unknown>)
      : null;
  const rasterRamp = rampRaw
    ? (Object.fromEntries(
        Object.entries(rampRaw).filter(
          ([, v]) => v === "terrain" || v === "fuel-family",
        ),
      ) as Record<string, "terrain" | "fuel-family">)
    : undefined;
  const layerMarkers = normalizeLayerMarkersByLayer(b.layerMarkers);
  return {
    id: String(b.id || nid("mb")),
    type: "map",
    title: String(b.title || `Map ${i + 1}`),
    x: Number(b.x ?? 40 + i * 24),
    y: Number(b.y ?? 40 + i * 24),
    w: Number(b.w ?? 320),
    h: Number(b.h ?? 280),
    overlayLayerIds: stack
      .map((s) => s.projectLayerId)
      .filter((id): id is string => Boolean(id)),
    stack,
    basemap: normalizeBasemapId(
      typeof b.basemap === "string" ? b.basemap : null,
    ),
    useCarto: b.useCarto !== false,
    coordinateSystem: b.coordinateSystem === "wgs84" ? "wgs84" : "web_mercator",
    cursorFormat: b.cursorFormat === "analysis" ? "analysis" : "lnglat",
    // undefined = legacy (hydrate from mapUi once); {} = intentionally empty
    layerStyles: layerStylesRaw != null ? layerStyles || {} : undefined,
    blockOpacity: opacityRaw != null ? blockOpacity || {} : undefined,
    rasterRender:
      rasterRender && Object.keys(rasterRender).length ? rasterRender : undefined,
    rasterRamp:
      rasterRamp && Object.keys(rasterRamp).length ? rasterRamp : undefined,
    hideOutsideStudyArea:
      typeof b.hideOutsideStudyArea === "boolean"
        ? b.hideOutsideStudyArea
        : undefined,
    layerMarkers: layerMarkers && Object.keys(layerMarkers).length
      ? layerMarkers
      : undefined,
    role: b.role === "analysis" ? "analysis" : null,
    kind: b.kind === "analysis" ? "analysis" : undefined,
    analysisPanel,
    pointSizePreset: normalizeMapPointSizePreset(b.pointSizePreset),
  };
}

function normalizeAnalysisPanel(raw: unknown): AnalysisPanel | null {
  if (!raw || typeof raw !== "object") return null;
  const panel = raw as Record<string, unknown>;
  const run = normalizeAnalysisRun(panel.run) ?? {
    outcome: "empty" as const,
    innerCount: 0,
    boundaryCount: 0,
    matchedCount: null,
    matchedComplete: true,
    summary: "",
    detail: "",
  };
  return {
    tool: String(panel.tool || "analysis"),
    titleA: String(panel.titleA || "Input A"),
    titleB: String(panel.titleB || "Input B"),
    resultLayerId: String(panel.resultLayerId || ""),
    sourceALayerId:
      panel.sourceALayerId != null ? String(panel.sourceALayerId) : null,
    sourceBLayerId:
      panel.sourceBLayerId != null ? String(panel.sourceBLayerId) : null,
    completedAt:
      typeof panel.completedAt === "string" && panel.completedAt
        ? panel.completedAt
        : null,
    status:
      panel.status === "running" || panel.status === "error" || panel.status === "done"
        ? panel.status
        : undefined,
    run,
  };
}

function normalizeOther(b: Record<string, unknown>, i: number): PlaceholderBlock | null {
  const type = String(b.type || "");
  if (type === "table") {
    const snapshotRows = Array.isArray(b.snapshotRows)
      ? (b.snapshotRows as Record<string, unknown>[]).filter(
          (r) => r && typeof r === "object",
        )
      : undefined;
    const visibleFields = Array.isArray(b.visibleFields)
      ? (b.visibleFields as unknown[])
          .map((x) => String(x))
          .filter(Boolean)
      : undefined;
    const layout: TableLayout | undefined =
      b.layout === "property" || b.layout === "grid"
        ? b.layout
        : undefined;
    const propertyOrientation: TablePropertyOrientation | undefined =
      b.propertyOrientation === "horizontal"
        ? "horizontal"
        : b.propertyOrientation === "vertical"
          ? "vertical"
          : undefined;
    return {
      id: String(b.id || nid("tb")),
      type: "table",
      title: String(b.title || "Attribute table"),
      projectLayerId: String(b.projectLayerId || ""),
      z: typeof b.z === "number" ? b.z : undefined,
      x: Number(b.x ?? 60 + i * 20),
      y: Number(b.y ?? 60 + i * 20),
      w: Number(b.w ?? 360),
      h: Number(b.h ?? 240),
      sharedForStorymaps: Boolean(b.sharedForStorymaps) || undefined,
      ...(visibleFields?.length ? { visibleFields } : {}),
      ...(snapshotRows?.length ? { snapshotRows } : {}),
      ...(b.selectionCriteria && typeof b.selectionCriteria === "object"
        ? {
            selectionCriteria:
              b.selectionCriteria as TableRowSelectionCriteria,
          }
        : {}),
      ...(layout ? { layout } : {}),
      ...(propertyOrientation ? { propertyOrientation } : {}),
    };
  }
  if (type === "chart") {
    const chartType = normalizeChartType(b.chartType);
    const field = String(b.field || b.categoryField || "");
    const valueField = String(b.valueField || "");
    const chartConfig =
      (b.chartConfig as ChartConfig) ||
      defaultChartConfig(chartType, {
        xField: field,
        valueField: valueField || field,
      });
    const snapshotRows = Array.isArray(b.snapshotRows)
      ? (b.snapshotRows as Record<string, unknown>[]).filter(
          (r) => r && typeof r === "object",
        )
      : undefined;
    return {
      id: String(b.id || nid("cb")),
      type: "chart",
      title: String(b.title || "Chart"),
      projectLayerId: String(b.projectLayerId || ""),
      field,
      categoryField: String(b.categoryField || field),
      valueField: valueField || undefined,
      chartType,
      chartConfig,
      style: {
        ...getStyleDefaults(),
        ...((b.style as ChartStyle) || {}),
      },
      z: typeof b.z === "number" ? b.z : undefined,
      x: Number(b.x ?? 80 + i * 20),
      y: Number(b.y ?? 80 + i * 20),
      w: Number(b.w ?? 300),
      h: Number(b.h ?? 220),
      ...(snapshotRows?.length ? { snapshotRows } : {}),
    };
  }
  if (type === "snapshot") {
    // Legacy board "Saved view" cards — dropped; use savedMapViews instead.
    return null;
  }
  if (type === "note") {
    return {
      id: String(b.id || nid("nb")),
      type: "note",
      text: String(b.text || ""),
      x: Number(b.x ?? 120 + i * 16),
      y: Number(b.y ?? 120 + i * 16),
      w: Number(b.w ?? 180),
      h: Number(b.h ?? 120),
      color: String(b.color || "#fef3c7"),
    };
  }
  if (type === "figure") {
    const derive = (b.figureDerive || {}) as FigureDerive;
    return {
      id: String(b.id || nid("fb")),
      type: "figure",
      title: String(b.title || "Figure"),
      projectLayerId: String(b.projectLayerId || derive.projectLayerId || ""),
      label: b.label != null ? String(b.label) : undefined,
      figureDerive: {
        kind: (derive.kind as FigureDerive["kind"]) || "aggregate",
        projectLayerId: String(
          derive.projectLayerId || b.projectLayerId || "",
        ),
        valueField: derive.valueField ? String(derive.valueField) : undefined,
        displayField:
          derive.displayField != null ? String(derive.displayField) : null,
        which: derive.which === "min" ? "min" : derive.which === "max" ? "max" : undefined,
        condition: derive.condition,
        aggregation: derive.aggregation,
        excludeValues: Array.isArray(derive.excludeValues)
          ? derive.excludeValues.filter((n) => Number.isFinite(n))
          : undefined,
        excludeBlank: Boolean(derive.excludeBlank) || undefined,
      },
      z: typeof b.z === "number" ? b.z : undefined,
      x: Number(b.x ?? 100 + i * 20),
      y: Number(b.y ?? 100 + i * 20),
      w: Number(b.w ?? 220),
      h: Number(b.h ?? 140),
      sharedForStorymaps: Boolean(b.sharedForStorymaps) || undefined,
    };
  }
  if (type === "analysis-results") {
    const statsRaw = (b.stats || {}) as Record<string, unknown>;
    return {
      id: String(b.id || nid("ar")),
      type: "analysis-results",
      title: String(b.title || "Overlap Analysis Results"),
      tool: String(b.tool || "match_within_distance"),
      mapBlockId: b.mapBlockId != null ? String(b.mapBlockId) : null,
      titleA: String(b.titleA || "Layer A"),
      titleB: String(b.titleB || "Layer B"),
      sourceALayerId:
        b.sourceALayerId != null ? String(b.sourceALayerId) : null,
      sourceBLayerId:
        b.sourceBLayerId != null ? String(b.sourceBLayerId) : null,
      matchedLayerId: String(b.matchedLayerId || ""),
      onlyALayerId: String(b.onlyALayerId || ""),
      onlyBLayerId: String(b.onlyBLayerId || ""),
      distanceM: Number(b.distanceM ?? 0),
      distanceUnits:
        b.distanceUnits != null ? String(b.distanceUnits) : null,
      run: normalizeAnalysisRun(b.run),
      stats: {
        matched: Number(statsRaw.matched ?? 0),
        only_a: Number(statsRaw.only_a ?? 0),
        only_b: Number(statsRaw.only_b ?? 0),
        needs_review: Number(statsRaw.needs_review ?? 0),
      },
      z: typeof b.z === "number" ? b.z : undefined,
      x: Number(b.x ?? 420 + i * 20),
      y: Number(b.y ?? 48 + i * 20),
      w: Number(b.w ?? 168),
      h: Number(b.h ?? 200),
    };
  }
  return null;
}

export function activeTab(snap: WorkspaceSnapshot): WorkspaceTab {
  return snap.tabs.find((t) => t.id === snap.activeTabId) || snap.tabs[0];
}

export function findMapBlock(
  snap: WorkspaceSnapshot,
  mapBlockId: string | null | undefined,
): MapBlock | null {
  const id = String(mapBlockId || "").trim();
  if (!id) return null;
  for (const tab of snap.tabs || []) {
    const block = (tab.mapBlocks || []).find((m) => m.id === id);
    if (block) return block;
  }
  return null;
}

export function createMapBlock(
  existing: number,
  title?: string,
  pos?: { x: number; y: number },
  opts?: { role?: MapBlock["role"]; basemap?: string | null },
): MapBlock {
  const o = boardContentOrigin();
  const label = (title || "").trim() || `Map ${existing + 1}`;
  return {
    id: nid("mb"),
    type: "map",
    title: label,
    x: pos?.x ?? o.mapX + existing * 28,
    y: pos?.y ?? o.mapY + existing * 28,
    w: o.mapW,
    h: o.mapH,
    overlayLayerIds: [],
    stack: [],
    basemap: normalizeBasemapId(opts?.basemap),
    useCarto: true,
    coordinateSystem: "web_mercator",
    layerStyles: {},
    blockOpacity: {},
    role: opts?.role ?? null,
    pointSizePreset: DEFAULT_MAP_POINT_SIZE_PRESET,
  };
}

export function createMapBlockForSnapshot(
  snap: Pick<WorkspaceSnapshot, "defaultBasemap">,
  existing: number,
  title?: string,
  pos?: { x: number; y: number },
  opts?: { role?: MapBlock["role"] },
): MapBlock {
  return createMapBlock(existing, title, pos, {
    ...opts,
    basemap: snap.defaultBasemap,
  });
}

export function createNoteBlock(x = 160, y = 160): NoteBlock {
  return {
    id: nid("nb"),
    type: "note",
    text: "Sticky note",
    x,
    y,
    w: 180,
    h: 120,
    color: "#fef3c7",
  };
}

export function createFigureBlock(
  projectLayerId: string,
  title: string,
  figureDerive: FigureDerive,
  index = 0,
  pos?: { x: number; y: number },
  opts?: { label?: string },
): FigureBlock {
  return {
    id: nid("fb"),
    type: "figure",
    title: `Figure · ${title}`,
    projectLayerId,
    label: opts?.label,
    figureDerive: {
      ...figureDerive,
      projectLayerId: figureDerive.projectLayerId || projectLayerId,
    },
    x: pos?.x ?? 420 + index * 24,
    y: pos?.y ?? 280 + index * 24,
    w: 220,
    h: 140,
  };
}

/** CSS z-index for a board card — persistent `z` plus a selection boost. */
export function boardCardZIndex(
  z: number | undefined,
  raised?: boolean,
): number {
  return (z ?? 0) + (raised ? 10_000 : 0);
}

export function createTableBlock(
  projectLayerId: string,
  title: string,
  index = 0,
  pos?: { x: number; y: number },
  opts?: {
    visibleFields?: string[];
    snapshotRows?: Record<string, unknown>[];
    selectionCriteria?: TableRowSelectionCriteria;
    layout?: TableLayout;
    propertyOrientation?: TablePropertyOrientation;
  },
): TableBlock {
  const isSlice = Boolean(opts?.snapshotRows?.length);
  const layout: TableLayout = opts?.layout || "grid";
  const orientation: TablePropertyOrientation =
    opts?.propertyOrientation || "vertical";
  const isProperty = layout === "property";
  const fields =
    opts?.visibleFields?.length
      ? opts.visibleFields
      : isSlice
        ? Object.keys(opts!.snapshotRows![0] || {}).filter(
            (k) => !k.startsWith("__"),
          )
        : [];
  const colCount = fields.length || 4;
  const rowCount = opts?.snapshotRows?.length || 0;

  let w: number;
  let h: number;
  if (isProperty && orientation === "vertical") {
    // Two columns: Field | Value — tall enough for the attribute list.
    w = Math.min(520, Math.max(280, 300));
    h = Math.min(560, Math.max(160, 36 + colCount * 24 + 12));
  } else if (isSlice) {
    w = Math.min(2200, Math.max(480, 40 + colCount * 108));
    h = Math.min(200, 34 + 20 + Math.max(1, rowCount) * 22 + 10);
  } else {
    w = 380;
    h = 260;
  }

  const n = rowCount;
  return {
    id: nid("tb"),
    type: "table",
    title: isProperty
      ? `Feature · ${title}`
      : isSlice
        ? n === 1
          ? `Row · ${title}`
          : `Rows (${n}) · ${title}`
        : `Table · ${title}`,
    projectLayerId,
    x: pos?.x ?? 380 + index * 24,
    y: pos?.y ?? 48 + index * 24,
    w,
    h,
    ...(isProperty ? { layout: "property" as const } : {}),
    ...(isProperty ? { propertyOrientation: orientation } : {}),
    ...(fields.length ? { visibleFields: fields } : {}),
    ...(opts?.snapshotRows?.length
      ? { snapshotRows: opts.snapshotRows }
      : {}),
    ...(opts?.selectionCriteria
      ? { selectionCriteria: opts.selectionCriteria }
      : {}),
  };
}

function normalizeAnalysisRun(raw: unknown): AnalysisRunRecord | null {
  if (!raw || typeof raw !== "object") return null;
  const run = raw as Record<string, unknown>;
  const outcome =
    run.outcome === "layer" || run.outcome === "summary" ? run.outcome : "empty";
  const matched = run.matchedCount;
  return {
    outcome,
    innerCount: Number(run.innerCount ?? 0) || 0,
    boundaryCount: Number(run.boundaryCount ?? 0) || 0,
    matchedCount:
      typeof matched === "number" && Number.isFinite(matched) ? matched : null,
    matchedComplete: run.matchedComplete !== false,
    summary: String(run.summary || ""),
    detail: String(run.detail || ""),
    resultLabel: run.resultLabel != null ? String(run.resultLabel) : undefined,
  };
}

export function createAnalysisResultsBlock(
  input: Omit<
    AnalysisResultsBlock,
    "id" | "type" | "x" | "y" | "w" | "h" | "z"
  > & { pos?: { x: number; y: number } },
): AnalysisResultsBlock {
  return {
    id: nid("ar"),
    type: "analysis-results",
    title: input.title || "Overlap Analysis Results",
    tool: input.tool || "match_within_distance",
    mapBlockId: input.mapBlockId ?? null,
    titleA: input.titleA,
    titleB: input.titleB,
    sourceALayerId: input.sourceALayerId ?? null,
    sourceBLayerId: input.sourceBLayerId ?? null,
    matchedLayerId: input.matchedLayerId,
    onlyALayerId: input.onlyALayerId,
    onlyBLayerId: input.onlyBLayerId,
    distanceM: input.distanceM,
    distanceUnits: input.distanceUnits ?? null,
    run: input.run ?? null,
    stats: { ...input.stats },
    x: input.pos?.x ?? 420,
    y: input.pos?.y ?? 48,
    w: input.run ? 208 : 168,
    h: input.run ? 228 : 200,
  };
}

/** Board table from a single map feature (Field | Value by default). */
export function createFeaturePropertyTableBlock(
  projectLayerId: string,
  title: string,
  properties: Record<string, unknown>,
  index = 0,
  pos?: { x: number; y: number },
): TableBlock {
  const row: Record<string, unknown> = {};
  const rawFields: string[] = [];
  for (const [k, v] of Object.entries(properties || {})) {
    if (k.startsWith("__")) continue;
    rawFields.push(k);
    row[k] = v;
  }
  const fields = rankFieldsForDisplay(rawFields, { rows: [row] });
  return createTableBlock(projectLayerId, title, index, pos, {
    layout: "property",
    propertyOrientation: "vertical",
    visibleFields: fields,
    snapshotRows: [row],
  });
}

export function createChartBlock(
  projectLayerId: string,
  title: string,
  field: string,
  index = 0,
  pos?: { x: number; y: number },
  opts?: {
    chartType?: ChartType;
    valueField?: string;
    chartConfig?: ChartConfig;
    style?: ChartStyle;
    /** Display label for the primary field (alias). */
    fieldLabel?: string;
    snapshotRows?: Record<string, unknown>[];
  },
): ChartBlock {
  const chartType = opts?.chartType || "bar";
  const valueField =
    opts?.valueField ||
    (chartType === "scatter" || chartType === "histogram"
      ? undefined
      : field);
  const chartConfig =
    opts?.chartConfig ||
    defaultChartConfig(chartType, {
      xField: field,
      valueField,
    });
  const size =
    chartType === "pie" ? { w: 580, h: 320 } : { w: 440, h: 240 };
  const axisLabel = opts?.fieldLabel?.trim() || field;
  const yLabel =
    chartType === "histogram"
      ? "Count"
      : valueField && valueField !== field
        ? valueField
        : "";
  return {
    id: nid("cb"),
    type: "chart",
    title: title,
    projectLayerId,
    field,
    categoryField: field,
    valueField,
    chartType,
    chartConfig,
    style: {
      ...getStyleDefaults(),
      title,
      xAxisTitle: axisLabel,
      yAxisTitle: yLabel,
      ...(chartType === "pie" ? { legendPosition: "right" as const } : {}),
      ...(opts?.style || {}),
    },
    x: pos?.x ?? 400 + index * 24,
    y: pos?.y ?? 320 + index * 24,
    w: size.w,
    h: size.h,
    ...(opts?.snapshotRows?.length ? { snapshotRows: opts.snapshotRows } : {}),
  };
}

export const DIM_CHIP: Record<string, string> = {
  energy: "bg-amber-100 text-amber-800 border-amber-200",
  land: "bg-emerald-100 text-emerald-800 border-emerald-200",
  environment: "bg-lime-100 text-lime-800 border-lime-200",
  development: "bg-sky-100 text-sky-800 border-sky-200",
  economics: "bg-violet-100 text-violet-800 border-violet-200",
};

export { nid };
