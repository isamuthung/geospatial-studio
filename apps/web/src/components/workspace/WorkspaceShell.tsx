"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent as ReactDragEvent,
  type PointerEvent as ReactPointerEvent,
  type CSSProperties,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import {
  ChevronDown,
  ChevronUp,
  Columns2,
  GitBranch,
  LayoutTemplate,
  Map as MapIcon,
  Maximize2,
  Minimize2,
  Plus,
  Scan,
  BookMarked,
  Package,
  MessagesSquare,
  Sheet,
  Blocks,
  Puzzle,
  FileUp,
  X,
  Copy,
  Trash2,
} from "lucide-react";

import { BlockActionsMenu } from "@/components/workspace/BlockActionsMenu";
import { MapGroupCard } from "@/components/workspace/MapGroupCard";
import { MapPublishDialog } from "@/components/publish/MapPublishDialog";
import { exportWorkspaceMapImage } from "@/lib/export-map-file";
import { registerServerExportArtifact } from "@/lib/export-library";
import { projectGroupId } from "@/lib/published-map-nav";
import {
  SourceInspectPopup,
  type PublicInspect,
} from "@/components/onboarding/SourceInspectPopup";
import {
  AddLayerPicker,
  type AddLayerPick,
} from "@/components/workspace/AddLayerPicker";
import { BoardOffscreenCues } from "@/components/workspace/BoardOffscreenCues";
import { AnalysisBlockSide } from "@/components/workspace/AnalysisBlockSide";
import { MATCH_ANALYSIS_COLORS } from "@/components/workspace/AnalysisResultsCard";
import {
  boardSelectionUnits,
  expandCoupleIds,
  mapHasCoupleAttachment,
  measureCoupleShell,
  primaryAttachmentIdByMap,
} from "@/lib/board-block-attachments";
import { MapFeatureDetailPane } from "@/components/map/MapFeatureDetailPane";
import { parseCardTemplate } from "@/lib/feature-card-template";
import type { AttributeTablePanelHandle } from "@/components/workspace/AttributeTablePanel";
import {
  featureCenterFromGeoJson,
  TABLE_DYNAMIC_ZOOM,
  type MapFeatureDetailSelection,
  type TableMapZoomMode,
} from "@/lib/map-table-focus";
import {
  ChartBlockCard,
  FigureBlockCard,
  NoteBlockCard,
  TableBlockCard,
} from "@/components/workspace/BoardExtraBlocks";
import { ContentsPanel } from "@/components/workspace/ContentsPanel";
import {
  ToolboxIcon,
  CheckTiny,
  FloatBtn,
  GearIcon,
  GridIcon,
  HeaderChromeBtn,
  HomeIcon,
  IconBtn,
  MapChromeBtn,
  PlusIcon,
  SplitEqualIcon,
  UndoIcon,
} from "@/components/workspace/WorkspaceChromeButtons";
import { useTabStripAddPin } from "@/lib/use-tab-strip-add-pin";
import { LayerBlockCard } from "@/components/workspace/LayerBlockCard";
import { MapPlaceSearch } from "@/components/workspace/MapPlaceSearch";
import { RenameLayerDialog } from "@/components/workspace/RenameLayerDialog";
import {
  DEFAULT_DERIVE_GEOM,
  DeriveLayerPane,
  type DeriveLayerSession,
} from "@/components/workspace/DeriveLayerPane";
import {
  DEFAULT_MARKERS_GEOM,
  emptyMarkersConfig,
  LayerMarkersPane,
  type LayerMarkersSession,
} from "@/components/workspace/LayerMarkersPane";
import {
  DEFAULT_QUICK_ANALYSIS_GEOM,
  RASTER_QUICK_ANALYSIS_GEOM,
  QuickAnalysisPane,
  type QuickAnalysisSession,
} from "@/components/workspace/QuickAnalysisPane";
import { WorkspaceMapView,
  type MapOverlay,
  type WorkspaceMapHandle,
} from "@/components/workspace/WorkspaceMapView";
import { FloatingPaneHost } from "@/components/workspace/FloatingPaneWindow";
import { WorkspaceSpatialChrome } from "@/components/workspace/WorkspaceSpatialChrome";
import {
  DesignWorkspaceTab,
} from "@/components/workspace/design/DesignWorkspaceTab";
import { NewDesignDialog } from "@/components/workspace/design/NewDesignDialog";
import { DesignConfirmDialog } from "@/components/workspace/design/DesignConfirmDialog";
import { UploadDialog } from "@/components/workspace/UploadDialog";
import { UploadWorkspaceTab } from "@/components/workspace/UploadWorkspaceTab";
import { DocsAiWorkspaceTab } from "@/components/workspace/docs-ai/DocsAiWorkspaceTab";
import { clearDocsAiBundleReaderScroll } from "@/components/workspace/docs-ai/DocsAiBundleReader";
import { CitationsWorkspaceTab } from "@/components/workspace/design/CitationsWorkspaceTab";
import { SearchAiWorkspaceTab } from "@/components/workspace/search-ai/SearchAiWorkspaceTab";
import { researchEnabled } from "@/lib/features";
import { ResearchAiWorkspaceTab } from "@/components/workspace/research-ai/ResearchAiWorkspaceTab";
import { BundlesLibraryView, huntSessionOverlay } from "@/components/workspace/bundles/BundlesLibraryView";
import { SheetWorkspaceTab } from "@/components/workspace/sheets/SheetWorkspaceTab";
import { ProjectFormatProvider } from "@/components/workspace/ProjectFormatContext";
import { ProjectSettingsModal } from "@/components/workspace/ProjectSettingsModal";
import { ServiceNoticeMark, ServicesPane } from "@/components/workspace/services/ServicesPane";
import { PluginsPane } from "@/components/workspace/plugins/PluginsPane";
import { usePluginsEnabled } from "@/lib/use-plugins-enabled";
import {
  sheetDisplayTitle,
  SHEET_DEFAULT_TITLE,
  SHEET_SHEET_CAP,
  SHEET_TRANSFER_NEW_TAB,
  sheetSessionFromAnalysisResults,
  duplicateSheet,
  transferSheetBetweenWorkbooks,
  transferSheetToNewWorkbook,
  alignSheetToLayer,
  bindSheetOutputLayer,
  sheetInspectSessionFromLayer,
  sheetSessionLinksToLayer,
  commitSheetActiveSheet,
  orderedSheetOutputFields,
  applyDerivedSheetLayout,
  derivedSheetColumns,
  sheetAttributeColumnsByLayer,
  ensureSheetLayerSheet,
  addSheetStaticMeasureColumn,
  isMatchLinkedSheet,
  sheetActiveSheetReviewsAnalysis,
  projectLayerIsSheetsAiDerived,
  renameSheetsLinkedToLayer,
  switchSheet,
  type DerivedSheetColumn,
  type SheetSession,
} from "@/lib/sheet-document";
import {
  fetchMeasuredFeatures,
  formatMeasureValue,
  geometryMeasureColumnLabel,
  isAreaDisplayUnit,
  isLengthDisplayUnit,
  measuredFeatureValue,
  type MeasuredFeature,
  type MeasureNumberFormat,
  type SheetGeometryMeasure,
} from "@/lib/toolbox/measure";
import {
  SHEET_PREVIEW_LAYER_ID,
  buildSheetPreviewRows,
  sheetEditValuesFocusIndex,
  sheetSessionOwnsMapLayer,
  inferSheetSourceFieldsFromGeojson,
  materializeSheetFeatureCollection,
  sheetChartFormulaPlan,
  sheetDeriveCopyComputed,
  sheetFormulaComputeFields,
  type SheetPreviewRow,
} from "@/lib/sheet-materialize";
import {
  getSheetRowsCache,
  sheetRowsCacheKey,
  setSheetRowsCache,
} from "@/lib/sheet-preview-cache";
import {
  analysisBlockTitle,
  analysisKindLabel,
  analysisRunPercent,
  type AnalysisRunPayload,
} from "@/lib/analysis-run";
import { SHEET_ROW_PAGE } from "@/lib/sheet-viewport";
import type { FeatureCollection, Geometry } from "geojson";
import {
  emptySearchAiSession,
} from "@/lib/search-ai";
import {
  normalizeResearchAiSession,
  getActiveResearchChat,
  isBlankResearchAiChat,
  addResearchAiChat,
  patchActiveResearchChat,
  emptyResearchAiChat,
} from "@/lib/research-ai";
import {
  linkedResearchChatTitles,
  purgeFolderTreeFromSnapshot,
  purgeResearchAiChatFromSnapshot,
  researchChatFolderLinks,
} from "@/lib/research-folder-purge";
import { designTabRootFolder, ensureUnsortedLibraryFolder } from "@/lib/library-folders";
import {
  saveProjectUpload,
  detectUploadKind,
  type ProjectUploadEntry,
} from "@/lib/project-uploads";
import {
  docsAiSessionFromLibraryEntries,
  emptyDocsAiSession,
  findDocsAiLibraryEntry,
  focusLibraryEntryInSession,
  citationFieldsFromLibraryEntry,
  looksLikePdfUrl,
  mergeDocsAiLibrary,
  mergeDocsAiLibraryIntoFolder,
  libraryEntryFromProjectUpload,
  DOCS_AI_TAB_TITLE,
} from "@/lib/docs-ai";
import type { DocsAiLibraryEntry, DocsAiSession, DocsAiSource } from "@/lib/docs-ai";
import {
  WorkflowWorkspaceController,
  addVariableToWorkflow,
  createWorkflowFromDesign,
  persistWorkflowToLibrary,
  saveDesignAsStaticTemplate,
} from "@/components/workspace/workflow/WorkflowWorkspaceController";
import { snapshotMapTabConditions } from "@/lib/workflow";
import { snapshotWorkflowRecipe } from "@/lib/workflow-recipe";
import type { WorkflowPreviewSession } from "@/lib/workflow-prepare";
import { patchRowInstanceLayout } from "@/lib/workflow-prepare";
import { effectiveLayoutDoc } from "@/lib/workflow-instance";
import type { WorkflowRunStatePayload } from "@/lib/workflow-run";
import {
  resolvedDocsPageSize,
} from "@/lib/project-format";
import { readApiDetail } from "@/lib/api-detail";
import { titleCaseWords } from "@/lib/title-case";
import {
  activeDesignBlocks,
  activeDesignSlide,
  createAssetEmbedBlock,
  createMapEmbedBlock,
  createTextBlock,
  designFormatLabel,
  patchActiveBlocks,
  type CitationStyleId,
  type DesignCitation,
  type DesignDocument,
  type DesignFormat,
  type DesignPageSizeId,
} from "@/lib/design-document";
import {
  citationContainerName,
  createCitation,
  defaultCitationStyleForFormat,
  dispatchOpenCitations,
  splitTitleAndSite,
} from "@/lib/design-citations";
import { applyCitationStyleToStorymap } from "@/lib/storymap-document";
import { workspaceSheetColumnsByLayer } from "@/lib/storymap-csv-chip";
import {
  figureAggregationFromMeasure,
  figureDeriveFromStats,
  formatFigureAggregationLabel,
} from "@/lib/design-figure";
import { designTabFromStaticTemplate } from "@/lib/design-template-scrub";
import { frameLayerSourceLine } from "@/lib/design-frame-source";
import {  correlationChartTitle,
  correlationFieldPair,
  correlationFieldLabel,
  defaultChartConfig,
  getStyleDefaults,
  normalizeChartType,
  type ChartType,
} from "@/lib/chart-model";
import type { CorrelationActionPayload } from "@/components/map/SymbologyPanel";
import {
  BivariateMapLegend,
  ClassListMapLegend,
} from "@/components/map/BivariateMapLegend";
import {
  buildMapLegendEntry,
  buildRasterMapLegendEntry,
} from "@/lib/map-legend";
import {
  BOARD_WORLD,
  BOARD_BLOCK_SELECTED,
  boardContentOrigin,
  boardExtentForBlocks,
  boardTransform,
  boardIsUnframed,
  centerBoardOnWorldPoint,
  frameBoardOnBlock,
  clampBoard,
  collectTabBlockRects,
  collectOccupiedRects,
  offscreenBlockCues,
  openingBoardZoom,
  layerBlockPositionUnderMap,
  placeFreshBlock,
  mapCardObstacleHeight,
  placeEjectedLayer,
  placeUnderMap,
  placeNearBlocks,
  resolveSolidDragPosition,
  stepZoomLevel,
  zoomAtPoint,
  type BoardViewport,
} from "@/lib/board-viewport";
import { emptyCondition, conditionKey, countMatching, inferFieldsFromGeoJson, applyLayerCondition, usableRules, type FeatureCollection as LayerFilterFeatureCollection } from "@/lib/layer-filter";
import { humanLayerMessage, rasterClipIsEmpty } from "@/lib/layer-lifecycle";
import {
  markerPointsForRule,
} from "@/lib/layer-markers";
import type { LayerMarkersConfig } from "@/lib/layer-markers";
import { invalidateDerivedMaterialize } from "@/lib/materialize-derived";
import {
  isNativeUndoField,
  isWorkspaceUndoChord,
  matchDeleteSelection,
} from "@/lib/workspace-keybinds";
import {
  extentFeatureCollection,
  isImageProjectLayer,
  isRasterProjectLayer,
  isViewportTileLayer,
  rasterLayerTileTemplate,
  vectorLayerTileTemplate,
  type Project,
  type ProjectLayer,
} from "@/lib/projects";
import {
  isFactoryLayerFill,
  fetchViewportIdentify,
  polygonFeatureZoom,
  viewportPaint,
  VIEWPORT_OVERVIEW_MIN_ZOOM,
  viewportTileMinZoom,
  boundsFromExtents,
  footprintForLayer,
  interleaveTileUrls,
  randomViewportTileStyle,
  sampleCoverageTiles,
  viewportTileStyle,
  warmSimplifiedTiles,
  tileAttributeQuery,
} from "@/lib/viewport-tiles";
import {
  isTransientMapLoadError,
  MAP_DATA_UNAVAILABLE,
} from "@/lib/api-connection-error";
import { fieldLabel } from "@/lib/field-labels";
import {
  applyTurnIntoMap,
  stageLayersOnMap,
  unstageLayersFromMap,
  attachProjectLayerToMapBlock,
  clipLayersApi,
  refreshLiveLayerApi,
  clippedLayersReady,
  cloneLayerStylesBag,
  ensurePerMapLayerStyles,
  fetchLayerGeojson,
  fetchLayerGeojsonResilient,
  deleteMapBlockFromSnapshot,
  forgetProjectLayerInSnapshot,
  isDerivedAnalysisLayer,
  layerIdsDerivedFrom,
  layerSurvivesOrphanPrune,
  mergeProjectLayers,
  resolveActiveMapBlock,
  selectedMapBlocks,
  resolveBoardAssetTab,
  resolveMapBlockForLayer,
  resolveMapBlockOpacity,
  resolveLayerOpacity,
  resolveMapLayerStyles,
  resolveMapLayerStylesWithOpacity,
  stackFromMap,
  workspaceLayerTitles,
  projectLayerIdsOnMapStacks,
  projectLayerIdsOnAllMapStacks,
  projectLayerIdsInWorkspace,
  pruneMissingLayerCards,
  isFloatingLayerAttachedToMap,
  summarizeClipResult,
  writeLayerOpacity,
  writeMapLayerStyle,
  writeMapLayerStyleSynced,
  writeSimplePointRadiusOnMap,
  bakeFactoryPointRadiiFromPresets,
} from "@/lib/workspace-actions";
import {
  circleStyleForPointSize,
  coerceStyleForPointFeatures,
  isSimplePointStyle,
  layerCollectionLooksLikePoints,
  mapPointRadius,
  mapPointSizePresetFromStyles,
  normalizeMapPointSizePreset,
  overlayLooksLikePoints,
  styleUsesAttributeRadius,
  type MapPointSizePreset,
} from "@/lib/map-point-size";
import { isDrawnBoundaryType, drawnBoundaryReasonLabel } from "@/lib/study-area-shapes";
import {
  applyOpacityToStyle,
  defaultLayerStyle,
  defaultSimpleForGeometry,
  inferGeometryKind,
  migrateLegacyDefaultLayerStyle,
  isPointLayerKind,
  styleGeometryFromLayerKind,
  type LayerStyleSpec,
} from "@/lib/symbology-schema";

const STUDY_AREA_LAYER_ID = "__study_area__";
import {
  activeTab,
  boardCardZIndex,
  buildTabStripItems,
  closeDockedPaneTab,
  createChartBlock,
  createFigureBlock,
  createAnalysisResultsBlock,
  createMapBlock,
  createMapBlockForSnapshot,
  createTableBlock,
  createFeaturePropertyTableBlock,
  emptyMapTab,
  emptyDesignTab,
  emptyUploadTab,
  emptyDocsAiTab,
  emptyCitationsTab,
  emptySearchAiTab,
  emptyResearchAiTab,
  emptySheetTab,
  ensureDockedPaneTab,
  findTabSplitPair,
  normalizeSnapshot,
  withEphemeralPanesClosed,
  defaultPanes,
  defaultSpatialToolsGeometry,
  reorderTabsByStripKey,
  stripItemKey,
  listProjectMapBlockTargets,
  projectBlockTitles,
  projectMapBlockTitles,
  uniqueMapBlockTitle,
  uniqueWorkspaceBlockTitle,
  findMapBlock,
  uniqueWorkspaceTabTitle,
  untitledWorkspaceTabTitle,
  workspaceTabTitles,
  applyDesignLibraryFolders,
  type LayerBlock,
  type MapBlock,
  type ChartBlock,
  type FigureBlock,
  type AnalysisResultsBlock,
  type PlaceholderBlock,
  type AttributeTableState,
  type TabSplitPair,
  isBoardBlockVisible,
  contentsVisibleMapBlocks,
  allWorkspaceMapBlocks,
  type WorkspaceSnapshot,
} from "@/lib/workspace-board";
import { boundsFromGeoJson } from "@/lib/design-map-camera";
import { mapUsesCarto } from "@/lib/map-block-settings";
import {
  persistWorkspaceView,
  syncWorkspaceTabUrl,
} from "@/lib/workspace-view-prefs";
import {
  applyRemoteCollaborativeSnapshot,
} from "@/lib/workspace-collab-merge";
import { revertLocalWorkspaceEdit } from "@/lib/workspace-collab-undo";

type SaveState = "idle" | "dirty" | "saving" | "saved" | "error";

type Props = {
  project: Project;
  initialSnapshot: WorkspaceSnapshot;
  /** URL ?tab= / ?designTab= or this user's last tab — not the shared snapshot. */
  initialDesignTabId?: string | null;
  /** Home → Exports Presentations: start slideshow on the Design tab. */
  initialPresent?: boolean;
  /** Home → Design Edit: open that tab full-view (no map). */
  initialBoardFull?: boolean;
  /** Home Download: start a file export after the tab mounts. */
  initialExport?: "pdf" | "png" | "jpeg" | null;
  /** Home / Group Visuals: open this Sheets Visualize draft. */
  initialVisualId?: string | null;
  /** Optional Home → Templates apply (?applyTemplate=). */
  initialApplyTemplateId?: string | null;
  /**
   * When true, block autosave. Kept for the rare explicit Continue path; hydrate
   * no longer sets this for off-board project layers (see snapshotLooksSparse).
   */
  persistBlocked?: boolean;
  initialWorkspaceUpdatedAt?: string | null;
};

type FocusSide = "map" | "board";
type ViewMode = "split" | "map-full" | "board-full";

/** Open in Sheets after Basic Analysis — fullscreen unless Behavior is off. */
function analysisSheetsViewMode(snapshot: {
  analysisSheetsOpensBoardFull?: boolean;
}): ViewMode {
  return snapshot.analysisSheetsOpensBoardFull !== false
    ? "board-full"
    : "split";
}

/** Stable stand-in when a project has no map cards yet — never allocate during render. */
const STABLE_FALLBACK_MAP: MapBlock = {
  id: "mb-fallback",
  type: "map",
  title: "Map",
  x: 48,
  y: 48,
  w: 420,
  h: 280,
  overlayLayerIds: [],
  stack: [],
  basemap: "positron",
};

function overlaysEqual(a: MapOverlay[], b: MapOverlay[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const x = a[i]!;
    const y = b[i]!;
    if (x.id !== y.id) return false;
    if (x.visible !== y.visible) return false;
    if (x.data !== y.data) return false;
    if (x.projectLayerId !== y.projectLayerId) return false;
    if (x.mapBlockId !== y.mapBlockId) return false;
    const hx = x.highlightIndices || [];
    const hy = y.highlightIndices || [];
    if (hx.length !== hy.length) return false;
    for (let j = 0; j < hx.length; j++) if (hx[j] !== hy[j]) return false;
    if (JSON.stringify(x.style || null) !== JSON.stringify(y.style || null))
      return false;
    if (x.kind !== y.kind) return false;
    if (
      JSON.stringify(x.markerStyle || null) !==
      JSON.stringify(y.markerStyle || null)
    )
      return false;
    if (x.vectorMinZoom !== y.vectorMinZoom) return false;
    if (x.vectorMaxZoom !== y.vectorMaxZoom) return false;
    if (x.coarseMaxZoom !== y.coarseMaxZoom) return false;
    if (x.sourceLine !== y.sourceLine) return false;
  }
  return true;
}

/** Per FeatureCollection identity — attribute edits must rebuild map overlays. */
const geojsonContentSigCache = new WeakMap<object, [number, string]>();

function geojsonHeadSig(g: unknown): [number, string] {
  if (!g || typeof g !== "object") return [0, ""];
  const cached = geojsonContentSigCache.get(g);
  if (cached) return cached;
  const fc = g as {
    features?: Array<{
      id?: unknown;
      properties?: Record<string, unknown> | null;
      geometry?: { coordinates?: unknown } | null;
    }>;
  };
  const features = Array.isArray(fc.features) ? fc.features : [];
  const n = features.length;
  let h = n;
  for (let i = 0; i < features.length; i++) {
    const f = features[i]!;
    const id = f.id != null ? String(f.id) : "";
    h = (Math.imul(h, 31) + id.length) | 0;
    const props = f.properties;
    if (props && typeof props === "object") {
      for (const k of Object.keys(props)) {
        const v = props[k];
        const s = v == null ? "" : typeof v === "string" ? v : String(v);
        h = (Math.imul(h, 31) + s.length) | 0;
        if (s) {
          h = (h + s.charCodeAt(0) + s.charCodeAt(s.length - 1)) | 0;
        }
      }
    }
  }
  const coords = features[0]?.geometry?.coordinates;
  let coord = "";
  if (Array.isArray(coords) && coords.length > 0) {
    const first = coords[0];
    if (typeof first === "number") coord = String(first);
    else if (Array.isArray(first) && typeof first[0] === "number") {
      coord = String(first[0]);
    }
  }
  const sig: [number, string] = [n, `${coord}:${h}`];
  geojsonContentSigCache.set(g, sig);
  return sig;
}

/**
 * Overlay rebuild key — stacks, styles, geo identity, not snapshot.tabs.
 * normalizeSnapshot clones tabs on every mapCamera write; depending on that
 * identity re-ran Effect B after Basic Analysis and hit max update depth.
 */
function overlaySyncFingerprint(
  snapshot: WorkspaceSnapshot,
  mapCard: MapBlock,
  geojsonByLayer: Record<string, unknown>,
  projectLayers: ProjectLayer[] | undefined,
): string {
  const maps = snapshot.tabs
    .filter((t) => t.type === "map")
    .flatMap((t) => t.mapBlocks)
    .filter((m) => isBoardBlockVisible(snapshot, m.id));
  const list = maps.length > 0 ? maps : [mapCard];
  return JSON.stringify({
    active: mapCard.id,
    maps: list.map((m) => ({
      id: m.id,
      stack: stackFromMap(m).map((e) => [
        e.projectLayerId,
        e.visible !== false,
        e.title || "",
        e.minZoom ?? "",
        e.maxZoom ?? "",
      ]),
      styles: m.layerStyles || null,
      opacity: m.blockOpacity || null,
      rasterRender: m.rasterRender || null,
      pointSize: m.pointSizePreset ?? null,
      markers: m.layerMarkers || null,
    })),
    geo: list.flatMap((m) =>
      stackFromMap(m).map((e) => [
        e.projectLayerId,
        ...geojsonHeadSig(geojsonByLayer[e.projectLayerId]),
      ]),
    ),
    highlights: snapshot.mapUi?.highlightedFeatureIndicesByLayer || {},
    lod: snapshot.mapUi?.displayLodByLayer || {},
    kinds: (projectLayers || []).map((l) => [
      l.id,
      l.geometry_kind || "",
      l.coverage_kind || "",
      l.display_mode || "",
      l.tile_min_zoom ?? "",
    ]),
  });
}

function mapCamerasEqual(
  a: WorkspaceSnapshot["mapCamera"],
  b: NonNullable<WorkspaceSnapshot["mapCamera"]>,
): boolean {
  if (!a?.center || !b.center) return false;
  return (
    a.center[0] === b.center[0] &&
    a.center[1] === b.center[1] &&
    a.zoom === b.zoom
  );
}

/** Still left-press on empty canvas before a pan becomes a selection box. */
const BOARD_HOLD_SELECT_MS = 420;
/** Movement inside this distance still counts as a hold, so a shaky press can become a marquee. */
const BOARD_HOLD_SLOP = 14;

/** Wheel from a mouse vs a trackpad — used so mouse LMB pans the board without changing two-finger trackpad pan. */
function classifyBoardWheel(e: WheelEvent): "mouse" | "trackpad" | null {
  // Ctrl/meta is board zoom, not a device hint — do not switch LMB into marquee.
  if (e.ctrlKey || e.metaKey) return null;
  if (Math.abs(e.deltaX) > 2) return "trackpad";
  if (e.deltaMode === 1 || e.deltaMode === 2) return "mouse";
  const ay = Math.abs(e.deltaY);
  if (ay <= 0) return null;
  // Discrete mouse notches are large; tiny pixel deltas are ambiguous — keep the last kind.
  if (ay >= 40) return "mouse";
  return null;
}

/** Last selected board cards per Map tab (session). Switching to Storymap / Sheets does not dump the map you had selected. */
const mapTabSelectionById = new Map<string, string[]>();

export function WorkspaceShell({
  project: initialProject,
  initialSnapshot,
  initialDesignTabId = null,
  initialPresent = false,
  initialBoardFull = false,
  initialExport = null,
  initialVisualId = null,
  initialApplyTemplateId = null,
  persistBlocked: persistBlockedInitial = false,
  initialWorkspaceUpdatedAt = null,
}: Props) {
  const pluginsOn = usePluginsEnabled();
  const [project, setProject] = useState(initialProject);
  const [persistBlocked, setPersistBlocked] = useState(persistBlockedInitial);
  const prunedOrphanLayers = useRef(false);
  const addLayerPrunedOnOpen = useRef(false);
  const [snapshot, setSnapshot] = useState<WorkspaceSnapshot>(() => {
    const base = withEphemeralPanesClosed(normalizeSnapshot(initialSnapshot));
    let next = base;
    if (
      initialDesignTabId &&
      base.tabs.some((t) => t.id === initialDesignTabId)
    ) {
      const openTab = base.tabs.find((t) => t.id === initialDesignTabId);
      next = { ...base, activeTabId: initialDesignTabId };
      if (
        initialBoardFull ||
        (openTab?.type === "design" && base.designTabOpensBoardFull !== false)
      ) {
        next = { ...next, viewMode: "board-full" };
      }
    } else if (initialBoardFull) {
      next = { ...next, viewMode: "board-full" };
    }
    // Fresh session: no leftover feature highlight / stale close zoom.
    return {
      ...next,
      mapCamera: null,
      mapUi: {
        ...(next.mapUi || {
          layerStyles: {},
          highlightedFeatureIndicesByLayer: {},
        }),
        highlightedFeatureIndicesByLayer: {},
      },
    };
  });
  /**
   * The newest workspace, ahead of React's copy. Every write sets this first and
   * then hands the finished value to React.
   */
  const snapshotRef = useRef(snapshot);
  /** Layer cards are on the board before their project rows exist. Don't autosave those temporary ids. */
  const layerAddsInFlightRef = useRef(0);
  /** Resolves when that card's project row exists, so a map drop can clip without waiting on the pane. */
  const pendingLayerAddsRef = useRef(
    new Map<string, Promise<ProjectLayer | null>>(),
  );
  const layerDeletesInFlightRef = useRef(false);
  /** Ids removed in this session. A project refresh must not put them back. */
  const removedLayerIdsRef = useRef(new Set<string>());
  const cascadedDerivedRef = useRef(new Set<string>());
  const skipNextSaveRef = useRef(true);
  const persistTickRef = useRef(0);
  /** pagehide and visibilitychange both fire on reload. Only one of them saves. */
  const leaveSaveStartedRef = useRef(false);
  const workspaceUpdatedAtRef = useRef<string | null>(
    initialWorkspaceUpdatedAt,
  );
  /** What the server last accepted, and its stamp. An identical save is skipped. */
  const lastSavedSnapshotRef = useRef<{ json: string; updatedAt: string } | null>(
    null,
  );
  const [persistTick, setPersistTick] = useState(0);
  const [history, setHistory] = useState<WorkspaceSnapshot[]>([
    withEphemeralPanesClosed(normalizeSnapshot(initialSnapshot)),
  ]);
  /** The key handler outlives a render, so undo reads the list from here. */
  const historyRef = useRef(history);
  useEffect(() => {
    historyRef.current = history;
  }, [history]);
  const updateSnapshot = useCallback(
    (
      updater: (prev: WorkspaceSnapshot) => WorkspaceSnapshot,
      opts?: {
        history?: boolean | "coalesce";
        persist?: boolean;
        normalize?: boolean;
      },
    ) => {
      const historyMode: "skip" | "coalesce" | "push" =
        opts?.history === false
          ? "skip"
          : opts?.history === "coalesce"
            ? "coalesce"
            : "push";
      const shouldPersist = opts?.persist !== false;
      const shouldNormalize = opts?.normalize !== false;
      // Run the updater once, here. React may rerun a function passed to
      // setSnapshot, and an updater that makes ids then gives the same new tab
      // a different id each time, which remounted it without end.
      const prev = snapshotRef.current;
      const drafted = updater(prev);
      if (drafted === prev) return;
      const next = shouldNormalize ? normalizeSnapshot(drafted) : drafted;
      snapshotRef.current = next;
      if (shouldPersist) persistTickRef.current += 1;
      setSnapshot(next);
      if (historyMode === "skip") return;
      setHistory((h) => {
        if (historyMode === "coalesce" && h.length >= 2) {
          return [...h.slice(0, -1), next];
        }
        return h[h.length - 1] === next ? h : [...h.slice(-40), next];
      });
    },
    [],
  );

  // updateSnapshot bumps the ref inside the setSnapshot updater. Sync that
  // into state after paint. Doing it in a layout effect re-rendered until
  // React aborted the page, which then reloaded mid-save.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const tick = persistTickRef.current;
      setPersistTick((prev) => (prev === tick ? prev : tick));
    }, 0);
    return () => window.clearTimeout(timer);
  }, [snapshot]);

  useEffect(() => {
    const ids = new Set((project.layers || []).map((layer) => layer.id));
    if (!ids.size) return;
    const timer = window.setTimeout(() => {
      if (layerAddsInFlightRef.current > 0) return;
      if (clipPendingIdsRef.current.size > 0) return;
      const next = pruneMissingLayerCards(snapshotRef.current, ids);
      if (next === snapshotRef.current) return;
      snapshotRef.current = next;
      setSnapshot(next);
      persistTickRef.current += 1;
      setPersistTick(persistTickRef.current);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [project.layers]);

  const hiddenServiceLayerIds = new Set([
    ...(snapshot.removedProjectLayerIds || []),
    ...layerIdsDerivedFrom(
      project.layers || [],
      snapshot.removedProjectLayerIds || [],
    ),
  ]);

  // A derived layer keeps its own row after its source is deleted. Drop those
  // rows too, so Services and the rest of the project stop listing them.
  useEffect(() => {
    const removed = snapshot.removedProjectLayerIds || [];
    if (!removed.length) return;
    const extra = layerIdsDerivedFrom(project.layers || [], removed).filter(
      (id) => !cascadedDerivedRef.current.has(id),
    );
    if (!extra.length) return;
    const timer = window.setTimeout(() => {
      for (const id of extra) cascadedDerivedRef.current.add(id);
      deleteProjectLayersFromServer(extra);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [project.layers, snapshot.removedProjectLayerIds]);

  function adoptServerLayers(layers: ProjectLayer[]) {
    const drop = new Set([
      ...removedLayerIdsRef.current,
      ...(snapshotRef.current.removedProjectLayerIds || []),
    ]);
    const next = drop.size ? layers.filter((layer) => !drop.has(layer.id)) : layers;
    setProject((p) => ({
      ...p,
      layers: next,
      layer_count: next.length,
    }));
  }

  function deleteProjectLayersFromServer(layerIds: string[]) {
    const roots = [...new Set(layerIds.filter(Boolean))];
    if (!roots.length) return;
    const unique = [
      ...new Set([
        ...roots,
        ...layerIdsDerivedFrom(project.layers || [], roots),
      ]),
    ];
    for (const id of unique) removedLayerIdsRef.current.add(id);
    // Contents and the open tab strip list the sheet, not the layer row.
    // Drop that sheet in the same step as the delete so it cannot reopen empty.
    updateSnapshot((current) => {
      let next = current;
      for (const id of unique) next = forgetProjectLayerInSnapshot(next, id);
      return next;
    });
    setGeojsonByLayer((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const id of unique) {
        if (id in next) {
          delete next[id];
          changed = true;
        }
      }
      return changed ? next : prev;
    });
    layerDeletesInFlightRef.current = true;
    const dropSet = new Set(unique);
    const removed = (project.layers || []).filter((l) => dropSet.has(l.id));
    // Drop the row immediately so Add Layer can offer the catalog source again
    // without waiting on the DELETE. Put it back only if the server refuses.
    // Always DELETE by id: the board can list a layer the local array missed.
    setProject((p) => {
      const layers = p.layers || [];
      const next = layers.filter((l) => !dropSet.has(l.id));
      if (next.length === layers.length) return p;
      return {
        ...p,
        layers: next,
        layer_count: Math.max(0, (p.layer_count || layers.length) - (layers.length - next.length)),
      };
    });
    void (async () => {
      const failed: ProjectLayer[] = [];
      for (const id of unique) {
        const layer = removed.find((l) => l.id === id);
        try {
          const res = await fetch(
            `/api/projects/${project.id}/layers/${id}`,
            { method: "DELETE" },
          );
          if (!res.ok && res.status !== 404 && layer) failed.push(layer);
        } catch {
          if (layer) failed.push(layer);
        }
      }
      if (!failed.length) return;
      const keptGone = new Set(snapshotRef.current.removedProjectLayerIds || []);
      for (const layer of failed) {
        if (!keptGone.has(layer.id)) removedLayerIdsRef.current.delete(layer.id);
      }
      const restore = failed.filter((layer) => !keptGone.has(layer.id));
      if (!restore.length) return;
      setProject((p) => {
        const have = new Set((p.layers || []).map((l) => l.id));
        const back = restore.filter((l) => !have.has(l.id));
        if (!back.length) return p;
        return {
          ...p,
          layers: [...(p.layers || []), ...back],
          layer_count: (p.layer_count || 0) + back.length,
        };
      });
      toast("Could not remove that layer from the project");
    })().finally(() => {
      layerDeletesInFlightRef.current = false;
    });
  }

  function forgetProjectLayer(layerId: string) {
    if (!layerId) return;
    deleteProjectLayersFromServer([layerId]);
  }

  function applyAttributeTables(attributeTables: AttributeTableState[]) {
    // Closing an attribute-table pane (the X) only closes the view; it never
    // deletes the backing layer. Layers are deleted deliberately from the
    // Contents tab or the layer block (which cascades to the table).
    updateSnapshot((s) => {
      let next: WorkspaceSnapshot = { ...s, attributeTables };
      const closedIds = (s.attributeTables || [])
        .filter(
          (table) =>
            table.placement === "tab" &&
            !attributeTables.some((item) => item.id === table.id),
        )
        .map((table) => table.id);
      for (const id of closedIds) {
        next = closeDockedPaneTab(next, "attribute-table", {
          attributeTableId: id,
        });
      }
      return next;
    }, { history: false });
  }

  const [saveState, setSaveState] = useState<SaveState>("saved");
  const [selectedLayerId, setSelectedLayerId] = useState<string | null>(null);
  const [pendingSheetJob, setPendingSheetJob] = useState<string | null>(null);
  const clearPendingSheetJob = useCallback(() => {
    setPendingSheetJob(null);
  }, []);
  const [pendingLayerBlockDelete, setPendingLayerBlockDelete] = useState<
    string | null
  >(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [selectedBlockId, setSelectedBlockId] = useState<string | null>(null);
  const [selectionBox, setSelectionBox] = useState<{
    x: number;
    y: number;
    w: number;
    h: number;
  } | null>(null);
  const [boardCtxMenu, setBoardCtxMenu] = useState<{
    x: number;
    y: number;
  } | null>(null);
  const viewMode: ViewMode = snapshot.viewMode || "split";
  function setViewMode(next: ViewMode | ((current: ViewMode) => ViewMode)) {
    updateSnapshot(
      (current) => {
        const currentMode: ViewMode = current.viewMode || "split";
        const viewMode =
          typeof next === "function" ? next(currentMode) : next;
        return current.viewMode === viewMode
          ? current
          : { ...current, viewMode };
      },
      { history: false },
    );
  }
  const [splitLocked50, setSplitLocked50] = useState(false);
  const [focusSide, setFocusSide] = useState<FocusSide>("board");
  const [contentsOpen, setContentsOpen] = useState(false);
  const [mapRibbonCollapsed, setMapRibbonCollapsed] = useState(false);
  const [addLayerOpen, setAddLayerOpen] = useState(false);
  const [addToExistingMap, setAddToExistingMap] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  /** Map block id whose ⋮ overflow menu is open (not the active mapCard). */
  const [mapMenuOpenId, setMapMenuOpenId] = useState<string | null>(null);
  /** Map block id whose basemap picker is open. */
  const [basemapOpenId, setBasemapOpenId] = useState<string | null>(null);
  const [stackMenuId, setStackMenuId] = useState<string | null>(null);
  const [publishMapId, setPublishMapId] = useState<string | null>(null);
  const [sourceInspect, setSourceInspect] = useState<PublicInspect | null>(null);
  const [metadataLayerId, setMetadataLayerId] = useState<string | null>(null);
  const catalogMetaTimer = useRef(0);
  const metadataOpenSeq = useRef(0);
  const [layerMenuId, setLayerMenuId] = useState<string | null>(null);
  const [otherMenuId, setOtherMenuId] = useState<string | null>(null);
  const [clipBusy, setClipBusy] = useState(false);
  const [clipBusyBlockIds, setClipBusyBlockIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [refreshLiveBusyIds, setRefreshLiveBusyIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [overlays, setOverlays] = useState<MapOverlay[]>([]);
  /** Pointer is over the map column, so a sheet can wake tile loading. */
  const [mapPointerInside, setMapPointerInside] = useState(false);
  const [detailLoadingIds, setDetailLoadingIds] = useState<string[]>([]);
  /** All map-card overlays (tagged) for Design embeds of Map 1 / Map 2 / …. */
  const [designOverlays, setDesignOverlays] = useState<MapOverlay[]>([]);
  const [workflowBusy, setWorkflowBusy] = useState(false);
  const [fitToken, setFitToken] = useState(0);
  const [fitMode, setFitMode] = useState<"all" | "study" | "layers">("all");
  const [applyCameraToken, setApplyCameraToken] = useState(0);
  const [spatialToast, setSpatialToast] = useState<string | null>(null);
  function toast(msg: string) {
    setSpatialToast(titleCaseWords(msg));
    window.setTimeout(() => setSpatialToast(null), 4000);
  }
  const [featureInspect, setFeatureInspect] = useState<{
    open: boolean;
    properties: Record<string, unknown> | null;
    layerTitle?: string;
    projectLayerId?: string;
    displayField?: string | null;
    fieldAliases?: Record<string, string> | null;
  }>({ open: false, properties: null });
  const clearMapFeatureHighlight = useCallback(() => {
    updateSnapshot(
      (s) => ({
        ...s,
        mapUi: {
          ...(s.mapUi || {
            layerStyles: {},
            highlightedFeatureIndicesByLayer: {},
          }),
          highlightedFeatureIndicesByLayer: {},
        },
      }),
      { history: false },
    );
  }, [updateSnapshot]);
  const closeFeatureInspect = useCallback(() => {
    setFeatureInspect({ open: false, properties: null });
    clearMapFeatureHighlight();
  }, [clearMapFeatureHighlight]);
  const [cardTemplateSaving, setCardTemplateSaving] = useState(false);
  async function saveLayerCardTemplate(
    layerId: string,
    template: import("@/lib/feature-card-template").CardTemplate | null,
  ) {
    setCardTemplateSaving(true);
    try {
      const res = await fetch(
        `/api/projects/${project.id}/layers/${layerId}`,
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ template }),
        },
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast(
          typeof data?.detail === "string"
            ? data.detail
            : "Could not save the card",
        );
        return;
      }
      const stored = parseCardTemplate(data?.card_template);
      setProject((current) => ({
        ...current,
        layers: (current.layers || []).map((layer) =>
          layer.id === layerId ? { ...layer, card_template: stored } : layer,
        ),
      }));
    } catch {
      toast("Could not save the card");
    } finally {
      setCardTemplateSaving(false);
    }
  }
  const [geojsonByLayer, setGeojsonByLayer] = useState<
    Record<string, import("@/lib/layer-filter").FeatureCollection | undefined>
  >({});
  /** Per-stack-layer load status for Map chips (independent of mapUi styles). */
  const [overlayStatus, setOverlayStatus] = useState<
    Record<string, "loading" | "ready" | "empty" | "error">
  >({});
  /** Batch clip: done count advances one layer at a time so the map stays usable. */
  const [clipProgress, setClipProgress] = useState<{
    done: number;
    total: number;
    activeId: string | null;
    mapId: string;
    phase: "adding" | "clipping";
  } | null>(null);
  const [analysisRun, setAnalysisRun] = useState<{
    mapId: string;
    started: number;
    now: number;
  } | null>(null);
  const analysisRunMapIdRef = useRef<string | null>(null);
  useEffect(() => {
    if (!analysisRun?.mapId) return;
    const mapId = analysisRun.mapId;
    let interval = 0;
    const kick = window.setTimeout(() => {
      interval = window.setInterval(() => {
        setAnalysisRun((current) =>
          current && current.mapId === mapId
            ? { ...current, now: performance.now() }
            : current,
        );
      }, 200);
    }, 0);
    return () => {
      window.clearTimeout(kick);
      window.clearInterval(interval);
    };
  }, [analysisRun?.mapId]);
  const clipPendingIdsRef = useRef<Set<string>>(new Set());
  const [overlayErrors, setOverlayErrors] = useState<Record<string, string>>({});
  /** Bumps after a dropped map-data request so a reload can try again. */
  const [mapGeoAttempt, setMapGeoAttempt] = useState(0);
  const mapLoadAttemptRef = useRef(0);
  const mapGeoRetryTimerRef = useRef(0);
  const [registerBusyId, setRegisterBusyId] = useState<string | null>(null);
  const [dropTargetMapId, setDropTargetMapId] = useState<string | null>(null);
  const [dropSwapLayerId, setDropSwapLayerId] = useState<string | null>(null);
  /** Cycles through layer legends on the live map when multiple are eligible. */
  const [mapLegendIndex, setMapLegendIndex] = useState(0);
  const [mapLegendUiVisible, setMapLegendUiVisible] = useState(true);
  const [deriveHost, setDeriveHost] = useState<"map" | "sheets">("map");
  const [deriveSession, setDeriveSession] = useState<DeriveLayerSession | null>(
    null,
  );
  const [deriveGeom, setDeriveGeom] = useState(DEFAULT_DERIVE_GEOM);
  const [deriveBusy, setDeriveBusy] = useState(false);
  /** Sheet-origin Create copies matching rows in pages after the tab is open. */
  const [deriveFill, setDeriveFill] = useState<{
    layerId: string;
    scanned: number;
    total: number;
    copied: number;
    done: boolean;
    tick: number;
    note?: string;
  } | null>(null);
  const deriveAbortRef = useRef<string | null>(null);
  const [deriveCloseAsk, setDeriveCloseAsk] = useState<string | null>(null);
  const [markersSession, setMarkersSession] =
    useState<LayerMarkersSession | null>(null);
  const [markersGeom, setMarkersGeom] = useState(DEFAULT_MARKERS_GEOM);
  const [quickAnalysisHost, setQuickAnalysisHost] = useState<
    "map" | "sheets"
  >("map");
  const [quickAnalysisSession, setQuickAnalysisSession] =
    useState<QuickAnalysisSession | null>(null);
  const [quickAnalysisGeom, setQuickAnalysisGeom] = useState(
    DEFAULT_QUICK_ANALYSIS_GEOM,
  );
  /** Strip drag: `tab:id` or `pair:id` — moves lone tabs or joined pairs as one unit. */
  const [dragStripKey, setDragStripKey] = useState<string | null>(null);
  /** Join cue when hovering the center of a lone tab. */
  const [dropCueTabId, setDropCueTabId] = useState<string | null>(null);
  /** Vertical placement bar for reorder (before/after a strip item, including pairs). */
  const [tabDropIndicator, setTabDropIndicator] = useState<{
    key: string;
    edge: "before" | "after";
  } | null>(null);
  const [renamingTabId, setRenamingTabId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const renameInputRef = useRef<HTMLInputElement>(null);
  const renamingTabIdRef = useRef<string | null>(null);
  useEffect(() => {
    renamingTabIdRef.current = renamingTabId;
  }, [renamingTabId]);
  /** In-app rename for map-stack / layer-block titles (replaces window.prompt). */
  const [layerRename, setLayerRename] = useState<{
    projectLayerId: string | null;
    layerBlockId: string | null;
    currentTitle: string;
  } | null>(null);
  /** Sheets Edit Values — temporary map pin for a New Dataset row. */
  const [sheetMapFocus, setSheetMapFocus] = useState<{
    lng: number;
    lat: number;
    rowId: string;
  } | null>(null);
  /** Attribute-table Locate: ⅓ map, no pin. Cleared by unpress or fullscreen. */
  const [sheetLocate, setSheetLocate] = useState(false);
  /** Covers the map while Locate flies, until the camera has fitted. */
  const [locateMapVeil, setLocateMapVeil] = useState(false);
  const locateVeilGenRef = useRef(0);
  const [sheetMapFeaturePick, setSheetMapFeaturePick] = useState<{
    token: number;
    projectLayerId: string;
    featureId: string | null;
    properties: Record<string, unknown>;
    lngLat: [number, number];
  } | null>(null);
  /** Edit Values: New Dataset points replace source layers on the map. */
  const [sheetEditValuesMap, setSheetEditValuesMap] = useState<{
    data: FeatureCollection;
    focusedRowId: string | null;
    title: string;
  } | null>(null);
  /** Docked attribute-table focus (shared detail pane). */
  const [attrTableDetail, setAttrTableDetail] =
    useState<MapFeatureDetailSelection | null>(null);
  const [attrDetailLoading, setAttrDetailLoading] = useState(false);
  const viewportIdentifySeq = useRef(0);
  const [attrTableDetailCollapsed, setAttrTableDetailCollapsed] =
    useState(false);
  const [attrTableNav, setAttrTableNav] = useState({
    canSelectPrev: false,
    canSelectNext: false,
  });
  const [attrTableZoomById, setAttrTableZoomById] = useState<
    Record<string, TableMapZoomMode>
  >({});
  const attrTableNavRef = useRef<AttributeTablePanelHandle | null>(null);
  /** Pair id whose Unsplit chip is visible after double-click on the joint. */
  const [unsplitOfferPairId, setUnsplitOfferPairId] = useState<string | null>(
    null,
  );
  const [newDesignOpen, setNewDesignOpen] = useState(false);
  const [uploadOpen, setUploadOpen] = useState(false);
  /** When set, UploadDialog files into this Sources folder instead of a tab. */
  const [uploadFolderId, setUploadFolderId] = useState<string | null>(null);
  const sourcesFolderUploadBusy = useRef(false);
  /** When set, New Design dialog can show which map you’re exporting from */
  const [exportDesignMapId, setExportDesignMapId] = useState<string | null>(null);
  const [workflowRunState, setWorkflowRunState] =
    useState<import("@/lib/workflow-run").WorkflowRunStatePayload | null>(null);
  const [workflowPreviewSession, setWorkflowPreviewSession] =
    useState<WorkflowPreviewSession | null>(null);
  const [workflowPreviewGeo, setWorkflowPreviewGeo] = useState<
    Record<string, import("@/lib/layer-filter").FeatureCollection>
  >({});
  const [workflowPreviewAssetRows, setWorkflowPreviewAssetRows] = useState<
    Record<string, Record<string, unknown>[]>
  >({});
  const workflowCaptureRequestRef = useRef(0);
  const workflowCaptureCommitRef = useRef<{
    id: number;
    resolve: () => void;
  } | null>(null);
  const [workflowRemindPending, setWorkflowRemindPending] = useState(false);
  const designCaptureRef = useRef<HTMLElement | null>(null);
  const [parkedDesignTabId, setParkedDesignTabId] = useState<string | null>(
    null,
  );
  const [parkedSheetsTabId, setParkedSheetsTabId] = useState<string | null>(
    null,
  );
  const [addTabOpen, setAddTabOpen] = useState(false);
  const [addTabMenuPos, setAddTabMenuPos] = useState<{ top: number; left: number }>({
    top: 42,
    left: 8,
  });
  const addTabBtnRef = useRef<HTMLButtonElement>(null);
  const tabStripLayoutKey = [
    ...(snapshot.tabs || []).map((t) => t.id),
    ...(snapshot.tabSplits || []).map((p) => p.id),
  ].join("|");
  const {
    pinned: addTabPinned,
    stripRef: tabStripRef,
    scrollRef: tabScrollRef,
    endRef: tabStripEndRef,
  } = useTabStripAddPin(addTabBtnRef, tabStripLayoutKey);

  function onAddTabClick(e: { stopPropagation: () => void; currentTarget: HTMLButtonElement }) {
    e.stopPropagation();
    const r = e.currentTarget.getBoundingClientRect();
    const menuW = 148;
    const stripLeft = tabStripRef.current?.getBoundingClientRect().left ?? 8;
    setAddTabMenuPos({
      top: r.bottom,
      left: Math.max(
        stripLeft + 4,
        Math.min(r.left, window.innerWidth - menuW - 8),
      ),
    });
    setAddTabOpen((v) => !v);
  }

  const addTabButton = (
    <button
      ref={addTabBtnRef}
      type="button"
      title="Add Tab"
      data-interactive
      data-add-tab-btn
      onClick={onAddTabClick}
      className={`flex self-stretch shrink-0 items-center px-2 text-zinc-500 hover:bg-zinc-50 hover:text-zinc-800 ${
        addTabOpen ? "bg-zinc-50 text-zinc-800" : ""
      } ${addTabPinned ? "" : "border-r border-zinc-300"}`}
    >
      <Plus className="size-3.5" strokeWidth={1.75} />
    </button>
  );
  const pendingChartEmbedRef = useRef<string | null>(null);
  const pendingCorrelationHeadlineRef = useRef<string | null>(null);
  const boardViewSizeRef = useRef({ w: 0, h: 0 });
  const [boardViewSize, setBoardViewSize] = useState({ w: 0, h: 0 });
  const didCenterViewRef = useRef(false);
  const boardBeforeMapFocusRef = useRef<BoardViewport | null>(null);
  const boardAligningRef = useRef(false);
  const boardShiftTimerRef = useRef<number | null>(null);
  const [boardShiftMotion, setBoardShiftMotion] = useState(false);

  const boardRef = useRef<HTMLDivElement>(null);
  const boardWorldRef = useRef<HTMLDivElement>(null);
  /** True while a pan or zoom is painting the camera on the DOM, before React commits it. */
  const boardGestureRef = useRef(false);
  const boardCommitTimerRef = useRef(0);
  const workspaceGridRef = useRef<HTMLDivElement>(null);
  const mapApiRef = useRef<WorkspaceMapHandle>(null);
  const zoomCooldown = useRef(0);
  const dragRef = useRef<{
    mode: "pan" | "blocks" | "marquee";
    startX: number;
    startY: number;
    origPanX: number;
    origPanY: number;
    /** Origins for multi-drag (id → kind + start pos) */
    origins?: Record<
      string,
      { kind: "layer" | "map" | "other"; x: number; y: number }
    >;
    primaryId?: string;
    moved?: boolean;
    /** Shift-marquee adds to current selection instead of replacing. */
    marqueeAdditive?: boolean;
    /** Right-button marquee — suppress the following contextmenu if we dragged. */
    fromRightButton?: boolean;
    /** Left-press that sat still long enough to become a marquee. */
    fromHold?: boolean;
    /** Empty left-press that can still promote to a marquee. Cleared once the press moves past the slop. */
    pendingMarquee?: boolean;
    /** Bumps on each pointerdown so a stale hold timer cannot arm the next gesture. */
    holdToken?: number;
    raf?: number;
    lastDx?: number;
    lastDy?: number;
    lastClientX?: number;
    lastClientY?: number;
    lastAltKey?: boolean;
    dropTargetMapId?: string | null;
    dropSwapLayerId?: string | null;
    pending?: {
      boardTabId: string;
      layerBlocks: LayerBlock[];
      mapBlocks: MapBlock[];
      otherBlocks: PlaceholderBlock[];
    };
  } | null>(null);
  const boardHoldTokenRef = useRef(0);
  const [marqueeScreen, setMarqueeScreen] = useState<{
    x: number;
    y: number;
    w: number;
    h: number;
  } | null>(null);
  const spacePanRef = useRef(false);
  const [spacePanHeld, setSpacePanHeld] = useState(false);
  const [boardPanning, setBoardPanning] = useState(false);
  const boardPointerKindRef = useRef<"mouse" | "trackpad" | "unknown">(
    "unknown",
  );
  const [boardPointerKind, setBoardPointerKind] = useState<
    "mouse" | "trackpad" | "unknown"
  >("unknown");
  const suppressBoardContextRef = useRef(false);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const saveInFlightRef = useRef(false);
  const saveQueuedRef = useRef(false);
  const lastSavedTickRef = useRef(0);
  const persistBlockedRef = useRef(persistBlocked);
  const projectIdRef = useRef(project.id);
  const renameTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Tab id before the current activeTabId — used when closing a tab. */
  const previousActiveTabIdRef = useRef<string | null>(null);
  const lastActiveTabIdRef = useRef<string | null>(null);
  const lastMapBlockIdRef = useRef<string | null | undefined>(undefined);
  /** True while Locate or View on Map is moving the camera, so that zoom does not drop the pin. */
  const sheetPinHoldRef = useRef(false);
  const sheetPinHoldGenRef = useRef(0);
  const locatePaintRef = useRef<number[]>([]);

  const mapPct =
    viewMode === "map-full"
      ? 100
      : viewMode === "board-full"
        ? 0
        : sheetMapFocus || sheetLocate
          ? 35
          : splitLocked50
            ? 50
            : focusSide === "map"
              ? 65
              : 35;

  useEffect(() => {
    if (mapPct > 42) return;
    const id = window.setTimeout(() => setAttrTableDetailCollapsed(true), 0);
    return () => window.clearTimeout(id);
  }, [mapPct]);

  const tab = activeTab(snapshot);
  const keepAnalysisMap =
    tab.type === "clean-ai" &&
    sheetActiveSheetReviewsAnalysis(tab.cleanAi);
  const sheetPreviewOverlay = useMemo((): MapOverlay | null => {
    if (!sheetEditValuesMap) return null;
    if (tab.type !== "clean-ai") return null;
    if (keepAnalysisMap) return null;
    const style = defaultLayerStyle("circle");
    style.simple = {
      ...style.simple,
      fillColor: "#7c3aed",
      fillOpacity: 0.9,
      // Readable at statewide zoom; grows when zoomed in.
      radius: 3.5,
      radiusByZoom: [4, 3, 7, 3.5, 10, 4.5, 13, 6, 16, 7.5],
      strokeColor: "#ffffff",
      strokeWidth: 1,
    };
    const focusedRowId =
      sheetMapFocus?.rowId ?? sheetEditValuesMap.focusedRowId;
    return {
      id: SHEET_PREVIEW_LAYER_ID,
      projectLayerId: SHEET_PREVIEW_LAYER_ID,
      title: sheetEditValuesMap.title || "New Dataset",
      data: sheetEditValuesMap.data,
      visible: true,
      style,
      highlightIndices: sheetEditValuesFocusIndex(
        sheetEditValuesMap.data,
        focusedRowId,
      ),
    };
  }, [sheetEditValuesMap, sheetMapFocus?.rowId, tab.type, keepAnalysisMap]);

  const [servicesOpen, setServicesOpen] = useState(false);
  const [pluginsOpen, setPluginsOpen] = useState(false);

  const joinedPair = findTabSplitPair(snapshot.tabSplits || [], snapshot.activeTabId);
  const joinLeftTab = joinedPair
    ? snapshot.tabs.find((t) => t.id === joinedPair.leftId) || null
    : null;
  const joinRightTab = joinedPair
    ? snapshot.tabs.find((t) => t.id === joinedPair.rightId) || null
    : null;
  const joinRatio = Math.min(
    0.75,
    Math.max(0.25, joinedPair?.ratio ?? 0.5),
  );
  /** Which half hosts the map board when a join includes a map tab. */
  const mapJoinSide: "left" | "right" | null =
    joinedPair && joinLeftTab?.type === "map" && joinRightTab?.type === "map"
      ? tab.type === "map" && tab.id === joinRightTab.id
        ? "right"
        : "left"
      : joinLeftTab?.type === "map"
        ? "left"
        : joinRightTab?.type === "map"
          ? "right"
          : null;
  const joinedHasMap = Boolean(joinedPair && mapJoinSide);
  const designKeepTab =
    tab.type === "design" && tab.design
      ? tab
      : snapshot.tabs.find(
          (t) =>
            t.id === parkedDesignTabId && t.type === "design" && t.design,
        ) || null;
  const designSurfaceFront =
    Boolean(designKeepTab) &&
    tab.type === "design" &&
    tab.id === designKeepTab?.id &&
    !joinedHasMap;
  const sheetsKeepTab =
    tab.type === "clean-ai"
      ? tab
      : snapshot.tabs.find(
          (t) => t.id === parkedSheetsTabId && t.type === "clean-ai",
        ) || null;
  const sheetsSurfaceFront =
    Boolean(sheetsKeepTab) &&
    tab.type === "clean-ai" &&
    tab.id === sheetsKeepTab?.id &&
    !joinedHasMap;
  /** Sheet owns the screen. The last map frame stays; tiles wait until hover or Locate. */
  const mapSuspended =
    sheetsSurfaceFront &&
    viewMode !== "map-full" &&
    !sheetMapFocus &&
    !sheetLocate &&
    (mapPct <= 0 || !mapPointerInside);
  const joinMapBoardStyle: CSSProperties | undefined = joinedHasMap
    ? mapJoinSide === "left"
      ? {
          left: 0,
          top: 0,
          bottom: 0,
          width: `${joinRatio * 100}%`,
        }
      : {
          left: `${joinRatio * 100}%`,
          right: 0,
          top: 0,
          bottom: 0,
        }
    : undefined;
  /** Board assets live on the map tab — keep using it when a Design tab is active in a join. */
  const boardOwnerTab =
    (mapJoinSide === "left" && joinLeftTab?.type === "map"
      ? joinLeftTab
      : null) ||
    (mapJoinSide === "right" && joinRightTab?.type === "map"
      ? joinRightTab
      : null) ||
    (joinLeftTab?.type === "map" ? joinLeftTab : null) ||
    (joinRightTab?.type === "map" ? joinRightTab : null) ||
    (tab.type === "map" ? tab : null) ||
    snapshot.tabs.find((t) => t.type === "map") ||
    tab;
  const visibleMaps = boardOwnerTab.mapBlocks.filter((m) =>
    isBoardBlockVisible(snapshot, m.id),
  );
  // Never call createMapBlock() during render — nid() would change every pass and
  // Effect B (deps: mapCard.id) would infinite-loop setOverlays.
  const mapCard: MapBlock =
    resolveActiveMapBlock(snapshot, selectedIds) ||
    visibleMaps[0] ||
    boardOwnerTab.mapBlocks[0] ||
    tab.mapBlocks[0] ||
    STABLE_FALLBACK_MAP;
  const multiMapSelection =
    selectedMapBlocks(boardOwnerTab.mapBlocks, selectedIds).length >= 2;

  const onMapLayerIds = projectLayerIdsOnMapStacks(boardOwnerTab);
  const layers = boardOwnerTab.layerBlocks.filter(
    (b) =>
      isBoardBlockVisible(snapshot, b.id) &&
      !isFloatingLayerAttachedToMap(b, onMapLayerIds),
  );
  const selectedKey = [...selectedIds].sort().join("|");
  useEffect(() => {
    if (tab.type !== "map") return;
    mapTabSelectionById.set(tab.id, [...selectedIds]);
  }, [tab.type, tab.id, selectedKey, selectedIds]);
  const groupSelecting =
    boardSelectionUnits(selectedIds, boardOwnerTab).length >= 2;
  const onlyLayerSelection =
    groupSelecting &&
    [...selectedIds].every((id) => layers.some((b) => b.id === id));
  const boardGeomKey = [
    snapshot.board.panX,
    snapshot.board.panY,
    snapshot.board.zoom,
    ...boardOwnerTab.mapBlocks.map(
      (m) => `${m.id}:${m.x}:${m.y}:${m.w}:${m.h}`,
    ),
    ...boardOwnerTab.layerBlocks.map((b) => `${b.id}:${b.x}:${b.y}`),
    ...boardOwnerTab.otherBlocks.map(
      (b) => `${b.id}:${"x" in b ? b.x : 0}:${"y" in b ? b.y : 0}`,
    ),
  ].join("|");

  const selectionBoxRef = useRef(selectionBox);
  useEffect(() => {
    // selectedKey and boardGeomKey already cover the ids and block positions.
    // otherBlocks and the Set itself are new references often enough to retrigger
    // this effect, and a setState here then loops (maximum update depth).
    const ids = selectedIds;
    const owner = boardOwnerTab;
    const timer = window.setTimeout(() => {
      selectionBoxRef.current = selectionBox;
      const units = boardSelectionUnits(ids, owner);
      const clearBox = () => {
        if (selectionBoxRef.current == null) return;
        selectionBoxRef.current = null;
        setSelectionBox(null);
      };
      if (units.length < 2) {
        clearBox();
        return;
      }
      const root = boardRef.current;
      if (!root) {
        clearBox();
        return;
      }
      const board = snapshot.board;
      const zoom = Math.max(0.01, board.zoom || 1);
      const origin = root.getBoundingClientRect();
      const toWorld = (clientX: number, clientY: number) => ({
        x: (clientX - origin.left - board.panX) / zoom,
        y: (clientY - origin.top - board.panY) / zoom,
      });
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      const addEl = (el: HTMLElement) => {
        const r = el.getBoundingClientRect();
        const a = toWorld(r.left, r.top);
        const b = toWorld(r.right, r.bottom);
        minX = Math.min(minX, a.x);
        minY = Math.min(minY, a.y);
        maxX = Math.max(maxX, b.x);
        maxY = Math.max(maxY, b.y);
      };
      const covered = new Set<string>();
      for (const id of ids) {
        if (covered.has(id)) continue;
        const couple = root.querySelector<HTMLElement>(
          `[data-board-couple="${CSS.escape(id)}"]`,
        );
        if (couple) {
          addEl(couple);
          covered.add(id);
          for (const other of owner.otherBlocks) {
            if (
              other.type === "analysis-results" &&
              other.mapBlockId === id
            ) {
              covered.add(other.id);
            }
          }
          continue;
        }
        const attached = owner.otherBlocks.find(
          (b) =>
            b.id === id &&
            b.type === "analysis-results" &&
            b.mapBlockId &&
            ids.has(b.mapBlockId),
        );
        if (attached) continue;
        const el = root.querySelector<HTMLElement>(
          `[data-board-block="${CSS.escape(id)}"]`,
        );
        if (el) addEl(el);
      }
      if (!Number.isFinite(minX) || maxX <= minX || maxY <= minY) {
        clearBox();
        return;
      }
      const pad = 6;
      const round = (n: number) => Math.round(n);
      const next = {
        x: round(minX - pad),
        y: round(minY - pad),
        w: round(maxX - minX + pad * 2),
        h: round(maxY - minY + pad * 2),
      };
      const prev = selectionBoxRef.current;
      if (
        prev &&
        prev.x === next.x &&
        prev.y === next.y &&
        prev.w === next.w &&
        prev.h === next.h
      ) {
        return;
      }
      selectionBoxRef.current = next;
      setSelectionBox(next);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [selectedKey, boardGeomKey, selectionBox]);
  const boardViewW = boardViewSize.w;
  const boardViewH = boardViewSize.h;
  const boardOffscreenCues = offscreenBlockCues(
    snapshot.board,
    boardViewW,
    boardViewH,
    collectOccupiedRects({
      mapBlocks: boardOwnerTab.mapBlocks.filter((m) =>
        isBoardBlockVisible(snapshot, m.id),
      ),
      layerBlocks: boardOwnerTab.layerBlocks.filter(
        (b) =>
          isBoardBlockVisible(snapshot, b.id) &&
          !isFloatingLayerAttachedToMap(b, onMapLayerIds),
      ),
      otherBlocks: boardOwnerTab.otherBlocks.filter((b) =>
        isBoardBlockVisible(snapshot, b.id),
      ),
    }),
  );

  // Ensure at least one map card exists for map board UI (never inject into Design tabs).
  useEffect(() => {
    if (tab.type !== "map") return;
    if (tab.mapBlocks.length > 0) return;
    const id = window.setTimeout(() => {
      updateSnapshot(
        (prev) => ({
          ...prev,
          tabs: prev.tabs.map((t) =>
            t.id === prev.activeTabId
              ? { ...t, mapBlocks: [createMapBlockForSnapshot(prev, 0)] }
              : t,
          ),
        }),
        { history: false },
      );
    }, 0);
    return () => window.clearTimeout(id);
  }, [tab.type, tab.mapBlocks.length, tab.id, snapshot.activeTabId, updateSnapshot]);

  const designFolderKey = useMemo(
    () =>
      [...snapshot.tabs, ...(snapshot.libraryTabs || [])]
        .filter(
          (t) =>
            t.type === "design" &&
            t.design &&
            t.design.format !== "editor",
        )
        .map((t) => `${t.id}\0${t.title}\0${t.design!.format}`)
        .join("|"),
    [snapshot.tabs, snapshot.libraryTabs],
  );

  // Keep a Sources/Citations folder per Design tab; file cites on first Design.
  useEffect(() => {
    const id = window.setTimeout(() => {
      updateSnapshot((prev) => {
        const next = applyDesignLibraryFolders(prev);
        return next === prev ? prev : next;
      });
    }, 0);
    return () => window.clearTimeout(id);
  }, [designFolderKey, updateSnapshot]);

  useEffect(() => {
    if (tab.type !== "design" || !tab.design) return;
    const id = window.setTimeout(() => setParkedDesignTabId(tab.id), 0);
    return () => window.clearTimeout(id);
  }, [tab.type, tab.id, tab.design]);

  useEffect(() => {
    if (!parkedDesignTabId) return;
    const alive = snapshot.tabs.some(
      (t) => t.id === parkedDesignTabId && t.type === "design" && t.design,
    );
    if (alive) return;
    const id = window.setTimeout(() => setParkedDesignTabId(null), 0);
    return () => window.clearTimeout(id);
  }, [parkedDesignTabId, snapshot.tabs]);

  useEffect(() => {
    if (tab.type !== "clean-ai") return;
    const id = window.setTimeout(() => setParkedSheetsTabId(tab.id), 0);
    return () => window.clearTimeout(id);
  }, [tab.type, tab.id]);

  useEffect(() => {
    if (!parkedSheetsTabId) return;
    const alive = snapshot.tabs.some(
      (t) => t.id === parkedSheetsTabId && t.type === "clean-ai",
    );
    if (alive) return;
    const id = window.setTimeout(() => setParkedSheetsTabId(null), 0);
    return () => window.clearTimeout(id);
  }, [parkedSheetsTabId, snapshot.tabs]);

  // Remember prior tab so close/delete returns there instead of always jumping to Map.
  // Leaving the tab also drops Locate and the sheet pin.
  useEffect(() => {
    const cur = snapshot.activeTabId;
    const prev = lastActiveTabIdRef.current;
    if (prev && prev !== cur) {
      previousActiveTabIdRef.current = prev;
    }
    lastActiveTabIdRef.current = cur;
    if (!prev || prev === cur) return;
    const id = window.setTimeout(() => {
      setSheetLocate(false);
      setSheetMapFocus(null);
      mapApiRef.current?.highlightFeature(null);
    }, 0);
    return () => window.clearTimeout(id);
  }, [snapshot.activeTabId]);

  useEffect(() => {
    const cur = snapshot.activeMapBlockId ?? null;
    if (lastMapBlockIdRef.current === undefined) {
      lastMapBlockIdRef.current = cur;
      return;
    }
    if (lastMapBlockIdRef.current === cur) return;
    lastMapBlockIdRef.current = cur;
    const id = window.setTimeout(() => {
      if (sheetPinHoldRef.current) return;
      setSheetMapFocus(null);
      mapApiRef.current?.highlightFeature(null);
    }, 0);
    return () => window.clearTimeout(id);
  }, [snapshot.activeMapBlockId]);

  useEffect(() => {
    if (viewMode === "split") return;
    const id = window.setTimeout(() => {
      setSheetLocate(false);
      setSheetMapFocus(null);
      mapApiRef.current?.highlightFeature(null);
    }, 0);
    return () => window.clearTimeout(id);
  }, [viewMode]);

  useEffect(() => {
    const id = window.setTimeout(() => {
      if (sheetPinHoldRef.current) return;
      setSheetMapFocus(null);
    }, 0);
    return () => window.clearTimeout(id);
  }, [selectedBlockId, selectedLayerId]);

  // Per-user last tab (URL + account prefs). Independent of the shared snapshot.
  useEffect(() => {
    const tabId = snapshot.activeTabId;
    if (!tabId) return;
    const urlTimer = window.setTimeout(() => {
      syncWorkspaceTabUrl(tabId);
    }, 0);
    persistWorkspaceView(project.id, tabId);
    return () => window.clearTimeout(urlTimer);
  }, [project.id, snapshot.activeTabId]);

  function fallbackActiveTabId(
    remaining: { id: string; type: string }[],
    closedId: string,
    wasActive: boolean,
    currentActive: string,
  ): string {
    if (!wasActive) return currentActive;
    const prev = previousActiveTabIdRef.current;
    if (prev && prev !== closedId && remaining.some((t) => t.id === prev)) {
      return prev;
    }
    const nonMap = [...remaining].reverse().find((t) => t.type !== "map");
    if (nonMap) return nonMap.id;
    return remaining.find((t) => t.type === "map")?.id || remaining[0]!.id;
  }

  // Home → Templates: add Design tab from applyTemplate deep link (once).
  const appliedTemplateRef = useRef<string | null>(null);
  useEffect(() => {
    if (!initialApplyTemplateId) return;
    if (appliedTemplateRef.current === initialApplyTemplateId) return;
    appliedTemplateRef.current = initialApplyTemplateId;
    let cancelled = false;
    (async () => {
      const { resolveLibraryTemplate } = await import("@/lib/template-library");
      const tpl = await resolveLibraryTemplate(initialApplyTemplateId);
      if (cancelled || !tpl?.layout) {
        toast(
          tpl
            ? "Template has no layout"
            : "Template not found — it may be private to another account",
        );
        return;
      }
      updateSnapshot((s) => {
        const tabNew = designTabFromStaticTemplate(tpl.layout!, {
          title: tpl.name,
        });
        return {
          ...s,
          tabs: [...s.tabs, tabNew],
          activeTabId: tabNew.id,
          viewMode: "board-full" as const,
        };
      });
      toast(`Added “${tpl.name}” Design tab`);
      // Drop applyTemplate from the URL so refresh does not duplicate.
      try {
        const url = new URL(window.location.href);
        url.searchParams.delete("applyTemplate");
        window.history.replaceState({}, "", url.toString());
      } catch {
        /* ignore */
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- apply once on open
  }, [initialApplyTemplateId]);

  // Legacy projects: copy shared mapUi styles onto each map once, then keep them independent.
  useEffect(() => {
    const id = window.setTimeout(() => {
      updateSnapshot(
        (prev) => bakeFactoryPointRadiiFromPresets(ensurePerMapLayerStyles(prev)),
        { history: false },
      );
    }, 0);
    return () => window.clearTimeout(id);
  }, [project.id, updateSnapshot]);

  // Live catalog updates: rematerialize Tier III clips flagged LIVE_SOURCE_UPDATED.
  const liveRematerializedFor = useRef<string | null>(null);
  useEffect(() => {
    if (liveRematerializedFor.current === project.id) return;
    const stale = (project.layers || []).filter(
      (l) =>
        l.error_code === "LIVE_SOURCE_UPDATED" &&
        (l.status === "clipped" || l.status === "ready"),
    );
    if (!stale.length) {
      liveRematerializedFor.current = project.id;
      return;
    }
    liveRematerializedFor.current = project.id;
    let cancelled = false;
    const controller = new AbortController();
    const timer = window.setTimeout(
      () => controller.abort(),
      Math.max(120_000, stale.length * 120_000),
    );
    void (async () => {
      try {
        setClipBusy(true);
        const clipped = await clipLayersApi(
          project.id,
          stale.map((l) => l.id),
          controller.signal,
        );
        if (cancelled) return;
        setProject((p) => mergeProjectLayers(p, clipped.layers));
        setFitToken((n) => n + 1);
        toast("Live data refreshed — study-area clips updated");
      } catch (err) {
        if (!cancelled) {
          toast(
            controller.signal.aborted
              ? "Live clip timed out"
              : err instanceof Error
                ? err.message
                : "Could not refresh live layer clips",
          );
        }
      } finally {
        window.clearTimeout(timer);
        if (!cancelled) setClipBusy(false);
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once on project open
  }, [project.id]);

  // Effect A: load/materialize geojson — always from map tab stack(s).
  // Design tabs have empty mapBlocks; embeds still need layer GeoJSON on reload.
  const geoSourceMapTab =
    snapshot.tabs.find((t) => t.type === "map" && t.mapBlocks.length > 0) ||
    snapshot.tabs.find((t) => t.type === "map") ||
    null;
  const geoSourceMap =
    geoSourceMapTab?.mapBlocks.find((m) => isBoardBlockVisible(snapshot, m.id)) ||
    geoSourceMapTab?.mapBlocks[0] ||
    (tab.type === "map" ? mapCard : null);
  // Union layer IDs across all map blocks so Design embeds stay filled on reload.
  const stackIdsKey = [
    ...new Set(
      snapshot.tabs
        .filter((t) => t.type === "map")
        .flatMap((t) => t.mapBlocks)
        .flatMap((m) => stackFromMap(m).map((s) => s.projectLayerId)),
    ),
  ].join(",");
  const filterCondKey = (geoSourceMapTab?.layerBlocks || tab.layerBlocks)
    .filter((b) => b.kind === "filter")
    .map(
      (b) =>
        `${b.derivedLayerId || b.projectLayerId}:${b.sourceLayerId}:${conditionKey(b.condition)}`,
    )
    .join("|");

  const workflowGeoBusy = Object.keys(workflowPreviewGeo).length > 0;

  useEffect(() => {
    const layerIds = stackIdsKey ? stackIdsKey.split(",").filter(Boolean) : [];
    if (!layerIds.length) return;
    if (workflowGeoBusy) return;
    const filterBlocks = (
      geoSourceMapTab?.layerBlocks || tab.layerBlocks
    ).filter((b) => b.kind === "filter");
    // Prefer stack order/metadata from the primary geo source map when present.
    const stackById = new Map(
      (geoSourceMap ? stackFromMap(geoSourceMap) : []).map((s) => [
        s.projectLayerId,
        s,
      ]),
    );
    const stack = layerIds.map(
      (id) => stackById.get(id) || { projectLayerId: id, visible: true },
    );
    let cancelled = false;
    const parent = new AbortController();
    const transientIds: string[] = [];
    (async () => {
      const nextFc: Record<
        string,
        import("@/lib/layer-filter").FeatureCollection | undefined
      > = {};
      const nextStatus: Record<string, "loading" | "ready" | "empty" | "error"> =
        {};
      const nextErrors: Record<string, string> = {};
      const pending = stack.filter((entry) => {
        const id = entry.projectLayerId;
        if (clipPendingIdsRef.current.has(id)) return false;
        const loaded = geojsonByLayer[id]?.features?.length ?? 0;
        if (loaded > 0) return false;
        const known =
          project.layers?.find((layer) => layer.id === id)?.feature_count ?? 0;
        if (geojsonByLayer[id] && known === 0) return false;
        return true;
      });
      if (!pending.length || cancelled) return;
      let cursor = 0;
      const loadOne = async (entry: (typeof pending)[number]) => {
        const id = entry.projectLayerId;
        nextStatus[id] = "loading";
        const filter = filterBlocks.find(
          (b) =>
            (b.derivedLayerId === id || b.projectLayerId === id) &&
            b.kind === "filter" &&
            b.sourceLayerId &&
            b.condition,
        );
        try {
          const pl = project.layers?.find((l) => l.id === id);
          if (isViewportTileLayer(pl)) {
            nextFc[id] = extentFeatureCollection(pl?.extent);
            nextStatus[id] = "ready";
            return;
          }
          if (filter?.sourceLayerId && filter.condition) {
            const own = await fetchLayerGeojsonResilient(
              project.id,
              id,
              parent.signal,
            );
            if (cancelled) return;
            if (own?.displayMode === "tiles") {
              nextFc[id] = extentFeatureCollection(pl?.extent);
              nextStatus[id] = "ready";
              return;
            }
            if ((own?.features?.length || 0) > 0) {
              nextFc[id] = own as import("@/lib/layer-filter").FeatureCollection;
              nextStatus[id] = "ready";
              return;
            }
            const known = Number(own?.featureCount ?? pl?.feature_count ?? 0);
            if (known > 0) {
              nextStatus[id] = "error";
              nextErrors[id] =
                humanLayerMessage(own?.errorMessage) ||
                "The filtered layer did not load";
            } else {
              nextStatus[id] = "empty";
              nextErrors[id] = "No features matched that filter";
            }
          } else {
            const pl = project.layers?.find((l) => l.id === id);
            if (isRasterProjectLayer(pl)) {
              nextFc[id] = { type: "FeatureCollection", features: [] };
              const errRaw = humanLayerMessage(pl?.error_message) || "";
              if (pl?.status === "error") {
                nextStatus[id] = "error";
                nextErrors[id] = errRaw || "Raster window failed";
              } else if (rasterClipIsEmpty(pl?.error_code, pl?.error_message)) {
                nextStatus[id] = "empty";
                nextErrors[id] =
                  errRaw || "No raster cells intersect the study area";
              } else if (
                (pl?.feature_count ?? 0) > 0 ||
                pl?.status === "clipped" ||
                pl?.status === "ready"
              ) {
                nextStatus[id] = "ready";
              } else {
                // Still saving the window. A zero count is not an empty raster.
                delete nextStatus[id];
              }
              return;
            }
            if (isViewportTileLayer(pl)) {
              nextFc[id] = extentFeatureCollection(pl?.extent);
              nextStatus[id] = "ready";
              return;
            }
            const payload = await fetchLayerGeojsonResilient(
              project.id,
              id,
              parent.signal,
            );
            if (cancelled) return;
            nextFc[id] =
              payload as import("@/lib/layer-filter").FeatureCollection;
            const n = payload.features?.length || 0;
            const errCode = payload.errorCode || "";
            const errRaw = humanLayerMessage(payload.errorMessage) || "";
            if (payload.displayMode === "tiles") {
              nextFc[id] = extentFeatureCollection(pl?.extent);
              nextStatus[id] = "ready";
              return;
            }
            if (payload.coverageKind === "raster") {
              nextFc[id] = { type: "FeatureCollection", features: [] };
              if (payload.status === "error") {
                nextStatus[id] = "error";
                nextErrors[id] = errRaw || "Raster window failed";
              } else if (rasterClipIsEmpty(errCode, payload.errorMessage)) {
                nextStatus[id] = "empty";
                nextErrors[id] =
                  errRaw || "No raster cells intersect the study area";
              } else if (
                (payload.featureCount ?? 0) > 0 ||
                payload.empty === false ||
                payload.status === "clipped" ||
                payload.status === "ready"
              ) {
                nextStatus[id] = "ready";
              } else {
                delete nextStatus[id];
              }
              return;
            }
            const plCount =
              project.layers?.find((l) => l.id === id)?.feature_count ?? 0;
            if (errCode === "EMPTY_CLIP" || ((payload.empty || n === 0) && !errCode)) {
              // Project layer reports features but map payload is empty — reload/clip failed.
              if (plCount > 0 && n === 0) {
                nextStatus[id] = "error";
                nextErrors[id] =
                  errRaw ||
                  "Layer has features but map data is missing — retry clip";
              } else {
                nextStatus[id] = "empty";
                nextErrors[id] =
                  errRaw || "No features intersect the study area";
              }
            } else if (errCode === "NOT_CLIPPED" && n === 0) {
              nextStatus[id] = "empty";
              nextErrors[id] =
                errRaw || "Layer has not been clipped to the study area yet";
            } else if (errRaw && n === 0) {
              nextStatus[id] = "error";
              nextErrors[id] = errCode ? `${errCode}: ${errRaw}` : errRaw;
            } else if (n === 0) {
              nextStatus[id] = "empty";
              nextErrors[id] = "No features intersect the study area";
            } else {
              nextStatus[id] = "ready";
            }
          }
        } catch (err) {
          if (cancelled || parent.signal.aborted) return;
          if (isTransientMapLoadError(err)) {
            delete nextStatus[id];
            transientIds.push(id);
            return;
          }
          nextStatus[id] = "error";
          nextErrors[id] =
            err instanceof Error ? err.message : "Failed to load layer";
        }
      };
      const workers = Math.min(4, pending.length);
      await Promise.all(
        Array.from({ length: workers }, async () => {
          while (!cancelled && !parent.signal.aborted) {
            const index = cursor;
            cursor += 1;
            const entry = pending[index];
            if (!entry) return;
            await loadOne(entry);
          }
        }),
      );
      if (cancelled) return;
      const showConnectionError = mapLoadAttemptRef.current >= 4;
      if (showConnectionError) {
        for (const id of transientIds) nextStatus[id] = "error";
      }
      if (transientIds.length) {
        window.clearTimeout(mapGeoRetryTimerRef.current);
        if (!showConnectionError) mapLoadAttemptRef.current += 1;
        mapGeoRetryTimerRef.current = window.setTimeout(() => {
          if (!cancelled) setMapGeoAttempt((n) => n + 1);
        }, showConnectionError ? 8000 : 1200);
      }
      setGeojsonByLayer((prev) => ({ ...prev, ...nextFc }));
      setOverlayStatus((prev) => {
        const next = { ...prev, ...nextStatus };
        if (!showConnectionError) {
          for (const id of transientIds) {
            if (next[id] === "error") delete next[id];
          }
        }
        return next;
      });
      setOverlayErrors((prev) => {
        const next = { ...prev, ...nextErrors };
        for (const id of Object.keys(nextFc)) delete next[id];
        for (const id of transientIds) {
          if (showConnectionError) next[id] = MAP_DATA_UNAVAILABLE;
          else delete next[id];
        }
        return next;
      });
    })();
    return () => {
      cancelled = true;
      parent.abort();
      window.clearTimeout(mapGeoRetryTimerRef.current);
    };
    // Intentionally omit geojsonByLayer / mapUi / visibility
    // Re-run when workflow preview geo clears so project layers reload.
    // mapGeoAttempt retries a dropped connection without a manual Retry.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    project.id,
    stackIdsKey,
    filterCondKey,
    workflowGeoBusy,
    mapGeoAttempt,
  ]);

  useEffect(() => {
    const kick = () => {
      mapLoadAttemptRef.current = 0;
      setMapGeoAttempt((n) => n + 1);
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") kick();
    };
    window.addEventListener("online", kick);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("online", kick);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  // Effect B: build overlays from cached geojson + styles/highlights (no refetch).
  // Per-map styles; Design gets every map card tagged so embeds stay independent.
  const overlaySyncKey = useMemo(
    () =>
      overlaySyncFingerprint(
        snapshot,
        mapCard,
        geojsonByLayer as Record<string, unknown>,
        project.layers,
      ),
    [snapshot, mapCard, geojsonByLayer, project.layers],
  );

  useEffect(() => {
    const mapTabs = snapshot.tabs.filter((t) => t.type === "map");
    const maps = mapTabs
      .flatMap((t) => t.mapBlocks)
      .filter((m) => isBoardBlockVisible(snapshot, m.id));
    const list =
      maps.length > 0
        ? maps
        : mapCard
          ? [mapCard]
          : [];
    if (!list.length) {
      const id = window.setTimeout(() => {
        setOverlays((prev) => (prev.length ? [] : prev));
        setDesignOverlays((prev) => (prev.length ? [] : prev));
      }, 0);
      return () => window.clearTimeout(id);
    }
    const mapUi = snapshot.mapUi || {
      layerStyles: {},
      highlightedFeatureIndicesByLayer: {},
    };

    const nextAll: MapOverlay[] = [];
    for (const map of list) {
      const stack = stackFromMap(map);
      const styles = resolveMapLayerStyles(map, mapUi);
      // Map card list is top→bottom (stack[0] = top of list). MapLibre paints
      // last-added on top, so build overlays bottom→top. Prefer map.stack over
      // global mapUi.stackOrder — the latter drifts after Turn Into Map / Frame
      // remounts and used to flip draw order when the map view remounted.
      const ordered = [...stack].reverse();
      const markerOverlays: MapOverlay[] = [];
      const tileSlot = new Map<string, number>();
      for (const entry of stack) {
        const candidate = (project.layers || []).find(
          (l) => l.id === entry.projectLayerId,
        );
        if (!isViewportTileLayer(candidate)) continue;
        tileSlot.set(entry.projectLayerId, tileSlot.size);
      }

      for (const entry of ordered) {
        const pl = (project.layers || []).find(
          (l) => l.id === entry.projectLayerId,
        );
        if (isImageProjectLayer(pl)) {
          if ((pl?.feature_count ?? 0) > 0 && (pl?.image_tile_template || project.id)) {
            const opacity = resolveMapBlockOpacity(
              map,
              mapUi,
              entry.projectLayerId,
            );
            nextAll.push({
              id: `ov-${map.id}-${entry.projectLayerId}`,
              kind: "image",
              rasterTiles: [rasterLayerTileTemplate(project.id, entry.projectLayerId)],
              imageServiceUrl: pl?.image_tile_template || undefined,
              rasterResampling: "linear",
              mapBlockId: map.id,
              projectLayerId: entry.projectLayerId,
              title: entry.title || pl?.display_title || entry.projectLayerId,
              data: { type: "FeatureCollection", features: [] },
              visible: entry.visible !== false,
              style: {
                opacityMultiplier: opacity ?? 0.85,
              } as LayerStyleSpec,
            });
          }
          continue;
        }
        if (isRasterProjectLayer(pl)) {
          if ((pl?.feature_count ?? 0) > 0) {
            const opacity = resolveMapBlockOpacity(
              map,
              mapUi,
              entry.projectLayerId,
            );
            const renderMode =
              map.rasterRender?.[entry.projectLayerId] === "wide"
                ? "wide"
                : "close";
            const ramp = map.rasterRamp?.[entry.projectLayerId];
            nextAll.push({
              id: `ov-${map.id}-${entry.projectLayerId}`,
              kind: "raster",
              rasterTiles: [
                rasterLayerTileTemplate(
                  project.id,
                  entry.projectLayerId,
                  renderMode,
                  ramp,
                ),
              ],
              rasterRender: renderMode,
              rasterNativeZoom: pl?.tile_min_zoom ?? undefined,
              mapBlockId: map.id,
              projectLayerId: entry.projectLayerId,
              title:
                entry.title ||
                pl?.display_title ||
                entry.projectLayerId,
              lineage: pl?.lineage ?? null,
              data: { type: "FeatureCollection", features: [] },
              visible: entry.visible !== false,
              style: {
                opacityMultiplier: opacity ?? 0.85,
              } as LayerStyleSpec,
            });
          }
          continue;
        }
        if (isViewportTileLayer(pl)) {
          const opacity = resolveMapBlockOpacity(
            map,
            mapUi,
            entry.projectLayerId,
          );
          const lod = mapUi.displayLodByLayer?.[entry.projectLayerId] || "fast";
          const detailed = lod === "detail" || lod === "full";
          const slot = tileSlot.get(entry.projectLayerId) ?? 0;
          const preset = viewportTileStyle(pl?.geometry_kind, slot);
          const saved = styles[entry.projectLayerId];
          const fallback =
            saved && !isFactoryLayerFill(saved)
              ? {
                  ...preset,
                  ...saved,
                  geometry: preset.geometry,
                  simple: {
                    ...preset.simple,
                    ...saved.simple,
                    fillColor: saved.simple.fillColor,
                    strokeColor: saved.simple.strokeColor || preset.simple.strokeColor,
                  },
                }
              : preset;
          const style: LayerStyleSpec =
            opacity != null ? applyOpacityToStyle(fallback, opacity) : fallback;
          nextAll.push({
            id: `ov-${map.id}-${entry.projectLayerId}${detailed ? "-detail" : ""}-v10`,
            kind: "vector",
            vectorGeometry: viewportPaint(pl?.geometry_kind),
            vectorDetail: detailed,
            tileMinZoom: pl?.tile_min_zoom ?? viewportTileMinZoom(pl?.geometry_kind),
            vectorTiles: [
              vectorLayerTileTemplate(project.id, entry.projectLayerId) +
                (detailed ? "&detail=1" : "") +
                tileAttributeQuery(saved),
            ],
            mapBlockId: map.id,
            projectLayerId: entry.projectLayerId,
            title:
              entry.title ||
              pl?.display_title ||
              entry.projectLayerId,
            cardTemplate: parseCardTemplate(pl?.card_template),
            data: extentFeatureCollection(pl?.extent),
            visible: entry.visible !== false,
            style,
          });
          continue;
        }
        const data = geojsonByLayer[entry.projectLayerId];
        if (!data) continue;
        const baseStyle = styles[entry.projectLayerId];
        const opacity = resolveMapBlockOpacity(
          map,
          mapUi,
          entry.projectLayerId,
        );
        const layerRow = (project.layers || []).find(
          (l) => l.id === entry.projectLayerId,
        );
        const inferred = styleGeometryFromLayerKind(
          inferGeometryKindForLayer(layerRow, data),
        );
        const fallback = coerceStyleForPointFeatures(
          migrateLegacyDefaultLayerStyle(
            baseStyle || defaultLayerStyle(inferred),
          ),
          inferred,
        );
        const style: LayerStyleSpec =
          opacity != null
            ? applyOpacityToStyle(fallback, opacity)
            : { ...fallback, opacityMultiplier: 1 };
        nextAll.push({
          id: `ov-${map.id}-${entry.projectLayerId}`,
          mapBlockId: map.id,
          projectLayerId: entry.projectLayerId,
          title:
            entry.title ||
            layerRow?.display_title ||
            entry.projectLayerId,
          cardTemplate: parseCardTemplate(layerRow?.card_template),
          data: data as MapOverlay["data"],
          visible: entry.visible !== false,
          style,
          highlightIndices:
            mapUi.highlightedFeatureIndicesByLayer[entry.projectLayerId] || [],
          sourceDetail: false,
        });

        const markersCfg = map.layerMarkers?.[entry.projectLayerId];
        if (markersCfg?.rules?.length) {
          for (const rule of markersCfg.rules) {
            if (!rule.enabled) continue;
            const points = markerPointsForRule(
              data as import("@/lib/layer-filter").FeatureCollection,
              rule,
            );
            if (!points.features.length) continue;
            markerOverlays.push({
              id: `mk-${map.id}-${entry.projectLayerId}-${rule.id}`,
              mapBlockId: map.id,
              projectLayerId: entry.projectLayerId,
              data: points as MapOverlay["data"],
              visible:
                entry.visible !== false && markersCfg.visible !== false,
              kind: "markers",
              markerStyle: rule.style,
              color: rule.style.color,
            });
          }
        }
      }
      // Markers always sit above every data layer regardless of stack order.
      nextAll.push(...markerOverlays);
    }

    const layersById = new Map(
      (project.layers || []).map((layer) => [layer.id, layer]),
    );
    for (const ov of nextAll) {
      const row = ov.projectLayerId
        ? layersById.get(ov.projectLayerId)
        : undefined;
      ov.sourceLine = row ? frameLayerSourceLine(row) || undefined : undefined;
    }

    const id = window.setTimeout(() => {
      // Design, Frames, and Storymap inserts use the same overlays as the map
      // card, including raster tiles and the stored color ramp.
      const forDesign = nextAll;
      setDesignOverlays((prev) =>
        overlaysEqual(prev, forDesign) ? prev : forDesign,
      );
      const forActive = nextAll.filter((o) => o.mapBlockId === mapCard.id);
      setOverlays((prev) =>
        overlaysEqual(prev, forActive) ? prev : forActive,
      );
    }, 0);
    return () => window.clearTimeout(id);
    // overlaySyncKey is the content fingerprint (stacks/styles/geo counts).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [overlaySyncKey]);

  useEffect(() => {
    persistBlockedRef.current = persistBlocked;
  }, [persistBlocked]);
  useEffect(() => {
    projectIdRef.current = project.id;
  }, [project.id]);
  function workspaceNeedsSave() {
    if (persistBlockedRef.current) return false;
    if (
      skipNextSaveRef.current &&
      persistTickRef.current === lastSavedTickRef.current
    ) {
      return false;
    }
    return persistTickRef.current !== lastSavedTickRef.current;
  }

  function postWorkspaceSnapshot(opts?: {
    keepalive?: boolean;
    snapshotJson?: string;
  }) {
    const snapshotJson =
      opts?.snapshotJson ??
      JSON.stringify(withEphemeralPanesClosed(snapshotRef.current));
    const expected = JSON.stringify(workspaceUpdatedAtRef.current || undefined);
    const body = `{"snapshot":${snapshotJson}${
      expected ? `,"expectedUpdatedAt":${expected}` : ""
    }}`;
    // Chrome keepalive / sendBeacon cap is ~64KiB. Real workbooks exceed that;
    // the debounced PUT (no keepalive) is the production write path.
    const keepalive = Boolean(opts?.keepalive) && body.length < 50_000;
    return fetch(`/api/projects/${projectIdRef.current}/workspace`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body,
      keepalive,
    });
  }

  async function runWorkspaceSave(opts?: {
    quiet?: boolean;
    staleRetry?: boolean;
  }): Promise<boolean> {
    if (persistBlockedRef.current) return false;
    if (layerAddsInFlightRef.current > 0) return false;
    if (skipNextSaveRef.current) {
      skipNextSaveRef.current = false;
      if (persistTickRef.current === lastSavedTickRef.current) return true;
    }
    if (saveInFlightRef.current) {
      saveQueuedRef.current = true;
      return false;
    }
    const tick = persistTickRef.current;
    const snapshotJson = JSON.stringify(
      withEphemeralPanesClosed(snapshotRef.current),
    );
    const accepted = lastSavedSnapshotRef.current;
    // Opening a tab touches the board several times without changing it. Each
    // touch used to write the whole project again.
    if (
      accepted &&
      accepted.updatedAt === workspaceUpdatedAtRef.current &&
      accepted.json === snapshotJson
    ) {
      lastSavedTickRef.current = tick;
      if (!opts?.quiet) setSaveState("saved");
      return true;
    }
    saveInFlightRef.current = true;
    if (!opts?.quiet) setSaveState("saving");
    let retryStale = false;
    try {
      const res = await postWorkspaceSnapshot({ snapshotJson });
      if (res.status === 409) {
        const errBody = await res.json().catch(() => ({}));
        const stale = errBody?.detail?.code === "STALE_WORKSPACE";
        // Overlapping tab-switch / hydrate PUTs often share one etag. Refresh
        // once. A second 409 is a real conflict (toast below).
        if (stale && !opts?.staleRetry) {
          try {
            const fresh = await fetch(
              `/api/projects/${projectIdRef.current}/workspace`,
              { credentials: "same-origin" },
            );
            if (fresh.ok) {
              const data = (await fresh.json().catch(() => ({}))) as {
                updatedAt?: string | null;
                snapshot?: { removedProjectLayerIds?: unknown };
              };
              const serverRemoved = Array.isArray(
                data.snapshot?.removedProjectLayerIds,
              )
                ? data.snapshot.removedProjectLayerIds.filter(
                    (id): id is string => typeof id === "string" && id.length > 0,
                  )
                : [];
              const localRemoved = new Set(
                snapshotRef.current.removedProjectLayerIds || [],
              );
              // This tab reloaded the board from before the delete. Writing it
              // again would put the layer back. Take the saved board instead.
              if (
                serverRemoved.some((id) => !localRemoved.has(id)) &&
                persistTickRef.current === tick &&
                data.snapshot &&
                typeof data.snapshot === "object"
              ) {
                if (typeof data.updatedAt === "string") {
                  workspaceUpdatedAtRef.current = data.updatedAt;
                }
                const adopted = normalizeSnapshot(data.snapshot);
                skipNextSaveRef.current = true;
                lastSavedTickRef.current = persistTickRef.current;
                snapshotRef.current = adopted;
                setSnapshot(adopted);
                if (!opts?.quiet) setSaveState("saved");
                return true;
              }
              if (typeof data.updatedAt === "string") {
                workspaceUpdatedAtRef.current = data.updatedAt;
              }
              retryStale = true;
              return false;
            }
          } catch {
            /* fall through to toast */
          }
        }
        if (saveQueuedRef.current) return false;
        if (
          stale &&
          persistTickRef.current === tick
        ) {
          try {
            const fresh = await fetch(
              `/api/projects/${projectIdRef.current}/workspace`,
              { credentials: "same-origin" },
            );
            if (fresh.ok) {
              const data = (await fresh.json().catch(() => ({}))) as {
                updatedAt?: string | null;
                snapshot?: unknown;
              };
              if (data.snapshot && typeof data.snapshot === "object") {
                if (typeof data.updatedAt === "string") {
                  workspaceUpdatedAtRef.current = data.updatedAt;
                }
                const adopted = normalizeSnapshot(data.snapshot);
                skipNextSaveRef.current = true;
                lastSavedTickRef.current = persistTickRef.current;
                snapshotRef.current = adopted;
                setSnapshot(adopted);
                if (!opts?.quiet) setSaveState("saved");
                return true;
              }
            }
          } catch {
            /* fall through to toast */
          }
        }
        if (!opts?.quiet) {
          setSaveState("error");
          toast(
            stale
              ? "Couldn't save. Reload this project."
              : "Save blocked: server refused to overwrite a richer workspace. Reload the project.",
          );
        }
        return false;
      }
      if (res.status === 400) {
        const errBody = (await res.json().catch(() => ({}))) as { detail?: unknown };
        if (errBody.detail === "Workspace save was interrupted.") {
          saveQueuedRef.current = true;
          return false;
        }
      }
      if (!res.ok) {
        if (!opts?.quiet && document.visibilityState !== "hidden") setSaveState("error");
        return false;
      }
      const saved = (await res.json().catch(() => ({}))) as {
        updatedAt?: string;
        snapshot?: { removedProjectLayerIds?: unknown };
      };
      if (typeof saved.updatedAt === "string") {
        workspaceUpdatedAtRef.current = saved.updatedAt;
        lastSavedSnapshotRef.current = {
          json: snapshotJson,
          updatedAt: saved.updatedAt,
        };
      }
      lastSavedTickRef.current = tick;
      if (persistTickRef.current !== tick) {
        // Newer edits landed during the PUT. snapshotRef already has them —
        // stay on Saving and write again. Do not flash Unsaved.
        saveQueuedRef.current = true;
        return false;
      }
      const serverRemoved = Array.isArray(saved.snapshot?.removedProjectLayerIds)
        ? saved.snapshot.removedProjectLayerIds.filter(
            (id): id is string => typeof id === "string" && id.length > 0,
          )
        : [];
      const localRemoved = new Set(snapshotRef.current.removedProjectLayerIds || []);
      const extraRemoved = serverRemoved.filter((id) => !localRemoved.has(id));
      if (extraRemoved.length) {
        let next = snapshotRef.current;
        for (const id of extraRemoved) next = forgetProjectLayerInSnapshot(next, id);
        if (next !== snapshotRef.current) {
          skipNextSaveRef.current = true;
          snapshotRef.current = next;
          setSnapshot(next);
        }
      }
      if (!opts?.quiet) setSaveState("saved");
      return true;
    } catch {
      // A reload aborts the request. The page that is going away must not
      // record Save Failed; the page that stays will write again.
      if (!opts?.quiet && document.visibilityState !== "hidden") setSaveState("error");
      return false;
    } finally {
      saveInFlightRef.current = false;
      if (retryStale) {
        if (saveTimer.current) clearTimeout(saveTimer.current);
        saveTimer.current = setTimeout(() => {
          void runWorkspaceSave({ ...opts, staleRetry: true });
        }, 0);
      } else if (saveQueuedRef.current) {
        saveQueuedRef.current = false;
        if (saveTimer.current) clearTimeout(saveTimer.current);
        saveTimer.current = setTimeout(() => {
          void runWorkspaceSave(opts);
        }, 200);
      }
    }
  }

  // Debounced persist — never call from inside setState updaters.
  // Depend on persistTick, not snapshot identity: mapCamera writes clone
  // tabs via normalizeSnapshot and used to loop setSaveState("dirty").
  // Latest snapshot always wins; coalesce in-flight PUTs instead of cancelling.
  useEffect(() => {
    if (persistBlocked) {
      return;
    }
    const id = window.setTimeout(() => {
      if (skipNextSaveRef.current) {
        skipNextSaveRef.current = false;
        if (persistTickRef.current === lastSavedTickRef.current) {
          return;
        }
      }
      if (saveInFlightRef.current) {
        saveQueuedRef.current = true;
        return;
      }
      setSaveState((prev) =>
        prev === "saving" || prev === "dirty" ? prev : "dirty",
      );
      if (saveTimer.current) clearTimeout(saveTimer.current);
      saveTimer.current = setTimeout(() => {
        void runWorkspaceSave();
      }, 650);
    }, 0);
    return () => {
      window.clearTimeout(id);
    };
    // runWorkspaceSave reads snapshot/tick refs; do not re-bind on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [persistTick, project.id, persistBlocked]);

  /** Immediate workspace PUT (Storymap save → preview / publish). */
  const flushWorkspaceSave = useCallback(async (): Promise<boolean> => {
    if (persistBlocked) {
      toast("Saving is paused until you confirm the empty board or reload.");
      return false;
    }
    await new Promise<void>((r) => setTimeout(r, 0));
    if (saveTimer.current) {
      clearTimeout(saveTimer.current);
      saveTimer.current = null;
    }
    const deadline = Date.now() + 8000;
    while (Date.now() < deadline) {
      if (
        persistTickRef.current === lastSavedTickRef.current &&
        !saveInFlightRef.current
      ) {
        return true;
      }
      const ok = await runWorkspaceSave();
      if (ok && persistTickRef.current === lastSavedTickRef.current) return true;
      await new Promise<void>((r) => setTimeout(r, 50));
    }
    return persistTickRef.current === lastSavedTickRef.current;
  }, [persistBlocked]);

  const openTabKey = [
    snapshot.activeTabId,
    snapshot.tabs.map((tab) => tab.id).join(","),
    (snapshot.libraryTabs || []).map((tab) => tab.id).join(","),
    (snapshot.boardRemovedIds || []).join(","),
    (snapshot.removedProjectLayerIds || []).join(","),
  ].join("|");
  useEffect(() => {
    if (persistBlocked) return;
    const timer = window.setTimeout(() => {
      void flushWorkspaceSave();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [openTabKey, persistBlocked, flushWorkspaceSave]);

  useEffect(() => {
    const send = () => {
      if (leaveSaveStartedRef.current) return;
      if (!workspaceNeedsSave() && !saveInFlightRef.current) return;
      leaveSaveStartedRef.current = true;
      if (saveTimer.current) {
        clearTimeout(saveTimer.current);
        saveTimer.current = null;
      }
      // The save already in flight can still be the board from before a
      // delete. Send the latest snapshot once; the server keeps the deletion.
      void postWorkspaceSnapshot({ keepalive: true });
    };
    const onHide = () => {
      if (document.visibilityState !== "hidden") {
        leaveSaveStartedRef.current = false;
        return;
      }
      send();
    };
    window.addEventListener("pagehide", send);
    document.addEventListener("visibilitychange", onHide);
    return () => {
      window.removeEventListener("pagehide", send);
      document.removeEventListener("visibilitychange", onHide);
    };
  }, []);

  useEffect(() => {
    return () => {
      if (leaveSaveStartedRef.current) return;
      if (!workspaceNeedsSave()) return;
      leaveSaveStartedRef.current = true;
      if (saveTimer.current) {
        clearTimeout(saveTimer.current);
        saveTimer.current = null;
      }
      void postWorkspaceSnapshot({ keepalive: true });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project.id]);

  // Put an analysis result back on its stack when a save kept the panel
  // and dropped the row. Runs after paint so it does not set state in the effect.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const live = snapshotRef.current;
      const missing = (live.tabs || []).some((tab) =>
        (tab.mapBlocks || []).some((map) => {
          const id =
            map.kind === "analysis" ? map.analysisPanel?.resultLayerId || "" : "";
          if (!id) return false;
          return !(map.stack || []).some((entry) => entry.projectLayerId === id);
        }),
      );
      if (!missing) return;
      updateSnapshot((current) => ({
        ...current,
        tabs: current.tabs.map((tab) => ({
          ...tab,
          mapBlocks: tab.mapBlocks.map((map) => {
            const id =
              map.kind === "analysis"
                ? map.analysisPanel?.resultLayerId || ""
                : "";
            if (
              !id ||
              (map.stack || []).some((entry) => entry.projectLayerId === id)
            ) {
              return map;
            }
            const stackWasEmpty = !(map.stack || []).length;
            const stack = [
              { projectLayerId: id, visible: true },
              ...(map.stack || []),
            ];
            const sourceB = map.analysisPanel?.sourceBLayerId || "";
            if (
              stackWasEmpty &&
              sourceB &&
              sourceB !== id &&
              !stack.some((entry) => entry.projectLayerId === sourceB)
            ) {
              stack.push({ projectLayerId: sourceB, visible: true });
            }
            return {
              ...map,
              stack,
              overlayLayerIds: stack.map((entry) => entry.projectLayerId),
            };
          }),
        })),
      }));
    }, 0);
    return () => window.clearTimeout(timer);
  }, [snapshot]);

  // Finish an explicit delete (the id is in removedProjectLayerIds).
  // A layer that is simply not on the map stays. Plug-in inputs and saved
  // presets often have no card, and adding a catalog layer must not vanish
  // on the next load. Skip when the board itself never loaded, so a failed
  // hydrate cannot wipe every row.
  useEffect(() => {
    if (persistBlocked || prunedOrphanLayers.current) return;
    const keep = projectLayerIdsInWorkspace(snapshot);
    const layers = project.layers || [];
    const boardLoaded = (snapshot.tabs || []).some(
      (t) =>
        t.type === "map" &&
        ((t.mapBlocks || []).length > 0 || (t.layerBlocks || []).length > 0),
    );
    if (keep.size === 0 && layers.length > 0 && !boardLoaded) return;
    const gone = new Set(snapshot.removedProjectLayerIds || []);
    for (const id of gone) removedLayerIdsRef.current.add(id);
    const orphans = layers
      .filter(
        (layer) =>
          !keep.has(layer.id) &&
          !gone.has(layer.id) &&
          !layerSurvivesOrphanPrune(layer),
      )
      .map((layer) => layer.id);
    const stillThere = layers.filter((layer) => gone.has(layer.id)).map((layer) => layer.id);
    const timer = window.setTimeout(() => {
      prunedOrphanLayers.current = true;
      if (gone.size) {
        setProject((current) => {
          const rows = current.layers || [];
          const next = rows.filter((layer) => !gone.has(layer.id));
          if (next.length === rows.length) return current;
          return {
            ...current,
            layers: next,
            layer_count: next.length,
          };
        });
      }
      const drop = [...new Set([...orphans, ...stillThere])];
      if (drop.length) deleteProjectLayersFromServer(drop);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [persistBlocked, snapshot, project.layers, project.id]);

  // Opening Add Layer catches rows deleted earlier in this session. The load
  // prune above runs once, and Add Layer itself must not re-delete a layer
  // that is still being saved onto the board.
  useEffect(() => {
    if (!addLayerOpen) {
      addLayerPrunedOnOpen.current = false;
      return;
    }
    if (addLayerPrunedOnOpen.current) return;
    const timer = window.setTimeout(() => {
      addLayerPrunedOnOpen.current = true;
      const live = snapshotRef.current;
      const keep = projectLayerIdsInWorkspace(live);
      const layers = project.layers || [];
      const boardLoaded = (live.tabs || []).some(
        (t) =>
          t.type === "map" &&
          ((t.mapBlocks || []).length > 0 || (t.layerBlocks || []).length > 0),
      );
      if (keep.size === 0 && layers.length > 0 && !boardLoaded) return;
      const gone = new Set(live.removedProjectLayerIds || []);
      const orphans = layers
        .filter(
          (layer) =>
            !keep.has(layer.id) &&
            !gone.has(layer.id) &&
            !layerSurvivesOrphanPrune(layer),
        )
        .map((layer) => layer.id);
      if (orphans.length) deleteProjectLayersFromServer(orphans);
    }, 0);
    return () => window.clearTimeout(timer);
    // project.layers is read when the picker opens, not on later adds.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [addLayerOpen]);

  useEffect(() => {
    function isTypingTarget(t: EventTarget | null) {
      const nodes: EventTarget[] = [];
      if (t) nodes.push(t);
      if (document.activeElement) nodes.push(document.activeElement);
      for (const node of nodes) {
        const el = node instanceof HTMLElement ? node : null;
        if (
          el?.closest(
            "input, textarea, select, [contenteditable='true'], [data-editable]",
          )
        ) {
          return true;
        }
      }
      return false;
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.code === "Space" && !isTypingTarget(e.target)) {
        spacePanRef.current = true;
        setSpacePanHeld(true);
        if (!(e.target instanceof HTMLElement && e.target.isContentEditable)) {
          e.preventDefault();
        }
      }
    }
    function onKeyUp(e: KeyboardEvent) {
      if (e.code === "Space") {
        spacePanRef.current = false;
        setSpacePanHeld(false);
      }
    }
    function onBlur() {
      spacePanRef.current = false;
      setSpacePanHeld(false);
    }
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
    };
  }, []);

  useEffect(() => {
    if (
      !layerMenuId &&
      !mapMenuOpenId &&
      !basemapOpenId &&
      !otherMenuId &&
      !stackMenuId
    )
      return;
    function onDocPointerDown(e: PointerEvent) {
      const t = e.target as HTMLElement | null;
      if (!t) return;
      if (
        layerMenuId &&
        !t.closest("[data-layer-menu]") &&
        !t.closest("[data-layer-menu-btn]") &&
        !t.closest("[data-block-menu]")
      ) {
        setLayerMenuId(null);
      }
      if (
        otherMenuId &&
        !t.closest("[data-block-menu]") &&
        !t.closest("[data-block-menu-btn]")
      ) {
        setOtherMenuId(null);
      }
      if (
        stackMenuId &&
        !t.closest("[data-stack-menu]") &&
        !t.closest("[data-stack-menu-btn]") &&
        !t.closest("[data-block-menu]")
      ) {
        setStackMenuId(null);
      }
      if (
        mapMenuOpenId &&
        !t.closest("[data-map-overflow-menu]") &&
        !t.closest("[data-block-menu]")
      ) {
        setMapMenuOpenId(null);
      }
      if (basemapOpenId && !t.closest("[data-map-basemap-panel], [data-map-chrome-menu]")) {
        setBasemapOpenId(null);
      }
    }
    document.addEventListener("pointerdown", onDocPointerDown);
    return () => document.removeEventListener("pointerdown", onDocPointerDown);
  }, [layerMenuId, mapMenuOpenId, basemapOpenId, otherMenuId, stackMenuId]);

  useEffect(() => {
    return () => {
      if (renameTimer.current) clearTimeout(renameTimer.current);
    };
  }, []);

  const toggleBoardAssetShare = useCallback(
    (opts: {
      kind: "map" | "chart" | "table";
      blockId: string;
      shared: boolean;
    }) => {
      updateSnapshot((s) => ({
        ...s,
        tabs: s.tabs.map((t) => {
          if (opts.kind === "map") {
            return {
              ...t,
              mapBlocks: (t.mapBlocks || []).map((m) =>
                m.id === opts.blockId
                  ? { ...m, sharedForStorymaps: opts.shared }
                  : m,
              ),
            };
          }
          return {
            ...t,
            otherBlocks: (t.otherBlocks || []).map((b) =>
              b.id === opts.blockId &&
              (b.type === "chart" || b.type === "table")
                ? { ...b, sharedForStorymaps: opts.shared }
                : b,
            ),
          };
        }),
      }));
      setSpatialToast(
        titleCaseWords(
          opts.shared
            ? "Shared for Storymaps in other projects"
            : "Removed from Storymap sharing",
        ),
      );
      window.setTimeout(() => setSpatialToast(null), 4000);
    },
    [updateSnapshot],
  );

  // Escape closes menus. Design undo/redo stay implicit on those surfaces.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;

      // Workspace snapshot undo (map symbology, Sheets, board). Design/Docs
      // keep their own stacks. Text fields keep native undo.
      if (
        isWorkspaceUndoChord(e) &&
        tab.type !== "design"
      ) {
        if (isNativeUndoField(target)) return;
        e.preventDefault();
        e.stopPropagation();
        undo();
        return;
      }

      if (
        matchDeleteSelection(e) &&
        tab.type !== "design" &&
        (snapshot.viewMode || "split") !== "map-full" &&
        !clipBusy &&
        !addLayerOpen &&
        !settingsOpen &&
        !contentsOpen &&
        !isNativeUndoField(target)
      ) {
        if (selectedIds.size === 0) return;
        e.preventDefault();
        e.stopPropagation();
        deleteSelectedBlocks();
        return;
      }

      if (e.key !== "Escape") return;
      if (layerMenuId || mapMenuOpenId || basemapOpenId || otherMenuId || stackMenuId) {
        setLayerMenuId(null);
        setMapMenuOpenId(null);
        setBasemapOpenId(null);
        setOtherMenuId(null);
        setStackMenuId(null);
        e.preventDefault();
        return;
      }
      if (sourceInspect) {
        setSourceInspect(null);
        e.preventDefault();
        return;
      }
      if (featureInspect.open) {
        closeFeatureInspect();
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      const panes = snapshot.panes;
      if (panes?.["spatial-tools"]?.placement === "floating") {
        updateSnapshot((s) => ({
          ...s,
          panes: {
            ...(s.panes as NonNullable<typeof s.panes>),
            "spatial-tools": {
              ...(s.panes?.["spatial-tools"] as NonNullable<
                typeof s.panes
              >["spatial-tools"]),
              placement: "closed",
            },
          },
        }));
        e.preventDefault();
        return;
      }
      if (panes?.symbology?.placement === "floating") {
        updateSnapshot((s) => ({
          ...s,
          panes: {
            ...(s.panes as NonNullable<typeof s.panes>),
            symbology: {
              ...(s.panes?.symbology as NonNullable<typeof s.panes>["symbology"]),
              placement: "closed",
            },
          },
        }), { history: false });
        e.preventDefault();
        return;
      }
      const floatingTable = (snapshot.attributeTables || []).find(
        (t) => t.placement === "float" || t.placement === "overlay",
      );
      if (floatingTable) {
        updateSnapshot((s) => ({
          ...s,
          attributeTables: (s.attributeTables || []).filter(
            (t) => t.id !== floatingTable.id,
          ),
        }));
        e.preventDefault();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [
    featureInspect.open,
    snapshot.panes,
    snapshot.attributeTables,
    updateSnapshot,
    closeFeatureInspect,
    layerMenuId,
    mapMenuOpenId,
    basemapOpenId,
    otherMenuId,
    stackMenuId,
    sourceInspect,
    tab.type,
    snapshot.viewMode,
    clipBusy,
    addLayerOpen,
    settingsOpen,
    contentsOpen,
    selectedIds,
  ]);

  function currentBoardExtent() {
    const s = snapshotRef.current;
    const owner =
      s.tabs.find((t) => t.type === "map" && t.mapBlocks.length > 0) ||
      s.tabs.find((t) => t.type === "map") ||
      activeTab(s);
    return boardExtentForBlocks([
      ...owner.mapBlocks,
      ...owner.layerBlocks,
      ...owner.otherBlocks,
    ]);
  }

  function syncBoardViewSize(w: number, h: number) {
    if (w <= 0 || h <= 0) return;
    const prev = boardViewSizeRef.current;
    if (prev.w === w && prev.h === h) return;
    boardViewSizeRef.current = { w, h };
    setBoardViewSize({ w, h });
  }

  // Keep board viewport size in sync; on first layout, center the camera on blocks
  useEffect(() => {
    const el = boardRef.current;
    if (!el) return;

    const measure = () => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      if (w <= 0 || h <= 0) return;
      const prev = boardViewSizeRef.current;
      if (prev.w === w && prev.h === h && didCenterViewRef.current) return;
      boardViewSizeRef.current = { w, h };
      setBoardViewSize({ w, h });
      if (boardAligningRef.current) return;

      if (!didCenterViewRef.current) {
        const saved = snapshotRef.current;
        if (!boardIsUnframed(saved.board)) {
          didCenterViewRef.current = true;
          updateSnapshot(
            (s) => {
              const next = clampBoard(s.board, w, h, currentBoardExtent());
              if (
                next.panX === s.board.panX &&
                next.panY === s.board.panY &&
                Math.abs(next.zoom - s.board.zoom) < 1e-9
              ) {
                return s;
              }
              return { ...s, board: next };
            },
            { history: false, persist: false },
          );
          return;
        }
        const mapTab =
          saved.tabs.find((t) => t.type === "map" && t.mapBlocks.length > 0) ||
          saved.tabs.find((t) => t.type === "map") ||
          activeTab(saved);
        const pts = [
          ...mapTab.mapBlocks
            .filter((m) => isBoardBlockVisible(saved, m.id))
            .map((b) => ({
              x: b.x,
              y: b.y,
              w: b.w || 420,
              h: b.h || 320,
            })),
          ...mapTab.layerBlocks
            .filter((b) => isBoardBlockVisible(saved, b.id))
            .map((b) => ({
              x: b.x,
              y: b.y,
              w: b.w || 200,
              h: b.h || 72,
            })),
        ];
        // Cards are not in the snapshot yet. Locking now frames empty space
        // and leaves the real cards down-right.
        if (!pts.length) return;
        didCenterViewRef.current = true;
        let minX = Infinity;
        let minY = Infinity;
        let maxX = -Infinity;
        let maxY = -Infinity;
        for (const p of pts) {
          minX = Math.min(minX, p.x);
          minY = Math.min(minY, p.y);
          maxX = Math.max(maxX, p.x + p.w);
          maxY = Math.max(maxY, p.y + p.h);
        }
        const cx = (minX + maxX) / 2;
        const cy = (minY + maxY) / 2;
        updateSnapshot(
          (s) => ({
            ...s,
            board: centerBoardOnWorldPoint(
              cx,
              cy,
              w,
              h,
              openingBoardZoom(),
              currentBoardExtent(),
            ),
          }),
          { history: false, persist: false },
        );
        if (!saved.mapCamera) setFitToken((t) => t + 1);
        return;
      }

      updateSnapshot(
        (s) => {
          const next = clampBoard(s.board, w, h, currentBoardExtent());
          if (
            next.panX === s.board.panX &&
            next.panY === s.board.panY &&
            Math.abs(next.zoom - s.board.zoom) < 1e-9
          ) {
            return s;
          }
          return { ...s, board: next };
        },
        { history: false, persist: false },
      );
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [viewMode, splitLocked50, focusSide, contentsOpen, updateSnapshot]);

  useEffect(() => {
    if (!contentsOpen) return;
    const onDown = (e: PointerEvent) => {
      const t = e.target as HTMLElement | null;
      if (!t) return;
      if (t.closest("[data-contents-panel]")) return;
      if (t.closest("[data-contents-toggle]")) return;
      setContentsOpen(false);
    };
    window.addEventListener("pointerdown", onDown, true);
    return () => window.removeEventListener("pointerdown", onDown, true);
  }, [contentsOpen]);

  // Non-passive wheel: trackpad scroll pans X/Y; pinch / Ctrl+wheel zooms (5 levels).
  useEffect(() => {
    const el = boardRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      const scrollHost = (e.target as Element | null)?.closest?.(
        "[data-analysis-scroll]",
      );
      if (
        scrollHost instanceof HTMLElement &&
        scrollHost.scrollHeight > scrollHost.clientHeight + 1 &&
        Math.abs(e.deltaY) >= Math.abs(e.deltaX)
      ) {
        const atTop = scrollHost.scrollTop <= 0 && e.deltaY < 0;
        const atBottom =
          scrollHost.scrollTop + scrollHost.clientHeight >=
            scrollHost.scrollHeight - 1 && e.deltaY > 0;
        if (!atTop && !atBottom) return;
      }
      e.preventDefault();
      e.stopPropagation();
      setLayerMenuId((id) => (id == null ? id : null));
      setMapMenuOpenId((id) => (id == null ? id : null));
      setBasemapOpenId((id) => (id == null ? id : null));
      setOtherMenuId((id) => (id == null ? id : null));
      setStackMenuId((id) => (id == null ? id : null));
      const kind = classifyBoardWheel(e);
      if (kind && boardPointerKindRef.current !== kind) {
        boardPointerKindRef.current = kind;
        setBoardPointerKind(kind);
      }
      const viewW = el.clientWidth;
      const viewH = el.clientHeight;
      if (viewW <= 0 || viewH <= 0) return;
      syncBoardViewSize(viewW, viewH);

      // Pinch / Ctrl+wheel → discrete zoom only (does not pan)
      if (e.ctrlKey || e.metaKey) {
        const now = Date.now();
        if (now - zoomCooldown.current < 120) return;
        zoomCooldown.current = now;
        const rect = el.getBoundingClientRect();
        const direction: 1 | -1 = e.deltaY > 0 ? -1 : 1;
        const sizeRect = {
          left: rect.left,
          top: rect.top,
          width: viewW,
          height: viewH,
        };
        paintBoardCamera(
          zoomAtPoint(
            snapshotRef.current.board,
            stepZoomLevel(snapshotRef.current.board.zoom, direction, viewW, viewH),
            e.clientX,
            e.clientY,
            sizeRect,
            currentBoardExtent(),
          ),
        );
        scheduleBoardCommit();
        return;
      }

      // Two-finger scroll / mouse wheel → pan horizontally and vertically.
      // Shift+vertical wheel → horizontal pan (common mouse affordance).
      // Paint the camera on the DOM. Committing the snapshot on every tick
      // redraws every card and any parked tab.
      const dx = e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX;
      const dy = e.shiftKey && !e.deltaX ? 0 : e.deltaY;
      const live = snapshotRef.current.board;
      paintBoardCamera(
        clampBoard(
          { ...live, panX: live.panX - dx, panY: live.panY - dy },
          viewW,
          viewH,
          currentBoardExtent(),
        ),
      );
      scheduleBoardCommit();
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    const onSelectStart = (ev: Event) => ev.preventDefault();
    el.addEventListener("selectstart", onSelectStart);
    return () => {
      el.removeEventListener("wheel", onWheel);
      el.removeEventListener("selectstart", onSelectStart);
    };
  }, [updateSnapshot, viewMode, tab.type]);

  function paintBoardCamera(board: BoardViewport) {
    const world = boardWorldRef.current;
    snapshotRef.current = { ...snapshotRef.current, board };
    boardGestureRef.current = true;
    if (!world) return;
    world.style.transform = boardTransform(board);
    world.style.setProperty(
      "--board-inv-zoom",
      String(1 / Math.max(0.01, board.zoom || 1)),
    );
  }

  function scheduleBoardCommit() {
    if (boardCommitTimerRef.current) {
      window.clearTimeout(boardCommitTimerRef.current);
    }
    boardCommitTimerRef.current = window.setTimeout(() => {
      boardCommitTimerRef.current = 0;
      const board = snapshotRef.current.board;
      boardGestureRef.current = false;
      updateSnapshot((s) => ({ ...s, board }), {
        history: false,
        persist: false,
        normalize: false,
      });
      persistBoardAfterGesture();
    }, 80);
  }

  useEffect(() => {
    const prev = document.documentElement.style.overscrollBehaviorX;
    document.documentElement.style.overscrollBehaviorX = "none";
    document.body.style.overscrollBehaviorX = "none";
    return () => {
      document.documentElement.style.overscrollBehaviorX = prev;
      document.body.style.overscrollBehaviorX = "";
    };
  }, []);

  useLayoutEffect(() => {
    if (!boardGestureRef.current) return;
    const world = boardWorldRef.current;
    if (!world) return;
    const board = snapshotRef.current.board;
    world.style.transform = boardTransform(board);
  });

  const symbologyWasDocked =
    snapshot.panes?.symbology?.placement === "docked-tab" ||
    snapshot.tabs.some((t) => t.type === "symbology");
  useEffect(() => {
    if (!symbologyWasDocked) return;
    const timer = window.setTimeout(() => {
      updateSnapshot((s) => {
        const docked = s.panes?.symbology?.placement === "docked-tab";
        const hasTab = s.tabs.some((t) => t.type === "symbology");
        if (!docked && !hasTab) return s;
        let next = s;
        if (docked) {
          next = {
            ...next,
            panes: {
              ...(next.panes as NonNullable<typeof next.panes>),
              symbology: {
                ...(next.panes?.symbology as NonNullable<
                  typeof next.panes
                >["symbology"]),
                placement: "floating",
              },
            },
          };
        }
        if (hasTab) {
          const closed = closeDockedPaneTab(next, "symbology");
          if (!closed.tabs.some((t) => t.type === "symbology")) next = closed;
        }
        return next === s ? s : next;
      }, { history: false });
    }, 0);
    return () => window.clearTimeout(timer);
  }, [symbologyWasDocked, updateSnapshot]);

  // Sheets: a two-finger swipe is a pan. At the left edge Chrome would treat
  // the same swipe as Back and leave the project.
  useEffect(() => {
    if (tab.type !== "clean-ai") return;
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) return;
      const scale =
        e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? window.innerHeight : 1;
      const dx = e.deltaX * scale;
      const dy = e.deltaY * scale;
      if (Math.abs(dx) < 1) return;
      const target = e.target instanceof Element ? e.target : null;
      const scroller = (target?.closest("[data-sheet-scroll]") ||
        null) as HTMLElement | null;
      const horizontal = Math.abs(dx) >= Math.abs(dy);
      if (!horizontal) {
        if (!scroller) return;
        const max = scroller.scrollWidth - scroller.clientWidth;
        const atStart = scroller.scrollLeft <= 0 && dx < 0;
        const atEnd = scroller.scrollLeft >= max - 1 && dx > 0;
        if (atStart || atEnd) e.preventDefault();
        return;
      }
      e.preventDefault();
      if (!scroller) return;
      scroller.scrollLeft += dx;
      scroller.scrollTop += dy;
    };
    window.addEventListener("wheel", onWheel, { passive: false, capture: true });
    return () => window.removeEventListener("wheel", onWheel, { capture: true });
  }, [tab.type]);

  function restoreLocalUndoTabs<T extends { id: string }>(
    current: T[],
    before: T[],
    after: T[],
  ): T[] {
    const prev = new Map(before.map((tab) => [tab.id, tab]));
    const mine = new Map(after.map((tab) => [tab.id, tab]));
    const out: T[] = [];
    for (const tab of current) {
      const was = prev.get(tab.id);
      const edited = mine.get(tab.id);
      if (edited && !was) continue;
      if (was && edited && JSON.stringify(was) !== JSON.stringify(edited)) {
        out.push(was);
        continue;
      }
      out.push(tab);
    }
    return out;
  }

  function undo() {
    const past = historyRef.current;
    if (past.length < 2) return;
    const before = past[past.length - 2]!;
    const after = past[past.length - 1]!;
    historyRef.current = past.slice(0, -1);
    const collabSafe = revertLocalWorkspaceEdit(
      snapshotRef.current,
      before,
      after,
    );
    const reverted = {
      ...collabSafe,
      tabs: restoreLocalUndoTabs(
        snapshotRef.current.tabs,
        before.tabs,
        after.tabs,
      ),
      libraryTabs: restoreLocalUndoTabs(
        snapshotRef.current.libraryTabs || [],
        before.libraryTabs || [],
        after.libraryTabs || [],
      ),
    };
    skipNextSaveRef.current = false;
    persistTickRef.current += 1;
    snapshotRef.current = reverted;
    setSnapshot(reverted);
    setHistory((h) => (h[h.length - 1] === after ? h.slice(0, -1) : h));
  }

  function rename(name: string) {
    const previous = project.name;
    setProject((p) => ({ ...p, name }));
    if (renameTimer.current) clearTimeout(renameTimer.current);
    renameTimer.current = setTimeout(() => {
      void (async () => {
        const res = await fetch(`/api/projects/${project.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name }),
        });
        if (res.ok) {
          const data = (await res.json()) as Project;
          setProject((p) => ({ ...p, name: data.name, updated_at: data.updated_at }));
          return;
        }
        const data = await res.json().catch(() => null);
        const detail =
          data && typeof data === "object" && "detail" in data &&
          typeof (data as { detail?: unknown }).detail === "string"
            ? (data as { detail: string }).detail
            : "That Project Name Is Already Used";
        setProject((p) => ({ ...p, name: previous }));
        toast(detail);
      })();
    }, 500);
  }

  function updateBoard(board: BoardViewport) {
    boardGestureRef.current = false;
    const el = boardRef.current;
    const w = el?.clientWidth || boardViewSizeRef.current.w || 1200;
    const h = el?.clientHeight || boardViewSizeRef.current.h || 800;
    syncBoardViewSize(w, h);
    updateSnapshot(
      (s) => ({ ...s, board: clampBoard(board, w, h, currentBoardExtent()) }),
      {
        history: false,
        persist: false,
        normalize: false,
      },
    );
  }

  function persistBoardAfterGesture() {
    persistTickRef.current += 1;
    setPersistTick(persistTickRef.current);
  }

  function animateBoardViewport(next: BoardViewport) {
    boardAligningRef.current = true;
    setBoardShiftMotion(true);
    if (boardShiftTimerRef.current != null) {
      window.clearTimeout(boardShiftTimerRef.current);
    }
    window.requestAnimationFrame(() => {
      updateSnapshot((s) => ({ ...s, board: next }), {
        history: false,
        persist: false,
        normalize: false,
      });
    });
    boardShiftTimerRef.current = window.setTimeout(() => {
      boardAligningRef.current = false;
      setBoardShiftMotion(false);
      boardShiftTimerRef.current = null;
    }, 360);
  }

  /** Pan only: selected map card sits in the upper middle of the thin column. */
  function frameSelectedMapInBoardColumn() {
    const selected = boardOwnerTab.mapBlocks.filter((m) =>
      selectedIds.has(m.id),
    );
    const map =
      selected.length === 1
        ? selected[0]
        : selected.length === 0
          ? mapCard
          : null;
    if (!map || map.id === "mb-fallback") return;
    const total = workspaceGridRef.current?.clientWidth ?? 0;
    if (total <= 0) return;
    boardBeforeMapFocusRef.current = { ...snapshotRef.current.board };
    const viewW = Math.max(240, Math.round(total * 0.35) - 1);
    const viewH =
      boardRef.current?.clientHeight || boardViewSizeRef.current.h || 640;
    const z = snapshotRef.current.board.zoom;
    const next = clampBoard(
      {
        zoom: z,
        panX: viewW / 2 - (map.x + (map.w || 360) / 2) * z,
        panY: 20 - map.y * z,
      },
      viewW,
      viewH,
      currentBoardExtent(),
    );
    animateBoardViewport(next);
  }

  function focusBoardFromCanvas() {
    const prev = boardBeforeMapFocusRef.current;
    boardBeforeMapFocusRef.current = null;
    setFocusSide("board");
    if (!prev || focusSide !== "map") return;
    const total = workspaceGridRef.current?.clientWidth ?? 0;
    const viewW =
      total > 0
        ? Math.max(240, Math.round(total * 0.65) - 1)
        : boardRef.current?.clientWidth || 800;
    const viewH =
      boardRef.current?.clientHeight || boardViewSizeRef.current.h || 640;
    animateBoardViewport(clampBoard(prev, viewW, viewH, currentBoardExtent()));
  }

  // One-time title repair. Block positions stay where they were saved.
  useEffect(() => {
    const id = window.setTimeout(() => {
      updateSnapshot((prev) => {
      const t = activeTab(prev);
      const map = t.mapBlocks[0];
      if (!map && !prev.seededFromOnboarding) return prev;
      let changed = false;
      const byPl = new Map(
        (project.layers || []).map((l) => [l.id, l] as const),
      );

      const layerBlocks = t.layerBlocks.map((b) => {
        const pl = b.projectLayerId ? byPl.get(b.projectLayerId) : null;
        const blockTitle = b.title?.trim() || "";
        const fixedTitle =
          (blockTitle.length > 1 && blockTitle !== "(" && blockTitle !== ")"
            ? blockTitle
            : "") ||
          (pl?.display_title && pl.display_title.trim()) ||
          pl?.catalog_layer_id ||
          b.layerId ||
          b.title;
        if (fixedTitle && fixedTitle !== b.title) {
          changed = true;
          return { ...b, title: fixedTitle };
        }
        return b;
      });

      const mapBlocks = t.mapBlocks.map((mb) => {
        if (!mb.stack?.length) return mb;
        const stack = mb.stack.map((s) => {
          const pl = byPl.get(s.projectLayerId);
          const title = cleanLayerTitle(pl, s.title);
          if (title && title !== s.title) {
            changed = true;
            return { ...s, title };
          }
          return s;
        });
        return { ...mb, stack };
      });
      if (!changed && !prev.seededFromOnboarding) return prev;
      return {
        ...prev,
        seededFromOnboarding: false,
        tabs: prev.tabs.map((tab) =>
          tab.id === prev.activeTabId
            ? { ...tab, layerBlocks, mapBlocks }
            : tab,
        ),
      };
    }, { history: false });
    }, 0);
    return () => window.clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once on open
  }, []);

  function toggleSelectBlock(id: string, shift: boolean) {
    setSelectedLayerId(id);
    setSelectedBlockId(id);
    const isMap = tab.mapBlocks.some((m) => m.id === id);
    setSelectedIds((prev) => {
      if (shift) {
        const next = new Set(prev);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        return next;
      }
      // Analysis map + results select as one unit.
      return new Set(expandCoupleIds([id], tab));
    });
    if (isMap) {
      updateSnapshot(
        (s) => ({ ...s, activeMapBlockId: id }),
        { history: false },
      );
    } else {
      const other = tab.otherBlocks.find((b) => b.id === id);
      if (
        other?.type === "analysis-results" &&
        typeof other.mapBlockId === "string" &&
        other.mapBlockId
      ) {
        updateSnapshot(
          (s) => ({ ...s, activeMapBlockId: other.mapBlockId! }),
          { history: false },
        );
      }
    }
  }

  function collectOrigins(ids: string[]) {
    const origins: Record<
      string,
      { kind: "layer" | "map" | "other"; x: number; y: number }
    > = {};
    // Board geometry always lives on the map tab (boardOwnerTab), even when a
    // joined Design/Docs tab is active.
    const boardTab = boardOwnerTab;
    for (const id of ids) {
      const layer = layers.find((l) => l.id === id);
      if (layer) {
        origins[id] = { kind: "layer", x: layer.x, y: layer.y };
        continue;
      }
      const map = boardTab.mapBlocks.find((m) => m.id === id);
      if (map) {
        origins[id] = { kind: "map", x: map.x, y: map.y };
        continue;
      }
      const other = boardTab.otherBlocks.find((b) => b.id === id);
      if (other && "x" in other) {
        origins[id] = {
          kind: "other",
          x: (other as { x: number }).x,
          y: (other as { y: number }).y,
        };
      }
    }
    return origins;
  }

  function screenMarqueeRect(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
  ) {
    const left = Math.min(x0, x1);
    const top = Math.min(y0, y1);
    return {
      x: left,
      y: top,
      w: Math.abs(x1 - x0),
      h: Math.abs(y1 - y0),
      left,
      top,
      right: left + Math.abs(x1 - x0),
      bottom: top + Math.abs(y1 - y0),
    };
  }

  function idsIntersectingScreenRect(rect: {
    left: number;
    top: number;
    right: number;
    bottom: number;
  }): string[] {
    const root = boardRef.current;
    if (!root) return [];
    const hits: string[] = [];
    root.querySelectorAll<HTMLElement>("[data-board-block]").forEach((el) => {
      const id = el.dataset.boardBlock;
      if (!id) return;
      const r = el.getBoundingClientRect();
      if (
        r.right >= rect.left &&
        r.left <= rect.right &&
        r.bottom >= rect.top &&
        r.top <= rect.bottom
      ) {
        hits.push(id);
      }
    });
    return hits;
  }

  function onBoardPointerDown(e: ReactPointerEvent) {
    const holdToken = ++boardHoldTokenRef.current;
    if (e.button !== 0 && e.button !== 1 && e.button !== 2) return;
    setBoardCtxMenu(null);
    const target = e.target as HTMLElement;

    // Menus, form controls, and any interactive chrome must not start board/block drag
    // (otherwise click handlers never fire — menus looked "dead").
    if (
      target.closest("[data-interactive]") ||
      target.closest("[data-block-menu]") ||
      target.closest("[data-map-overflow-menu]") ||
      target.closest("[data-stack-menu]") ||
      target.closest("[data-stack-menu-btn]") ||
      target.closest("[data-layer-menu-btn]") ||
      target.closest("[data-map-basemap-panel]") ||
      target.closest("button, a, input, select, textarea, label, [role='dialog']")
    ) {
      return;
    }

    const blockEl = target.closest("[data-board-block]") as HTMLElement | null;
    const trackpadBoard = boardPointerKindRef.current === "trackpad";
    const emptyCanvas = !blockEl;
    if (emptyCanvas) focusBoardFromCanvas();
    // Mouse: empty LMB pans (hand). A still hold turns that pan into a marquee.
    // Trackpad (after two-finger wheel): empty LMB marquees immediately.
    const wantPan =
      e.button === 1 ||
      spacePanRef.current ||
      e.altKey ||
      (e.button === 0 &&
        emptyCanvas &&
        !trackpadBoard &&
        e.pointerType !== "touch");
    const wantMarquee = e.button === 2 || (e.button === 0 && emptyCanvas && !wantPan);

    if (blockEl && e.button === 0 && !wantPan) {
      const blockId = blockEl.dataset.boardBlock!;
      const boardTab = boardOwnerTab;
      const isMapBlock = boardTab.mapBlocks.some((m) => m.id === blockId);
      let dragIds: string[];
      if (e.shiftKey) {
        const next = new Set(selectedIds);
        if (next.has(blockId)) next.delete(blockId);
        else next.add(blockId);
        dragIds = Array.from(next);
        setSelectedIds(next);
        setSelectedLayerId(blockId);
        setSelectedBlockId(blockId);
      } else if (selectedIds.has(blockId) && selectedIds.size > 1) {
        dragIds = expandCoupleIds(Array.from(selectedIds), boardTab);
      } else {
        dragIds = expandCoupleIds([blockId], boardTab);
        setSelectedIds(new Set(dragIds));
        setSelectedLayerId(blockId);
        setSelectedBlockId(blockId);
      }
      if (isMapBlock) {
        const selectedMaps = selectedMapBlocks(
          boardTab.mapBlocks,
          new Set(dragIds),
        );
        if (selectedMaps.length === 1) {
          updateSnapshot(
            (s) => ({ ...s, activeMapBlockId: selectedMaps[0]!.id }),
            { history: false },
          );
        }
      }

      let moveIds = dragIds;
      // Basic Analysis map + results card move as one glued unit.
      moveIds = expandCoupleIds(moveIds, boardTab);

      const origins = collectOrigins(moveIds);
      // Snap results flush to the map in drag origins so grab-from-results
      // matches grab-from-map (no desync gap in the couple AABB).
      const boardEl = boardRef.current;
      for (const [mapId, resultsId] of primaryAttachmentIdByMap(
        boardTab.otherBlocks,
      )) {
        const oMap = origins[mapId];
        const oRes = origins[resultsId];
        if (!oMap || oMap.kind !== "map" || !oRes) continue;
        const mapEl = boardEl?.querySelector(
          `[data-board-block="${CSS.escape(mapId)}"]`,
        ) as HTMLElement | null;
        const mw = Math.max(
          40,
          mapEl?.offsetWidth || mapEl?.clientWidth || 420,
        );
        origins[resultsId] = {
          kind: "other",
          x: oMap.x + mw,
          y: oMap.y,
        };
      }

      dragRef.current = {
        mode: "blocks",
        primaryId: blockId,
        startX: e.clientX,
        startY: e.clientY,
        origPanX: snapshot.board.panX,
        origPanY: snapshot.board.panY,
        origins,
        moved: false,
      };
    } else if (wantPan) {
      setMarqueeScreen(null);
      setBoardPanning(true);
      const armHold = e.button === 0 && !spacePanRef.current && !e.altKey;
      dragRef.current = {
        mode: "pan",
        startX: e.clientX,
        startY: e.clientY,
        origPanX: snapshot.board.panX,
        origPanY: snapshot.board.panY,
        moved: false,
        holdToken,
        pendingMarquee: armHold,
        marqueeAdditive: e.shiftKey,
      };
      if (armHold) {
        window.setTimeout(() => {
          const cur = dragRef.current;
          if (
            !cur ||
            cur.holdToken !== holdToken ||
            cur.mode !== "pan" ||
            !cur.pendingMarquee
          ) {
            return;
          }
          cur.pendingMarquee = false;
          cur.mode = "marquee";
          cur.fromRightButton = false;
          cur.fromHold = true;
          cur.moved = false;
          if (cur.lastClientX != null && cur.lastClientY != null) {
            cur.startX = cur.lastClientX;
            cur.startY = cur.lastClientY;
          }
          setBoardPanning(false);
          if (!cur.marqueeAdditive) {
            setSelectedIds(new Set());
            setSelectedLayerId(null);
            setSelectedBlockId(null);
          }
          const boardRect = boardRef.current?.getBoundingClientRect();
          setMarqueeScreen({
            x: cur.startX - (boardRect?.left || 0),
            y: cur.startY - (boardRect?.top || 0),
            w: 0,
            h: 0,
          });
        }, BOARD_HOLD_SELECT_MS);
      }
    } else if (wantMarquee) {
      // Mouse RMB (or trackpad LMB on empty): screenshot-style marquee multi-select
      if (!e.shiftKey) {
        setSelectedIds(new Set());
        setSelectedLayerId(null);
        setSelectedBlockId(null);
      }
      const boardRect = boardRef.current?.getBoundingClientRect();
      setMarqueeScreen({
        x: e.clientX - (boardRect?.left || 0),
        y: e.clientY - (boardRect?.top || 0),
        w: 0,
        h: 0,
      });
      dragRef.current = {
        mode: "marquee",
        startX: e.clientX,
        startY: e.clientY,
        origPanX: snapshot.board.panX,
        origPanY: snapshot.board.panY,
        moved: false,
        marqueeAdditive: e.shiftKey,
        fromRightButton: e.button === 2,
      };
    } else {
      return;
    }
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  }

  function paintBoardBlockPosition(id: string, x: number, y: number) {
    const root = boardRef.current;
    if (!root) return;
    const origin = dragRef.current?.origins?.[id];
    const tx = x - (origin?.x ?? x);
    const ty = y - (origin?.y ?? y);
    const couple = root.querySelector<HTMLElement>(
      `[data-board-couple="${CSS.escape(id)}"]`,
    );
    const el =
      couple ||
      root.querySelector<HTMLElement>(
        `[data-board-block="${CSS.escape(id)}"]`,
      );
    if (!el) return;
    if (!couple && el.closest("[data-board-couple]")) return;
    el.style.transform = `translate3d(${tx}px, ${ty}px, 0)`;
    el.style.willChange = "transform";
  }

  function settleBoardDragPaint(
    d: NonNullable<typeof dragRef.current>,
  ) {
    const pending = d.pending;
    const root = boardRef.current;
    if (!pending || !root) return;
    const settle = (id: string, x: number, y: number) => {
      const couple = root.querySelector<HTMLElement>(
        `[data-board-couple="${CSS.escape(id)}"]`,
      );
      const el =
        couple ||
        root.querySelector<HTMLElement>(
          `[data-board-block="${CSS.escape(id)}"]`,
        );
      if (!el) return;
      if (!couple && el.closest("[data-board-couple]")) return;
      el.style.transform = "";
      el.style.willChange = "";
      el.style.left = `${x}px`;
      el.style.top = `${y}px`;
    };
    for (const id of Object.keys(d.origins || {})) {
      const map = pending.mapBlocks.find((b) => b.id === id);
      if (map) settle(id, map.x, map.y);
      const layer = pending.layerBlocks.find((b) => b.id === id);
      if (layer) settle(id, layer.x, layer.y);
      const other = pending.otherBlocks.find((b) => b.id === id);
      if (other) settle(id, other.x, other.y);
    }
  }

  function paintLiveSelectionBox() {
    const root = boardRef.current;
    const box = root?.querySelector<HTMLElement>(
      "[data-board-selection-box]",
    );
    if (!root || !box) return;
    const board = snapshotRef.current.board;
    const zoom = Math.max(0.01, board.zoom || 1);
    const origin = root.getBoundingClientRect();
    const toWorld = (clientX: number, clientY: number) => ({
      x: (clientX - origin.left - board.panX) / zoom,
      y: (clientY - origin.top - board.panY) / zoom,
    });
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    const addEl = (el: HTMLElement) => {
      const r = el.getBoundingClientRect();
      const a = toWorld(r.left, r.top);
      const b = toWorld(r.right, r.bottom);
      minX = Math.min(minX, a.x);
      minY = Math.min(minY, a.y);
      maxX = Math.max(maxX, b.x);
      maxY = Math.max(maxY, b.y);
    };
    const covered = new Set<string>();
    for (const id of selectedIds) {
      if (covered.has(id)) continue;
      const couple = root.querySelector<HTMLElement>(
        `[data-board-couple="${CSS.escape(id)}"]`,
      );
      if (couple) {
        addEl(couple);
        covered.add(id);
        continue;
      }
      const el = root.querySelector<HTMLElement>(
        `[data-board-block="${CSS.escape(id)}"]`,
      );
      if (el) addEl(el);
    }
    if (!Number.isFinite(minX) || maxX <= minX || maxY <= minY) return;
    const pad = 6;
    box.style.left = `${minX - pad}px`;
    box.style.top = `${minY - pad}px`;
    box.style.width = `${maxX - minX + pad * 2}px`;
    box.style.height = `${maxY - minY + pad * 2}px`;
  }

  function paintLayerDropTarget(overId: string | null, swapId: string | null) {
    const root = boardRef.current;
    if (!root) return;
    root.querySelectorAll<HTMLElement>("[data-board-drop-over]").forEach((el) => {
      el.removeAttribute("data-board-drop-over");
      el.style.outline = "";
      el.style.outlineOffset = "";
      el.style.backgroundColor = "";
    });
    root.querySelectorAll<HTMLElement>("[data-board-drop-swap]").forEach((el) => {
      el.removeAttribute("data-board-drop-swap");
    });
    if (!overId) return;
    const card = root.querySelector<HTMLElement>(
      `[data-map-card="${CSS.escape(overId)}"]`,
    );
    const analysis = root.querySelector<HTMLElement>(
      `[data-analysis-block="${CSS.escape(overId)}"]`,
    );
    const couple = root.querySelector<HTMLElement>(
      `[data-board-couple="${CSS.escape(overId)}"]`,
    );
    const target = analysis || couple || card;
    if (target) {
      target.setAttribute("data-board-drop-over", "1");
      target.style.outline = "2px solid var(--accent)";
      target.style.outlineOffset = "0px";
    }
    if (swapId) {
      const row = root.querySelector<HTMLElement>(
        `[data-stack-layer="${CSS.escape(swapId)}"]`,
      );
      row?.setAttribute("data-board-drop-swap", "1");
    }
  }

  function commitBlockDrag(
    d: NonNullable<typeof dragRef.current>,
  ) {
    const pending = d.pending;
    if (!pending) return;
    updateSnapshot(
      (s) => ({
        ...s,
        tabs: s.tabs.map((t) =>
          t.id !== pending.boardTabId
            ? t
            : {
                ...t,
                layerBlocks: pending.layerBlocks,
                mapBlocks: pending.mapBlocks,
                otherBlocks: pending.otherBlocks,
              },
        ),
      }),
      { history: true, persist: false, normalize: false },
    );
  }

  function onBoardPointerMove(e: ReactPointerEvent) {
    const d = dragRef.current;
    if (!d) return;
    const dx = e.clientX - d.startX;
    const dy = e.clientY - d.startY;
    if (Math.abs(dx) + Math.abs(dy) > 3) d.moved = true;

    if (d.mode === "marquee") {
      const boardRect = boardRef.current?.getBoundingClientRect();
      const r = screenMarqueeRect(d.startX, d.startY, e.clientX, e.clientY);
      setMarqueeScreen({
        x: r.left - (boardRect?.left || 0),
        y: r.top - (boardRect?.top || 0),
        w: r.w,
        h: r.h,
      });
      return;
    }

    if (d.mode === "pan") {
      const dist = Math.abs(dx) + Math.abs(dy);
      if (d.pendingMarquee) {
        d.lastClientX = e.clientX;
        d.lastClientY = e.clientY;
        if (dist <= BOARD_HOLD_SLOP) return;
        d.pendingMarquee = false;
      }
      if (!d.moved) return;
      d.lastDx = dx;
      d.lastDy = dy;
      if (d.raf) return;
      d.raf = window.requestAnimationFrame(() => {
        const cur = dragRef.current;
        if (!cur || cur.mode !== "pan") {
          if (cur) cur.raf = 0;
          return;
        }
        cur.raf = 0;
        const el = boardRef.current;
        const w = el?.clientWidth || boardViewSizeRef.current.w || 1200;
        const h = el?.clientHeight || boardViewSizeRef.current.h || 800;
        paintBoardCamera(
          clampBoard(
            {
              ...snapshotRef.current.board,
              panX: cur.origPanX + (cur.lastDx || 0),
              panY: cur.origPanY + (cur.lastDy || 0),
            },
            w,
            h,
            currentBoardExtent(),
          ),
        );
      });
      return;
    }

    // Block drag — ignore sub-threshold wiggles (clicks) so we don't storm setState.
    if (!d.moved) return;
    const origins = d.origins || {};
    if (!Object.keys(origins).length) return;
    d.lastDx = dx;
    d.lastDy = dy;
    d.lastClientX = e.clientX;
    d.lastClientY = e.clientY;
    d.lastAltKey = e.altKey;
    const layerOnly = Object.values(origins).every((o) => o.kind === "layer");
    if (layerOnly) {
      if (d.raf) {
        window.cancelAnimationFrame(d.raf);
        d.raf = 0;
      }
      applyBlockDragTick(d);
      return;
    }
    if (d.raf) return;
    d.raf = window.requestAnimationFrame(() => {
      const cur = dragRef.current;
      if (!cur || cur.mode !== "blocks") {
        if (cur) cur.raf = 0;
        return;
      }
      cur.raf = 0;
      applyBlockDragTick(cur);
    });
  }

  function applyBlockDragTick(
    d: NonNullable<typeof dragRef.current>,
  ) {
    const origins = d.origins || {};
    if (!Object.keys(origins).length) return;
    const dx = d.lastDx || 0;
    const dy = d.lastDy || 0;
    const clientX = d.lastClientX ?? d.startX;
    const clientY = d.lastClientY ?? d.startY;
    const altKey = Boolean(d.lastAltKey);

    const s = snapshotRef.current;
    {
        const world = boardWorldRef.current;
        const layoutW = world?.offsetWidth || 0;
        const paintedW = world?.getBoundingClientRect().width || 0;
        const z =
          layoutW > 0 && paintedW > 0
            ? paintedW / layoutW
            : s.board.zoom || 1;
        let changed = false;
        // Mutate the tab that owns board cards (map tab), not merely activeTabId
        // — joined Design/Docs can be active while the board still shows the map tab.
        const boardTabId = boardOwnerTab.id;
        const tabs = s.tabs.map((t) => {
          if (t.id !== boardTabId) return t;
          const layerBlocks = t.layerBlocks.map((b) => {
            const o = origins[b.id];
            if (!o || o.kind !== "layer") return b;
            const x = o.x + dx / z;
            const y = o.y + dy / z;
            if (b.x === x && b.y === y) return b;
            changed = true;
            return { ...b, x, y };
          });
          let mapBlocks = t.mapBlocks.map((b) => {
            const o = origins[b.id];
            if (!o || o.kind !== "map") return b;
            const x = o.x + dx / z;
            const y = o.y + dy / z;
            if (b.x === x && b.y === y) return b;
            changed = true;
            return { ...b, x, y };
          });
          let otherBlocks = t.otherBlocks.map((b) => {
            const o = origins[b.id];
            if (!o || o.kind !== "other") return b;
            const x = o.x + dx / z;
            const y = o.y + dy / z;
            if (b.x === x && b.y === y) return b;
            changed = true;
            return { ...b, x, y };
          });

          // Solid cards (maps + non-layer blocks) stop at each other (wall-slide).
          // Layer cards stay free so they can overlap maps for clip-drop.
          // Analysis map + results collide as one AABB so edges can touch with no gap.
          const draggedSolidIds = new Set(
            Object.entries(origins)
              .filter(
                ([, o]) =>
                  o.kind === "map" ||
                  o.kind === "other",
              )
              .map(([id]) => id),
          );
          if (draggedSolidIds.size) {
            const boardEl = boardRef.current;
            const measure = (id: string, fw: number, fh: number) => {
              const el = boardEl?.querySelector(
                `[data-board-block="${CSS.escape(id)}"]`,
              ) as HTMLElement | null;
              if (!el) return { w: fw, h: fh };
              // offset* = border box, matches absolute left/top + visual card edge.
              return {
                w: Math.max(40, el.offsetWidth || el.clientWidth),
                h: Math.max(40, el.offsetHeight || el.clientHeight),
              };
            };
            const resultsByMap = primaryAttachmentIdByMap(t.otherBlocks);
            const draggedCouples: { mapId: string; resultsId: string }[] = [];
            const coupleMemberIds = new Set<string>();
            // If either side of a couple is dragged, move both as one unit.
            for (const [mapId, resultsId] of resultsByMap) {
              const hitMap = draggedSolidIds.has(mapId);
              const hitRes = draggedSolidIds.has(resultsId);
              if (!hitMap && !hitRes) continue;
              const map = t.mapBlocks.find((m) => m.id === mapId);
              if (!map) continue;
              if (!origins[mapId]) {
                origins[mapId] = { kind: "map", x: map.x, y: map.y };
              }
              if (!origins[resultsId]) {
                const res = t.otherBlocks.find((b) => b.id === resultsId);
                if (res) {
                  origins[resultsId] = {
                    kind: "other",
                    x: res.x,
                    y: res.y,
                  };
                }
              }
              draggedCouples.push({ mapId, resultsId });
              coupleMemberIds.add(mapId);
              coupleMemberIds.add(resultsId);
              draggedSolidIds.add(mapId);
              draggedSolidIds.add(resultsId);
            }

            // Obstacles use last committed positions (t.*), not this frame's desire.
            // Idle analysis couples = one solid from the shared shell box.
            // Soft-removed / unmounted cards must NOT become fallback-sized ghosts.
            const coveredObstacleIds = new Set(draggedSolidIds);
            for (const id of coupleMemberIds) coveredObstacleIds.add(id);
            const obstacles: Array<{
              x: number;
              y: number;
              w: number;
              h: number;
            }> = [];
            for (const [mapId, resultsId] of resultsByMap) {
              if (coupleMemberIds.has(mapId) || coupleMemberIds.has(resultsId)) {
                continue;
              }
              if (!isBoardBlockVisible(s, mapId)) {
                coveredObstacleIds.add(mapId);
                coveredObstacleIds.add(resultsId);
                continue;
              }
              const map = t.mapBlocks.find((m) => m.id === mapId);
              if (!map) continue;
              const shell = measureCoupleShell(boardEl, mapId);
              if (!shell) {
                // No shared shell. Keep the map itself as a normal card below.
                // Drop the unmounted results row so it cannot leave a ghost wall.
                coveredObstacleIds.add(resultsId);
                continue;
              }
              obstacles.push({ x: map.x, y: map.y, w: shell.w, h: shell.h });
              coveredObstacleIds.add(mapId);
              coveredObstacleIds.add(resultsId);
            }
            for (const b of t.mapBlocks) {
              if (coveredObstacleIds.has(b.id)) continue;
              if (!isBoardBlockVisible(s, b.id)) continue;
              const el = boardEl?.querySelector(
                `[data-board-block="${CSS.escape(b.id)}"]`,
              ) as HTMLElement | null;
              if (!el) continue;
              obstacles.push({
                x: b.x,
                y: b.y,
                w: Math.max(40, el.offsetWidth || el.clientWidth),
                h: Math.max(40, el.offsetHeight || el.clientHeight),
              });
            }
            for (const b of t.otherBlocks) {
              if (coveredObstacleIds.has(b.id)) continue;
              if (!isBoardBlockVisible(s, b.id)) continue;
              const el = boardEl?.querySelector(
                `[data-board-block="${CSS.escape(b.id)}"]`,
              ) as HTMLElement | null;
              if (!el) continue;
              obstacles.push({
                x: b.x,
                y: b.y,
                w: Math.max(40, el.offsetWidth || el.clientWidth),
                h: Math.max(40, el.offsetHeight || el.clientHeight),
              });
            }

            mapBlocks = t.mapBlocks.map((b) => {
              const o = origins[b.id];
              if (!o || o.kind !== "map") return b;
              if (coupleMemberIds.has(b.id)) return b;
              const size = measure(b.id, b.w || 420, b.h || 280);
              const resolved = resolveSolidDragPosition(
                { x: o.x + dx / z, y: o.y + dy / z, ...size },
                { x: o.x, y: o.y },
                obstacles,
              );
              if (resolved.x === b.x && resolved.y === b.y) return b;
              changed = true;
              return { ...b, x: resolved.x, y: resolved.y };
            });
            otherBlocks = t.otherBlocks.map((b) => {
              const o = origins[b.id];
              if (!o || o.kind !== "other") return b;
              if (coupleMemberIds.has(b.id)) return b;
              const size = measure(
                b.id,
                ("w" in b ? b.w : undefined) || 220,
                ("h" in b ? b.h : undefined) || 160,
              );
              const resolved = resolveSolidDragPosition(
                { x: o.x + dx / z, y: o.y + dy / z, ...size },
                { x: o.x, y: o.y },
                obstacles,
              );
              if (resolved.x === b.x && resolved.y === b.y) return b;
              changed = true;
              return { ...b, x: resolved.x, y: resolved.y };
            });

            // Dragged analysis couples: one shell AABB (map origin is the unit origin).
            for (const couple of draggedCouples) {
              let oMap = origins[couple.mapId];
              const map = t.mapBlocks.find((m) => m.id === couple.mapId);
              const res = t.otherBlocks.find((b) => b.id === couple.resultsId);
              if (!map || !res) continue;
              const shell =
                measureCoupleShell(boardEl, couple.mapId) ||
                (() => {
                  const ms = measure(couple.mapId, map.w || 420, map.h || 280);
                  return { w: ms.w + 168, h: ms.h };
                })();
              const mapPaneW = measure(
                couple.mapId,
                map.w || 420,
                map.h || 280,
              ).w;
              if (!oMap || oMap.kind !== "map") {
                oMap = { kind: "map", x: map.x, y: map.y };
                origins[couple.mapId] = oMap;
              }
              origins[couple.resultsId] = {
                kind: "other",
                x: oMap.x + mapPaneW,
                y: oMap.y,
              };

              const desired = {
                x: oMap.x + dx / z,
                y: oMap.y + dy / z,
                w: shell.w,
                h: shell.h,
              };
              const resolved = resolveSolidDragPosition(
                desired,
                { x: oMap.x, y: oMap.y },
                obstacles,
              );
              const mapX = resolved.x;
              const mapY = resolved.y;
              const resultsX = mapX + mapPaneW;
              const resultsY = mapY;
              mapBlocks = mapBlocks.map((b) => {
                if (b.id !== couple.mapId) return b;
                if (b.x === mapX && b.y === mapY) return b;
                changed = true;
                return { ...b, x: mapX, y: mapY };
              });
              otherBlocks = otherBlocks.map((b) => {
                if (b.id !== couple.resultsId) return b;
                if (b.x === resultsX && b.y === resultsY) return b;
                changed = true;
                return { ...b, x: resultsX, y: resultsY };
              });
            }

            // Keep any stray attached results flush (e.g. only map moved).
            otherBlocks = otherBlocks.map((b) => {
              if (b.type !== "analysis-results" || !b.mapBlockId) return b;
              if (
                !draggedSolidIds.has(b.id) &&
                !draggedSolidIds.has(b.mapBlockId)
              ) {
                return b;
              }
              if (coupleMemberIds.has(b.id)) return b;
              const map = mapBlocks.find((m) => m.id === b.mapBlockId);
              if (!map) return b;
              const ms = measure(map.id, map.w || 420, map.h || 280);
              const x = map.x + ms.w;
              const y = map.y;
              if (b.x === x && b.y === y) return b;
              changed = true;
              return { ...b, x, y };
            });
          }

          if (!changed) return t;
          return { ...t, layerBlocks, mapBlocks, otherBlocks };
        });
        if (changed) {
          const boardTab = tabs.find((t) => t.id === boardTabId);
          if (boardTab) {
            d.pending = {
              boardTabId,
              layerBlocks: boardTab.layerBlocks,
              mapBlocks: boardTab.mapBlocks,
              otherBlocks: boardTab.otherBlocks,
            };
            for (const id of Object.keys(origins)) {
              const map = boardTab.mapBlocks.find((b) => b.id === id);
              if (map) paintBoardBlockPosition(id, map.x, map.y);
              const layer = boardTab.layerBlocks.find((b) => b.id === id);
              if (layer) paintBoardBlockPosition(id, layer.x, layer.y);
              const other = boardTab.otherBlocks.find((b) => b.id === id);
              if (other) paintBoardBlockPosition(id, other.x, other.y);
            }
            paintLiveSelectionBox();
          }
        }
    }

    // Drop-to-clip when dragging layer(s) alone onto a map.
    // Accidental stack-row hits used to swap/eject the existing layer —
    // only offer swap when Alt is held.
    const layerOnly = Object.values(origins).every((o) => o.kind === "layer");
    if (layerOnly) {
      let overId: string | null = null;
      let swapId: string | null = null;
      let overZ = -1;
      for (const mb of tab.mapBlocks) {
        const shell = document.querySelector(
          `[data-analysis-block="${CSS.escape(mb.id)}"]`,
        ) as HTMLElement | null;
        const card = document.querySelector(
          `[data-map-card="${CSS.escape(mb.id)}"]`,
        ) as HTMLElement | null;
        const el = shell || card;
        if (!el) continue;
        const r = el.getBoundingClientRect();
        if (
          clientX < r.left ||
          clientX > r.right ||
          clientY < r.top ||
          clientY > r.bottom
        ) {
          continue;
        }
        const z = Number.parseInt(el.style.zIndex || "0", 10) || 0;
        if (overId && z < overZ) continue;
        overId = mb.id;
        overZ = z;
        swapId = null;
        if (altKey) {
          const stackRoot = card || el;
          const stackEls = stackRoot.querySelectorAll<HTMLElement>(
            "[data-stack-layer]",
          );
          for (const se of stackEls) {
            const sr = se.getBoundingClientRect();
            if (
              clientY >= sr.top &&
              clientY <= sr.bottom &&
              clientX >= sr.left &&
              clientX <= sr.right
            ) {
              swapId = se.getAttribute("data-stack-layer");
              break;
            }
          }
        }
      }
      d.dropTargetMapId = overId;
      d.dropSwapLayerId = swapId;
      paintLayerDropTarget(overId, swapId);
    } else if (d.dropTargetMapId || d.dropSwapLayerId) {
      d.dropTargetMapId = null;
      d.dropSwapLayerId = null;
      paintLayerDropTarget(null, null);
    }
  }

  function lngLatBox(
    raw: number[] | null | undefined,
  ): [number, number, number, number] | null {
    if (!raw || raw.length < 4) return null;
    const west = Number(raw[0]);
    const south = Number(raw[1]);
    const east = Number(raw[2]);
    const north = Number(raw[3]);
    if (![west, south, east, north].every((n) => Number.isFinite(n))) return null;
    if (!(west < east && south < north)) return null;
    return [west, south, east, north];
  }

  function frameMapToBoxes(boxes: Array<[number, number, number, number]>) {
    if (!boxes.length) return;
    let west = Infinity;
    let south = Infinity;
    let east = -Infinity;
    let north = -Infinity;
    for (const box of boxes) {
      west = Math.min(west, box[0]);
      south = Math.min(south, box[1]);
      east = Math.max(east, box[2]);
      north = Math.max(north, box[3]);
    }
    if (!(west < east && south < north)) return;
    if (east - west < 1e-5) {
      west -= 0.01;
      east += 0.01;
    }
    if (north - south < 1e-5) {
      south -= 0.01;
      north += 0.01;
    }
    const framed: [number, number, number, number] = [west, south, east, north];
    window.setTimeout(() => {
      mapApiRef.current?.fitBounds(framed);
    }, 0);
  }

  function fitLayerInView(projectLayerId: string) {
    const pl = (project.layers || []).find((l) => l.id === projectLayerId) || null;
    const fromRows = boundsFromGeoJson(geojsonByLayer[projectLayerId]);
    const study = boundsFromGeoJson(
      (project.study_area_display as Record<string, unknown> | null) ||
        (project.study_area as Record<string, unknown> | null),
    );
    let box: [number, number, number, number] | null =
      pl?.extent && pl.extent.length === 4
        ? [pl.extent[0]!, pl.extent[1]!, pl.extent[2]!, pl.extent[3]!]
        : fromRows;
    if (!box && (isRasterProjectLayer(pl) || isImageProjectLayer(pl))) box = study;
    if (!box) return;
    if (study && (isRasterProjectLayer(pl) || isImageProjectLayer(pl) || isViewportTileLayer(pl))) {
      const west = Math.max(box[0], study[0]);
      const south = Math.max(box[1], study[1]);
      const east = Math.min(box[2], study[2]);
      const north = Math.min(box[3], study[3]);
      if (west < east && south < north) box = [west, south, east, north];
    }
    if (box[2] - box[0] < 1e-5) {
      box = [box[0] - 0.01, box[1], box[2] + 0.01, box[3]];
    }
    if (box[3] - box[1] < 1e-5) {
      box = [box[0], box[1] - 0.01, box[2], box[3] + 0.01];
    }
    const framed = box;
    const host = snapshotRef.current.tabs
      .flatMap((t) => t.mapBlocks || [])
      .find((m) =>
        (m.stack || []).some((entry) => entry.projectLayerId === projectLayerId),
      );
    if (host && snapshotRef.current.activeMapBlockId !== host.id) {
      updateSnapshot((s) => ({ ...s, activeMapBlockId: host.id }), {
        history: false,
      });
    }
    window.setTimeout(() => {
      mapApiRef.current?.fitBounds(framed);
    }, 0);
  }

  function onBoardPointerUp(e?: ReactPointerEvent) {
    const d = dragRef.current;
    if (d?.raf) {
      window.cancelAnimationFrame(d.raf);
      d.raf = 0;
    }
    if (d?.mode === "blocks" && d.moved) {
      applyBlockDragTick(d);
      settleBoardDragPaint(d);
      commitBlockDrag(d);
    }
    if (d?.mode === "pan" && d.moved) {
      updateBoard({
        ...snapshotRef.current.board,
        panX: d.origPanX + (d.lastDx || 0),
        panY: d.origPanY + (d.lastDy || 0),
      });
    } else if (d?.mode === "pan" && !d.moved) {
      setSelectedIds(new Set());
      setSelectedLayerId(null);
      setSelectedBlockId(null);
    }
    if (d?.mode === "blocks" && !d.moved && d.primaryId) {
      const layerCard = boardOwnerTab.layerBlocks.find((b) => b.id === d.primaryId);
      if (layerCard?.projectLayerId) fitLayerInView(layerCard.projectLayerId);
    }
    dragRef.current = null;
    setBoardPanning(false);
    if (d?.moved && (d.mode === "blocks" || d.mode === "pan")) {
      persistBoardAfterGesture();
    }
    if (d?.mode === "marquee") {
      const endX = e?.clientX ?? d.startX;
      const endY = e?.clientY ?? d.startY;
      const r = screenMarqueeRect(d.startX, d.startY, endX, endY);
      setMarqueeScreen(null);
      if (d.fromRightButton && (r.w > 4 || r.h > 4)) {
        suppressBoardContextRef.current = true;
      }
      if (r.w > 4 || r.h > 4) {
        const hits = idsIntersectingScreenRect(r);
        if (d.marqueeAdditive) {
          const next = new Set(selectedIds);
          for (const id of hits) next.add(id);
          setSelectedIds(next);
          if (hits[0]) {
            setSelectedLayerId(hits[0]);
            setSelectedBlockId(hits[0]);
          }
        } else {
          setSelectedIds(new Set(hits));
          setSelectedLayerId(hits[0] || null);
          setSelectedBlockId(hits[0] || null);
        }
        const mapHits = hits.filter((id) =>
          tab.mapBlocks.some((m) => m.id === id),
        );
        if (mapHits.length === 1) {
          updateSnapshot(
            (s) => ({ ...s, activeMapBlockId: mapHits[0] }),
            { history: false },
          );
        }
      }
      return;
    }

    const targetMap = d?.dropTargetMapId ?? dropTargetMapId;
    const swapWith = d?.dropSwapLayerId ?? dropSwapLayerId;
    setDropTargetMapId(null);
    setDropSwapLayerId(null);
    paintLayerDropTarget(null, null);
    if (
      d?.mode === "blocks" &&
      d.moved &&
      targetMap &&
      d.origins &&
      Object.values(d.origins).every((o) => o.kind === "layer")
    ) {
      const ids = Object.keys(d.origins);
      if (swapWith && ids.length === 1) {
        void swapLayerOntoMap(ids[0]!, swapWith, targetMap);
      } else {
        void turnIntoMap(ids, targetMap);
      }
    }
  }

  async function swapLayerOntoMap(
    draggedBlockId: string,
    stackProjectLayerId: string,
    mapId: string,
  ) {
    const block = layers.find((b) => b.id === draggedBlockId);
    if (!block?.projectLayerId) {
      toast("Clip Layer First Before Swapping Onto Map");
      return;
    }
    const incomingId = block.projectLayerId;
    if (incomingId === stackProjectLayerId) return;

    // Clip incoming first so a staged card cannot land as a false "No Features".
    const pl = (project.layers || []).find((l) => l.id === incomingId);
    const needsClip =
      !pl ||
      pl.status === "staged" ||
      pl.status === "error" ||
      (pl.feature_count ?? 0) === 0;
    if (needsClip) {
      try {
        setClipBusy(true);
        setClipBusyBlockIds(new Set([draggedBlockId]));
        const clipped = await clipLayersApi(project.id, [incomingId]);
        setProject((p) => mergeProjectLayers(p, clipped.layers));
        const summary = summarizeClipResult(clipped.layers);
        const incoming = clipped.layers.find((l) => l.id === incomingId);
        if (incoming && (incoming.feature_count ?? 0) === 0) {
          toast(
            summary.message ||
              "No features intersect the study area — layer stays on the board",
          );
          return;
        }
        if (summary.errored.length) {
          toast(summary.message || "Clip failed — cannot swap");
          return;
        }
      } catch (err) {
        toast(err instanceof Error ? err.message : "Clip failed");
        return;
      } finally {
        setClipBusy(false);
        setClipBusyBlockIds(new Set());
      }
    }

    updateSnapshot((s) => {
      const t = activeTab(s);
      const map = t.mapBlocks.find((m) => m.id === mapId) || t.mapBlocks[0];
      if (!map) return s;
      const stack = stackFromMap(map);
      const idx = stack.findIndex((e) => e.projectLayerId === stackProjectLayerId);
      if (idx < 0) return s;
      const outgoing = stack[idx];
      const nextStack = [...stack];
      const incomingPl = (project.layers || []).find((l) => l.id === incomingId);
      nextStack[idx] = {
        ...outgoing,
        projectLayerId: incomingId,
        title: block.title || incomingPl?.display_title || outgoing.title,
      };
      // Eject outgoing layer to board beside map (reuse existing floating card if any).
      const pos = placeFreshBlock({ w: 340, h: 52 }, t, map);
      const outPl = (project.layers || []).find(
        (l) => l.id === stackProjectLayerId,
      );
      const existingOutgoing = t.layerBlocks.find(
        (lb) =>
          lb.id !== draggedBlockId &&
          (lb.projectLayerId === stackProjectLayerId ||
            lb.derivedLayerId === stackProjectLayerId),
      );
      const ejected: LayerBlock | null = existingOutgoing
        ? null
        : {
            id: `lb-${Math.random().toString(36).slice(2, 8)}`,
            type: "layer",
            kind: "catalog",
            projectLayerId: stackProjectLayerId,
            sourceId: outPl?.catalog_source_id || null,
            layerId: outPl?.catalog_layer_id || stackProjectLayerId,
            dimension: outPl?.dimension || null,
            title: outgoing.title || outPl?.display_title || "Layer",
            status: "clipped",
            x: pos.x,
            y: pos.y,
            w: Math.max(pos.w, 320),
            h: 96,
            showOnMap: false,
          };
      // Keep derived/filter blocks in layerBlocks (hidden while on map) so
      // conditions survive; only consume ordinary floating catalog cards.
      const keepDragged = block.kind === "filter";
      return {
        ...s,
        tabs: s.tabs.map((tab) =>
          tab.id !== s.activeTabId
            ? tab
            : {
                ...tab,
                layerBlocks: [
                  ...tab.layerBlocks.filter(
                    (lb) => keepDragged || lb.id !== draggedBlockId,
                  ),
                  ...(ejected ? [ejected] : []),
                ],
                mapBlocks: tab.mapBlocks.map((m) =>
                  m.id === map.id
                    ? {
                        ...m,
                        stack: nextStack,
                        overlayLayerIds: nextStack.map((e) => e.projectLayerId),
                      }
                    : m,
                ),
              },
        ),
      };
    });
    toast("Swapped Layers On Map");
  }

  async function addLayers(sourceIds: string[], picks: AddLayerPick[] = []) {
    const ids = sourceIds.filter(Boolean);
    if (!ids.length) return;
    const pickById = new Map(picks.map((pick) => [pick.sourceId, pick]));
    const live = snapshotRef.current;
    const mapTab = activeTab(live);
    const map =
      resolveMapBlockForLayer(mapTab, null, live.activeMapBlockId) ||
      mapTab.mapBlocks[0];
    const pending: {
      blockId: string;
      pendingLayerId: string;
      sourceId: string;
      layer: ProjectLayer;
      finish: (layer: ProjectLayer | null) => void;
    }[] = [];
    const onMap = projectLayerIdsOnMapStacks(mapTab);
    const priorCount = mapTab.layerBlocks.filter(
      (b) =>
        isBoardBlockVisible(live, b.id) &&
        !isFloatingLayerAttachedToMap(b, onMap),
    ).length;
    const blocks = [...mapTab.layerBlocks];
    for (const sourceId of ids) {
      const pick = pickById.get(sourceId);
      const pendingLayerId = `pending:${sourceId}:${Math.random().toString(36).slice(2, 8)}`;
      const blockId = `lb-${
        typeof crypto !== "undefined" && crypto.randomUUID
          ? crypto.randomUUID().replace(/-/g, "").slice(0, 10)
          : Math.random().toString(16).slice(2, 12)
      }`;
      const slot = priorCount + pending.length;
      const pos = map
        ? layerBlockPositionUnderMap(map, slot)
        : { x: 80, y: 80 + slot * 60, w: 340 };
      const layer: ProjectLayer = {
        id: pendingLayerId,
        catalog_source_id: sourceId,
        catalog_layer_id: pick?.layerId || sourceId,
        layer_key: null,
        dimension: pick?.dimension ?? null,
        display_title: pick?.title || "Layer",
        status: "staged",
        sort_order: (project.layers || []).length + pending.length,
      };
      const block: LayerBlock = {
        id: blockId,
        type: "layer",
        projectLayerId: pendingLayerId,
        sourceId,
        layerId: layer.catalog_layer_id,
        dimension: layer.dimension,
        title: layer.display_title,
        status: "staged",
        x: pos.x,
        y: pos.y,
        w: pos.w,
        h: 52,
        showOnMap: false,
      };
      blocks.push(block);
      let finish: (layer: ProjectLayer | null) => void = () => {};
      const ready = new Promise<ProjectLayer | null>((resolve) => {
        finish = (value) => resolve(value);
      });
      pendingLayerAddsRef.current.set(pendingLayerId, ready);
      pending.push({ blockId, pendingLayerId, sourceId, layer, finish });
    }
    const painted = normalizeSnapshot({
      ...live,
      tabs: live.tabs.map((t) =>
        t.id === mapTab.id ? { ...t, layerBlocks: blocks } : t,
      ),
    });
    snapshotRef.current = painted;
    setSnapshot(painted);
    setProject((p) => ({
      ...p,
      layers: [...(p.layers || []), ...pending.map((item) => item.layer)],
      layer_count: (p.layer_count || 0) + pending.length,
    }));

    layerAddsInFlightRef.current += 1;
    const added: ProjectLayer[] = [];
    const addedBoxes: [number, number, number, number][] = [];
    const failed: string[] = [];
    const dropPending = (blockId: string, pendingLayerId: string) => {
      setProject((p) => ({
        ...p,
        layers: (p.layers || []).filter((l) => l.id !== pendingLayerId),
        layer_count: Math.max(0, (p.layer_count || 1) - 1),
      }));
      const current = snapshotRef.current;
      const next = normalizeSnapshot({
        ...current,
        tabs: current.tabs.map((t) => ({
          ...t,
          layerBlocks: t.layerBlocks.filter((b) => b.id !== blockId),
        })),
      });
      snapshotRef.current = next;
      setSnapshot(next);
    };
    try {
      for (const item of pending) {
        let layer: ProjectLayer | null = null;
        try {
          const res = await fetch(`/api/projects/${project.id}/layers`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ sourceId: item.sourceId }),
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) {
            throw new Error(readApiDetail(data, "Could not add layer"));
          }
          layer = data.layer as ProjectLayer;
          if (!layer?.id) {
            throw new Error(
              `${item.layer.display_title} could not be added`,
            );
          }
          if (removedLayerIdsRef.current.has(layer.id)) {
            await fetch(`/api/projects/${project.id}/layers/${layer.id}`, {
              method: "DELETE",
            });
            const again = await fetch(`/api/projects/${project.id}/layers`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ sourceId: item.sourceId }),
            });
            const againData = await again.json().catch(() => ({}));
            if (!again.ok) {
              throw new Error(readApiDetail(againData, "Could not add layer"));
            }
            layer = againData.layer as ProjectLayer;
            if (!layer?.id || removedLayerIdsRef.current.has(layer.id)) {
              throw new Error(
                `${item.layer.display_title} is still being removed`,
              );
            }
          }
        } catch (err) {
          item.finish(null);
          dropPending(item.blockId, item.pendingLayerId);
          failed.push(
            err instanceof Error ? err.message : item.layer.display_title,
          );
          continue;
        }
        const stillThere = snapshotRef.current.tabs.some((t) =>
          t.layerBlocks.some((b) => b.id === item.blockId),
        );
        if (!stillThere) {
          item.finish(null);
          const kept = (project.layers || []).some((l) => l.id === layer.id);
          if (!kept) {
            void fetch(`/api/projects/${project.id}/layers/${layer.id}`, {
              method: "DELETE",
            });
          }
          setProject((p) => ({
            ...p,
            layers: (p.layers || []).filter((l) => l.id !== item.pendingLayerId),
          }));
          continue;
        }
        added.push(layer);
        const framed =
          lngLatBox(layer.extent) ||
          lngLatBox(pickById.get(item.sourceId)?.bbox ?? null);
        if (framed) addedBoxes.push(framed);
        const real = layer;
        const fromId = item.pendingLayerId;
        if (clipPendingIdsRef.current.delete(fromId)) {
          clipPendingIdsRef.current.add(real.id);
        }
        setProject((p) => {
          const layers = (p.layers || []).filter(
            (l) =>
              l.id !== fromId &&
              l.id !== real.id &&
              !(
                l.catalog_layer_id &&
                l.catalog_layer_id === real.catalog_layer_id &&
                l.dimension !== "derived" &&
                !String(l.layer_key || "").startsWith("filter:")
              ),
          );
          return {
            ...p,
            layers: [...layers, real],
            layer_count: layers.length + 1,
          };
        });
        const current = snapshotRef.current;
        const next = normalizeSnapshot({
          ...current,
          tabs: current.tabs.map((t) => ({
            ...t,
            layerBlocks: t.layerBlocks.map((b) =>
              b.id === item.blockId
                ? {
                    ...b,
                    projectLayerId: real.id,
                    sourceId: real.catalog_source_id,
                    layerId: real.catalog_layer_id,
                    dimension: real.dimension,
                    title: real.display_title || b.title,
                    status: real.status,
                  }
                : b,
            ),
            mapBlocks: t.mapBlocks.map((m) => {
              const stack = m.stack || [];
              if (!stack.some((entry) => entry.projectLayerId === fromId)) return m;
              const nextStack = stack.map((entry) =>
                entry.projectLayerId === fromId
                  ? { ...entry, projectLayerId: real.id, title: real.display_title || entry.title }
                  : entry,
              );
              return {
                ...m,
                stack: nextStack,
                overlayLayerIds: (m.overlayLayerIds || []).map((id) =>
                  id === fromId ? real.id : id,
                ),
              };
            }),
          })),
        });
        snapshotRef.current = next;
        setSnapshot(next);
        setOverlayStatus((prev) => {
          if (!(fromId in prev)) return prev;
          const mapped = { ...prev, [real.id]: prev[fromId]! };
          delete mapped[fromId];
          return mapped;
        });
        setClipProgress((prev) =>
          prev && prev.activeId === fromId ? { ...prev, activeId: real.id } : prev,
        );
        item.finish(real);
      }
    } finally {
      for (const item of pending) item.finish(null);
      layerAddsInFlightRef.current = Math.max(
        0,
        layerAddsInFlightRef.current - 1,
      );
      persistTickRef.current += 1;
      setPersistTick(persistTickRef.current);
      setHistory((h) => [...h.slice(-24), snapshotRef.current]);
    }

    if (failed.length) {
      toast(failed.length === ids.length ? failed[0]! : `Could not add ${failed.length} of ${ids.length} layers`);
    } else if (added.length > 1 && !addToExistingMap) {
      toast(`Added ${added.length} layers`);
    }

    const layerIds = added.map((l) => l.id).filter(Boolean);
    let next = snapshotRef.current;

    if (addToExistingMap && layerIds.length) {
      const busyBlocks = activeTab(next)
        .layerBlocks.filter((b) => layerIds.includes(b.projectLayerId || ""))
        .map((b) => b.id);
      const staged = stageLayersOnMap(
        next,
        added.map((l) => ({
          projectLayerId: l.id,
          title:
            (l.display_title && l.display_title.trim()) ||
            l.catalog_layer_id ||
            "Layer",
        })),
        mapCard.id,
      );
      next = staged.snap;
      const batchIds = new Set(layerIds);
      for (const id of layerIds) clipPendingIdsRef.current.add(id);
      snapshotRef.current = next;
      setSnapshot(next);
      persistTickRef.current += 1;
      setPersistTick(persistTickRef.current);
      try {
        setClipBusy(true);
        setClipBusyBlockIds(new Set(busyBlocks));
        setOverlayStatus((prev) => {
          const mapped = { ...prev };
          for (const id of layerIds) mapped[id] = "loading";
          return mapped;
        });
        const clippedLayers = await clipLayersOneByOne(
          layerIds,
          mapCard.id,
          staged.addedIds,
          batchIds,
        );
        next = snapshotRef.current;
        const clippedBoxes = clippedLayers
          .map((layer) => lngLatBox(layer.extent))
          .filter((box): box is [number, number, number, number] => box != null);
        frameMapToBoxes(clippedBoxes.length ? clippedBoxes : addedBoxes);
        const summary = summarizeClipResult(clippedLayers);
        if (summary.message) toast(summary.message);
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Clip failed";
        const stuck = layerIds.filter((id) => clipPendingIdsRef.current.has(id));
        setOverlayStatus((prev) => {
          const mapped = { ...prev };
          for (const id of stuck) mapped[id] = "error";
          return mapped;
        });
        setOverlayErrors((prev) => {
          const mapped = { ...prev };
          for (const id of stuck) mapped[id] = msg;
          return mapped;
        });
        toast(err instanceof Error ? err.message : "Clip failed");
        next = snapshotRef.current;
      } finally {
        for (const id of batchIds) clipPendingIdsRef.current.delete(id);
        setClipProgress(null);
        setClipBusy(false);
        setClipBusyBlockIds(new Set());
        setAddToExistingMap(false);
      }
      persistTickRef.current += 1;
      setPersistTick(persistTickRef.current);
    } else {
      frameMapToBoxes(addedBoxes);
    }
  }

  async function clipByProjectLayerIds(
    projectLayerIds: string[],
    targetMapId?: string,
    busyBlockIds?: string[],
  ) {
    if (!projectLayerIds.length) {
      toast("Select a Layer block first");
      return;
    }
    const mapId = targetMapId || mapCard.id;
    const liveBefore = snapshotRef.current;
    const blocks = activeTab(liveBefore).layerBlocks.filter((b) =>
      projectLayerIds.includes(b.projectLayerId || ""),
    );
    const batchIds = new Set(projectLayerIds);
    for (const id of projectLayerIds) clipPendingIdsRef.current.add(id);
    // Adding a layer appends it. A derived layer on this map stays, and so
    // does any other layer that came from the same catalog source.
    const staged = stageLayersOnMap(
      liveBefore,
      projectLayerIds.map((id) => {
        const block = blocks.find((b) => b.projectLayerId === id);
        const pl = (project.layers || []).find((l) => l.id === id);
        return {
          projectLayerId: id,
          title:
            block?.title ||
            (pl?.display_title && pl.display_title.trim()) ||
            pl?.catalog_layer_id ||
            "Layer",
        };
      }),
      mapId,
    );
    snapshotRef.current = staged.snap;
    setSnapshot(staged.snap);
    persistTickRef.current += 1;
    setPersistTick(persistTickRef.current);
    setSelectedIds(new Set());
    setSelectedLayerId(null);
    setSelectedBlockId(null);
    setClipBusy(true);
    if (busyBlockIds?.length) setClipBusyBlockIds(new Set(busyBlockIds));
    setOverlayStatus((prev) => {
      const mapped = { ...prev };
      for (const id of projectLayerIds) mapped[id] = "loading";
      return mapped;
    });
    try {
      const clippedLayers = await clipLayersOneByOne(
        projectLayerIds,
        mapId,
        staged.addedIds,
        batchIds,
      );
      const next = snapshotRef.current;
      persistTickRef.current += 1;
      setSnapshot(next);
      setHistory((h) => [...h.slice(-24), next]);
      setSaveState("saved");
      const clippedBoxes = clippedLayers
        .map((layer) => lngLatBox(layer.extent))
        .filter((box): box is [number, number, number, number] => box != null);
      if (clippedBoxes.length) {
        frameMapToBoxes(clippedBoxes);
      } else {
        setFitToken((n) => n + 1);
        setFitMode("layers");
      }
      setSelectedIds(new Set());
      const summary = summarizeClipResult(clippedLayers);
      if (summary.errored.length) {
        toast(summary.message || "Clip failed");
      } else if (summary.empty.length && !summary.ok.length) {
        toast(summary.message || "Clip empty — no features in study area");
      } else if (summary.message) {
        toast(summary.message);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Clip failed";
      const stuck = projectLayerIds.filter((id) =>
        clipPendingIdsRef.current.has(id),
      );
      setOverlayStatus((prev) => {
        const mapped = { ...prev };
        for (const id of stuck) mapped[id] = "error";
        return mapped;
      });
      setOverlayErrors((prev) => {
        const mapped = { ...prev };
        for (const id of stuck) mapped[id] = msg;
        return mapped;
      });
      toast(err instanceof Error ? err.message : "Clip failed");
    } finally {
      for (const id of batchIds) clipPendingIdsRef.current.delete(id);
      setClipProgress(null);
      setClipBusy(false);
      setClipBusyBlockIds(new Set());
    }
  }

  function retargetPreparedLayer(mapId: string, fromId: string, toId: string) {
    const current = snapshotRef.current;
    const next = normalizeSnapshot({
      ...current,
      tabs: current.tabs.map((t) => ({
        ...t,
        layerBlocks: t.layerBlocks.map((b) =>
          b.projectLayerId === fromId ? { ...b, projectLayerId: toId } : b,
        ),
        mapBlocks: t.mapBlocks.map((m) => {
          if (m.id !== mapId) return m;
          const stack = (m.stack || []).map((entry) =>
            entry.projectLayerId === fromId
              ? { ...entry, projectLayerId: toId }
              : entry,
          );
          return {
            ...m,
            stack,
            overlayLayerIds: stack.map((entry) => entry.projectLayerId),
          };
        }),
      })),
    });
    snapshotRef.current = next;
    setSnapshot(next);
    setOverlayStatus((prev) => {
      if (!(fromId in prev)) return prev;
      const mapped = { ...prev, [toId]: prev[fromId]! };
      delete mapped[fromId];
      return mapped;
    });
  }

  function layerStaysOnMap(id: string): boolean {
    const known = (project.layers || []).find((l) => l.id === id);
    if (!known) return false;
    return (
      isViewportTileLayer(known) ||
      (known.status !== "error" && (known.feature_count ?? 0) > 0)
    );
  }

  async function refreshLiveForLayer(layerId: string) {
    setRefreshLiveBusyIds((prev) => new Set(prev).add(layerId));
    try {
      const updated = await refreshLiveLayerApi(project.id, layerId);
      setProject((p) => mergeProjectLayers(p, [updated]));
      toast("Live data refreshed");
      mapLoadAttemptRef.current = 0;
      setMapGeoAttempt((n) => n + 1);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Live refresh failed");
    } finally {
      setRefreshLiveBusyIds((prev) => {
        const next = new Set(prev);
        next.delete(layerId);
        return next;
      });
    }
  }

  /** One HTTP clip per layer so finished rows are usable before the batch ends. */
  async function clipLayersOneByOne(
    ids: string[],
    mapId: string,
    addedIds: string[],
    batchIds: Set<string>,
  ): Promise<ProjectLayer[]> {
    const finished: ProjectLayer[] = [];
    const clipMs = 120_000;
    const geoMs = 45_000;
    for (let index = 0; index < ids.length; index += 1) {
      let id = ids[index]!;
      if (id.startsWith("pending:")) {
        setClipProgress({
          done: index,
          total: ids.length,
          activeId: id,
          mapId,
          phase: "adding",
        });
        const real = await pendingLayerAddsRef.current.get(id);
        if (!real) {
          clipPendingIdsRef.current.delete(id);
          setOverlayStatus((prev) => ({ ...prev, [id]: "error" }));
          const reverted = unstageLayersFromMap(snapshotRef.current, [id], mapId);
          snapshotRef.current = reverted;
          setSnapshot(reverted);
          continue;
        }
        retargetPreparedLayer(mapId, id, real.id);
        clipPendingIdsRef.current.delete(id);
        clipPendingIdsRef.current.add(real.id);
        batchIds.add(real.id);
        const addedAt = addedIds.indexOf(id);
        if (addedAt >= 0) addedIds[addedAt] = real.id;
        id = real.id;
      }
      setClipProgress({
        done: index,
        total: ids.length,
        activeId: id,
        mapId,
        phase: "clipping",
      });
      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), clipMs);
      try {
        const ready = clippedLayersReady(project.layers, [id]);
        const recordTileMembership = Boolean(
          ready?.some((layer) => isViewportTileLayer(layer)),
        );
        const clipped =
          ready && !recordTileMembership
            ? { layers: ready }
            : await clipLayersApi(project.id, [id], controller.signal, mapId);
        const layer =
          clipped.layers.find((l) => l.id === id) || clipped.layers[0];
        if (!layer) throw new Error("Clip failed");
        finished.push(layer);
        await settleClippedLayer(layer, mapId, addedIds, geoMs);
      } catch (err) {
        const timedOut = controller.signal.aborted;
        const msg = timedOut
          ? "Clip timed out"
          : err instanceof Error
            ? err.message
            : "Clip failed";
        const known = (project.layers || []).find((l) => l.id === id);
        const waitingOnIngest = /TIER_II_NOT_INGESTED|not ingested into PostGIS|raster coverage is not ready/i.test(
          msg,
        );
        if (waitingOnIngest) {
          clipPendingIdsRef.current.delete(id);
          setOverlayStatus((prev) => ({ ...prev, [id]: "error" }));
          setOverlayErrors((prev) => ({ ...prev, [id]: msg }));
          if (known) finished.push(known);
          continue;
        }
        setGeojsonByLayer((prev) => {
          if (!(id in prev)) return prev;
          const next = { ...prev };
          delete next[id];
          return next;
        });
        if (known && layerStaysOnMap(id) && !addedIds.includes(id)) {
          finished.push(known);
          await settleClippedLayer(known, mapId, addedIds, geoMs);
          continue;
        }
        clipPendingIdsRef.current.delete(id);
        setProject((p) => ({
          ...p,
          layers: (p.layers || []).map((row) =>
            row.id === id
              ? { ...row, status: "error", feature_count: 0, error_message: msg }
              : row,
          ),
        }));
        setOverlayStatus((prev) => ({ ...prev, [id]: "error" }));
        setOverlayErrors((prev) => ({ ...prev, [id]: msg }));
        const blockRemains = snapshotRef.current.tabs.some((tab) =>
          tab.layerBlocks.some((block) => block.projectLayerId === id),
        );
        // Only this layer leaves the map, and only when its card is still on
        // the board. A zero feature count used to pull every staged sibling off.
        if (addedIds.includes(id) && blockRemains) {
          const reverted = unstageLayersFromMap(
            snapshotRef.current,
            [id],
            mapId,
          );
          snapshotRef.current = reverted;
          setSnapshot(reverted);
        }
        finished.push({
          id,
          catalog_source_id: known?.catalog_source_id ?? null,
          catalog_layer_id: known?.catalog_layer_id ?? "",
          layer_key: known?.layer_key ?? null,
          dimension: known?.dimension ?? null,
          display_title: known?.display_title || "Layer",
          status: "error",
          sort_order: known?.sort_order ?? 0,
          error_message: msg,
          feature_count: 0,
        });
      } finally {
        window.clearTimeout(timer);
      }
    }
    return finished;
  }

  async function settleClippedLayer(
    layer: ProjectLayer,
    mapId: string,
    addedIds: string[],
    geoMs: number,
  ) {
    setProject((p) => mergeProjectLayers(p, [layer]));
    const live = snapshotRef.current;
    let next = applyTurnIntoMap(
      live,
      [layer],
      activeTab(live).layerBlocks,
      mapId,
    );
    if (layer.status === "error" && addedIds.includes(layer.id)) {
      next = unstageLayersFromMap(next, [layer.id], mapId);
    }
    snapshotRef.current = next;
    setSnapshot(next);
    clipPendingIdsRef.current.delete(layer.id);
    if (layer.status === "error") {
      setGeojsonByLayer((prev) => {
        if (!(layer.id in prev)) return prev;
        const next = { ...prev };
        delete next[layer.id];
        return next;
      });
      setOverlayStatus((prev) => ({ ...prev, [layer.id]: "error" }));
      setOverlayErrors((prev) => ({
        ...prev,
        [layer.id]: humanLayerMessage(layer.error_message) || "Clip failed",
      }));
      setProject((p) => ({
        ...p,
        layers: (p.layers || []).map((row) =>
          row.id === layer.id ? { ...row, ...layer, feature_count: 0 } : row,
        ),
      }));
      return;
    }
    if (isViewportTileLayer(layer)) {
      const mapForStyle = next.tabs
        .flatMap((t) => t.mapBlocks)
        .find((m) => m.id === mapId);
      const stamped = mapForStyle?.layerStyles?.[layer.id];
      if (mapForStyle && (!stamped || isFactoryLayerFill(stamped))) {
        const used = stackFromMap(mapForStyle).filter((entry) => {
          if (entry.projectLayerId === layer.id) return false;
          const other = (project.layers || []).find(
            (l) => l.id === entry.projectLayerId,
          );
          return isViewportTileLayer(other);
        }).length;
        next = writeMapLayerStyle(
          next,
          mapId,
          layer.id,
          viewportTileStyle(layer.geometry_kind, used),
        );
        snapshotRef.current = next;
        setSnapshot(next);
      }
      setGeojsonByLayer((prev) => ({
        ...prev,
        [layer.id]: extentFeatureCollection(layer.extent),
      }));
      setOverlayStatus((prev) => ({ ...prev, [layer.id]: "ready" }));
      return;
    }
    if (isRasterProjectLayer(layer)) {
      const empty = rasterClipIsEmpty(layer.error_code, layer.error_message);
      setOverlayStatus((prev) => ({
        ...prev,
        [layer.id]: empty ? "empty" : "ready",
      }));
      if (empty) {
        setOverlayErrors((prev) => ({
          ...prev,
          [layer.id]:
            humanLayerMessage(layer.error_message) ||
            "No raster cells intersect the study area",
        }));
      }
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), geoMs);
    try {
      const payload = await fetchLayerGeojsonResilient(
        project.id,
        layer.id,
        controller.signal,
      );
      setGeojsonByLayer((prev) => ({
        ...prev,
        [layer.id]: payload as import("@/lib/layer-filter").FeatureCollection,
      }));
      const n = payload.features?.length || 0;
      const errCode = payload.errorCode || "";
      const errRaw = humanLayerMessage(payload.errorMessage) || "";
      const count = layer.feature_count ?? 0;
      if (payload.displayMode === "tiles") {
        setGeojsonByLayer((prev) => ({
          ...prev,
          [layer.id]: extentFeatureCollection(layer.extent),
        }));
        setOverlayStatus((prev) => ({ ...prev, [layer.id]: "ready" }));
        return;
      }
      if (errCode === "EMPTY_CLIP" || ((payload.empty || n === 0) && !errCode)) {
        if (count > 0 && n === 0) {
          setOverlayStatus((prev) => ({ ...prev, [layer.id]: "error" }));
          setOverlayErrors((prev) => ({
            ...prev,
            [layer.id]:
              errRaw || "Layer has features but map data is missing — retry clip",
          }));
        } else {
          setOverlayStatus((prev) => ({ ...prev, [layer.id]: "empty" }));
          setOverlayErrors((prev) => ({
            ...prev,
            [layer.id]: errRaw || "No features intersect the study area",
          }));
        }
      } else if (n === 0) {
        setOverlayStatus((prev) => ({ ...prev, [layer.id]: "empty" }));
        setOverlayErrors((prev) => ({
          ...prev,
          [layer.id]: errRaw || "No features intersect the study area",
        }));
      } else {
        setOverlayStatus((prev) => ({ ...prev, [layer.id]: "ready" }));
      }
    } catch (err) {
      const timedOut = controller.signal.aborted;
      if (!timedOut && isTransientMapLoadError(err)) {
        mapLoadAttemptRef.current = 0;
        setMapGeoAttempt((n) => n + 1);
        return;
      }
      setOverlayStatus((prev) => ({ ...prev, [layer.id]: "error" }));
      setOverlayErrors((prev) => ({
        ...prev,
        [layer.id]: timedOut
          ? "Clip timed out"
          : err instanceof Error
            ? err.message
            : "Failed to load layer",
      }));
    } finally {
      window.clearTimeout(timer);
    }
  }

  async function turnIntoMap(blockIds?: string[], targetMapId?: string) {
    const ids =
      blockIds ||
      (selectedIds.size
        ? Array.from(selectedIds)
        : selectedLayerId
          ? [selectedLayerId]
          : []);
    const selected = layers.filter((b) => ids.includes(b.id) && b.projectLayerId);
    const projectLayerIds = selected.map((b) => b.projectLayerId!);
    await clipByProjectLayerIds(projectLayerIds, targetMapId, ids);
  }

  function toggleSelectLayer(id: string, shift: boolean) {
    setSelectedLayerId(id);
    setSelectedIds((prev) => {
      if (shift) {
        const next = new Set(prev);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        return next;
      }
      return new Set([id]);
    });
  }

  /**
   * The attribute table tied to this layer. An unlocked / edited table wins
   * over the original locked inspect, so Derive and the table icon use the
   * sheet the user has been changing — not a second copy of the stored layer.
   */
  function linkedSheetForLayer(layerId: string): SheetSession | null {
    if (!layerId) return null;
    const snap = snapshotRef.current;
    const tabs = [...snap.tabs, ...(snap.libraryTabs || [])];
    const matches = tabs.filter(
      (tab) =>
        tab.type === "clean-ai" &&
        tab.cleanAi &&
        sheetSessionLinksToLayer(tab.cleanAi, layerId),
    );
    if (!matches.length) return null;
    matches.sort((a, b) => {
      const aEdited = a.cleanAi?.lockAllColumns ? 0 : 1;
      const bEdited = b.cleanAi?.lockAllColumns ? 0 : 1;
      if (aEdited !== bEdited) return bEdited - aEdited;
      return (
        (b.cleanAi?.outputFields.length || 0) -
        (a.cleanAi?.outputFields.length || 0)
      );
    });
    return matches[0]?.cleanAi ?? null;
  }

  /**
   * Live rows for a layer whose attribute table has been edited (new columns,
   * formulas, cell edits). Null when the table is still the untouched locked
   * inspect — Derive then reads the stored layer.
   */
  function liveSheetDeriveSource(layerId: string): {
    featureCollection: FeatureCollection<Geometry | null>;
    orderedFields: string[];
    liveOnlyFields: string[];
    formulaPlan: ReturnType<typeof sheetChartFormulaPlan>;
    sheetColumns: DerivedSheetColumn[];
  } | null {
    const session = linkedSheetForLayer(layerId);
    if (!session) return null;
    const edited =
      session.lockAllColumns !== true ||
      Object.keys(session.manualValues || {}).length > 0;
    if (!edited) return null;
    const rows = getSheetRowsCache(sheetRowsCacheKey(project.id, session));
    if (!rows?.length) return null;
    const featureCollection = materializeSheetFeatureCollection(session, rows, {
      keepRowsWithoutGeometry: true,
      evaluateFormulas: true,
      applyDecimals: true,
    });
    if (!featureCollection.features.length) return null;
    const manuals = session.manualValues || {};
    const liveOnlyFields = orderedSheetOutputFields(session)
      .filter((field) => {
        if (!field.sources?.length) return true;
        for (const row of Object.values(manuals)) {
          const value = row?.[field.id];
          if (typeof value === "string" && value.trim().startsWith("=")) {
            return true;
          }
        }
        return false;
      })
      .map((field) => field.name);
    return {
      featureCollection,
      orderedFields: orderedSheetOutputFields(session).map((field) => field.name),
      liveOnlyFields,
      formulaPlan: sheetChartFormulaPlan(session, rows),
      sheetColumns: derivedSheetColumns(session),
    };
  }

  function openTableFor(
    projectLayerId: string,
    title: string,
    seed?: {
      fields?: string[];
      rows?: Record<string, unknown>[];
      columns?: DerivedSheetColumn[];
    },
  ) {
    const mapTitle =
      findMapBlock(snapshot, snapshot.activeMapBlockId)?.title?.trim() || "";
    const pl = (project.layers || []).find((l) => l.id === projectLayerId);
    if (isRasterProjectLayer(pl) || isImageProjectLayer(pl)) {
      toast(
        isImageProjectLayer(pl)
          ? "Image Layers Have No Attribute Table"
          : "Raster Layers Have No Attribute Table",
      );
      return;
    }
    const layerTitle =
      (pl?.display_title || "").trim() || title.trim() || "Layer";
    const mapFc = geojsonByLayer[projectLayerId] as
      | FeatureCollection
      | undefined;
    const fields = seed?.columns?.length
      ? undefined
      : seed?.fields?.length
        ? seed.fields.map((name) => ({
            name,
            alias: name,
            type: "string" as const,
          }))
        : inferSheetSourceFieldsFromGeojson(mapFc, pl?.field_aliases);
    const bindInspectSession = (session: SheetSession) => {
      let next = ensureSheetLayerSheet(session, {
        id: projectLayerId,
        title: layerTitle,
      });
      next = alignSheetToLayer(next, {
        layerId: projectLayerId,
        layerTitle,
        mapTitle,
      });
      if (projectLayerIsSheetsAiDerived(pl)) {
        next = bindSheetOutputLayer(next, projectLayerId);
      }
      return next;
    };
    let session = bindInspectSession(
      sheetInspectSessionFromLayer({
        layerId: projectLayerId,
        title: layerTitle,
        sheetName: layerTitle,
        fields,
      }),
    );
    if (seed?.columns?.length) {
      session = applyDerivedSheetLayout(session, seed.columns);
    }
    if (project.id && seed?.rows?.length) {
      const seen = new Set<string>();
      const seeded: SheetPreviewRow[] = [];
      seed.rows.forEach((props, index) => {
        const fid = String(props.__feature_id ?? index);
        let id = `single:${fid}`;
        if (seen.has(id)) id = `single:${fid}:${index}`;
        seen.add(id);
        const rawGeom = props.__geometry;
        const attrs = { ...props };
        delete attrs.__geometry;
        const geometry =
          rawGeom &&
          typeof rawGeom === "object" &&
          typeof (rawGeom as { type?: unknown }).type === "string"
            ? (rawGeom as SheetPreviewRow["geometry"])
            : null;
        seeded.push({
          id,
          matchStatus: "single",
          sourceProps: { A: attrs },
          geometry,
        });
      });
      setSheetRowsCache(sheetRowsCacheKey(project.id, session), seeded);
    } else if (
      project.id &&
      mapFc?.features?.length &&
      !isViewportTileLayer(pl) &&
      mapFc.features.some(
        (feature) =>
          feature.properties &&
          Object.keys(feature.properties).length > 0,
      )
    ) {
      const primed = buildSheetPreviewRows(
        session,
        { [projectLayerId]: mapFc },
        { limit: SHEET_ROW_PAGE },
      );
      if (primed.length) {
        setSheetRowsCache(
          sheetRowsCacheKey(project.id, session),
          primed,
        );
      }
    }
    const view = analysisSheetsViewMode(snapshot);
    setViewMode(view);
    setSplitLocked50(view === "split");
    setFocusSide("board");
    updateSnapshot((s) => {
      const allTabs = [...s.tabs, ...(s.libraryTabs || [])];
      const linked = allTabs.filter(
        (t) =>
          t.type === "clean-ai" &&
          t.cleanAi &&
          sheetSessionLinksToLayer(t.cleanAi, projectLayerId),
      );
      linked.sort((a, b) => {
        const aEdited = a.cleanAi?.lockAllColumns ? 0 : 1;
        const bEdited = b.cleanAi?.lockAllColumns ? 0 : 1;
        if (aEdited !== bEdited) return bEdited - aEdited;
        return (
          (b.cleanAi?.outputFields.length || 0) -
          (a.cleanAi?.outputFields.length || 0)
        );
      });
      const existing = linked[0];
      if (existing) {
        // Keep the table the user already edited. Rebuilding a locked inspect
        // from the stored layer drops columns that only exist on that sheet.
        const nextSession =
          existing.cleanAi && existing.cleanAi.outputFields.length
            ? existing.cleanAi
            : bindInspectSession(session);
        const inLib = (s.libraryTabs || []).some((t) => t.id === existing.id);
        const patch = (t: (typeof allTabs)[number]) =>
          t.id === existing.id
            ? { ...t, title: layerTitle, cleanAi: nextSession }
            : t;
        if (inLib) {
          return {
            ...s,
            libraryTabs: (s.libraryTabs || []).filter(
              (t) => t.id !== existing.id,
            ),
            tabs: [
              ...s.tabs,
              { ...existing, title: layerTitle, cleanAi: nextSession },
            ],
            activeTabId: existing.id,
            viewMode: analysisSheetsViewMode(s),
          };
        }
        return {
          ...s,
          tabs: s.tabs.map(patch),
          libraryTabs: (s.libraryTabs || []).map(patch),
          activeTabId: existing.id,
          viewMode: analysisSheetsViewMode(s),
        };
      }
      const tabNew = emptySheetTab({
        title: uniqueWorkspaceTabTitle(layerTitle, workspaceTabTitles(s)),
        cleanAi: session,
      });
      return {
        ...s,
        tabs: [...s.tabs, tabNew],
        activeTabId: tabNew.id,
        viewMode: analysisSheetsViewMode(s),
      };
    });
    setStackMenuId(null);
    toast(`Attribute Table · ${layerTitle}`);
    return session;
  }

  function storedMeasureSpec(field: {
    valueRule?: { kind?: string; unit?: string; edge?: string } | null;
  }): SheetGeometryMeasure | null {
    const rule = field.valueRule;
    if (!rule) return null;
    if (rule.kind === "polygon_area" && isAreaDisplayUnit(rule.unit)) {
      return { kind: "area", unit: rule.unit };
    }
    if (rule.kind === "geometry_length" && isLengthDisplayUnit(rule.unit)) {
      return {
        kind: rule.edge === "perimeter" ? "perimeter" : "length",
        unit: rule.unit,
      };
    }
    return null;
  }

  function featureIdOfSheetRow(row: SheetPreviewRow): string | null {
    for (const bag of Object.values(row.sourceProps || {})) {
      const id = bag?.__feature_id;
      if (id != null && String(id).trim()) return String(id);
    }
    const match = /^single:([^:]+)/.exec(row.id);
    return match?.[1] || null;
  }

  function writeStoredMeasure(
    session: SheetSession,
    fieldId: string,
    spec: SheetGeometryMeasure,
    features: MeasuredFeature[],
    format: MeasureNumberFormat,
  ): SheetSession {
    if (!features.length) return session;
    if (!session.outputFields.some((field) => field.id === fieldId)) return session;
    const byId = new Map(features.map((feature) => [feature.id, feature]));
    const rows = getSheetRowsCache(sheetRowsCacheKey(project.id, session)) || [];
    const readings = new Map<string, SheetGeometryMeasure>();
    readings.set(fieldId, spec);
    for (const field of session.outputFields) {
      const reading = storedMeasureSpec(field);
      if (reading) readings.set(field.id, reading);
    }
    const outputFields = session.outputFields.map((field) => {
      if (field.id === fieldId) {
        return { ...field, type: "string" as const, valueRule: { kind: "manual" as const } };
      }
      if (readings.has(field.id) && field.valueRule?.kind !== "manual") {
        return { ...field, valueRule: { kind: "manual" as const } };
      }
      return field;
    });
    const manual = { ...(session.manualValues || {}) };
    const write = (rowId: string, feature: MeasuredFeature) => {
      const cell = { ...(manual[rowId] || {}) };
      let changed = false;
      for (const [id, reading] of readings) {
        if (cell[id] != null && cell[id] !== "") continue;
        const numeric = measuredFeatureValue(feature, reading);
        if (numeric == null) continue;
        cell[id] =
          id === fieldId ? formatMeasureValue(numeric, reading, format) : numeric;
        changed = true;
      }
      if (changed) manual[rowId] = cell;
    };
    for (const feature of features) write(`single:${feature.id}`, feature);
    for (const row of rows) {
      const fid = featureIdOfSheetRow(row);
      const feature = fid ? byId.get(fid) : undefined;
      if (feature) write(row.id, feature);
    }
    return commitSheetActiveSheet({ ...session, outputFields, manualValues: manual });
  }

  function applyGeometryMeasure(
    layerId: string,
    spec: SheetGeometryMeasure,
    format: MeasureNumberFormat = "number",
  ) {
    const pl = (project.layers || []).find((l) => l.id === layerId);
    if (isRasterProjectLayer(pl) || isImageProjectLayer(pl)) {
      toast(
        isImageProjectLayer(pl)
          ? "Image Layers Have No Attribute Table"
          : "Raster Layers Have No Attribute Table",
      );
      return;
    }
    const layerTitle =
      (pl?.display_title || "").trim() || "Layer";
    const mapTitle =
      findMapBlock(snapshot, snapshot.activeMapBlockId)?.title?.trim() || "";
    const mapFc = geojsonByLayer[layerId] as FeatureCollection | undefined;
    const fields = inferSheetSourceFieldsFromGeojson(mapFc, pl?.field_aliases);
    const nameBase =
      spec.kind === "area" ? `area_${spec.unit}` : `${spec.kind}_${spec.unit}`;
    let fieldId = "";
    const withMeasure = (session: SheetSession) => {
      const added = addSheetStaticMeasureColumn(
        session,
        geometryMeasureColumnLabel(spec),
        nameBase,
      );
      fieldId = added.fieldId;
      return added.session;
    };
    const seed = () => {
      let next = ensureSheetLayerSheet(
        sheetInspectSessionFromLayer({
          layerId,
          title: layerTitle,
          sheetName: layerTitle,
          fields,
        }),
        { id: layerId, title: layerTitle },
      );
      next = alignSheetToLayer(next, { layerId, layerTitle, mapTitle });
      if (projectLayerIsSheetsAiDerived(pl)) {
        next = bindSheetOutputLayer(next, layerId);
      }
      return next;
    };
    const view = analysisSheetsViewMode(snapshot);
    setViewMode(view);
    setSplitLocked50(view === "split");
    setFocusSide("board");
    const closeTools = (s: typeof snapshot) => {
      let next = closeDockedPaneTab(s, "spatial-tools");
      const panes = next.panes;
      if (panes?.["spatial-tools"]) {
        next = {
          ...next,
          panes: {
            ...panes,
            "spatial-tools": {
              ...panes["spatial-tools"],
              placement: "closed",
              activeToolId: null,
            },
          },
        };
      }
      return next;
    };
    updateSnapshot(closeTools, { history: false });
    toast(`Adding ${geometryMeasureColumnLabel(spec)}`);
    const projectId = project.id;
    void fetchMeasuredFeatures(projectId, layerId)
      .then((features) => {
        if (!features.length) {
          toast("Could not measure every entry");
          return;
        }
        updateSnapshot((s) => {
          fieldId = "";
          const base = closeTools(s);
          const allTabs = [...base.tabs, ...(base.libraryTabs || [])];
          const links = (session: SheetSession) =>
            sheetSessionLinksToLayer(session, layerId);
          const active = allTabs.find((t) => t.id === base.activeTabId);
          const linked = allTabs.filter(
            (t) => t.type === "clean-ai" && t.cleanAi && links(t.cleanAi),
          );
          const activeLinked =
            active?.type === "clean-ai" && active.cleanAi && links(active.cleanAi)
              ? active
              : null;
          const existing = activeLinked || linked[0];
          const board = analysisSheetsViewMode(base);
          const measured = (session: SheetSession) =>
            writeStoredMeasure(withMeasure(session), fieldId, spec, features, format);
          if (existing?.cleanAi) {
            const nextSession = measured(existing.cleanAi);
            const opened = { ...existing, cleanAi: nextSession };
            const inLib = (base.libraryTabs || []).some((t) => t.id === existing.id);
            if (inLib) {
              return {
                ...base,
                libraryTabs: (base.libraryTabs || []).filter((t) => t.id !== existing.id),
                tabs: [...base.tabs, opened],
                activeTabId: existing.id,
                viewMode: board,
              };
            }
            const patch = (t: (typeof allTabs)[number]) =>
              t.id === existing.id ? opened : t;
            return {
              ...base,
              tabs: base.tabs.map(patch),
              libraryTabs: (base.libraryTabs || []).map(patch),
              activeTabId: existing.id,
              viewMode: board,
            };
          }
          const tabNew = emptySheetTab({
            title: uniqueWorkspaceTabTitle(layerTitle, workspaceTabTitles(base)),
            cleanAi: measured(seed()),
          });
          return {
            ...base,
            tabs: [...base.tabs, tabNew],
            activeTabId: tabNew.id,
            viewMode: board,
          };
        });
      })
      .catch(() => {
        toast("Could not measure every entry");
      });
  }

  function openSheetToolboxJob(jobId: string) {
    const tools = snapshotRef.current.panes?.["spatial-tools"];
    const layerId = tools?.actingLayerId || null;
    const current = activeTab(snapshotRef.current);
    if (current.type !== "clean-ai") {
      if (!layerId) {
        toast("Select a dataset in Toolbox first");
        return;
      }
      const pl = (project.layers || []).find((l) => l.id === layerId);
      if (isRasterProjectLayer(pl)) {
        toast("Raster Layers Have No Attribute Table");
        return;
      }
      closeSpatialToolsEverywhere();
      openTableFor(layerId, (pl?.display_title || "").trim() || "Layer");
    } else {
      closeSpatialToolsEverywhere();
    }
    setPendingSheetJob(jobId);
  }

  function forkInspectToDatasetAi(
    session: SheetSession,
    pending?: { rowId: string; fieldId: string; seed?: string },
    tableId?: string,
  ) {
    let nextSession: SheetSession = { ...session, stage: "values" };
    if (pending?.seed) {
      nextSession = {
        ...nextSession,
        manualValues: {
          ...nextSession.manualValues,
          [pending.rowId]: {
            ...(nextSession.manualValues[pending.rowId] || {}),
            [pending.fieldId]: pending.seed,
          },
        },
      };
    }
    updateSnapshot((s) => {
      const tabNew = emptySheetTab({
        title: uniqueWorkspaceTabTitle(
          sheetDisplayTitle(nextSession.title) || SHEET_DEFAULT_TITLE,
          workspaceTabTitles(s),
        ),
        cleanAi: nextSession,
      });
      return {
        ...s,
        tabs: [...s.tabs, tabNew],
        activeTabId: tabNew.id,
        viewMode: "board-full" as const,
        attributeTables: tableId
          ? (s.attributeTables || []).filter((t) => t.id !== tableId)
          : s.attributeTables,
      };
    });
    toast("Editing a copy — the catalog layer is unchanged");
  }

  function removeLayerBlock(blockId: string, opts?: { silent?: boolean }) {
    const tab = activeTab(snapshot);
    const block = tab.layerBlocks.find((b) => b.id === blockId);
    const layerId = block?.projectLayerId || block?.derivedLayerId || "";
    if (layerId) {
      forgetProjectLayer(layerId);
      setLayerMenuId(null);
      if (!opts?.silent) toast("Layer removed from the project");
      return;
    }
    updateSnapshot((s) => ({
      ...s,
      tabs: s.tabs.map((tab) =>
        tab.id !== activeTab(s).id
          ? tab
          : {
              ...tab,
              layerBlocks: tab.layerBlocks.filter((block) => block.id !== blockId),
            },
      ),
      boardRemovedIds: (s.boardRemovedIds || []).filter((id) => id !== blockId),
    }));
    setLayerMenuId(null);
    if (!opts?.silent) toast("Layer deleted");
  }

  function layerBlockDeleteImpact(layerId: string): {
    title: string;
    message: string;
  } {
    const layer = (project.layers || []).find((l) => l.id === layerId);
    const title = layer?.display_title || "this layer";
    // Count map blocks (across tabs) that paint this layer.
    let mapCount = 0;
    for (const tab of snapshot.tabs || []) {
      for (const mb of tab.mapBlocks || []) {
        const inStack = (mb.stack || []).some(
          (s) => s.projectLayerId === layerId,
        );
        const inOverlay = (mb.overlayLayerIds || []).includes(layerId);
        if (inStack || inOverlay) mapCount += 1;
      }
    }
    const geoTied =
      Boolean(layer?.catalog_source_id) ||
      (layer?.feature_count || 0) > 0 ||
      (layer?.coverage_kind || "") === "raster" ||
      isDerivedAnalysisLayer(layer);
    if (!geoTied) {
      return {
        title: `Delete “${title}”?`,
        message:
          "This isn’t tied to geospatial data. It will be deleted from the project.",
      };
    }
    const mapPart = mapCount
      ? ` and ${mapCount} map block${mapCount === 1 ? "" : "s"}`
      : "";
    return {
      title: `Delete “${title}”?`,
      message: `This removes the layer from the project${mapPart}; its attribute table closes too. This can’t be undone.`,
    };
  }

  function requestLayerBlockDelete(blockId: string) {
    const tab = activeTab(snapshot);
    const block = tab.layerBlocks.find((b) => b.id === blockId);
    const layerId = block?.projectLayerId || block?.derivedLayerId || "";
    if (!layerId) {
      // Board-copy card with no backing layer — nothing geospatial to warn about.
      removeLayerBlock(blockId);
      return;
    }
    setLayerMenuId(null);
    setPendingLayerBlockDelete(blockId);
  }

  function removeOtherBlock(blockId: string) {
    updateSnapshot((s) => ({
      ...s,
      boardRemovedIds: Array.from(
        new Set([...(s.boardRemovedIds || []), blockId]),
      ),
    }));
    setOtherMenuId(null);
    toast("Removed from board");
  }

  function removeMapBlock(mapId: string) {
    const t = activeTab(snapshot);
    const visibleMaps = t.mapBlocks.filter((m) =>
      isBoardBlockVisible(snapshot, m.id),
    );
    if (visibleMaps.length <= 1 && visibleMaps.some((m) => m.id === mapId)) {
      toast("Cannot remove the last map on this tab");
      setMapMenuOpenId(null);
      return;
    }
    const map = t.mapBlocks.find((block) => block.id === mapId);
    const layerIds = new Set<string>();
    if (map) {
      for (const entry of stackFromMap(map)) {
        if (entry.projectLayerId) layerIds.add(entry.projectLayerId);
      }
      if (map.analysisPanel?.resultLayerId) {
        layerIds.add(map.analysisPanel.resultLayerId);
      }
    }
    updateSnapshot((s) => deleteMapBlockFromSnapshot(s, mapId));
    const drop = [...layerIds].filter(Boolean);
    if (drop.length) deleteProjectLayersFromServer(drop);
    setMapMenuOpenId(null);
    toast("Map deleted");
  }

  function requestFit(mode: "all" | "study" | "layers") {
    setFitMode(mode);
    setFitToken((n) => n + 1);
    // Clear inspect chrome so the upper detail pane dismisses with Fit.
    closeFeatureInspect();
    setSheetMapFocus(null);
    setAttrTableDetail(null);
    setAttrTableDetailCollapsed(false);
  }

  function holdSheetPinClear() {
    const gen = ++sheetPinHoldGenRef.current;
    sheetPinHoldRef.current = true;
    window.setTimeout(() => {
      if (sheetPinHoldGenRef.current === gen) sheetPinHoldRef.current = false;
    }, 2000);
  }

  function clearLocatePaint() {
    for (const id of locatePaintRef.current) window.clearTimeout(id);
    locatePaintRef.current = [];
  }

  function exitAttrLocate() {
    clearLocatePaint();
    sheetPinHoldRef.current = false;
    locateVeilGenRef.current += 1;
    setLocateMapVeil(false);
    setSheetLocate(false);
    setSheetMapFocus(null);
    mapApiRef.current?.highlightFeature(null);
    setViewMode("board-full");
  }

  /** Sheets: keep ~1/3 map · 2/3 tab (no responsive map expand), fly to lat/lon. */
  function focusSheetRowOnMap(
    coords: {
      lng: number;
      lat: number;
      rowId: string;
    },
    opts?: {
      zoom?: boolean;
      bounds?: [number, number, number, number];
      /** Attribute-table Locate: fit the real shape, no purple pin. */
      locate?: boolean;
      /** Dataset AI View on Map pin. Locate and map-click reverse leave this off. */
      pin?: boolean;
      geometry?: { type: string; coordinates?: unknown } | null;
      layerId?: string | null;
      featureId?: string | null;
      properties?: Record<string, unknown> | null;
    },
  ) {
    const locating = opts?.locate === true;
    const showPin = opts?.pin !== false && !locating && opts?.zoom !== false;
    closeFeatureInspect();
    setAttrTableDetail(null);
    if (locating) {
      setSheetMapFocus(null);
      setSheetLocate(true);
      setViewMode("split");
      setSplitLocked50(false);
      setFocusSide("board");
    } else if (showPin) {
      setSheetMapFocus(coords);
      setViewMode("split");
      setSplitLocked50(false);
      setFocusSide("board"); // mapPct forced to 35% while sheetMapFocus is set
    }
    const analysisMapId =
      tab.type === "clean-ai" &&
      sheetActiveSheetReviewsAnalysis(tab.cleanAi)
        ? mapBlockIdForAnalysisSession(snapshot, tab.cleanAi)
        : null;
    if ((locating || showPin) && analysisMapId && snapshot.activeMapBlockId !== analysisMapId) {
      holdSheetPinClear();
      updateSnapshot(
        (s) => ({ ...s, activeMapBlockId: analysisMapId }),
        { history: false, persist: false },
      );
    }
    const geometry = opts?.geometry ?? null;
    const focusLayer = (project.layers || []).find((layer) => layer.id === opts?.layerId);
    const tileShapes =
      locating &&
      isViewportTileLayer(focusLayer) &&
      viewportPaint(focusLayer?.geometry_kind) !== "point";
    if (opts?.bounds && (locating || showPin)) {
      const bounds = opts.bounds;
      holdSheetPinClear();
      if (locating && opts.layerId) {
        const maps = [...snapshot.tabs, ...(snapshot.libraryTabs || [])].flatMap(
          (item) => (item.type === "map" ? item.mapBlocks || [] : []),
        );
        const showsLayer = (block: (typeof maps)[number]) =>
          stackFromMap(block).some(
            (entry) =>
              entry.projectLayerId === opts.layerId && entry.visible !== false,
          );
        const active = maps.find((block) => block.id === snapshot.activeMapBlockId);
        const host =
          (active && showsLayer(active) ? active : null) || maps.find(showsLayer);
        if (host && host.id !== snapshot.activeMapBlockId) {
          updateSnapshot(
            (s) => ({ ...s, activeMapBlockId: host.id }),
            { history: false, persist: false },
          );
        }
      }
      if (locating && opts.properties && Object.keys(opts.properties).length) {
        setAttrTableDetail({
          properties: opts.properties,
          layerTitle: focusLayer?.display_title || "Feature",
          projectLayerId: opts.layerId || undefined,
          featureIndex: null,
          featureId: opts.featureId || null,
          displayField: focusLayer?.display_field || null,
        });
        // Locate uses the narrow third. Keep the card as a title chip.
        setAttrTableDetailCollapsed(true);
      }
      const lod =
        snapshot.mapUi?.displayLodByLayer?.[opts?.layerId || ""] || "fast";
      const minZoom = tileShapes
        ? viewportPaint(focusLayer?.geometry_kind) === "line"
          ? 12
          : polygonFeatureZoom(lod === "detail" || lod === "full")
        : undefined;
      const settleVeil = locating
        ? (() => {
            const gen = ++locateVeilGenRef.current;
            setLocateMapVeil(true);
            return () => {
              if (locateVeilGenRef.current === gen) setLocateMapVeil(false);
            };
          })()
        : null;
      // The split animates for ~320ms. Fit after the map column is the 1/3 width.
      window.setTimeout(() => {
        mapApiRef.current?.fitBounds(bounds, {
          ...(tileShapes ? { minZoom, lock: true, keepHighlight: true } : {}),
          ...(settleVeil ? { onFitted: settleVeil } : {}),
        });
        if (locating && geometry) {
          mapApiRef.current?.highlightFeature(geometry);
          clearLocatePaint();
          const paint = () => mapApiRef.current?.highlightFeature(geometry);
          for (const delay of [700, 1400]) {
            locatePaintRef.current.push(window.setTimeout(paint, delay));
          }
        }
        if (settleVeil) window.setTimeout(settleVeil, 1600);
      }, 420);
    } else if (showPin && opts?.zoom !== false) {
      holdSheetPinClear();
      applyTableMapFocus([coords.lng, coords.lat], "dynamic");
    }
  }

  function transferSheetToWorkbook(opts: {
    targetTabId: string;
    sheetId: string;
    mode: "copy" | "move";
    session: SheetSession;
  }): boolean {
    if (opts.targetTabId === SHEET_TRANSFER_NEW_TAB) {
      const sheetName =
        (opts.session.sheets || []).find((sh) => sh.id === opts.sheetId)
          ?.name || "Sheet";
      const createdTitle = uniqueWorkspaceTabTitle(
        sheetName,
        workspaceTabTitles(snapshot),
      );
      const transferred = transferSheetToNewWorkbook(
        opts.session,
        opts.sheetId,
        opts.mode,
        createdTitle,
      );
      if (!transferred) {
        toast(
          opts.mode === "move"
            ? "Could not move that sheet"
            : "Could not copy that sheet",
        );
        return false;
      }
      updateSnapshot((s) => {
        const tabNew = emptySheetTab({
          title: createdTitle,
          cleanAi: transferred.dest,
        });
        return {
          ...s,
          tabs: [
            ...s.tabs.map((t) => {
              if (t.id !== tab.id) return t;
              const titleRaw = t.title || SHEET_DEFAULT_TITLE;
              return {
                ...t,
                title: titleRaw,
                cleanAi: { ...transferred.source, title: titleRaw },
              };
            }),
            tabNew,
          ],
          activeTabId: tabNew.id,
        };
      });
      toast(
        opts.mode === "move"
          ? `Moved to “${createdTitle}”`
          : `Copied to “${createdTitle}”`,
      );
      return true;
    }
    const destTab = snapshot.tabs.find((t) => t.id === opts.targetTabId);
    if (!destTab || destTab.type !== "clean-ai") {
      toast("That Sheet tab is gone");
      return false;
    }
    if (destTab.id === tab.id) {
      if (opts.mode === "move") {
        toast("Move that sheet to another Sheet tab");
        return false;
      }
      const next = duplicateSheet(opts.session, opts.sheetId);
      if (next === opts.session) {
        toast(`This workbook can have ${SHEET_SHEET_CAP} sheets`);
        return false;
      }
      const titleRaw = tab.title || SHEET_DEFAULT_TITLE;
      updateSnapshot((s) => ({
        ...s,
        tabs: s.tabs.map((t) =>
          t.id === tab.id
            ? { ...t, title: titleRaw, cleanAi: { ...next, title: titleRaw } }
            : t,
        ),
      }));
      toast(`Copied to “${destTab.title || "Sheet"}”`);
      return true;
    }
    const destSession =
      destTab.cleanAi ||
      emptySheetTab({ title: destTab.title }).cleanAi!;
    if ((destSession.sheets?.length || 1) >= SHEET_SHEET_CAP) {
      toast(
        `“${destTab.title || "Sheet"}” already has ${SHEET_SHEET_CAP} sheets`,
      );
      return false;
    }
    const transferred = transferSheetBetweenWorkbooks(
      opts.session,
      destSession,
      opts.sheetId,
      opts.mode,
    );
    if (!transferred) {
      toast(
        opts.mode === "move"
          ? "Could not move that sheet"
          : "Could not copy that sheet",
      );
      return false;
    }
    updateSnapshot((s) => ({
      ...s,
      tabs: s.tabs.map((t) => {
        if (t.id === tab.id) {
          const titleRaw = t.title || SHEET_DEFAULT_TITLE;
          return {
            ...t,
            title: titleRaw,
            cleanAi: { ...transferred.source, title: titleRaw },
          };
        }
        if (t.id === destTab.id) {
          const titleRaw = t.title || SHEET_DEFAULT_TITLE;
          return {
            ...t,
            title: titleRaw,
            cleanAi: { ...transferred.dest, title: titleRaw },
          };
        }
        return t;
      }),
    }));
    const destTitle = destTab.title || "Sheet";
    toast(
      opts.mode === "move"
        ? `Moved to “${destTitle}”`
        : `Copied to “${destTitle}”`,
    );
    return true;
  }

  /** Popups that belong to the map only open while it is on screen. */
  function showMapBesideBoard() {
    setViewMode((mode) => (mode === "board-full" ? "split" : mode));
  }

  /** Prefer 50/50 split + right-side symbology pane (project setting; default on). */
  function applySymbologyOpenLayout() {
    if (snapshot.symbologyOpensSplit === false) return;
    setViewMode("split");
    setSplitLocked50(true);
  }

  function symbologyOpenGeometry(
    prev?: { x: number; y: number; w: number; h: number } | null,
  ) {
    const w = prev && prev.w >= 520 ? prev.w : 560;
    const h = prev && prev.h >= 540 ? prev.h : 580;
    const margin = 24;
    const x =
      typeof window !== "undefined"
        ? Math.max(margin, window.innerWidth - w - margin)
        : 48;
    const y = 72;
    return { x, y, w, h };
  }

  function toggleSymbologyPane() {
    const cur = snapshot.panes?.symbology?.placement || "closed";
    const opening = cur !== "floating";
    updateSnapshot((s) => {
      const place = s.panes?.symbology?.placement || "closed";
      const first = stackFromMap(mapCard).find((x) => x)?.projectLayerId || null;
      if (place === "docked-tab") {
        return {
          ...s,
          panes: {
            ...(s.panes as NonNullable<typeof s.panes>),
            symbology: {
              ...(s.panes?.symbology as NonNullable<
                typeof s.panes
              >["symbology"]),
              placement: "floating" as const,
            },
          },
        };
      }
      if (place === "floating") {
        // Already open — keep singleton floating (no duplicate)
        return s;
      }
      const prev = s.panes?.symbology;
      const geometry = symbologyOpenGeometry(prev?.geometry);
      return {
        ...s,
        panes: {
          ...(s.panes as NonNullable<typeof s.panes>),
          symbology: {
            ...(prev || {
              placement: "closed" as const,
              geometry,
            }),
            geometry,
            placement: "floating",
            actingLayerId: prev?.actingLayerId || first,
          },
        },
      };
    }, { history: false });
    if (opening) applySymbologyOpenLayout();
  }

  function toggleSpatialToolsPane() {
    const cur = snapshot.panes?.["spatial-tools"]?.placement || "closed";
    if (cur === "floating" || cur === "docked-tab") {
      closeSpatialToolsEverywhere();
      return;
    }
    updateSnapshot((s) => {
      const first = stackFromMap(mapCard).find((x) => x)?.projectLayerId || null;
      // Toolbox is floating-only — never open as a docked tab.
      const next = closeDockedPaneTab(s, "spatial-tools");
      const prev = next.panes?.["spatial-tools"];
      const geometry =
        prev?.geometryPlaced && prev.geometry
          ? prev.geometry
          : defaultSpatialToolsGeometry();
      return {
        ...next,
        panes: {
          ...(next.panes as NonNullable<typeof next.panes>),
          "spatial-tools": {
            ...(prev || {
              placement: "closed" as const,
              geometry,
            }),
            geometry,
            placement: "floating",
            actingLayerId: prev?.actingLayerId || first,
            activeToolId: null,
          },
        },
      };
    });
  }

  function toggleToolboxFromSheet(layerId: string | null) {
    const cur = snapshot.panes?.["spatial-tools"]?.placement || "closed";
    if (cur === "floating" || cur === "docked-tab") {
      closeSpatialToolsEverywhere();
      return;
    }
    updateSnapshot((s) => {
      const next = closeDockedPaneTab(s, "spatial-tools");
      const prev = next.panes?.["spatial-tools"];
      const geometry =
        prev?.geometryPlaced && prev.geometry
          ? prev.geometry
          : defaultSpatialToolsGeometry();
      return {
        ...next,
        panes: {
          ...(next.panes as NonNullable<typeof next.panes>),
          "spatial-tools": {
            ...(prev || {
              placement: "closed" as const,
              geometry,
            }),
            geometry,
            placement: "floating",
            actingLayerId: layerId || prev?.actingLayerId || null,
            activeToolId: null,
          },
        },
      };
    });
  }

  type SpatialCreatedLayer = {
    id: string;
    title: string;
    featureCount?: number;
    role?: string;
    status?: string;
    display_title?: string;
    catalog_layer_id?: string;
    catalog_source_id?: string | null;
    layer_key?: string | null;
    sort_order?: number;
    dimension?: string;
    geometry_kind?: string | null;
    coverage_kind?: string | null;
    display_mode?: string | null;
    tile_min_zoom?: number | null;
    extent?: number[] | null;
    feature_count?: number;
  };

  function mergeSpatialCreatedLayers(created: SpatialCreatedLayer[]) {
    setProject((p) => {
      let layers = [...(p.layers || [])];
      for (const layer of created) {
        const pl: ProjectLayer = {
          id: layer.id,
          catalog_source_id: layer.catalog_source_id ?? null,
          catalog_layer_id: layer.catalog_layer_id || `derived-${layer.id.slice(0, 8)}`,
          layer_key: layer.layer_key ?? null,
          dimension: layer.dimension || "derived",
          display_title: layer.display_title || layer.title,
          status: layer.status || "clipped",
          sort_order: layer.sort_order ?? layers.length + 1,
          feature_count: layer.featureCount ?? layer.feature_count,
          geometry_kind: layer.geometry_kind ?? undefined,
          coverage_kind: layer.coverage_kind ?? undefined,
          display_mode: layer.display_mode ?? undefined,
          tile_min_zoom: layer.tile_min_zoom ?? undefined,
          extent: layer.extent ?? undefined,
        };
        const idx = layers.findIndex((l) => l.id === pl.id);
        if (idx >= 0) layers[idx] = { ...layers[idx]!, ...pl };
        else layers = [...layers, pl];
      }
      return { ...p, layers };
    });
  }

  function attachSpatialResultLayers(
    created: SpatialCreatedLayer[],
    opts?: {
      openOnNewMap?: boolean;
      targetMapId?: string | null;
      mapTitle?: string;
      extend?: (draft: WorkspaceSnapshot, mapId: string) => WorkspaceSnapshot;
      /** Leave the map pane, camera, and board framing where they are. */
      keepView?: boolean;
    },
  ) {
    if (!created.length) return;
    const takenTitles = [
      ...projectBlockTitles(snapshotRef.current),
      ...(project.layers || []).map((layer) => layer.display_title || ""),
    ];
    const named = created.map((layer) => {
      const title = uniqueWorkspaceBlockTitle(layer.title, takenTitles);
      takenTitles.push(title);
      return { ...layer, title, display_title: title };
    });
    mergeSpatialCreatedLayers(named);
    let highlightMapId: string | null = null;
    updateSnapshot((s) => {
      let next = s;
      let mapTab = resolveBoardAssetTab(next, {
        mapBlockId: opts?.targetMapId || next.activeMapBlockId,
      });
      let targetId = opts?.targetMapId || next.activeMapBlockId;

      if (opts?.openOnNewMap && !opts?.targetMapId) {
        const mapTitle = uniqueWorkspaceBlockTitle(
          opts?.mapTitle || "Overlap Analysis Map",
          projectBlockTitles(next),
        );
        const origin = boardContentOrigin();
        const nearMap =
          resolveMapBlockForLayer(mapTab, null, next.activeMapBlockId) ||
          mapTab.mapBlocks[mapTab.mapBlocks.length - 1] ||
          null;
        const pos = placeFreshBlock(
          { w: origin.mapW, h: origin.mapH },
          mapTab,
          nearMap,
        );
        const mb = createMapBlockForSnapshot(s, mapTab.mapBlocks.length, mapTitle, pos);
        targetId = mb.id;
        next = {
          ...next,
          activeMapBlockId: mb.id,
          tabs: next.tabs.map((tab) =>
            tab.id === mapTab.id
              ? { ...tab, mapBlocks: [...tab.mapBlocks, mb] }
              : tab,
          ),
        };
        mapTab = resolveBoardAssetTab(next, { mapBlockId: mb.id });
      }

      const targetMap = resolveMapBlockForLayer(mapTab, null, targetId);
      if (!targetMap) return next;
      highlightMapId = targetMap.id;

      next = {
        ...next,
        activeTabId: opts?.keepView ? next.activeTabId : mapTab.id,
        activeMapBlockId: opts?.keepView ? next.activeMapBlockId : targetMap.id,
        tabs: next.tabs.map((tab) => {
          if (tab.id !== mapTab.id) return tab;
          const layerBlocks = [...tab.layerBlocks];
          const maps = tab.mapBlocks.map((mb) => {
            if (mb.id !== targetMap.id) return mb;
            const stack = [...(mb.stack || [])];
            const overlays = [...(mb.overlayLayerIds || [])];
            for (const layer of named) {
              if (!stack.some((e) => e.projectLayerId === layer.id)) {
                stack.push({
                  projectLayerId: layer.id,
                  visible: true,
                  title: layer.title,
                });
              }
              if (!overlays.includes(layer.id)) overlays.push(layer.id);
              if (!layerBlocks.some((b) => b.projectLayerId === layer.id)) {
                const pos = placeFreshBlock(
                  { w: 340, h: 52 },
                  { ...tab, layerBlocks },
                  mb,
                );
                layerBlocks.push({
                  id: `lb-${layer.id.slice(0, 8)}`,
                  type: "layer" as const,
                  kind: "filter" as const,
                  projectLayerId: layer.id,
                  sourceId: null,
                  layerId: layer.id,
                  dimension: "derived",
                  title: layer.title,
                  status: "clipped",
                  x: pos.x,
                  y: pos.y,
                  w: pos.w,
                  h: 96,
                  derivedLayerId: layer.id,
                });
              }
            }
            return {
              ...mb,
              stack,
              overlayLayerIds: overlays,
            };
          });
          return { ...tab, layerBlocks, mapBlocks: maps };
        }),
      };

      for (const layer of named) {
        next = writeMapLayerStyleSynced(
          next,
          targetMap.id,
          layer.id,
          layer.display_mode === "tiles"
            ? randomViewportTileStyle(layer.geometry_kind)
            : layer.role === "overlap"
              ? defaultLayerStyle(styleGeometryFromLayerKind(layer.geometry_kind))
              : matchAnalysisLayerStyle(layer.role),
          STUDY_AREA_LAYER_ID,
        );
      }
      if (opts?.extend && highlightMapId) {
        next = opts.extend(next, highlightMapId);
      }
      return next;
    });
    if (highlightMapId && !opts?.keepView) {
      setSelectedIds(new Set([highlightMapId]));
      setFocusSide("map");
      setViewMode((m) => (m === "board-full" ? "split" : m));
    }
    if (!opts?.keepView) setFitToken((n) => n + 1);
  }

  function closeSpatialToolsIn(s: WorkspaceSnapshot): WorkspaceSnapshot {
    const next = closeDockedPaneTab(s, "spatial-tools");
    const panes = next.panes;
    if (!panes?.["spatial-tools"]) return next;
    return {
      ...next,
      panes: {
        ...panes,
        "spatial-tools": {
          ...panes["spatial-tools"],
          placement: "closed",
          activeToolId: null,
        },
      },
    };
  }

  function frameBoardOnAnalysisBlock(
    draft: WorkspaceSnapshot,
    block: { x: number; y: number; w?: number; h?: number },
  ): WorkspaceSnapshot {
    const vw = boardRef.current?.clientWidth || 800;
    const vh = boardRef.current?.clientHeight || 560;
    const width = (block.w || 420) + 168;
    const height = block.h || 280;
    return {
      ...draft,
      board: centerBoardOnWorldPoint(
        block.x + width / 2,
        block.y + height / 2,
        vw,
        vh,
        draft.board?.zoom,
        currentBoardExtent(),
      ),
    };
  }

  function beginAnalysisRun(input: {
    tool: string;
    titleA: string;
    titleB: string;
  }) {
    const live = snapshotRef.current;
    const closed = closeSpatialToolsIn(live);
    const mapTab = resolveBoardAssetTab(closed, {
      mapBlockId: closed.activeMapBlockId,
    });
    const origin = boardContentOrigin();
    const nearMap =
      resolveMapBlockForLayer(mapTab, null, closed.activeMapBlockId) ||
      mapTab.mapBlocks[mapTab.mapBlocks.length - 1] ||
      null;
    const pos = placeFreshBlock(
      { w: origin.mapW, h: origin.mapH },
      mapTab,
      nearMap,
    );
    const title = uniqueWorkspaceBlockTitle(
      analysisKindLabel(input.tool),
      projectBlockTitles(closed),
    );
    const mb = createMapBlockForSnapshot(
      closed,
      mapTab.mapBlocks.length,
      title,
      pos,
    );
    mb.kind = "analysis";
    mb.w = 420;
    mb.h = 280;
    mb.analysisPanel = {
      tool: input.tool,
      titleA: input.titleA,
      titleB: input.titleB,
      resultLayerId: "",
      status: "running",
      run: {
        outcome: "empty",
        innerCount: 0,
        boundaryCount: 0,
        matchedCount: null,
        matchedComplete: false,
        summary: "Running",
        detail: "",
      },
    };
    const keepView = input.tool === "clip";
    const next: WorkspaceSnapshot = {
      ...closed,
      activeMapBlockId: keepView ? closed.activeMapBlockId : mb.id,
      activeTabId: keepView ? closed.activeTabId : mapTab.id,
      tabs: closed.tabs.map((tab) =>
        tab.id === mapTab.id
          ? { ...tab, mapBlocks: [...tab.mapBlocks, mb] }
          : tab,
      ),
    };
    const framed = keepView ? next : frameBoardOnAnalysisBlock(next, mb);
    analysisRunMapIdRef.current = mb.id;
    const started = performance.now();
    setAnalysisRun({ mapId: mb.id, started, now: started });
    updateSnapshot(() => framed);
    if (!keepView) {
      setSelectedIds(new Set([mb.id]));
      setFocusSide("map");
      setViewMode((mode) => (mode === "board-full" ? "split" : mode));
    }
  }

  function failAnalysisRun(message: string) {
    const mapId = analysisRunMapIdRef.current;
    analysisRunMapIdRef.current = null;
    setAnalysisRun(null);
    if (!mapId) {
      toast(message);
      return;
    }
    updateSnapshot((s) => ({
      ...s,
      tabs: s.tabs.map((tab) => ({
        ...tab,
        mapBlocks: tab.mapBlocks.map((block) => {
          if (block.id !== mapId || !block.analysisPanel) return block;
          return {
            ...block,
            analysisPanel: {
              ...block.analysisPanel,
              status: "error" as const,
              run: {
                ...block.analysisPanel.run,
                summary: message,
                detail: message,
              },
            },
          };
        }),
      })),
    }));
    toast(message);
  }

  function finishAnalysisRun(payload: AnalysisRunPayload) {
    const runningId = analysisRunMapIdRef.current;
    analysisRunMapIdRef.current = null;
    setAnalysisRun(null);
    const layer = payload.layer;
    const completedAt = new Date().toISOString();
    const mapTitle = analysisBlockTitle(payload.tool, completedAt);
    const keepView = payload.tool === "clip";
    const extend = (draft: WorkspaceSnapshot, mapId: string) => {
      const mapTab = resolveBoardAssetTab(draft, { mapBlockId: mapId });
      const map = mapTab.mapBlocks.find((block) => block.id === mapId);
      if (!map) return closeSpatialToolsIn(draft);
      const withRecord = closeSpatialToolsIn({
        ...draft,
        activeMapBlockId: keepView ? draft.activeMapBlockId : map.id,
        activeTabId: keepView ? draft.activeTabId : mapTab.id,
        tabs: draft.tabs.map((tab) =>
          tab.id === mapTab.id
            ? {
                ...tab,
                mapBlocks: tab.mapBlocks.map((block) =>
                  block.id === map.id
                    ? {
                        ...block,
                        kind: "analysis" as const,
                        title: mapTitle,
                        analysisPanel: {
                          tool: payload.tool,
                          titleA: payload.titleA,
                          titleB: payload.titleB,
                          resultLayerId: layer?.id || "",
                          sourceALayerId: payload.sourceALayerId ?? null,
                          sourceBLayerId: payload.sourceBLayerId ?? null,
                          completedAt,
                          status: "done",
                          run: payload.run,
                        },
                      }
                    : block,
                ),
              }
            : tab,
        ),
      });
      return keepView ? withRecord : frameBoardOnAnalysisBlock(withRecord, map);
    };
    if (layer?.id) {
      attachSpatialResultLayers(
        [
          {
            ...layer,
            title: layer.title || layer.display_title || mapTitle,
            role: layer.role || "overlap",
          },
        ],
        {
          openOnNewMap: !runningId,
          targetMapId: runningId,
          mapTitle,
          extend,
          keepView,
        },
      );
    } else if (runningId) {
      updateSnapshot((s) => extend(s, runningId));
      if (!keepView) {
        setFocusSide("map");
        setViewMode((mode) => (mode === "board-full" ? "split" : mode));
      }
    } else {
      updateSnapshot((s) => {
        const mapTab = resolveBoardAssetTab(s, {
          mapBlockId: s.activeMapBlockId,
        });
        const origin = boardContentOrigin();
        const nearMap =
          resolveMapBlockForLayer(mapTab, null, s.activeMapBlockId) ||
          mapTab.mapBlocks[mapTab.mapBlocks.length - 1] ||
          null;
        const pos = placeFreshBlock(
          { w: origin.mapW, h: origin.mapH },
          mapTab,
          nearMap,
        );
        const title = uniqueWorkspaceBlockTitle(mapTitle, projectBlockTitles(s));
        const mb = createMapBlockForSnapshot(s, mapTab.mapBlocks.length, title, pos);
        const withMap: WorkspaceSnapshot = {
          ...s,
          activeMapBlockId: mb.id,
          activeTabId: mapTab.id,
          tabs: s.tabs.map((tab) =>
            tab.id === mapTab.id
              ? { ...tab, mapBlocks: [...tab.mapBlocks, mb] }
              : tab,
          ),
        };
        return extend(withMap, mb.id);
      });
      setFocusSide("map");
      setViewMode((mode) => (mode === "board-full" ? "split" : mode));
    }
    if (!layer?.id) return;
    const names = payload.fields?.length
      ? payload.fields
      : Object.keys(payload.rows?.[0] || {}).filter((key) => !key.startsWith("__"));
    openTableFor(layer.id, layer.title || layer.display_title || payload.title, {
      fields: names,
      rows: payload.rows || [],
    });
  }

  function closeSpatialToolsEverywhere() {
    updateSnapshot((s) => {
      let next = closeDockedPaneTab(s, "spatial-tools");
      const panes = next.panes;
      if (panes?.["spatial-tools"]) {
        next = {
          ...next,
          panes: {
            ...panes,
            "spatial-tools": {
              ...panes["spatial-tools"],
              placement: "closed",
              activeToolId: null,
            },
          },
        };
      }
      return next;
    });
  }

  function completeMatchAnalysis(payload: {
    layers: SpatialCreatedLayer[];
    statistics?: Record<string, number | string>;
    lineage?: Record<string, unknown>;
    openOnNewMap: boolean;
  }) {
    const created = payload.layers.filter((l) => l.role !== "needs_review");
    const byRole = (role: string) =>
      created.find((l) => l.role === role) || null;
    const matched = byRole("matched") || created[0];
    const onlyA = byRole("only_a") || created[1];
    const onlyB = byRole("only_b") || created[2];
    if (!matched || !onlyA || !onlyB) {
      attachSpatialResultLayers(created, {
        openOnNewMap: payload.openOnNewMap,
      });
      window.setTimeout(() => {
        updateSnapshot(
          (s) => {
            const tab = resolveBoardAssetTab(s, {
              mapBlockId: s.activeMapBlockId,
            });
            const map =
              resolveMapBlockForLayer(tab, null, s.activeMapBlockId) ||
              tab.mapBlocks[tab.mapBlocks.length - 1] ||
              null;
            let next = closeDockedPaneTab(s, "spatial-tools");
            if (next.panes?.["spatial-tools"]) {
              next = {
                ...next,
                panes: {
                  ...next.panes,
                  "spatial-tools": {
                    ...next.panes["spatial-tools"],
                    placement: "closed",
                  },
                },
              };
            }
            if (!map) return next;
            const vw = boardRef.current?.clientWidth || 800;
            const vh = boardRef.current?.clientHeight || 560;
            return {
              ...next,
              activeMapBlockId: map.id,
              board: centerBoardOnWorldPoint(
                map.x + (map.w || 420) / 2,
                map.y + (map.h || 280) / 2,
                vw,
                vh,
                next.board?.zoom,
                currentBoardExtent(),
              ),
            };
          },
          { history: false },
        );
        setFocusSide("board");
        setViewMode((m) =>
          m === "map-full" || m === "board-full" ? "split" : m,
        );
      }, 0);
      toast(payload.statistics ? "Match analysis complete" : "Match complete");
      return;
    }

    const stats = payload.statistics || {};
    const lineage = payload.lineage || {};
    const titleA = String(
      stats.title_a || lineage.title_a || "Layer A",
    );
    const titleB = String(
      stats.title_b || lineage.title_b || "Layer B",
    );

    attachSpatialResultLayers(created, {
      openOnNewMap: payload.openOnNewMap,
    });

    const vw = boardRef.current?.clientWidth || 800;
    const vh = boardRef.current?.clientHeight || 560;
    let revealMapId: string | null = null;
    let revealResultsId: string | null = null;

    updateSnapshot((s) => {
      const mapTab = resolveBoardAssetTab(s, {
        mapBlockId: s.activeMapBlockId,
      });
      const map =
        resolveMapBlockForLayer(mapTab, null, s.activeMapBlockId) ||
        mapTab.mapBlocks[mapTab.mapBlocks.length - 1];
      if (!map) return s;
      // Force Venn-aligned colors by layer id (role may be missing on some payloads).
      let next = applyMatchAnalysisMapStyles(s, map.id, {
        matchedLayerId: matched.id,
        onlyALayerId: onlyA.id,
        onlyBLayerId: onlyB.id,
      });
      const pos = {
        x: map.x + (map.w || 420),
        y: map.y,
      };
      const block = createAnalysisResultsBlock({
        title: uniqueWorkspaceBlockTitle(
          "Overlap Analysis Results",
          projectBlockTitles(s),
        ),
        tool: "match_within_distance",
        mapBlockId: map.id,
        titleA,
        titleB,
        sourceALayerId: String(
          stats.source_a_layer_id || lineage.source_a_layer_id || "",
        ),
        sourceBLayerId: String(
          stats.source_b_layer_id || lineage.source_b_layer_id || "",
        ),
        matchedLayerId: matched.id,
        onlyALayerId: onlyA.id,
        onlyBLayerId: onlyB.id,
        distanceM: Number(stats.distance_m || lineage.distance_m || 0),
        distanceUnits: String(
          stats.units || lineage.units || "miles",
        ) as AnalysisResultsBlock["distanceUnits"],
        stats: {
          matched: Number(stats.matched ?? matched.featureCount ?? 0),
          only_a: Number(stats.only_a ?? onlyA.featureCount ?? 0),
          only_b: Number(stats.only_b ?? onlyB.featureCount ?? 0),
          needs_review: Number(stats.needs_review ?? 0),
        },
        pos,
      });
      revealMapId = map.id;
      revealResultsId = block.id;
      const revealRects = [
        { x: map.x, y: map.y, w: map.w || 420, h: map.h || 280 },
        { x: pos.x, y: pos.y, w: block.w || 168, h: block.h || 200 },
      ];

      next = {
        ...next,
        tabs: next.tabs.map((tab) =>
          tab.id === mapTab.id
            ? { ...tab, otherBlocks: [...tab.otherBlocks, block] }
            : tab,
        ),
      };

      // Close Toolbox in the same commit.
      next = closeDockedPaneTab(next, "spatial-tools");
      const panes = next.panes;
      if (panes?.["spatial-tools"]) {
        next = {
          ...next,
          panes: {
            ...panes,
            "spatial-tools": {
              ...panes["spatial-tools"],
              placement: "closed",
            },
          },
        };
      }

      const minX = Math.min(...revealRects.map((r) => r.x));
      const minY = Math.min(...revealRects.map((r) => r.y));
      const maxX = Math.max(...revealRects.map((r) => r.x + r.w));
      const maxY = Math.max(...revealRects.map((r) => r.y + r.h));
      return {
        ...next,
        activeMapBlockId: map.id,
        board: centerBoardOnWorldPoint(
          (minX + maxX) / 2,
          (minY + maxY) / 2,
          vw,
          vh,
          next.board?.zoom,
          currentBoardExtent(),
        ),
      };
    });

    if (revealMapId && revealResultsId) {
      setSelectedIds(new Set([revealMapId, revealResultsId]));
      setSelectedBlockId(revealMapId);
      setSelectedLayerId(revealMapId);
    }
    setFocusSide("board");
    setViewMode((m) =>
      m === "map-full" || m === "board-full" ? "split" : m,
    );
    setFitToken((n) => n + 1);
    toast(payload.statistics ? "Match analysis complete" : "Match complete");
  }

  /** Shared map focus for docked tables — fixed = highlight only; dynamic = zoom. */
  function applyTableMapFocus(
    center: [number, number] | null,
    mode: TableMapZoomMode,
  ) {
    if (!center || mode !== "dynamic") return;
    updateSnapshot(
      (s) => ({
        ...s,
        mapCamera: {
          center,
          zoom: Math.max(
            s.mapCamera?.zoom || TABLE_DYNAMIC_ZOOM,
            TABLE_DYNAMIC_ZOOM,
          ),
        },
      }),
      { history: false, persist: false },
    );
    setApplyCameraToken((n) => n + 1);
  }

  function attrTableZoomModeFor(
    table: AttributeTableState,
  ): TableMapZoomMode {
    return (
      attrTableZoomById[table.id] ??
      (table.analysisResults ? "dynamic" : "fixed")
    );
  }

  function handleAttributeActiveRowDetail(
    tableId: string,
    layerId: string,
    layerTitle: string,
    detail: {
      index: number;
      properties: Record<string, unknown>;
      featureId: string | null;
    } | null,
  ) {
    if (!detail) {
      setAttrTableDetail(null);
      return;
    }
    closeFeatureInspect();
    setAttrTableDetail({
      properties: detail.properties,
      layerTitle,
      projectLayerId: layerId,
      featureIndex: detail.index,
      featureId: detail.featureId,
    });
    setAttrTableDetailCollapsed(mapPct <= 42);
    const table = (snapshot.attributeTables || []).find((t) => t.id === tableId);
    const mode = table
      ? attrTableZoomModeFor(table)
      : ("fixed" as TableMapZoomMode);
    const center = featureCenterFromGeoJson(geojsonByLayer[layerId], {
      featureIndex: detail.index,
      featureId: detail.featureId,
    });
    applyTableMapFocus(center, mode);
  }

  /** Close panes / docked tabs and pan the board so a new block is visible. */
  function revealNewBoardBlock(block: {
    id: string;
    x: number;
    y: number;
    w?: number;
    h?: number;
  }) {
    setFeatureInspect((f) => ({ ...f, open: false }));
    setLayerMenuId(null);
    setMapMenuOpenId(null);
    setBasemapOpenId(null);
    setOtherMenuId(null);
    setStackMenuId(null);
    setViewMode((m) => (m === "map-full" ? "split" : m));
    setFocusSide("board");

    const bw = Math.max(80, block.w || 280);
    const bh = Math.max(64, block.h || 160);
    const el = boardRef.current;
    const viewW = el?.clientWidth || boardViewSizeRef.current.w || 1200;
    const viewH = el?.clientHeight || boardViewSizeRef.current.h || 800;

    updateSnapshot((s) => {
      let next = s;
      const cur = activeTab(next);
      if (
        cur.type === "attribute-table" ||
        cur.type === "symbology" ||
        cur.type === "spatial-tools"
      ) {
        next = closeDockedPaneTab(next, "attribute-table");
        next = closeDockedPaneTab(next, "symbology");
        next = closeDockedPaneTab(next, "spatial-tools");
        const mapTab = resolveBoardAssetTab(next, {
          mapBlockId: next.activeMapBlockId,
        });
        if (mapTab) next = { ...next, activeTabId: mapTab.id };
      }

      const panes = next.panes;
      if (panes) {
        next = {
          ...next,
          panes: {
            symbology: {
              ...(panes.symbology || {
                placement: "closed" as const,
                geometry: { x: 48, y: 72, w: 560, h: 580 },
              }),
              placement: "closed",
            },
            "spatial-tools": {
              ...(panes["spatial-tools"] || {
                placement: "closed" as const,
                geometry: defaultSpatialToolsGeometry(),
              }),
              placement: "closed",
            },
          },
        };
      }

      // Floating attribute panes obscure the board — dismiss them (same as Esc)
      if (
        (next.attributeTables || []).some(
          (t) => t.placement === "float" || t.placement === "overlay",
        )
      ) {
        next = {
          ...next,
          attributeTables: (next.attributeTables || []).filter(
            (t) => t.placement !== "float" && t.placement !== "overlay",
          ),
        };
      }

      return {
        ...next,
        board: centerBoardOnWorldPoint(
          block.x + bw / 2,
          block.y + bh / 2,
          viewW,
          viewH,
          next.board?.zoom,
          currentBoardExtent(),
        ),
      };
    });

    setSelectedIds(new Set([block.id]));
    setSelectedBlockId(block.id);
    setSelectedLayerId(block.id);
  }

  function placeOtherBlock(
    size: { w: number; h: number },
    tab: ReturnType<typeof activeTab>,
    near?: { x: number; y: number; w?: number; h?: number } | null,
  ) {
    return placeNearBlocks(size, collectTabBlockRects(tab), { near });
  }

  /** Place a chart/table/figure beside the map that owns the layer. */
  function placeAssetNearSourceMap(
    size: { w: number; h: number },
    tab: ReturnType<typeof activeTab>,
    opts?: {
      projectLayerId?: string | null;
      mapBlockId?: string | null;
    },
  ) {
    const map = resolveMapBlockForLayer(
      tab,
      opts?.projectLayerId,
      opts?.mapBlockId,
    );
    return placeNearBlocks(size, collectTabBlockRects(tab), {
      near: map
        ? { x: map.x, y: map.y, w: map.w, h: map.h }
        : undefined,
    });
  }

  function addTableAsset(
    projectLayerId: string,
    title: string,
    opts?: {
      visibleFields?: string[];
      snapshotRows?: Record<string, unknown>[];
      selectionCriteria?: import("@/lib/workspace-board").TableRowSelectionCriteria;
      layout?: import("@/lib/workspace-board").TableLayout;
      propertyOrientation?: import("@/lib/workspace-board").TablePropertyOrientation;
    },
  ) {
    let placed: { id: string; x: number; y: number; w: number; h: number } | null =
      null;
    updateSnapshot((s) => {
      const mapTab = resolveBoardAssetTab(s, {
        projectLayerId,
        mapBlockId: s.activeMapBlockId,
      });
      const block = createTableBlock(
        projectLayerId,
        title,
        mapTab.otherBlocks.length,
        undefined,
        opts,
      );
      const pos = placeAssetNearSourceMap(
        { w: block.w, h: block.h },
        mapTab,
        { projectLayerId, mapBlockId: s.activeMapBlockId },
      );
      const placedBlock = { ...block, x: pos.x, y: pos.y };
      placed = {
        id: placedBlock.id,
        x: placedBlock.x,
        y: placedBlock.y,
        w: placedBlock.w,
        h: placedBlock.h,
      };
      return {
        ...s,
        activeTabId: mapTab.id,
        tabs: s.tabs.map((tab) =>
          tab.id === mapTab.id
            ? { ...tab, otherBlocks: [...tab.otherBlocks, placedBlock] }
            : tab,
        ),
      };
    });
    if (placed) revealNewBoardBlock(placed);
    toast(
      opts?.layout === "property" ||
        (opts?.snapshotRows?.length === 1 && opts?.layout !== "grid")
        ? "Feature table added to board"
        : opts?.snapshotRows?.length
          ? opts.snapshotRows.length === 1
            ? "Row slice added to board"
            : `${opts.snapshotRows.length} row slice added to board`
          : "Table block added to board",
    );
  }

  function addFeaturePropertyTable(
    projectLayerId: string,
    title: string,
    properties: Record<string, unknown>,
  ) {
    let placed: { id: string; x: number; y: number; w: number; h: number } | null =
      null;
    updateSnapshot((s) => {
      const mapTab = resolveBoardAssetTab(s, {
        projectLayerId,
        mapBlockId: s.activeMapBlockId,
      });
      const block = createFeaturePropertyTableBlock(
        projectLayerId,
        title,
        properties,
        mapTab.otherBlocks.length,
      );
      const pos = placeAssetNearSourceMap(
        { w: block.w, h: block.h },
        mapTab,
        { projectLayerId, mapBlockId: s.activeMapBlockId },
      );
      const placedBlock = { ...block, x: pos.x, y: pos.y };
      placed = {
        id: placedBlock.id,
        x: placedBlock.x,
        y: placedBlock.y,
        w: placedBlock.w,
        h: placedBlock.h,
      };
      return {
        ...s,
        activeTabId: mapTab.id,
        tabs: s.tabs.map((tab) =>
          tab.id === mapTab.id
            ? { ...tab, otherBlocks: [...tab.otherBlocks, placedBlock] }
            : tab,
        ),
      };
    });
    if (placed) revealNewBoardBlock(placed);
    toast("Feature table added to board");
  }

  async function openChartFor(projectLayerId: string, title: string) {
    const res = await fetch(
      `/api/projects/${project.id}/layers/${projectLayerId}/attributes?limit=50`,
    );
    const data = await res.json().catch(() => ({}));
    const fields = (data.fields as string[]) || [];
    const field = fields[0] || "OBJECTID";
    const id = createChartAsset(projectLayerId, title, field);
    if (id) toast(`Chart · ${title}`);
  }

  function saveCorrelationAsAsset(payload: CorrelationActionPayload): string | null {
    let placedId: string | null = null;
    let placedRect: {
      id: string;
      x: number;
      y: number;
      w: number;
      h: number;
    } | null = null;
    updateSnapshot((s) => {
      const mapTab = resolveBoardAssetTab(s, {
        projectLayerId: payload.layerId,
        mapBlockId: s.activeMapBlockId,
      });
      const size = { w: 300, h: 240 };
      const pos = placeAssetNearSourceMap(size, mapTab, {
        projectLayerId: payload.layerId,
        mapBlockId: s.activeMapBlockId,
      });
      const meta = {
        kind: "correlation" as const,
        r: payload.r,
        n: payload.n,
        strength: payload.strength,
        direction: payload.direction,
        headline: payload.headline,
        fieldX: payload.fieldX,
        fieldY: payload.fieldY,
        layerId: payload.layerId,
        createdAt: new Date().toISOString(),
        ...(payload.bivariateColors?.length
          ? {
              bivariateColors: payload.bivariateColors,
              bivariateClassesX: payload.bivariateClassesX || 3,
              bivariateClassesY: payload.bivariateClassesY || 3,
            }
          : {}),
      };
      const aliases =
        (project.layers || []).find((l) => l.id === payload.layerId)
          ?.field_aliases || null;
      const labelX = correlationFieldLabel(
        payload.fieldX,
        aliases,
        useFieldAlias,
      );
      const labelY = correlationFieldLabel(
        payload.fieldY,
        aliases,
        useFieldAlias,
      );
      const block = createChartBlock(
        payload.layerId,
        payload.headline || `${labelX} vs ${labelY}`,
        payload.fieldX,
        mapTab.otherBlocks.length,
        pos,
        {
          chartType: "scatter",
          valueField: payload.fieldY,
          chartConfig: {
            ...defaultChartConfig("scatter", {
              xField: payload.fieldX,
              valueField: payload.fieldY,
            }),
            xField: payload.fieldX,
            series: [{ field: payload.fieldY, label: labelY }],
            meta,
          },
          style: {
            ...getStyleDefaults(),
            title: correlationChartTitle(meta),
            xAxisTitle: labelX,
            yAxisTitle: labelY,
            legendVisible: false,
            showValueLabels: false,
          },
          fieldLabel: labelX,
        },
      );
      block.title = correlationFieldPair(meta, aliases, useFieldAlias);
      placedId = block.id;
      placedRect = {
        id: block.id,
        x: pos.x,
        y: pos.y,
        w: size.w,
        h: size.h,
      };
      return {
        ...s,
        activeTabId: mapTab.id,
        tabs: s.tabs.map((tab) =>
          tab.id === mapTab.id
            ? { ...tab, otherBlocks: [...tab.otherBlocks, block] }
            : tab,
        ),
      };
    });
    if (placedRect) {
      revealNewBoardBlock(placedRect);
      toast("Successfully Brought to Workspace");
    }
    return placedId;
  }

  function sendCorrelationToDesign(payload: CorrelationActionPayload) {
    saveCorrelationAsAsset(payload);
  }

  /** PDF / Source AI Cite → linked Design citation library (stay on current tab). */
  function resolveCitationDesignTab(preferredId?: string | null) {
    return (
      (preferredId
        ? snapshot.tabs.find(
            (t) => t.id === preferredId && t.type === "design" && t.design,
          )
        : null) ||
      snapshot.tabs.find(
        (t) => t.type === "design" && t.design && t.id === snapshot.activeTabId,
      ) ||
      snapshot.tabs.find((t) => t.type === "design" && t.design) ||
      null
    );
  }

  const openCitationsTabRef = useRef<
    (preferredDesignId?: string | null) => void
  >(() => {});
  const requestOpenCitations = useCallback((preferredDesignId?: string | null) => {
    openCitationsTabRef.current(preferredDesignId);
  }, []);

  /** Badge count + open Citations tab from Source AI / upload toolbars. */
  function citationOverlayBindings(preferredId?: string | null) {
    const designTab = resolveCitationDesignTab(preferredId);
    const targetId = designTab?.id ?? null;
    return {
      citations: designTab?.design?.citations || [],
      onOpenDesignCitations: () => requestOpenCitations(targetId),
    };
  }

  function citeQuoteToDocs(payload: {
    quote: string;
    page?: number;
    uploadFileId?: string;
    filename?: string;
    title?: string;
    url?: string | null;
    bundleId?: string;
    sourceId?: string;
    blockIndex?: number;
    kind?: "quote" | "media";
    mediaUrl?: string | null;
    mediaCaption?: string | null;
    mediaUploadId?: string | null;
    targetDocsTabId?: string;
    folderId?: string | null;
    quiet?: boolean;
  }) {
    const quote = (payload.quote || "").trim();
    const isMedia =
      payload.kind === "media" &&
      (Boolean(payload.mediaUrl) || Boolean(payload.mediaUploadId));
    if (!quote && !isMedia) return;
    const title =
      (payload.title || payload.filename || payload.url || "Source").trim() ||
      "Source";
    const libraryEntry = payload.bundleId
      ? (snapshot.docsAiLibrary || []).find((e) => e.id === payload.bundleId)
      : payload.uploadFileId
        ? (snapshot.docsAiLibrary || []).find(
            (e) => e.uploadFileId === payload.uploadFileId,
          )
        : undefined;
    let folderId: string | null;
    if (payload.folderId !== undefined) {
      folderId = payload.folderId;
    } else if (libraryEntry?.folderId) {
      folderId = libraryEntry.folderId;
    } else if (snapshot.citationDestFolderId !== undefined) {
      folderId = snapshot.citationDestFolderId;
    } else {
      folderId = libraryEntry?.folderId || null;
    }
    const meta = citationFieldsFromLibraryEntry(libraryEntry);
    const split = splitTitleAndSite(meta.title || title);
    const entry = createCitation({
      title: split.title || title,
      quote: quote || payload.mediaCaption || "Figure",
      quotePage: payload.page ?? null,
      url: meta.url || payload.url || null,
      authors: meta.authors,
      year: meta.year,
      sourceUploadId: payload.uploadFileId ?? null,
      sourceFilename: payload.filename ?? null,
      siteName:
        meta.siteName ||
        split.site ||
        citationContainerName({
          siteName: payload.filename || null,
          url: payload.url ?? null,
          sourceFilename: payload.filename ?? null,
        }) ||
        null,
      bundleId: payload.bundleId ?? null,
      sourceId: payload.sourceId ?? null,
      blockIndex: payload.blockIndex ?? null,
      kind: isMedia ? "media" : "quote",
      mediaUrl: payload.mediaUrl ?? null,
      mediaCaption: payload.mediaCaption ?? null,
      mediaUploadId: payload.mediaUploadId ?? null,
      folderId,
    });
    updateSnapshot((s) => ({
      ...s,
      citationsLibrary: [entry, ...(s.citationsLibrary || [])],
    }));
    if (!payload.quiet) toast("Citation Added");
  }

  /** Design ribbon → Sources tab at Hunt (research entry). */
  function openDocsAiFromDocs(
    designTabId: string,
    opts?: { entryStage?: "hunt" | "read" },
  ) {
    const entryStage = opts?.entryStage || "hunt";
    const designTab = snapshot.tabs.find((t) => t.id === designTabId);
    if (!designTab?.design) {
      toast("Open a Design tab first");
      return;
    }
    updateSnapshot((s) => {
      const existing = s.tabs.find(
        (t) =>
          t.type === "docs-ai" && t.docsAi?.sourceDocsTabId === designTabId,
      );
      if (existing) {
        return {
          ...s,
          activeTabId: existing.id,
          viewMode: "board-full",
          tabs: s.tabs.map((t) =>
            t.id === existing.id
              ? {
                  ...t,
                  title: DOCS_AI_TAB_TITLE,
                  docsAi: t.docsAi
                    ? { ...t.docsAi, stage: entryStage, bundlingProgress: null }
                    : t.docsAi,
                }
              : t,
          ),
        };
      }
      const tabNew = emptyDocsAiTab({
        sourceDocsTabId: designTabId,
        stage: entryStage,
      });
      return {
        ...s,
        tabs: [...s.tabs, tabNew],
        activeTabId: tabNew.id,
        viewMode: "board-full",
      };
    });
  }

  /** Design ribbon → Sources library focused on this tab’s folder. */
  function openDesignTabFolder(designTabId: string) {
    const designTab = snapshot.tabs.find((t) => t.id === designTabId);
    if (!designTab?.design || designTab.design.format === "editor") {
      toast("Open a Design tab first");
      return;
    }
    const seeded = applyDesignLibraryFolders(snapshot);
    const existingFolder = designTabRootFolder(
      seeded.libraryFolders,
      designTabId,
    );
    if (!existingFolder) {
      toast("That Design tab has no folder yet");
      return;
    }
    updateSnapshot((s) => {
      const withFolders = applyDesignLibraryFolders(s);
      const folder =
        designTabRootFolder(withFolders.libraryFolders, designTabId) ||
        existingFolder;
      const linked = withFolders.tabs.find(
        (t) =>
          t.type === "docs-ai" && t.docsAi?.sourceDocsTabId === designTabId,
      );
      const libraryTab = withFolders.tabs.find(
        (t) => t.type === "docs-ai" && t.docsAi?.stage === "library",
      );
      const anySources = withFolders.tabs.find((t) => t.type === "docs-ai");
      const target = linked || libraryTab || anySources;
      const parked = !target
        ? (withFolders.libraryTabs || []).find((t) => t.type === "docs-ai")
        : null;
      const focus = {
        stage: "library" as const,
        libraryFocusFolderId: folder.id,
        contentPane: "list" as const,
      };
      if (target?.docsAi) {
        return {
          ...withFolders,
          activeTabId: target.id,
          viewMode: "board-full",
          tabs: withFolders.tabs.map((t) =>
            t.id === target.id && t.docsAi
              ? {
                  ...t,
                  docsAi: {
                    ...t.docsAi,
                    ...focus,
                  },
                }
              : t,
          ),
        };
      }
      if (parked?.docsAi) {
        return {
          ...withFolders,
          libraryTabs: (withFolders.libraryTabs || []).filter(
            (t) => t.id !== parked.id,
          ),
          tabs: [
            ...withFolders.tabs,
            {
              ...parked,
              docsAi: {
                ...parked.docsAi,
                ...focus,
              },
            },
          ],
          activeTabId: parked.id,
          viewMode: "board-full",
        };
      }
      const tabNew = emptyDocsAiTab({
        sourceDocsTabId: designTabId,
        stage: "library",
        libraryFocusFolderId: folder.id,
      });
      return {
        ...withFolders,
        tabs: [...withFolders.tabs, tabNew],
        activeTabId: tabNew.id,
        viewMode: "board-full",
      };
    });
  }

  /** Citations pane → reopen PDF upload, Source AI Bundle, or web URL. */
  function openCitationSource(
    citation: import("@/lib/design-document").DesignCitation,
    designTabId?: string | null,
  ) {
    const uploadId = (citation.sourceUploadId || "").trim();
    if (uploadId) {
      openUploadInTab({
        id: uploadId,
        kind: "pdf",
        filename:
          (citation.sourceFilename || "document.pdf").trim() || "document.pdf",
      });
      return;
    }

    const sourceIdHint = (citation.sourceId || "").trim();
    const bundleIdHint = (citation.bundleId || "").trim();
    const designId = (designTabId || "").trim();
    if ((sourceIdHint || bundleIdHint) && designId) {
      const existingDocsAi = snapshot.tabs.find(
        (t) =>
          t.type === "docs-ai" &&
          t.docsAi?.sourceDocsTabId === designId,
      );
      if (!existingDocsAi) {
        openCitationsTab(designId);
        return;
      }
      let opened = false;
      updateSnapshot((s) => {
        const docsAiTab = s.tabs.find((t) => t.id === existingDocsAi.id);
        const session = docsAiTab?.docsAi;
        if (!docsAiTab || !session) return s;

        let activeSourceId = sourceIdHint;
        if (
          !activeSourceId ||
          (!session.selected.some((x) => x.id === activeSourceId) &&
            !session.bundlesBySourceId[activeSourceId])
        ) {
          activeSourceId = "";
          if (bundleIdHint) {
            for (const [sid, bun] of Object.entries(
              session.bundlesBySourceId || {},
            )) {
              if (bun?.id === bundleIdHint) {
                activeSourceId = sid;
                break;
              }
            }
          }
          if (!activeSourceId && sourceIdHint) {
            activeSourceId = sourceIdHint;
          }
        }
        if (!activeSourceId) {
          return {
            ...s,
            activeTabId: docsAiTab.id,
            viewMode: "board-full",
          };
        }
        opened = true;
        return {
          ...s,
          tabs: s.tabs.map((t) =>
            t.id === docsAiTab.id
              ? {
                  ...t,
                  title: DOCS_AI_TAB_TITLE,
                  docsAi: {
                    ...session,
                    stage: "read" as const,
                    activeSourceId,
                  },
                }
              : t,
          ),
          activeTabId: docsAiTab.id,
          viewMode: "board-full",
        };
      });
      if (!opened) {
        toast("Sources opened — pick a source from the list");
      }
      return;
    }

    const rawUrl = (citation.url || "").trim();
    if (rawUrl) {
      const href = /^https?:\/\//i.test(rawUrl)
        ? rawUrl
        : rawUrl.startsWith("//")
          ? `https:${rawUrl}`
          : `https://${rawUrl}`;
      window.open(href, "_blank", "noopener,noreferrer");
      return;
    }

    toast("No linked PDF or Bundle for this citation");
  }

  function citationCapableDesignTab() {
    const ok = (t: (typeof snapshot.tabs)[number]) => {
      const f = t.design?.format;
      return (
        t.type === "design" &&
        t.design &&
        (f === "docs" ||
          f === "frame" ||
          f === "presentation" ||
          f === "storymap")
      );
    };
    return (
      snapshot.tabs.find((t) => t.id === snapshot.activeTabId && ok(t)) ||
      snapshot.tabs.find(ok) ||
      null
    );
  }

  /** Tab strip + → Sources (Drive-like library of Bundles and PDFs). */
  function openSourceAiFromAddMenu() {
    updateSnapshot((s) => {
      const existing = s.tabs.find(
        (t) => t.type === "docs-ai" && t.docsAi?.stage === "library",
      );
      if (existing) {
        return { ...s, activeTabId: existing.id, viewMode: "board-full" };
      }
      const ai = emptyDocsAiTab({
        sourceDocsTabId: "library",
        stage: "library",
      });
      return {
        ...s,
        tabs: [...s.tabs, ai],
        activeTabId: ai.id,
        viewMode: "board-full",
      };
    });
  }

  function openResearchAiFromAddMenu(folderId?: string) {
    updateSnapshot((s) => {
      const folders = s.libraryFolders || [];
      const bindId =
        folderId && folders.some((f) => f.id === folderId) ? folderId : undefined;
      const existing = s.tabs.find((t) => t.type === "research-ai");
      if (existing) {
        let session = normalizeResearchAiSession(existing.researchAi);
        if (bindId) {
          const active = getActiveResearchChat(session);
          if (isBlankResearchAiChat(active)) {
            session = patchActiveResearchChat(session, {
              chatFolderId: bindId,
              scope: { kind: "folders", folderIds: [bindId] },
            });
          } else {
            session = addResearchAiChat(session, undefined, bindId);
          }
        }
        return {
          ...s,
          tabs: s.tabs.map((t) =>
            t.id === existing.id ? { ...t, researchAi: session } : t,
          ),
          activeTabId: existing.id,
          viewMode: "board-full" as const,
        };
      }
      const chat = emptyResearchAiChat({ chatFolderId: bindId || null });
      const tabNew = emptyResearchAiTab({
        researchAi: { activeChatId: chat.id, chats: [chat] },
      });
      return {
        ...s,
        tabs: [...s.tabs, tabNew],
        activeTabId: tabNew.id,
        viewMode: "board-full" as const,
      };
    });
  }

  /** Locate = Find Coordinates (legacy search-ai tab). */
  function openLocateFromAddMenu() {
    updateSnapshot((s) => {
      const existing = s.tabs.find((t) => t.type === "search-ai");
      if (existing) {
        return { ...s, activeTabId: existing.id, viewMode: "board-full" };
      }
      const tabNew = emptySearchAiTab({
        title: uniqueWorkspaceTabTitle(
          untitledWorkspaceTabTitle("Locate"),
          workspaceTabTitles(s),
        ),
      });
      const session = {
        ...emptySearchAiSession(),
        method: "find_coordinates" as const,
      };
      return {
        ...s,
        tabs: [...s.tabs, { ...tabNew, searchAi: session }],
        activeTabId: tabNew.id,
        viewMode: "board-full" as const,
      };
    });
  }

  function openCollectHuntInFolder(folderId: string) {
    const folder = (snapshot.libraryFolders || []).find((f) => f.id === folderId);
    const folderName = folder?.name?.trim() || "folder";
    updateSnapshot((s) => {
      const active = s.tabs.find((t) => t.id === s.activeTabId);
      if (active?.type === "docs-ai" && active.docsAi) {
        return {
          ...s,
          tabs: s.tabs.map((t) => {
            if (t.id !== active.id || !t.docsAi) return t;
            return {
              ...t,
              docsAi: {
                ...t.docsAi,
                stage: "library" as const,
                libraryFocusFolderId: folderId,
                collectUiMode: "manual" as const,
                contentPane: "hunt" as const,
              },
            };
          }),
          viewMode: "board-full" as const,
        };
      }
      const ai = emptyDocsAiTab({
        sourceDocsTabId: "library",
        stage: "library",
        libraryFocusFolderId: folderId,
      });
      if (ai.docsAi) {
        ai.docsAi.collectUiMode = "manual";
        ai.docsAi.contentPane = "hunt";
      }
      return {
        ...s,
        tabs: [...s.tabs, ai],
        activeTabId: ai.id,
        viewMode: "board-full" as const,
      };
    });
    toast(`Hunt · ${folderName}`);
  }

  /** Open a Sources tab listing library entries in a folder (Search AI cluster). */
  function openDocsAiLibraryFolder(
    folderId: string,
    focusEntryId?: string | null,
    seedEntries?: DocsAiLibraryEntry[],
  ) {
    let folderName = "";
    let entryCount = 0;
    updateSnapshot((s) => {
      const folder = (s.libraryFolders || []).find((f) => f.id === folderId);
      folderName = folder?.name?.trim() || "";
      let library = s.docsAiLibrary || [];
      if (seedEntries?.length) {
        library = mergeDocsAiLibrary(
          library,
          seedEntries.map((e) => ({ ...e, folderId })),
        );
      }
      const entries = library.filter((e) => e.folderId === folderId);
      entryCount = entries.length;
      // Prefer an existing Docs tab for cite targets, but never create one just
      // to open library Sources (Search AI Open Sources).
      const docsOk = (t: (typeof s.tabs)[number]) =>
        t.type === "design" && t.design?.format === "docs";
      const sourceId =
        entries.find((e) => e.sourceDocsTabId)?.sourceDocsTabId ||
        s.tabs.find((t) => t.id === s.activeTabId && docsOk(t))?.id ||
        s.tabs.find(docsOk)?.id ||
        "library";
      const tabs = [...s.tabs];
      const titleBase = folderName || DOCS_AI_TAB_TITLE;
      const ai = emptyDocsAiTab({
        sourceDocsTabId: sourceId,
        title: uniqueWorkspaceTabTitle(
          titleBase,
          workspaceTabTitles({ ...s, tabs }),
        ),
        stage: "read",
      });
      ai.docsAi = docsAiSessionFromLibraryEntries(
        sourceId,
        entries,
        focusEntryId,
      );
      return {
        ...s,
        docsAiLibrary: library,
        tabs: [...tabs, ai],
        activeTabId: ai.id,
        viewMode: "board-full",
      };
    });
    if (!folderName) {
      toast("Library folder not found");
    } else if (entryCount === 0) {
      toast("No bundles in this folder yet");
    }
  }

  /** Open a Source sublink (PDF/webpage) in its own Sources tab — not the folder list. */
  function openSatelliteDocsAiBundle(opts: { url: string; title?: string }) {
    const url = (opts.url || "").trim();
    if (!url) return;
    updateSnapshot((s) => {
      const docsOk = (t: (typeof s.tabs)[number]) =>
        t.type === "design" && t.design?.format === "docs";
      const sourceDocsTabId =
        s.tabs.find((t) => t.id === s.activeTabId && docsOk(t))?.id ||
        s.tabs.find(docsOk)?.id ||
        "library";
      const isPdf = looksLikePdfUrl(url);
      const sourceId =
        typeof crypto !== "undefined" && crypto.randomUUID
          ? `sat-${crypto.randomUUID()}`
          : `sat-${Date.now()}`;
      const titleBase =
        (opts.title || "").trim() ||
        url.split("/").pop()?.split("?")[0] ||
        (isPdf ? "PDF" : "Source");
      const source: DocsAiSource = {
        id: sourceId,
        kind: isPdf ? "pdf" : "webpage",
        title: titleBase,
        pageUrl: url,
        finalUrl: url,
        origin: "url",
        score: 0,
      };
      const ai = emptyDocsAiTab({
        sourceDocsTabId,
        title: uniqueWorkspaceTabTitle(titleBase, workspaceTabTitles(s)),
        stage: "read",
      });
      ai.docsAi = {
        ...emptyDocsAiSession(sourceDocsTabId, { stage: "read" }),
        stage: "read",
        selected: [source],
        activeSourceId: sourceId,
        bundlesBySourceId: {},
      };
      return {
        ...s,
        tabs: [...s.tabs, ai],
        activeTabId: ai.id,
        viewMode: "board-full",
      };
    });
  }

  function openDocsAiLibraryBundle(entryId: string) {
    const entry = (snapshot.docsAiLibrary || []).find((e) => e.id === entryId);
    if (!entry) {
      toast("Bundle not found in library — finish a General Search run first");
      return;
    }
    if (entry.folderId) {
      openDocsAiLibraryFolder(entry.folderId, entry.id);
      return;
    }
    updateSnapshot((s) => {
      const docsOk = (t: (typeof s.tabs)[number]) =>
        t.type === "design" && t.design?.format === "docs";
      let sourceId =
        entry.sourceDocsTabId ||
        s.tabs.find((t) => t.id === s.activeTabId && docsOk(t))?.id ||
        s.tabs.find(docsOk)?.id ||
        "";
      let tabs = [...s.tabs];
      if (!sourceId) {
        const design = emptyDesignTab("docs", {
          title: uniqueWorkspaceTabTitle(
            untitledWorkspaceTabTitle("Docs"),
            workspaceTabTitles(s),
          ),
          projectName: project.name,
          pageSizeId: resolvedDocsPageSize(
            s.measurementSystem === "metric" ? "metric" : "imperial",
            s.defaultDesignPageSize,
          ),
        });
        tabs = [...tabs, design];
        sourceId = design.id;
      }
      const ai = emptyDocsAiTab({
        sourceDocsTabId: sourceId,
        title: uniqueWorkspaceTabTitle(
          entry.title || "Bundle",
          workspaceTabTitles({ ...s, tabs }),
        ),
        stage: "read",
      });
      ai.docsAi = docsAiSessionFromLibraryEntries(sourceId, [entry], entry.id);
      return {
        ...s,
        tabs: [...tabs, ai],
        activeTabId: ai.id,
        viewMode: "board-full",
      };
    });
  }

  /** Open a library Bundle inside the Sources Drive tab (right pane reader). */
  function openDocsAiBundleInLibraryTab(tabId: string, entryId: string) {
    updateSnapshot((s) => {
      const entry = findDocsAiLibraryEntry(s.docsAiLibrary, entryId);
      if (!entry) return s;
      return {
        ...s,
        tabs: s.tabs.map((t) => {
          if (t.id !== tabId || !t.docsAi) return t;
          const next = focusLibraryEntryInSession(t.docsAi, entry);
          return {
            ...t,
            docsAi: {
              ...next,
              stage: "library",
              contentPane: "read",
              libraryFocusFolderId:
                entry.folderId || t.docsAi.libraryFocusFolderId,
            },
          };
        }),
      };
    });
  }

  /** Open a Collect session source in the Drive reader (not yet a library row). */
  function openDocsAiLiveSourceInLibraryTab(tabId: string, sourceId: string) {
    updateSnapshot((s) => ({
      ...s,
      tabs: s.tabs.map((t) => {
        if (t.id !== tabId || !t.docsAi) return t;
        return {
          ...t,
          docsAi: {
            ...t.docsAi,
            stage: "library",
            contentPane: "read",
            activeSourceId: sourceId,
            bundlingProgress: null,
          },
        };
      }),
    }));
  }

  function mergeEmbeddedLibraryDocsAi(
    current: DocsAiSession,
    resolved: DocsAiSession,
  ): DocsAiSession {
    const contentPane =
      resolved.contentPane === "read" || resolved.stage === "read"
        ? ("read" as const)
        : resolved.contentPane === "list"
          ? ("list" as const)
          : resolved.contentPane === "hunt" ||
              resolved.stage === "hunt" ||
              resolved.stage === "bundling"
            ? ("hunt" as const)
            : current.contentPane === "read" ||
                current.contentPane === "list" ||
                current.contentPane === "hunt"
              ? current.contentPane
              : ("hunt" as const);
    return {
      ...resolved,
      stage: "library",
      contentPane,
      libraryFocusFolderId: current.libraryFocusFolderId,
      collectUiMode: current.collectUiMode || "manual",
      corpus: current.corpus,
    };
  }

  function activeLibraryEntryIdForDocsAi(
    docsAi: DocsAiSession | undefined,
  ): string | null {
    if (!docsAi || docsAi.contentPane !== "read") return null;
    const aid = docsAi.activeSourceId;
    if (!aid) return null;
    if (aid.startsWith("lib-")) return aid.slice(4);
    const library = snapshot.docsAiLibrary || [];
    const bun = docsAi.bundlesBySourceId?.[aid];
    if (bun?.id) {
      const byId = library.find(
        (e) => e.id === bun.id || e.bundle?.id === bun.id,
      );
      if (byId) return byId.id;
    }
    const src =
      docsAi.selected.find((s) => s.id === aid) ||
      docsAi.candidates.find((s) => s.id === aid);
    const url = src?.finalUrl || src?.pageUrl || bun?.pageUrl || null;
    if (url) {
      const byUrl = library.find((e) => e.pageUrl === url);
      if (byUrl) return byUrl.id;
    }
    return null;
  }

  /** Tab strip + / overlay icon → single project Citations tab. */
  function openCitationsTab(preferredDesignId?: string | null) {
    updateSnapshot((s) => {
      const docsOk = (t: (typeof s.tabs)[number]) =>
        t.type === "design" && t.design?.format === "docs";
      const docsId =
        (preferredDesignId
          ? s.tabs.find((t) => t.id === preferredDesignId && docsOk(t))?.id
          : null) ||
        s.tabs.find((t) => t.id === s.activeTabId && docsOk(t))?.id ||
        s.tabs.find(docsOk)?.id ||
        null;
      const existing = s.tabs.find((t) => t.type === "citations");
      if (existing) {
        return {
          ...s,
          tabs: s.tabs.map((t) =>
            t.id === existing.id
              ? {
                  ...t,
                  citations: {
                    ...t.citations,
                    activeDocsTabId: docsId,
                    sourceDocsTabId: docsId,
                  },
                }
              : t,
          ),
          activeTabId: existing.id,
          viewMode: "board-full",
        };
      }
      const tabNew = emptyCitationsTab({ activeDocsTabId: docsId });
      return {
        ...s,
        tabs: [...s.tabs, tabNew],
        activeTabId: tabNew.id,
        viewMode: "board-full",
      };
    });
  }

  useEffect(() => {
    openCitationsTabRef.current = openCitationsTab;
  });

  function deleteSourceFolderTree(folderId: string | string[]) {
    const ids = [...new Set((Array.isArray(folderId) ? folderId : [folderId]).filter(Boolean))];
    if (!ids.length) return;
    updateSnapshot((s) => {
      let next = s;
      for (const id of ids) next = purgeFolderTreeFromSnapshot(next, id);
      return next;
    });
    toast(ids.length === 1 ? "Folder deleted" : `${ids.length} folders deleted`);
  }

  function deleteResearchChatAndFolder(chatId: string) {
    updateSnapshot((s) => purgeResearchAiChatFromSnapshot(s, chatId));
    toast("Chat deleted");
  }

  function setCitationsLibrary(next: DesignCitation[]) {
    const keep = new Set(next.map((c) => c.id));
    updateSnapshot((s) => ({
      ...s,
      citationsLibrary: next,
      tabs: s.tabs.map((t) => {
        if (!t.design) return t;
        const worksCitedIds = (t.design.worksCitedIds || []).filter((id) =>
          keep.has(id),
        );
        const prevLegacy = Array.isArray(t.design.citations)
          ? t.design.citations
          : null;
        const nextLegacy = prevLegacy
          ? prevLegacy.filter((c) => keep.has(c.id))
          : null;
        const worksSame =
          worksCitedIds.length === (t.design.worksCitedIds || []).length;
        const legacySame =
          !prevLegacy || nextLegacy!.length === prevLegacy.length;
        if (worksSame && legacySame) return t;
        return {
          ...t,
          design: {
            ...t.design,
            worksCitedIds,
            ...(nextLegacy ? { citations: nextLegacy } : {}),
          },
        };
      }),
      libraryTabs: (s.libraryTabs || []).map((t) => {
        if (!t.design) return t;
        const worksCitedIds = (t.design.worksCitedIds || []).filter((id) =>
          keep.has(id),
        );
        const prevLegacy = Array.isArray(t.design.citations)
          ? t.design.citations
          : null;
        const nextLegacy = prevLegacy
          ? prevLegacy.filter((c) => keep.has(c.id))
          : null;
        const worksSame =
          worksCitedIds.length === (t.design.worksCitedIds || []).length;
        const legacySame =
          !prevLegacy || nextLegacy!.length === prevLegacy.length;
        if (worksSame && legacySame) return t;
        return {
          ...t,
          design: {
            ...t.design,
            worksCitedIds,
            ...(nextLegacy ? { citations: nextLegacy } : {}),
          },
        };
      }),
    }));
  }

  function docsCitationTargets(s: typeof snapshot) {
    return s.tabs
      .filter((t) => t.type === "design" && t.design?.format === "docs")
      .map((t) => ({
        id: t.id,
        title: t.title || "Docs",
      }));
  }

  function resolveCitationsActiveDocsId(
    s: typeof snapshot,
    citationsTab: (typeof snapshot.tabs)[number],
  ): string | null {
    const targets = docsCitationTargets(s);
    if (!targets.length) return null;
    const preferred =
      citationsTab.citations?.activeDocsTabId ||
      citationsTab.citations?.sourceDocsTabId ||
      null;
    if (preferred && targets.some((d) => d.id === preferred)) return preferred;
    return targets[0]!.id;
  }

  function openCitationsFromAddMenu() {
    openCitationsTab(null);
  }

  function openSearchAiFromAddMenu() {
    openLocateFromAddMenu();
  }

  /**
   * Drop Search AI job chrome only: stamped Bundles folders, library entries in
   * those folders, Bundles/Answers result tabs. Keep Dataset AI seed data and
   * non-job library. Used by Reset and re-export from Dataset AI.
   */
  function purgeSearchAiJobArtifacts() {
    updateSnapshot((s) => {
      const folders = s.libraryFolders || [];
      const jobFolderIds = new Set(
        folders
          .filter((f) => /\s·\s(Test|Selected|All)\s·\s/.test(f.name || ""))
          .map((f) => f.id),
      );
      // Also drop unstamped empty “Bundles · …” folders that belong only to
      // search-ai sessions (detailFolderId) — not the dataset seed rename case
      // if name has no job tag they may still be leftover job roots when marked
      // on sessions.
      const sessionFolderIds = new Set<string>();
      for (const t of s.tabs || []) {
        if (t.type !== "search-ai" || !t.searchAi) continue;
        const id = t.searchAi.detailFolderId;
        if (id) sessionFolderIds.add(id);
      }
      for (const id of sessionFolderIds) {
        // keep if folder is the seed-only style without Job tag? User asked clear jobs.
        // Only stamp pattern is safely job-specific; session folders that match
        // seed "Bundles · x" from Dataset AI keep the folder unless stamped.
        if (jobFolderIds.has(id)) continue;
        const f = folders.find((x) => x.id === id);
        if (f && /\s·\s(Test|Selected|All)\s·\s/.test(f.name || "")) {
          jobFolderIds.add(id);
        }
      }

      const nextFolders = folders.filter((f) => !jobFolderIds.has(f.id));
      const nextLibrary = (s.docsAiLibrary || []).filter(
        (e) => !e.folderId || !jobFolderIds.has(e.folderId),
      );

      const isJobResultTab = (t: (typeof s.tabs)[number]) => {
        if (t.type === "docs-ai") {
          const title = t.title || "";
          // Only job-stamped Bundles tabs (Test/Selected/All), not hand-made Bundles.
          return /\s·\s(Test|Selected|All)\s·\s/.test(title);
        }
        if (t.type === "upload") {
          const name = t.uploadFilename || t.title || "";
          return (
            /^Answers\s·\s/.test(name) ||
            /\s·\sAnswers\.csv$/i.test(name) ||
            /\s·\sAnswers\s·\s/.test(name)
          );
        }
        return false;
      };

      // Keep Dataset AI seed search-ai tabs but clear job run state.
      const nextTabs = (s.tabs || [])
        .filter((t) => !isJobResultTab(t))
        .map((t) => {
          if (t.type !== "search-ai" || !t.searchAi) return t;
          const sa = t.searchAi;
          return {
            ...t,
            searchAi: {
              ...sa,
              runId: null,
              runStatus: "idle" as const,
              stage:
                sa.columns?.length || sa.previewRows?.length
                  ? ("configure" as const)
                  : ("input" as const),
              detailFolderId: null,
              jobFolderName: null,
              jobLabel: null,
              lastRunMode: null,
              jobResultsOpenedRunId: null,
              lastError: null,
            },
          };
        });

      const nextLibraryTabs = (s.libraryTabs || []).filter(
        (t) => !isJobResultTab(t),
      );
      const activeStillThere = nextTabs.some((t) => t.id === s.activeTabId);
      return {
        ...s,
        libraryFolders: nextFolders,
        docsAiLibrary: nextLibrary,
        tabs: nextTabs,
        libraryTabs: nextLibraryTabs,
        activeTabId: activeStillThere
          ? s.activeTabId
          : nextTabs[nextTabs.length - 1]?.id || s.activeTabId,
      };
    });
  }

  // One-shot: clear leftover job result tabs/folders from earlier auto-open bugs
  // so the workspace is clean for a fresh Dataset AI → Search AI test.
  const didPurgeJobArtifactsRef = useRef(false);
  useEffect(() => {
    if (didPurgeJobArtifactsRef.current) return;
    didPurgeJobArtifactsRef.current = true;
    purgeSearchAiJobArtifacts();
  }, []);

  function openSheetFromAddMenu() {
    updateSnapshot((s) => {
      const tabNew = emptySheetTab({
        title: uniqueWorkspaceTabTitle(SHEET_DEFAULT_TITLE, workspaceTabTitles(s)),
      });
      return {
        ...s,
        tabs: [...s.tabs, tabNew],
        activeTabId: tabNew.id,
        viewMode: "board-full" as const,
      };
    });
  }

  function openSheetFromAnalysis(block: AnalysisResultsBlock) {
    const view = analysisSheetsViewMode(snapshot);
    setViewMode(view);
    setSplitLocked50(view === "split");
    setFocusSide("board");
    if (block.mapBlockId) {
      setSelectedIds(new Set([block.mapBlockId]));
    }
    updateSnapshot((s) => {
      const withMap = block.mapBlockId
        ? { ...s, activeMapBlockId: block.mapBlockId }
        : s;
      const session = sheetSessionFromAnalysisResults({
        tool: block.tool || "match_within_distance",
        analysisResultsBlockId: block.id,
        titleA: block.titleA,
        titleB: block.titleB,
        sourceALayerId: block.sourceALayerId || undefined,
        sourceBLayerId: block.sourceBLayerId || undefined,
        matchedLayerId: block.matchedLayerId,
        onlyALayerId: block.onlyALayerId,
        onlyBLayerId: block.onlyBLayerId,
      });
      const tabNew = emptySheetTab({
        title: uniqueWorkspaceTabTitle(
          session.title || SHEET_DEFAULT_TITLE,
          workspaceTabTitles(withMap),
        ),
        cleanAi: session,
      });
      return {
        ...withMap,
        tabs: [...withMap.tabs, tabNew],
        activeTabId: tabNew.id,
        viewMode: analysisSheetsViewMode(s),
      };
    });
  }

  function sendChartBlockToDesign(chartBlockId: string, designTabId?: string) {
    const designTab =
      (designTabId
        ? snapshot.tabs.find(
            (t) => t.type === "design" && t.id === designTabId,
          )
        : undefined) ||
      snapshot.tabs.find(
        (t) => t.type === "design" && t.id === snapshot.activeTabId,
      ) ||
      snapshot.tabs.find((t) => t.type === "design");

    const sourceChart = snapshot.tabs
      .flatMap((t) => t.otherBlocks)
      .find((b) => b.id === chartBlockId && b.type === "chart") as
      | ChartBlock
      | undefined;
    const sourceType = normalizeChartType(
      sourceChart?.chartConfig?.chartType ||
        sourceChart?.chartType ||
        (sourceChart?.chartConfig?.meta?.kind === "correlation"
          ? "scatter"
          : "bar"),
    );

    if (designTab?.design) {
      updateSnapshot((s) => ({
        ...s,
        activeTabId: designTab.id,
        tabs: s.tabs.map((t) => {
          if (t.id !== designTab.id || !t.design) return t;
          const embed = createAssetEmbedBlock(
            "chart",
            chartBlockId,
            {
              x: 72,
              y: 100,
            },
            {
              chartType: sourceType,
              showLegend:
                sourceChart?.chartConfig?.meta?.kind === "correlation"
                  ? false
                  : true,
            },
          );
          return {
            ...t,
            design: {
              ...t.design,
              blocks: [...t.design.blocks, embed],
            },
          };
        }),
      }));
      setViewMode("board-full");
      toast("Chart sent to Design");
      return;
    }
    openNewDesign(null);
    pendingChartEmbedRef.current = chartBlockId;
    toast("Pick a Design format to place the chart");
  }

  function sendFigureBlockToDesign(figureBlockId: string, designTabId?: string) {
    const designTab =
      (designTabId
        ? snapshot.tabs.find(
            (t) => t.type === "design" && t.id === designTabId,
          )
        : undefined) ||
      snapshot.tabs.find(
        (t) => t.type === "design" && t.id === snapshot.activeTabId,
      ) ||
      snapshot.tabs.find((t) => t.type === "design");

    const sourceFigure = snapshot.tabs
      .flatMap((t) => t.otherBlocks)
      .find((b) => b.id === figureBlockId && b.type === "figure") as
      | FigureBlock
      | undefined;
    if (!sourceFigure) {
      toast("Figure not found");
      return;
    }

    if (designTab?.design) {
      updateSnapshot((s) => ({
        ...s,
        activeTabId: designTab.id,
        tabs: s.tabs.map((t) => {
          if (t.id !== designTab.id || !t.design) return t;
          const embed = createAssetEmbedBlock(
            "stats",
            figureBlockId,
            { x: 72, y: 100 },
            {
              title: "Figure",
              variableLabel: sourceFigure.label || "",
              variableValue: "",
              figureMode: "derived",
              figureDerive: sourceFigure.figureDerive,
            },
          );
          return {
            ...t,
            design: {
              ...t.design,
              blocks: [...t.design.blocks, embed],
            },
          };
        }),
      }));
      setViewMode("board-full");
      toast("Figure sent to Design");
      return;
    }
    openNewDesign(null);
    toast("Pick a Design format, then Send to Design from the figure card");
  }

  function createFigureAsset(
    layerId: string,
    title: string,
    opts: {
      field: string;
      measure: "count" | "sum" | "mean" | "min" | "max" | string;
      excludeValues?: number[];
      excludeBlank?: boolean;
    },
  ): string | null {
    let placedId: string | null = null;
    let placedRect: {
      id: string;
      x: number;
      y: number;
      w: number;
      h: number;
    } | null = null;
    const aliases =
      (project.layers || []).find((l) => l.id === layerId)?.field_aliases ||
      null;
    const fieldLbl = fieldLabel(opts.field, aliases, {
      useAlias: useFieldAlias,
    });
    const aggregation = figureAggregationFromMeasure(opts.measure);
    const label = formatFigureAggregationLabel(aggregation, fieldLbl);
    const derive = figureDeriveFromStats({
      projectLayerId: layerId,
      field: opts.field,
      measure: aggregation,
      excludeValues: opts.excludeValues,
      excludeBlank: opts.excludeBlank,
    });
    updateSnapshot((s) => {
      const mapTab = resolveBoardAssetTab(s, {
        projectLayerId: layerId,
        mapBlockId: s.activeMapBlockId,
      });
      const size = { w: 220, h: 140 };
      const pos = placeAssetNearSourceMap(size, mapTab, {
        projectLayerId: layerId,
        mapBlockId: s.activeMapBlockId,
      });
      const block = createFigureBlock(
        layerId,
        title,
        derive,
        mapTab.otherBlocks.length,
        pos,
        { label },
      );
      placedId = block.id;
      placedRect = {
        id: block.id,
        x: block.x,
        y: block.y,
        w: block.w,
        h: block.h,
      };
      return {
        ...s,
        activeTabId: mapTab.id,
        tabs: s.tabs.map((tab) =>
          tab.id === mapTab.id
            ? {
                ...tab,
                otherBlocks: [...tab.otherBlocks, block],
              }
            : tab,
        ),
      };
    });
    if (placedRect) {
      window.setTimeout(() => {
        if (placedRect) revealNewBoardBlock(placedRect);
      }, 0);
    }
    return placedId;
  }

  function patchOtherBlock(id: string, patch: Record<string, unknown>) {
    updateSnapshot((s) => ({
      ...s,
      tabs: s.tabs.map((t) =>
        t.id !== s.activeTabId
          ? t
          : {
              ...t,
              otherBlocks: t.otherBlocks.map((b) =>
                b.id === id ? ({ ...b, ...patch } as typeof b) : b,
              ),
            },
      ),
    }));
  }

  /** Patch a board asset by id on any tab (Design may be active while figure lives on Map). */
  function patchBoardAssetById(id: string, patch: Record<string, unknown>) {
    updateSnapshot((s) => ({
      ...s,
      tabs: s.tabs.map((t) => {
        if (!t.otherBlocks.some((b) => b.id === id)) return t;
        return {
          ...t,
          otherBlocks: t.otherBlocks.map((b) =>
            b.id === id ? ({ ...b, ...patch } as typeof b) : b,
          ),
        };
      }),
    }));
  }

  function actingSymbologyIdForOpenMap() {
    const ids = symbologyLayersForOpenMap().map((l) => l.id);
    const raw = snapshot.panes?.symbology?.actingLayerId;
    if (raw && ids.includes(raw)) return raw;
    return ids[0] || null;
  }

  function symbologyLayersForOpenMap() {
    return stackFromMap(mapCard)
      .filter(
        (e) => e.projectLayerId && e.projectLayerId !== "__study_area__",
      )
      .map((e) => {
        const pl = (project.layers || []).find((l) => l.id === e.projectLayerId);
        return {
          id: e.projectLayerId,
          title: (e.title || pl?.display_title || "Layer").trim(),
          geometryKind: pl?.geometry_kind || null,
        };
      });
  }

  function revealStackLayer(projectLayerId: string, mapId = mapCard.id) {
    const map = activeTab(snapshotRef.current).mapBlocks.find((m) => m.id === mapId);
    const hidden = stackFromMap(map || mapCard).some(
      (e) => e.projectLayerId === projectLayerId && e.visible === false,
    );
    if (!hidden) return;
    updateSnapshot((s) => ({
      ...s,
      tabs: s.tabs.map((t) => {
        if (!t.mapBlocks.some((m) => m.id === mapId)) return t;
        return {
          ...t,
          mapBlocks: t.mapBlocks.map((m) => {
            if (m.id !== mapId) return m;
            const stack = stackFromMap(m).map((e) =>
              e.projectLayerId === projectLayerId ? { ...e, visible: true } : e,
            );
            return {
              ...m,
              stack,
              overlayLayerIds: stack.map((e) => e.projectLayerId),
            };
          }),
        };
      }),
    }));
  }

  function toggleStackVisibility(projectLayerId: string, mapId = mapCard.id) {
    updateSnapshot((s) => ({
      ...s,
      activeMapBlockId: mapId,
      tabs: s.tabs.map((t) => {
        if (!t.mapBlocks.some((m) => m.id === mapId)) return t;
        return {
          ...t,
          mapBlocks: t.mapBlocks.map((m) => {
            if (m.id !== mapId) return m;
            const stack = stackFromMap(m).map((e) =>
              e.projectLayerId === projectLayerId
                ? { ...e, visible: !(e.visible !== false) }
                : e,
            );
            return {
              ...m,
              stack,
              overlayLayerIds: stack.map((e) => e.projectLayerId),
            };
          }),
        };
      }),
    }));
  }

  function reorderStackLayer(
    projectLayerId: string,
    where: "front" | "back",
    mapId = mapCard.id,
  ) {
    updateSnapshot((s) => {
      const map =
        activeTab(s).mapBlocks.find((m) => m.id === mapId) ??
        activeTab(s).mapBlocks[0] ??
        mapCard;
      const stack = [...stackFromMap(map)];
      const idx = stack.findIndex((e) => e.projectLayerId === projectLayerId);
      if (idx < 0) return s;
      const [entry] = stack.splice(idx, 1);
      if (!entry) return s;
      if (where === "front") stack.push(entry);
      else stack.unshift(entry);
      const order = stack.map((e) => e.projectLayerId);
      return {
        ...s,
        activeMapBlockId: mapId,
        tabs: s.tabs.map((t) =>
          t.id !== s.activeTabId
            ? t
            : {
                ...t,
                mapBlocks: t.mapBlocks.map((m) =>
                  m.id === mapId
                    ? {
                        ...m,
                        stack,
                        overlayLayerIds: order,
                      }
                    : m,
                ),
              },
        ),
        mapUi: {
          ...(s.mapUi || {
            layerStyles: {},
            highlightedFeatureIndicesByLayer: {},
          }),
          stackOrder: order,
        },
      };
    });
  }

  function moveStackLayer(
    projectLayerId: string,
    toIndex: number,
    mapId = mapCard.id,
  ) {
    updateSnapshot((s) => {
      const map =
        activeTab(s).mapBlocks.find((m) => m.id === mapId) ??
        activeTab(s).mapBlocks[0] ??
        mapCard;
      const stack = [...stackFromMap(map)];
      const fromIndex = stack.findIndex(
        (e) => e.projectLayerId === projectLayerId,
      );
      if (fromIndex < 0) return s;
      const [entry] = stack.splice(fromIndex, 1);
      if (!entry) return s;
      const clamped = Math.max(0, Math.min(toIndex, stack.length));
      stack.splice(clamped, 0, entry);
      const order = stack.map((e) => e.projectLayerId);
      return {
        ...s,
        activeMapBlockId: mapId,
        tabs: s.tabs.map((t) =>
          t.id !== s.activeTabId
            ? t
            : {
                ...t,
                mapBlocks: t.mapBlocks.map((m) =>
                  m.id === mapId
                    ? {
                        ...m,
                        stack,
                        overlayLayerIds: order,
                      }
                    : m,
                ),
              },
        ),
        mapUi: {
          ...(s.mapUi || {
            layerStyles: {},
            highlightedFeatureIndicesByLayer: {},
          }),
          stackOrder: order,
        },
      };
    });
  }

  /** Map-menu: bring bottom layer to top, or send top layer to bottom. */
  function cycleMapStackExtreme(where: "front" | "back", mapId = mapCard.id) {
    updateSnapshot((s) => {
      const map =
        activeTab(s).mapBlocks.find((m) => m.id === mapId) ??
        activeTab(s).mapBlocks[0] ??
        mapCard;
      const stack = [...stackFromMap(map)];
      if (stack.length < 2) return s;
      if (where === "front") {
        const first = stack.shift();
        if (first) stack.push(first);
      } else {
        const last = stack.pop();
        if (last) stack.unshift(last);
      }
      const order = stack.map((e) => e.projectLayerId);
      return {
        ...s,
        activeMapBlockId: mapId,
        tabs: s.tabs.map((t) =>
          t.id !== s.activeTabId
            ? t
            : {
                ...t,
                mapBlocks: t.mapBlocks.map((m) =>
                  m.id === mapId
                    ? { ...m, stack, overlayLayerIds: order }
                    : m,
                ),
              },
        ),
        mapUi: {
          ...(s.mapUi || {
            layerStyles: {},
            highlightedFeatureIndicesByLayer: {},
          }),
          stackOrder: order,
        },
      };
    });
  }

  function setBasemap(basemap: string, mapId = mapCard.id) {
    const raw = basemap.toLowerCase();
    const plain = raw.includes("plain") || raw.endsWith("-plain");
    const id = raw.includes("satellite")
      ? "satellite"
      : raw.includes("dark")
        ? "dark-matter"
        : raw.includes("terrain")
          ? "terrain"
          : "positron";
    updateSnapshot((s) => ({
      ...s,
      activeMapBlockId: mapId,
      tabs: s.tabs.map((t) =>
        t.id !== s.activeTabId
          ? t
          : {
              ...t,
              mapBlocks: t.mapBlocks.map((m) =>
                m.id === mapId ? { ...m, basemap: id } : m,
              ),
            },
      ),
      mapUi: {
        ...(s.mapUi || {
          layerStyles: {},
          highlightedFeatureIndicesByLayer: {},
        }),
        showMapLabels: plain ? false : s.mapUi?.showMapLabels !== false,
      },
    }));
    setBasemapOpenId(null);
  }

  function patchMapBlock(mapId: string, patch: Partial<MapBlock>) {
    updateSnapshot((s) => ({
      ...s,
      activeMapBlockId: mapId,
      tabs: s.tabs.map((t) =>
        t.id !== s.activeTabId
          ? t
          : {
              ...t,
              mapBlocks: t.mapBlocks.map((m) =>
                m.id === mapId ? { ...m, ...patch } : m,
              ),
            },
      ),
    }));
  }

  function setMapPointSize(
    preset: MapPointSizePreset,
    mapId = mapCard.id,
  ) {
    const next = normalizeMapPointSizePreset(preset);
    const radius = mapPointRadius(next);
    updateSnapshot((s) => {
      const map = s.tabs
        .flatMap((t) => t.mapBlocks || [])
        .find((m) => m.id === mapId);
      if (!map) return s;
      const styles = resolveMapLayerStyles(map, s.mapUi);
      const paintedPointIds = new Set<string>();
      for (const ov of overlays) {
        if (!ov.projectLayerId || ov.projectLayerId === STUDY_AREA_LAYER_ID) {
          continue;
        }
        if (ov.projectLayerId === SHEET_PREVIEW_LAYER_ID) continue;
        if (ov.mapBlockId && ov.mapBlockId !== mapId) continue;
        if (overlayLooksLikePoints(ov)) paintedPointIds.add(ov.projectLayerId);
      }
      const layerIds: string[] = [];
      for (const entry of stackFromMap(map)) {
        const id = entry.projectLayerId;
        if (!id || id === STUDY_AREA_LAYER_ID) continue;
        const existing = styles[id];
        if (existing && styleUsesAttributeRadius(existing)) continue;
        const gj = geojsonByLayer[id];
        const kind = inferGeometryKindForLayer(
          (project.layers || []).find((l) => l.id === id),
          gj,
        );
        if (
          (existing && isSimplePointStyle(existing)) ||
          paintedPointIds.has(id) ||
          layerCollectionLooksLikePoints(gj) ||
          styleGeometryFromLayerKind(kind) === "circle" ||
          isPointLayerKind(kind)
        ) {
          layerIds.push(id);
        }
      }
      const tabs = s.tabs.map((t) => ({
        ...t,
        mapBlocks: (t.mapBlocks || []).map((m) =>
          m.id === mapId ? { ...m, pointSizePreset: next } : m,
        ),
      }));
      return writeSimplePointRadiusOnMap(
        { ...s, activeMapBlockId: mapId, tabs },
        mapId,
        radius,
        layerIds,
        STUDY_AREA_LAYER_ID,
      );
    });
  }

  function setLayerOpacity(
    projectLayerId: string,
    opacity: number,
    mapId = mapCard.id,
  ) {
    const pl = (project.layers || []).find((l) => l.id === projectLayerId);
    const data = geojsonByLayer[projectLayerId];
    const geom = styleGeometryFromLayerKind(
      inferGeometryKindForLayer(pl, data),
    );
    updateSnapshot(
      (s) =>
        writeLayerOpacity(
          s,
          mapId,
          projectLayerId,
          opacity,
          STUDY_AREA_LAYER_ID,
          geom,
        ),
      { history: false },
    );
  }

  function setRasterRender(
    projectLayerId: string,
    mode: "close" | "wide",
    mapId = mapCard.id,
  ) {
    updateSnapshot(
      (s) => ({
        ...s,
        tabs: s.tabs.map((t) => ({
          ...t,
          mapBlocks: t.mapBlocks.map((m) => {
            if (m.id !== mapId) return m;
            const next = { ...(m.rasterRender || {}) };
            if (mode === "wide") next[projectLayerId] = "wide";
            else delete next[projectLayerId];
            return {
              ...m,
              rasterRender: Object.keys(next).length ? next : undefined,
            };
          }),
        })),
      }),
      { history: false },
    );
  }

  function dockSymbology() {
    updateSnapshot((s) => ({
      ...s,
      panes: {
        ...(s.panes as NonNullable<typeof s.panes>),
        symbology: {
          ...(s.panes?.symbology || {
            placement: "closed" as const,
            geometry: { x: 48, y: 72, w: 560, h: 580 },
          }),
          placement: "floating" as const,
        },
      },
    }));
  }

  function dockAttributeTable(tableId: string) {
    updateSnapshot((s) => {
      const tables = (s.attributeTables || []).map((t) =>
        t.id === tableId ? { ...t, placement: "tab" as const } : t,
      );
      const table = tables.find((t) => t.id === tableId);
      const withTables = { ...s, attributeTables: tables };
      return ensureDockedPaneTab(
        withTables,
        "attribute-table",
        table?.title || "Attribute Table",
        { attributeTableId: tableId },
      );
    });
  }

  function deriveFromStackLayer(
    projectLayerId: string,
    title: string,
    opts?: {
      orderedFields?: string[];
      featureCollection?: FeatureCollection<Geometry | null> | null;
      /** Columns that exist only on the sheet, not the stored layer. */
      liveOnlyFields?: string[];
      formulaPlan?: ReturnType<typeof sheetChartFormulaPlan>;
      sheetColumns?: DerivedSheetColumn[];
    },
  ) {
    openDeriveSession({
      blockId: null,
      sourceLayerId: projectLayerId,
      sourceTitle: title,
      title: `Derived · ${title}`,
      condition: emptyCondition(),
      fieldAliases:
        (project.layers || []).find((l) => l.id === projectLayerId)
          ?.field_aliases || undefined,
      // Derive initiated from a Sheet / attribute table → land on the new
      // layer's attribute table, not the map.
      openAsTable: true,
      // Tab column order (when launched from a Sheet) so the attribute picker
      // lists fields in data order rather than alphabetically.
      orderedFields: opts?.orderedFields?.length
        ? opts.orderedFields
        : undefined,
      // Live sheet data (formula/added columns, unsaved edits) so Derive
      // filters what the user sees, not the stored layer.
      liveFeatureCollection: opts?.featureCollection ?? undefined,
      liveOnlyFields: opts?.liveOnlyFields?.length
        ? opts.liveOnlyFields
        : undefined,
      formulaPlan: opts?.formulaPlan ?? undefined,
      sheetColumns: opts?.sheetColumns?.length ? opts.sheetColumns : undefined,
    });
  }

  /**
   * Sheets Export → Move to Map. Adds the attribute table's layer as a layer
   * block. If that layer is already a block or on a map, adds a copy instead.
   */
  async function moveLayerToMap(projectLayerId: string, title: string) {
    const pl = (project.layers || []).find((l) => l.id === projectLayerId);
    const layerTitle = (pl?.display_title || title || "Layer").trim();

    if (!geojsonByLayer[projectLayerId]) {
      const fc = await fetchLayerGeojson(project.id, projectLayerId).catch(
        () => null,
      );
      if (fc?.displayMode === "tiles") {
        setGeojsonByLayer((prev) => ({
          ...prev,
          [projectLayerId]: extentFeatureCollection(pl?.extent ?? null),
        }));
      } else if (fc?.features?.length) {
        setGeojsonByLayer((prev) => ({ ...prev, [projectLayerId]: fc }));
      }
    }

    const placed: {
      rect: { id: string; x: number; y: number; w: number; h: number } | null;
      copied: boolean;
    } = { rect: null, copied: false };
    updateSnapshot((s) => {
      const present = [...s.tabs, ...(s.libraryTabs || [])].some(
        (tab) =>
          (tab.layerBlocks || []).some(
            (block) =>
              block.projectLayerId === projectLayerId ||
              block.derivedLayerId === projectLayerId,
          ) ||
          (tab.mapBlocks || []).some((map) =>
            stackFromMap(map).some(
              (entry) => entry.projectLayerId === projectLayerId,
            ),
          ),
      );
      const mapTab = resolveBoardAssetTab(s, {
        projectLayerId,
        mapBlockId: s.activeMapBlockId,
      });
      const existing =
        mapTab.layerBlocks.find(
          (block) =>
            !block.boardCopy &&
            (block.projectLayerId === projectLayerId ||
              block.derivedLayerId === projectLayerId),
        ) ||
        mapTab.layerBlocks.find(
          (block) =>
            block.projectLayerId === projectLayerId ||
            block.derivedLayerId === projectLayerId,
        );
      const near =
        existing ||
        resolveMapBlockForLayer(mapTab, projectLayerId, s.activeMapBlockId) ||
        mapTab.mapBlocks[mapTab.mapBlocks.length - 1] ||
        null;
      const pos = placeFreshBlock({ w: 340, h: 96 }, mapTab, near);
      const copyTitle = uniqueWorkspaceBlockTitle(
        `${layerTitle.replace(/ copy$/, "")} copy`,
        projectBlockTitles(s),
      );
      const block: LayerBlock = existing
        ? {
            ...existing,
            id: `lb-${Math.random().toString(36).slice(2, 8)}`,
            title: present ? copyTitle : existing.title || layerTitle,
            x: pos.x,
            y: pos.y,
            w: pos.w,
            h: existing.h || 96,
            boardCopy: present ? true : existing.boardCopy,
            showOnMap: false,
          }
        : {
            id: `lb-${Math.random().toString(36).slice(2, 8)}`,
            type: "layer",
            kind: pl?.catalog_source_id ? "catalog" : "filter",
            projectLayerId,
            sourceId: pl?.catalog_source_id || null,
            layerId: pl?.catalog_layer_id || projectLayerId,
            dimension: pl?.dimension || null,
            title: present ? copyTitle : layerTitle,
            status: pl?.status === "clipped" ? "clipped" : "staged",
            x: pos.x,
            y: pos.y,
            w: pos.w,
            h: 96,
            showOnMap: false,
            boardCopy: present ? true : undefined,
          };
      placed.copied = present;
      placed.rect = {
        id: block.id,
        x: block.x,
        y: block.y,
        w: block.w || 340,
        h: block.h || 96,
      };
      return {
        ...s,
        activeTabId: mapTab.id,
        tabs: s.tabs.map((tab) =>
          tab.id !== mapTab.id
            ? tab
            : { ...tab, layerBlocks: [...tab.layerBlocks, block] },
        ),
      };
    });
    if (placed.rect) {
      revealNewBoardBlock(placed.rect);
      setSelectedIds(new Set([placed.rect.id]));
    }
    // Workspace stays the larger side. The map stays about a third.
    setSplitLocked50(false);
    setSheetLocate(false);
    setSheetMapFocus(null);
    setViewMode("split");
    setFocusSide("board");
    toast(
      placed.copied ? `Copied · ${layerTitle}` : `Layer Block · ${layerTitle}`,
    );
  }

  function uniqueLayerTitle(desired: string, snap: WorkspaceSnapshot): string {
    const layerTitles = (project.layers || [])
      .map((layer) => layer.display_title)
      .filter((title): title is string => Boolean(title && title.trim()));
    return uniqueWorkspaceBlockTitle(desired, [
      ...projectBlockTitles(snap),
      ...layerTitles,
    ]);
  }

  function openDeriveSession(session: DeriveLayerSession) {
    const title = session.blockId
      ? session.title
      : uniqueLayerTitle(session.title, snapshotRef.current);
    setDeriveHost(tab.type === "clean-ai" ? "sheets" : "map");
    setDeriveSession({ ...session, title });
    setDeriveGeom((g) => ({ ...DEFAULT_DERIVE_GEOM, x: g.x || 96, y: g.y || 72 }));
  }

  function openMarkersForLayer(
    mapBlockId: string,
    projectLayerId: string,
    title: string,
  ) {
    showMapBesideBoard();
    setMarkersSession({
      mapBlockId,
      projectLayerId,
      layerTitle: title,
      fieldAliases:
        (project.layers || []).find((l) => l.id === projectLayerId)
          ?.field_aliases || undefined,
    });
    setMarkersGeom((g) => ({ ...g, x: 120, y: 80 }));
    // Ensure a config exists so the pane can edit immediately.
    updateSnapshot((s) => ({
      ...s,
      tabs: s.tabs.map((tab) => ({
        ...tab,
        mapBlocks: tab.mapBlocks.map((m) => {
          if (m.id !== mapBlockId) return m;
          if (m.layerMarkers?.[projectLayerId]) return m;
          return {
            ...m,
            layerMarkers: {
              ...(m.layerMarkers || {}),
              [projectLayerId]: emptyMarkersConfig(),
            },
          };
        }),
      })),
    }));
  }

  function openQuickAnalysis(
    projectLayerId: string,
    title: string,
    mapBlockId?: string,
  ) {
    const pl = (project.layers || []).find((l) => l.id === projectLayerId);
    const live = liveSheetDeriveSource(projectLayerId);
    setQuickAnalysisHost(tab.type === "clean-ai" ? "sheets" : "map");
    setQuickAnalysisSession({
      projectLayerId,
      layerTitle: title,
      mapBlockId,
      fieldAliases: pl?.field_aliases || undefined,
      fieldDescriptions: pl?.field_descriptions || undefined,
      status: pl?.status || null,
      catalogLayerId: pl?.catalog_layer_id || null,
      coverageKind: pl?.coverage_kind === "raster" ? "raster" : "vector",
      featureCount: pl?.feature_count ?? null,
      liveFeatureCollection: live
        ? (live.featureCollection as unknown as import("@/lib/layer-filter").FeatureCollection)
        : undefined,
      orderedFields: live?.orderedFields,
      liveOnlyFields: live?.liveOnlyFields,
      formulaPlan: live?.formulaPlan ?? null,
    });
    setQuickAnalysisGeom(
      pl?.coverage_kind === "raster"
        ? RASTER_QUICK_ANALYSIS_GEOM
        : DEFAULT_QUICK_ANALYSIS_GEOM,
    );
  }

  /**
   * Shared board placement for charts from Quick Analysis, Attribute Table,
   * and Layer ⋮ Chart. Always prefer this over inlining createChartBlock.
   */
  function createChartAsset(
    layerId: string,
    title: string,
    field: string,
    chartType?: ChartType,
    valueField?: string,
    mapBlockId?: string | null,
    exclude?: {
      excludeValues?: number[];
      excludeBlank?: boolean;
      snapshotRows?: Record<string, unknown>[];
      style?: import("@/lib/chart-model").ChartStyle;
    },
  ): string | null {
    let placedId: string | null = null;
    let placedRect: {
      id: string;
      x: number;
      y: number;
      w: number;
      h: number;
    } | null = null;
    const aliases =
      (project.layers || []).find((l) => l.id === layerId)?.field_aliases ||
      null;
    const axisLabel = fieldLabel(field, aliases, { useAlias: useFieldAlias });
    const valueAxisLabel = valueField
      ? fieldLabel(valueField, aliases, { useAlias: useFieldAlias })
      : "";
    updateSnapshot((s) => {
      const mapTab = resolveBoardAssetTab(s, {
        projectLayerId: layerId,
        mapBlockId: mapBlockId || s.activeMapBlockId,
      });
      const chartTypeResolved = chartType || "bar";
      const size =
        chartTypeResolved === "pie"
          ? { w: 580, h: 320 }
          : { w: 440, h: 240 };
      const pos = placeAssetNearSourceMap(size, mapTab, {
        projectLayerId: layerId,
        mapBlockId: mapBlockId || s.activeMapBlockId,
      });
      const baseConfig = defaultChartConfig(chartTypeResolved, {
        xField: field,
        valueField,
      });
      const chartConfig = {
        ...baseConfig,
        ...(exclude?.excludeValues?.length
          ? { excludeValues: exclude.excludeValues }
          : {}),
        ...(exclude?.excludeBlank ? { excludeBlank: true } : {}),
      };
      const block = createChartBlock(
        layerId,
        title,
        field,
        mapTab.otherBlocks.length,
        pos,
        {
          chartType: chartTypeResolved,
          valueField,
          chartConfig,
          fieldLabel: axisLabel,
          style: {
            ...(exclude?.style || {}),
            ...(chartTypeResolved === "scatter" && valueAxisLabel
              ? { yAxisTitle: valueAxisLabel }
              : {}),
          },
          ...(exclude?.snapshotRows?.length
            ? { snapshotRows: exclude.snapshotRows }
            : {}),
        },
      );
      placedId = block.id;
      placedRect = {
        id: block.id,
        x: block.x,
        y: block.y,
        w: block.w,
        h: block.h,
      };
      return {
        ...s,
        activeTabId: mapTab.id,
        tabs: s.tabs.map((tab) =>
          tab.id === mapTab.id
            ? {
                ...tab,
                otherBlocks: [...tab.otherBlocks, block],
              }
            : tab,
        ),
      };
    });
    if (placedRect) {
      // Defer reveal so the Create click finishes before the Attribute Table
      // closes and the board resizes under the pointer (avoids update storms).
      const rect = placedRect;
      window.setTimeout(() => revealNewBoardBlock(rect), 0);
    }
    return placedId;
  }

  function patchLayerMarkers(
    mapBlockId: string,
    projectLayerId: string,
    next: LayerMarkersConfig,
  ) {
    updateSnapshot((s) => ({
      ...s,
      tabs: s.tabs.map((tab) => ({
        ...tab,
        mapBlocks: tab.mapBlocks.map((m) => {
          if (m.id !== mapBlockId) return m;
          return {
            ...m,
            layerMarkers: {
              ...(m.layerMarkers || {}),
              [projectLayerId]: next,
            },
          };
        }),
      })),
    }));
  }

  function toggleLayerMarkersVisibility(
    mapBlockId: string,
    projectLayerId: string,
  ) {
    updateSnapshot((s) => ({
      ...s,
      tabs: s.tabs.map((tab) => ({
        ...tab,
        mapBlocks: tab.mapBlocks.map((m) => {
          if (m.id !== mapBlockId) return m;
          const cur = m.layerMarkers?.[projectLayerId];
          if (!cur) return m;
          return {
            ...m,
            layerMarkers: {
              ...(m.layerMarkers || {}),
              [projectLayerId]: {
                ...cur,
                visible: cur.visible === false,
              },
            },
          };
        }),
      })),
    }));
  }

  function adoptDerivedLayer(data: {
    id?: string;
    display_title?: string;
    catalog_layer_id?: string | null;
    catalog_source_id?: string | null;
    layer_key?: string | null;
    status?: string;
    feature_count?: number;
    dimension?: string | null;
    geometry_kind?: string | null;
    display_mode?: string | null;
    tile_min_zoom?: number | null;
    extent?: number[] | null;
  }) {
    const id = String(data.id || "");
    if (!id) return;
    setProject((p) => ({
      ...p,
      layers: [
        ...(p.layers || []).filter((layer) => layer.id !== id),
        {
          id,
          display_title: data.display_title || "Derived Layer",
          catalog_layer_id: data.catalog_layer_id || id,
          catalog_source_id: data.catalog_source_id || null,
          layer_key: data.layer_key || null,
          dimension: data.dimension || "derived",
          status: data.status || "clipped",
          sort_order: (p.layers || []).length,
          feature_count: data.feature_count ?? 0,
          geometry_kind: data.geometry_kind || null,
          display_mode: data.display_mode || null,
          tile_min_zoom: data.tile_min_zoom ?? null,
          extent: data.extent || null,
        },
      ],
    }));
  }

  async function commitDeriveSession() {
    if (!deriveSession) return;
    const sourceId = deriveSession.sourceLayerId;
    const condition = deriveSession.condition;
    if (!condition.rules.some((r) => r.field)) {
      toast("Add At Least One Condition");
      return;
    }
    setDeriveBusy(true);
    try {
      if (deriveSession.blockId) {
        // Update existing derived block conditions + rematerialize
        onFilterConditionChange(deriveSession.blockId, condition);
        updateSnapshot((s) => ({
          ...s,
          tabs: s.tabs.map((tab) =>
            tab.id === s.activeTabId
              ? {
                  ...tab,
                  layerBlocks: tab.layerBlocks.map((lb) =>
                    lb.id === deriveSession.blockId
                      ? {
                          ...lb,
                          title: deriveSession.title,
                          condition,
                          sourceTitle: deriveSession.sourceTitle,
                        }
                      : lb,
                  ),
                }
              : tab,
          ),
        }));
        toast("Derived Layer Updated");
        setDeriveSession(null);
        return;
      }

      const title = uniqueLayerTitle(
        deriveSession.title.trim() || "Derived Layer",
        snapshotRef.current,
      );

      // Sheet-origin derive with live data: filter the sheet's in-memory
      // FeatureCollection (formula/added columns + unsaved edits included)
      // client-side and persist the result, instead of filtering the possibly
      // stale stored layer on the server. This is what lets the user filter on
      // a column that only exists in the sheet.
      const liveOnly = new Set(deriveSession.liveOnlyFields || []);
      const needsLiveRows = usableRules(condition).some((rule) =>
        liveOnly.has(rule.field),
      );
      const computedFields = sheetFormulaComputeFields(deriveSession.formulaPlan);
      const copyComputed = sheetDeriveCopyComputed(deriveSession.formulaPlan);
      for (const column of deriveSession.sheetColumns || []) {
        if (column.areaUnit === "m2") {
          copyComputed.__square_meters = {
            expr: { k: "area", unit: "m2" },
            decimals: column.decimals ?? 2,
          };
        } else if (column.areaUnit) {
          copyComputed.__square_feet = {
            expr: { k: "area", unit: "ft2" },
            decimals: column.decimals ?? 2,
          };
        }
      }
      const computedForRules: Record<string, (typeof computedFields)[string]> = {};
      for (const rule of usableRules(condition)) {
        const spec = computedFields[rule.field];
        if (spec && liveOnly.has(rule.field)) computedForRules[rule.field] = spec;
      }
      const liveRuleNames = usableRules(condition)
        .map((rule) => rule.field)
        .filter((name) => liveOnly.has(name));
      const sqlCoversLive =
        liveRuleNames.length > 0 &&
        liveRuleNames.every((name) => computedForRules[name]);
      // Stored columns, and arithmetic formulas, are filtered on the full
      // layer. Other sheet-only columns stay on the loaded rows.
      if (
        needsLiveRows &&
        !sqlCoversLive &&
        deriveSession.liveFeatureCollection?.features?.length
      ) {
        const filtered = applyLayerCondition(
          deriveSession.liveFeatureCollection as unknown as LayerFilterFeatureCollection,
          condition,
        );
        if (!filtered.features.length) {
          toast("No Rows Matched That Filter");
          setDeriveSession(null);
          return;
        }
        const result = await persistSheetLayer({
          title,
          featureCollection:
            filtered as unknown as FeatureCollection<Geometry | null>,
          lineage: { origin: "sheet-derive", sourceLayerId: sourceId, condition },
          placeOnMap: false,
          revealOnBoard: false,
          publishCatalog: true,
        });
        if (result?.layerId) {
          const feats = filtered.features;
          const seed = feats.length
            ? {
                columns: deriveSession.sheetColumns,
                fields: deriveSession.sheetColumns?.length
                  ? undefined
                  : Object.keys(feats[0]?.properties || {}),
                rows: feats.map((f, i) => ({
                  ...(f.properties || {}),
                  __feature_id:
                    (f as { id?: string | number }).id ?? i,
                  __geometry: f.geometry ?? null,
                })),
              }
            : deriveSession.sheetColumns?.length
              ? { columns: deriveSession.sheetColumns }
              : undefined;
          openTableFor(result.layerId, title, seed);
          toast(
            `Derived Layer Created · ${feats.length.toLocaleString()} Rows`,
          );
        }
        setDeriveSession(null);
        return;
      }

      const copiedValues = { ...copyComputed, ...computedForRules };
      const conditionBody = Object.keys(copiedValues).length
        ? { ...condition, computed: copiedValues }
        : condition;
      if (deriveSession.openAsTable) {
        const res = await fetch(`/api/projects/${project.id}/layers/derived`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            sourceLayerId: sourceId,
            title,
            condition: conditionBody,
            deferCopy: true,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          toast(
            typeof data.detail === "string"
              ? data.detail
              : data.detail?.message || "Derive Failed",
          );
          return;
        }
        const derivedId = String(data.id || "");
        if (!derivedId) {
          toast("Derive Failed");
          return;
        }
        invalidateDerivedMaterialize(derivedId);
        const sourceLayer = (project.layers || []).find(
          (layer) => layer.id === sourceId,
        );
        adoptDerivedLayer({
          ...data,
          geometry_kind: data.geometry_kind || sourceLayer?.geometry_kind || null,
        });
        const sourceTotal = Number(
          (project.layers || []).find((layer) => layer.id === sourceId)
            ?.feature_count || 0,
        );
        setDeriveFill({
          layerId: derivedId,
          scanned: 0,
          total: sourceTotal,
          copied: 0,
          done: false,
          tick: 0,
        });
        const opened = openTableFor(
          derivedId,
          title,
          deriveSession.sheetColumns?.length
            ? { columns: deriveSession.sheetColumns, rows: [] }
            : deriveSession.orderedFields?.length
              ? { fields: deriveSession.orderedFields, rows: [] }
              : undefined,
        );
        setDeriveSession(null);
        if (opened && project.id) {
          const rowsKey = sheetRowsCacheKey(project.id, opened);
          const seen = new Set<string>();
          const acc: SheetPreviewRow[] = [];
          let previousScanned = -1;
          for (let page = 0; page < 120; page += 1) {
            if (deriveAbortRef.current === derivedId) break;
            const stepRes = await fetch(
              `/api/projects/${project.id}/layers/${derivedId}/derive-step`,
              { method: "POST" },
            );
            if (deriveAbortRef.current === derivedId) break;
            const step = (await stepRes.json().catch(() => ({}))) as {
              scanned?: number;
              copied?: number;
              total?: number;
              done?: boolean;
              rows?: Record<string, unknown>[];
              detail?: string | { message?: string };
            };
            if (!stepRes.ok) {
              const note =
                typeof step.detail === "string"
                  ? step.detail
                  : step.detail?.message || "The copy paused on this batch.";
              setDeriveFill((prev) =>
                prev && prev.layerId === derivedId ? { ...prev, note } : prev,
              );
              break;
            }
            const incoming = Array.isArray(step.rows) ? step.rows : [];
            const before = acc.length;
            for (const props of incoming) {
              if (acc.length >= 800) break;
              const fid = String(props.__feature_id ?? acc.length);
              let id = `single:${fid}`;
              if (seen.has(id)) id = `single:${fid}:${acc.length}`;
              seen.add(id);
              const rawGeom = props.__geometry;
              const attrs = { ...props };
              delete attrs.__geometry;
              const geometry =
                rawGeom &&
                typeof rawGeom === "object" &&
                typeof (rawGeom as { type?: unknown }).type === "string"
                  ? (rawGeom as SheetPreviewRow["geometry"])
                  : null;
              acc.push({
                id,
                matchStatus: "single",
                sourceProps: { A: attrs },
                geometry,
              });
            }
            if (acc.length !== before) {
              setSheetRowsCache(rowsKey, acc.slice());
            }
            const scanned = Number(step.scanned || 0);
            const copied = Number(step.copied || 0);
            const total = Number(step.total || sourceTotal || 0);
            const done = step.done === true;
            setDeriveFill((prev) =>
              prev && prev.layerId === derivedId
                ? {
                    ...prev,
                    scanned,
                    copied,
                    total,
                    done,
                    tick: acc.length !== before ? prev.tick + 1 : prev.tick,
                  }
                : prev,
            );
            setProject((current) => ({
              ...current,
              layers: (current.layers || []).map((layer) =>
                layer.id === derivedId
                  ? {
                      ...layer,
                      feature_count: copied,
                      status: done ? "clipped" : layer.status,
                      geometry_kind:
                        layer.geometry_kind || sourceLayer?.geometry_kind || null,
                      display_mode:
                        copied > 20_000 ? "tiles" : layer.display_mode,
                    }
                  : layer,
              ),
            }));
            if (deriveAbortRef.current === derivedId) break;
            if (done) {
              toast(
                copied > 0
                  ? `Derived Layer Created · ${copied.toLocaleString()} Rows`
                  : "No Rows Matched That Filter",
              );
              break;
            }
            if (scanned === previousScanned) break;
            previousScanned = scanned;
          }
        }
        return;
      }
      const res = await fetch(`/api/projects/${project.id}/layers/derived`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sourceLayerId: sourceId,
          title,
          condition: conditionBody,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast(
          typeof data.detail === "string"
            ? data.detail
            : data.detail?.message || "Derive Failed",
        );
        return;
      }
      const derivedId = data.id as string;
      invalidateDerivedMaterialize(derivedId);
      adoptDerivedLayer(data);
      const copied = await fetchLayerGeojson(project.id, derivedId).catch(
        () => null,
      );
      if (copied?.displayMode === "tiles") {
        setGeojsonByLayer((prev) => ({
          ...prev,
          [derivedId]: extentFeatureCollection(data.extent),
        }));
      } else if (copied?.features?.length) {
        setGeojsonByLayer((prev) => ({ ...prev, [derivedId]: copied }));
      }
      if (deriveSession.openAsTable) {
        // Sheet-origin derive: open the new layer's attribute table and move
        // the user straight to it. Map placement is the separate, explicit
        // Export → Move to Map action, not an automatic side effect here.
        const seedFeatures =
          copied && copied.displayMode !== "tiles" ? copied.features : null;
        let seed = seedFeatures?.length
          ? {
              fields: Object.keys(seedFeatures[0]?.properties || {}),
              rows: seedFeatures.map((f, i) => ({
                ...(f.properties || {}),
                __feature_id: f.id ?? i,
              })),
            }
          : undefined;
        if (!seed) {
          const attrRes = await fetch(
            `/api/projects/${project.id}/layers/${derivedId}/attributes?limit=500`,
          ).catch(() => null);
          const attr = attrRes?.ok
            ? await attrRes.json().catch(() => null)
            : null;
          const attrRows = Array.isArray(attr?.rows) ? attr.rows : [];
          if (attrRows.length) {
            seed = {
              fields: Array.isArray(attr.fields)
                ? attr.fields
                : Object.keys(attrRows[0] || {}),
              rows: attrRows,
            };
          }
        }
        openTableFor(derivedId, title, seed);
        const copiedCount = Number(data.feature_count ?? 0);
        toast(
          copiedCount > 0
            ? `Derived Layer Created · ${copiedCount.toLocaleString()} Rows`
            : "No Rows Matched That Filter",
        );
        setDeriveSession(null);
        return;
      }
      let placed: {
        id: string;
        x: number;
        y: number;
        w: number;
        h: number;
      } | null = null;
      updateSnapshot((s) => {
        const mapTab = resolveBoardAssetTab(s, {
          projectLayerId: sourceId,
          mapBlockId: s.activeMapBlockId,
        });
        const map =
          resolveMapBlockForLayer(mapTab, sourceId, s.activeMapBlockId) ||
          mapCard;
        const pos = placeFreshBlock({ w: 340, h: 52 }, mapTab, map);
        const filterBlock: LayerBlock = {
          id: `lb-filter-${Math.random().toString(36).slice(2, 8)}`,
          type: "layer",
          kind: "filter",
          projectLayerId: derivedId,
          sourceId: null,
          layerId: data.catalog_layer_id || derivedId,
          dimension: "derived",
          title,
          status: "clipped",
          x: pos.x,
          y: pos.y,
          w: Math.max(pos.w, 320),
          h: 96,
          sourceLayerId: sourceId,
          sourceTitle: deriveSession.sourceTitle,
          derivedLayerId: derivedId,
          condition,
          detailsOpen: false,
        };
        placed = {
          id: filterBlock.id,
          x: filterBlock.x,
          y: filterBlock.y,
          w: filterBlock.w || 320,
          h: 96,
        };
        return {
          ...s,
          activeTabId: mapTab.id,
          tabs: s.tabs.map((tab) =>
            tab.id === mapTab.id
              ? { ...tab, layerBlocks: [...tab.layerBlocks, filterBlock] }
              : tab,
          ),
        };
      });
      if (placed) revealNewBoardBlock(placed);
      const copiedCount = Number(data.feature_count ?? 0);
      toast(
        copiedCount > 0
          ? `Derived Layer Created · ${copiedCount.toLocaleString()} Rows`
          : "No Rows Matched That Filter",
      );
      setDeriveSession(null);
    } finally {
      setDeriveBusy(false);
    }
  }

  function sampledFieldType(values: unknown[]): string {
    const present = values.filter((value) => value != null && value !== "");
    if (!present.length) return "String";
    if (
      present.every(
        (value) =>
          typeof value === "boolean" || value === "true" || value === "false",
      )
    ) {
      return "Boolean";
    }
    if (
      present.every(
        (value) =>
          typeof value === "number" ||
          (typeof value === "string" && /^-?\d+(\.\d+)?$/.test(value.trim())),
      )
    ) {
      return "Number";
    }
    return "String";
  }

  function fieldsForLayerMetadata(projectLayerId: string): PublicInspect["fields"] {
    const pl = (project.layers || []).find((l) => l.id === projectLayerId);
    const names = new Set<string>();
    const raw = geojsonByLayer[projectLayerId] as
      | { type?: string; features?: unknown[] }
      | undefined;
    const samples = new Map<string, unknown[]>();
    if (raw && Array.isArray(raw.features)) {
      for (const name of inferFieldsFromGeoJson(
        raw as Parameters<typeof inferFieldsFromGeoJson>[0],
      )) {
        names.add(name);
      }
      for (const feature of raw.features.slice(0, 40)) {
        const props = (
          feature as { properties?: Record<string, unknown> | null }
        ).properties;
        if (!props) continue;
        for (const [key, value] of Object.entries(props)) {
          if (!key || key.startsWith("__") || value == null || value === "") {
            continue;
          }
          const bucket = samples.get(key) || [];
          if (bucket.length < 8) bucket.push(value);
          samples.set(key, bucket);
          names.add(key);
        }
      }
    }
    for (const name of Object.keys(pl?.field_aliases || {})) names.add(name);
    for (const name of Object.keys(pl?.field_descriptions || {})) names.add(name);
    const saved =
      snapshotRef.current.mapUi?.layerMetadata?.[projectLayerId]
        ?.fieldDescriptions || {};
    for (const name of Object.keys(saved)) names.add(name);
    return [...names].map((name) => ({
      name,
      alias: pl?.field_aliases?.[name] || name,
      type: sampledFieldType(samples.get(name) || []),
      description:
        saved[name] || pl?.field_descriptions?.[name] || "",
    }));
  }

  function saveLayerMetadata(projectLayerId: string, next: PublicInspect) {
    setSourceInspect(next);
    if (next.visibility === "public") return;
    const sourceId = (project.layers || []).find((l) => l.id === projectLayerId)
      ?.catalog_source_id;
    if (next.visibility === "private" && sourceId) {
      window.clearTimeout(catalogMetaTimer.current);
      catalogMetaTimer.current = window.setTimeout(() => {
        void persistPrivateCatalogMeta(sourceId, projectLayerId, next);
      }, 450);
      return;
    }
    updateSnapshot(
      (s) => ({
        ...s,
        mapUi: {
          ...(s.mapUi || {
            layerStyles: {},
            highlightedFeatureIndicesByLayer: {},
          }),
          layerMetadata: {
            ...(s.mapUi?.layerMetadata || {}),
            [projectLayerId]: {
              description: next.description || "",
              fieldDescriptions: Object.fromEntries(
                (next.fields || []).map((field) => [
                  field.name,
                  field.description || "",
                ]),
              ),
            },
          },
        },
      }),
      { history: false },
    );
  }

  async function persistPrivateCatalogMeta(
    sourceId: string,
    projectLayerId: string,
    next: PublicInspect,
  ) {
    const title = (next.displayTitle || "").trim();
    if (title) {
      applyProjectLayerTitle(projectLayerId, title, {
        history: false,
        unique: false,
      });
    }
    const res = await fetch(`/api/catalog/private/${sourceId}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        displayTitle: title || next.displayTitle,
        description: next.description || "",
        fields: (next.fields || []).map((field) => ({
          name: field.name,
          alias: field.alias || field.name,
          type: field.type || "string",
          description: field.description || "",
        })),
      }),
    });
    if (!res.ok) toast("Could Not Save Metadata");
  }

  async function openLayerMetadata(projectLayerId: string, title?: string) {
    const seq = ++metadataOpenSeq.current;
    const pl = (project.layers || []).find((l) => l.id === projectLayerId);
    const saved = snapshotRef.current.mapUi?.layerMetadata?.[projectLayerId];
    const raster = isRasterProjectLayer(pl);
    const fields = raster ? [] : fieldsForLayerMetadata(projectLayerId);
    const sourceId = pl?.catalog_source_id;
    const stub: PublicInspect = {
      id: sourceId || projectLayerId,
      layerId: pl?.catalog_layer_id || projectLayerId,
      displayTitle: title || pl?.display_title || "Layer",
      originalTitle: null,
      description: saved?.description || "",
      dimension: pl?.dimension ?? null,
      publisher: pl?.citation_publisher ?? null,
      webPage: pl?.citation_url ?? null,
      license: pl?.citation_license ?? null,
      datasetVersion: pl?.citation_version ?? null,
      citationTitle: pl?.citation_title ?? null,
      citationYear: pl?.citation_year ?? null,
      citationAccessed: pl?.citation_accessed ?? null,
      citationNote: pl?.citation_note ?? null,
      fields,
      studyBoundary: false,
      accessKind: sourceId ? "catalog" : "project",
      featureCount: pl?.feature_count,
      coverageKind: pl?.coverage_kind ?? null,
    };
    setMetadataLayerId(projectLayerId);
    showMapBesideBoard();
    setSourceInspect(stub);
    let base: PublicInspect | null = null;
    if (sourceId) {
      try {
        const res = await fetch(`/api/catalog/sources/${sourceId}/inspect`);
        const data = await res.json().catch(() => ({}));
        if (seq !== metadataOpenSeq.current) return;
        if (res.ok && data && typeof data === "object") {
          base = data as PublicInspect;
        }
      } catch {
        base = null;
      }
    }
    if (seq !== metadataOpenSeq.current || !base) return;
    {
      const catalogOwned =
        base.visibility === "public" || base.visibility === "private";
      const seen = new Set((base.fields || []).map((field) => field.name));
      const sampled = new Map(fields.map((field) => [field.name, field.type]));
      const merged = (base.fields || []).map((field) => {
        const fromSample = sampled.get(field.name);
        const catalogType = (field.type || "").trim().toLowerCase();
        const generic =
          !catalogType || catalogType === "string" || catalogType === "text";
        return {
          ...field,
          type: generic && fromSample ? fromSample : field.type || fromSample || "String",
          description: catalogOwned
            ? field.description || ""
            : saved?.fieldDescriptions?.[field.name] ?? field.description ?? "",
        };
      });
      for (const field of fields) {
        if (seen.has(field.name)) continue;
        merged.push({ ...field, description: field.description || "" });
      }
      base = {
        ...base,
        fields: merged,
        description: catalogOwned
          ? base.description || ""
          : saved?.description != null && saved.description !== ""
            ? saved.description
            : base.description || "",
      };
    }
    if (
      base.visibility !== "public" &&
      base.visibility !== "private" &&
      !base.description &&
      saved?.description
    ) {
      base = { ...base, description: saved.description };
    }
    setMetadataLayerId(projectLayerId);
    setSourceInspect({
      ...base,
      publisher: pl?.citation_publisher || base.publisher,
      webPage: pl?.citation_url || base.webPage,
      license: pl?.citation_license || base.license || null,
      datasetVersion: pl?.citation_version || base.datasetVersion || null,
      citationTitle: pl?.citation_title || null,
      citationYear: pl?.citation_year || null,
      citationAccessed: pl?.citation_accessed || null,
      citationNote: pl?.citation_note || null,
    });
  }

  async function saveDerivedToPrivateCatalog(layer: LayerBlock) {
    if (layer.kind !== "filter") {
      toast("Only Derived Layers Can Save To Private Catalog This Way");
      return;
    }
    const fc = layer.projectLayerId
      ? geojsonByLayer[layer.projectLayerId]
      : null;
    toast("Saving To Private Catalog…");
    const res = await fetch("/api/catalog/private", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        displayTitle: layer.title,
        description: `Derived from ${layer.sourceTitle || "source layer"} in project workspace.`,
        dimension: "derived",
        fields: Object.keys(fc?.features?.[0]?.properties || {}).map((name) => ({
          name,
          alias: name,
          type: "string",
        })),
        geojson: fc || undefined,
        derivedFrom: {
          sourceLayerId: layer.sourceLayerId,
          sourceTitle: layer.sourceTitle,
          condition: layer.condition,
        },
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      toast(
        typeof data.detail === "string"
          ? data.detail
          : "Could Not Save To Private Catalog",
      );
      return;
    }
    toast("Saved To Private Catalog — Open Home → Catalog → Private");
  }

  function ejectLayerToWorkspace(
    projectLayerId: string,
    title: string,
    mapId = mapCard.id,
  ) {
    let placed: { id: string; x: number; y: number; w: number; h: number } | null =
      null;
    updateSnapshot((s) => {
      const t = activeTab(s);
      const map = t.mapBlocks.find((m) => m.id === mapId) || t.mapBlocks[0];
      if (!map) return s;
      const stack = stackFromMap(map).filter(
        (e) => e.projectLayerId !== projectLayerId,
      );
      const onMapIds = new Set<string>();
      for (const block of t.mapBlocks) {
        for (const entry of stackFromMap(block)) {
          if (block.id === map.id && entry.projectLayerId === projectLayerId) continue;
          onMapIds.add(entry.projectLayerId);
        }
      }
      const visibleCards = t.layerBlocks.filter(
        (b) =>
          b.projectLayerId !== projectLayerId &&
          b.derivedLayerId !== projectLayerId &&
          !isFloatingLayerAttachedToMap(b, onMapIds),
      );
      const mapEl = boardRef.current?.querySelector(
        `[data-board-block="${map.id}"]`,
      ) as HTMLElement | null;
      const anchor = {
        x: map.x,
        y: map.y,
        w: mapEl?.offsetWidth || map.w || 420,
        h: mapEl?.offsetHeight || mapCardObstacleHeight(map),
      };
      const obstacles = [
        ...t.mapBlocks
          .filter((m) => m.id !== map.id)
          .map((m) => {
            const el = boardRef.current?.querySelector(
              `[data-board-block="${m.id}"]`,
            ) as HTMLElement | null;
            return {
              x: m.x,
              y: m.y,
              w: el?.offsetWidth || m.w || 420,
              h: el?.offsetHeight || m.h || 160,
            };
          }),
        ...visibleCards.map((b) => ({
          x: b.x,
          y: b.y,
          w: b.w || 340,
          h: Math.max(b.h || 0, 52),
        })),
        ...t.otherBlocks.map((b) => ({
          x: b.x,
          y: b.y,
          w: b.w || 220,
          h: b.h || 120,
        })),
      ];
      const pos = placeEjectedLayer(anchor, { w: 340, h: 52 }, obstacles);

      // Prefer restoring an existing floating card (esp. derived/filter) so
      // conditions aren't lost — move it beside the map so it stays findable.
      const existing = t.layerBlocks.find(
        (b) =>
          b.projectLayerId === projectLayerId ||
          b.derivedLayerId === projectLayerId,
      );
      if (existing) {
        placed = {
          id: existing.id,
          x: pos.x,
          y: pos.y,
          w: existing.w || pos.w,
          h: existing.h || 96,
        };
        return {
          ...s,
          activeMapBlockId: mapId,
          boardRemovedIds: (s.boardRemovedIds || []).filter(
            (id) => id !== existing.id,
          ),
          tabs: s.tabs.map((tab) =>
            tab.id !== s.activeTabId
              ? tab
              : {
                  ...tab,
                  layerBlocks: tab.layerBlocks.map((b) =>
                    b.id === existing.id
                      ? { ...b, x: pos.x, y: pos.y, w: pos.w, showOnMap: false }
                      : b,
                  ),
                  mapBlocks: tab.mapBlocks.map((m) =>
                    m.id === mapId
                      ? {
                          ...m,
                          stack,
                          overlayLayerIds: stack.map((e) => e.projectLayerId),
                        }
                      : m,
                  ),
                },
          ),
        };
      }
      const pl = (project.layers || []).find((l) => l.id === projectLayerId);
      const block: LayerBlock = {
        id: `lb-${Math.random().toString(36).slice(2, 8)}`,
        type: "layer",
        kind: "catalog",
        projectLayerId,
        sourceId: pl?.catalog_source_id || null,
        layerId: pl?.catalog_layer_id || projectLayerId,
        dimension: pl?.dimension || null,
        title: title || pl?.display_title || "Layer",
        status: pl?.status === "clipped" ? "clipped" : "staged",
        x: pos.x,
        y: pos.y,
        w: pos.w,
        h: 96,
        showOnMap: false,
      };
      placed = {
        id: block.id,
        x: block.x,
        y: block.y,
        w: block.w || 280,
        h: 96,
      };
      return {
        ...s,
        activeMapBlockId: mapId,
        tabs: s.tabs.map((tab) =>
          tab.id !== s.activeTabId
            ? tab
            : {
                ...tab,
                layerBlocks: [...tab.layerBlocks, block],
                mapBlocks: tab.mapBlocks.map((m) =>
                  m.id === mapId
                    ? {
                        ...m,
                        stack,
                        overlayLayerIds: stack.map((e) => e.projectLayerId),
                      }
                    : m,
                ),
              },
        ),
      };
    });
    if (placed) revealNewBoardBlock(placed);
    toast("Ejected");
  }

  function duplicateLayerBesideMap(
    projectLayerId: string,
    title: string,
    mapId = mapCard.id,
  ) {
    let placed: { id: string; x: number; y: number; w: number; h: number } | null =
      null;
    updateSnapshot((s) => {
      const t = activeTab(s);
      const map = t.mapBlocks.find((m) => m.id === mapId) || t.mapBlocks[0];
      if (!map) return s;
      const onMapIds = new Set<string>();
      for (const block of t.mapBlocks) {
        for (const entry of stackFromMap(block)) {
          if (entry.projectLayerId) onMapIds.add(entry.projectLayerId);
        }
      }
      const visibleCards = t.layerBlocks.filter(
        (b) => !isFloatingLayerAttachedToMap(b, onMapIds),
      );
      const mapEl = boardRef.current?.querySelector(
        `[data-board-block="${map.id}"]`,
      ) as HTMLElement | null;
      const anchor = {
        x: map.x,
        y: map.y,
        w: mapEl?.offsetWidth || map.w || 420,
        h: mapEl?.offsetHeight || mapCardObstacleHeight(map),
      };
      const obstacles = [
        ...t.mapBlocks.map((m) => {
          const el = boardRef.current?.querySelector(
            `[data-board-block="${m.id}"]`,
          ) as HTMLElement | null;
          return {
            x: m.x,
            y: m.y,
            w: el?.offsetWidth || m.w || 420,
            h: el?.offsetHeight || m.h || 160,
          };
        }),
        ...visibleCards.map((b) => ({
          x: b.x,
          y: b.y,
          w: b.w || 340,
          h: Math.max(b.h || 0, 52),
        })),
        ...t.otherBlocks.map((b) => ({
          x: b.x,
          y: b.y,
          w: b.w || 220,
          h: b.h || 120,
        })),
      ];
      const pos = placeEjectedLayer(anchor, { w: 340, h: 52 }, obstacles);
      const existing = t.layerBlocks.find(
        (b) =>
          b.projectLayerId === projectLayerId ||
          b.derivedLayerId === projectLayerId,
      );
      const pl = (project.layers || []).find((l) => l.id === projectLayerId);
      const label = `${(title || pl?.display_title || "Layer").replace(/ copy$/, "")} copy`;
      const block: LayerBlock = {
        ...(existing || {
          type: "layer" as const,
          kind: "catalog" as const,
          projectLayerId,
          sourceId: pl?.catalog_source_id || null,
          layerId: pl?.catalog_layer_id || projectLayerId,
          dimension: pl?.dimension || null,
          status: pl?.status === "clipped" ? "clipped" : "staged",
          showOnMap: false,
        }),
        id: `lb-${Math.random().toString(36).slice(2, 8)}`,
        title: label,
        x: pos.x,
        y: pos.y,
        w: pos.w,
        h: existing?.h || 96,
        boardCopy: true,
        showOnMap: false,
      };
      placed = {
        id: block.id,
        x: block.x,
        y: block.y,
        w: block.w || 340,
        h: block.h || 96,
      };
      return {
        ...s,
        activeMapBlockId: mapId,
        tabs: s.tabs.map((tab) =>
          tab.id !== s.activeTabId
            ? tab
            : { ...tab, layerBlocks: [...tab.layerBlocks, block] },
        ),
      };
    });
    if (placed) revealNewBoardBlock(placed);
    setStackMenuId(null);
    toast("Layer duplicated");
  }

  function removeLayerFromMapStack(projectLayerId: string, _mapId?: string) {
    setStackMenuId(null);
    forgetProjectLayer(projectLayerId);
    toast("Layer removed from the project");
  }

  function beginRenameStackLayer(projectLayerId: string) {
    const pl = (project.layers || []).find((l) => l.id === projectLayerId);
    const cur =
      stackFromMap(mapCard).find((s) => s.projectLayerId === projectLayerId)
        ?.title ||
      pl?.display_title ||
      "Layer";
    setLayerRename({
      projectLayerId,
      layerBlockId: null,
      currentTitle: cur,
    });
  }

  function beginRenameLayerBlock(
    layerBlockId: string,
    projectLayerId: string | null | undefined,
    currentTitle: string,
  ) {
    setLayerRename({
      projectLayerId: projectLayerId || null,
      layerBlockId,
      currentTitle,
    });
  }

  function applyProjectLayerTitle(
    projectLayerId: string,
    titleRaw: string,
    opts?: { history?: boolean; unique?: boolean },
  ) {
    const next = titleRaw.trim();
    if (!next || !projectLayerId) return next;
    updateSnapshot((s) => {
      const title =
        opts?.unique === false
          ? next
          : uniqueWorkspaceBlockTitle(
              next,
              projectBlockTitles(s, { projectLayerId }),
            );
      const renameInTab = (tab: (typeof s.tabs)[number]) => {
        const cleanAi = tab.cleanAi
          ? renameSheetsLinkedToLayer(
              tab.cleanAi,
              projectLayerId,
              title,
            )
          : tab.cleanAi;
        return {
          ...tab,
          title:
            tab.type === "clean-ai" &&
            cleanAi &&
            sheetSessionLinksToLayer(cleanAi, projectLayerId) &&
            (cleanAi.sheets?.length || 1) <= 1
              ? title
              : tab.title,
          cleanAi,
          layerBlocks: tab.layerBlocks.map((b) =>
            b.projectLayerId === projectLayerId ||
            b.derivedLayerId === projectLayerId
              ? { ...b, title }
              : b,
          ),
          mapBlocks: tab.mapBlocks.map((m) => ({
            ...m,
            stack: stackFromMap(m).map((e) =>
              e.projectLayerId === projectLayerId ? { ...e, title } : e,
            ),
          })),
        };
      };
      const nextSnap = {
        ...s,
        tabs: s.tabs.map(renameInTab),
        libraryTabs: (s.libraryTabs || []).map(renameInTab),
        attributeTables: (s.attributeTables || []).map((t) => {
          const linked =
            t.projectLayerId === projectLayerId ||
            sheetSessionLinksToLayer(t.cleanAi, projectLayerId);
          if (!linked) return t;
          return {
            ...t,
            title,
            cleanAi: t.cleanAi
              ? renameSheetsLinkedToLayer(
                  t.cleanAi,
                  projectLayerId,
                  title,
                )
              : t.cleanAi,
          };
        }),
      };
      const same =
        JSON.stringify(nextSnap.tabs) === JSON.stringify(s.tabs) &&
        JSON.stringify(nextSnap.libraryTabs) ===
          JSON.stringify(s.libraryTabs) &&
        JSON.stringify(nextSnap.attributeTables) ===
          JSON.stringify(s.attributeTables);
      if (same) return s;
      setProject((p) => ({
        ...p,
        layers: (p.layers || []).map((l) =>
          l.id === projectLayerId ? { ...l, display_title: title } : l,
        ),
      }));
      return nextSnap;
    }, { history: opts?.history !== false });
    return next;
  }

  function commitLayerRename(nextRaw: string) {
    const titleRaw = nextRaw.trim();
    if (!titleRaw || !layerRename) return;
    const { projectLayerId, layerBlockId } = layerRename;
    setLayerRename(null);

    if (projectLayerId) {
      applyProjectLayerTitle(projectLayerId, titleRaw);
      return;
    }
    updateSnapshot((s) => {
      const title = uniqueWorkspaceBlockTitle(
        titleRaw,
        projectBlockTitles(s, {
          layerBlockId: layerBlockId || undefined,
        }),
      );
      const renameInTab = (tab: (typeof s.tabs)[number]) => ({
        ...tab,
        layerBlocks: tab.layerBlocks.map((b) =>
          layerBlockId && b.id === layerBlockId ? { ...b, title } : b,
        ),
      });
      return {
        ...s,
        tabs: s.tabs.map((tab) =>
          tab.id === s.activeTabId ? renameInTab(tab) : tab,
        ),
        libraryTabs: (s.libraryTabs || []).map(renameInTab),
      };
    });
  }

  function renameMapBlock(mapId: string, title: string) {
    const next = title.trim();
    if (!next) return;
    updateSnapshot((s) => {
      const unique = uniqueWorkspaceBlockTitle(
        next,
        projectBlockTitles(s, { mapBlockId: mapId }),
      );
      return {
        ...s,
        tabs: s.tabs.map((t) =>
          t.id !== s.activeTabId
            ? t
            : {
                ...t,
                mapBlocks: t.mapBlocks.map((mb) =>
                  mb.id === mapId ? { ...mb, title: unique } : mb,
                ),
              },
        ),
      };
    });
  }

  async function persistSheetLayer(payload: {
    title: string;
    featureCollection: FeatureCollection<Geometry | null>;
    lineage: Record<string, unknown>;
    placeOnMap?: boolean;
    revealOnBoard?: boolean;
    publishCatalog?: boolean;
    existingLayerId?: string;
  }): Promise<{ layerId: string } | null> {
    const {
      title,
      featureCollection,
      lineage,
      placeOnMap = true,
      revealOnBoard = true,
      publishCatalog = false,
      existingLayerId,
    } = payload;
    if (existingLayerId) {
      setGeojsonByLayer((prev) => ({
        ...prev,
        [existingLayerId]: featureCollection,
      }));
    }
    const res = await fetch(
      `/api/projects/${project.id}/layers/clean-ai`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title,
          featureCollection,
          lineage,
          ...(publishCatalog ? { publishCatalog: true } : {}),
          ...(existingLayerId ? { existingLayerId } : {}),
        }),
      },
    );
    const data = (await res.json().catch(() => ({}))) as {
      detail?: string;
      layer?: ProjectLayer & { display_title?: string };
    };
    if (!res.ok) {
      throw new Error(
        typeof data.detail === "string" ? data.detail : "Add Layer failed",
      );
    }
    if (!data.layer?.id) {
      throw new Error("Add Layer returned no layer");
    }
    const layer = data.layer;
    setProject((p) => {
      const layers = [...(p.layers || [])];
      const pl: ProjectLayer = {
        id: layer.id,
        catalog_source_id: layer.catalog_source_id ?? null,
        catalog_layer_id:
          layer.catalog_layer_id || `clean-ai-${layer.id.slice(0, 8)}`,
        layer_key: layer.layer_key ?? null,
        dimension: layer.dimension || "derived",
        display_title: layer.display_title || title,
        status: layer.status || "clipped",
        sort_order: layer.sort_order ?? layers.length + 1,
        feature_count:
          layer.feature_count ?? featureCollection.features.length,
        geometry_kind:
          layer.geometry_kind ||
          inferGeometryKindForLayer(
            undefined,
            featureCollection as FeatureCollection,
          ),
      };
      const idx = layers.findIndex((l) => l.id === pl.id);
      if (idx >= 0) layers[idx] = { ...layers[idx]!, ...pl };
      else layers.push(pl);
      return { ...p, layers };
    });
    setGeojsonByLayer((prev) => ({
      ...prev,
      [layer.id]: featureCollection,
    }));
    const layerTitle = layer.display_title || title;
    applyProjectLayerTitle(layer.id, layerTitle, {
      history: false,
      unique: false,
    });
    const makeLayerBlock = (pos: { x: number; y: number; w: number }) => ({
      id: `lb-${layer.id.slice(0, 8)}`,
      type: "layer" as const,
      kind: "filter" as const,
      projectLayerId: layer.id,
      sourceId: null,
      layerId: layer.id,
      dimension: "derived",
      title: layerTitle,
      status: "clipped" as const,
      x: pos.x,
      y: pos.y,
      w: pos.w,
      h: 96,
      derivedLayerId: layer.id,
    });
    if (placeOnMap === false && revealOnBoard === false) {
      return { layerId: layer.id };
    }
    if (placeOnMap === false) {
      let placedLayer: {
        id: string;
        x: number;
        y: number;
        w: number;
        h: number;
      } | null = null;
      updateSnapshot((s) => {
        const mapTab = resolveBoardAssetTab(s, {
          mapBlockId: s.activeMapBlockId,
        });
        const existing = mapTab.layerBlocks.find(
          (b) => b.projectLayerId === layer.id,
        );
        if (existing) {
          placedLayer = {
            id: existing.id,
            x: existing.x,
            y: existing.y,
            w: existing.w || 280,
            h: existing.h || 96,
          };
          return { ...s, activeTabId: mapTab.id };
        }
        const nearMap =
          resolveMapBlockForLayer(mapTab, null, s.activeMapBlockId) ||
          mapTab.mapBlocks[mapTab.mapBlocks.length - 1] ||
          mapTab.mapBlocks[0] ||
          null;
        const pos = nearMap
          ? placeFreshBlock({ w: 340, h: 96 }, mapTab, nearMap)
          : { x: 48, y: 72, w: 280 };
        const block = makeLayerBlock(pos);
        placedLayer = {
          id: block.id,
          x: block.x,
          y: block.y,
          w: block.w || 280,
          h: 96,
        };
        return {
          ...s,
          activeTabId: mapTab.id,
          tabs: s.tabs.map((t) =>
            t.id !== mapTab.id
              ? t
              : {
                  ...t,
                  layerBlocks: [...t.layerBlocks, block],
                },
          ),
        };
      });
      if (placedLayer) {
        setFocusSide("board");
        setViewMode((m) => (m === "map-full" ? "split" : m));
        revealNewBoardBlock(placedLayer);
      }
      return { layerId: layer.id };
    }
    let placedMap: {
      id: string;
      x: number;
      y: number;
      w: number;
      h: number;
    } | null = null;
    let highlightMapId: string | null = null;
    updateSnapshot((s) => {
      const mapTab = resolveBoardAssetTab(s, {
        mapBlockId: s.activeMapBlockId,
      });
      const nearMap =
        resolveMapBlockForLayer(mapTab, null, s.activeMapBlockId) ||
        mapTab.mapBlocks[mapTab.mapBlocks.length - 1] ||
        null;
      const origin = boardContentOrigin();
      const mapTitle = uniqueWorkspaceBlockTitle(
        layerTitle || "Sheet map",
        projectBlockTitles(s),
      );
      const pos = placeFreshBlock(
        { w: origin.mapW, h: origin.mapH },
        mapTab,
        nearMap,
      );
      const mb = createMapBlockForSnapshot(s, mapTab.mapBlocks.length, mapTitle, pos);
      highlightMapId = mb.id;
      placedMap = {
        id: mb.id,
        x: mb.x,
        y: mb.y,
        w: mb.w || origin.mapW,
        h: mb.h || origin.mapH,
      };
      const layerBlocks = mapTab.layerBlocks.some(
        (b) => b.projectLayerId === layer.id,
      )
        ? mapTab.layerBlocks
        : [
            ...mapTab.layerBlocks,
            makeLayerBlock(placeFreshBlock({ w: 340, h: 96 }, { ...mapTab, mapBlocks: [...mapTab.mapBlocks, mb] }, mb)),
          ];
      return {
        ...s,
        activeTabId: mapTab.id,
        activeMapBlockId: mb.id,
        tabs: s.tabs.map((t) => {
          if (t.id !== mapTab.id) return t;
          return {
            ...t,
            layerBlocks,
            mapBlocks: [
              ...t.mapBlocks,
              {
                ...mb,
                stack: [
                  {
                    projectLayerId: layer.id,
                    visible: true,
                    title: layerTitle,
                  },
                ],
                overlayLayerIds: [layer.id],
                layerStyles: {
                  [layer.id]: circleStyleForPointSize(
                    normalizeMapPointSizePreset(mb.pointSizePreset),
                  ),
                },
              },
            ],
          };
        }),
      };
    });
    if (placedMap) revealNewBoardBlock(placedMap);
    if (highlightMapId) {
      setSelectedIds(new Set([highlightMapId]));
      setFocusSide("map");
      setViewMode((m) =>
        m === "board-full" || m === "map-full" ? "split" : m,
      );
    }
    setFitToken((n) => n + 1);
    return { layerId: layer.id };
  }

  function duplicateMapBlock(mapId: string) {
    updateSnapshot((s) => {
      const t = activeTab(s);
      const src = t.mapBlocks.find((m) => m.id === mapId);
      if (!src) return s;
      const srcStack = stackFromMap(src).map((e) => ({ ...e }));
      const styles = cloneLayerStylesBag(src.layerStyles || {});
      const opacity = src.blockOpacity
        ? { ...src.blockOpacity }
        : undefined;
      const copyTitle = uniqueMapBlockTitle(
        `${src.title} copy`,
        projectMapBlockTitles(s),
      );
      const copy: MapBlock = {
        ...createMapBlock(t.mapBlocks.length, copyTitle),
        stack: srcStack,
        overlayLayerIds: srcStack.map((e) => e.projectLayerId),
        basemap: src.basemap || "positron",
        layerStyles: styles || {},
        blockOpacity: opacity || {},
        rasterRender: src.rasterRender ? { ...src.rasterRender } : undefined,
        rasterRamp: src.rasterRamp ? { ...src.rasterRamp } : undefined,
        hideOutsideStudyArea: src.hideOutsideStudyArea,
        pointSizePreset: normalizeMapPointSizePreset(src.pointSizePreset),
        x: src.x + 40,
        y: src.y + 40,
      };
      return {
        ...s,
        activeMapBlockId: copy.id,
        tabs: s.tabs.map((tab) =>
          tab.id === s.activeTabId
            ? { ...tab, mapBlocks: [...tab.mapBlocks, copy] }
            : tab,
        ),
      };
    });
    toast("Map duplicated — independent stack & symbology");
  }

  async function exportMapImage(mapId: string, format: "png" | "pdf") {
    const m = tab.mapBlocks.find((x) => x.id === mapId) || mapCard;
    try {
      await exportWorkspaceMapImage({
        format,
        title: m.title || "map",
        projectId: project.id,
      });
      toast(format === "pdf" ? "Exported PDF" : "Exported PNG");
    } catch (cause) {
      toast(
        cause instanceof Error
          ? cause.message
          : "Could not export map image",
      );
    }
  }

  async function exportMapGeoJson(mapId: string) {
    const m = tab.mapBlocks.find((x) => x.id === mapId) || mapCard;
    const stack = stackFromMap(m).filter((e) => e.visible !== false);
    if (!stack.length) {
      toast("No layers on this map to export");
      return;
    }
    const features: Array<{
      type: "Feature";
      properties?: Record<string, unknown> | null;
      geometry: unknown;
    }> = [];
    for (const e of stack) {
      let fc = geojsonByLayer[e.projectLayerId];
      if (!fc) {
        try {
          fc = (await fetchLayerGeojson(
            project.id,
            e.projectLayerId,
          )) as import("@/lib/layer-filter").FeatureCollection;
        } catch {
          continue;
        }
      }
      for (const f of fc.features || []) {
        features.push({
          ...f,
          type: "Feature",
          properties: {
            ...(f.properties || {}),
            __layerTitle: e.title || e.projectLayerId,
            __projectLayerId: e.projectLayerId,
          },
        });
      }
    }
    if (!features.length) {
      toast("No features to export — clip layers first");
      return;
    }
    const blob = new Blob(
      [JSON.stringify({ type: "FeatureCollection", features }, null, 2)],
      { type: "application/geo+json" },
    );
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${(m.title || "map").replace(/\s+/g, "_")}.geojson`;
    a.click();
    URL.revokeObjectURL(url);
    try {
      await registerServerExportArtifact({
        blob,
        filename: a.download,
        projectId: project.id,
        kind: "map_geojson",
      });
    } catch {
      /* download already happened */
    }
    toast(`Exported ${features.length} feature(s)`);
  }

  function openSymbologyForLayer(projectLayerId: string) {
    if (projectLayerId !== STUDY_AREA_LAYER_ID) {
      const pl = (project.layers || []).find((l) => l.id === projectLayerId);
      if (isImageProjectLayer(pl)) {
        toast("Use The Opacity Slider On The Image Layer");
        return;
      }
      if (isRasterProjectLayer(pl)) {
        toast("Raster Layers Use The Native Colormap — No Symbology Pane");
        return;
      }
    }
    updateSnapshot((s) => {
      const cur = s.panes?.symbology;
      const geometry = symbologyOpenGeometry(cur?.geometry);
      const mapId = s.activeMapBlockId || mapCard.id;
      const activeMap =
        s.tabs
          .flatMap((t) => t.mapBlocks)
          .find((m) => m.id === mapId) || null;
      const mapUi = s.mapUi || {
        layerStyles: {},
        highlightedFeatureIndicesByLayer: {},
      };
      const resolved = resolveMapLayerStyles(activeMap, mapUi);
      const existing = resolved[projectLayerId];

      let next = s;
      if (projectLayerId === STUDY_AREA_LAYER_ID) {
        if (
          !existing ||
          existing.geometry !== "boundary" ||
          existing.mode !== "simple"
        ) {
          next = writeMapLayerStyle(
            next,
            null,
            projectLayerId,
            {
              ...defaultLayerStyle("boundary"),
              simple: {
                ...defaultLayerStyle("boundary").simple,
                fillColor: existing?.simple?.fillColor || "#7c6bc7",
                strokeColor: existing?.simple?.strokeColor || "#7c6bc7",
                strokeWidth: existing?.simple?.strokeWidth ?? 1.5,
                strokeOpacity: existing?.simple?.strokeOpacity ?? 0.9,
                fillOpacity: 0,
              },
            },
            STUDY_AREA_LAYER_ID,
          );
        }
      } else if (!existing) {
        const pl = (project.layers || []).find((l) => l.id === projectLayerId);
        const kind = inferGeometryKindForLayer(
          pl,
          geojsonByLayer[projectLayerId],
        );
        next = writeMapLayerStyle(
          next,
          mapId,
          projectLayerId,
          defaultLayerStyle(styleGeometryFromLayerKind(kind)),
          STUDY_AREA_LAYER_ID,
        );
      } else {
        const pl = (project.layers || []).find((l) => l.id === projectLayerId);
        const kind = styleGeometryFromLayerKind(
          inferGeometryKindForLayer(pl, geojsonByLayer[projectLayerId]),
        );
        if (existing.geometry !== kind) {
          next = writeMapLayerStyle(
            next,
            mapId,
            projectLayerId,
            {
              ...existing,
              mode: "simple",
              geometry: kind,
              simple: defaultSimpleForGeometry(kind),
            },
            STUDY_AREA_LAYER_ID,
          );
        }
      }

      return {
        ...next,
        activeMapBlockId: mapId,
        panes: {
          symbology: {
            ...(cur || {
              placement: "floating" as const,
              geometry,
            }),
            geometry,
            placement:
              cur?.placement === "docked-tab" ? "docked-tab" : "floating",
            actingLayerId: projectLayerId,
          },
          "spatial-tools": s.panes?.["spatial-tools"] || {
            placement: "closed" as const,
            geometry: defaultSpatialToolsGeometry(),
          },
        },
      };
    });
    applySymbologyOpenLayout();
    setStackMenuId(null);
    toast("Symbology");
  }

  async function registerFilterBlock(block: LayerBlock) {
    const sourceId = block.sourceLayerId;
    if (!sourceId || !block.condition) {
      toast("Set a source and condition first");
      return;
    }
    setRegisterBusyId(block.id);
    try {
      const res = await fetch(`/api/projects/${project.id}/layers/derived`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sourceLayerId: sourceId,
          title: block.title,
          condition: block.condition,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast(
          typeof data.detail === "string"
            ? data.detail
            : data.detail?.message || "Register failed",
        );        return;
      }
      const derivedId = data.id as string;
      invalidateDerivedMaterialize(derivedId);
      adoptDerivedLayer(data);
      updateSnapshot((s) => ({
        ...s,
        tabs: s.tabs.map((tab) =>
          tab.id === s.activeTabId
            ? {
                ...tab,
                layerBlocks: tab.layerBlocks.map((lb) =>
                  lb.id === block.id
                    ? {
                        ...lb,
                        projectLayerId: derivedId,
                        derivedLayerId: derivedId,
                        layerId: data.catalog_layer_id || derivedId,
                        status: "clipped",
                        title: data.display_title || lb.title,
                      }
                    : lb,
                ),
              }
            : tab,
        ),
      }));
      toast("Derived layer registered");
    } finally {
      setRegisterBusyId(null);
    }
  }

  function onFilterConditionChange(
    blockId: string,
    condition: import("@/lib/layer-filter").LayerCondition,
  ) {
    const block = layers.find((b) => b.id === blockId);
    const derivedId = block?.derivedLayerId || block?.projectLayerId || null;
    const sourceId = block?.sourceLayerId || null;
    if (derivedId) invalidateDerivedMaterialize(derivedId);

    updateSnapshot(
      (s) => ({
        ...s,
        tabs: s.tabs.map((tab) =>
          tab.id === s.activeTabId
            ? {
                ...tab,
                layerBlocks: tab.layerBlocks.map((lb) =>
                  lb.id === blockId ? { ...lb, condition } : lb,
                ),
              }
            : tab,
        ),
      }),
      { history: false },
    );

    if (derivedId && sourceId) {
      const onMap = stackFromMap(mapCard).some(
        (e) => e.projectLayerId === derivedId,
      );
      if (onMap) {
        setGeojsonByLayer((prev) => {
          if (!(derivedId in prev)) return prev;
          const next = { ...prev };
          delete next[derivedId];
          return next;
        });
      }
    }
  }

  function newMapBlock() {
    const s0 = snapshotRef.current;
    const tab = s0.tabs.find((t) => t.id === s0.activeTabId);
    if (!tab) return;
    const title = uniqueMapBlockTitle("Map", projectMapBlockTitles(s0));
    const mb = createMapBlockForSnapshot(s0, tab.mapBlocks.length, title);
    const el = boardRef.current;
    const w = el?.clientWidth || boardViewSizeRef.current.w || 1200;
    const h = el?.clientHeight || boardViewSizeRef.current.h || 800;
    const board = frameBoardOnBlock(
      mb,
      w,
      h,
      boardExtentForBlocks([
        ...tab.mapBlocks,
        ...tab.layerBlocks,
        ...tab.otherBlocks,
        mb,
      ]),
    );
    updateSnapshot((s) => {
      const live = s.tabs.find((t) => t.id === s.activeTabId);
      if (!live || live.mapBlocks.some((m) => m.id === mb.id)) return s;
      return {
        ...s,
        activeMapBlockId: mb.id,
        board,
        tabs: s.tabs.map((t) =>
          t.id !== s.activeTabId
            ? t
            : { ...t, mapBlocks: [...t.mapBlocks, mb] },
        ),
      };
    });
    setSelectedIds(new Set([mb.id]));
  }

  function newMapTab() {
    updateSnapshot((s) => {
      const id = `map-${Date.now().toString(36)}`;
      const tabTitle = uniqueWorkspaceTabTitle(
        untitledWorkspaceTabTitle("Map"),
        workspaceTabTitles(s),
      );
      const mapTitle = uniqueMapBlockTitle("Map", projectMapBlockTitles(s));
      const tabNew = {
        ...emptyMapTab(id),
        title: tabTitle,
        closable: true,
        mapBlocks: [createMapBlockForSnapshot(s, 0, mapTitle)],
      };
      return { ...s, tabs: [...s.tabs, tabNew], activeTabId: id };
    });
  }

  function openNewDesign(seedMapBlockId?: string | null) {
    setExportDesignMapId(seedMapBlockId || null);
    setNewDesignOpen(true);
  }

  /** Docs → Open Canvas: single-page canvas matching the Docs page size. */
  function openEditorFromDocs(docsTabId: string) {
    const docsTab = snapshot.tabs.find((t) => t.id === docsTabId);
    const docs = docsTab?.design;
    if (!docs || docs.format !== "docs") {
      toast("Open a Docs tab first");
      return;
    }
    updateSnapshot((s) => {
      const tabNew = emptyDesignTab("editor", {
        title: uniqueWorkspaceTabTitle(
          untitledWorkspaceTabTitle("Canvas"),
          workspaceTabTitles(s),
        ),
        pageSizeId:
          docs.pageSizeId === "a4" || docs.pageSizeId === "letter"
            ? docs.pageSizeId
            : "letter",
        pageWidth: docs.pageWidth,
        pageHeight: docs.pageHeight,
        projectName: project.name,
      });
      if (tabNew.design) {
        tabNew.design = {
          ...tabNew.design,
          editorSourceDocsTabId: docsTabId,
        };
      }
      return {
        ...s,
        tabs: [...s.tabs, tabNew],
        activeTabId: tabNew.id,
        viewMode: "board-full",
      };
    });
    toast("Canvas opened — Save, then Insert → Canvas in Docs");
  }

  function snapshotFileStrayUploads(s: WorkspaceSnapshot): WorkspaceSnapshot {
    const tabs = [...s.tabs, ...(s.libraryTabs || [])];
    const known = new Set(
      (s.docsAiLibrary || [])
        .map((e) => e.uploadFileId)
        .filter((id): id is string => Boolean(id)),
    );
    const stray = tabs.filter(
      (t) =>
        t.type === "upload" &&
        Boolean(t.uploadFileId) &&
        !known.has(t.uploadFileId || ""),
    );
    if (!stray.length) return s;
    const ensured = ensureUnsortedLibraryFolder(s.libraryFolders || []);
    let library = s.docsAiLibrary || [];
    for (const t of stray) {
      const id = t.uploadFileId;
      if (!id) continue;
      const kind =
        t.uploadKind === "csv" || t.uploadKind === "image"
          ? t.uploadKind
          : "pdf";
      library = mergeDocsAiLibrary(library, [
        libraryEntryFromProjectUpload({
          uploadId: id,
          filename: t.uploadFilename || "Upload",
          kind,
          folderId: ensured.folderId,
        }),
      ]);
      known.add(id);
    }
    return {
      ...s,
      libraryFolders: ensured.folders,
      docsAiLibrary: library,
    };
  }

  function openUploadInTab(entry: {
    id: string;
    kind: "pdf" | "csv" | "image";
    filename: string;
  }) {
    updateSnapshot((s) => {
      const match = (t: (typeof s.tabs)[0]) =>
        t.type === "upload" && t.uploadFileId === entry.id;
      const existingOpen = s.tabs.find(match);
      if (existingOpen) {
        queueMicrotask(() => setViewMode("board-full"));
        return snapshotFileStrayUploads({
          ...s,
          activeTabId: existingOpen.id,
          viewMode: "board-full",
        });
      }
      const existingLib = (s.libraryTabs || []).find(match);
      if (existingLib) {
        queueMicrotask(() => setViewMode("board-full"));
        return snapshotFileStrayUploads({
          ...s,
          libraryTabs: (s.libraryTabs || []).filter(
            (t) => t.id !== existingLib.id,
          ),
          tabs: [...s.tabs, existingLib],
          activeTabId: existingLib.id,
          viewMode: "board-full",
        });
      }
      const tab = emptyUploadTab({
        uploadFileId: entry.id,
        uploadKind: entry.kind,
        uploadFilename: entry.filename,
      });
      queueMicrotask(() => setViewMode("board-full"));
      return snapshotFileStrayUploads({
        ...s,
        tabs: [...s.tabs, tab],
        activeTabId: tab.id,
        viewMode: "board-full",
      });
    });
  }

  function snapshotAfterSourcesFolderUpload(
    s: WorkspaceSnapshot,
    entry: ProjectUploadEntry,
    folderId: string,
  ): WorkspaceSnapshot {
    const libEntry = libraryEntryFromProjectUpload({
      uploadId: entry.id,
      filename: entry.filename,
      kind: entry.kind,
      folderId,
    });
    const sourcesTab =
      s.tabs.find((t) => t.id === s.activeTabId && t.type === "docs-ai") ||
      s.tabs.find((t) => t.type === "docs-ai");
    const nextLib = mergeDocsAiLibrary(s.docsAiLibrary, [libEntry]);
    if (!sourcesTab?.docsAi) {
      return { ...s, docsAiLibrary: nextLib };
    }
    const focused = focusLibraryEntryInSession(sourcesTab.docsAi, libEntry);
    return {
      ...s,
      docsAiLibrary: nextLib,
      tabs: s.tabs.map((t) =>
        t.id === sourcesTab.id && t.docsAi
          ? {
              ...t,
              docsAi: {
                ...focused,
                stage: "library",
                contentPane: entry.kind === "csv" ? "list" : "read",
                libraryFocusFolderId: folderId,
              },
            }
          : t,
      ),
    };
  }

  async function ingestFilesIntoSourcesFolder(folderId: string, files: File[]) {
    if (!folderId) {
      toast("Choose a folder first");
      return;
    }
    if (sourcesFolderUploadBusy.current) return;
    const eligible = files.filter((f) => detectUploadKind(f));
    const skipped = files.length - eligible.length;
    if (!eligible.length) {
      toast("Only PDF, CSV, Excel, and image files can go in Sources");
      return;
    }
    sourcesFolderUploadBusy.current = true;
    const saved: ProjectUploadEntry[] = [];
    try {
      for (const file of eligible.slice(0, 20)) {
        try {
          saved.push(
            await saveProjectUpload({
              projectId: project.id,
              file,
            }),
          );
        } catch (e) {
          toast(e instanceof Error ? e.message : "Upload failed");
        }
      }
      if (saved.length) {
        updateSnapshot((s) => {
          let next = s;
          for (const entry of saved) {
            next = snapshotAfterSourcesFolderUpload(next, entry, folderId);
          }
          return next;
        });
        const lastCsv = [...saved].reverse().find((e) => e.kind === "csv");
        if (lastCsv) openUploadInTab(lastCsv);
        toast(
          saved.length === 1
            ? `Added ${saved[0]!.filename} to Sources`
            : `Added ${saved.length} files to Sources`,
        );
      }
      if (skipped) {
        toast(
          `${skipped} file${skipped === 1 ? "" : "s"} skipped — PDF, CSV, Excel, or image only`,
        );
      }
    } finally {
      sourcesFolderUploadBusy.current = false;
    }
  }

  function newDesignTab(
    format: DesignFormat,
    pageSizeId: DesignPageSizeId,
    name: string,
    dims?: {
      width?: number;
      height?: number;
      theme?: import("@/lib/storymap-document").StorymapThemeId;
      /** Static template layout to instantiate (seeds / Save as Template). */
      templateLayout?: DesignDocument | null;
    },
  ) {
    const pendingChartId = pendingChartEmbedRef.current;
    const pendingHeadline = pendingCorrelationHeadlineRef.current;
    const seedMapId = exportDesignMapId;
    const templateLayout = dims?.templateLayout || null;
    updateSnapshot((s) => {
      const desired =
        name.trim() || untitledWorkspaceTabTitle(designFormatLabel(format));
      const title = uniqueWorkspaceTabTitle(desired, workspaceTabTitles(s));
      let tabNew = templateLayout
        ? designTabFromStaticTemplate(templateLayout, {
            title,
          })
        : emptyDesignTab(format, {
            pageSizeId,
            title,
            pageWidth: dims?.width,
            pageHeight: dims?.height,
            projectName: project.name,
            theme: dims?.theme,
          });
      // Blank by default. Seed only when Export To Design was started from a map
      // block, or when placing a pending chart/correlation embed.
      if (!templateLayout && seedMapId && tabNew.design) {
        const pageW = tabNew.design.pageWidth || 816;
        const pageH = tabNew.design.pageHeight || 1056;
        const marginX = Math.round(Math.min(72, pageW * 0.08));
        const marginY = Math.round(Math.min(80, pageH * 0.08));
        const mapW = Math.max(280, pageW - marginX * 2);
        const mapH = Math.max(
          200,
          Math.min(pageH - marginY * 2, Math.round(mapW * 0.62)),
        );
        const camera =
          s.mapCamera?.center && typeof s.mapCamera.zoom === "number"
            ? {
                center: s.mapCamera.center as [number, number],
                zoom: s.mapCamera.zoom,
              }
            : null;
        tabNew = {
          ...tabNew,
          design: {
            ...tabNew.design,
            blocks: [
              ...tabNew.design.blocks,
              createMapEmbedBlock(
                seedMapId,
                {
                  x: marginX,
                  y: marginY,
                  width: mapW,
                  height: mapH,
                },
                camera,
              ),
            ],
          },
        };
      }
      if (!templateLayout && pendingChartId && tabNew.design) {
        const blocks = [...tabNew.design.blocks];
        if (pendingHeadline) {
          blocks.push(
            createTextBlock({
              role: "paragraph",
              content: pendingHeadline,
              frame: { x: 72, y: 56, width: 400, height: 40 },
            }),
          );
        }
        const pendingSource = s.tabs
          .flatMap((t) => t.otherBlocks)
          .find((b) => b.id === pendingChartId && b.type === "chart") as
          | ChartBlock
          | undefined;
        const pendingType = normalizeChartType(
          pendingSource?.chartConfig?.chartType ||
            pendingSource?.chartType ||
            (pendingSource?.chartConfig?.meta?.kind === "correlation"
              ? "scatter"
              : "bar"),
        );
        blocks.push(
          createAssetEmbedBlock(
            "chart",
            pendingChartId,
            {
              x: 72,
              y: pendingHeadline ? 110 : 80,
              width: 400,
              height: 280,
            },
            {
              chartType: pendingType,
              showLegend:
                pendingSource?.chartConfig?.meta?.kind === "correlation"
                  ? false
                  : true,
            },
          ),
        );
        tabNew = {
          ...tabNew,
          design: { ...tabNew.design, blocks },
        };
      }
      return applyDesignLibraryFolders({
        ...s,
        tabs: [...s.tabs, tabNew],
        activeTabId: tabNew.id,
      });
    });
    setNewDesignOpen(false);
    setExportDesignMapId(null);
    pendingChartEmbedRef.current = null;
    pendingCorrelationHeadlineRef.current = null;
    setViewMode("board-full");
    toast(
      templateLayout
        ? `Design From Template`
        : pendingChartId
          ? `Design Created With Chart`
          : seedMapId
            ? `Design Created With Map`
            : `New ${designFormatLabel(format)} Design`,
    );
  }

  function closeTab(tabId: string) {
    const closing = snapshot.tabs.find((t) => t.id === tabId);
    if (
      closing &&
      snapshot.tabs.length > 1 &&
      deriveFill &&
      !deriveFill.done &&
      closing.type === "clean-ai" &&
      sheetSessionLinksToLayer(closing.cleanAi, deriveFill.layerId)
    ) {
      setDeriveCloseAsk(tabId);
      return;
    }
    closeTabNow(tabId);
  }

  function closeTabNow(tabId: string) {
    updateSnapshot((s) => {
      const closing = s.tabs.find((t) => t.id === tabId);
      if (!closing || s.tabs.length <= 1) return s;
      // Keep at least one map tab open — never close the sole map
      if (
        closing.type === "map" &&
        s.tabs.filter((t) => t.type === "map").length <= 1
      ) {
        return s;
      }

      // Design + Sheets: X removes from strip only — keep in libraryTabs
      // so Contents can reopen the same workbook (match-linked or not).
      if (closing.type === "design" || closing.type === "clean-ai") {
        const nextTabs = s.tabs.filter((t) => t.id !== tabId);
        const activeTabId = fallbackActiveTabId(
          nextTabs,
          tabId,
          s.activeTabId === tabId,
          s.activeTabId,
        );
        const tabSplits = (s.tabSplits || []).filter(
          (p) => p.leftId !== tabId && p.rightId !== tabId,
        );
        const nextActive = nextTabs.find((t) => t.id === activeTabId);
        if (nextActive?.type === "map" && s.mapTabOpensSplit !== false) {
          queueMicrotask(() => {
            setViewMode("split");
            setFocusSide("board");
          });
        } else if (nextActive && nextActive.type !== "map") {
          queueMicrotask(() => setViewMode("board-full"));
        }
        return {
          ...s,
          tabs: nextTabs,
          libraryTabs: [
            ...(s.libraryTabs || []).filter((t) => t.id !== tabId),
            closing,
          ],
          activeTabId,
          tabSplits,
        };
      }

      if (closing.type === "docs-ai") {
        clearDocsAiBundleReaderScroll();
      }

      let next: WorkspaceSnapshot = {
        ...s,
        tabs: s.tabs.filter((t) => t.id !== tabId),
        tabSplits: (s.tabSplits || []).filter(
          (p) => p.leftId !== tabId && p.rightId !== tabId,
        ),
      };
      if (closing.type === "symbology") {
        next = {
          ...next,
          panes: {
            ...(next.panes as NonNullable<typeof next.panes>),
            symbology: {
              ...(next.panes?.symbology as NonNullable<
                typeof next.panes
              >["symbology"]),
              placement: "closed",
            },
          },
        };
      }
      if (closing.type === "spatial-tools") {
        next = {
          ...next,
          panes: {
            ...(next.panes as NonNullable<typeof next.panes>),
            "spatial-tools": {
              ...(next.panes?.["spatial-tools"] as NonNullable<
                typeof next.panes
              >["spatial-tools"]),
              placement: "closed",
            },
          },
        };
      }
      if (closing.type === "attribute-table" && closing.attributeTableId) {
        // Closing the tab removes the table — do not pop it back out as a float.
        next = {
          ...next,
          attributeTables: (next.attributeTables || []).filter(
            (t) => t.id !== closing.attributeTableId,
          ),
        };
      }
      const activeTabId = fallbackActiveTabId(
        next.tabs,
        tabId,
        s.activeTabId === tabId,
        s.activeTabId,
      );
      const tabSplits = (next.tabSplits || []).filter(
        (p) => p.leftId !== tabId && p.rightId !== tabId,
      );
      const nextActive = next.tabs.find((t) => t.id === activeTabId);
      if (
        s.activeTabId === tabId &&
        nextActive &&
        nextActive.type !== "map"
      ) {
        queueMicrotask(() => setViewMode("board-full"));
      } else if (
        s.activeTabId === tabId &&
        nextActive?.type === "map" &&
        s.mapTabOpensSplit !== false
      ) {
        queueMicrotask(() => {
          setViewMode("split");
          setFocusSide("board");
        });
      }
      return { ...next, activeTabId, tabSplits };
    });
  }

  function clearTabDrag() {
    setDragStripKey(null);
    setDropCueTabId(null);
    setTabDropIndicator(null);
  }

  function beginRenameTab(tabId: string, currentTitle: string) {
    setRenamingTabId(tabId);
    setRenameDraft(currentTitle);
    clearTabDrag();
    queueMicrotask(() => {
      renameInputRef.current?.focus();
      renameInputRef.current?.select();
    });
  }

  function withWorkspaceTabTitle<T extends (typeof snapshot.tabs)[number]>(
    t: T,
    title: string,
  ): T {
    if (t.type === "clean-ai" && t.cleanAi) {
      return { ...t, title, cleanAi: { ...t.cleanAi, title } };
    }
    return { ...t, title };
  }

  /** Storymap document title → strip tab title (one-way; tab rename does not write back). */
  function syncDesignTabTitleFromStorymap(tabId: string, title: string) {
    const trimmed = title.trim();
    if (!trimmed) return;
    updateSnapshot((s) => {
      const unique = uniqueWorkspaceTabTitle(
        trimmed,
        [...s.tabs, ...(s.libraryTabs || [])]
          .filter((t) => t.id !== tabId)
          .map((t) => t.title),
      );
      const current = [...s.tabs, ...(s.libraryTabs || [])].find(
        (t) => t.id === tabId,
      );
      if (current?.title === unique) return s;
      return {
        ...s,
        tabs: s.tabs.map((t) =>
          t.id === tabId ? withWorkspaceTabTitle(t, unique) : t,
        ),
        libraryTabs: (s.libraryTabs || []).map((t) =>
          t.id === tabId ? withWorkspaceTabTitle(t, unique) : t,
        ),
      };
    });
  }

  function commitRenameTab() {
    const tabId = renamingTabId;
    if (!tabId) return;
    const title = renameDraft.trim();
    if (!title) {
      toast("Enter a tab name");
      queueMicrotask(() => renameInputRef.current?.focus());
      return;
    }
    let rejected = false;
    updateSnapshot((s) => {
      const all = [...s.tabs, ...(s.libraryTabs || [])];
      const clash = all.some(
        (t) =>
          t.id !== tabId &&
          t.title.trim().toLowerCase() === title.toLowerCase(),
      );
      if (clash) {
        rejected = true;
        return s;
      }
      return {
        ...s,
        tabs: s.tabs.map((t) =>
          t.id === tabId ? withWorkspaceTabTitle(t, title) : t,
        ),
        libraryTabs: (s.libraryTabs || []).map((t) =>
          t.id === tabId ? withWorkspaceTabTitle(t, title) : t,
        ),
      };
    });
    if (rejected) {
      toast("Tab name already used in this project");
      queueMicrotask(() => {
        renameInputRef.current?.focus();
        renameInputRef.current?.select();
      });
      return;
    }
    setRenamingTabId(null);
    setRenameDraft("");
    renamingTabIdRef.current = null;
  }

  /** Blur can race with the tab close (X) click — defer so close can cancel rename first. */
  function onRenameInputBlur() {
    const tabId = renamingTabIdRef.current;
    if (!tabId) return;
    window.setTimeout(() => {
      if (renamingTabIdRef.current === tabId) commitRenameTab();
    }, 0);
  }

  function cancelRenameTab() {
    renamingTabIdRef.current = null;
    setRenamingTabId(null);
    setRenameDraft("");
  }

  function joinTabs(sourceId: string | null, targetId: string) {
    if (!sourceId || sourceId === targetId) {
      clearTabDrag();
      return;
    }
    updateSnapshot((s) => {
      if (findTabSplitPair(s.tabSplits, sourceId)) {
        toast("That tab is already joined");
        return s;
      }
      if (findTabSplitPair(s.tabSplits, targetId)) {
        toast("Target tab is already joined — unsplit it first");
        return s;
      }
      if (!s.tabs.some((t) => t.id === sourceId) || !s.tabs.some((t) => t.id === targetId)) {
        return s;
      }
      const pair: TabSplitPair = {
        id: `split-${sourceId}-${targetId}`,
        leftId: sourceId,
        rightId: targetId,
        ratio: 0.5,
      };
      return {
        ...s,
        tabSplits: [...(s.tabSplits || []), pair],
        activeTabId: sourceId,
      };
    });
    clearTabDrag();
    setViewMode("board-full");
    setUnsplitOfferPairId(null);
    toast("Tabs Joined");
  }

  function reorderStripTabs(fromKey: string, toKey: string, edge: "before" | "after") {
    updateSnapshot((s) => {
      const tabs = reorderTabsByStripKey(
        s.tabs,
        s.tabSplits || [],
        fromKey,
        toKey,
        edge,
      );
      if (tabs === s.tabs) return s;
      return { ...s, tabs };
    });
    clearTabDrag();
  }

  /** Edge zones reorder; center of a lone tab joins. Works for pair chips as units. */
  function onStripItemDragOver(
    e: ReactDragEvent,
    itemKey: string,
    opts?: { joinTabId?: string },
  ) {
    if (!dragStripKey || dragStripKey === itemKey) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const ratio = (e.clientX - rect.left) / Math.max(1, rect.width);
    const edgeZone = 0.28;
    if (ratio < edgeZone) {
      setTabDropIndicator({ key: itemKey, edge: "before" });
      setDropCueTabId(null);
      return;
    }
    if (ratio > 1 - edgeZone) {
      setTabDropIndicator({ key: itemKey, edge: "after" });
      setDropCueTabId(null);
      return;
    }
    // Center: join only when dragging a lone tab onto another lone tab
    const draggingPair = dragStripKey.startsWith("pair:");
    const joinId = opts?.joinTabId;
    if (!draggingPair && joinId && dragStripKey.startsWith("tab:")) {
      setTabDropIndicator(null);
      setDropCueTabId(joinId);
      return;
    }
    // Center of a pair (or non-joinable): snap to nearer edge for reorder
    setDropCueTabId(null);
    setTabDropIndicator({
      key: itemKey,
      edge: ratio < 0.5 ? "before" : "after",
    });
  }

  function onStripItemDrop(
    e: ReactDragEvent,
    itemKey: string,
    opts?: { joinTabId?: string },
  ) {
    e.preventDefault();
    if (!dragStripKey || dragStripKey === itemKey) {
      clearTabDrag();
      return;
    }
    if (tabDropIndicator && tabDropIndicator.key === itemKey) {
      reorderStripTabs(dragStripKey, itemKey, tabDropIndicator.edge);
      return;
    }
    if (
      dropCueTabId &&
      opts?.joinTabId &&
      dropCueTabId === opts.joinTabId &&
      dragStripKey.startsWith("tab:")
    ) {
      joinTabs(dragStripKey.slice(4), opts.joinTabId);
      return;
    }
    clearTabDrag();
  }

  function unsplitPair(pairId: string) {
    updateSnapshot((s) => ({
      ...s,
      tabSplits: (s.tabSplits || []).filter((p) => p.id !== pairId),
    }));
    setUnsplitOfferPairId(null);
    toast("Unsplit");
  }

  function activateTab(tabId: string) {
    const current =
      snapshot.tabs.find((t) => t.id === tabId) ||
      (snapshot.libraryTabs || []).find((t) => t.id === tabId);
    const joined = findTabSplitPair(snapshot.tabSplits, tabId);

    const leaving =
      snapshot.tabs.find((t) => t.id === snapshot.activeTabId) || null;
    if (leaving?.type === "map") {
      mapTabSelectionById.set(leaving.id, [...selectedIds]);
    }

    // Toolbox is floating-only — opening its old docked tab pops it out.
    if (current?.type === "spatial-tools") {
      updateSnapshot((s) => {
        const next = closeDockedPaneTab(s, "spatial-tools");
        const prev = next.panes?.["spatial-tools"];
        const geometry =
          prev?.geometryPlaced && prev.geometry
            ? prev.geometry
            : defaultSpatialToolsGeometry();
        const mapTab = resolveBoardAssetTab(next, {
          mapBlockId: next.activeMapBlockId,
        });
        return {
          ...next,
          activeTabId: mapTab?.id || next.activeTabId,
          panes: {
            ...(next.panes as NonNullable<typeof next.panes>),
            "spatial-tools": {
              ...(prev || {
                placement: "closed" as const,
                geometry,
              }),
              geometry,
              placement: "floating",
            },
          },
        };
      });
      setViewMode((m) => (m === "board-full" ? "split" : m));
      return;
    }

    updateSnapshot((s) => {
      const analysisMapId =
        current?.type === "clean-ai" && isMatchLinkedSheet(current.cleanAi)
          ? mapBlockIdForAnalysisSession(s, current.cleanAi)
          : null;
      const matchLinked =
        current?.type === "clean-ai" && isMatchLinkedSheet(current.cleanAi);
      const rememberedMap =
        current?.type === "map"
          ? (mapTabSelectionById.get(tabId) || []).find((id) =>
              current.mapBlocks.some((m) => m.id === id),
            ) ||
            (s.activeMapBlockId &&
            current.mapBlocks.some((m) => m.id === s.activeMapBlockId)
              ? s.activeMapBlockId
              : null)
          : null;
      return {
        ...s,
        activeTabId: tabId,
        ...(analysisMapId ? { activeMapBlockId: analysisMapId } : {}),
        ...(rememberedMap ? { activeMapBlockId: rememberedMap } : {}),
        ...(analysisMapId || matchLinked
          ? { viewMode: analysisSheetsViewMode(s) }
          : {}),
      };
    });
    if (!current) return;
    // Joined tabs share a 50/50 workspace pane — keep the board column full width.
    if (joined) {
      setViewMode("board-full");
      setFocusSide("board");
      return;
    }
    if (current.type === "map") {
      const hasSaved = mapTabSelectionById.has(tabId);
      const saved = mapTabSelectionById.get(tabId) || [];
      const live = saved.filter(
        (id) =>
          current.mapBlocks.some((m) => m.id === id) ||
          current.otherBlocks.some((b) => b.id === id) ||
          current.layerBlocks.some((b) => b.id === id),
      );
      const fallback =
        !hasSaved &&
        snapshot.activeMapBlockId &&
        current.mapBlocks.some((m) => m.id === snapshot.activeMapBlockId)
          ? snapshot.activeMapBlockId
          : null;
      const pick = live.length ? live : fallback ? [fallback] : [];
      if (pick.length) {
        const nextIds = expandCoupleIds(pick, current);
        setSelectedIds(new Set(nextIds));
        const mapId =
          nextIds.find((id) => current.mapBlocks.some((m) => m.id === id)) ||
          fallback;
        if (mapId) setSelectedBlockId(mapId);
      } else if (hasSaved) {
        setSelectedIds(new Set());
      }
    }
    if (
      current.type === "clean-ai" &&
      isMatchLinkedSheet(current.cleanAi)
    ) {
      const mapId = mapBlockIdForAnalysisSession(snapshot, current.cleanAi);
      const view = analysisSheetsViewMode(snapshot);
      setViewMode(view);
      setSplitLocked50(view === "split");
      setFocusSide("board");
      if (mapId) setSelectedIds(new Set([mapId]));
      return;
    }
    if (current.type === "map" && snapshot.mapTabOpensSplit !== false) {
      setViewMode("split");
      setFocusSide("board");
      // Leave workflow preview county clips — restore live project layers.
      if (Object.keys(workflowPreviewGeo).length) {
        setWorkflowPreviewGeo({});
        setWorkflowPreviewAssetRows({});
        setWorkflowRunState(null);
      }
    } else if (
      current.type === "design" &&
      snapshot.designTabOpensBoardFull !== false
    ) {
      setViewMode("board-full");
    } else if (
      current.type === "research-ai" ||
      current.type === "clean-ai" ||
      current.type === "docs-ai"
    ) {
      setViewMode("board-full");
    }
  }

  function restoreTabFromLibrary(tabId: string) {
    const leaving =
      snapshot.tabs.find((t) => t.id === snapshot.activeTabId) || null;
    if (leaving?.type === "map") {
      mapTabSelectionById.set(leaving.id, [...selectedIds]);
    }
    const lib =
      (snapshot.libraryTabs || []).find((t) => t.id === tabId) ||
      snapshot.tabs.find((t) => t.id === tabId);
    updateSnapshot((s) => {
      const found = (s.libraryTabs || []).find((t) => t.id === tabId);
      if (!found) {
        if (s.tabs.some((t) => t.id === tabId)) {
          const open = s.tabs.find((t) => t.id === tabId);
          const mapId =
            open?.type === "clean-ai"
              ? mapBlockIdForAnalysisSession(s, open.cleanAi)
              : null;
          return {
            ...s,
            activeTabId: tabId,
            ...(mapId ? { activeMapBlockId: mapId } : {}),
          };
        }
        return s;
      }
      const mapId =
        found.type === "clean-ai"
          ? mapBlockIdForAnalysisSession(s, found.cleanAi)
          : null;
      return {
        ...s,
        libraryTabs: (s.libraryTabs || []).filter((t) => t.id !== tabId),
        tabs: [...s.tabs, found],
        activeTabId: tabId,
        ...(mapId ? { activeMapBlockId: mapId } : {}),
      };
    });
    if (lib?.type === "map") {
      if (snapshot.mapTabOpensSplit !== false) {
        setViewMode("split");
        setFocusSide("board");
      }
      const hasSaved = mapTabSelectionById.has(tabId);
      const saved = mapTabSelectionById.get(tabId) || [];
      const live = saved.filter(
        (id) =>
          lib.mapBlocks.some((m) => m.id === id) ||
          lib.otherBlocks.some((b) => b.id === id) ||
          lib.layerBlocks.some((b) => b.id === id),
      );
      const fallback =
        !hasSaved &&
        snapshot.activeMapBlockId &&
        lib.mapBlocks.some((m) => m.id === snapshot.activeMapBlockId)
          ? snapshot.activeMapBlockId
          : null;
      const pick = live.length ? live : fallback ? [fallback] : [];
      if (pick.length) {
        setSelectedIds(new Set(expandCoupleIds(pick, lib)));
      } else if (hasSaved) {
        setSelectedIds(new Set());
      }
    } else if (
      lib?.type === "clean-ai" &&
      isMatchLinkedSheet(lib.cleanAi)
    ) {
      const view = analysisSheetsViewMode(snapshot);
      setViewMode(view);
      setSplitLocked50(view === "split");
      setFocusSide("board");
      const mapId = mapBlockIdForAnalysisSession(snapshot, lib.cleanAi);
      if (mapId) setSelectedIds(new Set([mapId]));
    } else if (
      (lib?.type === "design" && snapshot.designTabOpensBoardFull !== false) ||
      lib?.type === "clean-ai" ||
      lib?.type === "research-ai" ||
      lib?.type === "docs-ai"
    ) {
      setViewMode("board-full");
    }
  }

  function deleteTabPermanently(tabId: string) {
    const fromOpen = snapshot.tabs.find((t) => t.id === tabId);
    const fromLib = (snapshot.libraryTabs || []).find((t) => t.id === tabId);
    const closing = fromOpen || fromLib;
    const inspectId =
      closing?.type === "clean-ai" &&
      closing.cleanAi?.sources?.length === 1 &&
      (!closing.cleanAi.join?.kind || closing.cleanAi.join.kind === "none")
        ? closing.cleanAi.sources[0]?.projectLayerId || ""
        : "";
    const inspectLayer = (project.layers || []).find((l) => l.id === inspectId);
    if (inspectId && isDerivedAnalysisLayer(inspectLayer)) {
      forgetProjectLayer(inspectId);
      toast("Deleted");
      return;
    }
    updateSnapshot((s) => {
      const fromOpen = s.tabs.find((t) => t.id === tabId);
      const fromLib = (s.libraryTabs || []).find((t) => t.id === tabId);
      const closing = fromOpen || fromLib;
      if (!closing) return s;
      if (closing.type === "map") {
        const remainingMaps =
          s.tabs.filter((t) => t.type === "map" && t.id !== tabId).length +
          (s.libraryTabs || []).filter((t) => t.type === "map" && t.id !== tabId)
            .length;
        if (remainingMaps < 1) {
          toast("Cannot delete the last map tab");
          return s;
        }
      }
      const nextTabs = s.tabs.filter((t) => t.id !== tabId);
      const nextLib = (s.libraryTabs || []).filter((t) => t.id !== tabId);
      const tabs = nextTabs.length ? nextTabs : [emptyMapTab()];
      const activeTabId = fallbackActiveTabId(
        tabs,
        tabId,
        s.activeTabId === tabId,
        s.activeTabId,
      );
      const removedIds = new Set([
        ...closing.mapBlocks.map((m) => m.id),
        ...closing.layerBlocks.map((b) => b.id),
        ...closing.otherBlocks.map((b) => b.id),
      ]);
      return applyDesignLibraryFolders({
        ...s,
        tabs,
        libraryTabs: nextLib,
        activeTabId,
        boardRemovedIds: (s.boardRemovedIds || []).filter(
          (id) => !removedIds.has(id),
        ),
        tabSplits: (s.tabSplits || []).filter(
          (p) => p.leftId !== tabId && p.rightId !== tabId,
        ),
      });
    });
    toast("Deleted");
  }

  function restoreBoardBlock(tabId: string, blockId: string) {
    if ((snapshot.boardRemovedIds || []).includes(blockId)) return;
    updateSnapshot((s) => {
      let next: WorkspaceSnapshot = s;
      const inLib = (next.libraryTabs || []).find((t) => t.id === tabId);
      if (inLib) {
        next = {
          ...next,
          libraryTabs: (next.libraryTabs || []).filter((t) => t.id !== tabId),
          tabs: [...next.tabs, inLib],
          activeTabId: tabId,
        };
      } else if (next.tabs.some((t) => t.id === tabId)) {
        next = { ...next, activeTabId: tabId };
      }
      return next;
    });
    setSelectedLayerId(blockId);
    setSelectedIds(new Set([blockId]));
    setViewMode((vm) => (vm === "map-full" ? "split" : vm));
  }

  function deleteBlockPermanently(tabId: string, blockId: string) {
    const owner = [...snapshot.tabs, ...(snapshot.libraryTabs || [])].find(
      (tab) => tab.id === tabId,
    );
    const mapBlock = owner?.mapBlocks.find((block) => block.id === blockId);
    if (mapBlock) {
      const visible = (owner?.mapBlocks || []).filter((block) =>
        isBoardBlockVisible(snapshot, block.id),
      );
      if (visible.length <= 1 && visible.some((block) => block.id === blockId)) {
        toast("Cannot delete the last map on this tab");
        return;
      }
      const layerIds = new Set<string>();
      for (const entry of stackFromMap(mapBlock)) {
        if (entry.projectLayerId) layerIds.add(entry.projectLayerId);
      }
      if (mapBlock.analysisPanel?.resultLayerId) {
        layerIds.add(mapBlock.analysisPanel.resultLayerId);
      }
      updateSnapshot((s) => deleteMapBlockFromSnapshot(s, blockId));
      const drop = [...layerIds].filter(Boolean);
      if (drop.length) deleteProjectLayersFromServer(drop);
      toast("Deleted");
      return;
    }
    const layerBlock = owner?.layerBlocks.find((block) => block.id === blockId);
    const layerId = layerBlock?.projectLayerId || layerBlock?.derivedLayerId || "";
    if (layerId) {
      forgetProjectLayer(layerId);
      toast("Deleted");
      return;
    }
    const other = owner?.otherBlocks.find((block) => block.id === blockId);
    if (other?.type === "analysis-results") {
      const resultId = other.matchedLayerId || "";
      updateSnapshot((s) => {
        const base = resultId ? forgetProjectLayerInSnapshot(s, resultId) : s;
        const drop = (tab: (typeof s.tabs)[number]) =>
          tab.id !== tabId
            ? tab
            : {
                ...tab,
                otherBlocks: tab.otherBlocks.filter((block) => block.id !== blockId),
              };
        return {
          ...base,
          tabs: base.tabs.map(drop),
          libraryTabs: (base.libraryTabs || []).map(drop),
          boardRemovedIds: (base.boardRemovedIds || []).filter((id) => id !== blockId),
        };
      });
      if (resultId) deleteProjectLayersFromServer([resultId]);
      toast("Deleted");
      return;
    }
    if (
      other &&
      "projectLayerId" in other &&
      other.projectLayerId &&
      isDerivedAnalysisLayer(
        (project.layers || []).find((layer) => layer.id === other.projectLayerId),
      )
    ) {
      forgetProjectLayer(other.projectLayerId);
      toast("Deleted");
      return;
    }
    updateSnapshot((s) => {
      const patchTab = (t: (typeof s.tabs)[0]) => {
        if (t.id !== tabId) return t;
        return {
          ...t,
          mapBlocks: t.mapBlocks.filter((m) => m.id !== blockId),
          layerBlocks: t.layerBlocks.filter((b) => b.id !== blockId),
          otherBlocks: t.otherBlocks.filter((b) => b.id !== blockId),
        };
      };
      return {
        ...s,
        tabs: s.tabs.map(patchTab),
        libraryTabs: (s.libraryTabs || []).map(patchTab),
        boardRemovedIds: (s.boardRemovedIds || []).filter((id) => id !== blockId),
      };
    });
    toast("Deleted");
  }

  function duplicateSelectedBlocks() {
    const idsNow = expandCoupleIds([...selectedIds], boardOwnerTab);
    if (idsNow.length === 0) return;
    setBoardCtxMenu(null);
    let created: string[] = [];
    updateSnapshot((s) => {
      const tabId = boardOwnerTab.id;
      const t = s.tabs.find((x) => x.id === tabId);
      if (!t) return s;
      const ids = new Set(expandCoupleIds(idsNow, t));
      const mapIdMap = new Map<string, string>();
      const newMaps: MapBlock[] = [];
      const titles = [...projectMapBlockTitles(s)];
      for (const src of t.mapBlocks) {
        if (!ids.has(src.id)) continue;
        const srcStack = stackFromMap(src).map((e) => ({ ...e }));
        const copyTitle = uniqueMapBlockTitle(`${src.title} copy`, titles);
        titles.push(copyTitle);
        const copy: MapBlock = {
          ...createMapBlock(t.mapBlocks.length + newMaps.length, copyTitle),
          stack: srcStack,
          overlayLayerIds: srcStack.map((e) => e.projectLayerId),
          basemap: src.basemap || "positron",
          layerStyles: cloneLayerStylesBag(src.layerStyles || {}) || {},
          blockOpacity: src.blockOpacity ? { ...src.blockOpacity } : {},
          pointSizePreset: normalizeMapPointSizePreset(src.pointSizePreset),
          x: src.x + 40,
          y: src.y + 40,
          w: src.w,
          h: src.h,
        };
        mapIdMap.set(src.id, copy.id);
        newMaps.push(copy);
      }
      const newLayers: LayerBlock[] = [];
      for (const src of t.layerBlocks) {
        if (!ids.has(src.id)) continue;
        newLayers.push({
          ...src,
          id: `lb-${Math.random().toString(36).slice(2, 8)}`,
          title: `${src.title} copy`,
          x: src.x + 28,
          y: src.y + 28,
          boardCopy: true,
          showOnMap: false,
        });
      }
      const prefix = (type: PlaceholderBlock["type"]) =>
        type === "table"
          ? "tb"
          : type === "chart"
            ? "cb"
            : type === "note"
              ? "nb"
              : type === "figure"
                ? "fb"
                : "ar";
      const newOthers: PlaceholderBlock[] = [];
      for (const src of t.otherBlocks) {
        if (!ids.has(src.id)) continue;
        const mappedMap =
          src.type === "analysis-results" && src.mapBlockId
            ? mapIdMap.get(src.mapBlockId)
            : undefined;
        const copyId = `${prefix(src.type)}-${Math.random().toString(36).slice(2, 9)}`;
        if (src.type === "note") {
          newOthers.push({
            ...src,
            id: copyId,
            x: src.x + 40,
            y: src.y + 40,
          });
        } else if (src.type === "analysis-results") {
          newOthers.push({
            ...src,
            id: copyId,
            x: src.x + 40,
            y: src.y + 40,
            title: `${src.title} copy`,
            mapBlockId: mappedMap ?? src.mapBlockId,
          });
        } else {
          newOthers.push({
            ...src,
            id: copyId,
            x: src.x + 40,
            y: src.y + 40,
            title: `${src.title} copy`,
          });
        }
      }
      created = [
        ...newMaps.map((m) => m.id),
        ...newLayers.map((l) => l.id),
        ...newOthers.map((o) => o.id),
      ];
      if (!created.length) return s;
      return {
        ...s,
        activeMapBlockId: newMaps[0]?.id || s.activeMapBlockId,
        tabs: s.tabs.map((tab) =>
          tab.id === tabId
            ? {
                ...tab,
                mapBlocks: [...tab.mapBlocks, ...newMaps],
                layerBlocks: [...tab.layerBlocks, ...newLayers],
                otherBlocks: [...tab.otherBlocks, ...newOthers],
              }
            : tab,
        ),
      };
    });
    if (created.length) {
      setSelectedIds(new Set(created));
      toast("Duplicated selected");
    }
  }

  function deleteSelectedBlocks() {
    const idsNow = expandCoupleIds([...selectedIds], boardOwnerTab);
    if (idsNow.length === 0) return;
    setBoardCtxMenu(null);
    let keptLastMap = false;
    let deleted = 0;
    let droppedLayerIds: string[] = [];
    updateSnapshot((s) => {
      const tabId = boardOwnerTab.id;
      const t = s.tabs.find((x) => x.id === tabId);
      if (!t) return s;
      const ids = new Set(expandCoupleIds(idsNow, t));
      const visibleMaps = t.mapBlocks.filter((m) =>
        isBoardBlockVisible(s, m.id),
      );
      const deletingMaps = visibleMaps.filter((m) => ids.has(m.id));
      if (deletingMaps.length >= visibleMaps.length && visibleMaps.length > 0) {
        const keep = visibleMaps[visibleMaps.length - 1]!;
        ids.delete(keep.id);
        for (const o of t.otherBlocks) {
          if (o.type === "analysis-results" && o.mapBlockId === keep.id) {
            ids.delete(o.id);
          }
        }
        keptLastMap = true;
      }
      deleted = ids.size;
      if (!deleted) return s;
      const doomed = new Set<string>();
      for (const map of t.mapBlocks) {
        if (!ids.has(map.id)) continue;
        for (const entry of stackFromMap(map)) {
          if (entry.projectLayerId) doomed.add(entry.projectLayerId);
        }
        if (map.analysisPanel?.resultLayerId) {
          doomed.add(map.analysisPanel.resultLayerId);
        }
      }
      for (const block of t.layerBlocks) {
        if (!ids.has(block.id)) continue;
        const lid = block.projectLayerId || block.derivedLayerId || "";
        if (lid) doomed.add(lid);
      }
      droppedLayerIds = [...doomed];
      let next = s;
      for (const map of t.mapBlocks) {
        if (ids.has(map.id)) next = deleteMapBlockFromSnapshot(next, map.id);
      }
      for (const lid of doomed) {
        next = forgetProjectLayerInSnapshot(next, lid);
      }
      const patchTab = (tab: (typeof next.tabs)[0]) => {
        if (tab.id !== tabId) return tab;
        return {
          ...tab,
          otherBlocks: tab.otherBlocks.filter((block) => !ids.has(block.id)),
          layerBlocks: tab.layerBlocks.filter((block) => !ids.has(block.id)),
        };
      };
      return {
        ...next,
        tabs: next.tabs.map(patchTab),
        libraryTabs: (next.libraryTabs || []).map(patchTab),
        boardRemovedIds: (next.boardRemovedIds || []).filter((id) => !ids.has(id)),
      };
    });
    setSelectedIds(new Set());
    setSelectedLayerId(null);
    setSelectedBlockId(null);
    deleteProjectLayersFromServer(droppedLayerIds);
    if (keptLastMap) toast("Cannot delete the last map on this tab");
    else if (deleted) toast("Deleted");
  }

  function deleteMapStackLayerPermanently(
    _tabId: string,
    _mapId: string,
    projectLayerId: string,
  ) {
    forgetProjectLayer(projectLayerId);
    toast("Layer deleted");
  }

  const studyGeom =
    (project.study_area_display as Record<string, unknown> | null) ||
    (project.study_area as Record<string, unknown> | null);
  const tileWarmKey = (project.layers || [])
    .filter((layer) => layer.display_mode === "tiles")
    .map((layer) => `${layer.id}:${layer.feature_count || 0}:${layer.geometry_kind || ""}`)
    .sort()
    .join("|");
  useEffect(() => {
    if (!tileWarmKey) return;
    const studyBox = boundsFromGeoJson(studyGeom);
    const bounds = studyBox
      ? {
          west: studyBox[0],
          south: studyBox[1],
          east: studyBox[2],
          north: studyBox[3],
        }
      : boundsFromExtents((project.layers || []).map((layer) => layer.extent));
    if (!bounds) return;
    const layers = (project.layers || [])
      .filter((layer) => layer.display_mode === "tiles")
      .sort((a, b) => (b.feature_count || 0) - (a.feature_count || 0));
    const urls = interleaveTileUrls(
      layers.map((layer) =>
        sampleCoverageTiles(
          vectorLayerTileTemplate(project.id, layer.id),
          bounds,
          layer.geometry_kind,
          0.2,
        ),
      ),
    );
    if (!urls.length) return;
    const ac = new AbortController();
    const timer = window.setTimeout(() => {
      void warmSimplifiedTiles(urls, ac.signal, 2);
    }, 0);
    return () => {
      window.clearTimeout(timer);
      ac.abort();
    };
  }, [project.id, project.layers, studyGeom, tileWarmKey]);
  const workflowsUnavailable = isDrawnBoundaryType(project.boundary_type);
  const workflowsUnavailableReason = workflowsUnavailable
    ? `${drawnBoundaryReasonLabel(project.boundary_type)} doesn't support Workflow.`
    : "";

  const useFieldAlias = snapshot.useFieldAlias !== false;
  const fieldAliasesByLayer = collectFieldAliasesByLayer(project.layers);
  const actingSymbologyLayerId = actingSymbologyIdForOpenMap();
  const symbologyFieldAliases = actingSymbologyLayerId
    ? fieldAliasesByLayer[actingSymbologyLayerId] || null
    : null;

  const mapLegendEntries = useMemo(() => {
    const styles = resolveMapLayerStyles(mapCard, snapshot.mapUi);
    const stack = stackFromMap(mapCard);
    const entries: import("@/lib/map-legend").MapLegendEntry[] = [];
    for (const entry of stack) {
      if (entry.visible === false) continue;
      const pl = (project.layers || []).find(
        (l) => l.id === entry.projectLayerId,
      );
      if (pl && isRasterProjectLayer(pl)) {
        const rasterLegend = buildRasterMapLegendEntry({
          layerId: entry.projectLayerId,
          layerTitle:
            entry.title || pl.display_title || entry.projectLayerId || "Layer",
          lineage: pl.lineage as Record<string, unknown> | undefined,
        });
        if (rasterLegend) {
          entries.push(rasterLegend);
          continue;
        }
      }
      const st = styles[entry.projectLayerId];
      const mode = st?.renderMode || st?.mode;
      if (
        mode !== "graduated" &&
        mode !== "categorical" &&
        mode !== "bivariate" &&
        st?.graduated?.legendHidden !== false
      ) {
        continue;
      }
      const built = buildMapLegendEntry({
        layerId: entry.projectLayerId,
        layerTitle:
          entry.title || pl?.display_title || entry.projectLayerId || "Layer",
        style: st,
        features: geojsonByLayer[entry.projectLayerId]?.features || [],
        fieldAliases: fieldAliasesByLayer[entry.projectLayerId],
        useFieldAlias,
      });
      if (built) entries.push(built);
    }
    return entries;
  }, [
    mapCard.id,
    mapCard.stack,
    mapCard.layerStyles,
    snapshot.mapUi,
    project.layers,
    geojsonByLayer,
    fieldAliasesByLayer,
    useFieldAlias,
  ]);

  const visibleMapLegends = mapLegendEntries;

  const activeMapLegend =
    visibleMapLegends[
      Math.min(
        Math.max(0, mapLegendIndex),
        Math.max(0, visibleMapLegends.length - 1),
      )
    ] || null;

  useEffect(() => {
    if (mapLegendIndex >= visibleMapLegends.length) {
      const id = window.setTimeout(
        () => setMapLegendIndex(Math.max(0, visibleMapLegends.length - 1)),
        0,
      );
      return () => window.clearTimeout(id);
    }
  }, [mapLegendIndex, visibleMapLegends.length]);

  const mapLegendPager =
    visibleMapLegends.length > 1 && activeMapLegend
      ? {
          index: Math.min(mapLegendIndex, visibleMapLegends.length - 1),
          total: visibleMapLegends.length,
          layerTitle: activeMapLegend.layerTitle,
          onPrev: () =>
            setMapLegendIndex(
              (i) =>
                (i - 1 + visibleMapLegends.length) % visibleMapLegends.length,
            ),
          onNext: () =>
            setMapLegendIndex((i) => (i + 1) % visibleMapLegends.length),
        }
      : null;

  const activePreviewInstance =
    workflowPreviewSession?.activeRowId
      ? workflowPreviewSession.instances[workflowPreviewSession.activeRowId]
      : null;
  const previewDesignDoc =
    activePreviewInstance
      ? effectiveLayoutDoc(activePreviewInstance)
      : null;
  const previewEmbedMaps =
    activePreviewInstance?.mapTabSnapshot?.mapBlocks ||
    workflowPreviewSession?.recipe?.mapTab?.mapBlocks ||
    snapshot.tabs.flatMap((t) => t.mapBlocks);
  const wfTemplateAreaKey =
    workflowPreviewSession?.recipe?.templateStudyAreaKey ??
    (snapshot.workflows || []).find((w) => w.id === snapshot.activeWorkflowId)
      ?.scope.studyAreas.find((s) => s.kind === "project")?.key ??
    null;
  /** Template row keeps Q-adjusted camera; every other row always fitBounds. */
  const isTemplatePreview = Boolean(
    activePreviewInstance &&
      wfTemplateAreaKey &&
      activePreviewInstance.studyAreaKey === wfTemplateAreaKey,
  );
  const workflowMapAutoFit = Boolean(
    activePreviewInstance && !isTemplatePreview,
  );
  const workflowExportCapturing =
    workflowPreviewSession?.phase === "exporting";
  const activeWorkflowDef = (snapshot.workflows || []).find(
    (w) => w.id === snapshot.activeWorkflowId,
  );
  const automationTabId = activeWorkflowDef?.template.designTabId || null;
  const workflowUiLocked =
    workflowBusy ||
    workflowExportCapturing;

  /** Generated Presentation slides carry frozen row geo/rows after Expand into deck. */
  const generatedSlidePayload = useMemo(() => {
    if (activePreviewInstance || workflowRunState) return null;
    const designTab = snapshot.tabs.find((t) => t.id === snapshot.activeTabId);
    const doc = designTab?.design;
    if (!doc || doc.format !== "presentation") return null;
    const slide = activeDesignSlide(doc);
    return slide?.generatedFromWorkflow || null;
  }, [
    activePreviewInstance,
    workflowRunState,
    snapshot.tabs,
    snapshot.activeTabId,
  ]);

  /** Preview session owns overlays — never fall back to live workspace map. */
  const previewOverlays = activePreviewInstance
    ? activePreviewInstance.overlays
    : workflowRunState?.overlays ??
      generatedSlidePayload?.overlays ??
      designOverlays;
  const previewStudyArea = activePreviewInstance
    ? (activePreviewInstance.studyAreaGeoJSON as Record<string, unknown> | null)
    : workflowRunState?.studyArea
      ? (workflowRunState.studyArea as Record<string, unknown> | null)
      : generatedSlidePayload?.studyAreaGeoJSON
        ? (generatedSlidePayload.studyAreaGeoJSON as Record<
            string,
            unknown
          > | null)
        : (studyGeom as Record<string, unknown> | null);
  const previewCaptureKey =
    activePreviewInstance?.rowId ??
    workflowRunState?.rowId ??
    generatedSlidePayload?.rowId ??
    null;
  const previewAssetRowsForTab = activePreviewInstance
    ? activePreviewInstance.assetRowsByBlockId
    : generatedSlidePayload?.assetRowsByBlockId
      ? generatedSlidePayload.assetRowsByBlockId
      : workflowPreviewAssetRows;

  useLayoutEffect(() => {
    const pending = workflowCaptureCommitRef.current;
    if (pending && pending.id === workflowRunState?.requestId) {
      workflowCaptureCommitRef.current = null;
      pending.resolve();
    }
  }, [workflowRunState]);

  async function stageWorkflowCapture(
    payload: Omit<WorkflowRunStatePayload, "requestId">,
  ): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      const requestId = ++workflowCaptureRequestRef.current;
      const timer = window.setTimeout(() => {
        workflowCaptureCommitRef.current = null;
        reject(
          new Error(
            "Workflow capture render commit timed out after 3000ms",
          ),
        );
      }, 3_000);
      workflowCaptureCommitRef.current = {
        id: requestId,
        resolve: () => {
          window.clearTimeout(timer);
          resolve();
        },
      };
      setWorkflowRunState({ ...payload, requestId });
    });
  }

  function getWorkflowExportCanvas(): HTMLElement | null {
    return designCaptureRef.current?.querySelector(
      "[data-design-export-canvas]",
    ) as HTMLElement | null;
  }

  async function applyWorkflowPreviewRow(rowId: string) {
    let inst = workflowPreviewSession?.instances[rowId] ?? null;
    setWorkflowPreviewSession((s) => {
      if (!s) return s;
      inst = s.instances[rowId] || inst;
      return inst ? { ...s, activeRowId: rowId } : s;
    });
    if (!inst) return;
    const layoutDoc = effectiveLayoutDoc(inst);
    setWorkflowPreviewGeo(inst.geoByLayerId);
    setWorkflowPreviewAssetRows(inst.assetRowsByBlockId);
    setWorkflowRunState({
      rowId: inst.rowId,
      layoutDoc,
      overlays: inst.overlays,
      studyArea: inst.studyAreaGeoJSON,
      requestId: workflowCaptureRequestRef.current,
    });
    await stageWorkflowCapture({
      rowId: inst.rowId,
      layoutDoc,
      overlays: inst.overlays,
      studyArea: inst.studyAreaGeoJSON,
    });
  }

  useEffect(() => {
    if (!Object.keys(workflowPreviewGeo).length) return;
    const id = window.setTimeout(() => {
      setGeojsonByLayer(workflowPreviewGeo);
      setOverlayStatus((prev) => {
        const next = { ...prev };
        for (const id of Object.keys(workflowPreviewGeo)) {
          const n = workflowPreviewGeo[id]?.features?.length || 0;
          next[id] = n > 0 ? "ready" : "empty";
        }
        return next;
      });
    }, 0);
    return () => window.clearTimeout(id);
  }, [workflowPreviewGeo]);

  useEffect(() => {
    if (activePreviewInstance || !generatedSlidePayload?.geoByLayerId) return;
    const geo = generatedSlidePayload.geoByLayerId;
    const keys = Object.keys(geo);
    if (!keys.length) return;
    const id = window.setTimeout(() => {
      setGeojsonByLayer((prev) => {
        const next = { ...prev };
        for (const layerId of keys) {
          const fc = geo[layerId];
          if (fc) next[layerId] = fc;
        }
        return next;
      });
    }, 0);
    return () => window.clearTimeout(id);
  }, [generatedSlidePayload, activePreviewInstance]);

  // Keep Match Within Distance result layers painted to the Venn palette
  // (fixes older teal/green styles still stored on the map card).
  const matchPaletteRepairedRef = useRef(new Set<string>());
  useEffect(() => {
    const blocks: AnalysisResultsBlock[] = [];
    for (const t of snapshot.tabs) {
      for (const b of t.otherBlocks) {
        if (b.type === "analysis-results") {
          blocks.push(b as AnalysisResultsBlock);
        }
      }
    }
    if (!blocks.length) return;

    const id = window.setTimeout(() => {
      updateSnapshot((s) => {
        let next = s;
        let changed = false;
        for (const block of blocks) {
          const mapId = block.mapBlockId;
          if (
            !mapId ||
            !block.matchedLayerId ||
            !block.onlyALayerId ||
            !block.onlyBLayerId
          ) {
            continue;
          }
          const repairKey = `${block.id}:${mapId}`;
          if (matchPaletteRepairedRef.current.has(repairKey)) continue;
          let map: MapBlock | null = null;
          for (const t of next.tabs) {
            const hit = t.mapBlocks.find((m) => m.id === mapId);
            if (hit) {
              map = hit;
              break;
            }
          }
          if (!map) continue;
          const styles = map.layerStyles || {};
          const fillOf = (layerId: string) =>
            (styles[layerId]?.simple?.fillColor || "").toLowerCase();
          // Colors only — matchAnalysisLayerStyle does not set radiusByZoom, so
          // requiring it re-applied styles every snapshot and never left Unsaved.
          if (
            fillOf(block.onlyALayerId) ===
              MATCH_ANALYSIS_COLORS.onlyA.fill.toLowerCase() &&
            fillOf(block.onlyBLayerId) ===
              MATCH_ANALYSIS_COLORS.onlyB.fill.toLowerCase() &&
            fillOf(block.matchedLayerId) ===
              MATCH_ANALYSIS_COLORS.matched.fill.toLowerCase()
          ) {
            matchPaletteRepairedRef.current.add(repairKey);
            continue;
          }
          next = applyMatchAnalysisMapStyles(next, mapId, {
            matchedLayerId: block.matchedLayerId,
            onlyALayerId: block.onlyALayerId,
            onlyBLayerId: block.onlyBLayerId,
          });
          matchPaletteRepairedRef.current.add(repairKey);
          changed = true;
        }
        return changed ? next : s;
      }, { history: false });
    }, 0);
    return () => window.clearTimeout(id);
  }, [snapshot.tabs, updateSnapshot]);

  const showMap = viewMode !== "board-full";
  const showBoard = viewMode !== "map-full";
  // The board paints its own notice above the ribbon. The column notice is
  // only for a sheet, design, docs, or research surface, where that board is gone.
  const boardNoticeVisible =
    !(joinedPair && joinLeftTab && joinRightTab && !joinedHasMap) &&
    !designSurfaceFront &&
    !sheetsSurfaceFront &&
    !(
      !joinedHasMap &&
      ((tab.type === "upload" && Boolean(tab.uploadFileId)) ||
        (tab.type === "docs-ai" && Boolean(tab.docsAi)) ||
        tab.type === "research-ai")
    );
  /** Map-column popups (Quick Analysis, Symbology, …) only on the Map tab. */
  const mapOverlaysVisible =
    tab.type === "map" && showMap && !multiMapSelection;
  const toolsEnabled =
    mapOverlaysVisible ||
    (tab.type === "clean-ai" &&
      snapshot.panes?.["spatial-tools"]?.placement === "floating");

  // Feature inspect is map-scoped — dismiss when switching tabs or leaving the map column.
  const featureInspectTabRef = useRef(snapshot.activeTabId);
  const featureInspectShowMapRef = useRef(showMap);
  useEffect(() => {
    const tabChanged = featureInspectTabRef.current !== snapshot.activeTabId;
    const leftMap = featureInspectShowMapRef.current && !showMap;
    featureInspectTabRef.current = snapshot.activeTabId;
    featureInspectShowMapRef.current = showMap;
    if ((tabChanged || leftMap) && featureInspect.open) {
      closeFeatureInspect();
    }
  }, [snapshot.activeTabId, showMap, featureInspect.open, closeFeatureInspect]);

  // Map-tab popovers should not sit on Storymap / Dataset AI / Research AI.
  useEffect(() => {
    if (mapOverlaysVisible) return;
    const id = window.setTimeout(() => {
      setAddLayerOpen(false);
      setAddToExistingMap(false);
      setLayerMenuId(null);
      setMapMenuOpenId(null);
      setBasemapOpenId(null);
      setOtherMenuId(null);
      setStackMenuId(null);
      setSourceInspect(null);
    }, 0);
    return () => window.clearTimeout(id);
  }, [mapOverlaysVisible]);

  useEffect(() => {
    if (tab.type === "attribute-table") return;
    const id = window.setTimeout(() => setAttrTableDetail(null), 0);
    return () => window.clearTimeout(id);
  }, [tab.type]);

  // If the user hides the underlying layer (point/line/polygon), dismiss the popout too.
  useEffect(() => {
    if (!featureInspect.open) return;
    const projectLayerId = featureInspect.projectLayerId;
    if (!projectLayerId) return;

    const stillVisible = overlays.some(
      (o) => o.projectLayerId === projectLayerId && o.visible !== false,
    );
    if (!stillVisible) {
      const id = window.setTimeout(() => closeFeatureInspect(), 0);
      return () => window.clearTimeout(id);
    }
  }, [
    featureInspect.open,
    featureInspect.projectLayerId,
    overlays,
    closeFeatureInspect,
  ]);

  const attrDetailMapRef = useRef<string | null>(null);
  useEffect(() => {
    if (!attrTableDetail) {
      attrDetailMapRef.current = null;
      return;
    }
    if (attrDetailMapRef.current == null) {
      attrDetailMapRef.current = snapshot.activeMapBlockId ?? null;
    }
    const projectLayerId = attrTableDetail.projectLayerId;
    const layerVisible =
      !projectLayerId ||
      overlays.some(
        (o) => o.projectLayerId === projectLayerId && o.visible !== false,
      );
    const leftMap = attrDetailMapRef.current !== snapshot.activeMapBlockId;
    // A click just opened this card. Don't dismiss it while the fields are loading.
    if (attrDetailLoading) return;
    if (layerVisible && !leftMap) return;
    const id = window.setTimeout(() => {
      viewportIdentifySeq.current += 1;
      setAttrDetailLoading(false);
      setAttrTableDetail(null);
      updateSnapshot(
        (s) => ({
          ...s,
          mapUi: {
            ...(s.mapUi || {
              layerStyles: {},
              highlightedFeatureIndicesByLayer: {},
            }),
            highlightedFeatureIndicesByLayer: {},
          },
        }),
        { history: false },
      );
    }, 0);
    return () => window.clearTimeout(id);
  }, [
    attrTableDetail,
    attrDetailLoading,
    overlays,
    snapshot.activeMapBlockId,
    updateSnapshot,
  ]);

  /** Workspace is the smaller ~⅓ pane — collapse chrome to icons. */
  const compactChrome = showMap && showBoard && mapPct > 50;
  const chromeDensity = snapshot.chromeDensity === "standard" ? "standard" : "compact";
  const chromeStd = chromeDensity === "standard";

  // Always three tracks so split ↔ map-full interpolates (65% → 100%).
  // A single `1fr` track cannot animate from `65% 1px 1fr` and leaves the map at split width.
  const gridCols = `${mapPct}% 1px minmax(0, 1fr)`;
  const prevGridColsRef = useRef<string | null>(null);

  useLayoutEffect(() => {
    const el = workspaceGridRef.current;
    if (!el) return;
    if (prevGridColsRef.current === null) {
      prevGridColsRef.current = gridCols;
      return;
    }
    if (prevGridColsRef.current === gridCols) return;
    prevGridColsRef.current = gridCols;
    el.setAttribute("data-workspace-split-motion", "");
    const id = window.setTimeout(() => {
      el.removeAttribute("data-workspace-split-motion");
    }, 380);
    return () => window.clearTimeout(id);
  }, [gridCols]);

  return (
    <ProjectFormatProvider
      value={{
        measurementSystem:
          snapshot.measurementSystem === "metric" ? "metric" : "imperial",
        numberDateFormat:
          snapshot.numberDateFormat === "eu" || snapshot.numberDateFormat === "iso"
            ? snapshot.numberDateFormat
            : "us",
        coordinateDisplay:
          snapshot.coordinateDisplay === "dms" ? "dms" : "decimal",
      }}
    >
    <div
      ref={workspaceGridRef}
      className="relative grid h-dvh max-h-dvh overflow-hidden bg-[#eef0f3] text-zinc-900 [transition:grid-template-columns_320ms_cubic-bezier(0.22,1,0.36,1)]"
      style={{ gridTemplateColumns: gridCols }}
    >
      {persistBlocked ? (
        <div className="pointer-events-none absolute inset-x-0 top-0 z-[300] flex flex-wrap items-center justify-between gap-2 border-b border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-950 shadow-sm">
          <p className="min-w-0 flex-1">
            Autosave is paused. Reload if a fuller board failed to load; if
            this board is correct, choose Continue to keep editing.
          </p>
          <div className="pointer-events-auto flex shrink-0 gap-2">
            <button
              type="button"
              className="rounded border border-amber-300 bg-white px-2 py-1 font-medium hover:bg-amber-100"
              onClick={() => window.location.reload()}
            >
              Reload
            </button>
            <button
              type="button"
              className="rounded border border-amber-800 bg-amber-900 px-2 py-1 font-medium text-amber-50 hover:bg-amber-800"
              onClick={() => {
                setPersistBlocked(false);
                toast("Autosave enabled — edits will save to this board");
              }}
            >
              Continue with empty board
            </button>
          </div>
        </div>
      ) : null}
      {/* Map column — full vertical height. Stays mounted at 0% in board-full so the split can collapse left instead of snapping. */}
      {viewMode !== "map-full" || showMap ? (
        <div
          className={`relative min-h-0 min-w-0 overflow-hidden ${
            mapPct <= 0 ? "pointer-events-none" : ""
          }`}
          onPointerEnter={() => setMapPointerInside(true)}
          onPointerLeave={() => setMapPointerInside(false)}
          onPointerDown={() => {
            if (mapPct <= 0) return;
            const shrinkBoard =
              viewMode === "split" &&
              !splitLocked50 &&
              !sheetMapFocus &&
              focusSide !== "map";
            setFocusSide("map");
            if (shrinkBoard) frameSelectedMapInBoardColumn();
          }}
        >
          {multiMapSelection ? (
            <div className="flex h-full min-h-0 items-center justify-center px-8 text-center text-[12px] leading-snug text-zinc-500">
              Select one map to view it
            </div>
          ) : (
            <>
          {attrTableDetail ? (
            <MapFeatureDetailPane
              open
              collapsed={attrTableDetailCollapsed}
              onToggleCollapsed={() =>
                setAttrTableDetailCollapsed((c) => !c)
              }
              selection={attrTableDetail}
              fieldAliases={
                attrTableDetail.projectLayerId
                  ? fieldAliasesByLayer[attrTableDetail.projectLayerId] ||
                    null
                  : null
              }
              cardTemplate={
                attrTableDetail.projectLayerId
                  ? (project.layers || []).find(
                      (layer) => layer.id === attrTableDetail.projectLayerId,
                    )?.card_template
                  : null
              }
              useFieldAlias={useFieldAlias}
              attributesLoading={attrDetailLoading}
              onClose={() => {
                viewportIdentifySeq.current += 1;
                setAttrDetailLoading(false);
                clearLocatePaint();
                mapApiRef.current?.highlightFeature(null);
                setAttrTableDetail(null);
                updateSnapshot(
                  (s) => ({
                    ...s,
                    mapUi: {
                      ...(s.mapUi || {
                        layerStyles: {},
                        highlightedFeatureIndicesByLayer: {},
                      }),
                      highlightedFeatureIndicesByLayer: {},
                    },
                  }),
                  { history: false },
                );
              }}
              narrowMap={mapPct <= 40}
            />
          ) : null}
          <WorkspaceMapView
            ref={mapApiRef}
            suspended={mapSuspended}
            studyArea={studyGeom}
            studyAreaStyle={
              snapshot.mapUi?.layerStyles?.[STUDY_AREA_LAYER_ID] || null
            }
            camera={snapshot.mapCamera}
            overlays={[
                    ...overlays,
                    ...(sheetPreviewOverlay ? [sheetPreviewOverlay] : []),
                    ...(sheetMapFocus && !sheetPreviewOverlay
                      ? buildSheetRowFocusOverlay(sheetMapFocus)
                      : []),
                  ]}
            basemap={mapCard.basemap || "positron"}
            basemapId={mapCard.basemap || "positron"}
            onBasemapChange={(id) => setBasemap(id, mapCard.id)}
            pointSizePreset={mapPointSizePresetFromStyles(
              resolveMapLayerStyles(mapCard, snapshot.mapUi),
              normalizeMapPointSizePreset(mapCard.pointSizePreset),
            )}
            onPointSizeChange={(preset) =>
              setMapPointSize(preset, mapCard.id)
            }
            cameraPaddingTop={
              (attrTableDetail && !attrTableDetailCollapsed) ||
              (!attrTableDetail && featureInspect.open)
                ? 148
                : attrTableDetail
                  ? 56
                  : 0
            }
            detailClearanceRem={
              attrTableDetail
                ? attrTableDetailCollapsed
                  ? 12
                  : mapPct <= 42
                    ? 14.5
                    : 18.75
                : featureInspect.open
                  ? 16
                  : 0
            }
            fitToken={fitToken}
            fitMode={fitMode}
            applyCameraToken={applyCameraToken}
            showMapLabels={snapshot.mapUi?.showMapLabels !== false}
            hideOutsideStudyArea={
              typeof mapCard.hideOutsideStudyArea === "boolean"
                ? mapCard.hideOutsideStudyArea
                : Boolean(snapshot.mapUi?.hideOutsideStudyArea)
            }
            showStudyAreaBoundary={
              snapshot.mapUi?.showStudyAreaBoundary !== false
            }
            zoomOnFeatureClick={
              sheetPreviewOverlay
                ? false
                : snapshot.zoomOnFeatureClick !== false
            }            featureClickZoomNudge={
              snapshot.featureClickZoomNudge === 0.5 ||
              snapshot.featureClickZoomNudge === 1 ||
              snapshot.featureClickZoomNudge === 1.5 ||
              snapshot.featureClickZoomNudge === 2.5 ||
              snapshot.featureClickZoomNudge === 4
                ? snapshot.featureClickZoomNudge
                : 1.5
            }
            legendAvailable={visibleMapLegends.length > 0}
            legendVisible={mapLegendUiVisible && visibleMapLegends.length > 0}
            onToggleLegend={() => setMapLegendUiVisible((v) => !v)}
            preferCarto={mapUsesCarto(mapCard)}
            projectId={project.id}
            onVectorDetailLoading={(ids) => {
              setDetailLoadingIds((prev) => {
                if (
                  prev.length === ids.length &&
                  prev.every((id, index) => id === ids[index])
                ) {
                  return prev;
                }
                return ids;
              });
            }}
            onCameraChange={(cam) =>
              updateSnapshot((s) => {
                if (mapCamerasEqual(s.mapCamera, cam)) return s;
                return { ...s, mapCamera: cam };
              }, { history: false, persist: false })
            }
            onZoomLevelChange={() => {
              clearLocatePaint();
              mapApiRef.current?.highlightFeature(null);
              if (sheetPinHoldRef.current) return;
              setSheetMapFocus(null);
              viewportIdentifySeq.current += 1;
              setAttrDetailLoading(false);
              setAttrTableDetail(null);
              mapApiRef.current?.highlightFeature(null);
              setFeatureInspect((current) =>
                current.open ? { open: false, properties: null } : current,
              );
              updateSnapshot((s) => {
                const hl = s.mapUi?.highlightedFeatureIndicesByLayer || {};
                const marked = Object.values(hl).some((ids) => ids?.length);
                if (!marked) return s;
                return {
                  ...s,
                  mapUi: {
                    ...(s.mapUi || {
                      layerStyles: {},
                      highlightedFeatureIndicesByLayer: {},
                    }),
                    highlightedFeatureIndicesByLayer: {},
                  },
                };
              }, { history: false, persist: false });
            }}
            onBackgroundClick={() => {
              setSheetMapFocus(null);
            }}
            onFeatureClick={(info) => {
              setSheetMapFocus(null);
              const stack = stackFromMap(mapCard).find(
                (s) => s.projectLayerId === info.projectLayerId,
              );
              const pl = (project.layers || []).find(
                (l) => l.id === info.projectLayerId,
              );
              const openClicked = (
                properties: Record<string, unknown>,
                featureId: string | null,
              ) => {
                const idx =
                  typeof info.featureIndex === "number" &&
                  Number.isFinite(info.featureIndex)
                    ? info.featureIndex
                    : Number(properties.__i);
                if (Number.isFinite(idx)) {
                  updateSnapshot(
                    (s) => ({
                      ...s,
                      mapUi: {
                        ...(s.mapUi || {
                          layerStyles: {},
                          highlightedFeatureIndicesByLayer: {},
                        }),
                        highlightedFeatureIndicesByLayer: {
                          [info.projectLayerId]: [idx as number],
                        },
                      },
                    }),
                    { history: false },
                  );
                }

                // Sheets: clicking a source / match point scrolls the table.
                if (tab.type === "clean-ai" && tab.cleanAi) {
                  if (
                    sheetSessionOwnsMapLayer(
                      tab.cleanAi,
                      info.projectLayerId,
                    )
                  ) {
                    setFeatureInspect({ open: false, properties: null });
                    setAttrTableDetail(null);
                    setSheetMapFeaturePick({
                      token: Date.now(),
                      projectLayerId: info.projectLayerId,
                      featureId,
                      properties,
                      lngLat: info.lngLat,
                    });
                    return;
                  }
                }

                // Always open the compact top-left detail pane for map clicks.
                setFeatureInspect({ open: false, properties: null });
                setAttrTableDetail({
                  properties,
                  layerTitle: stack?.title || pl?.display_title || "Feature",
                  projectLayerId: info.projectLayerId,
                  featureIndex: Number.isFinite(idx) ? (idx as number) : null,
                  featureId,
                  displayField: pl?.display_field || null,
                });
                setAttrTableDetailCollapsed(mapPct <= 42);
              };

              if (pl && isViewportTileLayer(pl) && info.lngLat) {
                if (info.geometry) {
                  mapApiRef.current?.highlightFeature(info.geometry);
                }
                const seq = ++viewportIdentifySeq.current;
                setFeatureInspect({ open: false, properties: null });
                setAttrTableDetail({
                  properties: {},
                  layerTitle: stack?.title || pl.display_title || "Feature",
                  projectLayerId: info.projectLayerId,
                  featureIndex: null,
                  featureId: null,
                  displayField: pl.display_field || null,
                });
                setAttrTableDetailCollapsed(mapPct <= 42);
                setAttrDetailLoading(true);
                void fetchViewportIdentify(
                  project.id,
                  pl.id,
                  info.lngLat[0],
                  info.lngLat[1],
                  info.zoom ?? snapshot.mapCamera?.zoom ?? 12,
                  info.featureId,
                )
                  .then((found) => {
                    if (seq !== viewportIdentifySeq.current) return;
                    setAttrDetailLoading(false);
                    if (found?.geometry) {
                      mapApiRef.current?.highlightFeature(found.geometry);
                    }
                    openClicked(
                      found?.properties || {},
                      found?.featureId || null,
                    );
                  })
                  .catch(() => {
                    if (seq !== viewportIdentifySeq.current) return;
                    setAttrDetailLoading(false);
                    openClicked({}, null);
                  });
                return;
              }

              setAttrDetailLoading(false);
              openClicked(info.properties, info.featureId || null);
            }}
          />
          {locateMapVeil ? (
            <div
              aria-hidden
              className="pointer-events-none absolute inset-0 z-30 bg-zinc-100/75 backdrop-blur-md"
            />
          ) : null}

          {mapLegendUiVisible && activeMapLegend?.kind === "bivariate" ? (
            <BivariateMapLegend
              fieldX={activeMapLegend.fieldX}
              fieldY={activeMapLegend.fieldY}
              classesX={activeMapLegend.classesX}
              classesY={activeMapLegend.classesY}
              colors={activeMapLegend.colors}
              title={activeMapLegend.title}
              visible
              pager={mapLegendPager}
            />
          ) : mapLegendUiVisible && activeMapLegend?.kind === "list" ? (
            <ClassListMapLegend
              title={activeMapLegend.title}
              items={activeMapLegend.items}
              sizes={activeMapLegend.sizes}
              sizesTitle={activeMapLegend.sizesTitle}
              visible
              pager={mapLegendPager}
            />
          ) : null}

          {/* Vertical floating map ribbon — above review panel */}
          <div className="absolute top-3 right-2 z-40 flex flex-col rounded-lg border border-zinc-200 bg-white shadow-md">
            <MapPlaceSearch
              studyArea={studyGeom}
              density={chromeDensity}
              onPick={(place) =>
                mapApiRef.current?.showPlace({
                  lng: place.lng,
                  lat: place.lat,
                  zoom: place.zoom,
                  geometry: place.geometry,
                })
              }
              onClear={() => mapApiRef.current?.clearPlace()}
            />
            <MapChromeBtn
              title={mapRibbonCollapsed ? "Show Tools" : "Hide Tools"}
              density={chromeDensity}
              onClick={() => setMapRibbonCollapsed((c) => !c)}
            >
              {mapRibbonCollapsed ? (
                <ChevronDown className="size-3.5" strokeWidth={1.75} />
              ) : (
                <ChevronUp className="size-3.5" strokeWidth={1.75} />
              )}
            </MapChromeBtn>
            <div
              className={`grid transition-[grid-template-rows] duration-200 ease-out ${
                mapRibbonCollapsed ? "grid-rows-[0fr]" : "grid-rows-[1fr]"
              }`}
            >
              <div className="min-h-0 overflow-hidden">
                <MapChromeBtn
                  title="Zoom In"
                  density={chromeDensity}
                  onClick={() => mapApiRef.current?.zoomIn()}
                >
                  +
                </MapChromeBtn>
                <MapChromeBtn
                  title="Zoom Out"
                  density={chromeDensity}
                  onClick={() => mapApiRef.current?.zoomOut()}
                >
                  −
                </MapChromeBtn>
                <MapChromeBtn
                  title="Fit Map"
                  density={chromeDensity}
                  onClick={() => requestFit("all")}
                >
                  <Maximize2 className="size-3.5" strokeWidth={1.75} />
                </MapChromeBtn>
                <MapChromeBtn
                  title="50/50 Split"
                  density={chromeDensity}
                  active={splitLocked50 && viewMode === "split"}
                  onClick={() => {
                    // Instant 50/50 — do not rely on focusSide (map pointerdown would
                    // briefly expand to 65% before lock if we only toggle afterward).
                    if (splitLocked50 && viewMode === "split") {
                      setSplitLocked50(false);
                    } else {
                      setViewMode("split");
                      setSplitLocked50(true);
                    }
                  }}
                >
                  <SplitEqualIcon />
                </MapChromeBtn>
                <MapChromeBtn
                  title={
                    viewMode === "map-full"
                      ? "Exit fullscreen"
                      : "Fullscreen map"
                  }
                  density={chromeDensity}
                  active={viewMode === "map-full"}
                  onClick={() =>
                    setViewMode((m) =>
                      m === "map-full" ? "split" : "map-full",
                    )
                  }
                >
                  {viewMode === "map-full" ? (
                    <Minimize2 className="size-3.5" strokeWidth={1.75} />
                  ) : (
                    <Scan className="size-3.5" strokeWidth={1.75} />
                  )}
                </MapChromeBtn>
              </div>
            </div>
          </div>

            </>
          )}
          {/* credits + scale live inside WorkspaceMapView */}
        </div>
      ) : null}

      {/* Thin non-interactive divider */}
      <div aria-hidden className="w-px min-w-0 shrink-0 bg-black" />

      {/* Workspace column — ribbons live here. Stays mounted at 0 leftover in
          map-full so the split can collapse right instead of snapping. */}
      <div
        className={`relative flex min-h-0 min-w-0 flex-col overflow-clip bg-[#f3f4f6] ${
          viewMode === "map-full" ? "pointer-events-none" : ""
        }`}
        onPointerDown={(e) => {
          if (viewMode === "map-full") return;
          const target = e.target as HTMLElement | null;
          if (!target?.closest("[data-board-surface]")) return;
          if (
            target.closest(
              "[data-board-block], [data-interactive], button, a, input, select, textarea, label, [role='dialog']",
            )
          ) {
            return;
          }
          focusBoardFromCanvas();
        }}
      >
          {!showMap && !boardNoticeVisible && spatialToast ? (
            <div className="pointer-events-none absolute inset-x-0 bottom-4 z-30 flex justify-center">
              <div className="rounded-full border border-zinc-200/90 bg-white/95 px-3.5 py-1.5 text-[11px] font-medium text-zinc-800 shadow-lg backdrop-blur-sm">
                {spatialToast}
              </div>
            </div>
          ) : null}
          {/* Top main ribbon */}
          <header
            className={`relative z-[310] flex shrink-0 items-center gap-0.5 border-b border-zinc-200/80 bg-white ${
              chromeStd ? "h-9 px-2" : "h-8 px-1.5"
            }`}
          >
            <button
              type="button"
              onClick={undo}
              disabled={history.length < 2}
              title="Undo"
              className={`inline-flex items-center gap-1 rounded text-zinc-500 hover:bg-zinc-100 disabled:opacity-30 ${
                chromeStd ? "px-1.5 py-1 text-xs" : "px-1 py-0.5 text-[11px]"
              }`}
            >
              <UndoIcon />
              {!compactChrome ? <span>Undo</span> : null}
            </button>
            <span className="mx-0.5 h-3.5 w-px bg-zinc-200" />
            <input
              value={project.name}
              onChange={(e) => rename(e.target.value)}
              className={`min-w-0 flex-1 truncate rounded border border-transparent bg-transparent px-1 py-0 font-semibold text-zinc-900 outline-none hover:border-zinc-200 focus:border-zinc-300 ${
                chromeStd ? "text-sm" : compactChrome ? "text-[11px]" : "text-xs"
              }`}
            />
            <div
              className={`ml-1 flex shrink-0 items-center ${
                chromeStd ? "gap-1" : "gap-0.5"
              }`}
            >
              <HeaderChromeBtn
                title={
                  saveState === "saving"
                    ? "Saving…"
                    : saveState === "dirty"
                      ? "Unsaved changes save by themselves. Click to save now."
                      : saveState === "error"
                        ? "The last save failed. Click to try again."
                        : "All changes are saved"
                }
                onClick={() => void flushWorkspaceSave()}
                density={chromeDensity}
                showLabel={!compactChrome}
                label={
                  saveState === "saving"
                    ? "Saving…"
                    : saveState === "dirty"
                      ? "Unsaved"
                      : saveState === "error"
                        ? "Save Failed"
                        : "Saved"
                }
                tone={saveState === "saved" ? "success" : undefined}
              >
                {saveState === "saved" ? (
                  <CheckTiny />
                ) : (
                  <span
                    className={`size-1.5 rounded-full ${
                      saveState === "error" ? "bg-red-500" : "bg-amber-400"
                    }`}
                  />
                )}
              </HeaderChromeBtn>
              <HeaderChromeBtn
                title="Home"
                href="/home"
                density={chromeDensity}
                showLabel={!compactChrome}
                label="Home"
              >
                <HomeIcon />
              </HeaderChromeBtn>
              <HeaderChromeBtn
                title="Settings"
                density={chromeDensity}
                showLabel={!compactChrome}
                label="Settings"
                onClick={() => setSettingsOpen(true)}
              >
                <GearIcon />
              </HeaderChromeBtn>
            </div>
          </header>

          {/* Flush tab strip */}
          <div
            ref={tabStripRef}
            data-tab-strip
            className={`flex shrink-0 items-stretch border-b border-zinc-200/80 bg-white ${
              chromeStd ? "h-9" : "h-8"
            }`}
          >
            <div
              ref={tabScrollRef}
              className="no-scrollbar flex min-w-0 flex-1 items-stretch overflow-x-auto"
            >
              {buildTabStripItems(snapshot.tabs, snapshot.tabSplits || []).map(
                (item) => {
                  if (item.kind === "pair") {
                    const { pair, left, right } = item;
                    const itemKey = stripItemKey(item);
                    const leftActive = left.id === snapshot.activeTabId;
                    const rightActive = right.id === snapshot.activeTabId;
                    const pairActive = leftActive || rightActive;
                    const showBefore =
                      tabDropIndicator?.key === itemKey &&
                      tabDropIndicator.edge === "before";
                    const showAfter =
                      tabDropIndicator?.key === itemKey &&
                      tabDropIndicator.edge === "after";
                    const dragging = dragStripKey === itemKey;
                    return (
                      <div
                        key={pair.id}
                        draggable={renamingTabId !== left.id && renamingTabId !== right.id}
                        onDragStart={(e) => {
                          if (renamingTabId) {
                            e.preventDefault();
                            return;
                          }
                          e.dataTransfer.effectAllowed = "move";
                          setDragStripKey(itemKey);
                          setDropCueTabId(null);
                          setTabDropIndicator(null);
                        }}
                        onDragEnd={clearTabDrag}
                        onDragOver={(e) => onStripItemDragOver(e, itemKey)}
                        onDragLeave={() => {
                          setTabDropIndicator((cur) =>
                            cur?.key === itemKey ? null : cur,
                          );
                        }}
                        onDrop={(e) => onStripItemDrop(e, itemKey)}
                        onMouseMove={(e) => {
                          const rect = (
                            e.currentTarget as HTMLElement
                          ).getBoundingClientRect();
                          const nearCenter =
                            Math.abs(
                              e.clientX - (rect.left + rect.width / 2),
                            ) <= 36;
                          setUnsplitOfferPairId((cur) => {
                            if (nearCenter) return pair.id;
                            return cur === pair.id ? null : cur;
                          });
                        }}
                        onMouseLeave={() => {
                          setUnsplitOfferPairId((cur) =>
                            cur === pair.id ? null : cur,
                          );
                        }}
                        className={`group/pair relative flex w-[280px] shrink-0 overflow-hidden items-stretch border-r border-zinc-300 ${
                          pairActive
                            ? "bg-[#f3f4f6]"
                            : "bg-white hover:bg-zinc-50"
                        } ${dragging ? "opacity-50" : ""}`}
                        title="Unsplit"
                      >
                        {showBefore ? (
                          <div
                            className="pointer-events-none absolute top-0 bottom-0 left-0 z-20 w-0.5 bg-[var(--accent)]"
                            aria-hidden
                          />
                        ) : null}
                        {showAfter ? (
                          <div
                            className="pointer-events-none absolute top-0 right-0 bottom-0 z-20 w-0.5 bg-[var(--accent)]"
                            aria-hidden
                          />
                        ) : null}
                        {/* Left half */}
                        <div
                          className={`flex min-w-0 flex-1 items-center gap-1 border-r border-zinc-200/60 px-2 text-[11px] ${
                            leftActive
                              ? "font-medium text-zinc-900 shadow-[inset_0_0_0_1px_var(--accent)]"
                              : "text-zinc-500"
                          }`}
                        >
                          {renamingTabId === left.id ? (
                            <input
                              ref={renameInputRef}
                              value={renameDraft}
                              onChange={(e) => setRenameDraft(e.target.value)}
                              onClick={(e) => e.stopPropagation()}
                              onDoubleClick={(e) => e.stopPropagation()}
                              onBlur={onRenameInputBlur}
                              onKeyDown={(e) => {
                                e.stopPropagation();
                                if (e.key === "Enter") {
                                  e.preventDefault();
                                  commitRenameTab();
                                } else if (e.key === "Escape") {
                                  e.preventDefault();
                                  cancelRenameTab();
                                }
                              }}
                              className="min-w-0 flex-1 rounded border border-[var(--accent)] bg-white px-1 py-0.5 text-[11px] font-medium text-zinc-900 outline-none"
                              aria-label="Rename tab"
                            />
                          ) : (
                            <button
                              type="button"
                              onClick={() => activateTab(left.id)}
                              onDoubleClick={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                beginRenameTab(left.id, left.title);
                              }}
                              className="min-w-0 flex-1 truncate text-left"
                              title={left.title}
                            >
                              {left.title}
                            </button>
                          )}
                          {renamingTabId !== left.id &&
                          (left.type !== "map" ||
                            snapshot.tabs.filter((x) => x.type === "map")
                              .length > 1) ? (
                            <button
                              type="button"
                              title="Close"
                              onMouseDown={(e) => {
                                // Keep rename input from committing/closing via blur race.
                                e.preventDefault();
                                e.stopPropagation();
                              }}
                              onClick={(e) => {
                                e.stopPropagation();
                                cancelRenameTab();
                                closeTab(left.id);
                              }}
                              className="rounded p-0.5 text-zinc-400 opacity-0 hover:bg-zinc-200/60 hover:text-zinc-700 group-hover/pair:opacity-70"
                            >
                              <X className="size-3" strokeWidth={1.75} />
                            </button>
                          ) : null}
                        </div>
                        {/* Right half */}
                        <div
                          className={`flex min-w-0 flex-1 items-center gap-1 px-2 text-[11px] ${
                            rightActive
                              ? "font-medium text-zinc-900 shadow-[inset_0_0_0_1px_var(--accent)]"
                              : "text-zinc-500"
                          }`}
                        >
                          {renamingTabId === right.id ? (
                            <input
                              ref={renameInputRef}
                              value={renameDraft}
                              onChange={(e) => setRenameDraft(e.target.value)}
                              onClick={(e) => e.stopPropagation()}
                              onDoubleClick={(e) => e.stopPropagation()}
                              onBlur={onRenameInputBlur}
                              onKeyDown={(e) => {
                                e.stopPropagation();
                                if (e.key === "Enter") {
                                  e.preventDefault();
                                  commitRenameTab();
                                } else if (e.key === "Escape") {
                                  e.preventDefault();
                                  cancelRenameTab();
                                }
                              }}
                              className="min-w-0 flex-1 rounded border border-[var(--accent)] bg-white px-1 py-0.5 text-[11px] font-medium text-zinc-900 outline-none"
                              aria-label="Rename tab"
                            />
                          ) : (
                            <button
                              type="button"
                              onClick={() => activateTab(right.id)}
                              onDoubleClick={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                beginRenameTab(right.id, right.title);
                              }}
                              className="min-w-0 flex-1 truncate text-left"
                              title={right.title}
                            >
                              {right.title}
                            </button>
                          )}
                          {renamingTabId !== right.id &&
                          (right.type !== "map" ||
                            snapshot.tabs.filter((x) => x.type === "map")
                              .length > 1) ? (
                            <button
                              type="button"
                              title="Close"
                              onMouseDown={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                              }}
                              onClick={(e) => {
                                e.stopPropagation();
                                cancelRenameTab();
                                closeTab(right.id);
                              }}
                              className="rounded p-0.5 text-zinc-400 opacity-0 hover:bg-zinc-200/60 hover:text-zinc-700 group-hover/pair:opacity-70"
                            >
                              <X className="size-3" strokeWidth={1.75} />
                            </button>
                          ) : null}
                        </div>
                        {/* Center seam — show Unsplit when pointer is near middle */}
                        {unsplitOfferPairId === pair.id ? (
                          <button
                            type="button"
                            title="Unsplit"
                            onMouseDown={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                            }}
                            onClick={(e) => {
                              e.stopPropagation();
                              unsplitPair(pair.id);
                            }}
                            className="absolute top-1/2 left-1/2 z-30 flex -translate-x-1/2 -translate-y-1/2 items-center gap-1 rounded-full border border-zinc-200 bg-white px-1.5 py-0.5 text-[9px] font-semibold text-zinc-700 shadow-md hover:border-sky-300 hover:bg-sky-50 hover:text-sky-800"
                          >
                            <Columns2 className="size-2.5" strokeWidth={2} />
                            Unsplit
                          </button>
                        ) : null}
                      </div>
                    );
                  }

                  const t = item.tab;
                  const itemKey = stripItemKey(item);
                  const active = t.id === snapshot.activeTabId;
                  const showBefore =
                    tabDropIndicator?.key === itemKey &&
                    tabDropIndicator.edge === "before";
                  const showAfter =
                    tabDropIndicator?.key === itemKey &&
                    tabDropIndicator.edge === "after";
                  const dragging = dragStripKey === itemKey;
                  return (
                    <div
                      key={t.id}
                      draggable={renamingTabId !== t.id}
                      onDragStart={(e) => {
                        if (renamingTabId === t.id) {
                          e.preventDefault();
                          return;
                        }
                        e.dataTransfer.effectAllowed = "move";
                        setDragStripKey(itemKey);
                        setDropCueTabId(null);
                        setTabDropIndicator(null);
                      }}
                      onDragEnd={clearTabDrag}
                      onDragOver={(e) =>
                        onStripItemDragOver(e, itemKey, { joinTabId: t.id })
                      }
                      onDragLeave={() => {
                        setTabDropIndicator((cur) =>
                          cur?.key === itemKey ? null : cur,
                        );
                        setDropCueTabId((cur) => (cur === t.id ? null : cur));
                      }}
                      onDrop={(e) =>
                        onStripItemDrop(e, itemKey, { joinTabId: t.id })
                      }
                      className={`group relative flex w-[140px] shrink-0 items-center gap-1 overflow-hidden border-r border-zinc-300 px-2.5 text-[11px] ${
                        active
                          ? t.design?.workflowTemplate?.workflowId
                            ? "bg-[#f3f4f6] font-medium text-zinc-900 shadow-[inset_0_0_0_1px_var(--accent)] ring-1 ring-inset ring-sky-300/70"
                            : "bg-[#f3f4f6] font-medium text-zinc-900 shadow-[inset_0_0_0_1px_var(--accent)]"
                          : t.design?.workflowTemplate?.workflowId
                            ? "bg-sky-50/80 text-zinc-600 hover:bg-sky-50 hover:text-zinc-800"
                            : "bg-white text-zinc-500 hover:bg-zinc-50 hover:text-zinc-800"
                      } ${
                        dropCueTabId === t.id
                          ? "bg-sky-50 ring-1 ring-inset ring-sky-300"
                          : ""
                      } ${dragging ? "opacity-50" : ""}`}
                      title={
                        dropCueTabId === t.id
                          ? "Drop to join tabs"
                          : t.design?.workflowTemplate?.workflowId
                            ? `${t.title} · Workflow Template`
                            : t.design?.workflowTemplatePending
                            ? `${t.title} · Workflow Template (Scope Next)`
                            : "Drag edges to reorder · drop center to join"
                      }
                    >
                      {showBefore ? (
                        <div
                          className="pointer-events-none absolute top-0 bottom-0 left-0 z-20 w-0.5 bg-[var(--accent)]"
                          aria-hidden
                        />
                      ) : null}
                      {showAfter ? (
                        <div
                          className="pointer-events-none absolute top-0 right-0 bottom-0 z-20 w-0.5 bg-[var(--accent)]"
                          aria-hidden
                        />
                      ) : null}
                      <div className="flex min-w-0 flex-1 items-center gap-1.5">
                        {renamingTabId === t.id ? (
                          <input
                            ref={renameInputRef}
                            value={renameDraft}
                            onChange={(e) => setRenameDraft(e.target.value)}
                            onClick={(e) => e.stopPropagation()}
                            onDoubleClick={(e) => e.stopPropagation()}
                            onBlur={onRenameInputBlur}
                            onKeyDown={(e) => {
                              e.stopPropagation();
                              if (e.key === "Enter") {
                                e.preventDefault();
                                commitRenameTab();
                              } else if (e.key === "Escape") {
                                e.preventDefault();
                                cancelRenameTab();
                              }
                            }}
                            className="w-full min-w-0 truncate rounded border border-[var(--accent)] bg-white px-1 py-0.5 text-[11px] font-medium text-zinc-900 outline-none"
                            aria-label="Rename tab"
                          />
                        ) : (
                          <button
                            type="button"
                            onClick={() => activateTab(t.id)}
                            onDoubleClick={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              beginRenameTab(t.id, t.title);
                            }}
                            className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                            title={t.title}
                          >
                            {t.design?.workflowTemplate?.workflowId ? (
                              <GitBranch
                                className="size-3 shrink-0 text-[var(--accent)]"
                                strokeWidth={2}
                              />
                            ) : null}
                            <span className="min-w-0 truncate">{t.title}</span>
                          </button>
                        )}
                      </div>
                      {renamingTabId !== t.id &&
                      (t.type !== "map" ||
                        snapshot.tabs.filter((x) => x.type === "map").length >
                          1) ? (
                        <button
                          type="button"
                          title={
                            t.type === "design"
                              ? "Remove tab (kept in Contents)"
                              : "Remove tab"
                          }
                          onMouseDown={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                          }}
                          onClick={(e) => {
                            e.stopPropagation();
                            cancelRenameTab();
                            closeTab(t.id);
                          }}
                          className="rounded p-0.5 text-zinc-400 opacity-70 hover:bg-zinc-200/60 hover:text-zinc-700 group-hover:opacity-100"
                        >
                          <X className="size-3" strokeWidth={1.75} />
                        </button>
                      ) : null}
                      {dropCueTabId === t.id ? (
                        <span className="pointer-events-none absolute inset-x-1 bottom-0 truncate text-center text-[8px] font-semibold text-sky-700">
                          Drop to Join
                        </span>
                      ) : null}
                    </div>
                  );
                },
              )}
              {addTabPinned ? null : addTabButton}
            </div>
            {addTabOpen && typeof document !== "undefined"
              ? createPortal(
                  <>
                    <button
                      type="button"
                      aria-label="Dismiss add tab menu"
                      className="fixed inset-0 z-[90] cursor-default"
                      onClick={() => setAddTabOpen(false)}
                    />
                    <div
                      data-interactive
                      className="fixed z-[91] w-36 rounded-md border border-zinc-200 bg-white py-1 shadow-lg"
                      style={{
                        top: addTabMenuPos.top,
                        left: addTabMenuPos.left,
                      }}
                    >
                      <button
                        type="button"
                        data-interactive
                        onClick={() => {
                          setAddTabOpen(false);
                          openNewDesign(null);
                        }}
                        className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-[11px] text-zinc-700 hover:bg-zinc-50"
                      >
                        <LayoutTemplate
                          className="size-3.5 shrink-0 text-zinc-500"
                          strokeWidth={1.75}
                        />
                        Design
                      </button>
                      <button
                        type="button"
                        data-interactive
                        onClick={() => {
                          setAddTabOpen(false);
                          openSheetFromAddMenu();
                        }}
                        className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-[11px] text-zinc-700 hover:bg-zinc-50"
                      >
                        <Sheet
                          className="size-3.5 shrink-0 text-zinc-500"
                          strokeWidth={1.75}
                        />
                        Sheets
                      </button>
                      {researchEnabled ? (
                      <button
                        type="button"
                        data-interactive
                        onClick={() => {
                          setAddTabOpen(false);
                          openResearchAiFromAddMenu();
                        }}
                        className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-[11px] text-zinc-700 hover:bg-zinc-50"
                      >
                        <MessagesSquare
                          className="size-3.5 shrink-0 text-zinc-500"
                          strokeWidth={1.75}
                        />
                        Research
                      </button>
                      ) : null}
                      <button
                        type="button"
                        data-interactive
                        onClick={() => {
                          setAddTabOpen(false);
                          openSourceAiFromAddMenu();
                        }}
                        className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-[11px] text-zinc-700 hover:bg-zinc-50"
                      >
                        <Package
                          className="size-3.5 shrink-0 text-zinc-500"
                          strokeWidth={1.75}
                        />
                        Sources
                      </button>
                      <button
                        type="button"
                        data-interactive
                        onClick={() => {
                          setAddTabOpen(false);
                          openCitationsFromAddMenu();
                        }}
                        className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-[11px] text-zinc-700 hover:bg-zinc-50"
                      >
                        <BookMarked
                          className="size-3.5 shrink-0 text-zinc-500"
                          strokeWidth={1.75}
                        />
                        Citations
                      </button>
                      <button
                        type="button"
                        data-interactive
                        onClick={() => {
                          setAddTabOpen(false);
                          setUploadFolderId(null);
                          setUploadOpen(true);
                        }}
                        className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-[11px] text-zinc-700 hover:bg-zinc-50"
                      >
                        <FileUp
                          className="size-3.5 shrink-0 text-zinc-500"
                          strokeWidth={1.75}
                        />
                        Upload
                      </button>
                    </div>
                  </>,
                  document.body,
                )
              : null}
            <div className="flex shrink-0 items-center gap-0 border-l border-zinc-200/80 bg-white px-0.5">
              {addTabPinned ? addTabButton : null}
              <div ref={tabStripEndRef} className="flex items-center">
              <IconBtn
                title="Upload"
                onClick={() => {
                  setUploadFolderId(null);
                  setContentsOpen(false);
                  setUploadOpen(true);
                }}
              >
                <FileUp className="size-3.5" strokeWidth={1.75} />
              </IconBtn>
              <IconBtn
                title={
                  viewMode === "board-full"
                    ? "Exit fullscreen"
                    : "Fullscreen"
                }
                density={chromeDensity}
                onClick={() => {
                  if (viewMode !== "board-full") {
                    setSheetLocate(false);
                    setSheetMapFocus(null);
                    mapApiRef.current?.highlightFeature(null);
                  }
                  setViewMode((m) =>
                    m === "board-full" ? "split" : "board-full",
                  );
                }}
              >
                {viewMode === "board-full" ? (
                  <Minimize2 className="size-3.5" strokeWidth={1.75} />
                ) : (
                  <Scan className="size-3.5" strokeWidth={1.75} />
                )}
              </IconBtn>
              <span data-contents-toggle className="inline-flex">
                <IconBtn
                  title="Contents"
                  density={chromeDensity}
                  onClick={() => setContentsOpen((v) => !v)}
                >
                  <GridIcon />
                </IconBtn>
              </span>
              </div>
            </div>
          </div>

          <div className="relative flex min-h-0 flex-1 flex-col">
            <ServicesPane
              open={servicesOpen}
              onClose={() => setServicesOpen(false)}
              onOpen={() => setServicesOpen(true)}
              projectId={project.id}
              removedLayerIds={[...hiddenServiceLayerIds]}
              subjects={(project.layers || []).flatMap((layer) => {
                if (hiddenServiceLayerIds.has(layer.id)) return [];
                if (layer.status === "error" || layer.coverage_kind === "raster") {
                  return [];
                }
                const kind = (layer.geometry_kind || "").toLowerCase();
                if (kind.includes("point")) return [];
                if (kind.includes("line") && !kind.includes("poly")) return [];
                if (
                  kind &&
                  !kind.includes("poly") &&
                  kind !== "mixed" &&
                  kind !== "fill" &&
                  kind !== "area"
                ) {
                  return [];
                }
                const count = layer.feature_count ?? 0;
                if (count <= 0 && layer.display_mode !== "tiles" && layer.status !== "clipped") {
                  return [];
                }
                const tileIds = new Set(
                  (project.layers || [])
                    .filter(
                      (item) =>
                        isViewportTileLayer(item) && !isRasterProjectLayer(item),
                    )
                    .map((item) => item.id),
                );
                const paint = footprintForLayer(
                  layer,
                  activeTab(snapshot).mapBlocks,
                  tileIds,
                  mapCard.id,
                );
                const saved = resolveMapLayerStyles(mapCard, snapshot.mapUi)[layer.id]
                  ?.simple;
                return [
                  {
                    id: layer.id,
                    title: layer.display_title,
                    featureCount: count,
                    fill: paint?.fill || saved?.fillColor || null,
                    stroke: paint?.stroke || saved?.strokeColor || null,
                  },
                ];
              })}
              results={(project.layers || []).flatMap((layer) =>
                (layer.layer_key || "").startsWith("service:") &&
                !hiddenServiceLayerIds.has(layer.id)
                  ? [
                      {
                        id: layer.id,
                        title: layer.display_title,
                        featureCount: layer.feature_count ?? null,
                        ranAt: layer.clipped_at || null,
                        layerKey: layer.layer_key || null,
                      },
                    ]
                  : [],
              )}
              studyArea={studyGeom}
              onOpenTable={(layerId, title) => {
                setServicesOpen(false);
                updateSnapshot(
                  (current) => {
                    const prev = current.seenServiceLayerIds || [];
                    if (prev.includes(layerId)) return current;
                    return {
                      ...current,
                      seenServiceLayerIds: [...prev, layerId],
                    };
                  },
                  { history: false },
                );
                openTableFor(layerId, title);
              }}
              onDeleteResult={(layerId) => {
                deleteProjectLayersFromServer([layerId]);
              }}
              attributeColumns={sheetAttributeColumnsByLayer([
                ...snapshot.tabs,
                ...(snapshot.libraryTabs || []),
              ])}
              seenLayerIds={snapshot.seenServiceLayerIds || []}
              onCompiled={(result) => {
                if (result.message) toast(result.message);
                if (result.layer && !result.preview) {
                  setProject((current) =>
                    mergeProjectLayers(current, [result.layer!]),
                  );
                }
              }}
            />
            {pluginsOn ? (
            <PluginsPane
              open={pluginsOpen}
              projectId={project.id}
              projectLayerIds={(project.layers || []).map((layer) => layer.id)}
              onClose={() => setPluginsOpen(false)}
            />
            ) : null}
            <ContentsPanel
              open={contentsOpen}
              snapshot={snapshot}
              onClose={() => setContentsOpen(false)}
              onSelectTab={(id) => restoreTabFromLibrary(id)}
              onSelectSheet={(tabId, sheetId) => {
                restoreTabFromLibrary(tabId);
                updateSnapshot((s) => {
                  const patch = (t: (typeof s.tabs)[number]) => {
                    if (t.id !== tabId || t.type !== "clean-ai" || !t.cleanAi) {
                      return t;
                    }
                    const next = switchSheet(t.cleanAi, sheetId);
                    if (next === t.cleanAi) return t;
                    return { ...t, cleanAi: next };
                  };
                  return {
                    ...s,
                    tabs: s.tabs.map(patch),
                    libraryTabs: (s.libraryTabs || []).map(patch),
                  };
                });
              }}
              onSelectBlock={(tabId, blockId) =>
                restoreBoardBlock(tabId, blockId)
              }
              onDeleteTab={deleteTabPermanently}
              onDeleteBlock={deleteBlockPermanently}
              onRenameTab={(tabId, title) => {
                let rejected = false;
                updateSnapshot((s) => {
                  const all = [...s.tabs, ...(s.libraryTabs || [])];
                  const clash = all.some(
                    (t) =>
                      t.id !== tabId &&
                      t.title.trim().toLowerCase() === title.toLowerCase(),
                  );
                  if (clash) {
                    rejected = true;
                    return s;
                  }
                  return {
                    ...s,
                    tabs: s.tabs.map((t) =>
                      t.id === tabId ? withWorkspaceTabTitle(t, title) : t,
                    ),
                    libraryTabs: (s.libraryTabs || []).map((t) =>
                      t.id === tabId ? withWorkspaceTabTitle(t, title) : t,
                    ),
                  };
                });
                if (rejected) {
                  toast("Tab name already used in this project");
                  return false;
                }
                return true;
              }}
              onDeleteMapStackLayer={deleteMapStackLayerPermanently}
              layerRunById={(project.layers || []).reduce<
                Record<string, { runId: string; runLabel: string }>
              >((acc, layer) => {
                const lineage = layer.lineage as
                  | { runId?: unknown; runLabel?: unknown }
                  | null
                  | undefined;
                const runId =
                  typeof lineage?.runId === "string" ? lineage.runId : "";
                if (!runId) return acc;
                const runLabel =
                  typeof lineage?.runLabel === "string" && lineage.runLabel.trim()
                    ? lineage.runLabel.trim()
                    : runId;
                acc[layer.id] = { runId, runLabel };
                return acc;
              }, {})}
              light
            />

            {joinedPair && joinLeftTab && joinRightTab ? (
              <div className="relative flex min-h-0 flex-1 flex-row overflow-hidden bg-[#eef0f3]">
                {(
                  [
                    [joinLeftTab, joinRatio, "left"] as const,
                    [joinRightTab, 1 - joinRatio, "right"] as const,
                  ]
                ).map(([paneTab, paneFlex, side]) => {
                  const isMapSide = paneTab.type === "map";
                  const isDesignSide =
                    paneTab.type === "design" && Boolean(paneTab.design);
                  return (
                    <div
                      key={paneTab.id}
                      className={`relative flex min-h-0 min-w-0 flex-col overflow-hidden ${
                        side === "left" ? "border-r border-zinc-300" : ""
                      } ${
                        snapshot.activeTabId === paneTab.id
                          ? "ring-1 ring-inset ring-[var(--accent)]/40"
                          : ""
                      }`}
                      style={{ flex: `${paneFlex} 1 0%` }}
                      onPointerDown={() => {
                        if (snapshot.activeTabId !== paneTab.id) {
                          updateSnapshot(
                            (s) => ({ ...s, activeTabId: paneTab.id }),
                            { history: false },
                          );
                        }
                      }}
                    >
                      {isDesignSide ? (
                        <div className="relative min-h-0 flex-1 overflow-hidden bg-white">
                          <DesignWorkspaceTab
                            key={paneTab.id}
                            tabId={paneTab.id}
                            initialPresent={
                              initialPresent &&
                              paneTab.id === initialDesignTabId &&
                              paneTab.design?.format === "presentation"
                            }
                            initialExport={
                              paneTab.id === initialDesignTabId
                                ? initialExport
                                : null
                            }
                            tabTitle={paneTab.title}
                            onSyncTabTitle={(title) =>
                              syncDesignTabTitleFromStorymap(paneTab.id, title)
                            }
                            document={paneTab.design!}
                            projectName={project.name}
                            editorLibrary={snapshot.editorLibrary || []}
                            onEditorLibraryChange={(next) =>
                              updateSnapshot((s) => ({
                                ...s,
                                editorLibrary: next,
                              }))
                            }
                            onOpenEditor={
                              paneTab.design?.format === "docs"
                                ? () => openEditorFromDocs(paneTab.id)
                                : undefined
                            }
                  onOpenDocsAi={
                    paneTab.design
                      ? () => openDocsAiFromDocs(paneTab.id)
                      : undefined
                  }
                  onOpenDesignFolder={
                    paneTab.design
                      ? () => openDesignTabFolder(paneTab.id)
                      : undefined
                  }
                  onOpenCitationsTab={() => openCitationsTab(paneTab.id)}
                  onOpenCitationSource={(c) =>
                    openCitationSource(c, paneTab.id)
                  }
                  citationsLibrary={snapshot.citationsLibrary || []}
                  onChangeCitationsLibrary={setCitationsLibrary}
                  libraryFolders={snapshot.libraryFolders || []}
                  dynamicCtx={{
                    projectName: project.name,
                    description: project.description,
                    createdAt: project.created_at,
                    updatedAt: project.updated_at,
                    countyName: project.county_name,
                    boundaryType: project.boundary_type,
                    mode: project.mode,
                    credits: "© OpenFreeMap · © OpenStreetMap",
                  }}
                  embedMaps={allWorkspaceMapBlocks(snapshot)}
                  pickerMaps={contentsVisibleMapBlocks(snapshot)}
                            embedAssets={snapshot.tabs.flatMap(
                              (t) => t.otherBlocks,
                            )}
                            mapOverlays={designOverlays}
                            showMapLabels={
                              snapshot.mapUi?.showMapLabels !== false
                            }
                            hideOutsideStudyArea={Boolean(
                              snapshot.mapUi?.hideOutsideStudyArea,
                            )}
                            designZoomStepped={
                              snapshot.designZoomStepped !== false
                            }
                            docsShowWordCount={
                              snapshot.docsShowWordCount !== false
                            }
                            spellCheckEnabled={
                              snapshot.spellCheckEnabled !== false
                            }
                            showAutomationHints={
                              snapshot.showAutomationHints === true
                            }
                            studyArea={studyGeom}
                            savedMapViews={snapshot.savedMapViews || []}
                            mapCamera={snapshot.mapCamera}
                            projectId={project.id}
                  canRestoreHistory
                            workflowsUnavailable={workflowsUnavailable}
                            workflowsUnavailableReason={
                              workflowsUnavailableReason
                            }
                            geojsonByLayer={geojsonByLayer}
                            csvColumnsByLayer={workspaceSheetColumnsByLayer(
                              snapshot,
                            )}
                            onChange={(doc) => {
                              updateSnapshot((s) => ({
                                ...s,
                                tabs: s.tabs.map((t) =>
                                  t.id === paneTab.id
                                    ? { ...t, design: doc }
                                    : t,
                                ),
                              }));
                            }}
                            onFlushSave={flushWorkspaceSave}
                            onOpenUpload={() => setUploadOpen(true)}
                            onOpenUploadTab={openUploadInTab}
                            onToggleBoardAssetShare={toggleBoardAssetShare}
                            onPatchBoardFigure={(figureBlockId, patch) =>
                              patchBoardAssetById(figureBlockId, patch)
                            }
                            onBoardMapStyleChange={(mapId, layerId, style) => {
                              updateSnapshot((s) =>
                                writeMapLayerStyleSynced(
                                  s,
                                  mapId,
                                  layerId,
                                  style,
                                ),
                              );
                            }}
                            onToast={toast}
                            measurementSystem={
                              snapshot.measurementSystem === "metric"
                                ? "metric"
                                : "imperial"
                            }
                          />
                        </div>
                      ) : isMapSide ? (
                        <div
                          className="relative min-h-0 flex-1 overflow-hidden"
                          data-join-map-host={side}
                        />
                      ) : paneTab.type === "upload" && paneTab.uploadFileId ? (
                        <div className="relative min-h-0 flex-1 overflow-hidden bg-[#f3f4f6]">
                          <UploadWorkspaceTab
                            projectId={project.id}
                            uploadFileId={paneTab.uploadFileId}
                            uploadKind={paneTab.uploadKind}
                            uploadFilename={paneTab.uploadFilename}
                            onToast={toast}
                            libraryEntryId={
                              (snapshot.docsAiLibrary || []).find(
                                (e) => e.uploadFileId === paneTab.uploadFileId,
                              )?.id
                            }
                            sourceFolderId={
                              (snapshot.docsAiLibrary || []).find(
                                (e) => e.uploadFileId === paneTab.uploadFileId,
                              )?.folderId ?? null
                            }
                            onCiteQuote={citeQuoteToDocs}
                            {...citationOverlayBindings()}
                          />
                        </div>
                      ) : paneTab.type === "citations" ? (
                        <div className="relative min-h-0 flex-1 overflow-hidden bg-white">
                          {(() => {
                            const activeDocsId = resolveCitationsActiveDocsId(
                              snapshot,
                              paneTab,
                            );
                            const activeDesign = snapshot.tabs.find(
                              (t) => t.id === activeDocsId,
                            )?.design;
                            return (
                              <CitationsWorkspaceTab
                                citations={snapshot.citationsLibrary || []}
                                libraryFolders={snapshot.libraryFolders || []}
                                docsAiLibrary={snapshot.docsAiLibrary || []}
                                citationStyle={
                                  activeDesign?.citationStyle ||
                                  defaultCitationStyleForFormat(
                                    activeDesign?.format || "storymap",
                                  )
                                }
                                surface="docs"
                                spatialLayers={citationSpatialLayers(
                                  project.layers,
                                  snapshot,
                                )}
                                onDeleteFolderTree={deleteSourceFolderTree}
                                onFoldersChange={(next) =>
                                  updateSnapshot((s) => ({
                                    ...s,
                                    libraryFolders: next,
                                  }))
                                }
                                linkedChatTitles={(folderId) =>
                                  linkedResearchChatTitles(snapshot, folderId)
                                }
                                activeDocsTabId={activeDocsId}
                                controlsSection={
                                  paneTab.citations?.paneSection || "add"
                                }
                                onControlsSectionChange={(paneSection) => {
                                  updateSnapshot((s) => ({
                                    ...s,
                                    tabs: s.tabs.map((t) =>
                                      t.id === paneTab.id
                                        ? {
                                            ...t,
                                            citations: {
                                              ...t.citations,
                                              activeDocsTabId:
                                                t.citations?.activeDocsTabId ??
                                                null,
                                              sourceDocsTabId:
                                                t.citations?.sourceDocsTabId ??
                                                null,
                                              paneSection,
                                            },
                                          }
                                        : t,
                                    ),
                                  }));
                                }}
                                onChangeCitations={setCitationsLibrary}
                                onChangeStyle={(style) => {
                                  if (!activeDocsId) return;
                                  updateSnapshot((s) => ({
                                    ...s,
                                    tabs: s.tabs.map((t) => {
                                      if (t.id !== activeDocsId || !t.design)
                                        return t;
                                      const lib = s.citationsLibrary || [];
                                      return {
                                        ...t,
                                        design: {
                                          ...t.design,
                                          citationStyle: style,
                                          storymap:
                                            applyCitationStyleToStorymap(
                                              t.design.storymap,
                                              style,
                                              lib,
                                            ) ?? t.design.storymap,
                                        },
                                      };
                                    }),
                                  }));
                                }}
                                highlightInserted={Boolean(
                                  activeDesign?.format === "storymap" &&
                                    activeDesign.storymapHighlightCitations,
                                )}
                                onToggleHighlightInserted={
                                  activeDocsId &&
                                  activeDesign?.format === "storymap"
                                    ? () => {
                                        updateSnapshot((s) => ({
                                          ...s,
                                          tabs: s.tabs.map((t) => {
                                            if (
                                              t.id !== activeDocsId ||
                                              !t.design ||
                                              t.design.format !== "storymap"
                                            )
                                              return t;
                                            return {
                                              ...t,
                                              design: {
                                                ...t.design,
                                                storymapHighlightCitations:
                                                  !t.design
                                                    .storymapHighlightCitations,
                                              },
                                            };
                                          }),
                                        }));
                                      }
                                    : undefined
                                }
                                onToast={toast}
                                onOpenCitationSource={(c) => {
                                  openCitationSource(
                                    c,
                                    activeDocsId || undefined,
                                  );
                                }}
                              />
                            );
                          })()}
                        </div>
                      ) : paneTab.type === "search-ai" ? (
                        <div className="relative min-h-0 flex-1 overflow-hidden bg-white">
                          <SearchAiWorkspaceTab
                            projectId={project.id}
                            session={
                              paneTab.searchAi ||
                              emptySearchAiTab().searchAi!
                            }
                            projectLayers={project.layers || []}
                            libraryFolders={snapshot.libraryFolders || []}
                            testSample={{
                              mode:
                                snapshot.searchAiTestSampleMode === "absolute"
                                  ? "absolute"
                                  : "percent",
                              percent:
                                typeof snapshot.searchAiTestSamplePercent ===
                                "number"
                                  ? snapshot.searchAiTestSamplePercent
                                  : 3,
                              count:
                                typeof snapshot.searchAiTestSampleCount ===
                                "number"
                                  ? snapshot.searchAiTestSampleCount
                                  : 10,
                            }}
                            onLibraryFoldersChange={(next) =>
                              updateSnapshot((s) => ({
                                ...s,
                                libraryFolders: next,
                              }))
                            }
                            onOpenSpreadsheet={(uploadFileId, filename) =>
                              openUploadInTab({
                                id: uploadFileId,
                                filename,
                                kind: "csv",
                              })
                            }
                            onCommitBundle={(entry) =>
                              updateSnapshot((s) => ({
                                ...s,
                                docsAiLibrary: mergeDocsAiLibrary(
                                  s.docsAiLibrary,
                                  [entry],
                                ),
                              }))
                            }
                            onCommitBundles={(entries) =>
                              updateSnapshot((s) => ({
                                ...s,
                                docsAiLibrary: mergeDocsAiLibrary(
                                  s.docsAiLibrary,
                                  entries,
                                ),
                              }))
                            }
                            onOpenLibraryBundle={(entryId) =>
                              openDocsAiLibraryBundle(entryId)
                            }
                            onOpenLibraryFolder={(folderId, opts) =>
                              openDocsAiLibraryFolder(
                                folderId,
                                opts?.focusEntryId,
                                opts?.seedEntries,
                              )
                            }
                            onClearSearchAiJobs={purgeSearchAiJobArtifacts}
                            onToast={toast}
                            onProjectLayersRefresh={() => {
                              void (async () => {
                                try {
                                  const res = await fetch(
                                    `/api/projects/${project.id}`,
                                  );
                                  if (!res.ok) return;
                                  const data = await res.json();
                                  if (data?.layers) {
                                    adoptServerLayers(data.layers);
                                  }
                                } catch {
                                  /* ignore */
                                }
                              })();
                            }}
                            onChange={(next) =>
                              updateSnapshot((s) => ({
                                ...s,
                                tabs: s.tabs.map((t) =>
                                  t.id === paneTab.id
                                    ? { ...t, searchAi: next }
                                    : t,
                                ),
                              }))
                            }
                          />
                        </div>
                      ) : paneTab.type === "docs-ai" && paneTab.docsAi ? (
                        <div className="relative min-h-0 flex-1 overflow-hidden bg-white">
                          {paneTab.docsAi.stage === "library" ? (
                            <BundlesLibraryView
                              folders={snapshot.libraryFolders || []}
                              library={snapshot.docsAiLibrary || []}
                              focusFolderId={
                                paneTab.docsAi.libraryFocusFolderId
                              }
                              contentPane={paneTab.docsAi.contentPane || "list"}
                              onContentPaneChange={(pane) =>
                                updateSnapshot((s) => ({
                                  ...s,
                                  tabs: s.tabs.map((t) =>
                                    t.id === paneTab.id && t.docsAi
                                      ? {
                                          ...t,
                                          docsAi: {
                                            ...t.docsAi,
                                            contentPane: pane,
                                          },
                                        }
                                      : t,
                                  ),
                                }))
                              }
                              onFocusFolder={(folderId) =>
                                updateSnapshot((s) => {
                                  const cur = s.tabs.find(
                                    (t) => t.id === paneTab.id,
                                  )?.docsAi;
                                  if (
                                    !cur ||
                                    cur.libraryFocusFolderId === folderId
                                  ) {
                                    return s;
                                  }
                                  return {
                                    ...s,
                                    tabs: s.tabs.map((t) =>
                                      t.id === paneTab.id && t.docsAi
                                        ? {
                                            ...t,
                                            docsAi: {
                                              ...t.docsAi,
                                              libraryFocusFolderId: folderId,
                                            },
                                          }
                                        : t,
                                    ),
                                  };
                                })
                              }
                              onFoldersChange={(next) =>
                                updateSnapshot((s) => ({
                                  ...s,
                                  libraryFolders: next,
                                }))
                              }
                              onLibraryChange={(next) =>
                                updateSnapshot((s) => ({
                                  ...s,
                                  docsAiLibrary: next,
                                }))
                              }
                              onOpenBundle={(entryId) =>
                                openDocsAiBundleInLibraryTab(paneTab.id, entryId)
                              }
                              onOpenLiveSource={(sourceId) =>
                                openDocsAiLiveSourceInLibraryTab(
                                  paneTab.id,
                                  sourceId,
                                )
                              }
                              activeBundleEntryId={activeLibraryEntryIdForDocsAi(
                                paneTab.docsAi,
                              )}
                              activeSourceId={
                                paneTab.docsAi.contentPane === "read"
                                  ? paneTab.docsAi.activeSourceId
                                  : null
                              }
                              liveCollect={{
                                folderId:
                                  paneTab.docsAi.libraryFocusFolderId || null,
                                selected: paneTab.docsAi.selected || [],
                                bundlesBySourceId:
                                  paneTab.docsAi.bundlesBySourceId || {},
                              }}
                              onToast={toast}
                              onRequestFolderUpload={() => {
                                const folderId =
                                  paneTab.docsAi?.libraryFocusFolderId || null;
                                if (!folderId) {
                                  toast("Choose a folder first");
                                  return;
                                }
                                setUploadFolderId(folderId);
                                setUploadOpen(true);
                              }}
                              onDropFilesIntoFolder={(folderId, files) => {
                                void ingestFilesIntoSourcesFolder(
                                  folderId,
                                  files,
                                );
                              }}
                              researchChats={researchChatFolderLinks(snapshot)}
                              onDeleteFolderTree={deleteSourceFolderTree}
                              onOpenResearchAi={
                      researchEnabled ? openResearchAiFromAddMenu : undefined
                    }
                              huntPane={
                                <DocsAiWorkspaceTab
                                  key={
                                    paneTab.docsAi.activeSourceId ||
                                    "sources-view"
                                  }
                                  projectId={project.id}
                                  embedded
                                  session={huntSessionOverlay(paneTab.docsAi)}
                                  sourceAiBundlePdfs={
                                    snapshot.sourceAiBundlePdfs === true
                                  }
                                  onToast={toast}
                                  folders={snapshot.libraryFolders || []}
                                  citationDestFolderId={
                                    snapshot.citationDestFolderId ?? null
                                  }
                                  onCitationDestFolderIdChange={(id) =>
                                    updateSnapshot((s) => ({
                                      ...s,
                                      citationDestFolderId: id,
                                    }))
                                  }
                                  onOpenSatelliteBundle={
                                    openSatelliteDocsAiBundle
                                  }
                                  onExitToLibrary={() =>
                                    updateSnapshot((s) => ({
                                      ...s,
                                      tabs: s.tabs.map((t) =>
                                        t.id === paneTab.id && t.docsAi
                                          ? {
                                              ...t,
                                              docsAi: {
                                                ...t.docsAi,
                                                contentPane: "list",
                                                stage: "library",
                                              },
                                            }
                                          : t,
                                      ),
                                    }))
                                  }
                                  onBackToCollect={() =>
                                    updateSnapshot((s) => ({
                                      ...s,
                                      tabs: s.tabs.map((t) =>
                                        t.id === paneTab.id && t.docsAi
                                          ? {
                                              ...t,
                                              docsAi: {
                                                ...t.docsAi,
                                                contentPane: "hunt",
                                                stage: "library",
                                              },
                                            }
                                          : t,
                                      ),
                                    }))
                                  }
                                  {...citationOverlayBindings(
                                    paneTab.docsAi.sourceDocsTabId,
                                  )}
                                  onChange={(next) =>
                                    updateSnapshot((s) => {
                                      const current = s.tabs.find(
                                        (t) => t.id === paneTab.id,
                                      )?.docsAi;
                                      if (!current) return s;
                                      const resolved =
                                        typeof next === "function"
                                          ? next(current)
                                          : next;
                                      return {
                                        ...s,
                                        tabs: s.tabs.map((t) =>
                                          t.id === paneTab.id
                                            ? {
                                                ...t,
                                                docsAi:
                                                  mergeEmbeddedLibraryDocsAi(
                                                    current,
                                                    resolved,
                                                  ),
                                              }
                                            : t,
                                        ),
                                      };
                                    })
                                  }
                                  onCommitLibrary={(entries) => {
                                    if (!entries.length) return;
                                    const folderId =
                                      paneTab.docsAi?.libraryFocusFolderId ||
                                      null;
                                    updateSnapshot((s) => ({
                                      ...s,
                                      docsAiLibrary: mergeDocsAiLibraryIntoFolder(
                                        s.docsAiLibrary,
                                        entries,
                                        folderId,
                                      ),
                                    }));
                                  }}
                                  onCite={(payload) =>
                                    citeQuoteToDocs({
                                      ...payload,
                                      targetDocsTabId:
                                        paneTab.docsAi?.sourceDocsTabId,
                                    })
                                  }
                                />
                              }
                            />
                          ) : (
                          <DocsAiWorkspaceTab
                            projectId={project.id}
                            session={paneTab.docsAi}
                            sourceAiBundlePdfs={
                              snapshot.sourceAiBundlePdfs === true
                            }
                            onToast={toast}
                            onOpenSatelliteBundle={openSatelliteDocsAiBundle}
                            {...citationOverlayBindings(
                              paneTab.docsAi.sourceDocsTabId,
                            )}
                            onChange={(next) =>
                              updateSnapshot((s) => {
                                const current = s.tabs.find(
                                  (t) => t.id === paneTab.id,
                                )?.docsAi;
                                if (!current) return s;
                                const resolved =
                                  typeof next === "function"
                                    ? next(current)
                                    : next;
                                return {
                                  ...s,
                                  tabs: s.tabs.map((t) =>
                                    t.id === paneTab.id
                                      ? { ...t, docsAi: resolved }
                                      : t,
                                  ),
                                };
                              })
                            }
                            onCommitLibrary={(entries) => {
                              if (!entries.length) return;
                              const folderId =
                                paneTab.docsAi?.libraryFocusFolderId || null;
                              updateSnapshot((s) => ({
                                ...s,
                                docsAiLibrary: mergeDocsAiLibraryIntoFolder(
                                  s.docsAiLibrary,
                                  entries,
                                  folderId,
                                ),
                              }));
                            }}
                            onClearLibrary={() => {
                              updateSnapshot((s) => ({
                                ...s,
                                docsAiLibrary: [],
                              }));
                            }}
                            onCite={(payload) =>
                              citeQuoteToDocs({
                                ...payload,
                                targetDocsTabId:
                                  paneTab.docsAi?.sourceDocsTabId,
                              })
                            }
                          />
                          )}
                        </div>
                      ) : paneTab.type === "research-ai" ? (
                        <div className="relative min-h-0 flex-1 overflow-hidden bg-white">
                          <ResearchAiWorkspaceTab
                            tabId={paneTab.id}
                            projectId={project.id}
                            defaultResearchEffort={
                              snapshot.researchEffort === "quick" ||
                              snapshot.researchEffort === "deep"
                                ? snapshot.researchEffort
                                : "standard"
                            }
                            session={normalizeResearchAiSession(
                              paneTab.researchAi,
                            )}
                            folders={snapshot.libraryFolders || []}
                            library={snapshot.docsAiLibrary || []}
                            onLibraryChange={(next) =>
                              updateSnapshot((s) => ({
                                ...s,
                                docsAiLibrary:
                                  typeof next === "function"
                                    ? next(s.docsAiLibrary || [])
                                    : next,
                              }))
                            }
                            onFoldersChange={(next) =>
                              updateSnapshot((s) => ({
                                ...s,
                                libraryFolders:
                                  typeof next === "function"
                                    ? next(s.libraryFolders || [])
                                    : next,
                              }))
                            }
                            onOpenBundlesLibrary={openSourceAiFromAddMenu}
                            onToast={toast}
                            onCite={citeQuoteToDocs}
                            citationDestFolderId={
                              snapshot.citationDestFolderId ?? null
                            }
                            onCitationDestFolderIdChange={(id) =>
                              updateSnapshot((s) => ({
                                ...s,
                                citationDestFolderId: id,
                              }))
                            }
                            onDeleteChatAndFolder={deleteResearchChatAndFolder}
                            onChange={(next) =>
                              updateSnapshot((s) => {
                                const current = normalizeResearchAiSession(
                                  s.tabs.find((t) => t.id === paneTab.id)
                                    ?.researchAi,
                                );
                                const resolved =
                                  typeof next === "function"
                                    ? next(current)
                                    : next;
                                return {
                                  ...s,
                                  tabs: s.tabs.map((t) =>
                                    t.id === paneTab.id
                                      ? { ...t, researchAi: resolved }
                                      : t,
                                  ),
                                };
                              })
                            }
                          />
                        </div>
                      ) : (
                        <div className="flex min-h-0 flex-1 items-center justify-center bg-white text-[11px] text-zinc-500">
                          {paneTab.title}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : null}

            <div className="relative flex min-h-0 flex-1 flex-col">
            {(() => {
              const keep = designKeepTab;
              if (!keep?.design || joinedHasMap) return null;
              const tab = keep;
              const designDoc = keep.design;
              return (
              <div
                key={tab.id}
                data-design-keep-alive={designSurfaceFront ? "front" : "parked"}
                aria-hidden={designSurfaceFront ? undefined : true}
                className={
                  designSurfaceFront
                    ? "relative min-h-0 flex-1 overflow-hidden bg-white"
                    : "pointer-events-none absolute inset-0 z-0 overflow-hidden opacity-0 [content-visibility:hidden]"
                }
                ref={(el) => {
                  if (designSurfaceFront) designCaptureRef.current = el;
                }}
              >
                <DesignWorkspaceTab
                  document={
                    designSurfaceFront
                      ? previewDesignDoc ||
                        workflowRunState?.layoutDoc ||
                        designDoc
                      : designDoc
                  }
                  tabId={tab.id}
                  initialPresent={
                    initialPresent &&
                    tab.id === initialDesignTabId &&
                    tab.design?.format === "presentation"
                  }
                  initialExport={
                    tab.id === initialDesignTabId ? initialExport : null
                  }
                  tabTitle={tab.title}
                  onSyncTabTitle={(title) =>
                    syncDesignTabTitleFromStorymap(tab.id, title)
                  }
                  projectName={project.name}
                  editorLibrary={snapshot.editorLibrary || []}
                  onEditorLibraryChange={(next) =>
                    updateSnapshot((s) => ({
                      ...s,
                      editorLibrary: next,
                    }))
                  }
                  onOpenEditor={
                    tab.design?.format === "docs"
                      ? () => openEditorFromDocs(tab.id)
                      : undefined
                  }
                  onOpenDocsAi={
                    tab.design
                      ? () => openDocsAiFromDocs(tab.id)
                      : undefined
                  }
                  onOpenDesignFolder={
                    tab.design
                      ? () => openDesignTabFolder(tab.id)
                      : undefined
                  }
                  onOpenCitationsTab={() => openCitationsTab(tab.id)}
                  onOpenCitationSource={(c) => openCitationSource(c, tab.id)}
                  citationsLibrary={snapshot.citationsLibrary || []}
                  onChangeCitationsLibrary={setCitationsLibrary}
                  libraryFolders={snapshot.libraryFolders || []}
                  dynamicCtx={{
                    projectName: project.name,
                    description: project.description,
                    createdAt: project.created_at,
                    updatedAt: project.updated_at,
                    countyName:
                      activePreviewInstance?.countyName ||
                      project.county_name,
                    boundaryType: project.boundary_type,
                    mode: project.mode,
                    credits: "© OpenFreeMap · © OpenStreetMap",
                  }}
                  embedMaps={previewEmbedMaps}
                  pickerMaps={contentsVisibleMapBlocks(snapshot)}
                  embedAssets={snapshot.tabs.flatMap((t) => t.otherBlocks)}
                  previewAssetRows={previewAssetRowsForTab}
                  workflowCaptureKey={previewCaptureKey}
                  workflowMapAutoFit={workflowMapAutoFit}
                  mapOverlays={previewOverlays}
                  showMapLabels={snapshot.mapUi?.showMapLabels !== false}
                  hideOutsideStudyArea={Boolean(
                    snapshot.mapUi?.hideOutsideStudyArea,
                  )}
                  designZoomStepped={snapshot.designZoomStepped !== false}
                  docsShowWordCount={snapshot.docsShowWordCount !== false}
                  spellCheckEnabled={snapshot.spellCheckEnabled !== false}
                  showAutomationHints={snapshot.showAutomationHints === true}
                  studyArea={previewStudyArea}
                  savedMapViews={snapshot.savedMapViews || []}
                  mapCamera={snapshot.mapCamera}
                  workflowsUnavailable={workflowsUnavailable}
                  workflowsUnavailableReason={workflowsUnavailableReason}
                  workflowBoundId={
                    designDoc.workflowTemplate?.workflowId || null
                  }
                  workflowRunning={workflowUiLocked}
                  exportModeForced={workflowExportCapturing}
                  onCreateWorkflow={() => {
                    if (workflowsUnavailable) {
                      toast(workflowsUnavailableReason);
                      return;
                    }
                    if (
                      tab.design?.format === "storymap" ||
                      tab.design?.format === "docs" ||
                      tab.design?.format === "editor"
                    ) {
                      toast(
                        "Docs, Storymaps, And Editor Do Not Support Workflow — Use Frame Or Presentation",
                      );
                      return;
                    }
                    const mapTab =
                      snapshot.tabs.find((t) => t.type === "map") || null;
                    const { conditionsByBlockId, conditionTargetsByBlockId } =
                      snapshotMapTabConditions(mapTab?.layerBlocks || []);
                    const { definition, binding } = createWorkflowFromDesign({
                      project,
                      designTabId: tab.id,
                      format: tab.design!.format,
                      mapTabId: mapTab?.id,
                      snapshot,
                      symbologyByLayerKey: (() => {
                        const merged: Record<string, LayerStyleSpec> = {
                          ...(snapshot.mapUi?.layerStyles || {}),
                        };
                        for (const m of mapTab?.mapBlocks || []) {
                          Object.assign(merged, m.layerStyles || {});
                        }
                        return merged;
                      })(),
                      conditionsByBlockId,
                      conditionTargetsByBlockId,
                    });
                    updateSnapshot((s) => ({
                      ...s,
                      workflows: [...(s.workflows || []), definition],
                      activeWorkflowId: definition.id,
                      tabs: s.tabs.map((t) =>
                        t.id === tab.id && t.design
                          ? {
                              ...t,
                              design: {
                                ...t.design,
                                workflowTemplate: binding,
                                workflowTemplatePending: false,
                                ...(t.design.format === "presentation" &&
                                definition.exportSettings.templateSlideIds
                                  ?.length
                                  ? {
                                      slides: (t.design.slides || []).map(
                                        (slide) => ({
                                          ...slide,
                                          isWorkflowTemplate:
                                            definition.exportSettings.templateSlideIds!.includes(
                                              slide.id,
                                            ),
                                        }),
                                      ),
                                    }
                                  : {}),
                              },
                            }
                          : t,
                      ),
                    }));
                    persistWorkflowToLibrary(definition, project);
                    if (snapshot.showAutomationHints === true) {
                      setWorkflowRemindPending(true);
                    }
                    toast("Workflow Created — Scope Opened");
                  }}
                  onFlushSave={flushWorkspaceSave}
                  onToggleBoardAssetShare={toggleBoardAssetShare}
                  onPatchBoardFigure={(figureBlockId, patch) =>
                    patchBoardAssetById(figureBlockId, patch)
                  }
                  onBoardMapStyleChange={(mapId, layerId, style) => {
                    updateSnapshot((s) =>
                      writeMapLayerStyleSynced(s, mapId, layerId, style),
                    );
                  }}
                  onOpenWorkflow={() => {
                    const wid = tab.design?.workflowTemplate?.workflowId;
                    if (!wid) {
                      toast("No Workflow Bound To This Design");
                      return;
                    }
                    const def = (snapshot.workflows || []).find(
                      (w) => w.id === wid,
                    );
                    if (!def) {
                      toast("Workflow Not Found In This Project");
                      return;
                    }
                    const mapTab =
                      snapshot.tabs.find(
                        (t) => t.id === def.analytical.mapTabId,
                      ) ||
                      snapshot.tabs.find((t) => t.type === "map") ||
                      null;
                    const templateStudyAreaKey =
                      def.scope.studyAreas.find((s) => s.kind === "project")
                        ?.key ||
                      def.scope.studyAreas[0]?.key ||
                      null;
                    const recipe = snapshotWorkflowRecipe({
                      snapshot,
                      designTabId: def.template.designTabId || tab.id,
                      mapTabId: mapTab?.id,
                      templateStudyAreaKey,
                    });
                    updateSnapshot((s) => {
                      const workflows = (s.workflows || []).map((w) => {
                        if (w.id !== wid || !recipe) return w;
                        return {
                          ...w,
                          template: {
                            ...w.template,
                            recipeSnapshot: recipe,
                          },
                          analytical: {
                            ...w.analytical,
                            blockRefs: recipe.blockRefs,
                            symbologyByLayerKey: recipe.symbologyByLayerKey,
                            conditionsByBlockId: recipe.conditionsByBlockId,
                            conditionTargetsByBlockId:
                              recipe.conditionTargetsByBlockId,
                          },
                        };
                      });
                      return {
                        ...s,
                        workflows,
                        activeWorkflowId: wid,
                      };
                    });
                    setWorkflowPreviewSession(null);
                    setWorkflowRunState(null);
                    setWorkflowPreviewGeo({});
                    setWorkflowPreviewAssetRows({});
                    toast(
                      recipe
                        ? "Workflow Opened — Recipe Resynced From Maps"
                        : "Workflow Scope Opened",
                    );
                  }}
                  onSaveStaticTemplate={(meta) => {
                    void saveDesignAsStaticTemplate({
                      project,
                      doc: tab.design!,
                      ...meta,
                    }).then(() => {
                      toast("Saved To Home → Templates");
                    });
                  }}
                  onBindWorkflowVariable={(payload) => {
                    const wid = tab.design?.workflowTemplate?.workflowId;
                    if (!wid) return;
                    updateSnapshot((s) => {
                      const def = (s.workflows || []).find((w) => w.id === wid);
                      if (!def) return s;
                      const next = addVariableToWorkflow(
                        def,
                        {
                          key: payload.key,
                          label: payload.label,
                          source: payload.source,
                          metadataField: payload.metadataField,
                          derivedConfig: payload.derivedConfig,
                          required: payload.required,
                        },
                        { prefillStudyArea: payload.prefillStudyArea },
                      );
                      return {
                        ...s,
                        workflows: (s.workflows || []).map((w) =>
                          w.id === wid ? next : w,
                        ),
                        activeWorkflowId: wid,
                      };
                    });
                  }}
                  bindLayers={(project.layers || []).map((l) => ({
                    id: l.id,
                    title: l.display_title,
                    fields: Object.keys(
                      geojsonByLayer[l.id]?.features?.[0]?.properties || {},
                    ),
                    fieldAliases: l.field_aliases || undefined,
                  }))}
                  useFieldAlias={useFieldAlias}
                  projectId={project.id}
                  canRestoreHistory
                  geojsonByLayer={geojsonByLayer}
                  csvColumnsByLayer={workspaceSheetColumnsByLayer(snapshot)}
                  onOpenUpload={() => setUploadOpen(true)}
                  onOpenUploadTab={openUploadInTab}
                  onChange={(doc) => {
                    if (workflowPreviewSession?.activeRowId) {
                      const rowId = workflowPreviewSession.activeRowId;
                      setWorkflowPreviewSession((s) =>
                        s ? patchRowInstanceLayout(s, rowId, doc) : s,
                      );
                      setWorkflowRunState((prev) =>
                        prev ? { ...prev, layoutDoc: doc } : prev,
                      );
                      return;
                    }
                    if (workflowRunState) return;
                    updateSnapshot((s) => ({
                      ...s,
                      tabs: s.tabs.map((t) =>
                        t.id === tab.id ? { ...t, design: doc } : t,
                      ),
                    }));
                  }}
                  onToast={toast}
                  measurementSystem={
                    snapshot.measurementSystem === "metric" ? "metric" : "imperial"
                  }
                />
              </div>
              );
            })()}
            {(() => {
              const keep = sheetsKeepTab;
              if (!keep || keep.type !== "clean-ai" || joinedHasMap) return null;
              const copying =
                deriveFill != null &&
                !deriveFill.done &&
                keep.cleanAi != null &&
                sheetSessionLinksToLayer(keep.cleanAi, deriveFill.layerId)
                  ? deriveFill
                  : null;
              const copyPct =
                copying && copying.total > 0
                  ? Math.min(
                      99,
                      Math.max(
                        0,
                        Math.round((copying.scanned / copying.total) * 100),
                      ),
                    )
                  : 0;
              return (
              <div
                key={keep.id}
                data-sheets-keep-alive={sheetsSurfaceFront ? "front" : "parked"}
                aria-hidden={sheetsSurfaceFront ? undefined : true}
                className={
                  (sheetsSurfaceFront
                    ? "relative min-h-0 flex-1 overflow-hidden bg-white"
                    : "pointer-events-none absolute inset-0 z-0 overflow-hidden opacity-0 [content-visibility:hidden]") +
                  " flex flex-col"
                }
              >
                {copying ? (
                  <div className="flex h-7 shrink-0 items-center gap-2 border-b border-zinc-200 bg-white px-3">
                    <div
                      className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-zinc-200"
                      role="progressbar"
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={copyPct}
                      aria-label="Copying matching rows"
                    >
                      <div
                        className="h-full bg-[var(--accent)] transition-[width] duration-300"
                        style={{ width: `${copyPct}%` }}
                      />
                    </div>
                    <span className="shrink-0 text-[10px] tabular-nums text-zinc-600">
                      {copying.note
                        ? copying.note
                        : `${copyPct}% · ${copying.copied.toLocaleString()} rows`}
                    </span>
                  </div>
                ) : null}
                <div className="relative min-h-0 flex-1 overflow-hidden">
                <div
                  className={
                    copying
                      ? "h-full min-h-0 select-none"
                      : "h-full min-h-0"
                  }
                  inert={copying ? true : undefined}
                >
                <FloatingPaneHost visible={sheetsSurfaceFront}>
                <SheetWorkspaceTab
                  key={keep.id}
                  session={
                    keep.cleanAi ||
                    emptySheetTab().cleanAi ||
                    emptySheetTab({ title: keep.title }).cleanAi!
                  }
                  projectId={project.id}
                  rowStreaming={copying != null}
                  rowStream={copying ? copying.tick : 0}
                  projectLayers={(project.layers || []).map((l) => ({
                    ...l,
                    geometry_kind:
                      l.geometry_kind ||
                      resolvePickerGeometryKind(
                        l,
                        snapshot,
                        geojsonByLayer[l.id],
                      ),
                  }))}
                  workspaceLayerIds={[
                    ...projectLayerIdsInWorkspace(snapshot),
                  ]}
                  mapLayerIds={[...projectLayerIdsOnAllMapStacks(snapshot)]}
                  mapGeojsonByLayer={
                    geojsonByLayer as Record<
                      string,
                      FeatureCollection | undefined
                    >
                  }
                  useFieldAlias={useFieldAlias}
                  preferNominatim={snapshot.locateProvider === "nominatim"}
                  onToast={toast}
                  onDeriveLayer={deriveFromStackLayer}
                  onBackingLayerRemoved={(layerId) => {
                    forgetProjectLayer(layerId);
                    toast("That dataset was removed");
                  }}
                  onMoveToMap={moveLayerToMap}
                  onQuickSummary={openQuickAnalysis}
                  toolboxOpen={
                    snapshot.panes?.["spatial-tools"]?.placement === "floating"
                  }
                  onOpenToolbox={() => {
                    const layerId =
                      keep.cleanAi?.outputLayerId ||
                      keep.cleanAi?.sources[0]?.projectLayerId ||
                      null;
                    toggleToolboxFromSheet(layerId);
                  }}
                  pendingSheetJob={
                    snapshot.activeTabId === keep.id ? pendingSheetJob : null
                  }
                  onPendingSheetJobHandled={clearPendingSheetJob}
                  onExportChart={(field, chartType, valueField, opts) => {
                    const layerId =
                      keep.cleanAi?.outputLayerId ||
                      keep.cleanAi?.sources[0]?.projectLayerId ||
                      "";
                    if (!layerId && !opts?.snapshotRows?.length) {
                      toast("Insert Layer first to chart this dataset");
                      return;
                    }
                    const id = createChartAsset(
                      layerId,
                      keep.title,
                      field,
                      chartType,
                      valueField,
                      null,
                      opts,
                    );
                    if (id) toast(`Chart · ${chartType || "bar"} saved to board`);
                  }}
                  onSaveFigure={(opts) => {
                    const layerId =
                      keep.cleanAi?.outputLayerId ||
                      keep.cleanAi?.sources[0]?.projectLayerId;
                    if (!layerId) {
                      toast("Insert Layer first to save a figure");
                      return;
                    }
                    const id = createFigureAsset(layerId, keep.title, opts);
                    if (id)
                      toast(
                        "Figure saved to board — Insert → Figure in Design",
                      );
                  }}
                  onMoveRowsToWorkspace={(opts) => {
                    const layerId =
                      keep.cleanAi?.outputLayerId ||
                      keep.cleanAi?.sources[0]?.projectLayerId ||
                      "";
                    if (!layerId && !opts.rows.length) {
                      toast("Insert Layer first to move rows to the board");
                      return;
                    }
                    addTableAsset(layerId, keep.title, {
                      visibleFields: opts.visibleFields,
                      snapshotRows: opts.rows,
                      selectionCriteria: opts.selectionCriteria,
                    });
                  }}
                  onFocusRowOnMap={focusSheetRowOnMap}
                  locateActive={sheetLocate && keep.id === snapshot.activeTabId}
                  onLocateActiveChange={(on) => {
                    if (on) setSheetLocate(true);
                    else exitAttrLocate();
                  }}
                  focusedMapRowId={sheetMapFocus?.rowId ?? null}
                  onClearRowMapFocus={() => setSheetMapFocus(null)}
                  workbookTabId={keep.id}
                  initialVisualId={
                    keep.id === initialDesignTabId ? initialVisualId : null
                  }
                  canRestoreHistory
                  designTabs={snapshot.tabs
                    .filter((t) => t.type === "design")
                    .map((t) => ({
                      id: t.id,
                      title: (t.title || "Design").trim() || "Design",
                    }))}
                  onInsertVisual={(asset, designTabId) => {
                    const layerId =
                      keep.cleanAi?.outputLayerId ||
                      keep.cleanAi?.sources[0]?.projectLayerId;
                    if (!layerId) {
                      toast("Insert Layer first to place this visual");
                      return;
                    }
                    if (asset.kind === "stats" && asset.measure) {
                      const id = createFigureAsset(layerId, asset.title, {
                        field: asset.field,
                        measure: asset.measure,
                        excludeBlank: asset.excludeBlank,
                      });
                      if (id) sendFigureBlockToDesign(id, designTabId);
                      return;
                    }
                    if (asset.viz && asset.viz !== "table") {
                      const id = createChartAsset(
                        layerId,
                        asset.title,
                        asset.field,
                        asset.viz as ChartType,
                        asset.valueField,
                        null,
                        {
                          excludeBlank: asset.excludeBlank,
                          style: asset.style,
                        },
                      );
                      if (id) sendChartBlockToDesign(id, designTabId);
                      return;
                    }
                    toast("Open this table visual and save it before inserting it");
                  }}
                  workbookTabs={snapshot.tabs
                    .filter((t) => t.type === "clean-ai")
                    .map((t) => ({
                      id: t.id,
                      title:
                        (t.title || t.cleanAi?.title || "Sheet").trim() ||
                        "Sheet",
                      sheetCount:
                        t.id === keep.id
                          ? keep.cleanAi?.sheets?.length || 1
                          : t.cleanAi?.sheets?.length || 1,
                    }))}
                  onTransferSheet={transferSheetToWorkbook}
                  onSheetRenamed={(name) => {
                    const layerId =
                      keep.cleanAi?.sheets?.find(
                        (sh) => sh.id === keep.cleanAi?.activeSheetId,
                      )?.outputLayerId ||
                      keep.cleanAi?.outputLayerId ||
                      keep.cleanAi?.sources[0]?.projectLayerId;
                    if (!layerId) return;
                    applyProjectLayerTitle(layerId, name, { unique: false });
                  }}
                  compactMapSplit={viewMode === "split"}
                  mapFeaturePick={sheetMapFeaturePick}
                  onMapFeaturePickConsumed={() =>
                    setSheetMapFeaturePick(null)
                  }
                  onEditValuesMapState={setSheetEditValuesMap}
                  onChange={(next, opts) =>
                    updateSnapshot(
                      (s) => ({
                        ...s,
                        tabs: s.tabs.map((t) => {
                          if (t.id !== keep.id) return t;
                          const titleRaw =
                            typeof next.title === "string"
                              ? next.title
                              : t.title || SHEET_DEFAULT_TITLE;
                          return {
                            ...t,
                            title: titleRaw,
                            cleanAi: {
                              ...next,
                              title: titleRaw,
                            },
                          };
                        }),
                      }),
                      {
                        history:
                          opts?.history === false
                            ? false
                            : opts?.history === "coalesce"
                              ? "coalesce"
                              : true,
                      },
                    )
                  }
                  onSaveAsLayer={persistSheetLayer}
                />
                </FloatingPaneHost>
                </div>
                </div>
              </div>
              );
            })()}
            {joinedPair && joinLeftTab && joinRightTab && !joinedHasMap
              ? null
              : designSurfaceFront || sheetsSurfaceFront
                ? null
              : !joinedHasMap &&
              tab.type === "upload" &&
              tab.uploadFileId ? (
              <div className="relative min-h-0 flex-1 overflow-hidden bg-[#f3f4f6]">
                <UploadWorkspaceTab
                  projectId={project.id}
                  uploadFileId={tab.uploadFileId}
                  uploadKind={tab.uploadKind}
                  uploadFilename={tab.uploadFilename}
                  onToast={toast}
                  libraryEntryId={
                    (snapshot.docsAiLibrary || []).find(
                      (e) => e.uploadFileId === tab.uploadFileId,
                    )?.id
                  }
                  sourceFolderId={
                    (snapshot.docsAiLibrary || []).find(
                      (e) => e.uploadFileId === tab.uploadFileId,
                    )?.folderId ?? null
                  }
                  onCiteQuote={citeQuoteToDocs}
                  {...citationOverlayBindings()}
                />
              </div>
            ) : !joinedHasMap && tab.type === "search-ai" ? (
              <div className="relative min-h-0 flex-1 overflow-hidden bg-white">
                <SearchAiWorkspaceTab
                  projectId={project.id}
                  session={tab.searchAi || emptySearchAiTab().searchAi!}
                  projectLayers={project.layers || []}
                  mapTargets={listProjectMapBlockTargets(snapshot)}
                  libraryFolders={snapshot.libraryFolders || []}
                  testSample={{
                    mode:
                      snapshot.searchAiTestSampleMode === "absolute"
                        ? "absolute"
                        : "percent",
                    percent:
                      typeof snapshot.searchAiTestSamplePercent === "number"
                        ? snapshot.searchAiTestSamplePercent
                        : 3,
                    count:
                      typeof snapshot.searchAiTestSampleCount === "number"
                        ? snapshot.searchAiTestSampleCount
                        : 10,
                  }}
                  onLibraryFoldersChange={(next) =>
                    updateSnapshot((s) => ({ ...s, libraryFolders: next }))
                  }
                  onOpenSpreadsheet={(uploadFileId, filename) =>
                    openUploadInTab({
                      id: uploadFileId,
                      filename,
                      kind: "csv",
                    })
                  }
                  onCommitBundle={(entry) =>
                    updateSnapshot((s) => ({
                      ...s,
                      docsAiLibrary: mergeDocsAiLibrary(s.docsAiLibrary, [
                        entry,
                      ]),
                    }))
                  }
                  onCommitBundles={(entries) =>
                    updateSnapshot((s) => ({
                      ...s,
                      docsAiLibrary: mergeDocsAiLibrary(
                        s.docsAiLibrary,
                        entries,
                      ),
                    }))
                  }
                  onOpenLibraryBundle={(entryId) =>
                    openDocsAiLibraryBundle(entryId)
                  }
                  onOpenLibraryFolder={(folderId, opts) =>
                    openDocsAiLibraryFolder(
                      folderId,
                      opts?.focusEntryId,
                      opts?.seedEntries,
                    )
                  }
                  onClearSearchAiJobs={purgeSearchAiJobArtifacts}
                  onToast={toast}
                  onProjectLayersRefresh={() => {
                    void (async () => {
                      try {
                        const res = await fetch(`/api/projects/${project.id}`);
                        if (!res.ok) return;
                        const data = await res.json();
                        if (data?.layers) {
                          adoptServerLayers(data.layers);
                        }
                      } catch {
                        /* ignore */
                      }
                    })();
                  }}
                  onAttachLayerToMap={(layer, mapBlockId) => {
                    setProject((p) => {
                      const layers = p.layers || [];
                      if (layers.some((l) => l.id === layer.id)) {
                        return {
                          ...p,
                          layers: layers.map((l) =>
                            l.id === layer.id ? { ...l, ...layer } : l,
                          ),
                        };
                      }
                      return { ...p, layers: [...layers, layer] };
                    });
                    updateSnapshot((s) => {
                      let next = s;
                      let targetId = mapBlockId;
                      const exists = listProjectMapBlockTargets(next).some(
                        (t) => t.mapBlockId === targetId,
                      );
                      if (!targetId || !exists) {
                        const id = `map-${Date.now().toString(36)}`;
                        const tabTitle = uniqueWorkspaceTabTitle(
                          untitledWorkspaceTabTitle("Map"),
                          workspaceTabTitles(next),
                        );
                        const mapTitle = uniqueMapBlockTitle(
                          "Map",
                          projectMapBlockTitles(next),
                        );
                        const mb = createMapBlockForSnapshot(next, 0, mapTitle);
                        targetId = mb.id;
                        next = {
                          ...next,
                          tabs: [
                            ...next.tabs,
                            {
                              ...emptyMapTab(id),
                              title: tabTitle,
                              closable: true,
                              mapBlocks: [mb],
                            },
                          ],
                          activeTabId: id,
                          activeMapBlockId: mb.id,
                        };
                      } else {
                        const target = listProjectMapBlockTargets(next).find(
                          (t) => t.mapBlockId === targetId,
                        );
                        if (target) {
                          next = {
                            ...next,
                            activeTabId: target.tabId,
                            activeMapBlockId: target.mapBlockId,
                          };
                        }
                      }
                      return attachProjectLayerToMapBlock(
                        next,
                        layer,
                        targetId,
                      );
                    });
                    toast("Layer added to map");
                  }}
                  onChange={(next) =>
                    updateSnapshot((s) => ({
                      ...s,
                      tabs: s.tabs.map((t) =>
                        t.id === tab.id ? { ...t, searchAi: next } : t,
                      ),
                    }))
                  }
                />
              </div>
            ) : !joinedHasMap && tab.type === "docs-ai" && tab.docsAi ? (
              <div className="relative min-h-0 flex-1 overflow-hidden bg-white">
                {tab.docsAi.stage === "library" ? (
                  <BundlesLibraryView
                    folders={snapshot.libraryFolders || []}
                    library={snapshot.docsAiLibrary || []}
                    focusFolderId={tab.docsAi.libraryFocusFolderId}
                    contentPane={tab.docsAi.contentPane || "list"}
                    onContentPaneChange={(pane) =>
                      updateSnapshot((s) => ({
                        ...s,
                        tabs: s.tabs.map((t) =>
                          t.id === tab.id && t.docsAi
                            ? {
                                ...t,
                                docsAi: { ...t.docsAi, contentPane: pane },
                              }
                            : t,
                        ),
                      }))
                    }
                    onFocusFolder={(folderId) =>
                      updateSnapshot((s) => {
                        const cur = s.tabs.find((t) => t.id === tab.id)?.docsAi;
                        if (!cur || cur.libraryFocusFolderId === folderId) {
                          return s;
                        }
                        return {
                          ...s,
                          tabs: s.tabs.map((t) =>
                            t.id === tab.id && t.docsAi
                              ? {
                                  ...t,
                                  docsAi: {
                                    ...t.docsAi,
                                    libraryFocusFolderId: folderId,
                                  },
                                }
                              : t,
                          ),
                        };
                      })
                    }
                    onFoldersChange={(next) =>
                      updateSnapshot((s) => ({
                        ...s,
                        libraryFolders: next,
                      }))
                    }
                    onLibraryChange={(next) =>
                      updateSnapshot((s) => ({
                        ...s,
                        docsAiLibrary: next,
                      }))
                    }
                    onOpenBundle={(entryId) =>
                      openDocsAiBundleInLibraryTab(tab.id, entryId)
                    }
                    onOpenLiveSource={(sourceId) =>
                      openDocsAiLiveSourceInLibraryTab(tab.id, sourceId)
                    }
                    activeBundleEntryId={activeLibraryEntryIdForDocsAi(
                      tab.docsAi,
                    )}
                    activeSourceId={
                      tab.docsAi.contentPane === "read"
                        ? tab.docsAi.activeSourceId
                        : null
                    }
                    liveCollect={{
                      folderId: tab.docsAi.libraryFocusFolderId || null,
                      selected: tab.docsAi.selected || [],
                      bundlesBySourceId: tab.docsAi.bundlesBySourceId || {},
                    }}
                    onToast={toast}
                    onRequestFolderUpload={() => {
                      const folderId =
                        tab.docsAi?.libraryFocusFolderId || null;
                      if (!folderId) {
                        toast("Choose a folder first");
                        return;
                      }
                      setUploadFolderId(folderId);
                      setUploadOpen(true);
                    }}
                    onDropFilesIntoFolder={(folderId, files) => {
                      void ingestFilesIntoSourcesFolder(folderId, files);
                    }}
                    researchChats={researchChatFolderLinks(snapshot)}
                    onDeleteFolderTree={deleteSourceFolderTree}
                    onOpenResearchAi={
                      researchEnabled ? openResearchAiFromAddMenu : undefined
                    }
                    huntPane={
                      <DocsAiWorkspaceTab
                        key={tab.docsAi.activeSourceId || "sources-view"}
                        projectId={project.id}
                        embedded
                        session={huntSessionOverlay(tab.docsAi)}
                        sourceAiBundlePdfs={
                          snapshot.sourceAiBundlePdfs === true
                        }
                        onToast={toast}
                        folders={snapshot.libraryFolders || []}
                        citationDestFolderId={
                          snapshot.citationDestFolderId ?? null
                        }
                        onCitationDestFolderIdChange={(id) =>
                          updateSnapshot((s) => ({
                            ...s,
                            citationDestFolderId: id,
                          }))
                        }
                        onOpenSatelliteBundle={openSatelliteDocsAiBundle}
                        onExitToLibrary={() =>
                          updateSnapshot((s) => ({
                            ...s,
                            tabs: s.tabs.map((t) =>
                              t.id === tab.id && t.docsAi
                                ? {
                                    ...t,
                                    docsAi: {
                                      ...t.docsAi,
                                      contentPane: "list",
                                      stage: "library",
                                    },
                                  }
                                : t,
                            ),
                          }))
                        }
                        onBackToCollect={() =>
                          updateSnapshot((s) => ({
                            ...s,
                            tabs: s.tabs.map((t) =>
                              t.id === tab.id && t.docsAi
                                ? {
                                    ...t,
                                    docsAi: {
                                      ...t.docsAi,
                                      contentPane: "hunt",
                                      stage: "library",
                                    },
                                  }
                                : t,
                            ),
                          }))
                        }
                        {...citationOverlayBindings(
                          tab.docsAi?.sourceDocsTabId,
                        )}
                        onChange={(next) =>
                          updateSnapshot((s) => {
                            const current = s.tabs.find((t) => t.id === tab.id)
                              ?.docsAi;
                            if (!current) return s;
                            const resolved =
                              typeof next === "function"
                                ? next(current)
                                : next;
                            return {
                              ...s,
                              tabs: s.tabs.map((t) =>
                                t.id === tab.id
                                  ? {
                                      ...t,
                                      docsAi: mergeEmbeddedLibraryDocsAi(
                                        current,
                                        resolved,
                                      ),
                                    }
                                  : t,
                              ),
                            };
                          })
                        }
                        onCommitLibrary={(entries) => {
                          if (!entries.length) return;
                          const folderId =
                            tab.docsAi?.libraryFocusFolderId || null;
                          updateSnapshot((s) => ({
                            ...s,
                            docsAiLibrary: mergeDocsAiLibraryIntoFolder(
                              s.docsAiLibrary,
                              entries,
                              folderId,
                            ),
                          }));
                        }}
                        onCite={(payload) =>
                          citeQuoteToDocs({
                            ...payload,
                            targetDocsTabId: tab.docsAi?.sourceDocsTabId,
                          })
                        }
                      />
                    }
                  />
                ) : (
                <DocsAiWorkspaceTab
                  projectId={project.id}
                  session={tab.docsAi}
                  sourceAiBundlePdfs={snapshot.sourceAiBundlePdfs === true}
                  onToast={toast}
                  onOpenSatelliteBundle={openSatelliteDocsAiBundle}
                  {...citationOverlayBindings(tab.docsAi?.sourceDocsTabId)}
                  onChange={(next) =>
                    updateSnapshot((s) => {
                      const current = s.tabs.find((t) => t.id === tab.id)
                        ?.docsAi;
                      if (!current) return s;
                      const resolved =
                        typeof next === "function" ? next(current) : next;
                      return {
                        ...s,
                        tabs: s.tabs.map((t) =>
                          t.id === tab.id ? { ...t, docsAi: resolved } : t,
                        ),
                      };
                    })
                  }
                  onCommitLibrary={(entries) => {
                    if (!entries.length) return;
                    const folderId = tab.docsAi?.libraryFocusFolderId || null;
                    updateSnapshot((s) => ({
                      ...s,
                      docsAiLibrary: mergeDocsAiLibraryIntoFolder(
                        s.docsAiLibrary,
                        entries,
                        folderId,
                      ),
                    }));
                  }}
                  onClearLibrary={() => {
                    updateSnapshot((s) => ({
                      ...s,
                      docsAiLibrary: [],
                    }));
                  }}
                  onCite={(payload) =>
                    citeQuoteToDocs({
                      ...payload,
                      targetDocsTabId: tab.docsAi?.sourceDocsTabId,
                    })
                  }
                />
                )}
              </div>
            ) : !joinedHasMap && tab.type === "research-ai" ? (
              <div className="relative min-h-0 flex-1 overflow-hidden bg-white">
                <ResearchAiWorkspaceTab
                  tabId={tab.id}
                  projectId={project.id}
                            defaultResearchEffort={
                              snapshot.researchEffort === "quick" ||
                              snapshot.researchEffort === "deep"
                                ? snapshot.researchEffort
                                : "standard"
                            }
                  session={normalizeResearchAiSession(tab.researchAi)}
                  folders={snapshot.libraryFolders || []}
                  library={snapshot.docsAiLibrary || []}
                  onLibraryChange={(next) =>
                    updateSnapshot((s) => ({
                      ...s,
                      docsAiLibrary:
                        typeof next === "function"
                          ? next(s.docsAiLibrary || [])
                          : next,
                    }))
                  }
                  onFoldersChange={(next) =>
                    updateSnapshot((s) => ({
                      ...s,
                      libraryFolders:
                        typeof next === "function"
                          ? next(s.libraryFolders || [])
                          : next,
                    }))
                  }
                  onOpenBundlesLibrary={openSourceAiFromAddMenu}
                  onToast={toast}
                  onCite={citeQuoteToDocs}
                  citationDestFolderId={snapshot.citationDestFolderId ?? null}
                  onCitationDestFolderIdChange={(id) =>
                    updateSnapshot((s) => ({
                      ...s,
                      citationDestFolderId: id,
                    }))
                  }
                  onDeleteChatAndFolder={deleteResearchChatAndFolder}
                  onChange={(next) =>
                    updateSnapshot((s) => {
                      const current = normalizeResearchAiSession(
                        s.tabs.find((t) => t.id === tab.id)?.researchAi,
                      );
                      const resolved =
                        typeof next === "function" ? next(current) : next;
                      return {
                        ...s,
                        tabs: s.tabs.map((t) =>
                          t.id === tab.id
                            ? { ...t, researchAi: resolved }
                            : t,
                        ),
                      };
                    })
                  }
                />
              </div>
            ) : !joinedHasMap && tab.type === "citations" ? (
              <div className="relative min-h-0 flex-1 overflow-hidden bg-white">
                {(() => {
                  const activeDocsId = resolveCitationsActiveDocsId(
                    snapshot,
                    tab,
                  );
                  const activeDesign = snapshot.tabs.find(
                    (t) => t.id === activeDocsId,
                  )?.design;
                  return (
                    <CitationsWorkspaceTab
                      citations={snapshot.citationsLibrary || []}
                      libraryFolders={snapshot.libraryFolders || []}
                      docsAiLibrary={snapshot.docsAiLibrary || []}
                      citationStyle={
                        activeDesign?.citationStyle ||
                        defaultCitationStyleForFormat(
                          activeDesign?.format || "storymap",
                        )
                      }
                      surface="docs"
                      spatialLayers={citationSpatialLayers(
                        project.layers,
                        snapshot,
                      )}
                      onDeleteFolderTree={deleteSourceFolderTree}
                      onFoldersChange={(next) =>
                        updateSnapshot((s) => ({
                          ...s,
                          libraryFolders: next,
                        }))
                      }
                      linkedChatTitles={(folderId) =>
                        linkedResearchChatTitles(snapshot, folderId)
                      }
                      activeDocsTabId={activeDocsId}
                      controlsSection={tab.citations?.paneSection || "add"}
                      onControlsSectionChange={(paneSection) => {
                        updateSnapshot((s) => ({
                          ...s,
                          tabs: s.tabs.map((t) =>
                            t.id === tab.id
                              ? {
                                  ...t,
                                  citations: {
                                    ...t.citations,
                                    activeDocsTabId:
                                      t.citations?.activeDocsTabId ?? null,
                                    sourceDocsTabId:
                                      t.citations?.sourceDocsTabId ?? null,
                                    paneSection,
                                  },
                                }
                              : t,
                          ),
                        }));
                      }}
                      onChangeCitations={setCitationsLibrary}
                      onChangeStyle={(style) => {
                        if (!activeDocsId) return;
                        updateSnapshot((s) => ({
                          ...s,
                          tabs: s.tabs.map((t) => {
                            if (t.id !== activeDocsId || !t.design) return t;
                            const lib = s.citationsLibrary || [];
                            return {
                              ...t,
                              design: {
                                ...t.design,
                                citationStyle: style,
                                storymap:
                                  applyCitationStyleToStorymap(
                                    t.design.storymap,
                                    style,
                                    lib,
                                  ) ?? t.design.storymap,
                              },
                            };
                          }),
                        }));
                      }}
                      highlightInserted={Boolean(
                        activeDesign?.format === "storymap" &&
                          activeDesign.storymapHighlightCitations,
                      )}
                      onToggleHighlightInserted={
                        activeDocsId && activeDesign?.format === "storymap"
                          ? () => {
                              updateSnapshot((s) => ({
                                ...s,
                                tabs: s.tabs.map((t) => {
                                  if (
                                    t.id !== activeDocsId ||
                                    !t.design ||
                                    t.design.format !== "storymap"
                                  )
                                    return t;
                                  return {
                                    ...t,
                                    design: {
                                      ...t.design,
                                      storymapHighlightCitations:
                                        !t.design.storymapHighlightCitations,
                                    },
                                  };
                                }),
                              }));
                            }
                          : undefined
                      }
                      onToast={toast}
                      onOpenCitationSource={(c) =>
                        openCitationSource(c, activeDocsId)
                      }
                    />
                  );
                })()}
              </div>
            ) : !joinedHasMap &&
              (tab.type === "symbology" ||
                tab.type === "spatial-tools" ||
                tab.type === "attribute-table") ? (
              <div className="relative min-h-0 flex-1 overflow-hidden bg-white">
                <WorkspaceSpatialChrome
                  projectId={project.id}
                  panes={
                    snapshot.panes || {
                      symbology: {
                        placement: "closed",
                        geometry: { x: 48, y: 72, w: 560, h: 580 },
                      },
                      "spatial-tools": {
                        placement: "closed",
                        geometry: defaultSpatialToolsGeometry(),
                      },
                    }
                  }
                  attributeTables={snapshot.attributeTables || []}
                  mapUiStyles={resolveMapLayerStylesWithOpacity(
                    mapCard,
                    snapshot.mapUi,
                  )}
                  actingSymbologyLayerId={actingSymbologyLayerId}
                  symbologyFields={inferFieldsFromGeoJson(
                    geojsonByLayer[actingSymbologyLayerId || ""],
                  )}
                  symbologyFieldAliases={symbologyFieldAliases}
                  useFieldAlias={useFieldAlias}
                  cardTemplate={parseCardTemplate(
                    (project.layers || []).find(
                      (layer) => layer.id === actingSymbologyLayerId,
                    )?.card_template,
                  )}
                  cardTemplateSaving={cardTemplateSaving}
                  onCardTemplateChange={(template) => {
                    if (!actingSymbologyLayerId) return;
                    void saveLayerCardTemplate(actingSymbologyLayerId, template);
                  }}
                  fieldAliasesByLayer={fieldAliasesByLayer}
                  spatialLayers={spatialLayersForMap(
                    stackFromMap(mapCard),
                    project.layers,
                    geojsonByLayer,
                    Boolean(studyGeom),
                    workspaceLayerTitles(snapshot),
                  )}
                  geojsonByLayer={geojsonByLayer}
                  featureInspect={{ open: false, properties: null }}
                  dockedFocus={tab.type}
                  dockedAttributeTableId={tab.attributeTableId || null}
                  onPanesChange={(panesOrFn) =>
                    updateSnapshot((s) => {
                      const prevPanes = s.panes || defaultPanes();
                      const panes =
                        typeof panesOrFn === "function"
                          ? panesOrFn(prevPanes)
                          : panesOrFn;
                      let next: WorkspaceSnapshot = { ...s, panes };
                      if (panes.symbology.placement === "closed") {
                        next = closeDockedPaneTab(next, "symbology");
                      }
                      if (
                        panes["spatial-tools"].placement !== "docked-tab"
                      ) {
                        next = closeDockedPaneTab(next, "spatial-tools");
                      }
                      return next;
                    }, { history: false })
                  }
                  onAttributeTablesChange={applyAttributeTables}
                  onStyleChange={(layerId, style) =>
                    updateSnapshot((s) =>
                      writeMapLayerStyleSynced(
                        s,
                        s.activeMapBlockId || mapCard.id,
                        layerId,
                        style,
                        STUDY_AREA_LAYER_ID,
                      ),
                    )
                  }
                  onSendCorrelationToDesign={(payload) => {
                    sendCorrelationToDesign(payload);
                  }}
                  onRowSelect={(layerId, indices) =>
                    updateSnapshot(
                      (s) => ({
                        ...s,
                        mapUi: {
                          ...(s.mapUi || {
                            layerStyles: {},
                            highlightedFeatureIndicesByLayer: {},
                          }),
                          highlightedFeatureIndicesByLayer: {
                            ...(s.mapUi?.highlightedFeatureIndicesByLayer || {}),
                            [layerId]: indices,
                          },
                        },
                      }),
                      { history: false },
                    )
                  }
                  onAttributeActiveRowDetail={handleAttributeActiveRowDetail}
                  attributeTableZoomMode={attrTableZoomModeFor}
                  onAttributeTableZoomModeChange={(tableId, mode) =>
                    setAttrTableZoomById((prev) => ({
                      ...prev,
                      [tableId]: mode,
                    }))
                  }
                  attributeTableNavRef={attrTableNavRef}
                  onAttributeTableNavStateChange={setAttrTableNav}
                  onDerive={(layerId, title, condition, opts) => {
                    void (async () => {
                      const res = await fetch(
                        `/api/projects/${project.id}/layers/derived`,
                        {
                          method: "POST",
                          headers: { "Content-Type": "application/json" },
                          body: JSON.stringify({
                            sourceLayerId: layerId,
                            title: `Derived · ${title}`,
                            condition,
                          }),
                        },
                      );
                      const data = await res.json().catch(() => ({}));
                      if (!res.ok) {
                        toast(
                          typeof data.detail === "string"
                            ? data.detail
                            : data.detail?.message || "Derive failed",
                        );
                        return;
                      }
                      invalidateDerivedMaterialize(data.id);
                      adoptDerivedLayer(data);
                      updateSnapshot((s) => {
                        const mapTab = resolveBoardAssetTab(s, {
                          projectLayerId: layerId,
                          mapBlockId: s.activeMapBlockId,
                        });
                        const targetMap = resolveMapBlockForLayer(
                          mapTab,
                          layerId,
                          s.activeMapBlockId,
                        );
                        const filterBlock = {
                          id: `lb-filter-${Math.random().toString(36).slice(2, 8)}`,
                          type: "layer" as const,
                          kind: "filter" as const,
                          projectLayerId: data.id as string,
                          sourceId: null,
                          layerId: data.catalog_layer_id || data.id,
                          dimension: "derived",
                          title: data.display_title || `Derived · ${title}`,
                          status: "clipped",
                          x: 1100,
                          y: 700,
                          w: 200,
                          h: 96,
                          sourceLayerId: layerId,
                          condition,
                          derivedLayerId: data.id as string,
                          detailsOpen: true,
                          ...(opts?.includeFields?.length
                            ? { attrVisibleFields: opts.includeFields }
                            : {}),
                        };
                        return {
                          ...s,
                          activeTabId: mapTab.id,
                          tabs: s.tabs.map((tab) =>
                            tab.id === mapTab.id
                              ? {
                                  ...tab,
                                  layerBlocks: [
                                    ...tab.layerBlocks,
                                    filterBlock,
                                  ],
                                  mapBlocks: tab.mapBlocks.map((mb) =>
                                    targetMap && mb.id === targetMap.id
                                      ? {
                                          ...mb,
                                          stack: [
                                            ...(mb.stack || []),
                                            {
                                              projectLayerId: data.id as string,
                                              visible: true,
                                              title: filterBlock.title,
                                            },
                                          ],
                                          overlayLayerIds: [
                                            ...(mb.overlayLayerIds || []),
                                            data.id as string,
                                          ],
                                        }
                                      : mb,
                                  ),
                                }
                              : tab,
                          ),
                        };
                      });
                      toast("Derived layer created");
                      openTableFor(
                        data.id as string,
                        data.display_title || `Derived · ${title}`,
                      );
                    })();
                  }}
                  onDeriveLayer={deriveFromStackLayer}
                  onMoveToMap={moveLayerToMap}
                  onQuickSummary={openQuickAnalysis}
                  onSpatialResult={(msg) => {
                    toast(msg);
                  }}
                  onMeasure={applyGeometryMeasure}
                  onSheetJob={openSheetToolboxJob}
                  onAnalysisRecord={finishAnalysisRun}
                  onAnalysisStart={beginAnalysisRun}
                  onAnalysisFailed={failAnalysisRun}
                  onSpatialLayerCreated={(layer) => {
                    attachSpatialResultLayers([layer]);
                  }}
                  onSpatialLayersCreated={(layers, opts) => {
                    attachSpatialResultLayers(layers, opts);
                  }}
                  onMatchAnalysisComplete={(payload) => {
                    completeMatchAnalysis(payload);
                  }}
                  onSpatialOpenTable={(layerId, title) => {
                    openTableFor(layerId, title);
                  }}
                  onSpatialSelection={(layerId) => {
                    toast(`Selection ready on ${layerId}`);
                  }}
                  onSpatialFigure={(stats, title) => {
                    const summary = Object.entries(stats)
                      .slice(0, 3)
                      .map(([k, v]) => `${k}=${v}`)
                      .join(", ");
                    toast(`${title}: ${summary}`);
                  }}
                  onFeatureInspectClose={() => closeFeatureInspect()}
                  featureInspectStyle={
                    featureInspect.open
                      ? {
                          top: 8,
                          left: 8,
                          width: 228,
                          height: 168,
                          maxHeight: 168,
                        }
                      : undefined
                  }
                  onViewAllAttributes={() => {
                    if (featureInspect.projectLayerId) {
                      openTableFor(
                        featureInspect.projectLayerId,
                        featureInspect.layerTitle || "Layer",
                      );
                      closeFeatureInspect();
                    }
                  }}
                  onAddTableFromFeature={() => {
                    if (
                      featureInspect.projectLayerId &&
                      featureInspect.properties
                    ) {
                      addFeaturePropertyTable(
                        featureInspect.projectLayerId,
                        featureInspect.layerTitle || "Layer",
                        featureInspect.properties,
                      );
                      closeFeatureInspect();
                    } else {
                      toast("No feature attributes to add");
                    }
                  }}
                  onChartFromTable={(
                    layerId,
                    field,
                    title,
                    chartType,
                    valueField,
                    opts,
                  ) => {
                    const id = createChartAsset(
                      layerId,
                      title,
                      field,
                      chartType,
                      valueField,
                      null,
                      opts,
                    );
                    if (id) toast(`Chart · ${chartType || "bar"} saved to board`);
                  }}
                  onSaveFigureFromTable={(layerId, title, opts) => {
                    const id = createFigureAsset(layerId, title, opts);
                    if (id)
                      toast(
                        "Figure saved to board — Insert → Figure in Design",
                      );
                  }}
                  onExtractFromTable={(layerId, title, indices) => {
                    addTableAsset(layerId, title);
                    toast(`Extracted ${indices.length} row selection → table block`);
                  }}
                  onAddTableAsset={addTableAsset}
                  onMoveRowsToWorkspace={(layerId, title, opts) => {
                    addTableAsset(layerId, title, {
                      visibleFields: opts.visibleFields,
                      snapshotRows: opts.rows,
                      selectionCriteria: opts.selectionCriteria,
                    });
                  }}
                  onQuickAnalysis={(layerId, title) =>
                    openQuickAnalysis(layerId, title)
                  }
                  onToast={toast}
                  projectLayers={(project.layers || []).map((l) => ({
                    ...l,
                    geometry_kind:
                      l.geometry_kind ||
                      resolvePickerGeometryKind(
                        l,
                        snapshot,
                        geojsonByLayer[l.id],
                      ),
                  }))}
                  workspaceLayerIds={[
                    ...projectLayerIdsInWorkspace(snapshot),
                  ]}
                  mapLayerIds={[...projectLayerIdsOnAllMapStacks(snapshot)]}
                  onForkInspectToDatasetAi={forkInspectToDatasetAi}
                  onInspectEditValuesMapState={setSheetEditValuesMap}
                  inspectMapFeaturePick={sheetMapFeaturePick}
                  onInspectMapFeaturePickConsumed={() =>
                    setSheetMapFeaturePick(null)
                  }
                  onInspectFocusRowOnMap={focusSheetRowOnMap}
                  onLinkedMapRename={renameMapBlock}
                  onLinkedLayerRename={(id, name) =>
                    applyProjectLayerTitle(id, name, { unique: false })
                  }
                  onSaveAsLayer={persistSheetLayer}
                  onDockSymbology={dockSymbology}
                  onCloseSpatialTools={closeSpatialToolsEverywhere}
                  onDockAttributeTable={dockAttributeTable}
                />
              </div>
            ) : (
            <div
              className={
                joinedHasMap
                  ? "absolute z-[5] overflow-hidden border-zinc-300 shadow-sm"
                  : "contents"
              }
              style={joinMapBoardStyle}
            >
            <>
            <div
              ref={boardRef}
              data-board-surface=""
              className={`${
                joinedHasMap ? "absolute inset-0" : "relative min-h-0 flex-1"
              } overflow-hidden overscroll-x-none overscroll-y-none touch-none select-none [&_input]:select-text [&_textarea]:select-text ${
                marqueeScreen
                  ? "cursor-crosshair"
                  : boardPanning
                    ? "cursor-grabbing"
                    : spacePanHeld || boardPointerKind !== "trackpad"
                      ? "cursor-grab"
                      : "cursor-default"
              } ${
                joinedHasMap && mapJoinSide === "left"
                  ? "border-r border-zinc-300"
                  : joinedHasMap && mapJoinSide === "right"
                    ? "border-l border-zinc-300"
                    : ""
              }`}
              style={{
                backgroundImage: "radial-gradient(circle, #d4d4d8 1px, transparent 1px)",
                backgroundSize: "18px 18px",
                overscrollBehavior: "none",
                userSelect: "none",
                WebkitUserSelect: "none",
              }}
              onPointerDown={onBoardPointerDown}
              onPointerMove={onBoardPointerMove}
              onPointerUp={onBoardPointerUp}
              onPointerCancel={onBoardPointerUp}
              onContextMenu={(e) => {
                if (suppressBoardContextRef.current) {
                  e.preventDefault();
                  suppressBoardContextRef.current = false;
                  return;
                }
                if (dragRef.current?.mode === "marquee") {
                  e.preventDefault();
                  return;
                }
                if (selectedIds.size < 1) return;
                e.preventDefault();
                e.stopPropagation();
                setBoardCtxMenu({ x: e.clientX, y: e.clientY });
              }}
            >
              {marqueeScreen ? (
                <div
                  className="pointer-events-none absolute z-[60] border border-[var(--accent)] bg-[var(--accent)]/15"
                  style={{
                    left: marqueeScreen.x,
                    top: marqueeScreen.y,
                    width: marqueeScreen.w,
                    height: marqueeScreen.h,
                  }}
                />
              ) : null}
              {/* Transparent positioning layer only — no visible world edge/frame */}
              <div
                ref={boardWorldRef}
                className="absolute origin-top-left select-none [&_input]:select-text [&_textarea]:select-text"
                style={{
                  width: BOARD_WORLD.width,
                  height: BOARD_WORLD.height,
                  transform: boardTransform(snapshot.board),
                  transition: boardShiftMotion
                    ? "transform 320ms cubic-bezier(0.22, 1, 0.36, 1)"
                    : undefined,
                  ["--board-inv-zoom" as string]: String(
                    1 / Math.max(0.01, snapshot.board.zoom || 1),
                  ),
                }}
              >
                {[...(visibleMaps.length ? visibleMaps : [])]
                  .sort((a, b) => {
                    const rank = (id: string) => {
                      const menuOpen =
                        mapMenuOpenId === id ||
                        basemapOpenId === id ||
                        Boolean(stackMenuId?.startsWith(`${id}::`));
                      if (menuOpen) return 3;
                      const resultsId = tab.otherBlocks.find(
                        (b) =>
                          b.type === "analysis-results" &&
                          b.mapBlockId === id,
                      )?.id;
                      if (
                        selectedIds.has(id) ||
                        (resultsId && selectedIds.has(resultsId))
                      ) {
                        return 2;
                      }
                      if (snapshot.activeMapBlockId === id) return 1;
                      return 0;
                    };
                    return rank(a.id) - rank(b.id);
                  })
                  .map((mb) => {
                  const analysisHost =
                    mb.kind === "analysis" && Boolean(mb.analysisPanel);
                  const mapCard = (
                  <MapGroupCard
                    key={analysisHost ? undefined : mb.id}
                    map={mb}
                    projectId={project.id}
                    selected={selectedIds.has(mb.id)}
                    suppressSelectionRing={analysisHost || groupSelecting}
                    analysisHost={analysisHost}
                    active={snapshot.activeMapBlockId === mb.id}
                    dropTarget={dropTargetMapId === mb.id}
                    swapTargetLayerId={
                      dropTargetMapId === mb.id ? dropSwapLayerId : null
                    }
                    clipBusy={clipBusy && (dropTargetMapId === mb.id || !dropTargetMapId)}
                    clipDone={
                      clipProgress && clipProgress.mapId === mb.id
                        ? clipProgress.done
                        : null
                    }
                    clipTotal={
                      clipProgress && clipProgress.mapId === mb.id
                        ? clipProgress.total
                        : null
                    }
                    clipPhase={
                      clipProgress && clipProgress.mapId === mb.id
                        ? clipProgress.phase
                        : null
                    }
                    clipActiveLayerId={
                      clipProgress && clipProgress.mapId === mb.id
                        ? clipProgress.activeId
                        : null
                    }
                    runPercent={
                      analysisRun && analysisRun.mapId === mb.id
                        ? analysisRunPercent(analysisRun.now - analysisRun.started)
                        : null
                    }
                    menuOpen={mapMenuOpenId === mb.id}
                    onToggleMenu={() => {
                      setMapMenuOpenId((cur) => (cur === mb.id ? null : mb.id));
                      setStackMenuId(null);
                      setBasemapOpenId(null);
                      setSelectedIds(new Set(expandCoupleIds([mb.id], tab)));
                    }}
                    basemapOpen={basemapOpenId === mb.id}
                    onToggleBasemap={() => {
                      setBasemapOpenId((cur) => (cur === mb.id ? null : mb.id));
                      setStackMenuId(null);
                      setMapMenuOpenId(null);
                      setSelectedIds(new Set(expandCoupleIds([mb.id], tab)));
                    }}
                    onToggleVisibility={(lid) =>
                      toggleStackVisibility(lid, mb.id)
                    }
                    onBasemapChange={(b) => setBasemap(b, mb.id)}
                    onReorderStack={(lid, where) =>
                      reorderStackLayer(lid, where, mb.id)
                    }
                    onCycleStack={(where) => cycleMapStackExtreme(where, mb.id)}
                    onMoveStackLayer={(lid, i) =>
                      moveStackLayer(lid, i, mb.id)
                    }
                    onLayerOpacity={(lid, opacity) =>
                      setLayerOpacity(lid, opacity, mb.id)
                    }
                    rasterRender={mb.rasterRender || {}}
                    onSetRasterRender={(lid, mode) =>
                      setRasterRender(lid, mode, mb.id)
                    }
                    layerOpacity={(() => {
                      const styles = resolveMapLayerStyles(
                        mb,
                        snapshot.mapUi,
                      );
                      const out: Record<string, number> = {
                        ...(snapshot.mapUi?.blockOpacity || {}),
                        ...(mb.blockOpacity || {}),
                      };
                      for (const entry of stackFromMap(mb)) {
                        const id = entry.projectLayerId;
                        const pl = (project.layers || []).find(
                          (layer) => layer.id === id,
                        );
                        out[id] =
                          isRasterProjectLayer(pl) || isImageProjectLayer(pl)
                          ? (resolveMapBlockOpacity(mb, snapshot.mapUi, id) ??
                            0.85)
                          : resolveLayerOpacity(
                              mb,
                              snapshot.mapUi,
                              id,
                              styles[id],
                            );
                      }
                      return out;
                    })()}
                    onDeriveLayer={deriveFromStackLayer}
                    onRemoveMap={() => removeMapBlock(mb.id)}
                    onOpenTable={openTableFor}
                    onQuickAnalysis={(lid, title) => {
                      setStackMenuId(null);
                      setSelectedIds(new Set(expandCoupleIds([mb.id], tab)));
                      updateSnapshot(
                        (s) => ({ ...s, activeMapBlockId: mb.id }),
                        { history: false },
                      );
                      openQuickAnalysis(lid, title, mb.id);
                    }}
                    onRefreshLive={(projectLayerId) => {
                      void refreshLiveForLayer(projectLayerId);
                    }}
                    refreshLiveBusyIds={refreshLiveBusyIds}
                    onRetryClip={(projectLayerId) => {
                      const msg = overlayErrors[projectLayerId] || "";
                      if (isTransientMapLoadError(msg)) {
                        setOverlayErrors((prev) => {
                          if (!(projectLayerId in prev)) return prev;
                          const next = { ...prev };
                          delete next[projectLayerId];
                          return next;
                        });
                        setOverlayStatus((prev) => {
                          if (prev[projectLayerId] !== "error") return prev;
                          const next = { ...prev };
                          delete next[projectLayerId];
                          return next;
                        });
                        mapLoadAttemptRef.current = 0;
                        setMapGeoAttempt((n) => n + 1);
                        return;
                      }
                      void clipByProjectLayerIds([projectLayerId], mb.id);
                    }}
                    onDuplicateMap={() => duplicateMapBlock(mb.id)}
                    onPatchMap={(patch) => patchMapBlock(mb.id, patch)}
                    onPublishMap={() => {
                      setMapMenuOpenId(null);
                      showMapBesideBoard();
                      setPublishMapId(mb.id);
                    }}
                    onExportGeoJson={() => void exportMapGeoJson(mb.id)}
                    onExportImage={(format) => void exportMapImage(mb.id, format)}
                    onRenameMap={(title) => renameMapBlock(mb.id, title)}
                    stackMenuId={stackMenuId}
                    onStackMenu={(layerId) => {
                      const key = `${mb.id}::${layerId}`;
                      setStackMenuId((cur) => (cur === key ? null : key));
                      setMapMenuOpenId(null);
                      setBasemapOpenId(null);
                      setSelectedIds(new Set(expandCoupleIds([mb.id], tab)));
                      updateSnapshot(
                        (s) => ({ ...s, activeMapBlockId: mb.id }),
                        { history: false },
                      );
                    }}
                    onCloseStackMenu={() => setStackMenuId(null)}
                    onSymbology={(lid) => {
                      setStackMenuId(null);
                      setSelectedIds(new Set(expandCoupleIds([mb.id], tab)));
                      updateSnapshot(
                        (s) => ({ ...s, activeMapBlockId: mb.id }),
                        { history: false },
                      );
                      openSymbologyForLayer(lid);
                    }}
                    onAddMarker={(lid, title) => {
                      setStackMenuId(null);
                      setSelectedIds(new Set(expandCoupleIds([mb.id], tab)));
                      updateSnapshot(
                        (s) => ({ ...s, activeMapBlockId: mb.id }),
                        { history: false },
                      );
                      openMarkersForLayer(mb.id, lid, title);
                    }}
                    onToggleMarkers={(lid) =>
                      toggleLayerMarkersVisibility(mb.id, lid)
                    }
                    onEject={(lid, title) =>
                      ejectLayerToWorkspace(lid, title, mb.id)
                    }
                    onDuplicateLayer={(lid, title) =>
                      duplicateLayerBesideMap(lid, title, mb.id)
                    }
                    onRemoveFromStack={(lid) =>
                      removeLayerFromMapStack(lid, mb.id)
                    }
                    onRenameLayer={beginRenameStackLayer}
                    onSourceMetadata={(projectLayerId) => {
                      setStackMenuId(null);
                      void openLayerMetadata(projectLayerId);
                    }}
                    onFocusLayer={fitLayerInView}
                    onSetDisplayLod={(projectLayerId, lod) => {
                      updateSnapshot((s) => ({
                        ...s,
                        mapUi: {
                          ...(s.mapUi || {
                            layerStyles: {},
                            highlightedFeatureIndicesByLayer: {},
                          }),
                          displayLodByLayer: {
                            ...(s.mapUi?.displayLodByLayer || {}),
                            [projectLayerId]: lod,
                          },
                        },
                      }));
                      toast(
                        `Map Detail → ${lod === "fast" ? "Fast" : "Detailed"}`,
                      );
                    }}
                    displayLodByLayer={snapshot.mapUi?.displayLodByLayer || {}}
                    showMapLabels={snapshot.mapUi?.showMapLabels !== false}
                    hideOutsideStudyArea={Boolean(
                      snapshot.mapUi?.hideOutsideStudyArea,
                    )}
                    showStudyAreaBoundary={
                      snapshot.mapUi?.showStudyAreaBoundary !== false
                    }
                    onToggleMapLabels={() =>
                      updateSnapshot((s) => ({
                        ...s,
                        mapUi: {
                          ...(s.mapUi || {
                            layerStyles: {},
                            highlightedFeatureIndicesByLayer: {},
                          }),
                          showMapLabels: !(s.mapUi?.showMapLabels !== false),
                        },
                      }))
                    }
                    onToggleHideOutside={() =>
                      updateSnapshot((s) => ({
                        ...s,
                        mapUi: {
                          ...(s.mapUi || {
                            layerStyles: {},
                            highlightedFeatureIndicesByLayer: {},
                          }),
                          hideOutsideStudyArea: !s.mapUi?.hideOutsideStudyArea,
                        },
                      }))
                    }
                    onToggleStudyAreaBoundary={() =>
                      updateSnapshot((s) => ({
                        ...s,
                        mapUi: {
                          ...(s.mapUi || {
                            layerStyles: {},
                            highlightedFeatureIndicesByLayer: {},
                          }),
                          showStudyAreaBoundary: !(
                            s.mapUi?.showStudyAreaBoundary !== false
                          ),
                        },
                      }))
                    }
                    hasStudyArea={Boolean(studyGeom)}
                    studyAreaGeom={
                      (studyGeom as Record<string, unknown> | null) || null
                    }
                    onToast={toast}
                    overlayStatus={overlayStatus}
                    overlayErrors={overlayErrors}
                    projectLayers={project.layers || []}
                    detailLoadingLayerIds={
                      snapshot.activeMapBlockId === mb.id
                        ? new Set(detailLoadingIds)
                        : undefined
                    }
                  />
                  );
                  if (analysisHost && mb.analysisPanel) {
                    const panel = mb.analysisPanel;
                    return (
                      <div
                        key={mb.id}
                        data-board-block={mb.id}
                        data-analysis-block={mb.id}
                        className={`absolute flex h-[320px] w-[660px] items-stretch overflow-visible rounded-lg bg-white shadow-sm ${
                          dropTargetMapId === mb.id
                            ? `border ${BOARD_BLOCK_SELECTED}`
                            : selectedIds.has(mb.id) && !groupSelecting
                              ? `border ${BOARD_BLOCK_SELECTED}`
                              : snapshot.activeMapBlockId === mb.id &&
                                  !groupSelecting
                                ? "border border-[var(--accent)]/70"
                                : "border border-zinc-300"
                        }`}
                        style={{
                          left: mb.x,
                          top: mb.y,
                          zIndex: boardCardZIndex(
                            mb.z,
                            selectedIds.has(mb.id) ||
                              snapshot.activeMapBlockId === mb.id ||
                              dropTargetMapId === mb.id,
                          ),
                        }}
                      >
                        {mapCard}
                        <AnalysisBlockSide
                          panel={panel}
                          layerCount={
                            panel.resultLayerId
                              ? (project.layers || []).find(
                                  (layer) => layer.id === panel.resultLayerId,
                                )?.feature_count ?? null
                              : null
                          }
                          runPercent={
                            analysisRun && analysisRun.mapId === mb.id
                              ? analysisRunPercent(
                                  analysisRun.now - analysisRun.started,
                                )
                              : null
                          }
                          onOpenTable={(layerId) =>
                            openTableFor(layerId, mb.title)
                          }
                        />
                      </div>
                    );
                  }
                  return mapCard;
                  })}
                {layers.map((layer) => {
                  const pl = (project.layers || []).find(
                    (l) => l.id === layer.projectLayerId,
                  );
                  const tileLayerIds = new Set(
                    (project.layers || [])
                      .filter(
                        (item) =>
                          isViewportTileLayer(item) && !isRasterProjectLayer(item),
                      )
                      .map((item) => item.id),
                  );
                  const footprint = footprintForLayer(
                    pl,
                    activeTab(snapshot).mapBlocks,
                    tileLayerIds,
                    snapshot.activeMapBlockId,
                  );
                  const sourceGj = layer.sourceLayerId
                    ? geojsonByLayer[layer.sourceLayerId]
                    : undefined;
                  const fields =
                    layer.kind === "filter"
                      ? inferFieldsFromGeoJson(sourceGj)
                      : [];
                  const matchCount =
                    layer.kind === "filter" && layer.condition
                      ? countMatching(sourceGj, layer.condition)
                      : null;
                  return (
                    <LayerBlockCard
                      key={layer.id}
                      block={layer}
                      selected={selectedIds.has(layer.id)}
                      suppressSelectionRing={groupSelecting}
                      searchHit={false}
                      projectLayer={pl}
                      footprint={footprint}
                      menuOpen={layerMenuId === layer.id}
                      projectId={project.id}
                      fields={fields}
                      matchCount={matchCount}
                      onSelect={(shift) => toggleSelectBlock(layer.id, shift)}
                      onMenu={() =>
                        setLayerMenuId(layerMenuId === layer.id ? null : layer.id)
                      }
                      onCloseMenu={() => setLayerMenuId(null)}
                      onTurnIntoMap={() => {
                        setLayerMenuId(null);
                        const ids =
                          selectedIds.has(layer.id) && selectedIds.size > 1
                            ? Array.from(selectedIds)
                            : [layer.id];
                        void turnIntoMap(ids);
                      }}
                      onInspect={() => {
                        setLayerMenuId(null);
                        const layerId = layer.projectLayerId || pl?.id;
                        if (!layerId) return;
                        void openLayerMetadata(layerId, pl?.display_title);
                      }}
                      onOpenTable={() => {
                        setLayerMenuId(null);
                        if (layer.projectLayerId)
                          openTableFor(layer.projectLayerId, layer.title);
                        else
                          toast("Clip layer to study area before opening Attribute Table");
                      }}
                      onOpenChart={() => {
                        setLayerMenuId(null);
                        if (layer.projectLayerId)
                          void openChartFor(layer.projectLayerId, layer.title);
                        else toast("Clip layer first to chart attributes");
                      }}
                      onDerive={() => {
                        setLayerMenuId(null);
                        const sourceId =
                          layer.projectLayerId || layer.sourceLayerId;
                        if (!sourceId) {
                          toast("Clip Layer First To Derive");
                          return;
                        }
                        const sourceTitle =
                          layer.title ||
                          (project.layers || []).find((l) => l.id === sourceId)
                            ?.display_title ||
                          "Layer";
                        const live = liveSheetDeriveSource(sourceId);
                        openDeriveSession({
                          blockId: null,
                          sourceLayerId: sourceId,
                          sourceTitle,
                          title: `Derived · ${sourceTitle}`,
                          condition: emptyCondition(),
                          fieldAliases:
                            (project.layers || []).find((l) => l.id === sourceId)
                              ?.field_aliases || undefined,
                          // Same attribute table the user has been editing, when
                          // one is open — new columns and cell edits included.
                          orderedFields: live?.orderedFields,
                          liveFeatureCollection: live?.featureCollection,
                          liveOnlyFields: live?.liveOnlyFields,
                          formulaPlan: live?.formulaPlan,
                          sheetColumns: live?.sheetColumns,
                        });
                      }}
                      onSavePrivate={() => {
                        setLayerMenuId(null);
                        void saveDerivedToPrivateCatalog(layer);
                      }}
                      onRemove={() => requestLayerBlockDelete(layer.id)}
                      onDuplicate={() => {
                        setLayerMenuId(null);
                        updateSnapshot((s) => {
                          const t = activeTab(s);
                          const src = t.layerBlocks.find((b) => b.id === layer.id);
                          if (!src) return s;
                          const copy: LayerBlock = {
                            ...src,
                            id: `lb-${Math.random().toString(36).slice(2, 8)}`,
                            title: `${src.title} copy`,
                            x: src.x + 28,
                            y: src.y + 28,
                            boardCopy: true,
                            showOnMap: false,
                          };
                          return {
                            ...s,
                            tabs: s.tabs.map((tab) =>
                              tab.id === s.activeTabId
                                ? {
                                    ...tab,
                                    layerBlocks: [...tab.layerBlocks, copy],
                                  }
                                : tab,
                            ),
                          };
                        });
                        toast("Layer duplicated");
                      }}
                      onRename={() => {
                        setLayerMenuId(null);
                        const cur = layer.title || pl?.display_title || "Layer";
                        beginRenameLayerBlock(
                          layer.id,
                          layer.projectLayerId,
                          cur,
                        );
                      }}
                      onConditionChange={
                        layer.kind === "filter"
                          ? (c) => onFilterConditionChange(layer.id, c)
                          : undefined
                      }
                      onRegisterApply={
                        layer.kind === "filter"
                          ? () => void registerFilterBlock(layer)
                          : undefined
                      }
                      registerBusy={registerBusyId === layer.id}
                      onToast={toast}
                      onMap={
                        !!layer.projectLayerId &&
                        stackFromMap(mapCard).some(
                          (s) => s.projectLayerId === layer.projectLayerId,
                        )
                      }
                      clipBusy={clipBusy && clipBusyBlockIds.has(layer.id)}
                      onRefreshLive={(id) => void refreshLiveForLayer(id)}
                      refreshLiveBusy={
                        !!pl?.id && refreshLiveBusyIds.has(pl.id)
                      }
                    />
                  );
                })}
                {tab.otherBlocks
                  .filter((b) => isBoardBlockVisible(snapshot, b.id))
                  .map((b) => {
                  if (b.type === "table") {
                    return (
                      <TableBlockCard
                        key={b.id}
                        block={b}
                        projectId={project.id}
                        selected={selectedIds.has(b.id)}
                        suppressSelectionRing={groupSelecting}
                        searchHit={false}
                        onSelect={(shift) => toggleSelectBlock(b.id, shift)}
                        menuOpen={otherMenuId === b.id}
                        onMenu={() =>
                          setOtherMenuId(otherMenuId === b.id ? null : b.id)
                        }
                        onCloseMenu={() => setOtherMenuId(null)}
                        onOpenAttributeTable={() =>
                          openTableFor(b.projectLayerId, b.title)
                        }
                        onChange={(patch) => patchOtherBlock(b.id, patch)}
                        onRemove={() => removeOtherBlock(b.id)}
                        onToast={toast}
                        fieldAliases={fieldAliasesByLayer[b.projectLayerId]}
                        useFieldAlias={useFieldAlias}
                        zoom={snapshot.board.zoom || 1}
                      />
                    );
                  }
                  if (b.type === "chart") {
                    return (
                      <ChartBlockCard
                        key={b.id}
                        block={b}
                        projectId={project.id}
                        selected={selectedIds.has(b.id)}
                        suppressSelectionRing={groupSelecting}
                        searchHit={false}
                        onSelect={(shift) => toggleSelectBlock(b.id, shift)}
                        onChange={(patch) => patchOtherBlock(b.id, patch)}
                        menuOpen={otherMenuId === b.id}
                        onMenu={() =>
                          setOtherMenuId(otherMenuId === b.id ? null : b.id)
                        }
                        onCloseMenu={() => setOtherMenuId(null)}
                        onRemove={() => removeOtherBlock(b.id)}
                        onDuplicate={() => {
                          updateSnapshot((s) => {
                            const mapTab =
                              s.tabs.find((t) =>
                                t.otherBlocks.some((x) => x.id === b.id),
                              ) ||
                              resolveBoardAssetTab(s, {
                                mapBlockId: s.activeMapBlockId,
                              });
                            const src = mapTab.otherBlocks.find(
                              (x) => x.id === b.id,
                            );
                            if (!src || src.type !== "chart") return s;
                            const copy = {
                              ...src,
                              id: `cb-${Math.random().toString(36).slice(2, 9)}`,
                              x: src.x + 24,
                              y: src.y + 24,
                              title: `${src.title} copy`,
                            };
                            return {
                              ...s,
                              tabs: s.tabs.map((tab) =>
                                tab.id === mapTab.id
                                  ? {
                                      ...tab,
                                      otherBlocks: [
                                        ...tab.otherBlocks,
                                        copy,
                                      ],
                                    }
                                  : tab,
                              ),
                            };
                          });
                          toast("Chart duplicated");
                        }}
                        onSendToDesign={() => sendChartBlockToDesign(b.id)}
                        geojson={geojsonByLayer[b.projectLayerId]}
                        layerStyle={
                          resolveMapLayerStyles(mapCard, snapshot.mapUi)[
                            b.projectLayerId
                          ] || null
                        }
                        fieldAliases={fieldAliasesByLayer[b.projectLayerId]}
                        useFieldAlias={useFieldAlias}
                        onToast={toast}
                        zoom={snapshot.board.zoom || 1}
                      />
                    );
                  }
                  if (b.type === "figure") {
                    return (
                      <FigureBlockCard
                        key={b.id}
                        block={b}
                        selected={selectedIds.has(b.id)}
                        suppressSelectionRing={groupSelecting}
                        searchHit={false}
                        onSelect={(shift) => toggleSelectBlock(b.id, shift)}
                        menuOpen={otherMenuId === b.id}
                        onMenu={() =>
                          setOtherMenuId(otherMenuId === b.id ? null : b.id)
                        }
                        onCloseMenu={() => setOtherMenuId(null)}
                        onRemove={() => removeOtherBlock(b.id)}
                        onSendToDesign={() => sendFigureBlockToDesign(b.id)}
                        geojson={geojsonByLayer[b.projectLayerId]}
                        fieldAliases={fieldAliasesByLayer[b.projectLayerId]}
                        useFieldAlias={useFieldAlias}
                        onToast={toast}
                      />
                    );
                  }
                  if (b.type === "analysis-results") {
                    // Legacy side cards are not attached to maps.
                    return null;
                  }
                  if (b.type === "note") {
                    return (
                      <NoteBlockCard
                        key={b.id}
                        block={b}
                        selected={selectedIds.has(b.id)}
                        suppressSelectionRing={groupSelecting}
                        searchHit={false}
                        onSelect={(shift) => toggleSelectBlock(b.id, shift)}
                        onChangeText={(text) => patchOtherBlock(b.id, { text })}
                        menuOpen={otherMenuId === b.id}
                        onMenu={() =>
                          setOtherMenuId(otherMenuId === b.id ? null : b.id)
                        }
                        onCloseMenu={() => setOtherMenuId(null)}
                        onRemove={() => removeOtherBlock(b.id)}
                        onToast={toast}
                      />
                    );
                  }
                  return null;
                })}
                {selectionBox ? (
                  <div
                    data-board-selection-box
                    className="pointer-events-none absolute z-[45] rounded-lg border border-[var(--accent)]"
                    style={{
                      left: selectionBox.x,
                      top: selectionBox.y,
                      width: selectionBox.w,
                      height: selectionBox.h,
                    }}
                  >
                    {onlyLayerSelection ? (
                      <button
                        type="button"
                        data-interactive
                        disabled={clipBusy}
                        title="Remove selected layers from the project"
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={(e) => {
                          e.stopPropagation();
                          deleteSelectedBlocks();
                        }}
                        className="pointer-events-auto absolute top-full left-1/2 z-10 mt-1.5 inline-flex -translate-x-1/2 items-center gap-1 rounded-full border border-zinc-200 bg-white px-2.5 py-1 text-[11px] font-medium text-zinc-800 shadow-md hover:bg-zinc-50 disabled:opacity-40"
                      >
                        <Trash2 className="size-3.5" strokeWidth={1.75} />
                        Remove
                      </button>
                    ) : null}
                  </div>
                ) : null}
              </div>

              <BoardOffscreenCues
                cues={boardOffscreenCues}
                onGoTo={(cue) => {
                  const el = boardRef.current;
                  const w = el?.clientWidth || boardViewSizeRef.current.w || 1200;
                  const h = el?.clientHeight || boardViewSizeRef.current.h || 800;
                  updateBoard(
                    centerBoardOnWorldPoint(
                      cue.worldX,
                      cue.worldY,
                      w,
                      h,
                      snapshot.board.zoom,
                      currentBoardExtent(),
                    ),
                  );
                }}
              />
              {boardCtxMenu &&
              boardSelectionUnits(selectedIds, boardOwnerTab).length >= 1
                ? createPortal(
                    <div
                      data-interactive
                      className="fixed z-[360] min-w-[11rem] rounded-md border border-zinc-200 bg-white py-1 text-[11px] shadow-xl"
                      style={{
                        top: boardCtxMenu.y,
                        left: boardCtxMenu.x,
                      }}
                      onPointerDown={(e) => e.stopPropagation()}
                    >
                      {layers.some((b) => selectedIds.has(b.id)) ? (
                        <button
                          type="button"
                          disabled={clipBusy}
                          className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-zinc-800 hover:bg-zinc-50 disabled:opacity-40"
                          onClick={() => {
                            setBoardCtxMenu(null);
                            void turnIntoMap();
                          }}
                        >
                          <MapIcon className="size-3.5 text-zinc-500" strokeWidth={1.75} />
                          Add to map
                        </button>
                      ) : null}
                      <button
                        type="button"
                        className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-zinc-800 hover:bg-zinc-50"
                        onClick={() => duplicateSelectedBlocks()}
                      >
                        <Copy className="size-3.5 text-zinc-500" strokeWidth={1.75} />
                        Duplicate selected
                      </button>
                      <button
                        type="button"
                        className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-red-700 hover:bg-red-50"
                        onClick={() => deleteSelectedBlocks()}
                      >
                        <Trash2 className="size-3.5" strokeWidth={1.75} />
                        Delete selected
                      </button>
                    </div>,
                    document.body,
                  )
                : null}

            {/* Notices sit just above the floating ribbon */}
            <div className="pointer-events-none absolute inset-x-0 bottom-3 z-20 flex flex-col items-center gap-1.5">
              {spatialToast ? (
                <div className="rounded-full border border-zinc-200/90 bg-white/95 px-3.5 py-1.5 text-[11px] font-medium text-zinc-800 shadow-lg backdrop-blur-sm">
                  {spatialToast}
                </div>
              ) : null}
              <div
                className={`pointer-events-auto flex items-center rounded-full border border-zinc-200 bg-white shadow-lg ${
                  chromeStd
                    ? "gap-1 px-2 py-1.5"
                    : "gap-0.5 px-1.5 py-1"
                }`}
              >
                <FloatBtn
                  title="New Map"
                  density={chromeDensity}
                  onClick={newMapBlock}
                >
                  <MapIcon className="size-3.5" strokeWidth={1.75} />
                </FloatBtn>
                <FloatBtn
                  title="Add Layer"
                  density={chromeDensity}
                  onClick={() => {
                    setAddToExistingMap(false);
                    showMapBesideBoard();
                    setAddLayerOpen(true);
                  }}
                >
                  <PlusIcon />
                </FloatBtn>
                <FloatBtn
                  title="Toolbox"
                  showLabel
                  density={chromeDensity}
                  active={
                    (snapshot.panes?.["spatial-tools"]?.placement ||
                      "closed") !== "closed"
                  }
                  onClick={toggleSpatialToolsPane}
                >
                  <ToolboxIcon />
                </FloatBtn>
                <FloatBtn
                  title="Services"
                  showLabel
                  density={chromeDensity}
                  active={servicesOpen}
                  onClick={() => {
                    setPluginsOpen(false);
                    setServicesOpen(true);
                  }}
                  badge={
                    (project.layers || []).some(
                      (layer) =>
                        (layer.layer_key || "").startsWith("service:") &&
                        !(snapshot.seenServiceLayerIds || []).includes(layer.id),
                    ) ? (
                      <ServiceNoticeMark />
                    ) : null
                  }
                >
                  <Blocks className="size-3.5" strokeWidth={1.75} />
                </FloatBtn>
                {pluginsOn ? (
                <FloatBtn
                  title="Plug-Ins"
                  showLabel
                  density={chromeDensity}
                  active={pluginsOpen}
                  onClick={() => {
                    setServicesOpen(false);
                    setPluginsOpen(true);
                  }}
                >
                  <Puzzle className="size-3.5" strokeWidth={1.75} />
                </FloatBtn>
                ) : null}
              </div>
            </div>
            </div>
            </>
            </div>
            )}
            </div>
          </div>
      </div>

      <WorkspaceSpatialChrome
        projectId={project.id}
        floatingEnabled={mapOverlaysVisible}
        toolsEnabled={toolsEnabled}
        panes={
          snapshot.panes || {
            symbology: {
              placement: "closed",
              geometry: { x: 48, y: 72, w: 560, h: 580 },
            },
            "spatial-tools": {
              placement: "closed",
              geometry: defaultSpatialToolsGeometry(),
            },
          }
        }
        attributeTables={snapshot.attributeTables || []}
        mapUiStyles={resolveMapLayerStylesWithOpacity(
          mapCard,
          snapshot.mapUi,
        )}
        actingSymbologyLayerId={actingSymbologyLayerId}
        symbologyFields={inferFieldsFromGeoJson(
          geojsonByLayer[actingSymbologyLayerId || ""],
        )}
        symbologyFieldAliases={symbologyFieldAliases}
        useFieldAlias={useFieldAlias}
        cardTemplate={parseCardTemplate(
          (project.layers || []).find(
            (layer) => layer.id === actingSymbologyLayerId,
          )?.card_template,
        )}
        cardTemplateSaving={cardTemplateSaving}
        onCardTemplateChange={(template) => {
          if (!actingSymbologyLayerId) return;
          void saveLayerCardTemplate(actingSymbologyLayerId, template);
        }}
        fieldAliasesByLayer={fieldAliasesByLayer}
        spatialLayers={spatialLayersForMap(
          stackFromMap(mapCard),
          project.layers,
          geojsonByLayer,
          Boolean(studyGeom),
          workspaceLayerTitles(snapshot),
        )}
        geojsonByLayer={geojsonByLayer}
        featureInspect={
          showMap && !attrTableDetail
            ? featureInspect
            : { open: false, properties: null }
        }
        toast={spatialToast}
        onPanesChange={(panesOrFn) =>
          updateSnapshot((s) => {
            const prevPanes = s.panes || defaultPanes();
            const panes =
              typeof panesOrFn === "function"
                ? panesOrFn(prevPanes)
                : panesOrFn;
            let next: WorkspaceSnapshot = { ...s, panes };
            if (panes.symbology.placement === "closed") {
              next = closeDockedPaneTab(next, "symbology");
            }
            // Floating-only Toolbox: any non-docked placement drops leftover tabs.
            if (panes["spatial-tools"].placement !== "docked-tab") {
              next = closeDockedPaneTab(next, "spatial-tools");
            }
            return next;
          }, { history: false })
        }
        onAttributeTablesChange={applyAttributeTables}
        onStyleChange={(layerId, style) =>
          updateSnapshot((s) =>
            writeMapLayerStyleSynced(
              s,
              s.activeMapBlockId || mapCard.id,
              layerId,
              style,
              STUDY_AREA_LAYER_ID,
            ),
          )
        }
        onSendCorrelationToDesign={(payload) => {
          sendCorrelationToDesign(payload);
        }}
        onRowSelect={(layerId, indices) =>
          updateSnapshot(
            (s) => ({
              ...s,
              mapUi: {
                ...(s.mapUi || {
                  layerStyles: {},
                  highlightedFeatureIndicesByLayer: {},
                }),
                highlightedFeatureIndicesByLayer: {
                  ...(s.mapUi?.highlightedFeatureIndicesByLayer || {}),
                  [layerId]: indices,
                },
              },
            }),
            { history: false },
          )
        }
        onAttributeActiveRowDetail={handleAttributeActiveRowDetail}
        attributeTableZoomMode={attrTableZoomModeFor}
        onAttributeTableZoomModeChange={(tableId, mode) =>
          setAttrTableZoomById((prev) => ({
            ...prev,
            [tableId]: mode,
          }))
        }
        attributeTableNavRef={attrTableNavRef}
        onAttributeTableNavStateChange={setAttrTableNav}
        onDerive={(layerId, title, condition, opts) => {
          void (async () => {
            const res = await fetch(
              `/api/projects/${project.id}/layers/derived`,
              {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  sourceLayerId: layerId,
                  title: `Derived · ${title}`,
                  condition,
                }),
              },
            );
            const data = await res.json().catch(() => ({}));
            if (!res.ok) {
              toast(
                typeof data.detail === "string"
                  ? data.detail
                  : data.detail?.message || "Derive failed",
              );
              return;
            }
            invalidateDerivedMaterialize(data.id);
            adoptDerivedLayer(data);
            updateSnapshot((s) => {
              const mapTab = resolveBoardAssetTab(s, {
                projectLayerId: layerId,
                mapBlockId: s.activeMapBlockId,
              });
              const targetMap = resolveMapBlockForLayer(
                mapTab,
                layerId,
                s.activeMapBlockId,
              );
              const filterBlock = {
                id: `lb-filter-${Math.random().toString(36).slice(2, 8)}`,
                type: "layer" as const,
                kind: "filter" as const,
                projectLayerId: data.id as string,
                sourceId: null,
                layerId: data.catalog_layer_id || data.id,
                dimension: "derived",
                title: data.display_title || `Derived · ${title}`,
                status: "clipped",
                x: 1100,
                y: 700,
                w: 200,
                h: 96,
                sourceLayerId: layerId,
                condition,
                derivedLayerId: data.id as string,
                detailsOpen: true,
                ...(opts?.includeFields?.length
                  ? { attrVisibleFields: opts.includeFields }
                  : {}),
              };
              return {
                ...s,
                tabs: s.tabs.map((tab) =>
                  tab.id === mapTab.id
                    ? {
                        ...tab,
                        layerBlocks: [...tab.layerBlocks, filterBlock],
                        mapBlocks: tab.mapBlocks.map((mb) =>
                          targetMap && mb.id === targetMap.id
                            ? {
                                ...mb,
                                stack: [
                                  ...(mb.stack || []),
                                  {
                                    projectLayerId: data.id as string,
                                    visible: true,
                                    title: filterBlock.title,
                                  },
                                ],
                                overlayLayerIds: [
                                  ...(mb.overlayLayerIds || []),
                                  data.id as string,
                                ],
                              }
                            : mb,
                        ),
                      }
                    : tab,
                ),
                attributeTables: (s.attributeTables || []).filter(
                  (at) => at.placement !== "tab",
                ),
                activeTabId: mapTab.id,
              };
            });
            toast("Derived layer created");
            openTableFor(
              data.id as string,
              data.display_title || `Derived · ${title}`,
            );
          })();
        }}
        onDeriveLayer={deriveFromStackLayer}
        onMoveToMap={moveLayerToMap}
        onQuickSummary={openQuickAnalysis}
        onSpatialResult={(msg) => {
          toast(msg);
        }}
        onMeasure={applyGeometryMeasure}
        onSheetJob={openSheetToolboxJob}
        onAnalysisRecord={finishAnalysisRun}
        onAnalysisStart={beginAnalysisRun}
        onAnalysisFailed={failAnalysisRun}
        onSpatialLayerCreated={(layer) => {
          attachSpatialResultLayers([layer]);
        }}
        onSpatialLayersCreated={(layers, opts) => {
          attachSpatialResultLayers(layers, opts);
        }}
        onMatchAnalysisComplete={(payload) => {
          completeMatchAnalysis(payload);
        }}
        onSpatialOpenTable={(layerId, title) => {
          openTableFor(layerId, title);
        }}
        onSpatialSelection={(layerId) => {
          toast(`Selection ready on ${layerId}`);
        }}
        onSpatialFigure={(stats, title) => {
          const summary = Object.entries(stats)
            .slice(0, 3)
            .map(([k, v]) => `${k}=${v}`)
            .join(", ");
          toast(`${title}: ${summary}`);
        }}
        onFeatureInspectClose={() => closeFeatureInspect()}
        featureInspectStyle={
          featureInspect.open
            ? {
                top: 8,
                left: 8,
                width: 228,
                height: 168,
                maxHeight: 168,
              }
            : undefined
        }
        onViewAllAttributes={() => {
          if (featureInspect.projectLayerId) {
            openTableFor(
              featureInspect.projectLayerId,
              featureInspect.layerTitle || "Layer",
            );
            closeFeatureInspect();
          } else {
            toast("No layer linked to this feature");
          }
        }}
        onAddTableFromFeature={() => {
          if (
            featureInspect.projectLayerId &&
            featureInspect.properties
          ) {
            addFeaturePropertyTable(
              featureInspect.projectLayerId,
              featureInspect.layerTitle || "Layer",
              featureInspect.properties,
            );
            closeFeatureInspect();
          } else {
            toast("No feature attributes to add");
          }
        }}
        onChartFromTable={(
          layerId,
          field,
          title,
          chartType,
          valueField,
          opts,
        ) => {
          const id = createChartAsset(
            layerId,
            title,
            field,
            chartType,
            valueField,
            null,
            opts,
          );
          if (id) toast(`Chart · ${chartType || "bar"} saved to board`);
        }}
        onSaveFigureFromTable={(layerId, title, opts) => {
          const id = createFigureAsset(layerId, title, opts);
          if (id)
            toast("Figure saved to board — Insert → Figure in Design");
        }}
        onExtractFromTable={(layerId, title, indices) => {
          addTableAsset(layerId, title);
          toast(`Extracted ${indices.length} row selection → table block`);
        }}
        onAddTableAsset={addTableAsset}
        onMoveRowsToWorkspace={(layerId, title, opts) => {
          addTableAsset(layerId, title, {
            visibleFields: opts.visibleFields,
            snapshotRows: opts.rows,
            selectionCriteria: opts.selectionCriteria,
          });
        }}
        onQuickAnalysis={(layerId, title) => openQuickAnalysis(layerId, title)}
        onToast={toast}
        projectLayers={(project.layers || []).map((l) => ({
          ...l,
          geometry_kind:
            l.geometry_kind ||
            resolvePickerGeometryKind(l, snapshot, geojsonByLayer[l.id]),
        }))}
        workspaceLayerIds={[...projectLayerIdsInWorkspace(snapshot)]}
        mapLayerIds={[...projectLayerIdsOnAllMapStacks(snapshot)]}
        onForkInspectToDatasetAi={forkInspectToDatasetAi}
        onInspectEditValuesMapState={setSheetEditValuesMap}
        inspectMapFeaturePick={sheetMapFeaturePick}
        onInspectMapFeaturePickConsumed={() => setSheetMapFeaturePick(null)}
        onInspectFocusRowOnMap={focusSheetRowOnMap}
        onLinkedMapRename={renameMapBlock}
        onLinkedLayerRename={(id, name) =>
          applyProjectLayerTitle(id, name, { unique: false })
        }
        onSaveAsLayer={persistSheetLayer}
        onDockSymbology={dockSymbology}
        onCloseSpatialTools={closeSpatialToolsEverywhere}
        onDockAttributeTable={dockAttributeTable}
      />

      <AddLayerPicker
        open={addLayerOpen && mapOverlaysVisible}
        layersCap={null}
        onClose={() => {
          setAddLayerOpen(false);
          setAddToExistingMap(false);
        }}
        onAdd={addLayers}
      />

      <WorkflowWorkspaceController
        project={project}
        snapshot={snapshot}
        updateSnapshot={updateSnapshot}
        toast={toast}
        stageCaptureOverride={stageWorkflowCapture}
        getExportCanvas={getWorkflowExportCanvas}
        ensureDesignTab={async (designTabId) => {
          if (snapshot.activeTabId === designTabId) return;
          updateSnapshot((s) => ({ ...s, activeTabId: designTabId }));
          await new Promise<void>((r) =>
            requestAnimationFrame(() => requestAnimationFrame(() => r())),
          );
        }}
        clearCaptureOverride={() => {
          setWorkflowRunState(null);
          setWorkflowPreviewGeo({});
          setWorkflowPreviewAssetRows({});
        }}
        previewSession={workflowPreviewSession}
        onPreviewSessionChange={(s) => {
          setWorkflowPreviewSession(s);
          if (!s) {
            setWorkflowPreviewGeo({});
            setWorkflowPreviewAssetRows({});
            setWorkflowRunState(null);
          }
        }}
        onPreviewRow={applyWorkflowPreviewRow}
        onWorkflowBusyChange={setWorkflowBusy}
        showRemindBanner={
          workflowRemindPending && snapshot.showAutomationHints === true
        }
        onDismissRemindBanner={() => setWorkflowRemindPending(false)}
        layoutKey={viewMode}
        visible={
          tab.type === "design" &&
          Boolean(snapshot.activeWorkflowId) &&
          tab.design?.workflowTemplate?.workflowId ===
            snapshot.activeWorkflowId
        }
      />

      <DesignConfirmDialog
        open={deriveCloseAsk != null}
        title="Closing stops this copy"
        message="This derive keeps running only while the sheet stays open. Cancel the job, or continue and leave the sheet up."
        cancelLabel="Continue"
        confirmLabel="Cancel Job"
        danger
        onCancel={() => setDeriveCloseAsk(null)}
        onConfirm={() => {
          const tabId = deriveCloseAsk;
          const layerId = deriveFill?.layerId;
          if (layerId) deriveAbortRef.current = layerId;
          setDeriveFill(null);
          setDeriveCloseAsk(null);
          if (tabId) closeTabNow(tabId);
        }}
      />

      <DesignConfirmDialog
        open={Boolean(pendingLayerBlockDelete)}
        title={
          pendingLayerBlockDelete
            ? layerBlockDeleteImpact(
                (() => {
                  const b = activeTab(snapshot).layerBlocks.find(
                    (x) => x.id === pendingLayerBlockDelete,
                  );
                  return b?.projectLayerId || b?.derivedLayerId || "";
                })(),
              ).title
            : ""
        }
        message={
          pendingLayerBlockDelete
            ? layerBlockDeleteImpact(
                (() => {
                  const b = activeTab(snapshot).layerBlocks.find(
                    (x) => x.id === pendingLayerBlockDelete,
                  );
                  return b?.projectLayerId || b?.derivedLayerId || "";
                })(),
              ).message
            : ""
        }
        confirmLabel="Delete"
        onConfirm={() => {
          const id = pendingLayerBlockDelete;
          setPendingLayerBlockDelete(null);
          if (id) removeLayerBlock(id);
        }}
        onCancel={() => setPendingLayerBlockDelete(null)}
      />

      <NewDesignDialog
        open={newDesignOpen}
        onClose={() => {
          setNewDesignOpen(false);
          setExportDesignMapId(null);
        }}
        onCreate={newDesignTab}
        projectName={project.name}
        existingTabTitles={workspaceTabTitles(snapshot)}
        measurementSystem={
          snapshot.measurementSystem === "metric" ? "metric" : "imperial"
        }
        defaultDocsPageSize={resolvedDocsPageSize(
          snapshot.measurementSystem === "metric" ? "metric" : "imperial",
          snapshot.defaultDesignPageSize,
        )}
        seedMapTitle={
          exportDesignMapId
            ? snapshot.tabs
                .flatMap((t) => t.mapBlocks)
                .find((m) => m.id === exportDesignMapId)?.title || "Map"
            : null
        }
      />

      <UploadDialog
        open={uploadOpen}
        projectId={project.id}
        onClose={() => {
          setUploadOpen(false);
          setUploadFolderId(null);
        }}
        openAsTab={!uploadFolderId}
        onUploaded={(entry) => {
          const folderId = uploadFolderId;
          setUploadFolderId(null);
          if (!folderId) {
            openUploadInTab(entry);
            return;
          }
          updateSnapshot((s) =>
            snapshotAfterSourcesFolderUpload(s, entry, folderId),
          );
          if (entry.kind === "csv") {
            openUploadInTab(entry);
          }
        }}
        onToast={toast}
      />

      {settingsOpen ? (
        <ProjectSettingsModal
          project={project}
          snapshot={snapshot}
          onPatch={(patch) => updateSnapshot((s) => ({ ...s, ...patch }))}
          onProjectChange={(next) => setProject(next)}
          onToast={toast}
          onClose={() => setSettingsOpen(false)}
        />
      ) : null}


      {publishMapId && mapOverlaysVisible
        ? (() => {
            const mb =
              boardOwnerTab.mapBlocks.find((m) => m.id === publishMapId) ||
              null;
            if (!mb) return null;
            return (
              <MapPublishDialog
                open
                onClose={() => setPublishMapId(null)}
                mapBlock={mb}
                overlays={overlays}
                projectId={project.id}
                projectName={project.name}
                groupId={projectGroupId(project)}
                studyArea={studyGeom}
                showMapLabels={Boolean(snapshot.mapUi?.showMapLabels)}
                hideOutsideStudyArea={Boolean(
                  snapshot.mapUi?.hideOutsideStudyArea,
                )}
                layerInspectById={Object.fromEntries(
                  (project.layers || []).map((layer) => [
                    layer.id,
                    {
                      displayField: layer.display_field || null,
                      fieldAliases: layer.field_aliases || null,
                      cardTemplate: layer.card_template || null,
                    },
                  ]),
                )}
                onToast={toast}
              />
            );
          })()
        : null}

      {sourceInspect && mapOverlaysVisible ? (
        <SourceInspectPopup
          key={`${metadataLayerId || ""}:${sourceInspect.id}`}
          data={sourceInspect}
          projectId={project.id}
          projectLayerId={metadataLayerId}
          onClose={() => {
            setSourceInspect(null);
            setMetadataLayerId(null);
          }}
          onEdit={
            metadataLayerId && sourceInspect.visibility !== "public"
              ? (next) => saveLayerMetadata(metadataLayerId, next)
              : undefined
          }
        />
      ) : null}

      <RenameLayerDialog
        open={Boolean(layerRename)}
        initialTitle={layerRename?.currentTitle || ""}
        onConfirm={commitLayerRename}
        onCancel={() => setLayerRename(null)}
      />

      {/* Derive and Quick Analysis portal to the document. Show each on the
          surface that opened it, so a sheet pane does not cover Docs or Slides. */}
      <FloatingPaneHost
        visible={deriveHost === "sheets" ? sheetsSurfaceFront : mapOverlaysVisible}
      >
      {deriveSession ? (
        <DeriveLayerPane
          session={deriveSession}
          projectId={project.id}
          geometry={deriveGeom}
          onGeometryChange={setDeriveGeom}
          sourceFeatureCount={
            (project.layers || []).find(
              (layer) => layer.id === deriveSession.sourceLayerId,
            )?.feature_count ?? null
          }
          sourceGeojson={geojsonByLayer[deriveSession.sourceLayerId]}
          onSourceGeojsonLoaded={(layerId, fc) => {
            setGeojsonByLayer((prev) =>
              prev[layerId]?.features?.length
                ? prev
                : { ...prev, [layerId]: fc },
            );
          }}
          busy={deriveBusy}
          useFieldAlias={useFieldAlias}
          onClose={() => setDeriveSession(null)}
          onOpenTable={
            // Already deriving from that attribute table — the icon would
            // open a second sheet.
            deriveSession.openAsTable
              ? undefined
              : () =>
                  openTableFor(
                    deriveSession.sourceLayerId,
                    deriveSession.sourceTitle,
                  )
          }
          onChange={(patch) =>
            setDeriveSession((prev) => (prev ? { ...prev, ...patch } : prev))
          }
          onCreate={() => void commitDeriveSession()}
        />
      ) : null}
      </FloatingPaneHost>

      {markersSession && mapOverlaysVisible ? (
        <LayerMarkersPane
          session={markersSession}
          geometry={markersGeom}
          onGeometryChange={setMarkersGeom}
          sourceGeojson={geojsonByLayer[markersSession.projectLayerId]}
          config={
            snapshot.tabs
              .flatMap((t) => t.mapBlocks)
              .find((m) => m.id === markersSession.mapBlockId)
              ?.layerMarkers?.[markersSession.projectLayerId] ||
            emptyMarkersConfig()
          }
          useFieldAlias={useFieldAlias}
          onClose={() => setMarkersSession(null)}
          onChange={(next) =>
            patchLayerMarkers(
              markersSession.mapBlockId,
              markersSession.projectLayerId,
              next,
            )
          }
        />
      ) : null}

      <FloatingPaneHost
        visible={
          quickAnalysisHost === "sheets"
            ? sheetsSurfaceFront
            : mapOverlaysVisible
        }
      >
      {quickAnalysisSession ? (
        <QuickAnalysisPane
          session={quickAnalysisSession}
          geometry={quickAnalysisGeom}
          onGeometryChange={setQuickAnalysisGeom}
          projectId={project.id}
          sourceGeojson={geojsonByLayer[quickAnalysisSession.projectLayerId]}
          useFieldAlias={useFieldAlias}
          onClose={() => setQuickAnalysisSession(null)}
          onSaveAsChart={(field, chartType, valueField) => {
            const id = createChartAsset(
              quickAnalysisSession.projectLayerId,
              quickAnalysisSession.layerTitle,
              field,
              chartType,
              valueField,
              quickAnalysisSession.mapBlockId,
            );
            if (id) toast(`Chart · ${chartType} saved to board`);
          }}
        />
      ) : null}
      </FloatingPaneHost>

    </div>
    </ProjectFormatProvider>
  );
}

function MenuItem({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="block w-full px-3 py-1.5 text-left text-zinc-700 hover:bg-zinc-50"
    >
      {label}
    </button>
  );
}

function Modal({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <div className="fixed inset-0 z-[400] flex items-center justify-center bg-black/30 p-4">
      <div className="w-full max-w-sm rounded-xl border border-zinc-200 bg-white p-3 shadow-2xl">
        <div className="mb-2 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-zinc-900">{title}</h2>
          <button type="button" onClick={onClose} className="text-xs text-zinc-500 hover:text-zinc-800">
            Close
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

function humanizeLayerCode(raw: string): string {
  const s = raw.trim();
  if (!s) return "Layer";
  // UUID-ish → keep short
  if (/^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(s)) return "Layer";
  return s
    .replace(/[_.\-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function cleanLayerTitle(
  pl: ProjectLayer | undefined,
  stackTitle?: string | null,
): string {
  // Workspace rename (stack title) wins over catalog display_title.
  const stack = stackTitle?.trim();
  if (stack && stack !== "(" && stack !== ")" && stack.length > 1) return stack;
  const display = pl?.display_title?.trim();
  if (display) return display;
  const cat = pl?.catalog_layer_id?.trim();
  if (cat) return humanizeLayerCode(cat);
  if (stack) return humanizeLayerCode(stack);
  return "Layer";
}

/** Default colors for Match Within Distance result layers (user can restyle). */
function matchAnalysisLayerStyle(
  role: string | undefined,
): import("@/lib/symbology-schema").LayerStyleSpec {
  const palette =
    role === "only_a"
      ? MATCH_ANALYSIS_COLORS.onlyA
      : role === "only_b"
        ? MATCH_ANALYSIS_COLORS.onlyB
        : MATCH_ANALYSIS_COLORS.matched;
  const style = defaultLayerStyle("circle");
  return {
    ...style,
    simple: {
      ...style.simple,
      fillColor: palette.fill,
      fillOpacity: 0.88,
      strokeColor: palette.stroke,
      strokeWidth: 0.75,
      strokeOpacity: 1,
      strokeEnabled: true,
      radius: 5,
    },
  };
}

/** Map block paired to a Match Within Distance Open-in-Sheets workbook. */
function mapBlockIdForAnalysisSession(
  snapshot: import("@/lib/workspace-board").WorkspaceSnapshot,
  session: SheetSession | null | undefined,
): string | null {
  const blockId =
    String(session?.analysisResultsBlockId || "").trim() ||
    (session?.join.kind === "match_analysis"
      ? String(session.join.analysisResultsBlockId || "").trim()
      : "");
  if (!blockId) return null;
  for (const t of snapshot.tabs) {
    for (const b of t.otherBlocks || []) {
      if (b.type === "analysis-results" && b.id === blockId) {
        return (b as AnalysisResultsBlock).mapBlockId || null;
      }
    }
  }
  return null;
}

/** Write Just A / Matched / Just B map styles to match the Venn palette. */
function applyMatchAnalysisMapStyles(
  snapshot: import("@/lib/workspace-board").WorkspaceSnapshot,
  mapBlockId: string,
  layers: {
    matchedLayerId: string;
    onlyALayerId: string;
    onlyBLayerId: string;
  },
): import("@/lib/workspace-board").WorkspaceSnapshot {
  let next = snapshot;
  const pairs: Array<[string, string]> = [
    [layers.onlyALayerId, "only_a"],
    [layers.onlyBLayerId, "only_b"],
    [layers.matchedLayerId, "matched"],
  ];
  for (const [layerId, role] of pairs) {
    if (!layerId) continue;
    next = writeMapLayerStyleSynced(
      next,
      mapBlockId,
      layerId,
      matchAnalysisLayerStyle(role),
      STUDY_AREA_LAYER_ID,
    );
  }
  return next;
}

function inferGeometryKindForLayer(
  pl: ProjectLayer | undefined,
  gj: import("@/lib/layer-filter").FeatureCollection | undefined,
): string {
  // Prefer actual geometry from features (dimension is thematic, not geometry)
  const fromFeatures = (() => {
    const feats = gj?.features || [];
    for (const f of feats) {
      const t = f?.geometry?.type;
      if (!t) continue;
      const kind = inferGeometryKind(t);
      if (kind === "circle") return "point";
      if (kind === "line") return "line";
      if (kind === "fill") return "polygon";
    }
    return null;
  })();
  if (fromFeatures) return fromFeatures;

  const dim = (pl?.dimension || "").toLowerCase();
  if (dim.includes("point")) return "point";
  if (dim.includes("line")) return "line";
  if (dim.includes("poly")) return "polygon";
  return "any";
}

function resolvePickerGeometryKind(
  pl: ProjectLayer | undefined,
  snapshot: WorkspaceSnapshot,
  gj: import("@/lib/layer-filter").FeatureCollection | undefined,
): string {
  const fromApi = (pl?.geometry_kind || "").toLowerCase();
  if (
    fromApi === "point" ||
    fromApi === "line" ||
    fromApi === "polygon" ||
    fromApi === "mixed"
  ) {
    return fromApi;
  }
  const inferred = inferGeometryKindForLayer(pl, gj);
  if (inferred && inferred !== "any") return inferred;
  if (!pl) return "";
  for (const tab of snapshot.tabs || []) {
    for (const map of tab.mapBlocks || []) {
      const g = map.layerStyles?.[pl.id]?.geometry;
      if (g === "circle") return "point";
      if (g === "line") return "line";
      if (g === "fill" || g === "boundary") return "polygon";
    }
  }
  return "";
}

function collectFieldAliasesByLayer(
  layers:
    | { id: string; field_aliases?: Record<string, string> | null }[]
    | undefined,
): Record<string, Record<string, string>> {
  const out: Record<string, Record<string, string>> = {};
  for (const pl of layers || []) {
    if (pl.field_aliases && Object.keys(pl.field_aliases).length) {
      out[pl.id] = pl.field_aliases;
    }
  }
  return out;
}

function citationSpatialLayers(
  layers: ProjectLayer[] | undefined,
  snapshot: WorkspaceSnapshot,
) {
  const inUse = projectLayerIdsInWorkspace(snapshot);
  return (layers || [])
    .filter((layer) => inUse.has(layer.id))
    .map((layer) => ({
      id: layer.id,
      title: layer.display_title,
      citation: layer.citation,
      citation_publisher: layer.citation_publisher,
      citation_url: layer.citation_url,
      citation_year: layer.citation_year,
    }));
}

function isSheetDerivedLayer(pl: ProjectLayer | undefined): boolean {
  return projectLayerIsSheetsAiDerived(pl);
}

function spatialLayersForMap(
  stack: { projectLayerId: string; title?: string }[],
  projectLayers: ProjectLayer[] | undefined,
  geojsonByLayer: Record<string, import("@/lib/layer-filter").FeatureCollection | undefined>,
  hasStudyArea: boolean,
  workspaceTitles?: Map<string, string>,
): {
  id: string;
  title: string;
  geometryKind: string;
  fields: string[];
  featureCount: number;
  coverageKind: string;
  displayMode?: string | null;
}[] {
  const seen = new Set<string>();
  const seenTitles = new Set<string>();
  const layers: {
    id: string;
    title: string;
    geometryKind: string;
    fields: string[];
    featureCount: number;
    coverageKind: string;
    displayMode: string | null;
  }[] = [];
  const pushLayer = (
    id: string,
    titleHint: string | undefined,
    pl: ProjectLayer | undefined,
  ) => {
    if (!id || seen.has(id)) return;
    if (!(projectLayers || []).some((layer) => layer.id === id)) return;
    const gj = geojsonByLayer[id];
    const fromGj = Array.isArray(gj?.features) ? gj.features.length : 0;
    const fromPl =
      typeof pl?.feature_count === "number" ? pl.feature_count : null;
    const geometryKind = inferGeometryKindForLayer(pl, gj);
    const title = cleanLayerTitle(pl, workspaceTitles?.get(id) || titleHint);
    const t = title.trim().toLowerCase();
    if (id === "__study_area__" || t === "study area" || t === "study-area") {
      return;
    }
    // Sheet auto-save + Add as Layer can mint two clean-ai layers with the
    // same name — Overlap Analysis should list that dataset once.
    if (isSheetDerivedLayer(pl) && t && seenTitles.has(t)) return;
    seen.add(id);
    if (t) seenTitles.add(t);
    layers.push({
      id,
      title,
      geometryKind,
      fields: inferFieldsFromGeoJson(gj),
      featureCount: fromPl != null && fromPl >= 0 ? fromPl : fromGj,
      coverageKind: pl?.coverage_kind === "raster" ? "raster" : "vector",
      displayMode: pl?.display_mode ?? null,
    });
  };
  for (const s of stack) {
    const pl = (projectLayers || []).find((l) => l.id === s.projectLayerId);
    pushLayer(s.projectLayerId, s.title, pl);
  }
  // Off-map geospatial project datasets (Sheets with coords, clipped
  // catalog layers) are valid Overlap Analysis inputs — they do not have to
  // sit on this map first.
  for (const pl of projectLayers || []) {
    if (seen.has(pl.id)) continue;
    const gj = geojsonByLayer[pl.id];
    const kind = (
      pl.geometry_kind ||
      inferGeometryKindForLayer(pl, gj)
    ).toLowerCase();
    if (
      kind !== "point" &&
      kind !== "line" &&
      kind !== "polygon" &&
      kind !== "mixed"
    ) {
      continue;
    }
    pushLayer(pl.id, workspaceTitles?.get(pl.id), pl);
  }
  // Study Area is never an analysis input; keep param for call-site compatibility.
  void hasStudyArea;
  return layers;
}

/** Temporary map pin for Dataset AI Edit Values row focus. */
function buildSheetRowFocusOverlay(focus: {
  lng: number;
  lat: number;
  rowId: string;
}): MapOverlay[] {
  const style = defaultLayerStyle("circle");
  style.simple = {
    ...style.simple,
    fillColor: "#7c3aed",
    fillOpacity: 1,
    radius: 5,
    radiusByZoom: [4, 3.5, 7, 4, 10, 5, 13, 6.5, 16, 8],
    strokeColor: "#ffffff",
    strokeWidth: 1.25,
  };
  return [
    {
      id: "__clean_ai_row_focus",
      title: "Sheet focus",
      data: {
        type: "FeatureCollection",
        features: [
          {
            type: "Feature",
            properties: { rowId: focus.rowId },
            geometry: {
              type: "Point",
              coordinates: [focus.lng, focus.lat],
            },
          },
        ],
      },
      style,
      visible: true,
    },
  ];
}
