"use client";

import {
  Fragment,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { applyClampedMenuStyle, useAnchoredMenuPos } from "@/components/workspace/sheets/useAnchoredMenuPos";
import { apiDetailMessage } from "@/lib/api-detail";
import { createPortal } from "react-dom";
import {
  ArrowDownAZ,
  ArrowLeftRight,
  ArrowUpAZ,
  AlignCenter,
  AlignLeft,
  AlignRight,
  AreaChart,
  ArrowDownToLine,
  ArrowUpToLine,
  BarChart3,
  ChartColumn,
  Bold,
  Shuffle,
  Sigma,
  Building2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  CircleHelp,
  Clock,
  ClipboardPaste,
  Copy,
  Download,
  Files,
  Columns2,
  Combine,
  Crosshair,
  Eye,
  EyeOff,
  FolderInput,
  GitBranch,
  Hexagon,
  Italic,
  Images,
  LineChart,
  ListChecks,
  ListFilter,
  Map as MapIcon,
  MapPin,
  Maximize2,
  Minus,
  PaintBucket,
  Pencil,
  PieChart,
  Pin,
  PinOff,
  Play,
  Plus,
  Replace,
  RotateCcw,
  Scissors,
  ScatterChart,
  Sheet,
  Table2,
  Tags,
  Trash2,
  WandSparkles,
  WrapText,
  Wrench,
  X,
  type LucideIcon,
  Activity,
  Type,
} from "lucide-react";

import { DesignHistoryPanel } from "@/components/workspace/design/DesignHistoryPanel";
import { historyDocument } from "@/lib/design-history-payload";
import { prefetchDesignRevisions } from "@/lib/design-revisions";
import { SheetColorPane } from "@/components/workspace/sheets/SheetColorPane";
import { SheetColumnFilterMenu } from "@/components/workspace/sheets/SheetColumnFilterMenu";
import {
  SheetFieldsEditor,
  type RecipeTab,
  type SourceFieldsMap,
} from "@/components/workspace/sheets/SheetFieldsEditor";
import {
  SheetAnalyzePanels,
  type SheetAnalyzePanel,
} from "@/components/workspace/sheets/SheetAnalyzePanels";
import {
  SheetVizStudio,
  type SheetStatMeasure,
  type SheetVizKind,
  type SheetVizStudioOpen,
} from "@/components/workspace/sheets/SheetVizStudio";
import { detectNumericFields } from "@/lib/chart-model";
import {
  SHEET_STAT_GROUPS,
  newSheetVisualAssetId,
  upsertSheetVisualAsset,
  type SheetVisualAsset,
} from "@/lib/sheet-visual-assets";

/** A cell such as "34.08, -118.20" when the row has no geometry. */
function latLonPairFromRow(
  row: SheetPreviewRow,
): { lng: number; lat: number } | null {
  for (const bag of Object.values(row.sourceProps || {})) {
    for (const [key, raw] of Object.entries(bag)) {
      if (!/lat|lon|lng/i.test(key)) continue;
      const match = String(raw ?? "").match(
        /(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)/,
      );
      if (!match) continue;
      const a = Number(match[1]);
      const b = Number(match[2]);
      if (![a, b].every(Number.isFinite)) continue;
      const lat = Math.abs(a) <= 90 && Math.abs(b) > 90 ? a : Math.abs(b) <= 90 ? b : a;
      const lng = lat === a ? b : a;
      if (Math.abs(lat) > 90 || Math.abs(lng) > 180) continue;
      return { lng, lat };
    }
  }
  return null;
}

function xrefFieldOptionLabel(
  forSession: SheetSession,
  field: SheetOutputField,
): string {
  const letter = sheetOutputFieldColumnLetter(forSession, field.id);
  const title = field.alias || field.name;
  return letter ? `${letter} — ${title}` : title;
}

function xrefMovableFields(sess: SheetSession): SheetOutputField[] {
  return orderedSheetOutputFields(sess).filter(
    (f) => !sheetIsCoordinateField(f, sess),
  );
}

function xrefDefaultAggregate(
  lookup: SheetSession | null,
  valueFieldIds: string[],
): SheetLookupAggregate {
  if (!lookup || !valueFieldIds.length) return "first";
  const allNumeric = valueFieldIds.every((id) => {
    const field = lookup.outputFields.find((f) => f.id === id);
    return field?.type === "number";
  });
  return allNumeric ? "average" : "first";
}

import {
  SHEET_COLUMN_WIDTH_MODE_LABEL,
  SHEET_CORNER_W,
  SHEET_SHEET_ZOOM_DEFAULT,
  SHEET_SHEET_ZOOM_MAX,
  SHEET_SHEET_ZOOM_MIN,
  SHEET_SHEET_ZOOM_PRESETS,
  SHEET_SHEET_ZOOM_STEP,
  SheetValuesEditor,
  clampSheetZoom,
  SheetSelectionStatsChip,
  type SheetRibbonLive,
  type SheetValuesChrome,
} from "@/components/workspace/sheets/SheetValuesEditor";
import type { ProjectLayer } from "@/lib/projects";
import { fieldLabel } from "@/lib/field-labels";
import {
  addSheet,
  addSheetSource,
  addSheetCrossReferenceFields,
  addSheetPolygonAreaField,
  activeSheetMatchRole,
  sheetDisplayTitle,
  sheetFieldLooksLikeName,
  sheetRowStatusLabel,
  sheetIsCoordinateField,
  sheetOutputFieldColumnLetter,
  guessSheetNameLikeFieldId,
  sheetLayerContentKey,
  sheetNextLayerTitle,
  coerceSheetSessionToGrid,
  commitSheetActiveSheet,
  sheetSessionForSheet,
  duplicateSheet,
  copySheetToClipboard,
  pasteSheet,
  hasSheetClipboard,
  addSheetLookupField,
  addSheetSpatialWithinField,
  isSheetFindMetricField,
  isSheetSpatialWithinField,
  updateSheetOutputField,
  ensureSheetOutputFieldsFromSources,
  preserveSheetUserEdits,
  listSheetColumnFillFields,
  sheetColumnFillJobKey,
  formatSheetColumnFillSummaryToast,
  buildSheetColumnFillSummary,
  matchSheetSourceFields,
  normalizeSheetWorkbook,
  orderedSheetOutputFields,
  derivedSheetColumns,
  parseSheetPadCol,
  parseSheetPadRow,
  sheetPadColId,
  sheetSessionHasVirtualStatus,
  ensureSheetStatusField,
  removeSheet,
  renameSheet,
  reorderSheetBefore,
  sheetActiveSheetName,
  isDefaultSheetTabName,
  preferredSheetLayerSheetName,
  projectLayerIsSheetsAiDerived,
  remapSheetSessionToCanonicalSources,
  isSheetTitleRow,
  seedSheetPulledValues,
  resetSheetActiveSheet,
  switchSheet,
  sheetIsViewLocked,
  setSheetViewLocked as applySheetViewLock,
  isMatchLinkedSheet,
  sheetActiveSheetReviewsAnalysis,
  updateSheetView,
  SHEET_SHEET_CAP,
  SHEET_TRANSFER_NEW_TAB,
  SHEET_DEFAULT_TITLE,
  SHEET_TITLE_ROW_ID,
  setSheetPrimarySource,
  sheetDefaultSourceKey,
  validateSheetSession,
  type SheetOutputField,
  type SheetSession,
  type SheetLookupAggregate,
  type SheetSourceFieldMeta,
} from "@/lib/sheet-document";
import { SheetHoldLockButton } from "@/components/workspace/sheets/SheetHoldLockButton";
import {
  SHEET_CLEAN_PANE_GEOM,
  SHEET_JOB_PANE_GEOM,
  SheetExportMenu,
  SheetsJobPane,
  SheetVisualsPane,
  type SheetExportKind,
  type SheetJobItem,
  type SheetJobPaneId,
} from "@/components/workspace/sheets/SheetsJobPane";
import type {
  SheetJobConfigContext,
  SheetJobDraft,
  SheetJobPayload,
} from "@/components/workspace/sheets/SheetsJobConfig";
import type { FloatingPaneGeometry } from "@/lib/workspace-board";
import {
  SHEET_OPERATIONS_JOBS,
  SHEET_RESEARCH_JOBS,
} from "@/lib/sheet-analysis";
import {
  sheetViewportKey,
  readSheetViewport,
} from "@/lib/sheet-viewport";
import {
  applySheetCapitalization,
  applySheetLocateHits,
  collectSheetLocateQueries,
  sheetLocateFieldRejectReason,
  applySheetColumnFillHits,
  applySheetLookup,
  hitsFromPolygonGeojson,
  mergePolygonFillHits,
  polygonFillHitQuality,
  polygonFillHitIsOutside,
  buildSheetPreviewRows,
  buildSheetEditValuesMapData,
  SHEET_LOCATE_CAP,
  SHEET_LOCATE_BATCH,
  SHEET_LOOKUP_CAP,
  SHEET_PREVIEW_LAYER_ID,
  SHEET_SPATIAL_WITHIN_BATCH,
  sheetLineagePayload,
  sheetRowLatLon,
  downloadSheetBlob,
  loadSheetGeojsonBundle,
  inferSheetSourceFieldsFromGeojson,
  inferSheetSourceFieldsFromPreviewRows,
  matchSheetPreviewRowFromMapPick,
  materializeSheetCsv,
  materializeSheetFeatureCollection,
  sheetChartFormulaPlan,
  formatSheetCellDisplay,
  resolveSheetCellValue,
  ensureSheetLocateCoordFields,
  pullSheetLayerColumn,
  partitionMatchAnalysisFieldNames,
  mergeSheetSourceFieldMeta,
  sheetMatchPreviewNeedsRebuild,
  sheetPreviewCacheCoversBundle,
  sheetPreviewCacheDropsShapes,
  type SheetCapitalizeMode,
  type SheetColumnFillHit,
  type SheetPreviewRow,
} from "@/lib/sheet-materialize";
import { boundsFromGeometry } from "@/lib/map-table-focus";
import { isViewportTileLayer } from "@/lib/projects";
import { fetchViewportIdentify, viewportPaint } from "@/lib/viewport-tiles";
import {
  sheetRowsCacheKey,
  getSheetRowsCache,
  setSheetRowsCache,
} from "@/lib/sheet-preview-cache";
import type { FeatureCollection, Geometry } from "geojson";
import { isPolygonLayerKind } from "@/lib/symbology-schema";
import {
  fetchLayerGeojson,
  isDatasetAiLookupLayer,
} from "@/lib/workspace-actions";
import { setAttrTableSession } from "@/lib/attr-table-session";
import type { LayerCondition } from "@/lib/layer-filter";
import type { TableRowSelectionCriteria } from "@/lib/workspace-board";
import { useLatestRef } from "@/lib/use-latest-ref";

const SHEET_STATUS_COL_KEY = "__status";

/** Local draft so typing does not re-render the spreadsheet. */
function IsolatedRenameInput({
  initialName,
  onCommit,
  onCancel,
  className,
}: {
  initialName: string;
  onCommit: (name: string) => void;
  onCancel: () => void;
  className: string;
}) {
  const [draft, setDraft] = useState(initialName);
  const done = useRef(false);

  function commit() {
    if (done.current) return;
    done.current = true;
    onCommit(draft);
  }

  function cancel() {
    if (done.current) return;
    done.current = true;
    onCancel();
  }

  return (
    <input
      autoFocus
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          commit();
        } else if (e.key === "Escape") {
          e.preventDefault();
          cancel();
        }
      }}
      className={className}
    />
  );
}

type Props = {
  session: SheetSession;
  onChange: (
    next: SheetSession,
    opts?: { history?: boolean | "coalesce" },
  ) => void;
  projectId: string;
  projectLayers: ProjectLayer[];
  /** Layers still on a visible map / board card — pickers ignore leftover clips. */
  workspaceLayerIds?: string[];
  /** Layers actually on a map stack (what you can see in map view). */
  mapLayerIds?: string[];
  /** Map GeoJSON already loaded for those layers — fill fallback. */
  mapGeojsonByLayer?: Record<string, FeatureCollection | undefined>;
  useFieldAlias?: boolean;
  preferNominatim?: boolean;
  onToast?: (msg: string) => void;
  onSaveAsLayer?: (payload: {
    title: string;
    featureCollection: FeatureCollection<Geometry | null>;
    lineage: Record<string, unknown>;
    /** Add as Map places a map card. Add as Layer places a board layer card. Quiet persist skips both. */
    placeOnMap?: boolean;
    /** When false, persist only — no map block, no layer card, no tab switch. */
    revealOnBoard?: boolean;
    /** Copy this new layer into the project's private catalog folder. */
    publishCatalog?: boolean;
    /** Reuse a layer already saved from this sheet (place on a map, no new POST). */
    existingLayerId?: string;
  }) => Promise<{ layerId: string } | null>;
  /** Open map split and fly to a row. `bounds` fits the feature instead of a fixed zoom. */
  onFocusRowOnMap?: (
    coords: {
      lng: number;
      lat: number;
      rowId: string;
    },
    opts?: {
      zoom?: boolean;
      bounds?: [number, number, number, number];
      locate?: boolean;
      pin?: boolean;
      geometry?: { type: string; coordinates?: unknown } | null;
      /** Source layer, so a large tile layer can load that polygon. */
      layerId?: string | null;
      featureId?: string | null;
      /** Row fields for the attribute card that sits on the map. */
      properties?: Record<string, unknown> | null;
    },
  ) => void;
  /** Attribute-table Locate toggle. Parent owns it so fullscreen can turn it off. */
  locateActive?: boolean;
  onLocateActiveChange?: (on: boolean) => void;
  focusedMapRowId?: string | null;
  /** Clear Dataset AI map focus pin. */
  onClearRowMapFocus?: () => void;
  /** True when map+tab split is showing (~⅓ map · ⅔ Sheets). */
  compactMapSplit?: boolean;
  /** Map feature pick → reverse-highlight table row. */
  mapFeaturePick?: {
    token: number;
    projectLayerId: string;
    featureId: string | null;
    properties: Record<string, unknown>;
    lngLat: [number, number];
  } | null;
  onMapFeaturePickConsumed?: () => void;
  /**
   * Source-less workbooks publish New Dataset points for the map.
   * Sourced sheets keep the project layer visible (same dataset as the grid).
   */
  onEditValuesMapState?: (
    state: {
      data: FeatureCollection;
      focusedRowId: string | null;
      title: string;
    } | null,
  ) => void;
  /** Attribute Table entry: inspect a catalog layer without write-through. */
  inspectBound?: boolean;
  writable?: boolean;
  inspectLayerId?: string | null;
  hideInsertLayer?: boolean;
  mapMode?: "source" | "dataset";
  onMapModeChange?: (mode: "source" | "dataset") => void;
  /** Sheet tab renamed — keep the linked project layer title in lockstep. */
  onSheetRenamed?: (name: string) => void;
  /** This workbook’s workspace tab — Copy can target it; Move cannot. */
  workbookTabId?: string;
  /** Home / Group Visuals: open this pinned Visualize draft. */
  initialVisualId?: string | null;
  canRestoreHistory?: boolean;
  /** Sheet tabs in this project (includes this workbook). */
  workbookTabs?: { id: string; title: string; sheetCount: number }[];
  /** Design tabs this visual can be placed on. */
  designTabs?: { id: string; title: string }[];
  onInsertVisual?: (asset: SheetVisualAsset, designTabId: string) => void;
  /** Copy or move a subsheet into a Sheet tab. */
  onTransferSheet?: (opts: {
    targetTabId: string;
    sheetId: string;
    mode: "copy" | "move";
    session: SheetSession;
  }) => boolean;
  onRequestWrite?: (pending?: {
    rowId: string;
    fieldId: string;
    seed?: string;
  }) => void;
  onInspectRowSelect?: (indices: number[]) => void;
  onExportChart?: (
    field: string,
    chartType: "bar" | "line" | "pie" | "scatter" | "area" | "histogram",
    valueField?: string,
    opts?: {
      excludeValues?: number[];
      excludeBlank?: boolean;
      snapshotRows?: Record<string, unknown>[];
      style?: import("@/lib/chart-model").ChartStyle;
    },
  ) => void;
  onDerive?: (
    condition: LayerCondition,
    opts?: { includeFields?: string[] },
  ) => void;
  /** Open the shared floating Derive Layer pane for this sheet's source layer. */
  onDeriveLayer?: (
    sourceLayerId: string,
    sourceTitle: string,
    opts?: {
      /** Tab column order so the Derive picker matches the sheet. */
      orderedFields?: string[];
      /**
       * The sheet's live FeatureCollection (formula/added columns + unsaved
       * edits) so Derive filters live data, not the stored layer.
       */
      featureCollection?: FeatureCollection<Geometry | null> | null;
      /** Columns that are not on the stored layer (formulas, added fields). */
      liveOnlyFields?: string[];
      formulaPlan?: ReturnType<typeof sheetChartFormulaPlan>;
      sheetColumns?: import("@/lib/sheet-document").DerivedSheetColumn[];
    },
  ) => void;
  /** The sheet's only source layer is gone from the project. Drop this sheet. */
  onBackingLayerRemoved?: (projectLayerId: string) => void;
  /**
   * Put this sheet's backing geospatial layer on the map and switch to the map
   * view. Repeatable even if the layer is already on a map.
   */
  onMoveToMap?: (projectLayerId: string, title: string) => void;
  /** Open the layer Quick Analysis pane (same one the map layer uses). */
  onQuickSummary?: (projectLayerId: string, title: string) => void;
  /** Shared Toolbox library. The button stays pressed while that pane is open. */
  toolboxOpen?: boolean;
  onOpenToolbox?: () => void;
  /** A Toolbox row that should open its sheet job on this table. */
  pendingSheetJob?: string | null;
  onPendingSheetJobHandled?: () => void;
  /** A derive is copying rows into this sheet. Paint the cache; do not refetch. */
  rowStreaming?: boolean;
  /** Bumps as each copied page lands so the grid shows the new rows. */
  rowStream?: number;
  onSaveFigure?: (opts: {
    field: string;
    measure: SheetStatMeasure;
    scope: "all" | "selected";
    excludeValues?: number[];
    excludeBlank?: boolean;
  }) => void;
  onMoveRowsToWorkspace?: (opts: {
    indices: number[];
    visibleFields: string[];
    rows: Record<string, unknown>[];
    selectionCriteria: TableRowSelectionCriteria;
  }) => void;
};

function layerLabel(l: ProjectLayer): string {
  return l.display_title || l.catalog_layer_id || l.id.slice(0, 8);
}

const CITY_LAYER_RE = /city|cities|municip|LAY-L002/i;
const CITY_FIELD_RANK = [
  /^city_name$/i,
  /^cityname$/i,
  /^city$/i,
  /^name$/i,
  /^place$/i,
  /^places$/i,
  /^jurname$/i,
  /^jurisdict/i,
  /^namelsad$/i,
];

function isCityPolygonLayer(l: ProjectLayer): boolean {
  if (!isPolygonLayerKind(l.geometry_kind)) return false;
  const hay = `${l.display_title || ""} ${l.catalog_layer_id || ""} ${l.layer_key || ""}`;
  return CITY_LAYER_RE.test(hay);
}

function pickCityPolygonLayer(
  layers: ProjectLayer[],
): ProjectLayer | undefined {
  const cities = layers.filter(isCityPolygonLayer);
  return (
    cities.find(
      (l) =>
        /LAY-L002/i.test(l.catalog_layer_id || "") ||
        /LAY-L002/i.test(l.layer_key || ""),
    ) ||
    cities.find((l) => /california\s+cit/i.test(l.display_title || "")) ||
    cities[0]
  );
}

function isCityColumnName(name: string): boolean {
  return /^city(?:_\d+)?$/i.test(name.trim());
}

function findExistingCityField(
  session: SheetSession,
  cityLayerId?: string,
) {
  const byName = session.outputFields.find((f) =>
    isCityColumnName(f.alias || f.name),
  );
  if (byName) return byName;
  if (!cityLayerId) return undefined;
  return session.outputFields.find((f) => {
    const rule = f.valueRule;
    return rule?.kind === "spatial_within" && rule.polygonLayerId === cityLayerId;
  });
}

function pickCityNameField(
  fields: string[],
  displayField?: string | null,
): string | null {
  const usable = fields.filter((n) => n && !n.startsWith("__"));
  if (
    displayField &&
    usable.includes(displayField) &&
    !displayField.startsWith("__")
  ) {
    return displayField;
  }
  for (const re of CITY_FIELD_RANK) {
    const hit = usable.find((n) => re.test(n));
    if (hit) return hit;
  }
  return (
    usable.find((n) => !/^(geom|geometry|shape|lat|lon|lng)/i.test(n)) ||
    usable[0] ||
    null
  );
}

function sameIdList(prev: string[], next: string[]): boolean {
  if (prev.length !== next.length) return false;
  for (let i = 0; i < prev.length; i += 1) {
    if (prev[i] !== next[i]) return false;
  }
  return true;
}

/** Skip parent setState when the map overlay would be the same points. */
function editValuesMapPublishSig(
  state: {
    data: {
      features: Array<{
        geometry?: { type?: string; coordinates?: unknown } | null;
        properties?: Record<string, unknown> | null;
      }>;
    };
    focusedRowId: string | null;
    title: string;
  } | null,
): string {
  if (!state) return "null";
  let body = "";
  for (const feature of state.data.features) {
    const id = String(feature.properties?.__row_id ?? "");
    const geometry = feature.geometry;
    const point =
      geometry?.type === "Point" && Array.isArray(geometry.coordinates)
        ? `${geometry.coordinates[0]},${geometry.coordinates[1]}`
        : geometry?.type || "";
    body += `${id}:${point};`;
  }
  return `${state.title}|${state.focusedRowId || ""}|${body}`;
}

async function fetchSourceFields(
  projectId: string,
  layerId: string,
  aliases: Record<string, string> | null | undefined,
  descriptions: Record<string, string> | null | undefined,
): Promise<SheetSourceFieldMeta[]> {
  const res = await fetch(
    `/api/projects/${projectId}/layers/${layerId}/attributes?limit=50`,
  );
  const data = (await res.json().catch(() => ({}))) as {
    fields?: string[];
  };
  const names = Array.isArray(data.fields) ? data.fields : [];
  return names
    .filter((n) => n && !n.startsWith("__"))
    .map((name) => ({
      name,
      alias: fieldLabel(name, aliases, { useAlias: true }),
      description: descriptions?.[name]?.trim() || undefined,
      type: "string" as const,
    }));
}

const FEATURE_ID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function sheetRowFeatureId(
  row: {
    id?: string;
    sourceProps?: Record<string, Record<string, unknown> | undefined>;
  } | null,
): string | null {
  if (!row) return null;
  for (const bag of Object.values(row.sourceProps || {})) {
    for (const key of ["__feature_id", "a_feature_id", "b_feature_id"]) {
      const id = String(bag?.[key] ?? "").trim();
      if (FEATURE_ID_RE.test(id)) return id;
    }
  }
  const tail = String(row.id || "").split(":").pop() || "";
  return FEATURE_ID_RE.test(tail) ? tail : null;
}

function sheetRowAttributeProperties(
  row: {
    sourceProps?: Record<string, Record<string, unknown> | undefined>;
  } | null,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const bag of Object.values(row?.sourceProps || {})) {
    if (!bag) continue;
    for (const [key, value] of Object.entries(bag)) {
      if (key.startsWith("__")) continue;
      if (out[key] === undefined) out[key] = value;
    }
  }
  return out;
}

export function SheetWorkspaceTab({
  session,
  onChange,
  projectId,
  projectLayers,
  workspaceLayerIds,
  mapLayerIds,
  mapGeojsonByLayer,
  onToast,
  onSaveAsLayer,
  onFocusRowOnMap,
  locateActive: locateActiveProp = false,
  onLocateActiveChange,
  focusedMapRowId,
  onClearRowMapFocus,
  mapFeaturePick = null,
  onMapFeaturePickConsumed,
  onEditValuesMapState,
  compactMapSplit = false,
  inspectBound = false,
  writable = true,
  inspectLayerId = null,
  hideInsertLayer: _hideInsertLayer = false,
  mapMode: mapModeProp,
  onMapModeChange,
  onSheetRenamed,
  workbookTabId,
  initialVisualId = null,
  canRestoreHistory = false,
  workbookTabs = [],
  designTabs = [],
  onInsertVisual,
  onTransferSheet,
  onRequestWrite,
  onInspectRowSelect,
  onExportChart,
  onDerive,
  onDeriveLayer,
  onBackingLayerRemoved,
  onMoveToMap,
  onQuickSummary,
  toolboxOpen = false,
  onOpenToolbox,
  pendingSheetJob = null,
  onPendingSheetJobHandled,
  rowStreaming = false,
  rowStream = 0,
  onSaveFigure,
  onMoveRowsToWorkspace,
  preferNominatim = false,
}: Props) {
  const inWorkspace = new Set(
    workspaceLayerIds != null
      ? workspaceLayerIds
      : (projectLayers || []).map((l) => l.id),
  );
  const backingLayerId =
    session.join?.kind && session.join.kind !== "none"
      ? ""
      : session.sources.length === 1
        ? session.sources[0]?.projectLayerId || ""
        : "";
  const projectLayerKey = (projectLayers || []).map((layer) => layer.id).join("\n");
  const backingRemovedRef = useRef(onBackingLayerRemoved);
  useEffect(() => {
    backingRemovedRef.current = onBackingLayerRemoved;
  });
  useEffect(() => {
    if (
      !backingLayerId ||
      backingLayerId.startsWith("pending:") ||
      backingLayerId.startsWith("__")
    ) {
      return;
    }
    if (!projectLayerKey) return;
    if (projectLayerKey.split("\n").includes(backingLayerId)) return;
    const timer = window.setTimeout(() => {
      backingRemovedRef.current?.(backingLayerId);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [backingLayerId, projectLayerKey]);
  const clipped = (projectLayers || []).filter((l) => {
    const alive =
      l.status === "clipped" || l.status === "ready" || Boolean(l.feature_count);
    if (!alive) return false;
    if (inWorkspace.has(l.id)) return true;
    // Sheet-derived lookup tables (null geom) stay pickable off-map.
    if (projectLayerIsSheetsAiDerived(l)) {
      return true;
    }
    // Catalog polygons stay pickable after they leave the map — fill reads
    // stored features, not MapLibre.
    return isPolygonLayerKind(l.geometry_kind) && isDatasetAiLookupLayer(l);
  });
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyPreview, setHistoryPreview] = useState<SheetSession | null>(
    null,
  );
  const viewLocked = sheetIsViewLocked(session);
  const structureEnabled = (!inspectBound || writable) && !historyOpen;
  const writeEnabled = structureEnabled && !viewLocked;
  const chartLayerId =
    inspectLayerId ||
    session.outputLayerId ||
    session.sources[0]?.projectLayerId ||
    null;
  const analyzeSessionKey = chartLayerId || `dai:${session.title}`;

  const [fieldsBySource, setFieldsBySource] = useState<SourceFieldsMap>({});
  const [loadingSources, setLoadingSources] = useState<Set<string>>(
    () => new Set(),
  );
  const [previewRows, setPreviewRows] = useState<SheetPreviewRow[]>(() => {
    if (!projectId) return [];
    if (!session.sources.length) {
      return buildSheetPreviewRows(session, {});
    }
    return getSheetRowsCache(sheetRowsCacheKey(projectId, session)) ?? [];
  });
  const [previewLoadState, setPreviewLoadState] = useState<
    "idle" | "loading" | "ready" | "error"
  >(() => {
    if (!projectId) return "idle";
    if (!session.sources.length) return "ready";
    return getSheetRowsCache(sheetRowsCacheKey(projectId, session))
      ? "ready"
      : "loading";
  });
  const [mapSelectRowId, setMapSelectRowId] = useState<string | null>(null);
  const [mapSelectToken, setMapSelectToken] = useState(0);
  const [findRequestToken, setFindRequestToken] = useState(0);
  const [findReplaceRequestToken, setFindReplaceRequestToken] = useState(0);
  const [saving, setSaving] = useState(false);
  const [selectedOutputIds, setSelectedOutputIds] = useState<string[]>([]);
  const outputSelectAnchor = useRef<string | null>(null);
  const [selectedValueFieldIds, setSelectedValueFieldIds] = useState<string[]>(
    () =>
      readSheetViewport(
        sheetViewportKey(
          workbookTabId,
          session.activeSheetId || session.sheets?.[0]?.id,
        ),
      )?.selectedFieldIds || [],
  );
  const selectedValueFieldId =
    selectedValueFieldIds[selectedValueFieldIds.length - 1] ?? null;
  const selectedRealFieldId =
    selectedValueFieldId && parseSheetPadCol(selectedValueFieldId) == null
      ? selectedValueFieldId
      : null;
  const selectedAnalyzeNames = selectedValueFieldIds
    .map((id) => session.outputFields.find((f) => f.id === id)?.name || "")
    .filter(Boolean);
  const analyzeRecords = useMemo(() => {
    return previewRows.map((row) => {
      const rec: Record<string, unknown> = {};
      for (const f of session.outputFields) {
        rec[f.name] = resolveSheetCellValue(
          f,
          row,
          session.manualValues,
          session.aiSuggestions,
          session,
        );
      }
      return rec;
    });
  }, [previewRows, session]);
  const analyzeNumeric = useMemo(
    () => new Set(detectNumericFields(analyzeRecords)),
    [analyzeRecords],
  );
  const valueSelectAnchor = useRef<string | null>(null);
  const [capitalizeOpen, setCapitalizeOpen] = useState(false);
  const filterBtnRef = useRef<HTMLButtonElement | null>(null);
  const [columnFilterOpen, setColumnFilterOpen] = useState(false);
  const [roleOpen, setRoleOpen] = useState(false);
  const roleBtnRef = useRef<HTMLButtonElement | null>(null);
  const [formatMenuOpen, setFormatMenuOpen] = useState(false);
  const formatBtnRef = useRef<HTMLButtonElement | null>(null);
  const [formatMenuPos, setFormatMenuPos] = useState<{
    top: number;
    left: number;
  } | null>(null);
  const [roleMenuPos, setRoleMenuPos] = useState<{
    top: number;
    left: number;
  } | null>(null);
  const [wrapMenuOpen, setWrapMenuOpen] = useState(false);
  const wrapBtnRef = useRef<HTMLButtonElement | null>(null);
  const [fontSizeMenuOpen, setFontSizeMenuOpen] = useState(false);
  const fontSizeBtnRef = useRef<HTMLButtonElement | null>(null);
  const [fontSizeMenuPos, setFontSizeMenuPos] = useState<{
    top: number;
    left: number;
  } | null>(null);
  const [colorPane, setColorPane] = useState<null | "fill" | "text">(null);
  const fillBtnRef = useRef<HTMLButtonElement | null>(null);
  const textBtnRef = useRef<HTMLButtonElement | null>(null);
  const [colorPanePos, setColorPanePos] = useState<{
    top: number;
    left: number;
  } | null>(null);
  const [wrapMenuPos, setWrapMenuPos] = useState<{
    top: number;
    left: number;
  } | null>(null);
  const [locating, setLocating] = useState(false);
  const [locateFieldIds, setLocateFieldIds] = useState<string[]>([]);
  const [locateProgress, setLocateProgress] = useState<{
    done: number;
    total: number;
    label?: string;
  } | null>(null);
  const [filling, setFilling] = useState(false);
  const fillingRef = useRef(false);
  const jobApplyBusyRef = useRef(false);
  const [jobApplyBusy, setJobApplyBusy] = useState(false);
  const autoFillFailRef = useRef(false);
  const fillToastVisitRef = useRef<string | null>(null);
  const [valuesChrome, setValuesChrome] = useState<SheetValuesChrome | null>(
    null,
  );
  const [ribbonLive, setRibbonLive] = useState<{
    mode: SheetRibbonLive;
    rowId: string | null;
    fieldId: string | null;
  } | null>(null);
  const hasGridSelection = Boolean(valuesChrome?.hasSelection || ribbonLive);
  const onHiddenBar = Boolean(valuesChrome?.canUnhideSelected);
  const formatEnabled = writeEnabled && hasGridSelection && !onHiddenBar;
  const structureToolsEnabled =
    writeEnabled &&
    !onHiddenBar &&
    (Boolean(valuesChrome?.rowOrColumnSelected) ||
      ribbonLive?.mode === "column" ||
      ribbonLive?.mode === "row" ||
      ribbonLive?.mode === "sheet");
  const sortableFieldId =
    selectedRealFieldId ||
    (valuesChrome?.activeFieldId &&
    parseSheetPadCol(valuesChrome.activeFieldId) == null
      ? valuesChrome.activeFieldId
      : null) ||
    (ribbonLive?.fieldId && parseSheetPadCol(ribbonLive.fieldId) == null
      ? ribbonLive.fieldId
      : null);
  const columnToolsEnabled = Boolean(
    sortableFieldId && (valuesChrome || ribbonLive) && !onHiddenBar,
  );
  const hideEnabled = Boolean(
    !onHiddenBar &&
      (valuesChrome?.canHideSelected ||
        ribbonLive?.mode === "column" ||
        ribbonLive?.mode === "sheet"),
  );
  const wrapIsCut = valuesChrome?.selectionStyle?.wrap !== "wrap";
  const SHEET_FONT_SIZES = [10, 11, 12, 14, 16, 18] as const;
  const fontSizeValue = valuesChrome?.selectionFontSize ?? null;
  const fontSizeLabel =
    fontSizeValue === "mixed"
      ? "–"
      : fontSizeValue != null
        ? String(fontSizeValue)
        : "11";
  const [matchPicks, setMatchPicks] = useState<Record<string, string>>({});
  const [recipeOpen, setRecipeOpen] = useState(false);
  const [recipeTabHint] = useState<RecipeTab>("empty");
  const [crossRefOpen, setCrossRefOpen] = useState(false);
  const [xrefMatchOn, setXrefMatchOn] = useState("");
  const [xrefSheetId, setXrefSheetId] = useState("");
  const [xrefMatchTo, setXrefMatchTo] = useState("");
  const [xrefBringOver, setXrefBringOver] = useState<string[]>([]);
  const [xrefInsertAfter, setXrefInsertAfter] = useState("");
  const [xrefAggregate, setXrefAggregate] =
    useState<SheetLookupAggregate>("first");
  const [analyzePanel, setAnalyzePanel] = useState<SheetAnalyzePanel>(null);
  const [mapModeLocal] = useState<"source" | "dataset">(
    inspectBound ||
      session.join.kind === "match_analysis" ||
      session.sources.length > 0
      ? "source"
      : "dataset",
  );
  const mapMode = mapModeProp ?? mapModeLocal;
  const pinnedFieldIds = session.sheetView?.pinnedFieldIds || [];
  const [ribbonMenu, setRibbonMenu] = useState<
    | null
    | "export"
    | "clean"
    | "research"
    | "locate"
    | "operations"
    | "stats"
    | "visualize"
    | "misc"
    | "tools"
    | "map"
    | "visual-assets"
  >(null);
  const [statsGroupFlyout, setStatsGroupFlyout] = useState<string | null>(
    null,
  );
  const [statsFlyout, setStatsFlyout] = useState<SheetStatMeasure | null>(
    null,
  );
  const [vizFlyout, setVizFlyout] = useState<SheetVizKind | null>(null);
  const [vizStudio, setVizStudio] = useState<SheetVizStudioOpen | null>(null);
  const ribbonRef = useRef<HTMLDivElement | null>(null);
  const menuRowRef = useRef<HTMLDivElement | null>(null);
  const toolRowRef = useRef<HTMLDivElement | null>(null);
  const ribbonNeedRef = useRef(0);
  const [ribbonCompact, setRibbonCompact] = useState(false);
  useLayoutEffect(() => {
    if (!ribbonLive) return;
    ribbonRef.current
      ?.querySelector(":scope > style[data-sheet-ribbon-live]")
      ?.remove();
  }, [ribbonLive]);
  useLayoutEffect(() => {
    const root = ribbonRef.current;
    const menu = menuRowRef.current;
    if (!root || !menu) return;
    let timer = 0;
    const contentWidth = (el: HTMLElement) => {
      let width = 0;
      let count = 0;
      for (const node of el.children) {
        if (!(node instanceof HTMLElement)) continue;
        const pos = getComputedStyle(node).position;
        if (pos === "absolute" || pos === "fixed" || node.hidden) continue;
        width += node.offsetWidth;
        count += 1;
      }
      if (count > 1) {
        const gap = Number.parseFloat(getComputedStyle(el).columnGap) || 0;
        width += gap * (count - 1);
      }
      return width;
    };
    const measure = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        const tools = toolRowRef.current;
        const zoomReserve = 148;
        const menuNeed = contentWidth(menu) + zoomReserve;
        const toolNeed = tools ? contentWidth(tools) : 0;
        const need = Math.max(menuNeed, toolNeed);
        const menuRoom = menu.clientWidth;
        const toolRoom = tools?.clientWidth ?? menuRoom;
        const room = Math.min(menuRoom, toolRoom);
        const tight = menuNeed > menuRoom + 2 || toolNeed > toolRoom + 2;
        if (!ribbonCompact && tight) {
          ribbonNeedRef.current = need;
          setRibbonCompact(true);
          return;
        }
        if (ribbonCompact && room >= ribbonNeedRef.current + 24) {
          setRibbonCompact(false);
        }
      }, 0);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(root);
    return () => {
      window.clearTimeout(timer);
      ro.disconnect();
    };
  }, [ribbonCompact, historyOpen, chartLayerId, onQuickSummary]);
  const sheetStripRef = useRef<HTMLDivElement | null>(null);
  const [sheetMenuId, setSheetMenuId] = useState<string | null>(null);
  const [sheetMenuFlyout, setSheetMenuFlyout] = useState<
    "copy" | "move" | null
  >(null);
  const [sheetMenuPos, setSheetMenuPos] = useState<{
    bottom: number;
    left: number;
  } | null>(null);
  const sheetMenuCloseTimerRef = useRef(0);
  const ribbonMenuCloseTimerRef = useRef(0);
  const formatMenuCloseTimerRef = useRef(0);
  const [sheetZoom, setSheetZoom] = useState(SHEET_SHEET_ZOOM_DEFAULT);
  const [zoomMenuOpen, setZoomMenuOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [jobPane, setJobPane] = useState<SheetJobPaneId | null>(null);
  const [focusedJobId, setFocusedJobId] = useState<string | null>(null);
  const [jobGeom, setJobGeom] = useState<FloatingPaneGeometry>(
    SHEET_JOB_PANE_GEOM,
  );

  useEffect(() => {
    if (!pendingSheetJob) return;
    const jobId = pendingSheetJob;
    const id = window.setTimeout(() => {
      setFocusedJobId(jobId);
      setJobPane("toolbox");
      onPendingSheetJobHandled?.();
    }, 0);
    return () => window.clearTimeout(id);
  }, [pendingSheetJob, onPendingSheetJobHandled]);
  const [cleanGeom, setCleanGeom] = useState<FloatingPaneGeometry>(
    SHEET_CLEAN_PANE_GEOM,
  );
  const [centerPane, setCenterPane] = useState<"visuals" | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [renamingSheetId, setRenamingSheetId] = useState<string | null>(null);
  const [sheetMovingId, setSheetMovingId] = useState<string | null>(null);
  const [sheetSlot, setSheetSlot] = useState<{
    x: number;
    top: number;
    height: number;
  } | null>(null);
  const sheetDragRef = useRef<{
    fromId: string;
    startX: number;
    startY: number;
    armed: boolean;
    beforeId: string | null;
    pointerId: number;
  } | null>(null);
  const sheetDragHoldRef = useRef(0);
  const sheetDragXRef = useRef(0);
  const skipSheetClickRef = useRef(false);

  const onChangeRef = useLatestRef(onChange);
  const onToastRef = useLatestRef(onToast);
  const sessionRef = useLatestRef(session);
  const previewRowsTimerRef = useRef(0);
  const mapPublishSigRef = useRef<string | null>(null);
  useEffect(() => {
    return () => window.clearTimeout(previewRowsTimerRef.current);
  }, []);
  useEffect(() => {
    return () => window.clearTimeout(sheetMenuCloseTimerRef.current);
  }, []);
  useEffect(() => {
    return () => window.clearTimeout(ribbonMenuCloseTimerRef.current);
  }, []);
  useEffect(() => {
    return () => window.clearTimeout(formatMenuCloseTimerRef.current);
  }, []);
  useEffect(() => {
    return () => window.clearTimeout(sheetDragHoldRef.current);
  }, []);
  function publishPreviewRows(rows: SheetPreviewRow[]) {
    window.clearTimeout(previewRowsTimerRef.current);
    previewRowsTimerRef.current = window.setTimeout(() => {
      setPreviewRows(rows);
      setPreviewLoadState("ready");
      seedMatchSchemaFromRows(rows);
    }, 0);
  }
  const handleSaveRef = useRef<
    (opts?: { placeOnMap?: boolean; quiet?: boolean }) => Promise<void>
  >(async () => {});
  const layerNameAlignedRef = useRef(false);
  const openedVisualRef = useRef(false);

  function persistSession(
    next: SheetSession,
    opts?: { history?: boolean | "coalesce" },
  ) {
    const committed = commitSheetActiveSheet(
      next.sheets?.length ? next : normalizeSheetWorkbook(next),
    );
    if (
      sessionRef.current &&
      JSON.stringify(committed) === JSON.stringify(sessionRef.current)
    ) {
      return;
    }
    sessionRef.current = committed;
    onChangeRef.current(committed, opts);
  }
  const showSheetsHistory = Boolean(projectId && workbookTabId);
  useEffect(() => {
    if (!historyOpen) return;
    const id = window.setTimeout(() => {
      setRibbonMenu(null);
      setRecipeOpen(false);
      setCrossRefOpen(false);
      setAnalyzePanel(null);
      setVizStudio(null);
      setHelpOpen(false);
      setColumnFilterOpen(false);
      setCapitalizeOpen(false);
      setRoleOpen(false);
      setColorPane(null);
      setFontSizeMenuOpen(false);
      setWrapMenuOpen(false);
      setZoomMenuOpen(false);
      closeSheetMenu();
      setRenamingSheetId(null);
    }, 0);
    return () => window.clearTimeout(id);
  }, [historyOpen]);
  useEffect(() => {
    if (!projectId || !workbookTabId) return;
    const prime = window.setTimeout(() => {
      void prefetchDesignRevisions(projectId, workbookTabId);
    }, 0);
    const id = window.setInterval(() => {
      void fetch(
        `/api/projects/${projectId}/tabs/${encodeURIComponent(workbookTabId)}/revisions`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "same-origin",
          body: JSON.stringify({
            document: historyDocument({
              format: "sheets",
              cleanAi: sessionRef.current,
            }),
          }),
        },
      ).catch(() => {});
    }, 45_000);
    return () => {
      window.clearTimeout(prime);
      window.clearInterval(id);
    };
  }, [projectId, workbookTabId]);

  function publishRefreshedSchema(refreshed: SheetSession) {
    const latest = sessionRef.current;
    const merged = preserveSheetUserEdits(latest, refreshed);
    if (merged === latest) return;
    persistSession(merged, { history: false });
  }

  function persistSessionKeepView(
    next: SheetSession,
    opts?: { history?: boolean | "coalesce" },
  ) {
    persistSession(
      {
        ...next,
        sheetView: sessionRef.current.sheetView ?? next.sheetView,
      },
      opts,
    );
  }

  function seedMatchSchemaFromRows(rows: SheetPreviewRow[]) {
    const cur = sessionRef.current;
    if (cur.join.kind !== "match_analysis") return;
    const inferred = inferSheetSourceFieldsFromPreviewRows(rows);
    const hasAttrs = (list?: { name: string }[]) =>
      (list || []).some(
        (f) => !/^(lat|latitude|lon|lng|long|longitude)$/i.test(f.name),
      );
    // Injected point coords alone are not a schema — wait for A∪B attributes.
    if (!hasAttrs(inferred.A) && !hasAttrs(inferred.B)) return;
    const ensured = ensureSheetOutputFieldsFromSources(cur, inferred);
    publishRefreshedSchema(ensured);
  }

  useEffect(() => {
    if (session.stage === "values") return;
    const timer = window.setTimeout(() => {
      const cur = sessionRef.current;
      if (cur.stage === "values") return;
      const next = coerceSheetSessionToGrid(cur);
      if (next === cur) return;
      persistSession(next, { history: false });
    }, 0);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.stage]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const cur = sessionRef.current;
      const next = ensureSheetStatusField(cur);
      if (next !== cur) persistSession(next, { history: false });
    }, 0);
    return () => window.clearTimeout(timer);
  }, [session.join.kind, session.statusFieldId, session.activeSheetId]);

  const sourceKey = session.sources
    .map((s) => `${s.key}:${s.projectLayerId}`)
    .join("|");
  const layerCountKey = projectLayers
    .map((l) => `${l.id}:${l.feature_count ?? 0}`)
    .join("|");
  const mapLayerKey = (mapLayerIds || []).join("|");

  // Quiet-save writes a derived copy. Keep the sheet on the original clip
  // (same layer the map stack uses) when that copy is thinner.
  useEffect(() => {
    const next = remapSheetSessionToCanonicalSources(
      sessionRef.current,
      projectLayers,
      mapLayerIds,
    );
    const same = next.sources.every(
      (s, i) => s.projectLayerId === sessionRef.current.sources[i]?.projectLayerId,
    );
    if (same) return;
    persistSession(next, { history: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sourceKey, layerCountKey, mapLayerKey]);

  const sessionForRows = remapSheetSessionToCanonicalSources(
    session,
    projectLayers,
    mapLayerIds,
  );
  const workbookKey = (session.workbookRowIds || []).join(",");
  const viewSession = historyPreview ?? session;
  const sheets = viewSession.sheets?.length
    ? viewSession.sheets
    : [
        {
          id: viewSession.activeSheetId || "sheet-1",
          name: "Sheet_1",
          lockAllColumns: viewSession.lockAllColumns === true,
        },
      ];
  const activeSheetId = viewSession.activeSheetId || sheets[0]?.id || null;

  // Click / pointer outside the chrome closes open menus.
  useEffect(() => {
    if (!ribbonMenu && !sheetMenuId && !zoomMenuOpen && !helpOpen && !exportOpen)
      return;
    const onDown = (e: PointerEvent) => {
      const t = e.target;
      if (!(t instanceof Node)) return;
      if (ribbonRef.current?.contains(t)) return;
      if (sheetStripRef.current?.contains(t)) return;
      if (
        t instanceof Element &&
        t.closest(
          "[data-map-menu], [data-wrap-menu], [data-sheet-menu], [data-misc-menu]",
        )
      ) {
        return;
      }
      setRibbonMenu(null);
      closeSheetMenu();
      setZoomMenuOpen(false);
      setHelpOpen(false);
      setExportOpen(false);
    };
    window.addEventListener("pointerdown", onDown, true);
    return () => window.removeEventListener("pointerdown", onDown, true);
  }, [ribbonMenu, sheetMenuId, zoomMenuOpen, helpOpen, exportOpen]);

  const [fieldReload, setFieldReload] = useState(0);
  useEffect(() => {
    const tick = () => {
      window.setTimeout(() => setFieldReload((n) => n + 1), 0);
    };
    const timer = window.setInterval(tick, 20000);
    const onShow = () => {
      if (document.visibilityState === "visible") tick();
    };
    document.addEventListener("visibilitychange", onShow);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onShow);
    };
  }, []);

  useEffect(() => {
    if (!projectId || !session.sources.length) return;
    let cancelled = false;
    const sources = session.sources;

    const id = window.setTimeout(() => {
      const hintMap: SourceFieldsMap = {};
      for (const s of sources) {
        const pl = clipped.find((l) => l.id === s.projectLayerId);
        const hinted = inferSheetSourceFieldsFromGeojson(
          mapGeojsonByLayer?.[s.projectLayerId],
          pl?.field_aliases,
        );
        if (hinted.length) hintMap[s.key] = hinted;
      }
      if (Object.keys(hintMap).length && !cancelled) {
        setFieldsBySource((prev) => ({ ...hintMap, ...prev }));
        const ensured = ensureSheetOutputFieldsFromSources(
          sessionRef.current,
          hintMap,
        );
        publishRefreshedSchema(ensured);
      }
      void (async () => {
        const loading = new Set(sources.map((s) => s.key));
        if (!cancelled) setLoadingSources(new Set(loading));

        const entries = await Promise.all(
          sources.map(async (s) => {
            const pl = clipped.find((l) => l.id === s.projectLayerId);
            try {
              let fields = await fetchSourceFields(
                projectId,
                s.projectLayerId,
                pl?.field_aliases,
                pl?.field_descriptions,
              );
              const join = sessionRef.current.join;
              if (
                !fields.length &&
                join.kind === "match_analysis"
              ) {
                const fallbackId =
                  s.key === "B" ? join.onlyBLayerId : join.onlyALayerId;
                if (fallbackId && fallbackId !== s.projectLayerId) {
                  const fb = clipped.find((l) => l.id === fallbackId);
                  fields = await fetchSourceFields(
                    projectId,
                    fallbackId,
                    fb?.field_aliases,
                    fb?.field_descriptions,
                  );
                }
              }
              return [s.key, fields] as const;
            } catch {
              return [s.key, [] as SheetSourceFieldMeta[]] as const;
            }
          }),
        );
        if (cancelled) return;

        const nextMap: SourceFieldsMap = {};
        for (const [key, fields] of entries) nextMap[key] = fields;

        const join = sessionRef.current.join;
        if (join.kind === "match_analysis") {
          const extraIds = [
            join.matchedLayerId,
            join.onlyALayerId,
            join.onlyBLayerId,
          ].filter(Boolean);
          const extra = await Promise.all(
            extraIds.map(async (id) => {
              try {
                return await fetchSourceFields(projectId, id, null, null);
              } catch {
                return [] as SheetSourceFieldMeta[];
              }
            }),
          );
          const fromMatched = partitionMatchAnalysisFieldNames(
            (extra[0] || []).map((f) => f.name),
          );
          const fromOnlyA = partitionMatchAnalysisFieldNames(
            (extra[1] || []).map((f) => f.name),
          ).A;
          const fromOnlyB = partitionMatchAnalysisFieldNames(
            (extra[2] || []).map((f) =>
              f.name.startsWith("b_") ? f.name : `b_${f.name}`,
            ),
          ).B;
          nextMap.A = mergeSheetSourceFieldMeta(
            nextMap.A,
            fromMatched.A,
            fromOnlyA,
          );
          nextMap.B = mergeSheetSourceFieldMeta(
            nextMap.B,
            fromMatched.B,
            fromOnlyB,
          );
        }

        setFieldsBySource((prev) => ({ ...prev, ...nextMap }));
        setLoadingSources(new Set());

        const ensured = ensureSheetOutputFieldsFromSources(
          sessionRef.current,
          nextMap,
        );
        publishRefreshedSchema(ensured);
      })();
    }, 0);

    return () => {
      cancelled = true;
      window.clearTimeout(id);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId, sourceKey, fieldReload]);

  const outputFieldIdKey = session.outputFields.map((field) => field.id).join("\0");
  // Keep Define Fields / Edit Values selection in sync with pruned New Dataset.
  useEffect(() => {
    const ids = new Set(outputFieldIdKey ? outputFieldIdKey.split("\0") : []);
    const t = window.setTimeout(() => {
      setSelectedOutputIds((prev) => {
        const next = prev.filter((id) => ids.has(id));
        return sameIdList(prev, next) ? prev : next;
      });
      setSelectedValueFieldIds((prev) => {
        const next = prev.filter(
          (id) => ids.has(id) || parseSheetPadCol(id) != null,
        );
        return sameIdList(prev, next) ? prev : next;
      });
      if (outputSelectAnchor.current && !ids.has(outputSelectAnchor.current)) {
        outputSelectAnchor.current = null;
      }
      if (valueSelectAnchor.current && !ids.has(valueSelectAnchor.current)) {
        valueSelectAnchor.current = null;
      }
    }, 0);
    return () => window.clearTimeout(t);
  }, [outputFieldIdKey]);

  function selectOutputField(
    id: string,
    e?: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean },
  ) {
    const orderedIds = orderedSheetOutputFields(session).map((f) => f.id);
    if (e?.shiftKey && outputSelectAnchor.current) {
      const a = orderedIds.indexOf(outputSelectAnchor.current);
      const b = orderedIds.indexOf(id);
      if (a >= 0 && b >= 0) {
        const lo = Math.min(a, b);
        const hi = Math.max(a, b);
        setSelectedOutputIds(orderedIds.slice(lo, hi + 1));
        return;
      }
    }
    if (e?.ctrlKey || e?.metaKey) {
      setSelectedOutputIds((prev) => {
        if (prev.includes(id)) return prev.filter((x) => x !== id);
        return [...prev, id];
      });
      outputSelectAnchor.current = id;
      return;
    }
    setSelectedOutputIds([id]);
    outputSelectAnchor.current = id;
  }

  function selectValueField(
    id: string | null,
    e?: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean },
  ) {
    if (!id) {
      setSelectedValueFieldIds([]);
      valueSelectAnchor.current = null;
      return;
    }
    const padN = valuesChrome?.emptyColCount ?? 6;
    const orderedIds = [
      ...(sheetSessionHasVirtualStatus(session)
        ? [SHEET_STATUS_COL_KEY]
        : []),
      ...orderedSheetOutputFields(session).map((f) => f.id),
      ...Array.from({ length: padN }, (_, i) => sheetPadColId(i)),
    ];
    if (e?.shiftKey && valueSelectAnchor.current) {
      const a = orderedIds.indexOf(valueSelectAnchor.current);
      const b = orderedIds.indexOf(id);
      if (a >= 0 && b >= 0) {
        const lo = Math.min(a, b);
        const hi = Math.max(a, b);
        setSelectedValueFieldIds(orderedIds.slice(lo, hi + 1));
        return;
      }
    }
    if (e?.ctrlKey || e?.metaKey) {
      setSelectedValueFieldIds((prev) => {
        if (prev.includes(id)) return prev.filter((x) => x !== id);
        return [...prev, id];
      });
      valueSelectAnchor.current = id;
      return;
    }
    setSelectedValueFieldIds(prev =>
      prev.length === 1 && prev[0] === id ? [] : [id],
    );
    valueSelectAnchor.current = id;
    if (parseSheetPadCol(id) == null) {
      setSelectedOutputIds([id]);
      outputSelectAnchor.current = id;
    } else {
      setSelectedOutputIds([]);
    }
  }

  function selectValueFields(ids: string[]) {
    setSelectedValueFieldIds(ids);
    valueSelectAnchor.current = ids[0] ?? null;
    const real = ids.filter((id) => parseSheetPadCol(id) == null);
    setSelectedOutputIds(real);
    if (real[0]) outputSelectAnchor.current = real[0];
  }

  const joinGeomKey =
    session.join.kind !== "none"
      ? session.join.geometrySourceKey || "A"
      : "A";
  const matchRole = activeSheetMatchRole(session) || "all";

  // Prefetch rows for coverage + export even on Define Fields.
  // ValuesEditor owns the load on the grid — do not fetch the bundle twice.
  useEffect(() => {
    if (session.stage === "values") return;
    let cancelled = false;
    const id = window.setTimeout(() => {
      if (!projectId) {
      setPreviewRows([]);
      setPreviewLoadState("idle");
      return;
    }
      if (!session.sources.length) {
        const rows = buildSheetPreviewRows(session, {});
        setPreviewRows(rows);
        setPreviewLoadState("ready");
        return;
      }
    const rowsKey = sheetRowsCacheKey(projectId, sessionForRows);
    const cached = getSheetRowsCache(rowsKey);
    if (cached?.length) {
      const excluded = new Set(session.excludedRowIds || []);
      const rows = excluded.size
        ? cached.filter((r) => !excluded.has(r.id))
        : cached;
      setPreviewRows(rows);
      setPreviewLoadState("ready");
      seedMatchSchemaFromRows(rows);
    } else {
      setPreviewLoadState("loading");
    }
      void (async () => {
        try {
          const bundle = await loadSheetGeojsonBundle(
            projectId,
            sessionForRows,
            mapGeojsonByLayer,
          );
          if (cancelled) return;
          if (
            cached &&
            !sheetMatchPreviewNeedsRebuild(
              sessionForRows,
              cached,
              mapGeojsonByLayer,
            ) &&
            sheetPreviewCacheCoversBundle(sessionForRows, cached, bundle) &&
            !sheetPreviewCacheDropsShapes(sessionForRows, cached, bundle)
          ) {
            return;
          }
          const rows = buildSheetPreviewRows(sessionForRows, bundle);
          setSheetRowsCache(rowsKey, rows);
          setPreviewRows(rows);
          setPreviewLoadState("ready");
          seedMatchSchemaFromRows(rows);
        } catch {
          if (!cancelled) {
            setPreviewRows([]);
            setPreviewLoadState("error");
          }
        }
      })();
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(id);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId, sourceKey, session.join.kind, session.stage, joinGeomKey, workbookKey, matchRole]);

  // Ctrl/Cmd+F anywhere while this Dataset AI tab is open → in-tab Find bar.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (document.querySelector("[data-sheets-keep-alive='parked']")) return;
      const isF = e.key.toLowerCase() === "f" || e.code === "KeyF";
      if (!(e.ctrlKey || e.metaKey) || e.altKey || !isF) return;
      const active = document.activeElement as HTMLElement | null;
      if (
        active?.closest(
          "[data-attr-table-panel], [data-floating-pane='attribute-table']",
        )
      ) {
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      setFindRequestToken((n) => n + 1);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  useEffect(() => {
    if (
      !roleOpen &&
      !wrapMenuOpen &&
      !fontSizeMenuOpen &&
      !columnFilterOpen &&
      !colorPane &&
      !formatMenuOpen
    ) {
      return;
    }
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node | null;
      if (!(t instanceof Element)) {
        setRoleOpen(false);
        setWrapMenuOpen(false);
        setFontSizeMenuOpen(false);
        setColumnFilterOpen(false);
        setColorPane(null);
        setFormatMenuOpen(false);
        return;
      }
      if (t.closest("[data-role-menu]")) return;
      if (t.closest("[data-wrap-menu]")) return;
      if (t.closest("[data-font-size-menu]")) return;
      if (t.closest("[data-filter-menu]")) return;
      if (t.closest("[data-sheet-color-pane]")) return;
      if (t.closest("[data-sheet-color-btn]")) return;
      if (t.closest("[data-format-menu]")) return;
      setRoleOpen(false);
      setWrapMenuOpen(false);
      setFontSizeMenuOpen(false);
      setColumnFilterOpen(false);
      setColorPane(null);
      setFormatMenuOpen(false);
    };
    window.addEventListener("mousedown", onDown);
    return () => window.removeEventListener("mousedown", onDown);
  }, [
    roleOpen,
    wrapMenuOpen,
    fontSizeMenuOpen,
    columnFilterOpen,
    colorPane,
    formatMenuOpen,
  ]);

  useAnchoredMenuPos(roleOpen, roleBtnRef, setRoleMenuPos);
  useAnchoredMenuPos(formatMenuOpen, formatBtnRef, setFormatMenuPos, "left");
  useAnchoredMenuPos(wrapMenuOpen, wrapBtnRef, setWrapMenuPos, "left");
  useAnchoredMenuPos(fontSizeMenuOpen, fontSizeBtnRef, setFontSizeMenuPos);
  useAnchoredMenuPos(
    Boolean(colorPane),
    colorPane === "fill" ? fillBtnRef : textBtnRef,
    setColorPanePos,
  );

  useEffect(() => {
    if (formatEnabled || !colorPane) return;
    const id = window.setTimeout(() => setColorPane(null), 0);
    return () => window.clearTimeout(id);
  }, [formatEnabled, colorPane]);

  useEffect(() => {
    if (formatEnabled || !formatMenuOpen) return;
    const id = window.setTimeout(() => setFormatMenuOpen(false), 0);
    return () => window.clearTimeout(id);
  }, [formatEnabled, formatMenuOpen]);

  useEffect(() => {
    if (structureToolsEnabled || !roleOpen) return;
    const id = window.setTimeout(() => setRoleOpen(false), 0);
    return () => window.clearTimeout(id);
  }, [structureToolsEnabled, roleOpen]);

  // Map click → table row (reverse of View on Map). No extra zoom — highlight only.
  useEffect(() => {
    if (!mapFeaturePick) return;
    const rowId = matchSheetPreviewRowFromMapPick(
      session,
      previewRows,
      mapFeaturePick,
    );
    if (!rowId && previewRows.length === 0) return;
    onMapFeaturePickConsumed?.();
    if (!rowId) return;
    const token = mapFeaturePick.token;
    const lngLat = mapFeaturePick.lngLat;
    const t = window.setTimeout(() => {
    setMapSelectRowId(rowId);
      setMapSelectToken(token);
    onFocusRowOnMap?.(
      {
          lng: lngLat[0],
          lat: lngLat[1],
        rowId,
      },
      { zoom: false, pin: false },
    );
    }, 0);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapFeaturePick, previewRows]);

  // Review sheets (Results / Matched / Just A / Just B) stay on the Basic
  // Analysis map. A copied or renamed working sheet overlays its own points.
  // Publish only when the overlay actually changes — chrome and session
  // identities update often, and a fresh object each time loops setState.
  useEffect(() => {
    if (!onEditValuesMapState) return;
    const reviewsAnalysis = sheetActiveSheetReviewsAnalysis(session);
    const keepSourceLayer =
      session.sources.length > 0 && !isMatchLinkedSheet(session);
    const customInMatchWorkbook =
      isMatchLinkedSheet(session) && !reviewsAnalysis;
    const next =
      reviewsAnalysis ||
      keepSourceLayer ||
      (!customInMatchWorkbook && mapMode !== "dataset")
        ? null
        : {
            data: buildSheetEditValuesMapData(
              valuesChrome?.getFillRows?.() ?? previewRows,
              session,
            ),
            focusedRowId: focusedMapRowId ?? mapSelectRowId ?? null,
            title:
              sheetActiveSheetName(session) ||
              sheetDisplayTitle(session.title) ||
              "New Dataset",
          };
    const sig = editValuesMapPublishSig(next);
    if (sig === mapPublishSigRef.current) return;
    mapPublishSigRef.current = sig;
    const publish = onEditValuesMapState;
    let published = false;
    const id = window.setTimeout(() => {
      published = true;
      publish(next);
    }, 0);
    return () => {
      window.clearTimeout(id);
      if (!published) mapPublishSigRef.current = null;
    };
  }, [
    mapMode,
    previewRows,
    focusedMapRowId,
    mapSelectRowId,
    session,
    valuesChrome,
    onEditValuesMapState,
  ]);

  useEffect(() => {
    return () => {
      onEditValuesMapState?.(null);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onInspectRowSelectRef = useLatestRef(onInspectRowSelect);

  const inspectRowId = valuesChrome?.selectedRowId ?? null;
  const hasValuesChrome = valuesChrome != null;
  useEffect(() => {
    const cb = onInspectRowSelectRef.current;
    if (!cb || !hasValuesChrome) return;
    if (!inspectRowId) {
      cb([]);
      return;
    }
    const idx = previewRows.findIndex((r) => r.id === inspectRowId);
    cb(idx >= 0 ? [idx] : []);
  }, [hasValuesChrome, inspectRowId, previewRows, onInspectRowSelectRef]);

  const locateOneRow =
    valuesChrome?.selectedRowIds?.length === 1
      ? valuesChrome.selectedRowIds[0]!
      : (ribbonLive?.mode === "cell" || ribbonLive?.mode === "row") &&
          ribbonLive.rowId
        ? ribbonLive.rowId
        : null;

  const [locateLocal, setLocateLocal] = useState(false);
  const locateActive = onLocateActiveChange ? locateActiveProp : locateLocal;
  function setLocateActive(on: boolean) {
    if (onLocateActiveChange) onLocateActiveChange(on);
    else setLocateLocal(on);
  }
  const locatedRowRef = useRef<string | null>(null);
  const locateGenRef = useRef(0);

  function locateSelectedRow(): boolean {
    const domMode = ribbonRef.current?.getAttribute("data-ribbon-live");
    const domRow = ribbonRef.current?.getAttribute("data-ribbon-row");
    const rowId =
      locateOneRow ||
      ((domMode === "cell" || domMode === "row") && domRow ? domRow : null);
    if (!rowId) return false;
    const rows = valuesChrome?.getFillRows?.() ?? previewRows;
    const row = rows.find((item) => item.id === rowId) ?? null;
    const sourceKey = sheetDefaultSourceKey(session);
    const layerId =
      session.sources.find((source) => source.key === sourceKey)?.projectLayerId ||
      session.sources[0]?.projectLayerId ||
      null;
    const layer = layerId ? clipped.find((item) => item.id === layerId) : null;
    let geometry = row?.geometry ?? null;
    const featureId = sheetRowFeatureId(row);
    if (!geometry && featureId && mapGeojsonByLayer) {
      for (const fc of Object.values(mapGeojsonByLayer)) {
        const hit = fc?.features?.find((feature) => {
          const fromId = feature.id != null ? String(feature.id) : "";
          const fromProps = String(
            (feature.properties as { __feature_id?: unknown } | null)
              ?.__feature_id ?? "",
          );
          return fromId === featureId || fromProps === featureId;
        });
        if (hit?.geometry) {
          geometry = hit.geometry;
          break;
        }
      }
    }
    let bounds = boundsFromGeometry(geometry);
    if (!bounds && row) {
      const pt = sheetRowLatLon(session, row) || latLonPairFromRow(row);
      if (pt) {
        geometry = { type: "Point", coordinates: [pt.lng, pt.lat] };
        bounds = boundsFromGeometry(geometry);
      }
    }
    const tileShapes =
      Boolean(layer && isViewportTileLayer(layer)) &&
      viewportPaint(layer?.geometry_kind) !== "point";
    const pointLike =
      !geometry || geometry.type === "Point" || geometry.type === "MultiPoint";
    if (!bounds && !(tileShapes && featureId)) {
      onToast?.("That row has no map shape");
      return false;
    }
    const gen = ++locateGenRef.current;
    locatedRowRef.current = rowId;
    let properties = sheetRowAttributeProperties(row);
    let resolvedFeatureId = featureId;
    void (async () => {
      let nextGeometry = geometry;
      let nextBounds = bounds;
      if (tileShapes && pointLike && featureId && layerId) {
        const found = await fetchViewportIdentify(
          projectId,
          layerId,
          nextBounds ? (nextBounds[0] + nextBounds[2]) / 2 : 0,
          nextBounds ? (nextBounds[1] + nextBounds[3]) / 2 : 0,
          16,
          featureId,
        );
        if (gen !== locateGenRef.current) return;
        const fetched = found?.geometry;
        if (
          fetched &&
          fetched.type !== "Point" &&
          fetched.type !== "MultiPoint" &&
          fetched.coordinates != null
        ) {
          nextGeometry = fetched as Geometry;
          nextBounds = boundsFromGeometry(nextGeometry) || nextBounds;
        }
        if (found?.properties && Object.keys(found.properties).length) {
          properties = found.properties;
        }
        if (found?.featureId) resolvedFeatureId = found.featureId;
      }
      if (!nextBounds || gen !== locateGenRef.current) return;
      onFocusRowOnMap?.(
        {
          lng: (nextBounds[0] + nextBounds[2]) / 2,
          lat: (nextBounds[1] + nextBounds[3]) / 2,
          rowId,
        },
        {
          bounds: nextBounds,
          locate: true,
          pin: false,
          layerId,
          featureId: resolvedFeatureId,
          properties,
          geometry:
            nextGeometry && "coordinates" in nextGeometry
              ? { type: nextGeometry.type, coordinates: nextGeometry.coordinates }
              : null,
        },
      );
    })();
    return true;
  }

  const locateSelectedRowRef = useLatestRef(locateSelectedRow);
  useEffect(() => {
    if (!locateActive) {
      locatedRowRef.current = null;
      return;
    }
    if (!locateOneRow || locateOneRow === locatedRowRef.current) return;
    const id = window.setTimeout(() => {
      locateSelectedRowRef.current();
    }, 0);
    return () => window.clearTimeout(id);
  }, [locateActive, locateOneRow, locateSelectedRowRef]);

  function onPickPrimary(layerId: string) {
    const layer = clipped.find((l) => l.id === layerId);
    if (!layer) return;
    persistSession(
      setSheetPrimarySource(session, {
        id: layer.id,
        title: layerLabel(layer),
      }),
    );
  }

  function onAddSource(layerId: string) {
    const layer = clipped.find((l) => l.id === layerId);
    if (!layer) return;
    persistSession(
      addSheetSource(session, { id: layer.id, title: layerLabel(layer) }),
    );
  }

  const pendingSuggestions = useMemo(() => {
    let n = 0;
    for (const fields of Object.values(session.aiSuggestions || {})) {
      n += Object.keys(fields || {}).length;
    }
    return n;
  }, [session.aiSuggestions]);

  const livePreviewRows =
    valuesChrome?.allRows && valuesChrome.allRows.length
      ? valuesChrome.allRows
      : previewRows;
  const geomCount = useMemo(
    () =>
      livePreviewRows.filter(
        (r) =>
          !isSheetTitleRow(r.id) &&
          Boolean(r.geometry || sheetRowLatLon(session, r)),
      ).length,
    [livePreviewRows, session],
  );

  const dataRowCount = livePreviewRows.filter(
    (r) => !isSheetTitleRow(r.id),
  ).length;
  const geometryKnown =
    !session.sources.length ||
    (previewLoadState === "ready" &&
      (!valuesChrome || valuesChrome.rowsComplete !== false));
  const validation = useMemo(
    () =>
      validateSheetSession(session, {
        rowCount: dataRowCount,
        geomCount,
        pendingSuggestions,
        geometryKnown,
      }),
    [session, dataRowCount, geomCount, pendingSuggestions, geometryKnown],
  );

  const sessionReady =
    session.outputFields.length > 0 &&
    livePreviewRows.length > 0 &&
    validation.errors.length === 0;
  const canExport = sessionReady;
  const layerContentKey = useMemo(
    () => sheetLayerContentKey(session),
    [session],
  );
  const layerAlreadyCurrent =
    Boolean(session.outputLayerId) &&
    Boolean(session.outputLayerContentKey) &&
    session.outputLayerContentKey === layerContentKey;
  const savedOutputLayer = session.outputLayerId
    ? projectLayers.find((l) => l.id === session.outputLayerId)
    : undefined;
  const sheetLayerOnMap = Boolean(
    savedOutputLayer && (mapLayerIds || []).includes(savedOutputLayer.id),
  );
  const sheetLayerSaved = Boolean(savedOutputLayer && layerAlreadyCurrent);
  const canSave =
    !!onSaveAsLayer && sessionReady && !saving && !layerAlreadyCurrent;

  async function ensureRows(): Promise<SheetPreviewRow[]> {
    if (!session.sources.length) {
      const rows = buildSheetPreviewRows(session, {});
      setPreviewRows(rows);
      setPreviewLoadState("ready");
      return rows;
    }
    const rowsKey = sheetRowsCacheKey(projectId, sessionForRows);
    const cached = getSheetRowsCache(rowsKey);
    setPreviewLoadState("loading");
    const bundle = await loadSheetGeojsonBundle(projectId, sessionForRows);
    if (
      cached &&
      !sheetMatchPreviewNeedsRebuild(sessionForRows, cached, mapGeojsonByLayer) &&
      sheetPreviewCacheCoversBundle(sessionForRows, cached, bundle)
    ) {
      setPreviewRows(cached);
      setPreviewLoadState("ready");
      seedMatchSchemaFromRows(cached);
      return cached;
    }
    const rows = buildSheetPreviewRows(sessionForRows, bundle);
    setSheetRowsCache(rowsKey, rows);
    setPreviewRows(rows);
    setPreviewLoadState("ready");
    seedMatchSchemaFromRows(rows);
    return rows;
  }

  async function handleSave(opts?: {
    placeOnMap?: boolean;
    revealOnBoard?: boolean;
    publishCatalog?: boolean;
    quiet?: boolean;
  }) {
    const placeOnMap = opts?.placeOnMap !== false;
    const quiet = Boolean(opts?.quiet);
    const sess = sessionRef.current;
    const rows = (await rowsForColumnOps()).filter(
      (r) => !isSheetTitleRow(r.id),
    );
    if (quiet && valuesChrome && valuesChrome.rowsComplete === false) {
      return;
    }
    const liveGeom = rows.filter((r) =>
      Boolean(r.geometry || sheetRowLatLon(sess, r)),
    ).length;
    const val = validateSheetSession(sess, {
      rowCount: rows.length,
      geomCount: liveGeom,
      pendingSuggestions,
    });
    if (!onSaveAsLayer || val.errors.length) {
      if (!quiet || val.errors.length) {
        onToast?.(val.errors[0] || "Fix validation errors before save");
      }
      return;
    }
    if (placeOnMap && sheetLayerOnMap && savedOutputLayer && layerAlreadyCurrent && quiet) {
      return;
    }
    if (!placeOnMap && sheetLayerSaved && quiet) return;
    setSaving(true);
    try {
      const fc = materializeSheetFeatureCollection(sess, rows, {
        keepRowsWithoutGeometry: quiet,
      });
      if (!fc.features.length) {
        if (!quiet) onToast?.("Nothing to save — no rows");
        return;
      }
      const hasPoints = fc.features.some((f) => f.geometry);
      if (quiet && !hasPoints) return;
      const existingCount = savedOutputLayer?.feature_count ?? 0;
      if (quiet && existingCount > 0 && fc.features.length < existingCount) {
        return;
      }
      const contentKey = sheetLayerContentKey(sess);
      const sheetName = sheetActiveSheetName(sess);
      const title =
        sheetName && !isDefaultSheetTabName(sheetName)
          ? sheetName
          : sheetNextLayerTitle(sess);
      const reuseId =
        sess.outputLayerId ||
        sess.sheets?.find((sh) => sh.id === sess.activeSheetId)
          ?.outputLayerId ||
        savedOutputLayer?.id;
      const result = await onSaveAsLayer({
        title,
        featureCollection: fc,
        lineage: sheetLineagePayload(sess),
        placeOnMap,
        revealOnBoard: quiet ? false : opts?.revealOnBoard !== false,
        publishCatalog: Boolean(opts?.publishCatalog),
        existingLayerId: reuseId,
      });
      if (result?.layerId) {
        let nextSess: SheetSession = {
          ...sess,
          outputLayerId: result.layerId,
          outputLayerContentKey: contentKey,
          outputLayerSaveCount: reuseId
            ? Math.max(sess.outputLayerSaveCount || 1, 1)
            : (sess.outputLayerSaveCount || 0) + 1,
        };
        const activeId = nextSess.activeSheetId || nextSess.sheets?.[0]?.id;
        if (
          activeId &&
          sheetName &&
          isDefaultSheetTabName(sheetName) &&
          title &&
          title !== sheetName
        ) {
          nextSess = renameSheet(nextSess, activeId, title);
        }
        persistSession(nextSess, { history: !quiet });
        const tableOnly = fc.features.every((f) => !f.geometry);
        if (quiet) return;
        if (!placeOnMap) {
          onToast?.(
            `Added “${title}” as a layer — drag it onto a map`,
          );
        } else if (reuseId) {
          onToast?.(`Added “${title}” as a map`);
        } else {
          onToast?.(
            tableOnly
              ? `Added ${fc.features.length.toLocaleString()} rows as “${title}”`
              : `Added ${fc.features.length.toLocaleString()} features as “${title}”`,
          );
        }
      }
    } catch (err) {
      onToast?.(
        err instanceof Error ? err.message : "Could not add that sheet as a layer",
      );
    } finally {
      setSaving(false);
    }
  }
  useEffect(() => {
    handleSaveRef.current = handleSave;
  });

  async function handleExportGeoJson() {
    try {
      const sess = sessionRef.current;
      const rows = (await rowsForColumnOps()).filter(
        (r) => !isSheetTitleRow(r.id),
      );
      const fc = materializeSheetFeatureCollection(sess, rows);
      if (!fc.features.length) {
        onToast?.("Nothing to export — no rows");
        return;
      }
      const safe = (session.title || "dataset-ai")
        .replace(/[^\w\-]+/g, "_")
        .slice(0, 40);
      downloadSheetBlob(
        `${safe || "dataset-ai"}.geojson`,
        new Blob([JSON.stringify(fc, null, 2)], {
          type: "application/geo+json",
        }),
      );
      onToast?.(`Exported ${fc.features.length.toLocaleString()} features`);
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : "Export failed");
    }
  }

  async function handleExportCsv() {
    try {
      const rows = await ensureRows();
      if (!rows.length) {
        onToast?.("Nothing to export — no preview rows");
        return;
      }
      const csv = materializeSheetCsv(session, rows);
      const safe = (session.title || "dataset-ai")
        .replace(/[^\w\-]+/g, "_")
        .slice(0, 40);
      downloadSheetBlob(
        `${safe || "dataset-ai"}.csv`,
        new Blob([csv], { type: "text/csv;charset=utf-8" }),
      );
      onToast?.(`Exported ${rows.length.toLocaleString()} rows`);
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : "Export failed");
    }
  }

  const selectedValueField = useMemo(
    () =>
      selectedValueFieldId
        ? session.outputFields.find((f) => f.id === selectedValueFieldId) ||
          null
        : null,
    [selectedValueFieldId, session.outputFields],
  );
  const locateSourceFieldId = (() => {
    const fromLetter =
      selectedValueFieldId && parseSheetPadCol(selectedValueFieldId) == null
        ? selectedValueFieldId
        : null;
    const fromCell =
      valuesChrome?.activeFieldId &&
      parseSheetPadCol(valuesChrome.activeFieldId) == null
        ? valuesChrome.activeFieldId
        : null;
    return fromLetter || fromCell;
  })();
  const locateSourceField = locateSourceFieldId
    ? session.outputFields.find((f) => f.id === locateSourceFieldId) || null
    : null;
  const jobTargetFieldIds = (
    valuesChrome?.selectionTarget?.fieldIds?.length
      ? valuesChrome.selectionTarget.fieldIds
      : selectedValueFieldIds
  ).filter(
    (id) => parseSheetPadCol(id) == null && id !== "__status",
  );
  function cleanFieldKind(id: string): "number" | "text" | "other" {
    const field = session.outputFields.find((item) => item.id === id);
    if (
      !field ||
      field.type === "geometry" ||
      field.type === "boolean" ||
      sheetIsCoordinateField(field, session)
    ) {
      return "other";
    }
    if (field.type === "number" || analyzeNumeric.has(field.name)) return "number";
    if (field.type === "string" || field.type === "enum" || !field.type) {
      return "text";
    }
    return "other";
  }
  const stringTargetField = [...jobTargetFieldIds]
    .reverse()
    .map((id) => session.outputFields.find((field) => field.id === id) || null)
    .find((field) => field && cleanFieldKind(field.id) === "text");
  const canStringTransform = Boolean(stringTargetField);
  const cleanSelectionKinds = jobTargetFieldIds.map((id) => cleanFieldKind(id));
  const cleanSelectionIsNumbers =
    cleanSelectionKinds.length > 0 &&
    cleanSelectionKinds.every((kind) => kind === "number");
  const cleanSelectionIsText =
    cleanSelectionKinds.length > 0 &&
    cleanSelectionKinds.every((kind) => kind === "text");
  const jobColumnCount = jobTargetFieldIds.length;
  const jobNumericCount = jobTargetFieldIds.filter((id) => {
    const field = session.outputFields.find((item) => item.id === id);
    return Boolean(
      field && (field.type === "number" || analyzeNumeric.has(field.name)),
    );
  }).length;
  const xrefOtherSheets = (session.sheets || []).filter(
    (s) => s.id !== session.activeSheetId,
  );
  const xrefSheetEffective = xrefOtherSheets.some((s) => s.id === xrefSheetId)
    ? xrefSheetId
    : xrefOtherSheets[0]?.id || "";
  const xrefLookupSession = xrefSheetEffective
    ? sheetSessionForSheet(session, xrefSheetEffective)
    : null;
  const xrefThisFields = xrefMovableFields(session);
  const xrefLookupFields = xrefLookupSession
    ? xrefMovableFields(xrefLookupSession)
    : [];
  const xrefLabelClass =
    "text-[11px] font-semibold tracking-wide text-zinc-400 uppercase";
  const xrefInputClass =
    "mt-0.5 w-full rounded border border-zinc-200 bg-white px-1.5 py-1 text-[12px] outline-none focus:border-zinc-400";
  function closeRibbonMenus() {
    setRibbonMenu(null);
    setZoomMenuOpen(false);
    setHelpOpen(false);
    setRoleOpen(false);
    setWrapMenuOpen(false);
    setFontSizeMenuOpen(false);
    setColorPane(null);
    window.clearTimeout(sheetMenuCloseTimerRef.current);
    sheetMenuCloseTimerRef.current = 0;
    setSheetMenuId(null);
    setSheetMenuPos(null);
    setSheetMenuFlyout(null);
    setStatsFlyout(null);
    setVizFlyout(null);
  }

  function openFindReplace() {
    closeRibbonMenus();
    setCapitalizeOpen(false);
    setColumnFilterOpen(false);
    valuesChrome?.openFind?.({ replace: true });
    setFindReplaceRequestToken((n) => n + 1);
  }

  async function rowsForColumnOps(): Promise<SheetPreviewRow[]> {
    // Prefer the live Values editor list (full preview, past Load More), then
    // fall back to parent previewRows / a fresh load. Never use the visible
    // window alone — Edit tools must rewrite every matching cell in memory.
    // Incomplete (map-viewport) caches look populated but are not the layer.
    if (valuesChrome && valuesChrome.rowsComplete === false) {
      const excluded = new Set(session.excludedRowIds || []);
      const rows = await ensureRows();
      if (!excluded.size) return rows;
      return rows.filter((r) => !excluded.has(r.id));
    }
    const live = valuesChrome?.getOpRows?.();
    if (live && live.length) return live;
    if (valuesChrome?.allRows?.length) return valuesChrome.allRows;
    const excluded = new Set(session.excludedRowIds || []);
    const rows = await ensureRows();
    if (!excluded.size) return rows;
    return rows.filter((r) => !excluded.has(r.id));
  }

  async function runCapitalize(mode: SheetCapitalizeMode) {
    const fieldId = stringTargetField?.id;
    if (!fieldId) {
      onToast?.(
        cleanSelectionIsNumbers
          ? "These are numbers."
          : "Select a text column first",
      );
      return;
    }
    const opRows = await rowsForColumnOps();
    if (!opRows.length) {
      onToast?.("Load preview rows first");
      return;
    }
    const { session: next, changed } = applySheetCapitalization(
      session,
      fieldId,
      opRows,
      mode,
    );
    persistSession(next);
    setCapitalizeOpen(false);
    onToast?.(
      changed
        ? `Updated ${changed.toLocaleString()} cell${changed === 1 ? "" : "s"} (${opRows.length.toLocaleString()} rows)`
        : `No cells changed (${opRows.length.toLocaleString()} rows)`,
    );
  }

  async function runLocateColumn(fieldId?: string) {
    const targetId = fieldId || locateSourceFieldId;
    if (!targetId || parseSheetPadCol(targetId) != null) {
      onToast?.("Select a name column first");
      return;
    }
    const field = sessionRef.current.outputFields.find((f) => f.id === targetId);
    if (!field) return;
    const headerReason = sheetLocateFieldRejectReason(
      field,
      sessionRef.current,
    );
    if (headerReason) {
      onToast?.(headerReason);
      return;
    }
    closeRibbonMenus();
    if (targetId) {
      setSelectedValueFieldIds([targetId]);
      valueSelectAnchor.current = targetId;
    }
    const opRows = await rowsForColumnOps();
    if (!opRows.length) {
      onToast?.("Load preview rows first");
      return;
    }
    const collected = collectSheetLocateQueries(
      sessionRef.current,
      opRows,
      field,
      SHEET_LOCATE_CAP,
    );
    if (collected.reason) {
      onToast?.(collected.reason);
      return;
    }
    const items = collected.items;
    const ensured = ensureSheetLocateCoordFields(sessionRef.current);
    persistSession(ensured.session);
    const focusIds = [
      ensured.latFieldId,
      ensured.lonFieldId,
      ensured.addressFieldId,
    ];
    setLocateFieldIds(focusIds);
    setSelectedValueFieldIds(focusIds);
    valueSelectAnchor.current = focusIds[0] || targetId;
    setLocateProgress({ done: 0, total: items.length });
    setLocating(true);
    onToast?.(
      `Locating ${items.length.toLocaleString()} row${items.length === 1 ? "" : "s"}…`,
    );
    let located = 0;
    let skipped = 0;
    let unresolved = 0;
    try {
      for (let i = 0; i < items.length; i += SHEET_LOCATE_BATCH) {
        const chunk = items.slice(i, i + SHEET_LOCATE_BATCH);
        const res = await fetch(
          `/api/projects/${projectId}/search-ai/locate`,
          {
            method: "POST",
            credentials: "include",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              items: chunk,
              preferNominatim: preferNominatim === true,
            }),
          },
        );
        const data = (await res.json().catch(() => ({}))) as {
          detail?: unknown;
          results?: {
            id: string;
            ok?: boolean;
            lat?: number | null;
            lng?: number | null;
            label?: string | null;
          }[];
        };
        if (!res.ok) {
          onToast?.(apiDetailMessage(data.detail, "Locate failed"));
          break;
        }
        const hits = Array.isArray(data.results) ? data.results : [];
        const applied = applySheetLocateHits(
          sessionRef.current,
          opRows,
          hits,
        );
        persistSession(applied.session);
        located += applied.located;
        skipped += applied.skipped;
        unresolved += applied.unresolved;
        setLocateProgress({
          done: Math.min(i + chunk.length, items.length),
          total: items.length,
        });
      }
      const bits = [
        located
          ? `Located ${located.toLocaleString()}`
          : "No new coordinates",
      ];
      if (skipped) bits.push(`${skipped} already had coords`);
      if (unresolved) bits.push(`${unresolved} unresolved`);
      if (collected.capped) {
        bits.push(`capped at ${SHEET_LOCATE_CAP}`);
      }
      onToast?.(bits.join(" · "));
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : "Locate failed");
    } finally {
      setLocating(false);
      setLocateProgress(null);
    }
  }

  function livePolygonLayerForFill(rule: {
    polygonLayerId: string;
    catalogLayerId?: string;
  }): ProjectLayer | undefined {
    const layers = projectLayers || [];
    const sourceIds = new Set(
      sessionRef.current.sources.map((s) => s.projectLayerId),
    );
    const onMap = new Set(mapLayerIds || []);
    const exact = layers.find((l) => l.id === rule.polygonLayerId);
    const cat = rule.catalogLayerId || exact?.catalog_layer_id || "";
    if (cat) {
      const same = layers
        .filter((l) => l.catalog_layer_id === cat)
        .sort((a, b) => (b.feature_count ?? 0) - (a.feature_count ?? 0));
      const mapped = same.find((l) => onMap.has(l.id) && !sourceIds.has(l.id));
      if (mapped) return mapped;
      if (same[0] && !sourceIds.has(same[0].id)) return same[0];
    }
    if (exact && (onMap.has(exact.id) || (exact.feature_count ?? 0) > 0)) {
      return exact;
    }
    const mapLayers = layers.filter(
      (l) => onMap.has(l.id) && !sourceIds.has(l.id),
    );
    const polys = mapLayers.filter((l) =>
      isPolygonLayerKind(l.geometry_kind),
    );
    const ranked = (
      polys.length
        ? polys
        : mapLayers.filter((l) => isDatasetAiLookupLayer(l))
    )
      .slice()
      .sort((a, b) => (b.feature_count ?? 0) - (a.feature_count ?? 0));
    return ranked[0] || exact;
  }

  function cellFilledForField(
    fieldId: string,
    row: SheetPreviewRow,
    sess: SheetSession,
  ): boolean {
    const field = sess.outputFields.find((f) => f.id === fieldId);
    if (!field) return true;
    const v = resolveSheetCellValue(
      field,
      row,
      sess.manualValues,
      sess.aiSuggestions,
      sess,
    );
    if (v === undefined || v === null) return false;
    if (typeof v === "string") return v.trim() !== "";
    return true;
  }

    async function runColumnFill(
    mode: "all" | "selected",
    kind: "auto" | "manual" = "manual",
    onlyFieldId?: string,
  ) {
    const fillFields = listSheetColumnFillFields(sessionRef.current);
    if (!fillFields.length) {
      onToast?.("Add a From polygon, From table, or Sheet lookup column first");
      return;
    }
    const selected = fillFields.find(
      (f) => f.id === (onlyFieldId || selectedValueFieldId),
    );
    const targets =
      mode === "selected"
        ? selected
          ? [selected]
          : []
        : fillFields;
    if (!targets.length) {
      onToast?.("Select a From polygon or From table column first");
      return;
    }
    closeRibbonMenus();
    if (fillingRef.current) return;
    if (kind === "manual") autoFillFailRef.current = false;
    fillingRef.current = true;
    setFilling(true);
    let current = sessionRef.current;
    let filledTotal = 0;
    let skippedTotal = 0;
    let emptyTotal = 0;
    let overlapTotal = 0;
    let posted = false;
    const skipTested = kind === "auto";
    try {
      const opRowsRaw = await rowsForColumnOps();
      if (!opRowsRaw.length) {
        onToast?.("Load preview rows first");
        return;
      }
      const fillOrder = valuesChrome?.getFillRows?.() || [];
      const opRows = (() => {
        if (!fillOrder.length) return opRowsRaw;
        const byId = new Map(opRowsRaw.map((r) => [r.id, r]));
        const seen = new Set<string>();
        const out: SheetPreviewRow[] = [];
        for (const row of fillOrder) {
          const full = byId.get(row.id);
          if (!full || seen.has(full.id)) continue;
          out.push(full);
          seen.add(full.id);
        }
        for (const row of opRowsRaw) {
          if (!seen.has(row.id)) out.push(row);
        }
        return out;
      })();
      for (const field of targets) {
        const rule = field.valueRule;
        if (rule?.kind === "sheet_lookup") {
          const other = sheetSessionForSheet(current, rule.sheetId);
          if (!other) {
            onToast?.(`Sheet lookup “${field.alias}” is missing its other sheet`);
            continue;
          }
          let otherRows: SheetPreviewRow[] = [];
          if (!other.sources.length) {
            otherRows = buildSheetPreviewRows(other, {});
          } else if (projectId) {
            const cacheKey = sheetRowsCacheKey(projectId, other);
            const cachedOther = getSheetRowsCache(cacheKey) || [];
            try {
              const bundle = await loadSheetGeojsonBundle(projectId, other);
              if (
                cachedOther.length &&
                sheetPreviewCacheCoversBundle(other, cachedOther, bundle)
              ) {
                otherRows = cachedOther;
              } else {
                otherRows = buildSheetPreviewRows(other, bundle);
                setSheetRowsCache(cacheKey, otherRows);
              }
            } catch {
              otherRows = cachedOther;
              if (!otherRows.length) {
                onToast?.(
                  `Could not load ${other.title || "that sheet"} for lookup`,
                );
                continue;
              }
            }
          }
          const applied = applySheetLookup({
            session: current,
            field,
            thisRows: opRows,
            otherSession: other,
            otherRows,
          });
          current = applied.session;
          persistSessionKeepView(current);
          filledTotal += applied.filled;
          skippedTotal += applied.skipped;
          posted = true;
          continue;
        }
        if (rule?.kind === "spatial_within") {
          const live = livePolygonLayerForFill(rule);
          const sourceIds = new Set(
            current.sources.map((s) => s.projectLayerId),
          );
          const candidates: { id: string; catalogLayerId?: string }[] = [];
          const seenIds = new Set<string>();
          const pushCandidate = (id?: string, catalogLayerId?: string) => {
            const lid = (id || "").trim();
            if (
              !lid ||
              seenIds.has(lid) ||
              sourceIds.has(lid) ||
              lid === SHEET_PREVIEW_LAYER_ID
            ) {
              return;
            }
            if (
              !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
                lid,
              )
            ) {
              return;
            }
            seenIds.add(lid);
            candidates.push({
              id: lid,
              catalogLayerId: catalogLayerId || undefined,
            });
          };
          pushCandidate(
            live?.id,
            live?.catalog_layer_id || rule.catalogLayerId,
          );
          pushCandidate(rule.polygonLayerId, rule.catalogLayerId);
          for (const id of mapLayerIds || []) {
            const pl = (projectLayers || []).find((l) => l.id === id);
            pushCandidate(id, pl?.catalog_layer_id);
          }
          for (const id of Object.keys(mapGeojsonByLayer || {})) {
            const pl = (projectLayers || []).find((l) => l.id === id);
            pushCandidate(id, pl?.catalog_layer_id);
          }
          if (live && live.id !== rule.polygonLayerId) {
            current = {
              ...current,
              outputFields: current.outputFields.map((f) =>
                f.id === field.id && f.valueRule?.kind === "spatial_within"
                  ? {
                      ...f,
                      valueRule: {
                        ...f.valueRule,
                        polygonLayerId: live.id,
                        ...(live.catalog_layer_id
                          ? { catalogLayerId: live.catalog_layer_id }
                          : {}),
                      },
                    }
                  : f,
              ),
            };
            persistSessionKeepView(current);
          }
          while (true) {
            const points: { id: string; lng: number; lat: number }[] = [];
            for (const row of opRows) {
              if (points.length >= SHEET_SPATIAL_WITHIN_BATCH) break;
              if (cellFilledForField(field.id, row, current)) continue;
              if (skipTested && current.columnFillResults?.[row.id]?.[field.id]) {
                continue;
              }
              const pt = sheetRowLatLon(current, row);
              if (!pt) continue;
              points.push({ id: row.id, lng: pt.lng, lat: pt.lat });
            }
            if (!points.length) break;
            posted = true;
            let hits: SheetColumnFillHit[] = [];
            let lastDetail = "";
            const tryList = candidates.length
              ? candidates
              : [
                  {
                    id: rule.polygonLayerId,
                    catalogLayerId: rule.catalogLayerId,
                  },
                ];
            let bestScore = -1;
            for (const cand of tryList) {
              const res = await fetch(
                `/api/projects/${projectId}/clean-ai/spatial-within`,
                {
                  method: "POST",
                  credentials: "include",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    polygonLayerId: cand.id,
                    nameField: rule.nameField,
                    overlapMode: rule.overlapMode || "join",
                    missMode: rule.missMode || "label",
                    ...(cand.catalogLayerId
                      ? { catalogLayerId: cand.catalogLayerId }
                      : {}),
                    points,
                  }),
                },
              );
              const data = (await res.json().catch(() => ({}))) as {
                detail?: string;
                hits?: SheetColumnFillHit[];
              };
              if (res.ok && Array.isArray(data.hits) && data.hits.length) {
                const score = polygonFillHitQuality(data.hits);
                if (score > bestScore) {
                  hits = data.hits;
                  bestScore = score;
                  lastDetail = "";
                }
                if (score === data.hits.length) break;
              } else if (!res.ok) {
                lastDetail =
                  typeof data.detail === "string" ? data.detail : lastDetail;
              }
            }
            const outsidePts = hits.length
              ? points.filter((p) =>
                  polygonFillHitIsOutside(
                    hits.find((h) => h.id === p.id),
                  ),
                )
              : points;
            if (outsidePts.length) {
              const geoIds: string[] = [];
              const seenGeo = new Set<string>();
              const pushGeo = (id?: string) => {
                const lid = (id || "").trim();
                if (
                  !lid ||
                  seenGeo.has(lid) ||
                  lid === SHEET_PREVIEW_LAYER_ID
                ) {
                  return;
                }
                seenGeo.add(lid);
                geoIds.push(lid);
              };
              pushGeo(live?.id);
              for (const cand of tryList) pushGeo(cand.id);
              for (const id of Object.keys(mapGeojsonByLayer || {})) {
                pushGeo(id);
              }
              for (const gid of geoIds) {
                let fc = mapGeojsonByLayer?.[gid];
                if (!fc?.features?.length) {
                  try {
                    fc = await fetchLayerGeojson(projectId, gid);
                  } catch {
                    fc = undefined;
                  }
                }
                if (!fc?.features?.length) continue;
                hits = mergePolygonFillHits(
                  hits,
                  hitsFromPolygonGeojson(outsidePts, fc, rule.nameField, {
                    overlapMode: rule.overlapMode,
                    missMode: rule.missMode,
                  }),
                );
                if (
                  !outsidePts.some((p) =>
                    polygonFillHitIsOutside(hits.find((h) => h.id === p.id)),
                  )
                ) {
                  break;
                }
              }
            }
            if (!hits.length) {
              autoFillFailRef.current = true;
              onToast?.(
                lastDetail ||
                  "Could not read the polygon layer on the map. Keep it on a map and pick it again in From Polygon.",
              );
              return;
            }
            const applied = applySheetColumnFillHits(
              current,
              field.id,
              hits,
            );
            current = applied.session;
            persistSessionKeepView(current);
            filledTotal += applied.filled;
            skippedTotal += applied.skipped;
            emptyTotal += applied.empty;
            overlapTotal += applied.overlap;
            if (points.length < SHEET_SPATIAL_WITHIN_BATCH) break;
          }
        } else if (rule?.kind === "lookup") {
          const keyField = current.outputFields.find(
            (f) => f.id === rule.rowKeyFieldId,
          );
          if (!keyField) {
            onToast?.(`From table “${field.alias}” is missing its key column`);
            continue;
          }
          while (true) {
            const items: { id: string; key: string }[] = [];
            for (const row of opRows) {
              if (items.length >= SHEET_LOOKUP_CAP) break;
              if (cellFilledForField(field.id, row, current)) continue;
              if (skipTested && current.columnFillResults?.[row.id]?.[field.id]) {
                continue;
              }
              const key = formatSheetCellDisplay(
                resolveSheetCellValue(
                  keyField,
                  row,
                  current.manualValues,
                  current.aiSuggestions,
                  current,
                ),
                keyField,
              ).trim();
              items.push({ id: row.id, key });
            }
            if (!items.length) break;
            posted = true;
            const res = await fetch(
              `/api/projects/${projectId}/clean-ai/lookup`,
              {
                method: "POST",
                credentials: "include",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  lookupLayerId: rule.lookupLayerId,
                  lookupKeyField: rule.lookupKeyField,
                  lookupValueField: rule.lookupValueField,
                  items,
                }),
              },
            );
            const data = (await res.json().catch(() => ({}))) as {
              detail?: string;
              hits?: {
                id: string;
                status?: string;
                value?: string | null;
                matchedKey?: string;
              }[];
            };
            if (!res.ok) {
              autoFillFailRef.current = true;
              onToast?.(
                typeof data.detail === "string"
                  ? data.detail
                  : "From table failed",
              );
              return;
            }
            const applied = applySheetColumnFillHits(
              current,
              field.id,
              Array.isArray(data.hits) ? data.hits : [],
            );
            current = applied.session;
            persistSessionKeepView(current);
            filledTotal += applied.filled;
            skippedTotal += applied.skipped;
            emptyTotal += applied.empty;
            if (items.length < SHEET_LOOKUP_CAP) break;
          }
        }
      }
      if (!posted) {
        if (kind === "manual") {
          const hasCoords = opRows.some((row) =>
            sheetRowLatLon(current, row),
          );
          onToast?.(
            hasCoords
              ? "Polygon fill already ran for these rows"
              : "Need latitude and longitude on each row to copy from the polygon",
          );
        }
        const dataRows = opRows.filter((r) => !isSheetTitleRow(r.id));
        let filledCells = 0;
        for (const row of dataRows) {
          for (const field of targets) {
            if (cellFilledForField(field.id, row, current)) filledCells += 1;
          }
        }
        const summary = buildSheetColumnFillSummary(current, {
          filled: filledCells || filledTotal,
          skipped: skippedTotal,
          empty: emptyTotal,
          overlap: overlapTotal,
          rowCount: dataRows.length,
        });
        fillToastVisitRef.current = `${current.activeSheetId || ""}:${summary.at}`;
        persistSessionKeepView({ ...current, columnFillSummary: summary });
        return;
      }
      const dataRows = opRows.filter((r) => !isSheetTitleRow(r.id));
      const summary = buildSheetColumnFillSummary(current, {
        filled: filledTotal,
        skipped: skippedTotal,
        empty: emptyTotal,
        overlap: overlapTotal,
        rowCount: dataRows.length,
      });
      fillToastVisitRef.current = `${current.activeSheetId || ""}:${summary.at}`;
      persistSessionKeepView({ ...current, columnFillSummary: summary });
      if (kind === "manual" || filledTotal || overlapTotal) {
        onToast?.(formatSheetColumnFillSummaryToast(summary));
      }
    } catch (err) {
      autoFillFailRef.current = true;
      onToast?.(err instanceof Error ? err.message : "Fill failed");
    } finally {
      fillingRef.current = false;
      setFilling(false);
    }
  }

  const pendingFillFields = listSheetColumnFillFields(session).filter((f) =>
    previewRows.some((row) => {
      if (session.columnFillResults?.[row.id]?.[f.id]) return false;
      if (cellFilledForField(f.id, row, session)) return false;
      if (f.valueRule?.kind === "spatial_within") {
        return Boolean(sheetRowLatLon(session, row));
      }
      return true;
    }),
  );
  const pendingFillKey = pendingFillFields
    .map((f) => {
      if (f.valueRule?.kind === "spatial_within") {
        return `${f.id}:${f.valueRule.overlapMode || "join"}:${f.valueRule.missMode || "label"}`;
      }
      return f.id;
    })
    .join(",");
  const fillJobKey = sheetColumnFillJobKey(session);
  const fillAlreadyDone = Boolean(
    session.columnFillSummary &&
      session.columnFillSummary.jobKey === fillJobKey &&
      previewRows.length <= Math.max(session.columnFillSummary.rowCount, 0),
  );
  useEffect(() => {
    if (fillingRef.current || filling) return;
    if (autoFillFailRef.current) return;
    if (previewLoadState !== "ready" || !previewRows.length) return;
    if (!pendingFillFields.length) return;
    if (fillAlreadyDone) return;
    const timer = window.setTimeout(() => {
      void runColumnFill("all", "auto");
    }, 0);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    filling,
    previewLoadState,
    previewRows.length,
    pendingFillKey,
    fillAlreadyDone,
  ]);

  useEffect(() => {
    if (previewLoadState !== "ready" || filling) return;
    const summary = session.columnFillSummary;
    if (!summary || !summary.filled) return;
    if (summary.jobKey !== sheetColumnFillJobKey(session)) return;
    const visitKey = `${session.activeSheetId || ""}:${summary.at}`;
    if (fillToastVisitRef.current === visitKey) return;
    fillToastVisitRef.current = visitKey;
    onToast?.(formatSheetColumnFillSummaryToast(summary));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    previewLoadState,
    filling,
    session.activeSheetId,
    session.columnFillSummary?.at,
  ]);

  useEffect(() => {
    if (!valuesChrome) fillToastVisitRef.current = null;
  }, [valuesChrome]);

  const menuBarBtn =
    "inline-flex h-6 items-center gap-0.5 rounded-sm px-1 text-[11px] text-zinc-700 hover:bg-zinc-50 disabled:pointer-events-none disabled:text-zinc-300 disabled:[&_svg]:opacity-40";
  const menuBarBtnOn =
    "inline-flex h-6 items-center gap-0.5 rounded-sm bg-zinc-50 px-1 text-[11px] text-zinc-900 disabled:pointer-events-none disabled:text-zinc-300";
  const menuBarBtnJob =
    "inline-flex h-6 items-center gap-0.5 rounded-sm bg-zinc-200 px-1 text-[11px] font-medium text-zinc-900";
  const ribbonIconBtn =
    "inline-flex h-5 shrink-0 items-center gap-0.5 rounded-sm px-1 text-[10px] font-medium text-zinc-500 hover:bg-white/80 hover:text-zinc-700 disabled:pointer-events-none disabled:text-zinc-400 disabled:opacity-50";
  const ribbonIconBtnOn =
    "inline-flex h-5 shrink-0 items-center gap-0.5 rounded-sm px-1 text-[10px] font-medium text-[var(--accent)] hover:bg-[var(--accent-soft)] disabled:pointer-events-none disabled:text-zinc-400 disabled:opacity-50";

  function toolBtnClass(accent: boolean): string {
    return accent ? ribbonIconBtnOn : ribbonIconBtn;
  }

  const menuItem =
    "flex w-full min-w-0 items-center gap-2 px-2.5 py-1.5 text-left text-[12px] text-zinc-700 hover:bg-zinc-100 disabled:pointer-events-none disabled:opacity-40";
  const menuItemActive =
    "flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-[12px] text-[var(--accent)] hover:bg-[var(--accent-soft)] disabled:pointer-events-none disabled:opacity-40";
  const menuItemCentered =
    "flex w-full items-center justify-center gap-2 px-3 py-1.5 text-center text-[12px] text-zinc-700 hover:bg-zinc-100 disabled:pointer-events-none disabled:opacity-40";
  const menuItemCenteredActive =
    "flex w-full items-center justify-center gap-2 px-3 py-1.5 text-center text-[12px] text-[var(--accent)] hover:bg-[var(--accent-soft)] disabled:pointer-events-none disabled:opacity-40";
  const menuPanel =
    "absolute top-full left-0 z-50 mt-0 w-56 overflow-y-auto rounded border border-zinc-200 bg-white py-1 shadow-lg";
  const menuPanelCentered =
    "absolute top-full left-1/2 z-50 mt-1 w-max min-w-[7.5rem] -translate-x-1/2 overflow-y-auto rounded border border-zinc-200 bg-white py-1 text-center shadow-lg";
  const compactChip =
    "inline-flex shrink-0 items-center self-center rounded bg-transparent";
  const compactChipBtn =
    "inline-flex items-center gap-0.5 px-1 py-0.5 text-[10px] font-medium leading-none text-zinc-700 hover:bg-zinc-50 disabled:pointer-events-none disabled:text-zinc-300";
  const compactChipBtnOn =
    "inline-flex items-center gap-0.5 bg-zinc-200 px-1 py-0.5 text-[10px] font-medium leading-none text-zinc-900";

  const canMatchSources = session.sources.length >= 2;
  const canConfirmMatch =
    canMatchSources &&
    Boolean(matchPicks[session.sources[0]!.key]) &&
    Boolean(matchPicks[session.sources[1]!.key]);

  const sheetHasGeo = Boolean(valuesChrome?.sheetHasGeo);
  const hasGeoPoints = Boolean(
    (valuesChrome?.allRows?.length ? valuesChrome.allRows : previewRows).some(
      (row) => Boolean(sheetRowLatLon(session, row) || row.geometry),
    ),
  );
  // Move to Map adds a layer block for this sheet's geospatial layer, or a
  // copy of that block when the layer is already on the board.
  const canMoveToMap = Boolean(onMoveToMap) && Boolean(chartLayerId) && sheetHasGeo;

  const saveAsLayerEnabled = Boolean(onSaveAsLayer);
  const canWriteThroughLayer =
    saveAsLayerEnabled &&
    writeEnabled &&
    Boolean(session.outputLayerId || (!inspectBound && onSaveAsLayer));
  useEffect(() => {
    if (!canWriteThroughLayer) return;
    if (inspectBound && !session.outputLayerId) return;
    if (locating || filling || saving) return;
    if (session.join?.kind === "match_analysis") return;
    if (!sheetHasGeo || !hasGeoPoints) return;
    if (layerAlreadyCurrent && savedOutputLayer?.id) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      if (cancelled) return;
      void handleSaveRef.current({ placeOnMap: false, quiet: true });
    }, 400);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    canWriteThroughLayer,
    inspectBound,
    session.outputLayerId,
    locating,
    filling,
    saving,
    session.join?.kind,
    sheetHasGeo,
    hasGeoPoints,
    layerAlreadyCurrent,
    savedOutputLayer?.id,
    layerContentKey,
    valuesChrome?.rowsComplete,
  ]);

  useEffect(() => {
    if (layerNameAlignedRef.current) return;
    if (!writeEnabled) return;
    const layerId = session.outputLayerId;
    const layer = layerId
      ? projectLayers.find((l) => l.id === layerId)
      : undefined;
    if (!layerId || !layer) return;
    const sheetName = sheetActiveSheetName(session);
    const preferred = preferredSheetLayerSheetName({
      sheetName,
      layerTitle: layer.display_title || "",
    });
    if (!preferred) return;
    layerNameAlignedRef.current = true;
    if (
      sheetName === preferred &&
      (layer.display_title || "").trim() === preferred
    ) {
      return;
    }
    const timer = window.setTimeout(() => {
      const sid =
        sessionRef.current.activeSheetId ||
        sessionRef.current.sheets?.[0]?.id;
      if (sid && sheetActiveSheetName(sessionRef.current) !== preferred) {
        persistSession(
          renameSheet(sessionRef.current, sid, preferred),
          { history: false },
        );
      }
      if ((layer.display_title || "").trim() !== preferred) {
        onSheetRenamed?.(preferred);
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [writeEnabled, session, projectLayers, onSheetRenamed]);

  function cancelSheetMenuClose() {
    window.clearTimeout(sheetMenuCloseTimerRef.current);
    sheetMenuCloseTimerRef.current = 0;
  }

  function closeSheetMenu() {
    cancelSheetMenuClose();
    setSheetMenuId(null);
    setSheetMenuPos(null);
    setSheetMenuFlyout(null);
  }

  function scheduleSheetMenuClose() {
    cancelSheetMenuClose();
    sheetMenuCloseTimerRef.current = window.setTimeout(() => {
      sheetMenuCloseTimerRef.current = 0;
      setSheetMenuId(null);
      setSheetMenuPos(null);
      setSheetMenuFlyout(null);
    }, 160);
  }

  function openSheetMenu(id: string, rect: DOMRect) {
    cancelSheetMenuClose();
    setRibbonMenu(null);
    setSheetMenuFlyout(null);
    setSheetMenuPos({
      bottom: Math.max(8, window.innerHeight - rect.top + 2),
      left: Math.max(8, Math.min(rect.left, window.innerWidth - 200)),
    });
    setSheetMenuId(id);
  }

  function toggleJobPane(id: SheetJobPaneId) {
    closeRibbonMenus();
    setCenterPane(null);
    setExportOpen(false);
    setJobPane((cur) => (cur === id ? null : id));
  }

  function toggleCenterPane() {
    closeRibbonMenus();
    setExportOpen(false);
    setJobPane(null);
    setCenterPane((cur) => (cur ? null : "visuals"));
  }

  function runExport(kind: SheetExportKind) {
    setExportOpen(false);
    setCenterPane(null);
    if (kind === "geojson") void handleExportGeoJson();
    else if (kind === "csv") void handleExportCsv();
    else if (kind === "movetomap" && chartLayerId && onMoveToMap) {
      onMoveToMap(
        chartLayerId,
        sheetActiveSheetName(session) ||
          sheetDisplayTitle(session.title) ||
          "Layer",
      );
    }
  }

  function finishJobApply() {
    jobApplyBusyRef.current = false;
    setJobApplyBusy(false);
  }

  function beginJobApply(): boolean {
    if (jobApplyBusyRef.current) return false;
    jobApplyBusyRef.current = true;
    setJobApplyBusy(true);
    return true;
  }

  async function applyWithinPolygon(
    payload: Extract<SheetJobPayload, { jobId: "within-polygon" }>,
  ) {
    if (!writeEnabled) {
      onRequestWrite?.();
      return;
    }
    if (!beginJobApply()) return;
    const picked = clipped.find((layer) => layer.id === payload.layerId);
    const next = addSheetSpatialWithinField(sessionRef.current, {
      name: payload.name.trim() || payload.field,
      alias: payload.name.trim() || payload.field,
      polygonLayerId: payload.layerId,
      nameField: payload.field,
      catalogLayerId: picked?.catalog_layer_id || undefined,
      overlapMode: payload.overlapMode,
      missMode: payload.missMode,
    });
    if (next === sessionRef.current) {
      onToast?.("Could not add that column");
      finishJobApply();
      return;
    }
    const last = next.outputFields[next.outputFields.length - 1];
    persistSession(next);
    if (!last) {
      finishJobApply();
      return;
    }
    setSelectedOutputIds([last.id]);
    outputSelectAnchor.current = last.id;
    setSelectedValueFieldIds([last.id]);
    valueSelectAnchor.current = last.id;
    setLocateFieldIds([last.id]);
    setLocateProgress({ done: 0, total: 0, label: "Filling" });
    setLocating(true);
    try {
      await runColumnFill("all", "manual", last.id);
    } finally {
      setLocating(false);
      setLocateProgress(null);
      finishJobApply();
    }
  }

  async function applyPullFromDataset(
    payload: Extract<SheetJobPayload, { jobId: "pull" }>,
  ) {
    if (!writeEnabled) {
      onRequestWrite?.();
      return;
    }
    if (!projectId) {
      onToast?.("Open a project to pull a column");
      return;
    }
    if (sessionRef.current.sources.length) {
      onToast?.(
        "Pull from dataset is for a blank sheet. Use Map features instead.",
      );
      return;
    }
    if (!beginJobApply()) return;
    try {
      const pulled = await pullSheetLayerColumn(
        projectId,
        payload.layerId,
        payload.field,
        payload.mode,
      );
      if (!pulled.values.length) {
        onToast?.(
          payload.mode === "all"
            ? "That column is empty on this dataset"
            : "No distinct names in that column",
        );
        return;
      }
      const next = seedSheetPulledValues(sessionRef.current, {
        name: payload.name.trim() || payload.field,
        alias: payload.name.trim() || payload.field,
        layerId: payload.layerId,
        field: payload.field,
        values: pulled.values,
        mode: payload.mode,
        type: payload.type,
      });
      if (next === sessionRef.current) {
        onToast?.("Could not add that column");
        return;
      }
      const last = next.outputFields[next.outputFields.length - 1];
      persistSession(next);
      if (last) {
        setSelectedOutputIds([last.id]);
        outputSelectAnchor.current = last.id;
        setSelectedValueFieldIds([last.id]);
        valueSelectAnchor.current = last.id;
      }
    } catch (err) {
      onToast?.(
        err instanceof Error ? err.message : "Could not pull that column",
      );
    } finally {
      finishJobApply();
    }
  }

  async function applyFromTable(
    payload: Extract<SheetJobPayload, { jobId: "from-table" }>,
  ) {
    if (!writeEnabled) {
      onRequestWrite?.();
      return;
    }
    if (!beginJobApply()) return;
    try {
      let layerId = payload.layerId;
      let sourceTitle = payload.upload?.filename || "";
      if (payload.upload) {
        if (!onSaveAsLayer) {
          onToast?.("Could not save that table to the project");
          return;
        }
        const title =
          payload.upload.filename.replace(/\.[^.]+$/, "").trim() ||
          "Lookup table";
        const result = await onSaveAsLayer({
          title,
          featureCollection: {
            type: "FeatureCollection",
            features: payload.upload.rows.map((row) => ({
              type: "Feature" as const,
              geometry: null,
              properties: Object.fromEntries(
                payload.upload!.columns.map((column) => [
                  column,
                  String(row[column] ?? ""),
                ]),
              ),
            })),
          },
          lineage: {
            lookupTable: true,
            sourceFile: payload.upload.filename,
            ...(payload.sourceUrl.trim()
              ? { sourceUrl: payload.sourceUrl.trim() }
              : {}),
          },
          placeOnMap: false,
        });
        if (!result?.layerId) {
          onToast?.("Could not save that table to the project");
          return;
        }
        layerId = result.layerId;
        sourceTitle = payload.upload.filename;
      }
      if (!layerId) {
        onToast?.("Upload a table or pick an existing dataset");
        return;
      }
      const colName = payload.name.trim() || payload.valueField;
      const next = addSheetLookupField(sessionRef.current, {
        name: colName,
        alias: colName,
        type: payload.type,
        lookupLayerId: layerId,
        lookupKeyField: payload.keyField,
        lookupValueField: payload.valueField,
        rowKeyFieldId: payload.rowKeyFieldId,
        sourceTitle: sourceTitle || undefined,
        sourceUrl: payload.sourceUrl.trim() || undefined,
      });
      if (next === sessionRef.current) {
        onToast?.("Could not add that column");
        return;
      }
      const last = next.outputFields[next.outputFields.length - 1];
      persistSession(next);
      if (last) {
        setSelectedOutputIds([last.id]);
        outputSelectAnchor.current = last.id;
        setSelectedValueFieldIds([last.id]);
        valueSelectAnchor.current = last.id;
      }
    } catch (err) {
      onToast?.(
        err instanceof Error ? err.message : "Could not add that column",
      );
    } finally {
      finishJobApply();
    }
  }

  function applyMapFeatures(layerId: string) {
    if (!writeEnabled) {
      onRequestWrite?.();
      return;
    }
    const layer = clipped.find((item) => item.id === layerId);
    if (!layer) return;
    const current = sessionRef.current;
    const next =
      current.sources.length === 0
        ? setSheetPrimarySource(current, {
            id: layer.id,
            title: layerLabel(layer),
          })
        : addSheetSource(current, {
            id: layer.id,
            title: layerLabel(layer),
          });
    if (next === current) return;
    persistSession(next);
  }

  function applyMatchFields(
    payload: Extract<SheetJobPayload, { jobId: "match-fields" }>,
  ) {
    if (!writeEnabled) {
      onRequestWrite?.();
      return;
    }
    const next = matchSheetSourceFields(
      sessionRef.current,
      { sourceKey: payload.sourceAKey, field: payload.fieldA },
      { sourceKey: payload.sourceBKey, field: payload.fieldB },
    );
    if (next === sessionRef.current) {
      onToast?.("Could not match those fields");
      return;
    }
    persistSession(next);
    const matched = next.outputFields.find(
      (field) =>
        field.sources.some(
          (source) =>
            source.sourceKey === payload.sourceAKey &&
            source.field === payload.fieldA,
        ) &&
        field.sources.some(
          (source) =>
            source.sourceKey === payload.sourceBKey &&
            source.field === payload.fieldB,
        ),
    );
    if (matched) {
      setSelectedOutputIds([matched.id]);
      outputSelectAnchor.current = matched.id;
    }
  }

  function applySheetJob(
    jobId: string,
    scope: "all" | "selected",
    draft?: SheetJobDraft | null,
  ) {
    if (jobId.startsWith("stat:")) {
      openVizStudio({
        kind: "stats",
        measure: jobId.slice(5) as SheetStatMeasure,
        scope,
      });
      return;
    }
    if (jobId.startsWith("viz:")) {
      openVizStudio({
        kind: "visualize",
        viz: jobId.slice(4) as SheetVizKind,
        scope,
      });
      return;
    }
    if (jobId === "find-replace") {
      setJobPane(null);
      openFindReplace();
      return;
    }
    if (
      jobId === "cap-title" ||
      jobId === "cap-lower" ||
      jobId === "cap-upper" ||
      jobId === "cap-sentence"
    ) {
      void runCapitalize(jobId.slice(4) as SheetCapitalizeMode);
      return;
    }
    if (jobId === "find-coordinates") {
      const fieldId =
        draft?.payload?.jobId === "find-coordinates"
          ? draft.payload.fieldId
          : "";
      if (!fieldId || !beginJobApply()) return;
      void runLocateColumn(fieldId).finally(finishJobApply);
      return;
    }
    if (jobId === "within-polygon") {
      if (draft?.payload?.jobId !== "within-polygon") return;
      void applyWithinPolygon(draft.payload);
      return;
    }
    if (jobId === "within-city") {
      if (!beginJobApply()) return;
      void runWithinCity().finally(finishJobApply);
      return;
    }
    if (jobId === "square-footage") {
      if (!beginJobApply()) return;
      try {
        const unit =
          draft?.payload?.jobId === "square-footage" ? draft.payload.unit : "ft2";
        const next = addSheetPolygonAreaField(sessionRef.current, unit);
        if (next === sessionRef.current) {
          const existing = sessionRef.current.outputFields.find(
            (item) =>
              item.valueRule?.kind === "polygon_area" &&
              (item.valueRule.unit === "m2" ? "m2" : "ft2") === unit,
          );
          onToast?.(`${existing?.alias || "Square Footage"} is already the first column`);
          return;
        }
        persistSession(next);
        const field = next.outputFields.find(
          (item) =>
            item.valueRule?.kind === "polygon_area" &&
            (item.valueRule.unit === "m2" ? "m2" : "ft2") === unit,
        );
        if (field) {
          setSelectedValueFieldIds([field.id]);
          valueSelectAnchor.current = field.id;
          setSelectedOutputIds([field.id]);
          outputSelectAnchor.current = field.id;
        }
      } finally {
        finishJobApply();
      }
      return;
    }
    if (jobId === "pull") {
      if (draft?.payload?.jobId !== "pull") return;
      void applyPullFromDataset(draft.payload);
      return;
    }
    if (jobId === "map-features") {
      if (draft?.payload?.jobId !== "map-features") return;
      applyMapFeatures(draft.payload.layerId);
      return;
    }
    if (jobId === "from-table") {
      if (draft?.payload?.jobId !== "from-table") return;
      void applyFromTable(draft.payload);
      return;
    }
    if (jobId === "match-fields") {
      if (draft?.payload?.jobId !== "match-fields") return;
      applyMatchFields(draft.payload);
      return;
    }
    if (jobId === "derive") {
      setAnalyzePanel((cur) => (cur === "derive" ? null : "derive"));
      return;
    }
    if (jobId === "move-row") {
      setAnalyzePanel((cur) => (cur === "move-row" ? null : "move-row"));
    }
  }

  function openVizStudio(next: SheetVizStudioOpen) {
    closeRibbonMenus();
    setAnalyzePanel(null);
    setVizStudio(next);
  }

  useEffect(() => {
    if (!initialVisualId || openedVisualRef.current) return;
    const asset = (session.visualAssets || []).find(
      (row) => row.id === initialVisualId,
    );
    openedVisualRef.current = true;
    const t = window.setTimeout(() => {
      if (asset) {
        if (
          asset.sheetId &&
          asset.sheetId !== sessionRef.current.activeSheetId
        ) {
          persistSession(
            switchSheet(sessionRef.current, asset.sheetId),
            { history: false },
          );
        }
        openVizStudio({
          kind: asset.kind === "stats" ? "stats" : "visualize",
          measure: asset.measure,
          viz:
            asset.kind === "table"
              ? "table"
              : (asset.viz as SheetVizKind | undefined),
          scope: asset.scope,
          assetId: asset.id,
        });
      }
      if (typeof window === "undefined") return;
      const url = new URL(window.location.href);
      if (url.searchParams.has("visual")) {
        url.searchParams.delete("visual");
        window.history.replaceState(
          window.history.state,
          "",
          `${url.pathname}${url.search}${url.hash}`,
        );
      }
    }, 0);
    return () => window.clearTimeout(t);
  }, [initialVisualId, session.visualAssets]);

  function pinVisualAsset(asset: SheetVisualAsset) {
    persistSession({
      ...sessionRef.current,
      visualAssets: upsertSheetVisualAsset(
        sessionRef.current.visualAssets,
        asset,
      ),
    });
  }

  function insightColumns() {
    const numeric: string[] = [];
    const text: string[] = [];
    for (const id of jobTargetFieldIds) {
      const field = session.outputFields.find((item) => item.id === id);
      if (!field) continue;
      const kind = cleanFieldKind(id);
      if (kind === "number") numeric.push(field.name);
      else if (kind === "text") text.push(field.name);
    }
    return { numeric, text };
  }

  function saveInsightStat(
    measure: SheetStatMeasure,
    field: string,
    designTabId?: string,
  ) {
    const label =
      SHEET_STAT_GROUPS.flatMap((group) => group.items).find(
        (item) => item.id === measure,
      )?.label || measure;
    const asset: SheetVisualAsset = {
      id: newSheetVisualAssetId(),
      title: `${label} · ${field}`,
      kind: "stats",
      measure,
      field,
      scope: "all",
      sheetId: sessionRef.current.activeSheetId,
    };
    pinVisualAsset(asset);
    if (designTabId) {
      onInsertVisual?.(asset, designTabId);
      return;
    }
    if (measure === "count_by" || measure === "sum_by") {
      const cols = insightColumns();
      const category = cols.text[0] || field;
      onExportChart?.(
        category,
        "bar",
        measure === "sum_by" ? cols.numeric[0] || field : undefined,
      );
      return;
    }
    onSaveFigure?.({ field, measure, scope: "all" });
  }

  function saveInsightChart(
    viz: SheetVizKind,
    opts?: {
      designTabId?: string;
      field?: string;
      valueField?: string;
      style?: import("@/lib/chart-model").ChartStyle;
      rows?: Record<string, unknown>[];
      excludeBlank?: boolean;
    },
  ) {
    const cols = insightColumns();
    const field =
      opts?.field ||
      (viz === "scatter" || viz === "histogram"
        ? cols.numeric[0]
        : cols.text[0] || cols.numeric[0]);
    if (!field) {
      onToast?.("Select a column first");
      return;
    }
    const valueField =
      opts?.valueField || (viz === "scatter" ? cols.numeric[1] : undefined);
    const rows = opts?.rows?.length ? opts.rows : analyzeRecords;
    const asset: SheetVisualAsset = {
      id: newSheetVisualAssetId(),
      title: opts?.style?.title || `${viz} · ${field}`,
      kind: viz === "table" ? "table" : "chart",
      viz,
      field,
      valueField,
      scope: "all",
      sheetId: sessionRef.current.activeSheetId,
      style: opts?.style,
    };
    pinVisualAsset(asset);
    if (opts?.designTabId) {
      onInsertVisual?.(asset, opts.designTabId);
      return;
    }
    if (viz === "table") {
      const names = orderedSheetOutputFields(sessionRef.current).map(
        (item) => item.name,
      );
      onMoveRowsToWorkspace?.({
        indices: rows.map((_, index) => index),
        visibleFields: names.slice(0, 8),
        rows,
        selectionCriteria: {
          mode: "manual",
          sourceIndices: rows.map((_, index) => index),
        },
      });
      onToast?.("Table saved to the workspace");
      return;
    }
    onExportChart?.(field, viz, valueField, {
      style: opts?.style,
      snapshotRows: rows,
      excludeBlank: opts?.excludeBlank,
    });
  }

  function openCrossReferencePane() {
    if (!writeEnabled) {
      onRequestWrite?.();
      return;
    }
    closeRibbonMenus();
    setRecipeOpen(false);
    const sess = sessionRef.current;
    const thisFields = xrefMovableFields(sess);
    const selected =
      selectedValueFieldId &&
      thisFields.some((f) => f.id === selectedValueFieldId)
        ? selectedValueFieldId
        : "";
    const colF = thisFields.find(
      (f) => sheetOutputFieldColumnLetter(sess, f.id) === "F",
    );
    const matchOn =
      selected ||
      (colF && sheetFieldLooksLikeName(colF) ? colF.id : "") ||
      guessSheetNameLikeFieldId(sess) ||
      thisFields[0]?.id ||
      "";
    const others = (sess.sheets || []).filter(
      (s) => s.id !== sess.activeSheetId,
    );
    const lookupId = others[0]?.id || "";
    const lookup = lookupId
      ? sheetSessionForSheet(sess, lookupId)
      : null;
    const lookupFields = lookup ? xrefMovableFields(lookup) : [];
    const colA = lookup
      ? lookupFields.find(
          (f) => sheetOutputFieldColumnLetter(lookup, f.id) === "A",
        )
      : undefined;
    const matchTo =
      (colA &&
      (sheetFieldLooksLikeName(colA) || colA.type !== "number")
        ? colA.id
        : "") ||
      (lookup ? guessSheetNameLikeFieldId(lookup) : null) ||
      lookupFields[0]?.id ||
      "";
    const colH = lookup
      ? lookupFields.find(
          (f) => sheetOutputFieldColumnLetter(lookup, f.id) === "H",
        )
      : undefined;
    const numericOther = lookupFields.filter(
      (f) => f.type === "number" && f.id !== matchTo,
    );
    const bring = colH
      ? [colH.id]
      : numericOther[0]
        ? [numericOther[0].id]
        : lookupFields.find((f) => f.id !== matchTo)
          ? [lookupFields.find((f) => f.id !== matchTo)!.id]
          : lookupFields[0]
            ? [lookupFields[0].id]
            : [];
    setXrefMatchOn(matchOn);
    setXrefSheetId(lookupId);
    setXrefMatchTo(matchTo);
    setXrefBringOver(bring);
    setXrefInsertAfter(matchOn);
    setXrefAggregate(xrefDefaultAggregate(lookup, bring));
    setCrossRefOpen(true);
  }

  async function applyCrossReference() {
    if (!writeEnabled) {
      onRequestWrite?.();
      return;
    }
    const sess = sessionRef.current;
    const others = (sess.sheets || []).filter(
      (s) => s.id !== sess.activeSheetId,
    );
    const sheetId = others.some((s) => s.id === xrefSheetId)
      ? xrefSheetId
      : others[0]?.id || "";
    if (!sheetId) {
      onToast?.("Add another sheet tab first (bottom +)");
      return;
    }
    if (!xrefMatchOn || !xrefMatchTo || !xrefBringOver.length) {
      onToast?.(
        "Pick Match on, Lookup sheet, Match to, and at least one Bring over column",
      );
      return;
    }
    const { session: next, fieldIds } = addSheetCrossReferenceFields(sess, {
      sheetId,
      keyFieldId: xrefMatchTo,
      valueFieldIds: xrefBringOver,
      rowKeyFieldId: xrefMatchOn,
      insertAfterFieldId: xrefInsertAfter || null,
      aggregate: xrefAggregate,
    });
    if (!fieldIds.length) {
      onToast?.("Could not add those columns");
      return;
    }
    persistSession(next);
    const last = fieldIds[fieldIds.length - 1] || null;
    setSelectedOutputIds(fieldIds);
    outputSelectAnchor.current = last;
    setSelectedValueFieldIds(fieldIds);
    valueSelectAnchor.current = last;
    setCrossRefOpen(false);
    await runColumnFill("all", "manual");
  }

  async function runWithinCity() {
    if (!writeEnabled) {
      onRequestWrite?.();
      return;
    }
    if (fillingRef.current || locating) return;
    closeRibbonMenus();
    setRecipeOpen(false);
    setCrossRefOpen(false);
    const layer = pickCityPolygonLayer(clipped);
    if (!layer) {
      onToast?.(
        "Clip a city polygon layer (e.g. California Cities) to the study area first.",
      );
      return;
    }
    if (!projectId) {
      onToast?.("Open a project to look up cities");
      return;
    }
    const existing = findExistingCityField(sessionRef.current, layer.id);
    const needNameField =
      !existing ||
      existing.valueRule?.kind !== "spatial_within" ||
      existing.valueRule.polygonLayerId !== layer.id ||
      !existing.valueRule.nameField;
    let nameField =
      existing?.valueRule?.kind === "spatial_within"
        ? existing.valueRule.nameField
        : "";
    if (needNameField) {
      const fields = await fetchSourceFields(
        projectId,
        layer.id,
        layer.field_aliases,
        layer.field_descriptions,
      );
      nameField =
        pickCityNameField(
          fields.map((f) => f.name),
          layer.display_field,
        ) || nameField;
    }
    if (!nameField) {
      onToast?.("That city layer has no name field to copy.");
      return;
    }
    if (!existing) {
      const next = addSheetSpatialWithinField(sessionRef.current, {
        name: "City",
        alias: "City",
        polygonLayerId: layer.id,
        nameField,
        catalogLayerId: layer.catalog_layer_id || undefined,
        missMode: "label",
      });
      if (next === sessionRef.current) {
        onToast?.("Could not add a City column");
        return;
      }
      persistSession(next);
    } else if (
      existing.valueRule?.kind !== "spatial_within" ||
      existing.valueRule.polygonLayerId !== layer.id ||
      existing.valueRule.nameField !== nameField
    ) {
      persistSession(
        updateSheetOutputField(sessionRef.current, existing.id, {
          alias: existing.alias || "City",
          valueRule: {
            kind: "spatial_within",
            polygonLayerId: layer.id,
            nameField,
            catalogLayerId: layer.catalog_layer_id || undefined,
            missMode: "label",
          },
        }),
      );
    }
    const cityField =
      findExistingCityField(sessionRef.current, layer.id) ||
      sessionRef.current.outputFields[
        sessionRef.current.outputFields.length - 1
      ];
    if (!cityField) return;
    setLocateFieldIds([cityField.id]);
    setSelectedValueFieldIds([cityField.id]);
    valueSelectAnchor.current = cityField.id;
    setLocateProgress({ done: 0, total: 0, label: "Finding cities" });
    setLocating(true);
    try {
      await runColumnFill("all", "manual", cityField.id);
    } finally {
      setLocating(false);
      setLocateProgress(null);
    }
  }

  function resetSheetChrome() {
    setSelectedValueFieldIds([]);
    setSelectedOutputIds([]);
    setAnalyzePanel(null);
    setRecipeOpen(false);
    setCrossRefOpen(false);
    setColumnFilterOpen(false);
    setRoleOpen(false);
    setWrapMenuOpen(false);
    setFontSizeMenuOpen(false);
    closeSheetMenu();
    setRenamingSheetId(null);
  }

  function setSheetViewLocked(sheetId: string, locked: boolean) {
    const next = applySheetViewLock(
      sessionRef.current,
      sheetId,
      locked,
    );
    persistSession(next);
    if (!locked) onRequestWrite?.();
  }

  function onSwitchSheet(sheetId: string) {
    if (skipSheetClickRef.current) {
      skipSheetClickRef.current = false;
      return;
    }
    if (sheetId === activeSheetId) return;
    if (historyOpen) {
      setHistoryPreview(
        switchSheet(historyPreview ?? sessionRef.current, sheetId),
      );
      resetSheetChrome();
      return;
    }
    persistSession(switchSheet(sessionRef.current, sheetId));
    resetSheetChrome();
    const saved = readSheetViewport(
      sheetViewportKey(workbookTabId, sheetId),
    );
    if (saved?.selectedFieldIds?.length) {
      setSelectedValueFieldIds([...saved.selectedFieldIds]);
    }
  }

  function paintSheetSlot(next: { x: number; top: number; height: number } | null) {
    setSheetSlot(next);
  }

  function beginSheetTabMove(sheetId: string, e: ReactPointerEvent<HTMLElement>) {
    if (!structureEnabled || e.button !== 0) return;
    if (renamingSheetId) return;
    if ((sessionRef.current.sheets?.length || 1) < 2) return;
    if (e.shiftKey || e.ctrlKey || e.metaKey) return;
    closeSheetMenu();
    const host = e.currentTarget;
    sheetDragXRef.current = e.clientX;
    sheetDragRef.current = {
      fromId: sheetId,
      startX: e.clientX,
      startY: e.clientY,
      armed: false,
      beforeId: sheetId,
      pointerId: e.pointerId,
    };

    const slotForX = (clientX: number) => {
      const drag = sheetDragRef.current;
      const strip = sheetStripRef.current;
      if (!drag || !strip) return;
      const tabs = [
        ...strip.querySelectorAll<HTMLElement>("[data-sheet-tab]"),
      ]
        .map((el) => ({
          id: el.getAttribute("data-sheet-tab") || "",
          rect: el.getBoundingClientRect(),
        }))
        .filter((tab) => tab.id && tab.id !== drag.fromId);
      let beforeId: string | null = null;
      for (const tab of tabs) {
        if (clientX < tab.rect.left + tab.rect.width / 2) {
          beforeId = tab.id;
          break;
        }
      }
      drag.beforeId = beforeId;
      const stripBox = strip.getBoundingClientRect();
      let x = stripBox.right - 8;
      if (beforeId) {
        const target = tabs.find((tab) => tab.id === beforeId);
        if (target) x = target.rect.left;
      } else if (tabs.length) {
        const last = tabs[tabs.length - 1]!;
        x = last.rect.right;
      }
      paintSheetSlot({
        x,
        top: stripBox.top + 4,
        height: Math.max(16, stripBox.height - 8),
      });
    };

    const arm = () => {
      const drag = sheetDragRef.current;
      if (!drag || drag.armed) return;
      drag.armed = true;
      try {
        host.setPointerCapture(e.pointerId);
      } catch {
        /* capture is best-effort */
      }
      setSheetMovingId(drag.fromId);
      document.body.style.cursor = "grabbing";
      document.body.style.userSelect = "none";
      slotForX(sheetDragXRef.current);
    };

    sheetDragHoldRef.current = window.setTimeout(arm, 160);

    const onMove = (ev: PointerEvent) => {
      const drag = sheetDragRef.current;
      if (!drag) return;
      sheetDragXRef.current = ev.clientX;
      if (!drag.armed) {
        const dx = ev.clientX - drag.startX;
        const dy = ev.clientY - drag.startY;
        if (dx * dx + dy * dy < 16) return;
        window.clearTimeout(sheetDragHoldRef.current);
        arm();
      }
      ev.preventDefault();
      const strip = sheetStripRef.current;
      if (strip) {
        const box = strip.getBoundingClientRect();
        if (ev.clientX > box.right - 36) strip.scrollLeft += 16;
        else if (ev.clientX < box.left + 36) strip.scrollLeft -= 16;
      }
      slotForX(ev.clientX);
    };

    let finished = false;
    const onUp = () => {
      if (finished) return;
      finished = true;
      window.clearTimeout(sheetDragHoldRef.current);
      const drag = sheetDragRef.current;
      sheetDragRef.current = null;
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      host.removeEventListener("lostpointercapture", onUp);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
      paintSheetSlot(null);
      setSheetMovingId(null);
      try {
        host.releasePointerCapture(e.pointerId);
      } catch {
        /* already released */
      }
      if (!drag?.armed) return;
      skipSheetClickRef.current = true;
      window.setTimeout(() => {
        skipSheetClickRef.current = false;
      }, 0);
      const next = reorderSheetBefore(
        sessionRef.current,
        drag.fromId,
        drag.beforeId,
      );
      if (next === sessionRef.current) return;
      persistSession(next);
    };

    window.addEventListener("pointermove", onMove, { passive: false });
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    host.addEventListener("lostpointercapture", onUp);
  }

  function onAddSheet() {
    if (!writeEnabled) {
      onRequestWrite?.();
      return;
    }
    const cur = sessionRef.current;
    if ((cur.sheets?.length || 1) >= SHEET_SHEET_CAP) {
      onToast?.(`This workbook can have ${SHEET_SHEET_CAP} sheets`);
      return;
    }
    persistSession(addSheet(cur));
    resetSheetChrome();
  }

  function commitSheetRename(name: string) {
    if (!renamingSheetId) return;
    const next = renameSheet(
      sessionRef.current,
      renamingSheetId,
      name,
    );
    persistSession(next);
    const linked = sheetActiveSheetName(next);
    if (linked) onSheetRenamed?.(linked);
    setRenamingSheetId(null);
  }

  function onDuplicateSheet(sheetId: string) {
    if (!writeEnabled) {
      onRequestWrite?.();
      return;
    }
    const cur = sessionRef.current;
    if ((cur.sheets?.length || 1) >= SHEET_SHEET_CAP) {
      onToast?.(`This workbook can have ${SHEET_SHEET_CAP} sheets`);
      return;
    }
    persistSession(duplicateSheet(cur, sheetId));
    resetSheetChrome();
  }

  function onTransferSheetToTab(
    targetTabId: string,
    sheetId: string,
    mode: "copy" | "move",
  ) {
    if (!writeEnabled) {
      onRequestWrite?.();
      return;
    }
    if (!onTransferSheet) {
      if (mode === "copy" && workbookTabId && targetTabId === workbookTabId) {
        onDuplicateSheet(sheetId);
        closeSheetMenu();
        onToast?.("Sheet copied here");
      }
      return;
    }
    if (mode === "copy") {
      copySheetToClipboard(sessionRef.current, sheetId);
    }
    const ok = onTransferSheet({
      targetTabId,
      sheetId,
      mode,
      session: sessionRef.current,
    });
    closeSheetMenu();
    if (!ok && mode === "copy") {
      onToast?.("Sheet copied — paste it on another Sheet tab");
    }
  }

  function sheetWorkbookFlyout(
    mode: "copy" | "move",
    sheetId: string,
    menuLeft: number,
  ) {
    const thisCount = session.sheets?.length || 1;
    const thisTab = workbookTabId
      ? {
          id: workbookTabId,
          title:
            workbookTabs.find((dest) => dest.id === workbookTabId)?.title ||
            (session.title || "Sheet").trim() ||
            "Sheet",
          sheetCount: thisCount,
        }
      : null;
    const others = workbookTabs.filter((dest) => dest.id !== workbookTabId);
    const dests =
      mode === "copy" && thisTab ? [thisTab, ...others] : others;
    const openLeft = menuLeft + 176 + 176 > window.innerWidth - 8;
    return (
      <div
        role="menu"
        className={`absolute top-0 z-[81] w-44 overflow-hidden rounded border border-zinc-200 bg-white py-1 shadow-lg ${
          openLeft ? "right-full -mr-px" : "left-full -ml-px"
        }`}
      >
        <button
          type="button"
          role="menuitem"
          disabled={!writeEnabled}
          title="New Sheet tab"
          onClick={() =>
            onTransferSheetToTab(SHEET_TRANSFER_NEW_TAB, sheetId, mode)
          }
          className={menuItem}
        >
          <Plus className="size-3.5 shrink-0 text-zinc-500" strokeWidth={1.75} />
          <span className="min-w-0 flex-1 truncate">New Sheet</span>
        </button>
        {dests.length > 0 ? (
          <div className="my-1 border-t border-zinc-100" />
        ) : null}
        {dests.map((dest) => {
            const here = dest.id === workbookTabId;
            const full = dest.sheetCount >= SHEET_SHEET_CAP;
            return (
              <button
                key={dest.id}
                type="button"
                role="menuitem"
                disabled={
                  full || !writeEnabled || (mode === "move" && here)
                }
                title={
                  full
                    ? `“${dest.title}” already has ${SHEET_SHEET_CAP} sheets`
                    : dest.title
                }
                onClick={() => onTransferSheetToTab(dest.id, sheetId, mode)}
                className={menuItem}
              >
                <Sheet
                  className="size-3.5 shrink-0 text-zinc-500"
                  strokeWidth={1.75}
                />
                <span className="min-w-0 flex-1 truncate">{dest.title}</span>
                {here ? (
                  <span className="shrink-0 text-[10px] text-zinc-400">
                    This tab
                  </span>
                ) : null}
              </button>
            );
          })}
      </div>
    );
  }

  function onPasteSheet() {
    if (!writeEnabled) {
      onRequestWrite?.();
      return;
    }
    const cur = sessionRef.current;
    if ((cur.sheets?.length || 1) >= SHEET_SHEET_CAP) {
      onToast?.(`This workbook can have ${SHEET_SHEET_CAP} sheets`);
      return;
    }
    if (!hasSheetClipboard()) {
      onToast?.("Copy a sheet first");
      return;
    }
    persistSession(pasteSheet(cur));
    resetSheetChrome();
    onToast?.("Sheet pasted");
  }

  function onDeleteSheet(sheetId: string) {
    if (!writeEnabled) {
      onRequestWrite?.();
      return;
    }
    const cur = sessionRef.current;
    const sheets = cur.sheets?.length ? cur.sheets : [];
    const name =
      sheets.find((sh) => sh.id === sheetId)?.name ||
      sheetActiveSheetName(cur) ||
      "sheet";
    if (sheets.length <= 1) {
      persistSession(resetSheetActiveSheet(cur));
      resetSheetChrome();
      onToast?.(`Cleared “${name}”`);
      return;
    }
    persistSession(removeSheet(cur, sheetId));
    resetSheetChrome();
    onToast?.(`Deleted “${name}”`);
  }

  function onMatchFieldsClick() {
    if (!canConfirmMatch) return;
    const aKey = session.sources[0]!.key;
    const bKey = session.sources[1]!.key;
    const next = matchSheetSourceFields(
      session,
      { sourceKey: aKey, field: matchPicks[aKey]! },
      { sourceKey: bKey, field: matchPicks[bKey]! },
    );
    persistSession(next);
    const matched = next.outputFields.find(
      (f) =>
        f.sources.some(
          (s) => s.sourceKey === aKey && s.field === matchPicks[aKey],
        ) &&
        f.sources.some(
          (s) => s.sourceKey === bKey && s.field === matchPicks[bKey],
        ),
    );
    if (matched) {
      setSelectedOutputIds([matched.id]);
      outputSelectAnchor.current = matched.id;
    }
    setMatchPicks({});
  }

  function onMatchPick(sourceKey: string, field: string) {
    setMatchPicks((prev) => {
      if (prev[sourceKey] === field) {
        const next = { ...prev };
        delete next[sourceKey];
        return next;
      }
      return { ...prev, [sourceKey]: field };
    });
  }

  function gate(
    ok: boolean,
    reason: string,
    needsWrite = true,
  ): Pick<SheetJobItem, "valid" | "reason"> {
    if (needsWrite && !writeEnabled) {
      return { valid: false, reason: "This sheet is locked. Hold Locked on the ribbon for 1 second, then Apply." };
    }
    return { valid: ok, reason: ok ? "" : reason };
  }

  function analysisGate(id: string): Pick<SheetJobItem, "valid" | "reason"> {
    if (id === "find-coordinates") {
      const hasName = orderedSheetOutputFields(session).some(
        (field) => !sheetLocateFieldRejectReason(field, session),
      );
      return gate(
        !locating && hasName,
        locating ? "Locating…" : "Select a name column.",
      );
    }
    if (id === "square-footage") {
      const layerId =
        inspectLayerId || session.sources[0]?.projectLayerId || "";
      const layer = (projectLayers || []).find((item) => item.id === layerId);
      if (!layer || !isPolygonLayerKind(layer.geometry_kind)) {
        return gate(false, "Square Footage needs a polygon dataset.");
      }
      return gate(!filling && !locating, "Wait for the current job to finish.");
    }
    if (
      id === "within-polygon" ||
      id === "within-city" ||
      id === "pull" ||
      id === "from-table" ||
      id === "map-features" ||
      id === "match-fields"
    ) {
      return gate(!filling && !locating, "Wait for the current job to finish.");
    }
    if (id === "derive") {
      return gate(Boolean(onDerive && chartLayerId), "Derive needs a map layer.");
    }
    if (id === "move-row") {
      return gate(Boolean(valuesChrome?.selectedRowId), "Select a row first.");
    }
    return gate(true, "");
  }

  function jobsForPane(pane: SheetJobPaneId): SheetJobItem[] {
    if (pane === "help") return [];
    if (pane === "clean") {
      const capReason = cleanSelectionIsNumbers
        ? "These are numbers."
        : "Select a text column.";
      return [
        {
          id: "find-replace",
          group: "Text",
          label: "Find & Replace",
          blurb: "Opens Find & Replace in the upper right.",
          instant: true,
          icon: "replace" as const,
          ...gate(true, "", false),
        },
        ...(["title", "lower", "upper", "sentence"] as const).map(
          (mode) => ({
            id: `cap-${mode}`,
            group: "Capitalize",
            icon: (
              {
                title: "title-case",
                lower: "lower",
                upper: "upper",
                sentence: "sentence",
              } as const
            )[mode],
            label:
              mode === "title"
                ? "Title Case Words"
                : mode === "lower"
                  ? "all lowercase"
                  : mode === "upper"
                    ? "ALL UPPERCASE"
                    : "Sentence case",
            blurb: "Rewrites this text column.",
            ...gate(canStringTransform, capReason),
          }),
        ),
      ];
    }
    if (pane === "research" || pane === "locate") {
      return SHEET_RESEARCH_JOBS.map((job) => ({
        ...job,
        ...analysisGate(job.id),
      }));
    }
    if (pane === "operations") {
      return SHEET_OPERATIONS_JOBS.filter(
        (job) => job.id !== "move-row" || Boolean(onMoveRowsToWorkspace),
      ).map((job) => ({
        ...job,
        ...analysisGate(job.id),
      }));
    }
    if (pane === "toolbox") {
      const jobs = [...SHEET_RESEARCH_JOBS, ...SHEET_OPERATIONS_JOBS];
      const shown = focusedJobId
        ? jobs.filter((job) => job.id === focusedJobId)
        : jobs;
      return (shown.length ? shown : jobs).map((job) => ({
        ...job,
        ...analysisGate(job.id),
      }));
    }
    if (pane === "statistics") {
      return SHEET_STAT_GROUPS.flatMap((group) =>
        group.items.map((item) => ({
          id: `stat:${item.id}`,
          group: group.label,
          label: item.label,
          blurb: "Apply opens the statistics preview. Save it as a figure when it looks right.",
          scoped: true,
          ...gate(
            item.need === "numeric" ? jobNumericCount > 0 : jobColumnCount > 0,
            item.need === "numeric"
              ? "Select a numeric column or numeric cells."
              : "Select a column or cells such as B2.",
            false,
          ),
        })),
      );
    }
    return (
      [
        ["table", "Table", "any"],
        ["bar", "Bar", "any"],
        ["line", "Line", "any"],
        ["pie", "Pie", "any"],
        ["area", "Area", "any"],
        ["histogram", "Histogram", "numeric"],
        ["scatter", "Scatter", "scatter"],
      ] as const
    ).map(([id, label, need]) => ({
      id: `viz:${id}`,
      group: "Charts",
      label,
      blurb: "Apply opens the chart preview for this selection.",
      scoped: true,
      ...gate(
        need === "scatter"
          ? jobNumericCount >= 2
          : need === "numeric"
            ? jobNumericCount > 0
            : jobColumnCount > 0,
        need === "scatter"
          ? "Select two numeric columns."
          : need === "numeric"
            ? "Select a numeric column or numeric cells."
            : "Select a column or cells such as B2.",
        false,
      ),
    }));
  }

  return (
    <div className="flex h-full min-h-0">
    <div
      data-sheets-tab
      className="relative flex min-h-0 min-w-0 flex-1 flex-col bg-white text-zinc-900"
    >
      {/* Always-mounted triggers for ValuesEditor AI actions */}
      <button type="button" id="dataset-ai-clean-column" className="hidden" />
      <button type="button" id="dataset-ai-merge-columns" className="hidden" />

      <div
        ref={ribbonRef}
        data-sheet-ribbon=""
        className={`relative z-40 flex shrink-0 flex-col overflow-visible border-b border-zinc-200 bg-white ${
          rowStreaming
            ? "[&_button]:pointer-events-none [&_button]:opacity-40"
            : ""
        }`}
      >
        {!historyOpen ? (
        <div className="order-2 bg-white px-1.5 pb-1">
          <div
            ref={toolRowRef}
            className="flex w-full min-w-0 items-center gap-px overflow-x-auto [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden rounded-lg bg-zinc-100 px-0.5 py-0.5"
            onMouseDown={(e) => {
              if (e.target !== e.currentTarget) return;
              setSelectedValueFieldIds([]);
              valuesChrome?.clearSelection();
            }}
          >
            <button
              type="button"
              title="Widths"
              disabled={!valuesChrome || valuesChrome.viewBusy}
              onClick={() => valuesChrome?.cycleColumnWidths()}
              className={ribbonIconBtn}
              aria-label="Cycle column widths"
            >
              <ArrowLeftRight className="size-3.5" strokeWidth={2.25} />
              <span className={ribbonCompact ? "hidden" : undefined}>Widths</span>
            </button>
            <button
              type="button"
              title="Reset formatting"
              aria-label="Reset sheet formatting"
              onClick={() => valuesChrome?.resetSheetChrome()}
              className={ribbonIconBtn}
            >
              <RotateCcw className="size-3.5" strokeWidth={2.25} />
              <span className={ribbonCompact ? "hidden" : undefined}>Reset</span>
            </button>
            <div className="relative w-fit shrink-0" data-wrap-menu="">
              <button
                ref={wrapBtnRef}
                type="button"
                title={wrapIsCut ? "Cut" : "Wrap"}
                aria-label="Text Wrap"
                aria-expanded={wrapMenuOpen}
                disabled={!writeEnabled}
                onClick={() => {
                  const next = !wrapMenuOpen;
                  if (next && wrapBtnRef.current) {
                    const rect = wrapBtnRef.current.getBoundingClientRect();
                    setWrapMenuPos({ top: rect.bottom + 4, left: rect.left });
                  }
                  setRibbonMenu(null);
                  setZoomMenuOpen(false);
                  setHelpOpen(false);
                  setCapitalizeOpen(false);
                  setColumnFilterOpen(false);
                  setRoleOpen(false);
                  setColorPane(null);
                  setFontSizeMenuOpen(false);
                  setWrapMenuOpen(next);
                }}
                className={toolBtnClass(wrapMenuOpen)}
              >
                {wrapIsCut ? (
                  <Scissors className="size-3.5" strokeWidth={1.75} />
                ) : (
                  <WrapText className="size-3.5" strokeWidth={1.75} />
                )}
                <ChevronDown className="size-3" strokeWidth={2} />
              </button>
              {wrapMenuOpen && wrapMenuPos
                ? createPortal(
                    <div
                      data-wrap-menu=""
                      role="menu"
                      className="z-[80] w-max overflow-y-auto rounded border border-zinc-200 bg-white py-1 shadow-lg"
                      ref={(el) => applyClampedMenuStyle(el, wrapMenuPos, "left")}
                      style={{
                        position: "fixed",
                        top: wrapMenuPos.top,
                        left: wrapMenuPos.left,
                      }}
                    >
                  <button
                    type="button"
                    role="menuitem"
                    disabled={!writeEnabled}
                    title="Wrap"
                    onClick={() => {
                      valuesChrome?.applyWrap("wrap");
                      setWrapMenuOpen(false);
                    }}
                    className={!wrapIsCut ? menuItemActive : menuItem}
                  >
                    <WrapText className="size-3.5 shrink-0" strokeWidth={1.75} />
                    Wrap
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    disabled={!writeEnabled}
                    title="Cut"
                    onClick={() => {
                      valuesChrome?.applyWrap("clip");
                      setWrapMenuOpen(false);
                    }}
                    className={wrapIsCut ? menuItemActive : menuItem}
                  >
                    <Scissors className="size-3.5 shrink-0" strokeWidth={1.75} />
                    Cut
                  </button>
                    </div>,
                    document.body,
                  )
                : null}
            </div>
            <span className="mx-1 hidden h-4 w-px shrink-0 bg-zinc-300/80 sm:block" />
            <button
              type="button"
              data-ribbon-gate="column"
              disabled={!columnToolsEnabled}
              title="Sort A–Z"
              aria-label="Sort A to Z"
              onClick={() => valuesChrome?.sortAsc()}
              className={
                valuesChrome?.sortDir === "asc"
                  ? ribbonIconBtnOn
                  : ribbonIconBtn
              }
            >
              <ArrowDownAZ className="size-3.5" strokeWidth={1.75} />
              <span className={ribbonCompact ? "hidden" : undefined}>A–Z</span>
            </button>
            <button
              type="button"
              data-ribbon-gate="column"
              disabled={!columnToolsEnabled}
              title="Sort Z–A"
              aria-label="Sort Z to A"
              onClick={() => valuesChrome?.sortDesc()}
              className={
                valuesChrome?.sortDir === "desc"
                  ? ribbonIconBtnOn
                  : ribbonIconBtn
              }
            >
              <ArrowUpAZ className="size-3.5" strokeWidth={1.75} />
              <span className={ribbonCompact ? "hidden" : undefined}>Z–A</span>
            </button>

            <div className="relative w-fit shrink-0" data-filter-menu="">
              <button
                ref={filterBtnRef}
                type="button"
                data-ribbon-gate="column"
                disabled={!columnToolsEnabled}
                title="Filter"
                aria-label="Filter"
                onClick={() => {
                  closeRibbonMenus();
                  setCapitalizeOpen(false);
                  setRoleOpen(false);
                  setWrapMenuOpen(false);
                  setColumnFilterOpen((v) => !v);
                }}
                className={toolBtnClass(
                  Boolean(valuesChrome?.filterActive || columnFilterOpen),
                )}
              >
                <ListFilter className="size-3.5 shrink-0" strokeWidth={1.75} />
                <span className={ribbonCompact ? "hidden" : undefined}>Filter</span>
              </button>
              {columnFilterOpen &&
              valuesChrome &&
              sortableFieldId &&
              !onHiddenBar ? (
                <SheetColumnFilterMenu
                  key={sortableFieldId}
                  fieldId={sortableFieldId}
                  loadUniqueValues={() =>
                    valuesChrome.loadFilterUniqueValues(sortableFieldId)
                  }
                  applied={valuesChrome.columnFilter}
                  sortDir={valuesChrome.sortDir}
                  onApply={(next, nextSort) => {
                    valuesChrome.applyColumnFilter(next);
                    if (nextSort == null) {
                      if (valuesChrome.sortFieldId === sortableFieldId) {
                        valuesChrome.clearSort();
                      }
                    } else {
                      valuesChrome.applySort(sortableFieldId, nextSort);
                    }
                  }}
                  onClose={() => setColumnFilterOpen(false)}
                  anchorRef={filterBtnRef}
                />
              ) : null}
            </div>

            {valuesChrome?.canUnhideSelected ? (
              <button
                type="button"
                title="Show this hidden column"
                aria-label="Unhide column"
                onClick={() => valuesChrome.unhideSelectedColumns()}
                className={ribbonIconBtnOn}
              >
                <Eye className="size-3.5 shrink-0" strokeWidth={1.75} />
                <span className={ribbonCompact ? "hidden" : undefined}>Unhide</span>
              </button>
            ) : (
            <button
              type="button"
              data-ribbon-gate="hide"
              disabled={!hideEnabled}
              title="Hide selected columns"
              aria-label="Hide columns"
              onClick={() => valuesChrome?.hideSelectedColumns()}
              className={ribbonIconBtn}
            >
              <EyeOff className="size-3.5 shrink-0" strokeWidth={1.75} />
              <span className={ribbonCompact ? "hidden" : undefined}>Hide</span>
            </button>
            )}

              <button
                type="button"
                data-ribbon-gate="structure"
                disabled={!structureToolsEnabled}
                title={
                  structureToolsEnabled &&
                  (selectedRealFieldId
                    ? valuesChrome?.selectedColumnsPinned
                    : valuesChrome?.selectedRowPinned)
                    ? "Unpin"
                    : "Pin"
                }
              aria-label={
                structureToolsEnabled &&
                (selectedRealFieldId
                  ? valuesChrome?.selectedColumnsPinned
                  : valuesChrome?.selectedRowPinned)
                  ? "Unpin"
                  : "Pin"
              }
              onClick={() => valuesChrome?.pinSelected()}
                className={toolBtnClass(
                Boolean(
                  structureToolsEnabled &&
                    (selectedRealFieldId
                      ? valuesChrome?.selectedColumnsPinned
                      : valuesChrome?.selectedRowPinned),
                ),
              )}
            >
              {structureToolsEnabled &&
              (selectedRealFieldId
                ? valuesChrome?.selectedColumnsPinned
                : valuesChrome?.selectedRowPinned) ? (
                <PinOff className="size-3.5 shrink-0" strokeWidth={1.75} />
              ) : (
                <Pin className="size-3.5 shrink-0" strokeWidth={1.75} />
              )}
              <span className={ribbonCompact ? "hidden" : undefined}>
                {structureToolsEnabled &&
                (selectedRealFieldId
                  ? valuesChrome?.selectedColumnsPinned
                  : valuesChrome?.selectedRowPinned)
                  ? "Unpin"
                  : "Pin"}
              </span>
              </button>
            <div className="relative w-fit shrink-0" data-role-menu="">
              <button
                ref={roleBtnRef}
                type="button"
                data-ribbon-gate="structure"
                disabled={!structureToolsEnabled}
                title="Role"
                aria-label="Role"
                aria-expanded={roleOpen}
                onClick={() => {
                  const next = !roleOpen;
                  setRibbonMenu(null);
                  setZoomMenuOpen(false);
                  setHelpOpen(false);
                  setCapitalizeOpen(false);
                  setColumnFilterOpen(false);
                  setWrapMenuOpen(false);
                  setFontSizeMenuOpen(false);
                  setColorPane(null);
                  setRoleOpen(next);
                }}
                className={
                  !structureToolsEnabled
                    ? ribbonIconBtn
                    : roleOpen ||
                        valuesChrome?.headerRoleActive ||
                        valuesChrome?.geospatialRoleActive
                      ? ribbonIconBtnOn
                      : ribbonIconBtn
                }
              >
                <Tags className="size-3.5 shrink-0" strokeWidth={1.75} />
                <span className={ribbonCompact ? "hidden" : undefined}>Role</span>
              </button>
              {roleOpen && valuesChrome && roleMenuPos
                ? createPortal(
                    <div
                      data-role-menu=""
                      role="menu"
                      className="z-[80] min-w-[11rem] overflow-y-auto rounded border border-zinc-200 bg-white py-1 shadow-lg"
                      ref={(el) => applyClampedMenuStyle(el, roleMenuPos, "left")}
                      style={{
                        position: "fixed",
                        top: roleMenuPos.top,
                        left: roleMenuPos.left,
                      }}
                    >
                  <button
                    type="button"
                    role="menuitem"
                    disabled={!writeEnabled || !valuesChrome.canToggleHeader}
                    title={
                      valuesChrome.headerRoleNote ||
                      (valuesChrome.headerRoleActive
                        ? "Clear the header row"
                        : valuesChrome.canToggleHeader
                          ? "Make this row the header"
                          : "Select one whole row")
                    }
                    onClick={() => {
                      valuesChrome.toggleHeaderRole();
                      setRoleOpen(false);
                    }}
                    className={
                      valuesChrome.headerRoleActive
                        ? menuItemActive
                        : menuItem
                    }
                  >
                    <Sheet className="size-3.5 shrink-0" strokeWidth={1.75} />
                    Header
                  </button>
                  {valuesChrome.headerRoleNote ? (
                    <p className="mx-1.5 mb-1 rounded bg-amber-50 px-1.5 py-1 text-[10px] leading-snug font-medium text-amber-900">
                      {valuesChrome.headerRoleNote}
                    </p>
                  ) : null}
                  <button
                    type="button"
                    role="menuitem"
                    disabled={!writeEnabled || !valuesChrome.canToggleGeospatial}
                    title={
                      valuesChrome.canToggleGeospatial
                        ? "Choose latitude, longitude, address, or geometry"
                        : "Select a whole column"
                    }
                    onClick={() => {
                      valuesChrome.openGeospatialRole();
                      setRoleOpen(false);
                    }}
                    className={
                      valuesChrome.geospatialRoleActive
                        ? menuItemActive
                        : menuItem
                    }
                  >
                    <Hexagon className="size-3.5 shrink-0" strokeWidth={1.75} />
                    Geospatial Data
                  </button>
                    </div>,
                    document.body,
                  )
                : null}
            </div>
            <span className="mx-1 hidden h-4 w-px shrink-0 bg-zinc-300/80 sm:block" />
            <div
              className="relative w-fit shrink-0"
              data-format-menu=""
              onMouseEnter={() => {
                if (formatBtnRef.current?.disabled) return;
                window.clearTimeout(formatMenuCloseTimerRef.current);
                setRibbonMenu(null);
                setZoomMenuOpen(false);
                setHelpOpen(false);
                setCapitalizeOpen(false);
                setColumnFilterOpen(false);
                setRoleOpen(false);
                setWrapMenuOpen(false);
                setFontSizeMenuOpen(false);
                setColorPane(null);
                setFormatMenuOpen(true);
              }}
              onMouseLeave={(e) => {
                const next = e.relatedTarget;
                if (
                  next instanceof Element &&
                  next.closest("[data-format-menu]")
                ) {
                  return;
                }
                window.clearTimeout(formatMenuCloseTimerRef.current);
                formatMenuCloseTimerRef.current = window.setTimeout(() => {
                  setFormatMenuOpen(false);
                }, 180);
              }}
            >
              <button
                ref={formatBtnRef}
                type="button"
                title="Number format"
                aria-label="Number format"
                aria-expanded={formatMenuOpen}
                data-ribbon-gate="selection"
              disabled={!formatEnabled}
                onClick={() => {
                  if (formatBtnRef.current?.disabled) return;
                  window.clearTimeout(formatMenuCloseTimerRef.current);
                  setRibbonMenu(null);
                  setZoomMenuOpen(false);
                  setHelpOpen(false);
                  setCapitalizeOpen(false);
                  setColumnFilterOpen(false);
                  setRoleOpen(false);
                  setWrapMenuOpen(false);
                  setFontSizeMenuOpen(false);
                  setColorPane(null);
                  setFormatMenuOpen(true);
                }}
                className={
                  formatMenuOpen && formatEnabled
                    ? ribbonIconBtnOn
                    : ribbonIconBtn
                }
              >
                <span className="text-[12px] font-semibold tracking-tight">123</span>
              </button>
              {formatMenuOpen && valuesChrome && formatMenuPos
                ? createPortal(
                    <div
                      data-format-menu=""
                      role="menu"
                      onMouseEnter={() => {
                        window.clearTimeout(formatMenuCloseTimerRef.current);
                      }}
                      onMouseLeave={() => {
                        window.clearTimeout(formatMenuCloseTimerRef.current);
                        formatMenuCloseTimerRef.current = window.setTimeout(
                          () => {
                            setFormatMenuOpen(false);
                          },
                          180,
                        );
                      }}
                      className="z-[80] min-w-[11rem] overflow-y-auto rounded border border-zinc-200 bg-white py-1 shadow-lg"
                      ref={(el) =>
                        applyClampedMenuStyle(el, formatMenuPos, "left")
                      }
                      style={{
                        position: "fixed",
                        top: formatMenuPos.top,
                        left: formatMenuPos.left,
                      }}
                    >
                      {(
                        [
                          ["text", "Text"],
                          ["number", "Number"],
                          ["percent", "Percentage"],
                          ["financial", "Financial"],
                          ["scientific", "Scientific"],
                        ] as const
                      ).map(([id, label]) => (
                        <button
                          key={id}
                          type="button"
                          role="menuitem"
                          className={
                            valuesChrome.selectionDisplayFormat === id
                              ? menuItemActive
                              : menuItem
                          }
                          onClick={() => {
                            valuesChrome.applyDisplayFormat(id);
                            setFormatMenuOpen(false);
                          }}
                        >
                          {label}
                        </button>
                      ))}
                    </div>,
                    document.body,
                  )
                : null}
            </div>
            <button
              type="button"
              title="Decrease decimal places"
              aria-label="Decrease decimal places"
              disabled={!formatEnabled}
              onClick={() => valuesChrome?.bumpDecimals(-1)}
              className={ribbonIconBtn}
            >
              <span className="text-[11px] font-medium leading-none">.0</span>
              <span aria-hidden className="text-[10px] leading-none">←</span>
            </button>
            <button
              type="button"
              title="Increase decimal places"
              aria-label="Increase decimal places"
              disabled={!formatEnabled}
              onClick={() => valuesChrome?.bumpDecimals(1)}
              className={ribbonIconBtn}
            >
              <span className="text-[11px] font-medium leading-none">.00</span>
              <span aria-hidden className="text-[10px] leading-none">→</span>
            </button>
            <button
              ref={fillBtnRef}
              type="button"
              data-sheet-color-btn=""
              title="Fill Color"
              aria-label="Fill color"
              aria-expanded={colorPane === "fill"}
              data-ribbon-gate="selection"
              disabled={!formatEnabled}
              onClick={() => {
                setRibbonMenu(null);
                setZoomMenuOpen(false);
                setHelpOpen(false);
                setCapitalizeOpen(false);
                setColumnFilterOpen(false);
                setRoleOpen(false);
                setWrapMenuOpen(false);
                setFontSizeMenuOpen(false);
                setColorPane((cur) => (cur === "fill" ? null : "fill"));
              }}
              className={`relative inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-sm text-zinc-500 hover:bg-white/80 disabled:pointer-events-none disabled:opacity-40 ${
                colorPane === "fill" ? "bg-white/80" : ""
              }`}
            >
              <PaintBucket className="size-3.5" strokeWidth={1.75} />
              <span
                aria-hidden
                className="pointer-events-none absolute bottom-0.5 left-[5px] right-[5px] h-[3px] rounded-[1px]"
                style={{
                  backgroundColor:
                    valuesChrome?.selectionStyle?.fill || "#ffffff",
                  boxShadow: "inset 0 0 0 1px rgba(0,0,0,0.18)",
                }}
              />
            </button>
            <button
              ref={textBtnRef}
              type="button"
              data-sheet-color-btn=""
              title="Text Color"
              aria-label="Text color"
              aria-expanded={colorPane === "text"}
              data-ribbon-gate="selection"
              disabled={!formatEnabled}
              onClick={() => {
                setRibbonMenu(null);
                setZoomMenuOpen(false);
                setHelpOpen(false);
                setCapitalizeOpen(false);
                setColumnFilterOpen(false);
                setRoleOpen(false);
                setWrapMenuOpen(false);
                setFontSizeMenuOpen(false);
                setColorPane((cur) => (cur === "text" ? null : "text"));
              }}
              className={`relative inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-sm text-zinc-500 hover:bg-white/80 disabled:pointer-events-none disabled:opacity-40 ${
                colorPane === "text" ? "bg-white/80" : ""
              }`}
            >
              <span className="text-[11px] font-bold leading-none">A</span>
              <span
                aria-hidden
                className="pointer-events-none absolute bottom-0.5 left-[5px] right-[5px] h-[3px] rounded-[1px]"
                style={{
                  backgroundColor:
                    valuesChrome?.selectionStyle?.color || "#27272a",
                }}
              />
            </button>
            {colorPane && colorPanePos && valuesChrome
              ? createPortal(
                  <SheetColorPane
                    mode={colorPane}
                    value={
                      colorPane === "fill"
                        ? valuesChrome.selectionStyle?.fill
                        : valuesChrome.selectionStyle?.color
                    }
                    top={colorPanePos.top}
                    left={colorPanePos.left}
                    onPick={(hex) => {
                      if (colorPane === "fill") valuesChrome.applyFill(hex);
                      else valuesChrome.applyTextColor(hex);
                    }}
                    onReset={() => {
                      if (colorPane === "fill") valuesChrome.applyFill("");
                      else valuesChrome.applyTextColor("");
                    }}
                  />,
                  document.body,
                )
              : null}
            <button
              type="button"
              title="Align Left"
              aria-label="Align left"
              data-ribbon-gate="selection"
              disabled={!formatEnabled}
              onClick={() => valuesChrome?.applyAlign("left")}
              className={toolBtnClass(
                valuesChrome?.selectionStyle?.align === "left",
              )}
            >
              <AlignLeft className="size-3.5" strokeWidth={1.75} />
            </button>
            <button
              type="button"
              title="Align Center"
              aria-label="Align center"
              data-ribbon-gate="selection"
              disabled={!formatEnabled}
              onClick={() => valuesChrome?.applyAlign("center")}
              className={toolBtnClass(
                valuesChrome?.selectionStyle?.align === "center",
              )}
            >
              <AlignCenter className="size-3.5" strokeWidth={1.75} />
            </button>
            <button
              type="button"
              title="Align Right"
              aria-label="Align right"
              data-ribbon-gate="selection"
              disabled={!formatEnabled}
              onClick={() => valuesChrome?.applyAlign("right")}
              className={toolBtnClass(
                valuesChrome?.selectionStyle?.align === "right",
              )}
            >
              <AlignRight className="size-3.5" strokeWidth={1.75} />
            </button>
            <div className="relative w-fit shrink-0" data-font-size-menu="">
              <button
                ref={fontSizeBtnRef}
                type="button"
                title="Font Size"
                aria-label="Font size"
                aria-expanded={fontSizeMenuOpen}
                data-ribbon-gate="selection"
              disabled={!formatEnabled}
                onClick={() => {
                  const next = !fontSizeMenuOpen;
                  setRibbonMenu(null);
                  setZoomMenuOpen(false);
                  setHelpOpen(false);
                  setCapitalizeOpen(false);
                  setColumnFilterOpen(false);
                  setRoleOpen(false);
                  setWrapMenuOpen(false);
                  setColorPane(null);
                  setFontSizeMenuOpen(next);
                }}
                className={`${toolBtnClass(fontSizeMenuOpen)} min-w-[1.75rem] px-1 font-semibold tabular-nums`}
              >
                {fontSizeLabel}
                <ChevronDown className="size-3" strokeWidth={2} />
              </button>
              {fontSizeMenuOpen && fontSizeMenuPos
                ? createPortal(
                    <div
                      data-font-size-menu=""
                      role="menu"
                      className="z-[80] min-w-[3.5rem] overflow-y-auto rounded border border-zinc-200 bg-white py-1 shadow-lg"
                      ref={(el) =>
                        applyClampedMenuStyle(el, fontSizeMenuPos, "left")
                      }
                      style={{
                        position: "fixed",
                        top: fontSizeMenuPos.top,
                        left: fontSizeMenuPos.left,
                      }}
                    >
                      {SHEET_FONT_SIZES.map((n) => (
                        <button
                          key={n}
                          type="button"
                          role="menuitem"
                          data-ribbon-gate="selection"
              disabled={!formatEnabled}
                          title={`${n} px`}
                          onClick={() => {
                            valuesChrome?.applyFontSize(n);
                            setFontSizeMenuOpen(false);
                          }}
                          className={
                            fontSizeValue === n ? menuItemActive : menuItem
                          }
                        >
                          {n}
                        </button>
                      ))}
                    </div>,
                    document.body,
                  )
                : null}
            </div>
            <button
              type="button"
              title="Bold"
              aria-label="Bold"
              aria-pressed={valuesChrome?.selectionBold === true}
              data-ribbon-gate="selection"
              disabled={!formatEnabled}
              onClick={() => valuesChrome?.toggleBold()}
              className={toolBtnClass(valuesChrome?.selectionBold === true)}
            >
              <Bold className="size-3.5" strokeWidth={2.25} />
            </button>
            <button
              type="button"
              title="Italic"
              aria-label="Italic"
              aria-pressed={valuesChrome?.selectionItalic === true}
              data-ribbon-gate="selection"
              disabled={!formatEnabled}
              onClick={() => valuesChrome?.toggleItalic()}
              className={toolBtnClass(valuesChrome?.selectionItalic === true)}
            >
              <Italic className="size-3.5" strokeWidth={2.25} />
            </button>
            <span className="mx-1 ml-auto h-4 w-px shrink-0 bg-zinc-300/80" />
            <div
              data-views-strip=""
              className="flex min-w-0 shrink-0 items-center gap-0.5"
            >
              <button
                type="button"
                title={
                  locateActive
                    ? "Locate is on. Click again for the full table."
                    : locateOneRow
                      ? "Fit the map to this row"
                      : "Select one row to locate it on the map"
                }
                data-ribbon-gate="locate"
                aria-label="Locate"
                aria-pressed={locateActive}
                disabled={!locateActive && !locateOneRow}
                onClick={() => {
                  closeRibbonMenus();
                  if (locateActive) {
                    setLocateActive(false);
                    return;
                  }
                  if (!locateSelectedRow()) return;
                  setLocateActive(true);
                }}
                className={
                  locateActive
                    ? `${ribbonIconBtnOn} bg-[var(--accent-soft)]`
                    : ribbonIconBtn
                }
              >
                <Crosshair className="size-3.5 shrink-0" strokeWidth={1.75} />
                <span className={ribbonCompact ? "hidden" : undefined}>Locate</span>
              </button>
              <button
                type="button"
                title={
                  !chartLayerId || !onDeriveLayer
                    ? "Insert as a layer first to derive"
                    : "Derive a new layer by filter conditions"
                }
                aria-label="Derive"
                disabled={!chartLayerId || !onDeriveLayer}
                onClick={async () => {
                  closeRibbonMenus();
                  if (!chartLayerId || !onDeriveLayer) return;
                  const sess = sessionRef.current;
                  const title =
                    sheetActiveSheetName(sess) ||
                    sheetDisplayTitle(sess.title) ||
                    "Layer";
                  // Preserve the tab's current left→right column order so the
                  // Derive attribute picker matches the sheet, not alphabetical.
                  const orderedFields = orderedSheetOutputFields(sess).map(
                    (f) => f.name,
                  );
                  // Snapshot the live data (formula/added columns + unsaved
                  // edits) so Derive filters what the user sees. Falls back to
                  // the stored layer if rows can't be materialized.
                  let featureCollection:
                    | FeatureCollection<Geometry | null>
                    | null = null;
                  let formulaRows: SheetPreviewRow[] = [];
                  try {
                    const rows = (await rowsForColumnOps()).filter(
                      (r) => !isSheetTitleRow(r.id),
                    );
                    formulaRows = rows;
                    const fc = materializeSheetFeatureCollection(sess, rows, {
                      keepRowsWithoutGeometry: true,
                      // Filter on the numbers formulas produce, not `=B2/F2`.
                      evaluateFormulas: true,
                      applyDecimals: true,
                    });
                    if (fc.features.length) featureCollection = fc;
                  } catch {
                    featureCollection = null;
                  }
                  const manuals = sess.manualValues || {};
                  const liveOnlyFields = orderedSheetOutputFields(sess)
                    .filter((field) => {
                      if (!field.sources?.length) return true;
                      for (const row of Object.values(manuals)) {
                        const value = row?.[field.id];
                        if (
                          typeof value === "string" &&
                          value.trim().startsWith("=")
                        ) {
                          return true;
                        }
                      }
                      return false;
                    })
                    .map((field) => field.name);
                  onDeriveLayer(chartLayerId, title, {
                    orderedFields,
                    featureCollection,
                    liveOnlyFields,
                    formulaPlan: sheetChartFormulaPlan(sess, formulaRows),
                    sheetColumns: derivedSheetColumns(sess),
                  });
                }}
                className={ribbonIconBtn}
              >
                <Shuffle className="size-3.5 shrink-0" strokeWidth={1.75} />
                <span className={ribbonCompact ? "hidden" : undefined}>Derive</span>
              </button>
              {historyOpen || !activeSheetId ? null : (
                <SheetHoldLockButton
                  locked={viewLocked}
                  label={ribbonCompact ? undefined : viewLocked ? "Locked" : "Lock"}
                  title={
                    viewLocked ? "Hold to unlock sheet" : "Lock sheet"
                  }
                  iconClassName="size-3.5"
                  onLock={() => setSheetViewLocked(activeSheetId, true)}
                  onUnlock={() => setSheetViewLocked(activeSheetId, false)}
                  onTap={() => onToast?.("Hold for 1 second to unlock")}
                />
              )}
            </div>
            {valuesChrome?.pendingSuggestions ? (
              <>
                <button
                  type="button"
                  onClick={valuesChrome.acceptPending}
                  className="shrink-0 rounded bg-emerald-50 px-1.5 py-0.5 text-[9px] font-semibold text-emerald-700"
                >
                  Accept {valuesChrome.pendingSuggestions}
                </button>
                <button
                  type="button"
                  onClick={valuesChrome.clearPending}
                  className="shrink-0 rounded px-1 py-0.5 text-[9px] text-zinc-400 hover:text-zinc-700"
                >
                  Clear
                </button>
              </>
            ) : null}
          </div>
        </div>
        ) : null}

          <div
            ref={menuRowRef}
            className="relative order-1 flex h-7 w-full items-center gap-0 overflow-visible px-1"
            onMouseEnter={() => {
              window.clearTimeout(ribbonMenuCloseTimerRef.current);
              ribbonMenuCloseTimerRef.current = 0;
            }}
            onMouseLeave={(e) => {
              const next = e.relatedTarget;
              if (
                next instanceof Element &&
                next.closest("[data-misc-menu]")
              ) {
                return;
              }
              window.clearTimeout(ribbonMenuCloseTimerRef.current);
              ribbonMenuCloseTimerRef.current = window.setTimeout(() => {
                setRibbonMenu(null);
              }, 220);
            }}
            onMouseDown={(e) => {
              if (e.target !== e.currentTarget) return;
              setSelectedValueFieldIds([]);
              valuesChrome?.clearSelection();
            }}
          >
            {!historyOpen ? (
            <>
            {jobPane ? (
              <SheetsJobPane
                pane={jobPane}
                targetLabel={
                  jobPane === "clean" && cleanSelectionIsNumbers
                    ? `${valuesChrome?.selectionTarget?.label || "Nothing selected"} · numbers`
                    : jobPane === "clean" && cleanSelectionIsText
                      ? `${valuesChrome?.selectionTarget?.label || "Nothing selected"} · text`
                      : valuesChrome?.selectionTarget?.label || "Nothing selected"
                }
                jobs={jobsForPane(jobPane)}
                rowScopeReady={Boolean(valuesChrome?.selectedRowId)}
                geometry={jobPane === "clean" ? cleanGeom : jobGeom}
                onGeometryChange={
                  jobPane === "clean" ? setCleanGeom : setJobGeom
                }
                onApply={applySheetJob}
                onClose={() => setJobPane(null)}
                applyBusy={jobApplyBusy}
                initialJobId={jobPane === "toolbox" ? focusedJobId : null}
                jobConfig={
                  jobPane === "research" ||
                  jobPane === "operations" ||
                  jobPane === "toolbox"
                    ? ({
                        session,
                        projectId,
                        clippedLayers: clipped,
                        fieldsBySource,
                        loadingSources,
                        selectedFieldId: onHiddenBar
                          ? null
                          : locateSourceFieldId,
                        selectionReject: onHiddenBar
                          ? "Select a visible name column."
                          : locateSourceField
                            ? sheetLocateFieldRejectReason(
                                locateSourceField,
                                session,
                              )
                            : null,
                      } satisfies SheetJobConfigContext)
                    : null
                }
                minW={jobPane === "clean" ? 220 : 420}
                minH={jobPane === "clean" ? 260 : 280}
                insight={
                  jobPane === "statistics" || jobPane === "visualize"
                    ? {
                        rows: analyzeRecords,
                        selectedIndices: (
                          valuesChrome?.selectedRowIds?.length
                            ? valuesChrome.selectedRowIds
                            : valuesChrome?.selectedRowId
                              ? [valuesChrome.selectedRowId]
                              : []
                        )
                          .map((id) => previewRows.findIndex((row) => row.id === id))
                          .filter((index) => index >= 0),
                        numericFields: insightColumns().numeric,
                        textFields: insightColumns().text,
                        fieldLabel: (name) =>
                          session.outputFields.find((f) => f.name === name)
                            ?.alias || name,
                        statAxes: valuesChrome?.statAxes ?? null,
                        selection: valuesChrome?.selectionTarget ?? null,
                        designTabs,
                        onSaveStat: saveInsightStat,
                        onSaveChart: saveInsightChart,
                      }
                    : null
                }
              />
            ) : null}
            {(
              [
                ["clean", "Clean", "order-2", WandSparkles],
                ["toolbox", "Toolbox", "order-3", Wrench],
                ["statistics", "Statistics", "order-5", Activity],
                ["visualize", "Visualize", "order-6", ChartColumn],
                ["help", "Help", "order-6", CircleHelp],
              ] as const
            ).map(([id, label, order, Icon]) => (
              <button
                key={id}
                type="button"
                title={label}
                aria-label={label}
                aria-pressed={id === "toolbox" ? toolboxOpen : jobPane === id}
                onClick={() => {
                  if (id === "toolbox") {
                    onOpenToolbox?.();
                    return;
                  }
                  toggleJobPane(id);
                }}
                className={`${order} ${
                  (id === "toolbox" ? toolboxOpen : jobPane === id)
                    ? menuBarBtnJob
                    : menuBarBtn
                }`}
              >
                {ribbonCompact ? (
                  <Icon className="size-3.5 shrink-0" strokeWidth={1.75} />
                ) : (
                  label
                )}
              </button>
            ))}
            </>
            ) : null}

            <div className="pointer-events-none absolute inset-0 z-[5] flex items-center justify-center">
              <div
                className="pointer-events-auto relative flex items-center gap-1"
                onMouseDown={(e) => e.stopPropagation()}
              >
                <div className="inline-flex h-5 items-center rounded-full border border-zinc-200 bg-white text-zinc-600">
              <button
                type="button"
                    title="Zoom Out"
                    aria-label="Zoom out"
                    disabled={sheetZoom <= SHEET_SHEET_ZOOM_MIN}
                    onClick={() =>
                      setSheetZoom(
                        clampSheetZoom(
                          sheetZoom - SHEET_SHEET_ZOOM_STEP,
                        ),
                      )
                    }
                    className="inline-flex h-full w-5 items-center justify-center text-zinc-500 hover:text-zinc-800 disabled:text-zinc-300"
                  >
                    <Minus className="size-3" strokeWidth={2} />
              </button>
            <button
              type="button"
                    title="Zoom"
                    aria-label={`Zoom ${sheetZoom} percent`}
                    onClick={() => setZoomMenuOpen((open) => !open)}
                    className="min-w-[2.25rem] px-0.5 text-center text-[10px] tabular-nums leading-none text-zinc-700 hover:text-zinc-900"
                  >
                    {sheetZoom}%
            </button>
            <button
              type="button"
                    title="Zoom In"
                    aria-label="Zoom in"
                    disabled={sheetZoom >= SHEET_SHEET_ZOOM_MAX}
                    onClick={() =>
                      setSheetZoom(
                        clampSheetZoom(
                          sheetZoom + SHEET_SHEET_ZOOM_STEP,
                        ),
                      )
                    }
                    className="inline-flex h-full w-5 items-center justify-center text-zinc-500 hover:text-zinc-800 disabled:text-zinc-300"
                  >
                    <Plus className="size-3" strokeWidth={2} />
            </button>
                </div>
                <button
                  type="button"
                  title="Reset Zoom"
                  aria-label={`Reset zoom to ${SHEET_SHEET_ZOOM_DEFAULT} percent`}
                  onClick={() => {
                    setZoomMenuOpen(false);
                    setSheetZoom(SHEET_SHEET_ZOOM_DEFAULT);
                  }}
                  className="inline-flex size-5 items-center justify-center rounded text-zinc-500 hover:bg-zinc-50 hover:text-zinc-800"
                >
                  <Maximize2 className="size-3" strokeWidth={2} />
                </button>
                {zoomMenuOpen ? (
                  <div className="absolute top-full left-1/2 z-50 mt-1 min-w-[4.75rem] -translate-x-1/2 rounded border border-zinc-200 bg-white py-1 shadow-lg">
                    {SHEET_SHEET_ZOOM_PRESETS.map((pct) => (
                <button
                        key={pct}
                  type="button"
                        onClick={() => {
                          setSheetZoom(pct);
                          setZoomMenuOpen(false);
                        }}
                        className={`block w-full px-3 py-1 text-left text-[11px] tabular-nums hover:bg-zinc-50 ${
                          pct === sheetZoom
                            ? "font-medium text-zinc-900"
                            : "text-zinc-600"
                        }`}
                      >
                        {pct}%
                </button>
                    ))}
                  </div>
            ) : null}
          </div>
            </div>

            <div className="order-6 ml-auto flex h-full shrink-0 items-center gap-0 pr-0.5">
              {showSheetsHistory ? (
                <button
                  type="button"
                  title={historyOpen ? "Close History" : "History"}
                  onClick={() => {
                    setHistoryOpen((v) => !v);
                    setHistoryPreview(null);
                    setRibbonMenu(null);
                  }}
                  className={historyOpen ? compactChipBtnOn : compactChipBtn}
                >
                  <Clock className="size-3.5 shrink-0" strokeWidth={1.75} />
                  <span className={ribbonCompact ? "hidden" : undefined}>
                    History
                  </span>
                </button>
              ) : null}
              {onQuickSummary && chartLayerId ? (
                <button
                  type="button"
                  title="Quick Analysis"
                  onClick={() => {
                    setRibbonMenu(null);
                    onQuickSummary(
                      chartLayerId,
                      sheetActiveSheetName(session) ||
                        sheetDisplayTitle(session.title) ||
                        "Layer",
                    );
                  }}
                  className={compactChipBtn}
                >
                  <Sigma className="size-3.5 shrink-0" strokeWidth={1.75} />
                  <span className={ribbonCompact ? "hidden" : undefined}>
                    Quick Analysis
                  </span>
                </button>
              ) : null}
              {!historyOpen ? (
              <>
              <div className={`relative shrink-0 ${compactChip}`}>
                <button
                  type="button"
                  title="Visuals"
                  aria-label="Visuals"
                  aria-pressed={centerPane === "visuals"}
                  onClick={() => toggleCenterPane()}
                  className={
                    centerPane === "visuals" ? compactChipBtnOn : compactChipBtn
                  }
                >
                  <Images className="size-3.5 shrink-0" strokeWidth={1.75} />
                  <span className={ribbonCompact ? "hidden" : undefined}>
                    Visuals
                  </span>
                </button>
              </div>
            <div className={`relative ${compactChip}`}>
            <button
              type="button"
                title="Export"
              aria-label="Export"
                aria-pressed={exportOpen}
                onClick={() => {
                  closeRibbonMenus();
                  setCenterPane(null);
                  setJobPane(null);
                  setExportOpen((open) => !open);
                }}
              className={exportOpen ? compactChipBtnOn : compactChipBtn}
              >
                <Download className="size-3.5 shrink-0" strokeWidth={1.75} />
                <span className={ribbonCompact ? "hidden" : undefined}>
                  Export
                </span>
            </button>
            {exportOpen ? (
              <SheetExportMenu
                canExport={canExport}
                isGeospatial={sheetHasGeo}
                canMoveToMap={canMoveToMap}
                onExport={runExport}
              />
            ) : null}
            </div>
              </>
              ) : null}
            </div>
        </div>
      </div>

      <div className="relative z-0 flex min-h-0 flex-1 overflow-hidden bg-white">
        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          {vizStudio && !historyOpen ? (
            <SheetVizStudio
              key={`${vizStudio.kind}-${vizStudio.measure || ""}-${vizStudio.viz || ""}-${vizStudio.scope || ""}-${vizStudio.assetId || ""}`}
              open={vizStudio}
              onClose={() => setVizStudio(null)}
              sheets={(session.sheets || []).map((s) => ({
                id: s.id,
                name: s.name || "Sheet",
              }))}
              activeSheetId={
                session.activeSheetId || session.sheets?.[0]?.id || ""
              }
              onSheetChange={(id) => {
                persistSession(switchSheet(sessionRef.current, id));
              }}
              fields={orderedSheetOutputFields(session).map((f) => f.name)}
              fieldLabel={(name) => {
                const f = session.outputFields.find((x) => x.name === name);
                return f?.alias || name;
              }}
              rows={analyzeRecords}
              selectedFieldNames={selectedAnalyzeNames}
              selectedRowIndices={(
                valuesChrome?.selectedRowIds?.length
                  ? valuesChrome.selectedRowIds
                  : valuesChrome?.selectedRowId
                    ? [valuesChrome.selectedRowId]
                    : []
              )
                .map((id) => previewRows.findIndex((r) => r.id === id))
                .filter((i) => i >= 0)}
              onExportChart={onExportChart}
              onSaveFigure={onSaveFigure}
              onSaveTable={onMoveRowsToWorkspace}
              onToast={onToast}
              asset={
                vizStudio.assetId
                  ? (session.visualAssets || []).find(
                      (a) => a.id === vizStudio.assetId,
                    ) || null
                  : null
              }
              onPinAsset={pinVisualAsset}
            />
          ) : null}
          {analyzePanel &&
          !historyOpen &&
          analyzePanel !== "stats" &&
          analyzePanel !== "visualize" ? (
          <SheetAnalyzePanels
            panel={analyzePanel}
            fields={orderedSheetOutputFields(session).map((f) => f.name)}
            fieldLabel={(name) => {
              const f = session.outputFields.find((x) => x.name === name);
              return f?.alias || name;
            }}
            rows={previewRows.map((row) => {
              const rec: Record<string, unknown> = {};
              for (const f of session.outputFields) {
                rec[f.name] = resolveSheetCellValue(
                  f,
                  row,
                  session.manualValues,
                  session.aiSuggestions,
                  session,
                );
              }
              return rec;
            })}
            selectedFieldNames={selectedValueFieldIds
              .map(
                (id) =>
                  session.outputFields.find((f) => f.id === id)?.name || "",
              )
              .filter(Boolean)}
            selectedRowIndices={(
              valuesChrome?.selectedRowIds?.length
                ? valuesChrome.selectedRowIds
                : valuesChrome?.selectedRowId
                  ? [valuesChrome.selectedRowId]
                  : []
            )
              .map((id) => previewRows.findIndex((r) => r.id === id))
              .filter((i) => i >= 0)}
            geojson={
              chartLayerId ? mapGeojsonByLayer?.[chartLayerId] : undefined
            }
            onDerive={
              onDerive && chartLayerId
                ? onDerive
                : inspectBound
                  ? onDerive
                  : undefined
            }
            onExportChart={onExportChart}
            onSaveFigure={onSaveFigure}
            onMoveRowsToWorkspace={onMoveRowsToWorkspace}
            onToast={onToast}
          />
          ) : null}
          <div className="min-h-0 min-w-0 flex-1 overflow-hidden">
            <SheetValuesEditor
              key={activeSheetId || "sheet"}
              session={
                historyPreview
                  ? remapSheetSessionToCanonicalSources(
                      historyPreview,
                      projectLayers,
                      mapLayerIds,
                    )
                  : sessionForRows
              }
              onChange={(next, opts) => {
                if (historyPreview || historyOpen) return;
                if (!writeEnabled && opts?.history !== false) {
                  onRequestWrite?.();
                  return;
                }
                persistSession(next, opts);
              }}
              projectId={projectId}
              rowStreaming={rowStreaming}
              rowStream={rowStream}
              geojsonHints={mapGeojsonByLayer}
              onRowsReady={publishPreviewRows}
              onToast={onToast}
              selectedFieldIds={selectedValueFieldIds}
              onSelectField={selectValueField}
              onSelectFields={selectValueFields}
              cleanColumnTriggerId="dataset-ai-clean-column"
              mergeColumnsTriggerId="dataset-ai-merge-columns"
              onChromeChange={setValuesChrome}
              onRibbonLive={(mode, hit) => {
                setRibbonLive(
                  mode
                    ? {
                        mode,
                        rowId: hit?.rowId ?? null,
                        fieldId: hit?.fieldId ?? null,
                      }
                    : null,
                );
              }}
              onFocusRowOnMap={onFocusRowOnMap}
              focusedMapRowId={focusedMapRowId}
              onClearRowMapFocus={onClearRowMapFocus}
              mapSelectRowId={mapSelectRowId}
              mapSelectToken={mapSelectToken}
              findRequestToken={findRequestToken}
              findReplaceRequestToken={findReplaceRequestToken}
              compactMapSplit={compactMapSplit}
              columnFillBusy={filling}
              locateBusy={locating}
              locateFieldIds={locateFieldIds}
              locateProgress={locateProgress}
              readOnly={!writeEnabled || historyOpen}
              onWriteAttempt={onRequestWrite}
              pinnedFieldIds={pinnedFieldIds}
              onPinnedFieldIdsChange={(ids) => {
                if (historyOpen) return;
                persistSession(
                  updateSheetView(sessionRef.current, {
                    pinnedFieldIds: ids,
                  }),
                );
                setAttrTableSession(analyzeSessionKey, { pinnedFields: ids });
              }}
              zoomPct={sheetZoom}
              onZoomChange={setSheetZoom}
              onOpenColumnFilter={() => setColumnFilterOpen(true)}
              viewportKey={sheetViewportKey(
                workbookTabId,
                activeSheetId ?? undefined,
              )}
              workbookTabId={workbookTabId}
            />
          </div>
        </div>

        {recipeOpen && !historyOpen ? (
          <div className="flex w-[min(22rem,42%)] shrink-0 flex-col border-l border-zinc-200 bg-white">
            <SheetFieldsEditor
              key={`${activeSheetId || "sheet"}-${recipeTabHint}`}
              layout="pane"
              initialRecipeTab={recipeTabHint}
              onClose={() => setRecipeOpen(false)}
              session={session}
              onChange={persistSession}
              fieldsBySource={fieldsBySource}
              loadingSources={loadingSources}
              selectedOutputIds={selectedOutputIds}
              onSelectOutput={selectOutputField}
              previewRows={previewRows}
              matchPicks={matchPicks}
              onMatchPick={onMatchPick}
              clippedLayers={clipped}
              projectId={projectId}
              onImportLookupTable={
                onSaveAsLayer
                  ? (payload) =>
                      onSaveAsLayer({ ...payload, placeOnMap: false })
                  : undefined
              }
              onLocateFromNameField={(fieldId) => {
                void runLocateColumn(fieldId);
              }}
              onAddSourceLayer={(layerId) => {
                if (session.sources.length === 0) onPickPrimary(layerId);
                else onAddSource(layerId);
              }}
              onMatchFields={onMatchFieldsClick}
              canConfirmMatch={canConfirmMatch}
              onAfterFillApply={(fieldId, mode) => {
                setSelectedOutputIds([fieldId]);
                outputSelectAnchor.current = fieldId;
                setSelectedValueFieldIds([fieldId]);
                valueSelectAnchor.current = fieldId;
                const field = sessionRef.current.outputFields.find(
                  (f) => f.id === fieldId,
                );
                if (field && isSheetFindMetricField(field)) {
                  setRecipeOpen(false);
                  onToast?.("Find Metric is turned off.");
                  return;
                }
                setRecipeOpen(false);
                if (!field || !isSheetSpatialWithinField(field)) return;
                setLocateFieldIds([fieldId]);
                setLocateProgress({
                  done: 0,
                  total: 0,
                  label: "Filling",
                });
                setLocating(true);
                void runColumnFill("all", "manual", fieldId).finally(() => {
                  setLocating(false);
                  setLocateProgress(null);
                });
              }}
            />
          </div>
        ) : null}

        {crossRefOpen && !historyOpen ? (
          <div className="flex w-[min(20rem,40%)] shrink-0 flex-col border-l border-zinc-200 bg-white">
            <div className="flex shrink-0 items-center gap-2 border-b border-zinc-200 px-2.5 py-1.5">
              <p className="min-w-0 flex-1 truncate text-[12px] font-semibold text-zinc-800">
                Cross Reference
              </p>
              <button
                type="button"
                title="Close"
                aria-label="Close Cross Reference"
                onClick={() => setCrossRefOpen(false)}
                className="inline-flex size-6 items-center justify-center rounded text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
              >
                <X className="size-3.5" strokeWidth={1.75} />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto px-2.5 py-2.5">
              <p className="text-[11px] leading-snug text-zinc-500">
                Match names on this sheet to another tab, then bring columns
                over. Operations → Cross Reference. Formulas later.
              </p>
              <label className="mt-3 block">
                <span className={xrefLabelClass}>Match on</span>
                <select
                  value={
                    xrefThisFields.some((f) => f.id === xrefMatchOn)
                      ? xrefMatchOn
                      : ""
                  }
                  onChange={(e) => {
                    const id = e.target.value;
                    setXrefMatchOn(id);
                    if (!xrefInsertAfter || xrefInsertAfter === xrefMatchOn) {
                      setXrefInsertAfter(id);
                    }
                  }}
                  className={xrefInputClass}
                >
                  <option value="">Select column</option>
                  {xrefThisFields.map((f) => (
                    <option key={f.id} value={f.id}>
                      {xrefFieldOptionLabel(session, f)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="mt-2 block">
                <span className={xrefLabelClass}>Lookup sheet</span>
                <select
                  value={xrefSheetEffective}
                  disabled={!xrefOtherSheets.length}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setXrefSheetId(nextId);
                    const other = sheetSessionForSheet(session, nextId);
                    const cols = other ? xrefMovableFields(other) : [];
                    const colA = other
                      ? cols.find(
                          (f) =>
                            sheetOutputFieldColumnLetter(other, f.id) ===
                            "A",
                        )
                      : undefined;
                    const matchTo =
                      (colA &&
                      (sheetFieldLooksLikeName(colA) ||
                        colA.type !== "number")
                        ? colA.id
                        : "") ||
                      (other ? guessSheetNameLikeFieldId(other) : null) ||
                      cols[0]?.id ||
                      "";
                    const colH = other
                      ? cols.find(
                          (f) =>
                            sheetOutputFieldColumnLetter(other, f.id) ===
                            "H",
                        )
                      : undefined;
                    const numericOther = cols.filter(
                      (f) => f.type === "number" && f.id !== matchTo,
                    );
                    const bring = colH
                      ? [colH.id]
                      : numericOther[0]
                        ? [numericOther[0].id]
                        : cols.find((f) => f.id !== matchTo)
                          ? [cols.find((f) => f.id !== matchTo)!.id]
                          : cols[0]
                            ? [cols[0].id]
                            : [];
                    setXrefMatchTo(matchTo);
                    setXrefBringOver(bring);
                    setXrefAggregate(xrefDefaultAggregate(other, bring));
                  }}
                  className={`${xrefInputClass} disabled:opacity-40`}
                >
                  {xrefOtherSheets.length ? (
                    xrefOtherSheets.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))
                  ) : (
                    <option value="">Add another sheet (bottom +)</option>
                  )}
                </select>
              </label>
              <label className="mt-2 block">
                <span className={xrefLabelClass}>Match to</span>
                <select
                  value={
                    xrefLookupFields.some((f) => f.id === xrefMatchTo)
                      ? xrefMatchTo
                      : ""
                  }
                  disabled={!xrefLookupFields.length}
                  onChange={(e) => setXrefMatchTo(e.target.value)}
                  className={`${xrefInputClass} disabled:opacity-40`}
                >
                  <option value="">Select column</option>
                  {xrefLookupSession
                    ? xrefLookupFields.map((f) => (
                        <option key={f.id} value={f.id}>
                          {xrefFieldOptionLabel(xrefLookupSession, f)}
                        </option>
                      ))
                    : null}
                </select>
              </label>
              <fieldset className="mt-2 block">
                <legend className={xrefLabelClass}>Bring over</legend>
                {xrefLookupSession && xrefLookupFields.length ? (
                  <div className="mt-0.5 max-h-36 overflow-y-auto rounded border border-zinc-200 bg-white px-1.5 py-1">
                    {xrefLookupFields.map((f) => {
                      const checked = xrefBringOver.includes(f.id);
                      return (
                        <label
                          key={f.id}
                          className="flex cursor-pointer items-center gap-1.5 py-0.5 text-[12px] text-zinc-700"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => {
                              const next = checked
                                ? xrefBringOver.filter((id) => id !== f.id)
                                : [...xrefBringOver, f.id];
                              setXrefBringOver(next);
                              setXrefAggregate(
                                xrefDefaultAggregate(xrefLookupSession, next),
                              );
                            }}
                          />
                          {xrefFieldOptionLabel(xrefLookupSession, f)}
                        </label>
                      );
                    })}
                  </div>
                ) : (
                  <p className="mt-0.5 text-[11px] text-zinc-500">
                    Pick a lookup sheet first.
                  </p>
                )}
              </fieldset>
              <label className="mt-2 block">
                <span className={xrefLabelClass}>Insert after</span>
                <select
                  value={
                    xrefThisFields.some((f) => f.id === xrefInsertAfter)
                      ? xrefInsertAfter
                      : ""
                  }
                  onChange={(e) => setXrefInsertAfter(e.target.value)}
                  className={xrefInputClass}
                >
                  <option value="">End of sheet</option>
                  {xrefThisFields.map((f) => (
                    <option key={f.id} value={f.id}>
                      {xrefFieldOptionLabel(session, f)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="mt-2 block">
                <span className={xrefLabelClass}>If several match</span>
                <select
                  value={xrefAggregate}
                  onChange={(e) =>
                    setXrefAggregate(
                      e.target.value as SheetLookupAggregate,
                    )
                  }
                  className={xrefInputClass}
                >
                  <option value="average">Average</option>
                  <option value="first">First</option>
                  <option value="join">Join</option>
                </select>
              </label>
              <div className="mt-3 flex justify-end">
                <button
                  type="button"
                  disabled={
                    !writeEnabled ||
                    filling ||
                    !xrefMatchOn ||
                    !xrefSheetEffective ||
                    !xrefMatchTo ||
                    !xrefBringOver.length
                  }
                  className="rounded bg-[var(--accent)] px-2.5 py-1 text-[12px] font-semibold text-white disabled:opacity-40"
                  onClick={() => void applyCrossReference()}
                >
                  Apply
                </button>
              </div>
            </div>
          </div>
        ) : null}
      </div>
      <div
          ref={sheetStripRef}
          className="relative z-[2] flex h-9 shrink-0 items-stretch gap-0.5 border-t border-zinc-200/80 bg-white pr-1"
        >
          <div className="flex min-h-0 min-w-0 flex-1 items-stretch overflow-x-auto [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden">
          {historyOpen ? null : (
          <button
            type="button"
            title="Add Sheet"
            aria-label="Add sheet"
            disabled={!writeEnabled}
            onClick={onAddSheet}
            className="inline-flex h-full shrink-0 items-center justify-center text-zinc-500 hover:bg-zinc-100 hover:text-zinc-800 disabled:text-zinc-300"
            style={{ width: SHEET_CORNER_W }}
          >
            <Plus className="size-3" strokeWidth={1.75} />
          </button>
          )}
          {sheets.map((sheet) => {
            const active = sheet.id === activeSheetId;
            const renaming = renamingSheetId === sheet.id;
            const moving = sheetMovingId === sheet.id;
            return (
              <Fragment key={sheet.id}>
              <div
                aria-hidden
                className="w-px shrink-0 self-stretch bg-zinc-200"
              />
              <div
                data-sheet-tab={sheet.id}
                className={`relative flex h-full shrink-0 items-center ${
                  moving ? "opacity-40" : ""
                }`}
              >
                <div
                  className={`flex h-full items-center ${
                    active
                      ? "font-medium text-[var(--accent)]"
                      : "text-zinc-500 hover:bg-zinc-50 hover:text-zinc-800"
                  }`}
                  style={
                    active
                      ? {
                          boxShadow: "inset 0 -2px 0 0 var(--accent)",
                        }
                      : undefined
                  }
                >
                  {renaming ? (
                    <IsolatedRenameInput
                      initialName={sheet.name}
                      onCommit={commitSheetRename}
                      onCancel={() => setRenamingSheetId(null)}
                      className="h-full w-32 bg-transparent px-1.5 text-[12px] outline-none"
                    />
                  ) : (
                    <button
                      type="button"
                      onPointerDown={(e) => beginSheetTabMove(sheet.id, e)}
                      onClick={() => onSwitchSheet(sheet.id)}
                      onDoubleClick={() => {
                        if (!structureEnabled || historyOpen) return;
                        setRenamingSheetId(sheet.id);
                        closeSheetMenu();
                      }}
                      onContextMenu={(e) => {
                        if (historyOpen) return;
                        e.preventDefault();
                        openSheetMenu(
                          sheet.id,
                          e.currentTarget.getBoundingClientRect(),
                        );
                      }}
                      className={`h-full min-w-[6.5rem] max-w-[12rem] truncate px-1.5 text-[12px] ${
                        structureEnabled && sheets.length > 1
                          ? "cursor-grab"
                          : ""
                      }`}
                    >
                      {sheet.name}
                    </button>
                  )}
                  {historyOpen ? null : (
                  <button
                    type="button"
                    data-sheet-menu-trigger=""
                    title="Sheet Menu"
                    aria-label={`${sheet.name} menu`}
                    aria-expanded={sheetMenuId === sheet.id}
                    onPointerEnter={(e) => {
                      if (e.pointerType !== "mouse") return;
                      if (sheetMovingId) return;
                      openSheetMenu(
                        sheet.id,
                        e.currentTarget.getBoundingClientRect(),
                      );
                    }}
                    onPointerLeave={(e) => {
                      if (e.pointerType !== "mouse") return;
                      const next = e.relatedTarget;
                      if (
                        next instanceof Element &&
                        next.closest("[data-sheet-menu]")
                      ) {
                        return;
                      }
                      scheduleSheetMenuClose();
                    }}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (sheetMenuId === sheet.id) return;
                      openSheetMenu(
                        sheet.id,
                        e.currentTarget.getBoundingClientRect(),
                      );
                    }}
                    className="inline-flex w-5 shrink-0 items-center justify-center text-zinc-400 hover:text-zinc-700"
                  >
                    <ChevronUp className="size-3" strokeWidth={1.75} />
                  </button>
                  )}
                </div>
              </div>
              </Fragment>
            );
          })}
          {sheets.length ? (
            <div
              aria-hidden
              className="w-px shrink-0 self-stretch bg-zinc-200"
            />
          ) : null}
          </div>
          {sheetSlot ? (
            <div
              aria-hidden
              className="pointer-events-none fixed z-[90] w-0.5 bg-[var(--accent)] shadow-[0_0_0_1px_rgba(255,255,255,0.85)]"
              style={{
                left: sheetSlot.x,
                top: sheetSlot.top,
                height: sheetSlot.height,
              }}
            />
          ) : null}
          {sheetMenuId && sheetMenuPos && !historyOpen
            ? createPortal(
                <div
                  data-sheet-menu=""
                  role="menu"
                  className="relative z-[80] w-44 overflow-hidden rounded border border-zinc-200 bg-white py-1 shadow-lg after:absolute after:left-0 after:top-full after:h-2 after:w-full"
                  style={{
                    position: "fixed",
                    bottom: sheetMenuPos.bottom,
                    left: sheetMenuPos.left,
                  }}
                  onPointerEnter={cancelSheetMenuClose}
                  onPointerLeave={(e) => {
                    const next = e.relatedTarget;
                    if (
                      next instanceof Element &&
                      (next.closest("[data-sheet-menu]") ||
                        next.closest("[data-sheet-menu-trigger]"))
                    ) {
                      return;
                    }
                    scheduleSheetMenuClose();
                  }}
                >
                  <button
                    type="button"
                    disabled={!writeEnabled}
                    onClick={() => {
                      setRenamingSheetId(sheetMenuId);
                      closeSheetMenu();
                    }}
                    className={menuItem}
                  >
                    <Pencil className="size-3.5 shrink-0 text-zinc-500" strokeWidth={1.75} />
                    <span className="min-w-0 flex-1 truncate">Rename</span>
                  </button>
                  <button
                    type="button"
                    disabled={
                      !writeEnabled ||
                      (session.sheets?.length || 1) >= SHEET_SHEET_CAP
                    }
                    onClick={() => onDuplicateSheet(sheetMenuId)}
                    className={menuItem}
                  >
                    <Files className="size-3.5 shrink-0 text-zinc-500" strokeWidth={1.75} />
                    <span className="min-w-0 flex-1 truncate">Duplicate</span>
                  </button>
                  <div
                    className="relative"
                    onPointerEnter={() => setSheetMenuFlyout("copy")}
                    onPointerLeave={() =>
                      setSheetMenuFlyout((cur) =>
                        cur === "copy" ? null : cur,
                      )
                    }
                  >
                    <button
                      type="button"
                      aria-haspopup="menu"
                      aria-expanded={sheetMenuFlyout === "copy"}
                      onClick={() => {
                        copySheetToClipboard(
                          sessionRef.current,
                          sheetMenuId,
                        );
                        setSheetMenuFlyout((cur) =>
                          cur === "copy" ? null : "copy",
                        );
                      }}
                      className={menuItem}
                    >
                      <Copy className="size-3.5 shrink-0 text-zinc-500" strokeWidth={1.75} />
                      <span className="min-w-0 flex-1 truncate">Copy Sheet</span>
                      <ChevronRight
                        className="size-3 shrink-0 text-zinc-400"
                        strokeWidth={1.75}
                      />
                    </button>
                    {sheetMenuFlyout === "copy"
                      ? sheetWorkbookFlyout(
                          "copy",
                          sheetMenuId,
                          sheetMenuPos.left,
                        )
                      : null}
                  </div>
                  <div
                    className="relative"
                    onPointerEnter={() => setSheetMenuFlyout("move")}
                    onPointerLeave={() =>
                      setSheetMenuFlyout((cur) =>
                        cur === "move" ? null : cur,
                      )
                    }
                  >
                    <button
                      type="button"
                      disabled={!writeEnabled}
                      aria-haspopup="menu"
                      aria-expanded={sheetMenuFlyout === "move"}
                      onClick={() =>
                        setSheetMenuFlyout((cur) =>
                          cur === "move" ? null : "move",
                        )
                      }
                      className={menuItem}
                    >
                      <FolderInput className="size-3.5 shrink-0 text-zinc-500" strokeWidth={1.75} />
                      <span className="min-w-0 flex-1 truncate">Move Sheet</span>
                      <ChevronRight
                        className="size-3 shrink-0 text-zinc-400"
                        strokeWidth={1.75}
                      />
                    </button>
                    {sheetMenuFlyout === "move"
                      ? sheetWorkbookFlyout(
                          "move",
                          sheetMenuId,
                          sheetMenuPos.left,
                        )
                      : null}
                  </div>
                  <button
                    type="button"
                    disabled={
                      !writeEnabled ||
                      !hasSheetClipboard() ||
                      (session.sheets?.length || 1) >= SHEET_SHEET_CAP
                    }
                    onClick={() => onPasteSheet()}
                    className={menuItem}
                  >
                    <ClipboardPaste className="size-3.5 shrink-0 text-zinc-500" strokeWidth={1.75} />
                    <span className="min-w-0 flex-1 truncate">Paste Sheet</span>
                  </button>
                  <button
                    type="button"
                    disabled={!writeEnabled}
                    onClick={() => onDeleteSheet(sheetMenuId)}
                    className={menuItem}
                  >
                    <Trash2 className="size-3.5 shrink-0 text-zinc-500" strokeWidth={1.75} />
                    <span className="min-w-0 flex-1 truncate">Delete</span>
                  </button>
                </div>,
                document.body,
              )
            : null}
          {valuesChrome?.selectionStats ? (
            <SheetSelectionStatsChip stats={valuesChrome.selectionStats} />
        ) : null}
      {centerPane === "visuals" ? (
        <SheetVisualsPane
          assets={session.visualAssets || []}
          designTabs={designTabs}
          onOpen={(asset) => {
            setCenterPane(null);
            openVizStudio({
              kind: asset.kind === "stats" ? "stats" : "visualize",
              measure: asset.measure,
              viz:
                asset.kind === "table"
                  ? "table"
                  : (asset.viz as SheetVizKind | undefined),
              scope: asset.scope,
              assetId: asset.id,
            });
          }}
          onInsert={(asset, designTabId) => {
            setCenterPane(null);
            onInsertVisual?.(asset, designTabId);
          }}
          onClose={() => setCenterPane(null)}
        />
      ) : null}
      </div>
    </div>
    {historyOpen && showSheetsHistory ? (
      <DesignHistoryPanel
        projectId={projectId}
        tabId={workbookTabId!}
        canRestore={canRestoreHistory}
        onClose={() => {
          setHistoryOpen(false);
          setHistoryPreview(null);
        }}
        onPreview={(next) => {
          const raw = next?.cleanAi;
          setHistoryPreview(
            raw && typeof raw === "object"
              ? (raw as SheetSession)
              : null,
          );
        }}
        onToast={(msg) => onToast?.(msg)}
        onRestore={(next) => {
          const raw = next.cleanAi;
          if (!raw || typeof raw !== "object") return;
          setHistoryPreview(null);
          persistSession(raw as SheetSession);
        }}
      />
    ) : null}
    </div>
  );
}
