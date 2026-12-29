"use client";

import {
  Fragment,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import type {
  CSSProperties,
  KeyboardEvent as ReactKeyboardEvent,
  PointerEvent as ReactPointerEvent,
  ReactNode,
} from "react";
import {
  ArrowDownAZ,
  ArrowUpAZ,
  Check,
  ChevronDown,
  ChevronUp,
  ClipboardPaste,
  Columns2,
  Copy,
  ExternalLink,
  FileText,
  Link,
  ListFilter,
  MessageSquarePlus,
  Rows3,
  Scissors,
  Search,
  Trash2,
  X,
} from "lucide-react";

import { SheetGeoRolePane } from "@/components/workspace/sheets/SheetGeoRolePane";
import { SheetHoldLockButton } from "@/components/workspace/sheets/SheetHoldLockButton";
import {
  guessSheetGeoDraft,
  inspectSheetGeoDraft,
  sheetGeoDraftAssignments,
  type SheetGeoDraft,
  type SheetGeoIssue,
} from "@/lib/sheet-geo-role";
import {
  acceptAllSheetSuggestionsForField,
  acceptSheetSuggestion,
  sheetIsCoordinateField,
  sheetColumnLetter,
  sheetPadColId,
  sheetPadRowId,
  sheetPolygonFillEmptyHint,
  sheetPolygonFillPlaceholder,
  clearSheetSuggestionsForField,
  dismissSheetSuggestion,
  ensureSheetCell,
  excludeSheetRows,
  sheetHeaderRowId,
  SHEET_HEADER_ROLE_OFF,
  assignSheetGeoRoles,
  clearSheetGeospatialFields,
  sheetOutputFieldColumnLetter,
  sheetFieldHasGeospatialRole,
  formatSheetColumnClipboardTsv,
  formatSheetTsvGrid,
  getSheetColumnClipboard,
  parseSheetColumnClipboardTsv,
  parseSheetPasteGrid,
  expandSheetForPaste,
  sheetPasteLimitLabel,
  pasteSheetColumns,
  setSheetColumnClipboard,
  activeSheetMatchRole,
  sheetRowStatusLabel,
  sheetSessionHasVirtualStatus,
  insertSheetEmptyColumnAfter,
  insertSheetEmptyColumnBefore,
  insertSheetWorkbookRowAfter,
  insertSheetWorkbookRowBefore,
  applySheetRangeStyle,
  applySheetFieldStyles,
  clearSheetWrapStyles,
  applySheetCellLink,
  blankSheetCells,
  sheetCellWriteLocked,
  sheetGeospatialFieldIsUnlocked,
  sheetGeometryMeasureKey,
  sheetIsViewLocked,
  setSheetGeospatialFieldUnlocked,
  SHEET_LOCKED_SHEET_FILL,
  isSheetTitleRow,
  sheetShowsTitleRow,
  sheetEffectiveBold,
  resolveSheetCellStyle,
  resolveSheetCellHref,
  splitSheetCellLinkRuns,
  updateSheetOutputField,
  SHEET_TITLE_ROW_ID,
  type SheetCellStyle,
  type SheetDisplayFormat,
  type SheetHAlign,
  type SheetTextWrap,
  sheetOutputFieldIsProtected,
  removeSheetOutputField,
  isSheetLookupField,
  isSheetSpatialWithinField,
  mergeSheetSuggestions,
  orderedSheetOutputFields,
  normalizeSheetTextWrap,
  parseSheetPadCol,
  parseSheetPadRow,
  sheetColumnReorderLocked,
  reorderSheetOutputFieldBefore,
  setSheetOutputFieldFuse,
  updateSheetView,
  sheetSessionForSheet,
  type SheetFindCellResult,
  type SheetOutputField,
  type SheetSession,
} from "@/lib/sheet-document";
import {
  buildSheetPreviewRows,
  sheetRowLatLon,
  applySheetFindReplace,
  formatSheetByDisplayFormat,
  formatSheetCellDisplay,
  formatSheetShownNumber,
  loadSheetAttributesPage,
  loadSheetGeojsonBundle,
  sheetPreviewTotal,
  rawSheetSourceStrings,
  resolveSheetCellValue,
  sheetMatchPreviewNeedsRebuild,
  sheetPreviewCacheCoversBundle,
  sheetPreviewCacheDropsShapes,
  type SheetPreviewRow,
} from "@/lib/sheet-materialize";
import { continueSheetSeries } from "@/lib/sheet-fill";
import { SheetColumnFilterMenu } from "@/components/workspace/sheets/SheetColumnFilterMenu";
import type { SheetSelectionTarget, SheetStatAxes } from "@/lib/sheets-selection";
import {
  cellPassesColumnFilter,
  sheetColumnFilterIsActive,
  sheetStackedFiltersAreActive,
  collectSheetUniqueValues,
  filterForSheetField,
  upsertSheetColumnFilter,
  type SheetColumnFilterState,
} from "@/lib/sheet-column-filter";
import {
  applySheetFormulaSuggestion,
  SHEET_FORMULA_COLORS,
  sheetArithmeticFormulaText,
  sheetFormulaNameQuery,
  sheetFormulaSuggestions,
  commitSheetCellFormula,
  isSheetFormulaDraft,
} from "@/lib/sheet-formulas";
import {
  sheetFormulaColorRuns,
  sheetFormulaOutlineRects,
  closeSheetFormulaParen,
  formulaReadyForPoint,
  insertFormulaRange,
  createSheetFormulaEngine,
  shiftSheetFormula,
  type SheetFormulaEngine,
  type SheetFormulaGrid,
  type SheetFormulaScalar,
} from "@/lib/sheet-formula-eval";
import {
  SHEET_COLUMN_WIDTH_MODE_LABEL,
  SHEET_CORNER_W,
  SHEET_SHEET_ZOOM_DEFAULT,
  SHEET_SHEET_ZOOM_MAX,
  SHEET_SHEET_ZOOM_MIN,
  SHEET_SHEET_ZOOM_PRESETS,
  SHEET_SHEET_ZOOM_STEP,
  SheetSelectionStatsChip,
  clampSheetZoom,
  parseSheetTypedCellValue,
  summarizeSheetSelectionValues,
  type SheetColumnWidthMode,
  type SheetSelectionStatKey,
  type SheetSelectionStats,
} from "@/components/workspace/sheets/SheetChrome";
import {
  DocsLinkPopover,
  type DocsLinkUiState,
} from "@/components/workspace/design/DocsLinkPopover";
import {
  DOCS_LINK_COLOR,
  normalizeDocsHref,
} from "@/lib/design-docs-links";
import {
  sheetRowsCacheKey,
  dropSheetRowsCacheIds,
  getSheetRowsCache,
  setSheetRowsCache,
} from "@/lib/sheet-preview-cache";
import {
  GRID_COL_OVERSCAN_PX,
  windowGridColumns,
  windowGridRows,
  type GridColSlot,
} from "@/lib/sheet-grid-window";
import {
  SHEET_ROW_PAGE,
  sheetAdaptiveRowPage,
  sheetTabLoadAll,
  sheetScrollLiveUnusable,
  readSheetViewport,
  setSheetTabLoadAll,
  writeSheetViewport,
} from "@/lib/sheet-viewport";
import {
  afterWorkspaceSplitMotion,
  workspaceSplitIsMoving,
} from "@/lib/workspace-split-motion";
import { writeRef } from "@/lib/mutable-ref";
import { useLatestRef } from "@/lib/use-latest-ref";
import {
  applyInputClickSelect,
  inputOffsetFromClientX,
  wordOffsetsAt,
} from "@/lib/design-word-select";
import type { FeatureCollection } from "geojson";

type Props = {
  session: SheetSession;
  onChange: (
    next: SheetSession,
    opts?: { history?: boolean | "coalesce" },
  ) => void;
  projectId: string;
  /** Map-resident GeoJSON — fills match layers the API has not returned yet. */
  geojsonHints?: Record<string, FeatureCollection | null | undefined>;
  onRowsReady?: (rows: SheetPreviewRow[]) => void;
  onToast?: (msg: string) => void;
  selectedFieldIds?: string[];
  onSelectField?: (
    id: string | null,
    e?: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean },
  ) => void;
  /** Replace the selected columns (used by # select-all). */
  onSelectFields?: (ids: string[]) => void;
  cleanColumnTriggerId?: string;
  mergeColumnsTriggerId?: string;
  /** Push row-count / load-more chrome into the parent ribbon. */
  onChromeChange?: (chrome: SheetValuesChrome | null) => void;
  /**
   * Selection the ribbon should sharpen for. Called with the click, ahead of
   * the grid render that used to enable those controls one pass later.
   */
  onRibbonLive?: (
    mode: SheetRibbonLive | null,
    hit?: { rowId?: string | null; fieldId?: string | null },
  ) => void;
  /** Fly map to this New Dataset row’s lat/lon (Edit Values). */
  onFocusRowOnMap?: (
    coords: {
      lng: number;
      lat: number;
      rowId: string;
    },
    opts?: {
      zoom?: boolean;
      bounds?: [number, number, number, number];
    },
  ) => void;
  /** Currently focused preview row on the map. */
  focusedMapRowId?: string | null;
  /** Clear Dataset AI map focus pin (e.g. after trash). */
  onClearRowMapFocus?: () => void;
  /** Map → table reverse select (token bumps re-apply same row). */
  mapSelectRowId?: string | null;
  mapSelectToken?: number;
  /** Bump to open the Find popover (Ctrl+F from parent). */
  findRequestToken?: number;
  /** Bump to open Find with Replace expanded (Clean → Find & Replace). */
  findReplaceRequestToken?: number;
  /** True when map+tab split is showing (viewport measure). */
  compactMapSplit?: boolean;
  /** From polygon / From table Fill is in flight (cell spinners). */
  columnFillBusy?: boolean;
  /** Add Coordinates is geocoding into lat/lon/address. */
  locateBusy?: boolean;
  locateFieldIds?: string[];
  locateProgress?: { done: number; total: number; label?: string } | null;
  /** Inspect-bound Attribute Table: no cell writes until copy-on-write fork. */
  readOnly?: boolean;
  onWriteAttempt?: (pending?: {
    rowId: string;
    fieldId: string;
    seed?: string;
  }) => void;
  pinnedFieldIds?: string[];
  onPinnedFieldIdsChange?: (ids: string[]) => void;
  /** Grid zoom percent (50–200). Default is slightly under 100% cell size. */
  zoomPct?: number;
  onZoomChange?: (pct: number) => void;
  onOpenColumnFilter?: () => void;
  /** In-visit scroll / selection / Load More key (workspace tab + subsheet). */
  viewportKey?: string;
  /** Workspace Sheets tab id — Load All sticks on this tab until a full reload. */
  workbookTabId?: string;
  /** A derive is copying rows into this sheet. Paint the cache; do not refetch. */
  rowStreaming?: boolean;
  /** Bumps as each copied page lands so the grid shows the new rows. */
  rowStream?: number;
};

export type {
  SheetColumnWidthMode,
  SheetSelectionStatKey,
  SheetSelectionStats,
};
export {
  SHEET_COLUMN_WIDTH_MODE_LABEL,
  SHEET_CORNER_W,
  SHEET_SHEET_ZOOM_DEFAULT,
  SHEET_SHEET_ZOOM_MAX,
  SHEET_SHEET_ZOOM_MIN,
  SHEET_SHEET_ZOOM_PRESETS,
  SHEET_SHEET_ZOOM_STEP,
  SheetSelectionStatsChip,
  clampSheetZoom,
  summarizeSheetSelectionValues,
};

export type SheetValuesChrome = {
  loadState: "idle" | "loading" | "ready" | "error";
  visible: number;
  total: number;
  /** Full loaded preview rows (not limited by Load More / filter). */
  allRows: SheetPreviewRow[];
  /** False until the GeoJSON-backed preview has every feature, not just the first page. */
  rowsComplete: boolean;
  /** Live getter — prefer this for Edit ops so the list is never a stale snapshot. */
  getOpRows: () => SheetPreviewRow[];
  /** Table order (sort/filter), first row first — used by polygon fill. */
  getFillRows: () => SheetPreviewRow[];
  matched: number;
  onlyA: number;
  onlyB: number;
  showStatus: boolean;
  /** Shared column-width preset (cycles via cycleColumnWidths). */
  columnWidthMode: SheetColumnWidthMode;
  cycleColumnWidths: () => void;
  /** True while load-more / width cycle is applying (heavy table reflow). */
  viewBusy: boolean;
  selectedFieldId: string | null;
  /** Focused cell column (even when the letter rail is not selected). */
  activeFieldId: string | null;
  emptyColCount: number;
  clearSelection: () => void;
  /** Sort dir for the selected column, or null if unsorted / other column. */
  sortDir: "asc" | "desc" | null;
  sortFieldId: string | null;
  sheetSortDir: "asc" | "desc";
  sortAsc: () => void;
  sortDesc: () => void;
  applySort: (fieldId: string | null, dir?: "asc" | "desc") => void;
  clearSort: () => void;
  /** True when the sheet has lat/lon, geometry, or Geospatial-role columns. */
  sheetHasGeo: boolean;
  columnFilter: SheetColumnFilterState | null;
  columnFilters: SheetColumnFilterState[];
  /** Distinct values for one column. Called when Filter By Values is opened. */
  loadFilterUniqueValues: (fieldId: string) => string[];
  filterActive: boolean;
  applyColumnFilter: (next: SheetColumnFilterState | null) => void;
  applyColumnFilters: (next: SheetColumnFilterState[]) => void;
  clearFilter: () => void;
  /** Clear column filters and pins, and keep only the header row frozen. */
  resetSheetChrome: () => void;
  hiddenFieldIds: string[];
  hasHiddenColumns: boolean;
  canHideSelected: boolean;
  canUnhideSelected: boolean;
  hideSelectedColumns: () => void;
  unhideSelectedColumns: () => void;
  unhideAllColumns: () => void;
  applyHiddenFieldIds: (ids: string[]) => void;
  pendingSuggestions: number;
  acceptPending: () => void;
  clearPending: () => void;
  /** Row selected in the Edit Values grid (for View on Map / Remove). */
  selectedRowId: string | null;
  selectedRowIds: string[];
  canDeleteSelectedRows: boolean;
  selectedRowHasCoords: boolean;
  viewSelectedOnMap: () => void;
  /** Drop the selected row from the dataset (verify/trash). */
  removeSelectedRow: () => void;
  /** Header / Geospatial roles for the current row or column selection. */
  headerRoleActive: boolean;
  canToggleHeader: boolean;
  /** Set when a whole row is selected but another row is already the header. */
  headerRoleNote: string | null;
  toggleHeaderRole: () => void;
  geospatialRoleActive: boolean;
  canToggleGeospatial: boolean;
  openGeospatialRole: () => void;
  /** Delete selected Edit Values columns (not lat/lon/geometry). */
  removeSelectedColumns: () => void;
  canDeleteSelectedColumns: boolean;
  pinSelectedColumns: () => void;
  selectedColumnsPinned: boolean;
  /** 1 = Header row pinned (default). 0 = none. N = first N rows including Header. */
  pinnedThrough: number;
  selectedRowPinned: boolean;
  pinSelected: () => void;
  openFind: (opts?: { replace?: boolean }) => void;
  applyFill: (fill: string) => void;
  applyTextColor: (color: string) => void;
  applyAlign: (align: SheetHAlign) => void;
  applyWrap: (wrap: SheetTextWrap) => void;
  applyFontSize: (fontSize: number) => void;
  /** Text, Number, Percentage, Financial, or Scientific for the selection. */
  applyDisplayFormat: (format: SheetDisplayFormat) => void;
  /** +1 shows one more decimal place on the column; -1 shows one fewer. */
  bumpDecimals: (delta: number) => void;
  selectionDisplayFormat: SheetDisplayFormat | null;
  toggleBold: () => void;
  toggleItalic: () => void;
  /** True when the selection is bold, including a Header row’s default bold. */
  selectionBold: boolean | "mixed" | null;
  selectionItalic: boolean | "mixed" | null;
  selectionStyle: SheetCellStyle | null;
  /**
   * Size of the current selection. `"mixed"` when selected cells / columns
   * do not share one size (the control shows a dash until you pick one).
   */
  selectionFontSize: number | "mixed" | null;
  /** Cell, range, row, column, or whole-sheet selection is active. */
  hasSelection: boolean;
  /** Column, row, cell range, or whole sheet the job panes operate on. */
  selectionTarget: SheetSelectionTarget;
  /** Column letters and row numbers in the order painted on the sheet. */
  statAxes: SheetStatAxes;
  /** Letter-rail column or row-number selection — not a cell or range. */
  rowOrColumnSelected: boolean;
  selectionStats: SheetSelectionStats | null;
  error: string | null;
  aiBusy: boolean;
};

const EMPTY_PINNED_FIELD_IDS: string[] = [];
const EMPTY_SHEET_FILTERS: SheetColumnFilterState[] = [];
const EMPTY_HIDDEN_FIELD_IDS: string[] = [];
const EMPTY_COLUMN_WIDTHS: Record<string, number> = {};
const EMPTY_LOCATE_FIELD_IDS: string[] = [];

function FindSourcePopover({
  result,
  onClose,
}: {
  result: SheetFindCellResult;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      const t = e.target;
      if (t instanceof Node && ref.current?.contains(t)) return;
      onClose();
    };
    window.addEventListener("pointerdown", onDown, true);
    return () => window.removeEventListener("pointerdown", onDown, true);
  }, [onClose]);
  return (
    <div
      ref={ref}
      className="absolute top-full left-0 z-40 mt-0.5 w-[16rem] rounded-md border border-zinc-200 bg-white p-2 text-left shadow-lg"
      onClick={(e) => e.stopPropagation()}
    >
      <p className="text-[10px] font-semibold text-zinc-800">
        {result.status === "answered" ? "Source" : "Not found"}
      </p>
      {result.excerpt ? (
        <p className="mt-1 text-[10px] leading-snug text-zinc-600">
          {result.excerpt}
        </p>
      ) : result.status !== "answered" ? (
        <p className="mt-1 text-[10px] leading-snug text-zinc-500">
          No evidence for this facility. The cell stays empty on purpose.
        </p>
      ) : null}
      {result.url ? (
        <a
          href={result.url}
          target="_blank"
          rel="noreferrer"
          className="mt-1.5 inline-flex max-w-full items-center gap-1 truncate text-[10px] font-semibold text-sky-700 hover:underline"
        >
          <ExternalLink className="size-3 shrink-0" strokeWidth={1.75} />
          <span className="truncate">{result.title || result.url}</span>
        </a>
      ) : null}
    </div>
  );
}

const STATUS_COL_KEY = "__status";
/** Compact row-number gutter — never grows with the pane. */
const CORNER_W = SHEET_CORNER_W;
/** Letter rail (A B C) — compact, above the Header. */
const LETTER_RAIL_H = 16;
/** Body row used for sticky freeze offsets (min cell + border). */
const BODY_ROW_H = 26;

/** Alt+Enter while editing — insert a line break at the caret (Excel-style). */
function insertEditorNewline(
  el: HTMLTextAreaElement,
  apply: (next: string) => void,
) {
  const start = el.selectionStart ?? 0;
  const end = el.selectionEnd ?? 0;
  apply(`${el.value.slice(0, start)}\n${el.value.slice(end)}`);
  const caret = start + 1;
  window.setTimeout(() => {
    el.focus();
    el.setSelectionRange(caret, caret);
  }, 0);
}
/** Frozen header/letter rail must paint above scrolling body (selection + fill handle). */
const Z_LETTER_RAIL = 80;
const Z_LETTER_PINNED = 82;
const Z_FROZEN_GUTTER = 36;
const Z_FROZEN_PINNED = 32;
const Z_FROZEN_CELL = 30;
const Z_PINNED_SCROLL = 10;
/** Fill-handle cell: above neighboring grid lines, below frozen header / letter rail. */
const Z_FILL_HANDLE = 18;
const Z_FILL_HANDLE_FROZEN = 34;
/** Fits “Status” plus Matched / Just A / Just B without clipping. */
const STATUS_COL_W = 80;

function sheetFindOccurrences(
  text: string,
  needle: string,
  caseSensitive: boolean,
): Array<{ start: number; end: number }> {
  const find = needle.trim();
  if (!find || !text) return [];
  const hay = caseSensitive ? text : text.toLowerCase();
  const q = caseSensitive ? find : find.toLowerCase();
  const out: Array<{ start: number; end: number }> = [];
  let i = 0;
  while (i <= hay.length - q.length) {
    const at = hay.indexOf(q, i);
    if (at < 0) break;
    out.push({ start: at, end: at + find.length });
    i = at + Math.max(1, q.length);
  }
  return out;
}

function SheetFindText({
  text,
  needle,
  caseSensitive,
  activeStart,
}: {
  text: string;
  needle: string;
  caseSensitive: boolean;
  activeStart?: number | null;
}) {
  const q = needle.trim();
  const hits = q ? sheetFindOccurrences(text, q, caseSensitive) : [];
  if (!hits.length) return text;
  const parts: ReactNode[] = [];
  let cursor = 0;
  hits.forEach((hit, i) => {
    if (hit.start > cursor) parts.push(text.slice(cursor, hit.start));
    const active = activeStart === hit.start;
    parts.push(
      <mark
        key={`${hit.start}-${i}`}
        className={
          active
            ? "rounded-[2px] bg-amber-400/90 px-px text-inherit"
            : "rounded-[2px] bg-amber-200/80 px-px text-inherit"
        }
      >
        {text.slice(hit.start, hit.end)}
      </mark>,
    );
    cursor = hit.end;
  });
  if (cursor < text.length) parts.push(text.slice(cursor));
  return <>{parts}</>;
}

/** Unused sheet columns to the right of real fields (Sheets-style). */
const EMPTY_COL_W = 104;
/** View-only hidden column — keeps A B C letters, drops on To sheet. */
const HIDDEN_COL_W = 7;
function hiddenColBoxStyle(): CSSProperties {
  return {
    width: HIDDEN_COL_W,
    minWidth: HIDDEN_COL_W,
    maxWidth: HIDDEN_COL_W,
    padding: 0,
  };
}

function HiddenColumnGutter({
  fieldId,
  height,
  stickyTop,
  stickyLeft,
  extraStyle,
  selected,
  rowId,
  onSelect,
}: {
  fieldId: string;
  height: number;
  stickyTop?: boolean;
  stickyLeft?: number;
  extraStyle?: CSSProperties;
  selected?: boolean;
  rowId?: string;
  onSelect: (
    fieldId: string,
    e: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean },
  ) => void;
}) {
  const style: CSSProperties = {
    ...hiddenColBoxStyle(),
    height,
    ...extraStyle,
  };
  if (stickyTop || stickyLeft != null) {
    style.position = "sticky";
    if (stickyTop) style.top = 0;
    if (stickyLeft != null) style.left = stickyLeft;
    style.zIndex = stickyTop
      ? stickyLeft != null
        ? Z_LETTER_PINNED
        : Z_LETTER_RAIL
      : Z_PINNED_SCROLL;
  }
  const className = stickyTop
    ? "sticky top-0 z-[80] cursor-pointer p-0"
    : "cursor-pointer p-0";
  const inner = (
    <div
      className={`h-full w-full ${
        selected
          ? "bg-[var(--accent)]"
          : "bg-[color-mix(in_srgb,var(--accent)_16%,white)] hover:bg-[color-mix(in_srgb,var(--accent)_28%,white)]"
      }`}
      style={{ boxShadow: "inset 1px 0 0 #fff, inset -1px 0 0 #fff" }}
    />
  );
  const onPick = (
    e: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean },
  ) => {
    onSelect(fieldId, {
      shiftKey: e.shiftKey,
      ctrlKey: e.ctrlKey,
      metaKey: e.metaKey,
    });
  };
  if (stickyTop) {
    return (
      <th
        data-hidden-col={fieldId}
        title="Hidden column"
        aria-label="Hidden column"
        style={style}
        className={className}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.stopPropagation();
        }}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          onPick(e);
        }}
      >
        {inner}
      </th>
    );
  }
  return (
    <td
      data-hidden-col={fieldId}
      data-sheet-cell=""
      data-sheet-row={rowId}
      data-sheet-field={fieldId}
      title="Hidden column"
      aria-label="Hidden column"
      style={style}
      className={className}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.stopPropagation();
        onPick(e);
      }}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
    >
      {inner}
    </td>
  );
}
function GridColSpacer({
  width,
  height,
  as = "td",
}: {
  width: number;
  height?: number;
  as?: "td" | "th" | "col";
}) {
  const style: CSSProperties = {
    width,
    minWidth: width,
    maxWidth: width,
    padding: 0,
    border: 0,
    ...(height != null ? { height } : {}),
  };
  if (as === "col") return <col aria-hidden style={style} />;
  if (as === "th") return <th aria-hidden style={style} />;
  return <td aria-hidden style={style} />;
}

function GridRowSpacer({ height, colSpan }: { height: number; colSpan: number }) {
  if (height <= 0) return null;
  return (
    <tr aria-hidden>
      <td
        colSpan={colSpan}
        style={{ height, padding: 0, border: 0, lineHeight: 0 }}
      />
    </tr>
  );
}

const MIN_EMPTY_COLS = 6;
/** First paint + Load More window — enough sheet to work, not the whole layer. */
const ROW_PAGE = SHEET_ROW_PAGE;
/** First-paint empty rows so a blank sheet still shows a 100-row grid. */
const DEFAULT_EMPTY_ROWS = ROW_PAGE;
const EMPTY_ROW_H = 22;
/** Content-fit Widths samples this many rows so cycling stays instant. */
const WIDTH_FIT_SAMPLE = 300;
/** Drag / autofit cap — long wrapped cells and wide headers. */
const COL_W_MAX = 9600;
/** Allow dragging quite narrow (was sticking around ~72/40). */
const COL_W_MIN = 24;
/** Compact default so more columns fit. */
const COL_W_DEFAULT = 168;
const COL_W_WIDE_EQUAL = 176;
/** Unstyled sheet cells follow the table’s 11px face. */
const SHEET_FONT_SIZE_DEFAULT = 11;
const COLUMN_WIDTH_MODES: SheetColumnWidthMode[] = [
  "header",
  "content",
  "wide",
];
/**
 * Sort key for a stored cell. A percentage display such as "5%" is still the
 * fraction 0.05. Plain numbers pass through.
 */
function sheetSortComparable(
  value: string | number | boolean | null,
): string | number | boolean | null {
  if (typeof value !== "string") return value;
  const text = value.trim();
  if (!text.endsWith("%")) return value;
  const n = Number(text.slice(0, -1).replace(/,/g, ""));
  return Number.isFinite(n) ? n / 100 : value;
}

/** Same numeric-then-localeCompare convention as AttributeTablePanel. */
function compareSheetCellValues(
  av: string | number | boolean | null,
  bv: string | number | boolean | null,
): number {
  av = sheetSortComparable(av);
  bv = sheetSortComparable(bv);
  const an = Number(av);
  const bn = Number(bv);
  if (
    av != null &&
    bv != null &&
    av !== "" &&
    bv !== "" &&
    !Number.isNaN(an) &&
    !Number.isNaN(bn)
  ) {
    return an - bn;
  }
  return String(av ?? "").localeCompare(String(bv ?? ""), undefined, {
    numeric: true,
    sensitivity: "base",
  });
}

/** Digits after the decimal in a displayed number, or null when it is not a number. */
function fractionDigitsOf(text: string): number | null {
  const t = text.replace(/,/g, "").replace(/[%$()]/g, "").trim();
  const match = t.match(/^-?\d+(?:\.(\d+))?/);
  if (!match) return null;
  return match[1]?.length ?? 0;
}

/** Calculated formula value used for sort, filter, and selection figures. */
function formulaResultValue(
  scalar: SheetFormulaScalar,
): string | number | boolean | null {
  if (scalar.kind === "number") return scalar.value;
  if (scalar.kind === "text") return scalar.value;
  if (scalar.kind === "bool") return scalar.value;
  if (scalar.kind === "error") return scalar.value;
  return null;
}

function fieldHeaderLabel(field: SheetOutputField): string {
  return field.alias || field.name;
}

const TITLE_PREVIEW_ROW: SheetPreviewRow = {
  id: SHEET_TITLE_ROW_ID,
  matchStatus: "single",
  sourceProps: {},
  geometry: null,
};

/** Full cell / field text on hover; empty values have no tip. */
function hoverData(value: unknown): string | undefined {
  const t = String(value ?? "").replace(/\s+/g, " ").trim();
  return t || undefined;
}

function boxShadowAroundCell(): { top: boolean; right: boolean; bottom: boolean; left: boolean } {
  return { top: true, right: true, bottom: true, left: true };
}

/** Light purple wash on selected cells — a wash on the cell, not a side bar. */
const SHEET_SELECT_FILL = "color-mix(in srgb, var(--accent) 22%, white)";
const SHEET_SELECT_EDGE = "var(--accent)";
const SHEET_GRID_LINE = "rgb(228 228 231)";
/** Inner lines over the purple wash so a multi-cell range still shows a grid. */
const SHEET_SELECT_INNER_LINE =
  "color-mix(in srgb, var(--accent) 32%, rgb(228 228 231))";

function sheetSelectionFill(baseFill?: string): string {
  if (baseFill) {
    return `color-mix(in srgb, var(--accent) 28%, ${baseFill})`;
  }
  return SHEET_SELECT_FILL;
}

/**
 * Cached read-only view of one cell's display. Everything here is a pure
 * function of `session` (stored value, formula result, style, links), so we
 * memoize it per session and never recompute while the user only moves the
 * active cell / selection — that re-renders the grid but leaves `session`
 * untouched. Keeping arrow / Tab / Enter navigation and clicks off the heavy
 * per-cell path is what makes a large sheet feel snappy.
 */
type SheetCellView = {
  value: string | number | boolean | null;
  isManual: boolean;
  isSuggestion: boolean;
  empty: boolean;
  presented: { text: string; numeric: boolean; error: boolean } | null;
  displayText: string;
  cellStyle: ReturnType<typeof resolveSheetCellStyle>;
  storedHref: string | null;
  linkRuns: ReturnType<typeof splitSheetCellLinkRuns>;
  hasLinks: boolean;
};

/**
 * Keyed by the `session` object identity: a new session (any edit, filter,
 * suggestion, style change) gets a fresh cache, and the old one is garbage
 * collected with the session it described.
 */
const sheetCellViewCaches = new WeakMap<
  object,
  Map<string, SheetCellView>
>();

const COL_HOT_STYLE = "data-sheet-col-hot";
const COL_HOT_OFF = "data-sheet-hot-off";

/** Drop the click-time column wash once React has painted the real selection. */
function clearColumnHotPaint(root: HTMLElement | null) {
  if (!root) return;
  root.querySelector(":scope > style[" + COL_HOT_STYLE + "]")?.remove();
  root.querySelectorAll("[" + COL_HOT_OFF + "]").forEach((node) => {
    node.removeAttribute(COL_HOT_OFF);
  });
}

function sheetNow(): number {
  return Date.now();
}


/**
 * Paint a column selection on the cells already on screen. The sheet render
 * that owns the real wash is heavy on a large table, so the click should not
 * wait for it.
 */
function paintColumnHot(
  root: HTMLElement | null,
  nextIds: string[],
  previousIds: string[],
) {
  if (!root) return;
  clearColumnHotPaint(root);
  const want = new Set(nextIds);
  const prev = new Set(previousIds);
  let markedOff = false;
  root.querySelectorAll<HTMLElement>("[data-sheet-field]").forEach((el) => {
    const id = el.getAttribute("data-sheet-field");
    if (!id || !prev.has(id) || want.has(id)) return;
    if (el.hasAttribute("data-sheet-letter")) {
      el.setAttribute(COL_HOT_OFF, "");
      markedOff = true;
      return;
    }
    if (el.style.backgroundColor) el.style.backgroundColor = "";
  });
  const rules: string[] = [];
  if (markedOff) {
    rules.push(
      `[${COL_HOT_OFF}]{background-color:#fafafa !important;color:#a1a1aa !important}`,
    );
  }
  for (const id of nextIds) {
    const esc = CSS.escape(id);
    rules.push(
      `[data-sheets-values] [data-sheet-field="${esc}"]{background-color:${SHEET_SELECT_FILL}}`,
    );
    rules.push(
      `[data-sheets-values] [data-sheet-letter][data-sheet-field="${esc}"]{background-color:var(--accent);color:#fff}`,
    );
  }
  if (!rules.length) return;
  const style = document.createElement("style");
  style.setAttribute(COL_HOT_STYLE, "");
  style.textContent = rules.join("");
  root.prepend(style);
}

export type SheetRibbonLive = "cell" | "column" | "row" | "sheet";

const RIBBON_LIVE_STYLE = "data-sheet-ribbon-live";

/** Which faded ribbon controls this highlight turns on. */
function ribbonLiveGates(mode: SheetRibbonLive, write: boolean): Set<string> {
  const gates = new Set<string>();
  if (mode === "cell" || mode === "column" || mode === "sheet") gates.add("column");
  if (mode === "column" || mode === "sheet") gates.add("hide");
  if (mode === "cell" || mode === "row") gates.add("locate");
  if (!write) return gates;
  gates.add("selection");
  if (mode === "column" || mode === "row" || mode === "sheet") gates.add("structure");
  return gates;
}

/**
 * Sharpen every ribbon control for this highlight in one DOM pass. The React
 * ribbon waits on the grid render, and used to enable those controls in a
 * later pass, so they cleared one after another.
 */
function paintRibbonLive(
  mode: SheetRibbonLive | null,
  write: boolean,
  hit?: { rowId?: string | null; fieldId?: string | null },
) {
  const ribbon = document.querySelector("[data-sheet-ribbon]");
  if (!(ribbon instanceof HTMLElement)) return;
  ribbon.querySelector(":scope > style[" + RIBBON_LIVE_STYLE + "]")?.remove();
  if (!mode) {
    ribbon.removeAttribute("data-ribbon-live");
    ribbon.removeAttribute("data-ribbon-row");
    ribbon.removeAttribute("data-ribbon-field");
    return;
  }
  ribbon.setAttribute("data-ribbon-live", mode);
  if (hit?.rowId) ribbon.setAttribute("data-ribbon-row", hit.rowId);
  else ribbon.removeAttribute("data-ribbon-row");
  if (hit?.fieldId) ribbon.setAttribute("data-ribbon-field", hit.fieldId);
  else ribbon.removeAttribute("data-ribbon-field");
  const gates = ribbonLiveGates(mode, write);
  ribbon.querySelectorAll<HTMLButtonElement>("button[data-ribbon-gate]").forEach((btn) => {
    const gate = btn.getAttribute("data-ribbon-gate");
    btn.disabled = !(gate && gates.has(gate));
  });
  if (!gates.size) return;
  const sel = [...gates]
    .map(
      (gate) =>
        `[data-sheet-ribbon][data-ribbon-live="${mode}"] button[data-ribbon-gate="${gate}"]`,
    )
    .join(",");
  const style = document.createElement("style");
  style.setAttribute(RIBBON_LIVE_STYLE, "");
  style.textContent =
    `${sel}{opacity:1 !important;pointer-events:auto !important;color:#3f3f46 !important}` +
    `${sel} svg{filter:none !important;opacity:1 !important}`;
  ribbon.prepend(style);
}

function paintCellHot(root: HTMLElement | null, rowId: string, fieldId: string) {
  if (!root) return;
  root.querySelector(":scope > style[data-sheet-cell-hot]")?.remove();
  const style = document.createElement("style");
  style.setAttribute("data-sheet-cell-hot", "");
  style.textContent =
    `[data-sheets-values] [data-sheet-row="${CSS.escape(rowId)}"][data-sheet-field="${CSS.escape(fieldId)}"]` +
    `{background-color:${SHEET_SELECT_FILL};box-shadow:inset 0 0 0 1px var(--accent)}`;
  root.prepend(style);
}

function gridEdgeShadow(opts: {
  top?: boolean;
  right?: boolean;
  bottom?: boolean;
  left?: boolean;
  pinBottom?: boolean;
  pinRight?: boolean;
  skipBottom?: boolean;
  skipRight?: boolean;
  selected?: boolean;
}): string {
  const parts: string[] = [];
  const innerLine = opts.selected ? SHEET_SELECT_INNER_LINE : SHEET_GRID_LINE;
  // First shadows paint on top — pin bars sit over the 1px cell grid lines.
  if (opts.pinBottom && !opts.bottom) {
    parts.push("inset 0 -2px 0 0 rgb(161 161 170)");
  }
  if (opts.pinRight && !opts.right) {
    parts.push("inset -2px 0 0 0 rgb(161 161 170)");
  }
  if (opts.top) parts.push(`inset 0 1px 0 0 ${SHEET_SELECT_EDGE}`);
  if (opts.right) parts.push(`inset -1px 0 0 0 ${SHEET_SELECT_EDGE}`);
  else if (!opts.pinRight && !opts.skipRight) {
    parts.push(`inset -1px 0 0 0 ${innerLine}`);
  }
  if (opts.bottom) parts.push(`inset 0 -1px 0 0 ${SHEET_SELECT_EDGE}`);
  else if (!opts.pinBottom && !opts.skipBottom) {
    parts.push(`inset 0 -1px 0 0 ${innerLine}`);
  }
  if (opts.left) parts.push(`inset 1px 0 0 0 ${SHEET_SELECT_EDGE}`);
  return parts.join(", ");
}

function boxShadowAroundEdges(edges: {
  top: boolean;
  right: boolean;
  bottom: boolean;
  left: boolean;
}): { top: boolean; right: boolean; bottom: boolean; left: boolean } {
  return edges;
}

function formulaDraftHasRefColors(text: string): boolean {
  if (!isSheetFormulaDraft(text)) return false;
  const mineral = new Set<string>(SHEET_FORMULA_COLORS);
  return sheetFormulaColorRuns(text).some(
    (run) => run.color != null && mineral.has(run.color),
  );
}

const FORMULA_FACE =
  "text-[12px] leading-snug tracking-tight";
const FORMULA_FONT = "var(--font-geist-mono), ui-monospace, monospace";
const FORMULA_INK = "#1e3a8a";

function formulaEditStyle(text: string): CSSProperties {
  if (!isSheetFormulaDraft(text)) return {};
  return {
    color: FORMULA_INK,
    caretColor: FORMULA_INK,
    backgroundColor: "var(--sheet-cell, white)",
    fontFamily: FORMULA_FONT,
  };
}

function FormulaSuggestMenu({
  draft,
  hi,
  hidden,
  onHover,
  onPick,
  onClose,
}: {
  draft: string;
  hi: number;
  hidden?: boolean;
  onHover: (index: number) => void;
  onPick: (insert: string) => void;
  onClose?: () => void;
}) {
  const query = sheetFormulaNameQuery(draft);
  const items = sheetFormulaSuggestions(draft);
  const listRef = useRef<HTMLDivElement | null>(null);
  const [box, setBox] = useState<{ top: number; left: number } | null>(null);
  const index = hi >= 0 && hi < items.length ? hi : 0;
  const current = items[index];
  const menuClosed = query == null || Boolean(hidden);
  if (menuClosed && box) setBox(null);
  useLayoutEffect(() => {
    if (menuClosed) return;
    const place = () => {
      const area = document.querySelector("textarea[data-edit-cell]");
      if (!(area instanceof HTMLElement)) {
        setBox(null);
        return;
      }
      const rect = area.getBoundingClientRect();
      setBox({ top: rect.bottom + 2, left: rect.left });
    };
    place();
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    return () => {
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
    };
  }, [draft, menuClosed]);
  useEffect(() => {
    const row = listRef.current?.querySelector(
      `[data-suggest-index="${index}"]`,
    );
    if (row instanceof HTMLElement) row.scrollIntoView({ block: "nearest" });
  }, [index, draft]);
  if (query == null || hidden || !box || typeof document === "undefined") return null;
  return createPortal(
    <div
      role="listbox"
      aria-label="Functions"
      className="fixed z-[80] flex max-h-72 w-72 flex-col overflow-hidden rounded-md border border-zinc-200 bg-white shadow-md"
      style={{ top: box.top, left: box.left, fontFamily: FORMULA_FONT }}
      onMouseDown={(e) => e.preventDefault()}
    >
      <div className="flex items-start gap-2 border-b border-zinc-200 bg-zinc-50 px-2 py-1.5">
        <div className="min-w-0 flex-1">
          <div className="text-[11px] font-semibold text-[#1e3a8a]">
            {current?.name || "No matching function"}
          </div>
          <p className="h-8 overflow-hidden font-sans text-[10px] leading-4 text-zinc-600">
            {current?.hint || "Keep typing, or try SUM, IF, or VLOOKUP."}
          </p>
        </div>
        <button
          type="button"
          title="Close"
          aria-label="Close suggestions"
          className="shrink-0 text-[14px] leading-none text-zinc-400 hover:text-zinc-700"
          onMouseDown={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onClose?.();
          }}
        >
          ×
        </button>
      </div>
      <div
        ref={listRef}
        className="min-h-0 flex-1 overflow-y-auto py-0.5 [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden"
      >
        {items.map((item, i) => (
          <button
            key={item.name}
            type="button"
            role="option"
            data-suggest-index={i}
            aria-selected={i === index}
            className={`flex w-full px-2 py-1 text-left text-[11px] font-semibold ${
              i === index
                ? "bg-zinc-100 text-[#1e3a8a]"
                : "text-zinc-700 hover:bg-zinc-50"
            }`}
            onMouseEnter={() => onHover(i)}
            onMouseDown={(e) => {
              e.preventDefault();
              onPick(item.insert);
            }}
          >
            {item.name}
          </button>
        ))}
      </div>
      <div className="border-t border-zinc-200 px-2 py-1 text-[10px] text-zinc-500">
        Tab to accept. ↑↓ to navigate
      </div>
    </div>,
    document.body,
  );
}

function isPadCell(rowId: string, fieldId: string): boolean {
  return parseSheetPadCol(fieldId) != null || parseSheetPadRow(rowId) != null;
}

/** Pick keys are `rowId:fieldId`; pad row ids already contain a colon. */
function parseSheetPickKey(
  key: string,
): { rowId: string; fieldId: string } | null {
  const pad = key.match(/^(__padrow:\d+):(.*)$/);
  if (pad) return { rowId: pad[1]!, fieldId: pad[2]! };
  const i = key.indexOf(":");
  if (i <= 0) return null;
  return { rowId: key.slice(0, i), fieldId: key.slice(i + 1) };
}

function readSheetCellHost(
  el: EventTarget | null,
): { rowId: string; fieldId: string } | null {
  if (!(el instanceof Element)) return null;
  const host = el.closest("[data-sheet-cell]");
  if (!host) return null;
  const rowId = host.getAttribute("data-sheet-row");
  const fieldId = host.getAttribute("data-sheet-field");
  if (!rowId || !fieldId) return null;
  return { rowId, fieldId };
}

function sheetCellFromPoint(
  x: number,
  y: number,
): { rowId: string; fieldId: string } | null {
  if (typeof document === "undefined") return null;
  const stack =
    typeof document.elementsFromPoint === "function"
      ? document.elementsFromPoint(x, y)
      : [document.elementFromPoint(x, y)];
  for (const node of stack) {
    const hit = readSheetCellHost(node);
    if (hit) return hit;
  }
  return null;
}

function SheetPadCell({
  rowId,
  fieldId,
  editing,
  draft,
  outlineStyle,
  inRange,
  onFocus,
  onStartEdit,
  onDraft,
  onCommit,
  onRangeSelect,
  onMenu,
  showFillHandle,
  onFillDrag,
  onFillColumn,
  onFormulaPointerDown,
  keepFormulaEdit,
  suggestions,
  suggestHi,
  suggestHidden,
  onSuggestHover,
  onSuggestPick,
  onSuggestClose,
  onFormulaKey,
}: {
  rowId: string;
  fieldId: string;
  active: boolean;
  inRange?: boolean;
  editing: boolean;
  draft: string;
  outlineStyle?: CSSProperties;
  onFocus: () => void;
  onStartEdit: (opts?: { selectAll?: boolean; wordAtX?: number }) => void;
  onDraft: (value: string) => void;
  onCommit: (value: string) => void;
  onRangeSelect?: (e: {
    shiftKey: boolean;
    ctrlKey?: boolean;
    metaKey?: boolean;
    button?: number;
  }) => void;
  onMenu?: (e: {
    clientX: number;
    clientY: number;
    preventDefault: () => void;
    stopPropagation: () => void;
  }) => void;
  showFillHandle?: boolean;
  onFillDrag?: (e: ReactPointerEvent) => void;
  onFillColumn?: () => void;
  onFormulaPointerDown?: (e: ReactPointerEvent) => boolean;
  keepFormulaEdit?: () => boolean;
  suggestions?: boolean;
  suggestHi?: number;
  suggestHidden?: boolean;
  onSuggestHover?: (index: number) => void;
  onSuggestPick?: (insert: string) => void;
  onSuggestClose?: () => void;
  onFormulaKey?: (
    e: React.KeyboardEvent<HTMLTextAreaElement>,
    draft: string,
  ) => void;
}) {
  return (
    <td
      data-sheet-cell=""
      data-sheet-row={rowId}
      data-sheet-field={fieldId}
      onPointerDown={(e) => {
        if (onFormulaPointerDown?.(e)) return;
        if (editing) return;
        if (e.button !== 0) return;
        if (e.shiftKey || e.ctrlKey || e.metaKey) e.preventDefault();
        onRangeSelect?.(e);
      }}
      onContextMenu={(e) => onMenu?.(e)}
      onClick={(e) => {
        e.stopPropagation();
        if (e.detail >= 3) {
          e.preventDefault();
          onStartEdit({ selectAll: true });
          return;
        }
        if (editing) return;
        if (keepFormulaEdit?.()) return;
        onFocus();
      }}
      onDoubleClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onStartEdit({ wordAtX: e.clientX });
      }}
      title={undefined}
      style={outlineStyle}
      className={`px-1 py-0.5 align-middle ${
        editing || showFillHandle
          ? "relative isolate overflow-visible z-[18]"
          : "relative z-0 overflow-hidden"
      } ${inRange ? "" : "bg-[var(--sheet-cell,white)]"}`}
    >
      <div
        className={`relative flex min-h-[22px] min-w-0 items-center ${
          editing ? "overflow-hidden" : "overflow-hidden"
        }`}
      >
        {editing ? (
          <textarea
            data-edit-cell={`${rowId}:${fieldId}`}
            tabIndex={0}
            onPointerDown={(e) => e.stopPropagation()}
            rows={Math.max(1, draft.split("\n").length)}
            value={draft}
            onChange={(e) => onDraft(e.target.value)}
            onBlur={() => onCommit(draft)}
            onMouseDown={(e) => {
              if (e.detail >= 3) e.preventDefault();
            }}
            onMouseUp={(e) => {
              if (e.detail >= 2) {
                e.preventDefault();
                applyInputClickSelect(e.currentTarget, e);
              }
            }}
            onClick={(e) => {
              if (e.detail >= 2) {
                e.preventDefault();
                applyInputClickSelect(e.currentTarget, e);
              }
            }}
            onKeyDown={(e) => {
              onFormulaKey?.(e, draft);
              if (e.defaultPrevented) return;
              if (e.key === "Enter" && e.altKey) {
                e.preventDefault();
                e.stopPropagation();
                insertEditorNewline(e.currentTarget, onDraft);
                return;
              }
              if (e.key === "Escape") {
                e.preventDefault();
                onCommit("");
                e.currentTarget.blur();
              }
            }}
            style={formulaEditStyle(draft)}
            className={`no-scrollbar relative z-[1] w-full min-w-0 resize-none overflow-hidden select-text px-1 py-px outline-none ${
              isSheetFormulaDraft(draft)
                ? FORMULA_FACE
                : "bg-transparent text-[11px] leading-snug text-zinc-800"
            }`}
          />
        ) : (
          <span className="min-h-[22px] w-full min-w-0" />
        )}
      </div>
      {editing && suggestions && onSuggestPick && onSuggestHover ? (
        <FormulaSuggestMenu
          draft={draft}
          hi={suggestHi ?? 0}
          hidden={suggestHidden}
          onHover={onSuggestHover}
          onPick={onSuggestPick}
          onClose={onSuggestClose}
        />
      ) : null}
      {showFillHandle && !editing ? (
        <SheetFillHandle
          onPointerDown={onFillDrag}
          onFillColumn={onFillColumn}
        />
      ) : null}
    </td>
  );
}

function SheetFillHandle({
  onPointerDown,
  onFillColumn,
}: {
  onPointerDown?: (e: ReactPointerEvent) => void;
  onFillColumn?: () => void;
}) {
  return (
    <button
      type="button"
      aria-label="Fill cells"
      title="Drag to fill. Double-click to fill this formula down the column."
      onDoubleClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onFillColumn?.();
      }}
      onPointerDown={(e) => {
        e.preventDefault();
        e.stopPropagation();
        if (e.detail > 1) {
          onFillColumn?.();
          return;
        }
        onPointerDown?.(e);
      }}
      className="absolute right-0 bottom-0 z-[80] flex size-4 translate-x-1/2 translate-y-1/2 cursor-crosshair items-center justify-center bg-transparent p-0"
    >
      <span
        aria-hidden
        className="size-2 rounded-full border-[1.5px] border-white shadow-[0_1px_2px_rgba(24,24,27,0.35)]"
        style={{ background: "var(--accent)" }}
      />
    </button>
  );
}

function charsToColWidth(
  chars: number,
  minW = COL_W_MIN,
  fontSize = SHEET_FONT_SIZE_DEFAULT,
): number {
  // ~8px/char at the default 11px face + padding for the resize handle.
  const pxPer = 8 * (fontSize / SHEET_FONT_SIZE_DEFAULT);
  const px = Math.ceil(chars * pxPer + 28);
  return Math.min(COL_W_MAX, Math.max(minW, px));
}

function longestLineChars(text: string): number {
  if (!text) return 0;
  let max = 0;
  for (const line of text.split(/\r\n|\n|\r/)) {
    if (line.length > max) max = line.length;
  }
  return max;
}

/** Fit to the longest unwrapped line (header + cells). */
function autoFitSheetColumnWidth(
  field: SheetOutputField,
  header: string,
  rows: SheetPreviewRow[],
  session: SheetSession,
  sampleLimit: number | null = WIDTH_FIT_SAMPLE,
): number {
  let maxPx = charsToColWidth(Math.max(header.length, 4));
  const sample =
    sampleLimit != null && rows.length > sampleLimit
      ? rows.slice(0, sampleLimit)
      : rows;
  for (const row of sample) {
    const v = formatSheetCellDisplay(
      resolveSheetCellValue(
        field,
        row,
        session.manualValues,
        session.aiSuggestions,
        session,
      ),
      field,
    );
    const fontSize =
      resolveSheetCellStyle(session, row.id, field.id)?.fontSize ??
      session.fieldStyles?.[field.id]?.fontSize ??
      SHEET_FONT_SIZE_DEFAULT;
    const px = charsToColWidth(longestLineChars(v) + 2, COL_W_MIN, fontSize);
    if (px > maxPx) maxPx = px;
    if (maxPx >= COL_W_MAX) return COL_W_MAX;
  }
  return maxPx;
}

/**
 * Default widths from field labels only (no row scan) — average header length,
 * bumped slightly so most columns fit without a post-load reflow.
 */
function applyStatusFieldDefaultWidth(
  next: Record<string, number>,
  fields: SheetOutputField[],
  statusFieldId?: string | null,
) {
  if (!statusFieldId) return;
  if (fields.some((f) => f.id === statusFieldId)) {
    next[statusFieldId] = STATUS_COL_W;
  }
}

function buildDefaultHeaderWidths(
  fields: SheetOutputField[],
  showStatus: boolean,
  statusFieldId?: string | null,
): Record<string, number> {
  const next: Record<string, number> = {};
  if (showStatus) next[STATUS_COL_KEY] = STATUS_COL_W;
  // Per-field only — do not use a sheet-wide average (add/delete would
  // resize neighbors the user never touched).
  for (const f of fields) {
    next[f.id] = charsToColWidth(
      Math.max(fieldHeaderLabel(f).length, 18),
      COL_W_DEFAULT,
    );
  }
  applyStatusFieldDefaultWidth(next, fields, statusFieldId);
  return next;
}

function buildContentFitWidths(
  fields: SheetOutputField[],
  rows: SheetPreviewRow[],
  session: SheetSession,
  showStatus: boolean,
): Record<string, number> {
  const next: Record<string, number> = {};
  if (showStatus) next[STATUS_COL_KEY] = STATUS_COL_W;
  for (const f of fields) {
    next[f.id] = autoFitSheetColumnWidth(
      f,
      fieldHeaderLabel(f),
      rows,
      session,
    );
  }
  return next;
}

function buildWideEqualWidths(
  fields: SheetOutputField[],
  showStatus: boolean,
): Record<string, number> {
  const next: Record<string, number> = {};
  if (showStatus) next[STATUS_COL_KEY] = STATUS_COL_W;
  for (const f of fields) next[f.id] = COL_W_WIDE_EQUAL;
  return next;
}

type AiBusy = { fieldId: string; mode: "suggest" | "fuse" } | null;

function formulaColumnIds(
  session: SheetSession,
  ordered: SheetOutputField[],
  showStatus: boolean,
  padCols: number,
): string[] {
  return [
    ...(showStatus ? [STATUS_COL_KEY] : []),
    ...ordered.map((field) => field.id),
    ...Array.from({ length: padCols }, (_, i) => sheetPadColId(i)),
  ];
}

function sheetFormulaGrid(
  session: SheetSession,
  key: string,
  name: string,
  rowIds: string[],
  rowsById: Map<string, SheetPreviewRow>,
  ordered: SheetOutputField[],
  showStatus: boolean,
  matchRole: ReturnType<typeof activeSheetMatchRole>,
  unavailable: boolean,
  padCols: number,
  dataRows?: number,
  dataCols?: number,
): SheetFormulaGrid {
  const colIds = formulaColumnIds(session, ordered, showStatus, padCols);
  const fieldById = new Map(ordered.map((field) => [field.id, field]));
  return {
    key,
    name,
    unavailable,
    rowIds,
    colIds,
    ...(dataRows != null ? { dataRows } : {}),
    ...(dataCols != null ? { dataCols } : {}),
    formulaAt(rowId, colId) {
      return sheetArithmeticFormulaText(
        session,
        session.manualValues?.[rowId]?.[colId],
      );
    },
    valueAt(rowId, colId) {
      if (isSheetTitleRow(rowId)) {
        if (colId === STATUS_COL_KEY) return "Status";
        const field = fieldById.get(colId);
        return field ? fieldHeaderLabel(field) : null;
      }
      if (parseSheetPadRow(rowId) != null || parseSheetPadCol(colId) != null) {
        return null;
      }
      const row = rowsById.get(rowId);
      if (!row) return null;
      if (colId === STATUS_COL_KEY) return sheetRowStatusLabel(row, matchRole);
      const field = fieldById.get(colId);
      if (!field) return null;
      return resolveSheetCellValue(
        field,
        row,
        session.manualValues,
        session.aiSuggestions,
        session,
      );
    },
  };
}

function loadedRowsForFormulaSheet(
  projectId: string,
  session: SheetSession,
): { rows: SheetPreviewRow[]; unavailable: boolean } {
  if (!session.sources.length) {
    return {
      unavailable: false,
      rows: (session.workbookRowIds || []).map((id) => ({
        id,
        matchStatus: "single" as const,
        sourceProps: {},
        geometry: null,
      })),
    };
  }
  const cached = getSheetRowsCache(sheetRowsCacheKey(projectId, session));
  if (cached) return { rows: cached, unavailable: false };
  return { rows: [], unavailable: true };
}

export function SheetValuesEditor({
  session,
  onChange,
  projectId,
  geojsonHints,
  onRowsReady,
  onToast,
  selectedFieldIds: selectedFieldIdsProp,
  onSelectField,
  onSelectFields,
  cleanColumnTriggerId,
  mergeColumnsTriggerId,
  onChromeChange,
  onRibbonLive,
  onFocusRowOnMap,
  focusedMapRowId,
  onClearRowMapFocus,
  mapSelectRowId = null,
  mapSelectToken = 0,
  findRequestToken = 0,
  findReplaceRequestToken = 0,
  compactMapSplit = false,
  columnFillBusy = false,
  locateBusy = false,
  locateFieldIds = EMPTY_LOCATE_FIELD_IDS,
  locateProgress = null,
  readOnly = false,
  onWriteAttempt,
  pinnedFieldIds = EMPTY_PINNED_FIELD_IDS,
  onPinnedFieldIdsChange,
  zoomPct = SHEET_SHEET_ZOOM_DEFAULT,
  onZoomChange,
  onOpenColumnFilter,
  viewportKey = "",
  workbookTabId = "",
  rowStreaming = false,
  rowStream = 0,
}: Props) {
  const initialCached =
    projectId && session.sources.length
      ? getSheetRowsCache(sheetRowsCacheKey(projectId, session))
      : null;
  const sessionRef = useRef(session);
  const onChangeRef = useRef(onChange);
  useEffect(() => {
    sessionRef.current = session;
    onChangeRef.current = onChange;
  }, [session, onChange]);
  /** True after this typing burst has one history entry. Further keystrokes replace it. */
  const typedCheckpointRef = useRef(false);
  /** Set while Ctrl+Z closes the editor, so blur does not write the edit back. */
  const skipBlurCommitRef = useRef(false);
  /** Text in the open editor. Keystrokes stay here until the edit finishes. */
  const editTextRef = useRef<string | null>(null);
  const [editText, setEditText] = useState<string | null>(null);
  const [formulaBoxes, setFormulaBoxes] = useState<
    Array<{ left: number; top: number; width: number; height: number; color: string }>
  >([]);
  function rememberEditText(text: string) {
    editTextRef.current = text;
    setEditText(text);
  }
  function clearEditText() {
    editTextRef.current = null;
    setEditText(null);
  }
  function emitChange(
    next: SheetSession,
    opts?: { history?: boolean | "coalesce" },
  ) {
    sessionRef.current = next;
    // The commit that ends a burst replaces that burst's entry. A second
    // push is the same sheet, so the first Ctrl+Z looks like it did nothing.
    if (opts?.history !== false && typedCheckpointRef.current) {
      typedCheckpointRef.current = false;
      onChangeRef.current(next, { history: "coalesce" });
      return;
    }
    onChangeRef.current(next, opts);
  }
  function closeTypedCheckpoint() {
    typedCheckpointRef.current = false;
  }
  function emitTypedCellChange(next: SheetSession) {
    sessionRef.current = next;
    if (!typedCheckpointRef.current) {
      typedCheckpointRef.current = true;
      onChangeRef.current(next);
      return;
    }
    onChangeRef.current(next, { history: "coalesce" });
  }
  function committedCellText(): string {
    const ed = editingCellRef.current;
    if (!ed || isPadCell(ed.rowId, ed.fieldId)) return "";
    if (isSheetTitleRow(ed.rowId)) {
      const field = sessionRef.current.outputFields.find(
        (item) => item.id === ed.fieldId,
      );
      return field ? fieldHeaderLabel(field) : "";
    }
    const raw = sessionRef.current.manualValues?.[ed.rowId]?.[ed.fieldId];
    if (raw == null) return "";
    return typeof raw === "string" ? raw : String(raw);
  }
  /** Cell edit — type or double-click; Tab / Enter commit and move. */
  const [editingCell, setEditingCell] = useState<{
    rowId: string;
    fieldId: string;
    selectAll?: boolean;
    wordAtX?: number;
  } | null>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (sheetKeepAliveIsParked()) return;
      if (!e.isTrusted) return;
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return;
      if (e.key !== "z" && e.key !== "Z") return;
      const target = e.target;
      if (!(target instanceof HTMLElement)) return;
      if (!target.closest("[data-edit-cell]")) return;
      const host = target.closest("[data-sheet-cell]");
      const rowId = host?.getAttribute("data-sheet-row") || "";
      const fieldId = host?.getAttribute("data-sheet-field") || "";
      const padPending =
        (parseSheetPadRow(rowId) != null ||
          parseSheetPadCol(fieldId) != null) &&
        padDraftRef.current.trim() !== "";
      // The cell editor is a controlled textarea, so the browser's first
      // Ctrl+Z undoes a programmatic value write and the sheet does not change.
      e.preventDefault();
      e.stopPropagation();
      const revertBurst = typedCheckpointRef.current;
      const draftDirty =
        editTextRef.current != null &&
        editTextRef.current !== committedCellText();
      typedCheckpointRef.current = false;
      skipBlurCommitRef.current = true;
      clearEditText();
      setEditingCell(null);
      window.setTimeout(() => {
        skipBlurCommitRef.current = false;
        // An uncommitted draft is not on the history stack. Closing the
        // editor discards it; the previous sheet edit stays put.
        if ((padPending || draftDirty) && !revertBurst) return;
        window.dispatchEvent(
          new KeyboardEvent("keydown", {
            key: "z",
            ctrlKey: true,
            bubbles: true,
            cancelable: true,
          }),
        );
      }, 0);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);
  function persistSheetView(patch: Partial<
    NonNullable<SheetSession["sheetView"]>
  >) {
    emitChange(
      updateSheetView(sessionRef.current, patch),
      readOnly ? { history: false } : undefined,
    );
  }
  function persistColumnWidths(next: Record<string, number>) {
    persistSheetView({ columnWidths: next });
  }
  function persistFrozenThrough(next: number) {
    persistSheetView({ frozenThrough: Math.max(0, Math.floor(next)) });
  }
  const sheetView = session.sheetView;
  const columnFilters = sheetView?.columnFilters ?? EMPTY_SHEET_FILTERS;
  const sortFieldId = sheetView?.sortFieldId ?? null;
  const sortDir = sheetView?.sortDir === "desc" ? "desc" : "asc";
  const hiddenFieldIds = sheetView?.hiddenFieldIds ?? EMPTY_HIDDEN_FIELD_IDS;
  const columnWidths = sheetView?.columnWidths ?? EMPTY_COLUMN_WIDTHS;
  const columnWidthMode: SheetColumnWidthMode =
    sheetView?.columnWidthMode === "content" ||
    sheetView?.columnWidthMode === "wide"
      ? sheetView.columnWidthMode
      : "header";
  const [rows, setRows] = useState<SheetPreviewRow[]>(
    () => initialCached ?? [],
  );
  const rowsRef = useRef(rows);
  useEffect(() => {
    rowsRef.current = rows;
  }, [rows]);
  const [rowsComplete, setRowsComplete] = useState(
    () => !session.sources.length,
  );
  const [previewTotal, setPreviewTotal] = useState<number | null>(null);
  const onRowsReadyRef = useRef(onRowsReady);
  const rowsReadyTimerRef = useRef(0);
  useEffect(() => {
    onRowsReadyRef.current = onRowsReady;
  }, [onRowsReady]);
  useEffect(() => {
    return () => window.clearTimeout(rowsReadyTimerRef.current);
  }, []);
  /** Parent row snapshot — never from render or a setState updater. */
  function scheduleRowsReady(next: SheetPreviewRow[]) {
    window.clearTimeout(rowsReadyTimerRef.current);
    rowsReadyTimerRef.current = window.setTimeout(() => {
      onRowsReadyRef.current?.(next);
    }, 0);
  }
  const [loadState, setLoadState] = useState<
    "idle" | "loading" | "ready" | "error"
  >(() => {
    if (!projectId || !session.sources.length) return "idle";
    return initialCached ? "ready" : "loading";
  });
  const [error, setError] = useState<string | null>(null);
  const [aiBusy, setAiBusy] = useState<AiBusy>(null);
  const [localSelectedIds, setLocalSelectedIds] = useState<string[]>(() => {
    const saved = viewportKey
      ? readSheetViewport(viewportKey)
      : undefined;
    return saved?.selectedFieldIds ? [...saved.selectedFieldIds] : [];
  });
  const localAnchor = useRef<string | null>(
    viewportKey
      ? readSheetViewport(viewportKey)?.selectedFieldIds?.[0] ?? null
      : null,
  );
  /** Ids painted on the last column click, before React commits them. */
  const hotSelectionRef = useRef<string[] | null>(null);
  const colHotGenRef = useRef(0);
  const cellSelectGenRef = useRef(0);
  const cellSelectTimersRef = useRef<number[]>([]);
  const cellHotRef = useRef<{ rowId: string; fieldId: string } | null>(null);
  const onRibbonLiveRef = useRef(onRibbonLive);
  const colHotCommitGenRef = useRef(0);
  const colSelectTimersRef = useRef<number[]>([]);
  const [visibleCount, setVisibleCount] = useState(() => {
    if (sheetTabLoadAll(workbookTabId)) return Number.MAX_SAFE_INTEGER;
    const saved = viewportKey
      ? readSheetViewport(viewportKey)
      : undefined;
    if (saved?.loadAll) return Number.MAX_SAFE_INTEGER;
    return (
      saved?.visibleCount ??
      sheetAdaptiveRowPage(session.outputFields?.length ?? 0)
    );
  });
  const [loadAll, setLoadAll] = useState(
    () =>
      sheetTabLoadAll(workbookTabId) ||
      Boolean(
        viewportKey ? readSheetViewport(viewportKey)?.loadAll : false,
      ),
  );
  // Adaptive page: columns are always fully rendered, so fewer rows load up
  // front when the sheet is wide. Scroll / Load More to see the rest; filter,
  // sort, new columns, and formulas still act on the whole dataset.
  const adaptiveRowPage = sheetAdaptiveRowPage(session.outputFields?.length ?? 0);
  const [viewBusy, setViewBusy] = useState(false);
  const [headerFilter, setHeaderFilter] = useState<{
    fieldId: string;
    x: number;
    y: number;
  } | null>(null);
  const headerFilterField = headerFilter
    ? (session.outputFields.find((f) => f.id === headerFilter.fieldId) ?? null)
    : null;
  const headerFilterCanDelete = Boolean(
    headerFilterField &&
      !sheetOutputFieldIsProtected(headerFilterField, session),
  );
  const [colMovingId, setColMovingId] = useState<string | null>(null);
  const colMoveRef = useRef<{
    fromId: string;
    startX: number;
    startY: number;
    armed: boolean;
    beforeId: string | null;
    layout: { id: string; left: number; width: number; locked: boolean }[];
  } | null>(null);
  const colMovedRef = useRef(false);
  const skipLetterClickRef = useRef(false);
  const colSlotBarRef = useRef<HTMLDivElement | null>(null);
  const [colSlotMounted, setColSlotMounted] = useState(false);
  const colMoveHoldRef = useRef(0);
  const colMoveRafRef = useRef(0);
  const colMovePointerXRef = useRef(0);
  const [selectedRowIds, setSelectedRowIds] = useState<string[]>(() => {
    const saved = viewportKey
      ? readSheetViewport(viewportKey)
      : undefined;
    return saved?.selectedRowIds ? [...saved.selectedRowIds] : [];
  });
  const rowSelectAnchor = useRef<string | null>(
    viewportKey
      ? readSheetViewport(viewportKey)?.selectedRowIds?.[0] ?? null
      : null,
  );
  const selectedRowId = selectedRowIds[selectedRowIds.length - 1] ?? null;
  function setSelectedRowId(id: string | null) {
    setSelectedRowIds(id ? [id] : []);
    rowSelectAnchor.current = id;
  }
  /** Keyboard / click focus — purple fill only on this cell. */
  const [activeCell, setActiveCell] = useState<{
    rowId: string;
    fieldId: string;
  } | null>(() => {
    const saved = viewportKey
      ? readSheetViewport(viewportKey)
      : undefined;
    const cell = saved?.activeCell;
    return cell?.rowId && cell?.fieldId
      ? { rowId: cell.rowId, fieldId: cell.fieldId }
      : null;
  });
  const [padDraft, setPadDraft] = useState("");
  const padDraftRef = useRef("");
  const [suggestHi, setSuggestHi] = useState(0);
  const [suggestHidden, setSuggestHidden] = useState(false);
  const formulaPointingRef = useRef(false);
  /** The click that inserts a reference blurs the editor once. Don't commit that blur. */
  const suppressFormulaBlurRef = useRef(false);
  const formulaAnchorRef = useRef<{ rowId: string; fieldId: string } | null>(
    null,
  );
  const editingCellRef = useRef(editingCell);
  const padEditKeyRef = useRef<string | null>(null);
  /** Last cell-range copy, so paste can shift relative A1 refs. */
  const formulaCopyRef = useRef<{
    tsv: string;
    row: number;
    col: number;
  } | null>(null);
  const [cellRange, setCellRange] = useState<{
    a: { rowId: string; fieldId: string };
    b: { rowId: string; fieldId: string };
  } | null>(() => {
    const saved = viewportKey
      ? readSheetViewport(viewportKey)
      : undefined;
    const range = saved?.cellRange;
    if (!range?.a?.rowId || !range.a.fieldId || !range.b?.rowId || !range.b.fieldId) {
      return null;
    }
    return {
      a: { rowId: range.a.rowId, fieldId: range.a.fieldId },
      b: { rowId: range.b.rowId, fieldId: range.b.fieldId },
    };
  });
  /** Ctrl/Cmd-clicked cells (disjoint). Null means the highlight is cellRange. */
  const [pickedCells, setPickedCells] = useState<string[] | null>(() => {
    const saved = viewportKey
      ? readSheetViewport(viewportKey)
      : undefined;
    return saved?.pickedCells ? [...saved.pickedCells] : null;
  });
  const [sheetSelected, setSheetSelected] = useState(() =>
    Boolean(
      viewportKey
        ? readSheetViewport(viewportKey)?.sheetSelected
        : false,
    ),
  );
  const sheetSelectedRef = useRef(sheetSelected);
  /** First N body rows stay put (0 = none). */
  const frozenThrough =
    typeof sheetView?.frozenThrough === "number"
      ? sheetView.frozenThrough
      : !session.sources.length && session.join.kind === "none"
        ? 0
        : sheetShowsTitleRow(session)
          ? 1
          : 0;
  const headerRoleRowId = sheetHeaderRowId(session);
  const [linkUi, setLinkUi] = useState<DocsLinkUiState | null>(null);
  const [commentOpen, setCommentOpen] = useState<{
    rowId: string;
    fieldId: string;
    draft: string;
    x: number;
    y: number;
  } | null>(null);
  const [ctxMenu, setCtxMenu] = useState<{
    x: number;
    y: number;
    rowId: string;
    fieldId: string;
    target: "cell" | "column" | "row";
  } | null>(null);
  const selectDragRef = useRef<{
    a: { rowId: string; fieldId: string };
  } | null>(null);
  const fillColumnAtRef = useRef(0);
  const fillDragRef = useRef<{
    a: { rowId: string; fieldId: string };
    b: { rowId: string; fieldId: string };
  } | null>(null);
  const setCellRef = useRef<
    (
      rowId: string,
      fieldId: string,
      raw: string,
      opts?: { parse?: boolean },
    ) => void
  >(() => {});
  const revealSheetCellRef = useRef<(rowId: string, fieldId: string) => void>(
    () => {},
  );
  const selectCurrentColumnRef = useRef<() => void>(() => {});
  const selectCurrentRowRef = useRef<() => void>(() => {});
  const scrollRowIntoViewRef = useRef<(rowId: string) => void>(() => {});
  const applyAllColDomWidthsRef = useRef<
    (next: Record<string, number>) => void
  >(() => {});
  const [findSourceOpen, setFindSourceOpen] = useState<{
    rowId: string;
    fieldId: string;
  } | null>(null);
  const [findOpen, setFindOpen] = useState(false);
  const [geoPaneOpen, setGeoPaneOpen] = useState(false);
  const [geoDraft, setGeoDraft] = useState<SheetGeoDraft | null>(null);
  const [geoFlags, setGeoFlags] = useState<SheetGeoIssue[]>([]);
  const [findReplaceOpen, setFindReplaceOpen] = useState(false);
  const [findQuery, setFindQuery] = useState("");
  const [findReplace, setFindReplace] = useState("");
  const [findCaseSensitive, setFindCaseSensitive] = useState(false);
  const [findAcrossSheet, setFindAcrossSheet] = useState(false);
  const [findCursor, setFindCursor] = useState(0);
  const findInputRef = useRef<HTMLInputElement | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);

  function cancelPendingCellSelect() {
    for (const t of cellSelectTimersRef.current) window.clearTimeout(t);
    cellSelectTimersRef.current = [];
    cellSelectGenRef.current += 1;
  }

  function cancelPendingColumnHot() {
    for (const t of colSelectTimersRef.current) window.clearTimeout(t);
    colSelectTimersRef.current = [];
    colHotGenRef.current += 1;
    clearColumnHotPaint(rootRef.current);
    hotSelectionRef.current = null;
  }

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const restoreViewportUntilRef = useRef(0);
  const [scrollViewportW, setScrollViewportW] = useState(0);
  const [gridView, setGridView] = useState(() => {
    const saved = viewportKey
      ? readSheetViewport(viewportKey)
      : undefined;
    return {
      sx: saved?.sx ?? 0,
      sy: saved?.sy ?? 0,
      vw: 0,
      vh: 0,
    };
  });
  const [emptyColCount, setEmptyColCount] = useState(MIN_EMPTY_COLS);
  const [emptyRowCount, setEmptyRowCount] = useState(DEFAULT_EMPTY_ROWS);
  const sheetPadRef = useRef({ dataW: 0, dataRows: 0 });
  const rowRefs = useRef<Map<string, HTMLTableRowElement>>(new Map());
  const tableRef = useRef<HTMLTableElement | null>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (sheetKeepAliveIsParked()) return;
      if (e.isComposing || !e.isTrusted) return;
      const ed = editingCellRef.current;
      if (!ed) return;
      const target = e.target;
      if (target instanceof HTMLElement && target.closest("[data-edit-cell]")) {
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const printable = e.key.length === 1;
      const back = e.key === "Backspace";
      const del = e.key === "Delete";
      if (!printable && !back && !del) return;
      const key = `${ed.rowId}:${ed.fieldId}`;
      const el = tableRef.current?.querySelector(
        `[data-edit-cell="${CSS.escape(key)}"]`,
      );
      if (!(el instanceof HTMLTextAreaElement)) return;
      e.preventDefault();
      e.stopPropagation();
      const value = editTextRef.current ?? el.value;
      const start = el.selectionStart ?? value.length;
      const end = el.selectionEnd ?? start;
      let next = value;
      let caret = start;
      if (printable) {
        next = `${value.slice(0, start)}${e.key}${value.slice(end)}`;
        caret = start + 1;
      } else if (back) {
        if (start !== end) {
          next = `${value.slice(0, start)}${value.slice(end)}`;
          caret = start;
        } else if (start > 0) {
          next = `${value.slice(0, start - 1)}${value.slice(end)}`;
          caret = start - 1;
        }
      } else if (start !== end) {
        next = `${value.slice(0, start)}${value.slice(end)}`;
        caret = start;
      } else {
        next = `${value.slice(0, start)}${value.slice(end + 1)}`;
        caret = start;
      }
      formulaPointingRef.current = false;
      formulaAnchorRef.current = null;
      if (isPadCell(ed.rowId, ed.fieldId)) {
        padDraftRef.current = next;
        setPadDraft(next);
      }
      rememberEditText(next);
      window.requestAnimationFrame(() => {
        el.focus();
        el.setSelectionRange(caret, caret);
      });
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);
  const viewBusyTimers = useRef<{ paint: number; clear: number } | null>(null);
  const widthsLiveRef = useRef<Record<string, number>>({});
  /** New column id → width to copy from the insert-beside selection. */
  const inheritWidthRef = useRef<Record<string, number>>({});
  const followLinkTimerRef = useRef(0);
  useEffect(() => {
    return () => window.clearTimeout(followLinkTimerRef.current);
  }, []);
  useEffect(() => {
    const t = window.setTimeout(() => setColSlotMounted(true), 0);
    return () => window.clearTimeout(t);
  }, []);
  const resizeDrag = useRef<{
    key: string;
    startX: number;
    startW: number;
    lastW: number;
    restWidth: number;
    colEl: HTMLTableColElement | null;
    tableEl: HTMLTableElement | null;
    raf: number;
  } | null>(null);
  const resizeEdgeClickRef = useRef<{ key: string; at: number } | null>(null);

  function runWithViewBusy(action: () => void) {
    if (viewBusyTimers.current) {
      window.clearTimeout(viewBusyTimers.current.paint);
      window.clearTimeout(viewBusyTimers.current.clear);
      viewBusyTimers.current = null;
    }
    setViewBusy(true);
    // Defer the heavy update so the busy cue paints first.
    const paint = window.setTimeout(() => {
      action();
      // Clear after the next paint once the heavy commit finishes.
      const clear = window.setTimeout(() => {
        setViewBusy(false);
        viewBusyTimers.current = null;
      }, 80);
      viewBusyTimers.current = { paint, clear };
    }, 40);
    viewBusyTimers.current = { paint, clear: 0 };
  }

  useEffect(() => {
    return () => {
      if (!viewBusyTimers.current) return;
      window.clearTimeout(viewBusyTimers.current.paint);
      window.clearTimeout(viewBusyTimers.current.clear);
    };
  }, []);

  // Column and row bands the scroll listener uses so a pan does not rebuild
  // the grid until a new band is actually needed. Filled after the slots exist.
  const gridMetricsRef = useRef<{
    slots: GridColSlot[];
    rowCount: number;
    frozen: number;
    emptyRows: number;
    emptyOriginY: number;
  }>({
    slots: [],
    rowCount: 0,
    frozen: 0,
    emptyRows: 0,
    emptyOriginY: 0,
  });

  // Keep Load More / row count in the visible pane (table is wider than the pane).
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    let timer = 0;
    let raf = 0;
    let publishedSig = "";
    const publish = () => {
      if (workspaceSplitIsMoving() || resizeDrag.current) return;
      const z = (zoomPct || 100) / 100;
      const next = {
        sx: Math.max(0, el.scrollLeft / z),
        sy: Math.max(0, el.scrollTop / z),
        vw: el.clientWidth / z,
        vh: el.clientHeight / z,
      };
      // Native scroll moves the cells that are already mounted. Rebuild the
      // grid only when a new column or row band enters that band.
      const metrics = gridMetricsRef.current;
      const cols = windowGridColumns(
        metrics.slots,
        next.sx,
        next.vw,
        GRID_COL_OVERSCAN_PX,
      );
      const rows = windowGridRows({
        count: metrics.rowCount,
        rowH: BODY_ROW_H,
        originY: LETTER_RAIL_H,
        scrollTop: next.sy,
        viewHeight: next.vh,
        frozenCount: metrics.frozen,
      });
      const empty = windowGridRows({
        count: metrics.emptyRows,
        rowH: EMPTY_ROW_H,
        originY: metrics.emptyOriginY,
        scrollTop: next.sy,
        viewHeight: next.vh,
      });
      const signature = [
        cols
          .filter((col) => col.kind === "col")
          .map((col) => col.id)
          .join(","),
        rows.start,
        rows.end,
        empty.start,
        empty.end,
        Math.round(next.vw),
        Math.round(next.vh),
      ].join("|");
      if (signature === publishedSig) return;
      publishedSig = signature;
      if (viewportKey) {
        const saved = readSheetViewport(viewportKey);
        const restoring = Date.now() < restoreViewportUntilRef.current;
        const skipZero =
          restoring &&
          saved &&
          (saved.sx > 0 || saved.sy > 0) &&
          next.sx < 1 &&
          next.sy < 1;
        if (!skipZero) {
          writeSheetViewport(viewportKey, {
            sx: next.sx,
            sy: next.sy,
          });
        }
      }
      setScrollViewportW((cur) =>
        Math.abs(cur - next.vw) < 1 ? cur : next.vw,
      );
      setGridView(next);
    };
    const schedule = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(publish, workspaceSplitIsMoving() ? 48 : 0);
    };
    const onScroll = () => {
      if (raf) return;
      raf = window.requestAnimationFrame(() => {
        raf = 0;
        publish();
      });
    };
    const id = window.setTimeout(schedule, 0);
    const ro = new ResizeObserver(schedule);
    ro.observe(el);
    el.addEventListener("scroll", onScroll, { passive: true });
    const stopMotion = afterWorkspaceSplitMotion(publish);
    return () => {
      window.clearTimeout(id);
      window.clearTimeout(timer);
      if (raf) window.cancelAnimationFrame(raf);
      if (viewportKey) {
        const z = (zoomPct || 100) / 100;
        const sx = Math.max(0, el.scrollLeft / z);
        const sy = Math.max(0, el.scrollTop / z);
        const liveUnusable = sheetScrollLiveUnusable(el);
        if (!(liveUnusable && sx < 1 && sy < 1)) {
          writeSheetViewport(viewportKey, { sx, sy });
        }
      }
      el.removeEventListener("scroll", onScroll);
      stopMotion();
      ro.disconnect();
    };
  }, [compactMapSplit, zoomPct, viewportKey]);

  useLayoutEffect(() => {
    if (!viewportKey) return;
    const saved = readSheetViewport(viewportKey);
    if (!saved || (saved.sx <= 0 && saved.sy <= 0)) return;
    restoreViewportUntilRef.current = Date.now() + 700;
    const apply = () => {
      const el = scrollRef.current;
      if (!el) return;
      const z = (zoomPct || 100) / 100;
      el.scrollLeft = saved.sx * z;
      el.scrollTop = saved.sy * z;
    };
    apply();
    const raf = window.requestAnimationFrame(apply);
    const timers = [80, 280, 600].map((ms) => window.setTimeout(apply, ms));
    return () => {
      window.cancelAnimationFrame(raf);
      for (const t of timers) window.clearTimeout(t);
    };
  }, [viewportKey, zoomPct, visibleCount]);

  useLayoutEffect(() => {
    if (!viewportKey) return;
    const saved = readSheetViewport(viewportKey);
    const ids = saved?.selectedFieldIds || [];
    if (!ids.length) return;
    const restore = onSelectFields;
    const t = window.setTimeout(() => {
      restore?.(ids);
    }, 0);
    return () => window.clearTimeout(t);
    // Restore column letters after remount (parent list is not keyed per subsheet).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewportKey]);

  const visitFieldIds =
    selectedFieldIdsProp !== undefined ? selectedFieldIdsProp : localSelectedIds;
  useEffect(() => {
    if (!viewportKey) return;
    const snapshot = {
      activeCell: activeCell
        ? { rowId: activeCell.rowId, fieldId: activeCell.fieldId }
        : null,
      cellRange: cellRange
        ? {
            a: { rowId: cellRange.a.rowId, fieldId: cellRange.a.fieldId },
            b: { rowId: cellRange.b.rowId, fieldId: cellRange.b.fieldId },
          }
        : null,
      pickedCells: pickedCells ? [...pickedCells] : null,
      selectedRowIds: [...selectedRowIds],
      selectedFieldIds: [...visitFieldIds],
      sheetSelected,
    };
    const t = window.setTimeout(() => {
      writeSheetViewport(viewportKey, snapshot);
    }, 0);
    return () => {
      window.clearTimeout(t);
      writeSheetViewport(viewportKey, snapshot);
    };
  }, [
    viewportKey,
    activeCell,
    cellRange,
    pickedCells,
    selectedRowIds,
    visitFieldIds,
    sheetSelected,
  ]);

  // After entering edit mode, focus the cell input (select-all only when requested).
  useEffect(() => {
    if (!editingCell) return;
    const key = `${editingCell.rowId}:${editingCell.fieldId}`;
    const selectAll = Boolean(editingCell.selectAll);
    const id = window.setTimeout(() => {
      const el = tableRef.current?.querySelector(
        `[data-edit-cell="${CSS.escape(key)}"]`,
      ) as HTMLInputElement | HTMLTextAreaElement | null;
      if (!el) return;
      el.focus();
      if (selectAll) {
        el.select();
      } else if (editingCell.wordAtX != null) {
        const word = wordOffsetsAt(
          el.value,
          inputOffsetFromClientX(el, editingCell.wordAtX),
        );
        if (word) el.setSelectionRange(word.start, word.end);
        else el.setSelectionRange(el.value.length, el.value.length);
      } else {
        const n = el.value.length;
        el.setSelectionRange(n, n);
      }
    }, 0);
    return () => window.clearTimeout(id);
  }, [editingCell]);

  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const onSelectStart = (e: Event) => {
      const t = e.target;
      if (
        t instanceof HTMLElement &&
        t.closest("input, textarea, [contenteditable='true']")
      ) {
        return;
      }
      e.preventDefault();
    };
    el.addEventListener("selectstart", onSelectStart);
    return () => el.removeEventListener("selectstart", onSelectStart);
  }, []);

  const selectedFieldIds =
    selectedFieldIdsProp !== undefined ? selectedFieldIdsProp : localSelectedIds;
  const selectedFieldId =
    selectedFieldIds[selectedFieldIds.length - 1] ?? null;
  const selectedFieldSet = useMemo(
    () => new Set(selectedFieldIds),
    [selectedFieldIds],
  );

  useLayoutEffect(() => {
    if (colHotCommitGenRef.current !== colHotGenRef.current) return;
    clearColumnHotPaint(rootRef.current);
    hotSelectionRef.current = null;
  }, [selectedFieldIds]);

  useLayoutEffect(() => {
    const hot = cellHotRef.current;
    if (!hot || !activeCell) return;
    if (hot.rowId !== activeCell.rowId || hot.fieldId !== activeCell.fieldId) return;
    rootRef.current?.querySelector(":scope > style[data-sheet-cell-hot]")?.remove();
    cellHotRef.current = null;
  }, [activeCell]);

  function selectField(
    id: string | null,
    e?: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean },
  ) {
    if (onSelectField) {
      onSelectField(id, e);
      return;
    }
    // Uncontrolled fallback (same Ctrl / Shift semantics).
    if (!id) {
      setLocalSelectedIds([]);
      localAnchor.current = null;
      return;
    }
    const orderedIds = [
      ...(sheetSessionHasVirtualStatus(session) ? [STATUS_COL_KEY] : []),
      ...orderedSheetOutputFields(session).map((f) => f.id),
      ...Array.from({ length: emptyColCount }, (_, i) => sheetPadColId(i)),
    ];
    if (e?.shiftKey && localAnchor.current) {
      const a = orderedIds.indexOf(localAnchor.current);
      const b = orderedIds.indexOf(id);
      if (a >= 0 && b >= 0) {
        const lo = Math.min(a, b);
        const hi = Math.max(a, b);
        setLocalSelectedIds(orderedIds.slice(lo, hi + 1));
        return;
      }
    }
    if (e?.ctrlKey || e?.metaKey) {
      setLocalSelectedIds((prev) => {
        if (prev.includes(id)) return prev.filter((x) => x !== id);
        return [...prev, id];
      });
      localAnchor.current = id;
      return;
    }
    setLocalSelectedIds((prev) =>
      prev.length === 1 && prev[0] === id ? [] : [id],
    );
    localAnchor.current = id;
  }

  function selectFields(ids: string[]) {
    if (onSelectFields) {
      onSelectFields(ids);
      return;
    }
    if (onSelectField) {
      if (!ids.length) {
        onSelectField(null);
        return;
      }
      onSelectField(ids[0]!);
      if (ids.length > 1) {
        onSelectField(ids[ids.length - 1]!, {
          shiftKey: true,
          ctrlKey: false,
          metaKey: false,
        });
      }
      return;
    }
    setLocalSelectedIds(ids);
    localAnchor.current = ids[0] ?? null;
  }

  function selectEntireSheet() {
    cancelPendingColumnHot();
    const fieldIds = gridFields.map((f) => f.id);
    setEditingCell(null);
    setCtxMenu(null);
    setSelectedRowId(null);
    setCellRange(null);
    setPickedCells(null);
    selectFields([]);
    const first = fieldIds[0];
    const keepRow =
      activeCell &&
      (displayRows.some((r) => r.id === activeCell.rowId) ||
        parseSheetPadRow(activeCell.rowId) != null)
        ? activeCell.rowId
        : displayRows.find((r) => !isSheetTitleRow(r.id))?.id ||
          displayRows[0]?.id ||
          null;
    const keepField =
      activeCell &&
      (fieldIds.includes(activeCell.fieldId) ||
        parseSheetPadCol(activeCell.fieldId) != null)
        ? activeCell.fieldId
        : first || null;
    if (keepRow && keepField) {
      setActiveCell({ rowId: keepRow, fieldId: keepField });
    }
    setSheetSelected(true);
  }

  const sourceKey = session.sources
    .map((s) => `${s.key}:${s.projectLayerId}`)
    .join("|");
  const joinKey =
    session.join.kind === "match_analysis"
      ? `${session.join.matchedLayerId}|${session.join.onlyALayerId}|${session.join.onlyBLayerId}|${session.join.sourceALayerId || ""}|${session.join.sourceBLayerId || ""}|${session.join.geometrySourceKey || "A"}|${session.sheets?.find((s) => s.id === session.activeSheetId)?.matchRole || "all"}`
      : `${session.join.kind}:${session.join.kind !== "none" ? session.join.geometrySourceKey || "A" : "A"}`;
  const fieldsKey = session.outputFields.map((f) => f.id).join(",");
  const squareFeetKey = sheetGeometryMeasureKey(session);
  const workbookKey = (session.workbookRowIds || []).join(",");
  const fieldsLayoutKey = session.outputFields
    .map((f) => `${f.id}:${f.alias || f.name}`)
    .join(",");

  useEffect(() => {
    if (rowStreaming) return;
    if (!session.sources.length) {
      const next = buildSheetPreviewRows(session, {});
      const id = window.setTimeout(() => {
        setRows(next);
        scheduleRowsReady(next);
        setLoadState("ready");
        setRowsComplete(true);
        setError(null);
      }, 0);
      return () => window.clearTimeout(id);
    }
    if (!projectId) {
      const idle = window.setTimeout(() => {
      setRows([]);
      scheduleRowsReady([]);
      setLoadState("idle");
      setRowsComplete(false);
      }, 0);
      return () => window.clearTimeout(idle);
    }
    let cancelled = false;
    let cleanupLater: (() => void) | undefined;
    const id = window.setTimeout(() => {
      void (async () => {
        setPreviewTotal(null);
        const rowsKey = sheetRowsCacheKey(projectId, session);
        const cached = getSheetRowsCache(rowsKey);
        let painted = Boolean(cached?.length);
        if (cached?.length) {
          if (cancelled) return;
          const excluded = new Set(session.excludedRowIds || []);
          const next = excluded.size
            ? cached.filter((r) => !excluded.has(r.id))
            : cached;
          setRows(next);
          scheduleRowsReady(next);
          setLoadState("ready");
          setRowsComplete(false);
          setError(null);
        } else {
          const hinted = geojsonHints
            ? buildSheetPreviewRows(session, geojsonHints, {
                limit: ROW_PAGE,
              })
            : [];
          if (hinted.length) {
            setRows(hinted);
            scheduleRowsReady(hinted);
            setLoadState("ready");
            setRowsComplete(false);
            setError(null);
          } else {
            setLoadState("loading");
            setRowsComplete(false);
            setError(null);
          }
        }
        try {
          if (!cached?.length) {
            try {
              const firstBundle = await loadSheetAttributesPage(
                projectId,
                session,
                ROW_PAGE,
              );
              if (cancelled) return;
              const first = buildSheetPreviewRows(session, firstBundle, {
                limit: ROW_PAGE,
              });
              if (first.length) {
                painted = true;
                setRows(first);
                scheduleRowsReady(first);
                setLoadState("ready");
                setRowsComplete(false);
                setError(null);
              }
            } catch {
              // Full GeoJSON bundle still runs below.
            }
          }
          const bundle = await loadSheetGeojsonBundle(
            projectId,
            session,
            geojsonHints,
          );
          if (cancelled) return;
          setPreviewTotal(sheetPreviewTotal(bundle));
          if (
            cached &&
            !sheetMatchPreviewNeedsRebuild(session, cached, geojsonHints) &&
            sheetPreviewCacheCoversBundle(session, cached, bundle) &&
            !sheetPreviewCacheDropsShapes(session, cached, bundle)
          ) {
            const excluded = new Set(session.excludedRowIds || []);
            const next = excluded.size
              ? cached.filter((r) => !excluded.has(r.id))
              : cached;
            setRows(next);
            scheduleRowsReady(next);
            setLoadState("ready");
            setRowsComplete(true);
            setError(null);
            return;
          }
          const first = buildSheetPreviewRows(session, bundle, {
            limit: ROW_PAGE,
          });
          setRows(first);
          scheduleRowsReady(first);
          setLoadState("ready");
          const bundleRows = buildSheetPreviewRows(session, bundle, {
            limit: ROW_PAGE + 1,
          });
          if (bundleRows.length <= first.length) {
            setSheetRowsCache(rowsKey, first);
            setRowsComplete(true);
            return;
          }
          const later = window.setTimeout(() => {
            if (cancelled) return;
            const next = buildSheetPreviewRows(session, bundle);
            setSheetRowsCache(rowsKey, next);
            setRows(next);
            scheduleRowsReady(next);
            setRowsComplete(true);
          }, 0);
          cleanupLater = () => window.clearTimeout(later);
        } catch (err) {
          if (cancelled) return;
          if (painted) {
            setLoadState("ready");
            setRowsComplete(false);
            setError(null);
            return;
          }
          setRows([]);
          scheduleRowsReady([]);
          setLoadState("error");
          setRowsComplete(false);
          setError(
            err instanceof Error ? err.message : "Failed to load preview rows",
          );
        }
      })();
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(id);
      cleanupLater?.();
    };
    // Source-less sheets: do not reload on workbookKey — local edits already
    // wrote the session. Reloading here from a stale snapshot reverted cells.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId, sourceKey, joinKey, session.activeSheetId, squareFeetKey, rowStreaming]);

  useEffect(() => {
    if (!viewportKey) return;
    const all = loadAll || sheetTabLoadAll(workbookTabId);
    writeSheetViewport(viewportKey, {
      visibleCount: all ? Number.MAX_SAFE_INTEGER : visibleCount,
      loadAll: all,
    });
  }, [viewportKey, visibleCount, loadAll, workbookTabId]);

  useEffect(() => {
    const id = window.setTimeout(() => {
      const saved = viewportKey
        ? readSheetViewport(viewportKey)
        : undefined;
      const all =
        sheetTabLoadAll(workbookTabId) || Boolean(saved?.loadAll);
      setLoadAll(all);
      setVisibleCount(
        all ? Number.MAX_SAFE_INTEGER : saved?.visibleCount ?? adaptiveRowPage,
      );
      setHeaderFilter(null);
    }, 0);
    return () => window.clearTimeout(id);
  }, [
    sourceKey,
    joinKey,
    session.activeSheetId,
    viewportKey,
    workbookTabId,
    adaptiveRowPage,
  ]);

  useEffect(() => {
    if (!rowStreaming || !projectId) return;
    let cancelled = false;
    const id = window.setTimeout(() => {
      if (cancelled) return;
      const cached = getSheetRowsCache(sheetRowsCacheKey(projectId, session));
      if (!cached?.length) {
        setLoadState("loading");
        setRowsComplete(false);
        return;
      }
      setRows(cached);
      scheduleRowsReady(cached);
      setLoadState("ready");
      setRowsComplete(false);
      setError(null);
      setVisibleCount((current) => Math.max(current, cached.length));
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(id);
    };
    // The cache is the source of truth for this tick. Session identity changes
    // on parent renders and would repaint the same rows.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rowStreaming, rowStream, projectId]);

  useEffect(() => {
    if (!headerFilter) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target;
      if (t instanceof Element && t.closest("[data-filter-menu]")) return;
      setHeaderFilter(null);
    };
    const id = window.setTimeout(() => {
      window.addEventListener("mousedown", onDown);
    }, 0);
    return () => {
      window.clearTimeout(id);
      window.removeEventListener("mousedown", onDown);
    };
  }, [headerFilter]);

  const matchRole = activeSheetMatchRole(session);
  const showStatus = sheetSessionHasVirtualStatus(session);
  const hiddenSet = useMemo(() => new Set(hiddenFieldIds), [hiddenFieldIds]);
  const pinIds = useMemo(() => {
    const allowed = new Set(session.outputFields.map((f) => f.id));
    if (showStatus) allowed.add(STATUS_COL_KEY);
    const next = pinnedFieldIds.filter((id) => allowed.has(id));
    if (!next.includes(STATUS_COL_KEY)) return next;
    return [STATUS_COL_KEY, ...next.filter((id) => id !== STATUS_COL_KEY)];
  }, [pinnedFieldIds, session.outputFields, showStatus]);
  const pinSet = useMemo(() => new Set(pinIds), [pinIds]);
  const orderedFields = useMemo(() => {
    const schema = orderedSheetOutputFields(session);
    const fieldPins = pinIds.filter((id) => id !== STATUS_COL_KEY);
    if (!fieldPins.length) return schema;
    return [
      ...fieldPins.map((id) => schema.find((f) => f.id === id)!).filter(Boolean),
      ...schema.filter((f) => !pinSet.has(f.id)),
    ];
    // Coordinate-role ordering also reads primary/geometry ids.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    pinIds,
    pinSet,
    fieldsLayoutKey,
    session.primaryFieldId,
    session.geometryFieldId,
  ]);
  const gridFields = orderedFields.filter((f) => !hiddenSet.has(f.id));
  const statusLetterOffset = showStatus ? 1 : 0;
  function gridColLetter(fieldIndex: number): string {
    return sheetColumnLetter(statusLetterOffset + fieldIndex);
  }

  // Stable defaults from headers only — no row scan, no post-load width jump.
  const headerDefaultWidths = useMemo(
    () =>
      buildDefaultHeaderWidths(
        orderedFields,
        showStatus,
        session.statusFieldId,
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [fieldsLayoutKey, showStatus, session.statusFieldId],
  );

  // Keep resized widths across insert / delete. Drop keys for removed
  // fields; apply insert-beside inherit onto new ids only.
  useEffect(() => {
    const id = window.setTimeout(() => {
      const keep = new Set(orderedFields.map((f) => f.id));
      if (showStatus) keep.add(STATUS_COL_KEY);
      const inherit = inheritWidthRef.current;
      inheritWidthRef.current = {};
      const prev = sessionRef.current.sheetView?.columnWidths || {};
      const next: Record<string, number> = {};
      let changed = false;
      for (const [key, width] of Object.entries(prev)) {
        if (keep.has(key)) next[key] = width;
        else changed = true;
      }
      for (const [key, width] of Object.entries(inherit)) {
        if (!keep.has(key)) continue;
        if (next[key] !== width) {
          next[key] = width;
          changed = true;
        }
      }
      if (!changed) return;
      widthsLiveRef.current = { ...widthsLiveRef.current, ...next };
      persistSheetView({ columnWidths: next });
    }, 0);
    return () => window.clearTimeout(id);
    // orderedFields is keyed by fieldsLayoutKey
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fieldsLayoutKey, showStatus]);

  const activeRows = useMemo(() => {
    const excluded = new Set(session.excludedRowIds || []);
    if (!excluded.size) return rows;
    return rows.filter((r) => !excluded.has(r.id));
  }, [rows, session.excludedRowIds]);
  const activeRowsRef = useRef(activeRows);
  useEffect(() => {
    activeRowsRef.current = activeRows;
  }, [activeRows]);

  // Formula row numbers follow this order, not the sorted or filtered view,
  // so =B2 keeps meaning the same row after A–Z or a filter.
  const formulaColIds = formulaColumnIds(
    session,
    orderedFields,
    showStatus,
    emptyColCount,
  );
  const formulaBaseRows = sheetShowsTitleRow(session)
    ? [TITLE_PREVIEW_ROW, ...activeRows]
    : activeRows;
  const formulaRowIds = [
    ...formulaBaseRows.map((row) => row.id),
    ...Array.from({ length: emptyRowCount }, (_, i) => sheetPadRowId(i)),
  ];
  const activeSheetName =
    (session.sheets || []).find((sheet) => sheet.id === session.activeSheetId)
      ?.name ||
    session.title ||
    "Sheet";
  // Cross-sheet formulas (=OtherSheet!A1) read other sheets' rows from the
  // module-level cache, which the deps below do not track — so when any exist
  // we must rebuild every render to stay correct. This is rare; the common
  // single-sheet case takes the cached path.
  let hasCrossSheetRefs = false;
  for (const row of Object.values(session.manualValues || {})) {
    for (const value of Object.values(row || {})) {
      if (typeof value === "string" && value.includes("!")) {
        hasCrossSheetRefs = true;
        break;
      }
    }
    if (hasCrossSheetRefs) break;
  }
  // The engine is lazy and keeps an internal evaluation cache. Rebuilding it
  // every render threw that cache away, so every visible formula re-evaluated
  // on each render — including every drag frame and every pan band change.
  // Key it on the inputs that actually affect formula results; selection and
  // scroll state are intentionally excluded so panning/clicking reuse the
  // cached engine. formulaRowIds / formulaColIds / formulaGridsForSession all
  // derive from these same inputs.
  const memoizedFormulaEngine: SheetFormulaEngine = useMemo(
    () =>
      createSheetFormulaEngine({
        activeKey: session.activeSheetId || "active",
        grids: formulaGridsForSession(),
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- deps are the formula inputs, not the per-render derived arrays
    [
      session,
      activeRows,
      orderedFields,
      showStatus,
      matchRole,
      emptyColCount,
      emptyRowCount,
      projectId,
    ],
  );
  const formulaEngine: SheetFormulaEngine = hasCrossSheetRefs
    ? createSheetFormulaEngine({
        activeKey: session.activeSheetId || "active",
        grids: formulaGridsForSession(),
      })
    : memoizedFormulaEngine;

  function cellComparable(
    row: SheetPreviewRow,
    fieldId: string,
  ): string | number | boolean | null {
    if (fieldId === STATUS_COL_KEY) return sheetRowStatusLabel(row, matchRole);
    const scalar = formulaEngine.scalarAt(row.id, fieldId);
    if (scalar) return formulaResultValue(scalar);
    const field = orderedFields.find((item) => item.id === fieldId);
    if (!field) return null;
    return resolveSheetCellValue(
      field,
      row,
      session.manualValues,
      session.aiSuggestions,
      session,
    );
  }

  function cellDisplayForFilter(
    row: SheetPreviewRow,
    fieldId: string,
  ): string {
    if (fieldId === STATUS_COL_KEY) {
      return sheetRowStatusLabel(row, matchRole);
    }
    const field = orderedFields.find((f) => f.id === fieldId);
    if (!field) return "";
    const comparable = cellComparable(row, fieldId);
    const plain = formatSheetCellDisplay(comparable, field);
    const style = resolveSheetCellStyle(session, row.id, fieldId);
    return formatSheetShownNumber(
      comparable,
      style?.format,
      style?.decimals,
      plain,
    );
  }

  /** Column letter, or the column of the selected cell. Format does not clear this. */
  function columnActionFieldId(): string | null {
    if (selectedFieldId && parseSheetPadCol(selectedFieldId) == null) {
      return selectedFieldId;
    }
    const activeId = activeCell?.fieldId;
    if (
      activeId &&
      parseSheetPadCol(activeId) == null &&
      session.outputFields.some((field) => field.id === activeId)
    ) {
      return activeId;
    }
    return null;
  }
  const filterTargetFieldId =
    columnActionFieldId() || headerFilter?.fieldId || null;
  const columnFilter = filterForSheetField(columnFilters, filterTargetFieldId);

  function loadFilterUniqueValues(fieldId: string): string[] {
    const rows = activeRows.filter((row) =>
      columnFilters.every((filter) => {
        if (filter.fieldId === fieldId || !sheetColumnFilterIsActive(filter)) {
          return true;
        }
        return cellPassesColumnFilter(
          cellDisplayForFilter(row, filter.fieldId),
          filter,
        );
      }),
    );
    return collectSheetUniqueValues(
      rows.map((row) => cellDisplayForFilter(row, fieldId)),
    );
  }

  const sheetHasGeo = useMemo(() => {
    if (
      session.outputFields.some(
        (f) =>
          sheetIsCoordinateField(f, session) ||
          sheetFieldHasGeospatialRole(f, session),
      )
    ) {
      return true;
    }
    return activeRows.some(
      (row) => Boolean(sheetRowLatLon(session, row) || row.geometry),
    );
  }, [session, activeRows]);

  const displayRows = useMemo(() => {
    let list = activeRows;
    if (sheetStackedFiltersAreActive(columnFilters)) {
      list = list.filter((row) =>
        columnFilters.every(
          (filter) =>
            !sheetColumnFilterIsActive(filter) ||
            cellPassesColumnFilter(
              cellDisplayForFilter(row, filter.fieldId),
              filter,
            ),
        ),
      );
    }
    if (sortFieldId) {
      if (sortFieldId === STATUS_COL_KEY) {
        list = [...list].sort((a, b) => {
          const cmp = compareSheetCellValues(
            sheetRowStatusLabel(a, matchRole),
            sheetRowStatusLabel(b, matchRole),
          );
          return sortDir === "asc" ? cmp : -cmp;
        });
      } else {
        if (orderedFields.some((f) => f.id === sortFieldId)) {
          list = [...list].sort((a, b) => {
            const cmp = compareSheetCellValues(
              cellComparable(a, sortFieldId),
              cellComparable(b, sortFieldId),
            );
            return sortDir === "asc" ? cmp : -cmp;
          });
        }
      }
    } else if (list !== activeRows) {
      list = [...list];
    }
    return sheetShowsTitleRow(session)
      ? [TITLE_PREVIEW_ROW, ...list]
      : list;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    activeRows,
    sortFieldId,
    sortDir,
    columnFilters,
    orderedFields,
    session.manualValues,
    session.aiSuggestions,
    session.sources,
    session.join.kind,
    session.outputFields,
    matchRole,
  ]);
  function formulaGridsForSession(): SheetFormulaGrid[] {
    const activeKey = session.activeSheetId || "active";
    const rowsById = new Map(formulaBaseRows.map((row) => [row.id, row]));
    const grids: SheetFormulaGrid[] = [
      sheetFormulaGrid(
        session,
        activeKey,
        activeSheetName,
        formulaRowIds,
        rowsById,
        orderedFields,
        showStatus,
        matchRole,
        false,
        emptyColCount,
        formulaBaseRows.length,
        Math.max(0, formulaColIds.length - emptyColCount),
      ),
    ];
    let cross = false;
    for (const row of Object.values(session.manualValues || {})) {
      for (const value of Object.values(row || {})) {
        if (typeof value === "string" && value.includes("!")) cross = true;
      }
      if (cross) break;
    }
    if (!cross) return grids;
    for (const sheet of session.sheets || []) {
      if (sheet.id === session.activeSheetId) continue;
      const flat = sheetSessionForSheet(session, sheet.id);
      if (!flat) continue;
      const loaded = loadedRowsForFormulaSheet(projectId, flat);
      const body = loaded.rows;
      const withTitle = sheetShowsTitleRow(flat)
        ? [TITLE_PREVIEW_ROW, ...body]
        : body;
      const byId = new Map(withTitle.map((row) => [row.id, row]));
      const schema = orderedSheetOutputFields(flat);
      const pinIds = (flat.sheetView?.pinnedFieldIds || []).filter((id) =>
        schema.some((field) => field.id === id),
      );
      const ordered = pinIds.length
        ? [
            ...pinIds
              .map((id) => schema.find((field) => field.id === id))
              .filter((field): field is SheetOutputField => Boolean(field)),
            ...schema.filter((field) => !pinIds.includes(field.id)),
          ]
        : schema;
      grids.push(
        sheetFormulaGrid(
          flat,
          flat.activeSheetId || sheet.id,
          sheet.name,
          withTitle.map((row) => row.id),
          byId,
          ordered,
          sheetSessionHasVirtualStatus(flat),
          activeSheetMatchRole(flat),
          loaded.unavailable,
          0,
        ),
      );
    }
    return grids;
  }
  function formatFormulaScalar(
    scalar: SheetFormulaScalar,
    field?: SheetOutputField,
    format?: SheetDisplayFormat,
    decimals?: number | null,
  ): { text: string; numeric: boolean; error: boolean } {
    if (scalar.kind === "error") {
      return { text: scalar.value, numeric: false, error: true };
    }
    if (scalar.kind === "blank" || scalar.kind === "number") {
      const n = scalar.kind === "number" ? scalar.value : 0;
      const plain = formatSheetCellDisplay(n, field);
      return {
        text: formatSheetShownNumber(n, format, decimals, plain),
        numeric: true,
        error: false,
      };
    }
    if (scalar.kind === "bool") {
      return {
        text: formatSheetCellDisplay(scalar.value, field),
        numeric: false,
        error: false,
      };
    }
    return {
      text: formatSheetCellDisplay(scalar.value, field),
      numeric: false,
      error: false,
    };
  }
  function presentFormula(
    rowId: string,
    fieldId: string,
    field?: SheetOutputField,
  ): { text: string; numeric: boolean; error: boolean } | null {
    const scalar = formulaEngine.scalarAt(rowId, fieldId);
    if (!scalar) return null;
    const style = isSheetTitleRow(rowId)
      ? undefined
      : resolveSheetCellStyle(session, rowId, fieldId);
    return formatFormulaScalar(scalar, field, style?.format, style?.decimals);
  }

  // See `sheetCellViewCaches`. Returns the cached display for a cell, computing
  // it once per `session`. Callers still apply transient (editing / fill /
  // locate / find) state on top of this.
  function sheetCellView(
    field: SheetOutputField,
    row: SheetPreviewRow,
    isTitleRow: boolean,
  ): SheetCellView {
    let cache = sheetCellViewCaches.get(session);
    if (!cache) {
      cache = new Map<string, SheetCellView>();
      sheetCellViewCaches.set(session, cache);
    }
    // Square footage is measured after the column is already on screen.
    // The first paint is blank; the key has to change once that number arrives.
    let areaStamp = "";
    if (
      !isTitleRow &&
      (field.valueRule?.kind === "polygon_area" ||
        field.valueRule?.kind === "geometry_length")
    ) {
      const prop =
        field.valueRule.kind === "polygon_area"
          ? field.valueRule.unit === "m2"
            ? "__square_meters"
            : "__square_feet"
          : `__${field.valueRule.edge === "perimeter" ? "perimeter" : "length"}_${field.valueRule.unit === "m" ? "meters" : "feet"}`;
      for (const bag of Object.values(row.sourceProps)) {
        const raw = bag?.[prop];
        if (raw !== null && raw !== undefined && raw !== "") {
          areaStamp = "1";
          break;
        }
      }
    }
    const key = areaStamp
      ? `${row.id}\u0000${field.id}\u0000${areaStamp}`
      : `${row.id}\u0000${field.id}`;
    const hit = cache.get(key);
    if (hit) return hit;
    const value = isTitleRow
      ? fieldHeaderLabel(field)
      : resolveSheetCellValue(
          field,
          row,
          session.manualValues,
          session.aiSuggestions,
          session,
        );
    const isManual =
      session.manualValues?.[row.id]?.[field.id] !== undefined;
    const isSuggestion =
      !isManual &&
      session.aiSuggestions?.[row.id]?.[field.id] !== undefined;
    const empty = value === null || value === "";
    const presented = isTitleRow
      ? null
      : presentFormula(row.id, field.id, field);
    const cellStyle = resolveSheetCellStyle(session, row.id, field.id);
    const plainText = presented
      ? presented.text
      : formatSheetCellDisplay(value, field);
    const displayText =
      presented || isTitleRow
        ? plainText
        : formatSheetShownNumber(
            value,
            cellStyle?.format,
            cellStyle?.decimals,
            plainText,
          );
    const storedHref = resolveSheetCellHref(
      session,
      row.id,
      field.id,
      displayText,
    );
    const linkRuns = splitSheetCellLinkRuns(displayText, storedHref);
    const hasLinks = linkRuns.some((r) => r.kind === "link");
    const view: SheetCellView = {
      value,
      isManual,
      isSuggestion,
      empty,
      presented,
      displayText,
      cellStyle,
      storedHref,
      linkRuns,
      hasLinks,
    };
    cache.set(key, view);
    return view;
  }
  const editingFormulaText = !editingCell
    ? ""
    : isPadCell(editingCell.rowId, editingCell.fieldId)
      ? padDraft
      : editText != null
        ? editText
        : typeof session.manualValues?.[editingCell.rowId]?.[
              editingCell.fieldId
            ] === "string"
          ? session.manualValues[editingCell.rowId]![editingCell.fieldId]
          : "";
  const formulaOutlineRects = isSheetFormulaDraft(
    String(editingFormulaText || ""),
  )
    ? sheetFormulaOutlineRects(
        String(editingFormulaText),
        formulaRowIds,
        formulaColIds,
        activeSheetName,
      )
    : [];
  const formulaOutlineKey = formulaOutlineRects
    .map((rect) => `${rect.color}:${rect.rLo}:${rect.rHi}:${rect.cLo}:${rect.cHi}`)
    .join("|");
  useLayoutEffect(() => {
    const table = tableRef.current;
    if (!table || !formulaOutlineRects.length) {
      setFormulaBoxes((cur) => (cur.length ? [] : cur));
      return;
    }
    const zoom = Math.max(0.01, zoomPct / 100);
    const tableBox = table.getBoundingClientRect();
    const next: Array<{
      left: number;
      top: number;
      width: number;
      height: number;
      color: string;
    }> = [];
    for (const rect of formulaOutlineRects) {
      const rowA = formulaRowIds[rect.rLo];
      const rowB = formulaRowIds[rect.rHi];
      const colA = formulaColIds[rect.cLo];
      const colB = formulaColIds[rect.cHi];
      if (!rowA || !rowB || !colA || !colB) continue;
      if (
        parseSheetPadRow(rowA) != null ||
        parseSheetPadRow(rowB) != null ||
        parseSheetPadCol(colA) != null ||
        parseSheetPadCol(colB) != null
      ) {
        continue;
      }
      const a = table.querySelector(
        `[data-sheet-row="${CSS.escape(rowA)}"][data-sheet-field="${CSS.escape(colA)}"]`,
      );
      const b = table.querySelector(
        `[data-sheet-row="${CSS.escape(rowB)}"][data-sheet-field="${CSS.escape(colB)}"]`,
      );
      if (!(a instanceof HTMLElement) || !(b instanceof HTMLElement)) continue;
      const ar = a.getBoundingClientRect();
      const br = b.getBoundingClientRect();
      const left = (Math.min(ar.left, br.left) - tableBox.left) / zoom;
      const top = (Math.min(ar.top, br.top) - tableBox.top) / zoom;
      const width =
        (Math.max(ar.right, br.right) - Math.min(ar.left, br.left)) / zoom;
      const height =
        (Math.max(ar.bottom, br.bottom) - Math.min(ar.top, br.top)) / zoom;
      if (width < 1 || height < 1) continue;
      next.push({ left, top, width, height, color: rect.color });
    }
    setFormulaBoxes((cur) => {
      if (
        cur.length === next.length &&
        cur.every(
          (box, i) =>
            box.left === next[i]?.left &&
            box.top === next[i]?.top &&
            box.width === next[i]?.width &&
            box.height === next[i]?.height &&
            box.color === next[i]?.color,
        )
      ) {
        return cur;
      }
      return next;
    });
  }, [formulaOutlineKey, zoomPct, gridView.sy, gridView.sx, gridView.vh, gridView.vw]);
  function formulaCellAddress(rowId: string, fieldId: string): string | null {
    if (fieldId === STATUS_COL_KEY) return null;
    const r = formulaRowIds.indexOf(rowId);
    const c = formulaColIds.indexOf(fieldId);
    if (r < 0 || c < 0) return null;
    return `${sheetColumnLetter(c)}${r + 1}`;
  }
  function formulaRangeAddress(
    aRow: string,
    aField: string,
    bRow: string,
    bField: string,
  ): string | null {
    const a = formulaCellAddress(aRow, aField);
    const b = formulaCellAddress(bRow, bField);
    if (!a || !b) return null;
    if (a === b) return a;
    const r1 = formulaRowIds.indexOf(aRow);
    const c1 = formulaColIds.indexOf(aField);
    const r2 = formulaRowIds.indexOf(bRow);
    const c2 = formulaColIds.indexOf(bField);
    const start = `${sheetColumnLetter(Math.min(c1, c2))}${Math.min(r1, r2) + 1}`;
    const end = `${sheetColumnLetter(Math.max(c1, c2))}${Math.max(r1, r2) + 1}`;
    return start === end ? start : `${start}:${end}`;
  }
  function currentFormulaDraft(): string {
    const ed = editingCellRef.current;
    if (!ed) return "";
    if (isPadCell(ed.rowId, ed.fieldId)) return padDraftRef.current;
    if (editTextRef.current != null) return editTextRef.current;
    const raw = sessionRef.current.manualValues?.[ed.rowId]?.[ed.fieldId];
    return typeof raw === "string" ? raw : "";
  }
  function placeFormulaCaret() {
    window.requestAnimationFrame(() => {
      const ed = editingCellRef.current;
      if (!ed) return;
      const key = `${ed.rowId}:${ed.fieldId}`;
      const el = tableRef.current?.querySelector(
        `[data-edit-cell="${CSS.escape(key)}"]`,
      );
      if (!(el instanceof HTMLTextAreaElement)) return;
      el.focus();
      const n = el.value.length;
      el.setSelectionRange(n, n);
    });
  }
  function writeFormulaDraft(next: string) {
    const ed = editingCellRef.current;
    if (!ed) return;
    if (isPadCell(ed.rowId, ed.fieldId)) {
      setPadDraft(next);
      writeRef(padDraftRef, next);
      rememberEditText(next);
      return;
    }
    rememberEditText(next);
  }
  function applyFormulaSuggestion(insert: string) {
    const next = applySheetFormulaSuggestion(currentFormulaDraft(), insert);
    formulaPointingRef.current = false;
    formulaAnchorRef.current = null;
    setSuggestHi(0);
    setSuggestHidden(false);
    writeFormulaDraft(next);
  }
  function onFormulaEditKey(
    e: React.KeyboardEvent<HTMLTextAreaElement>,
    draft: string,
  ) {
    const items = sheetFormulaSuggestions(draft);
    if (!items.length || suggestHidden) return;
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      setSuggestHidden(true);
      return;
    }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      e.stopPropagation();
      const dir = e.key === "ArrowDown" ? 1 : -1;
      setSuggestHi((cur) => (cur + dir + items.length) % items.length);
      return;
    }
    if (e.key === "Tab" || (e.key === "Enter" && !e.altKey)) {
      e.preventDefault();
      e.stopPropagation();
      const pick = items[suggestHi] || items[0];
      if (pick) applyFormulaSuggestion(pick.insert);
    }
  }
  function beginFormulaPoint(
    e: ReactPointerEvent,
    rowId: string,
    fieldId: string,
  ): boolean {
    const ed = editingCellRef.current;
    if (!ed || e.button !== 0) return false;
    if (ed.rowId === rowId && ed.fieldId === fieldId) return false;
    const text = currentFormulaDraft();
    if (!formulaReadyForPoint(text) && !formulaPointingRef.current) return false;
    suppressFormulaBlurRef.current = true;
    const shift = e.shiftKey;
    const ctrl = e.ctrlKey || e.metaKey;
    const clicked = formulaCellAddress(rowId, fieldId);
    if (!clicked) return false;
    e.preventDefault();
    e.stopPropagation();
    const prior = formulaAnchorRef.current;
    let nextText = text;
    let rangeStart = { rowId, fieldId };
    if (shift && prior) {
      const ref = formulaRangeAddress(
        prior.rowId,
        prior.fieldId,
        rowId,
        fieldId,
      );
      if (!ref) return false;
      nextText = insertFormulaRange(text, ref, true);
      rangeStart = prior;
    } else if (ctrl && formulaPointingRef.current) {
      const base = text.trimEnd();
      const joiner = base.endsWith(",") ? "" : ",";
      nextText = `${base}${joiner}${clicked}`;
      formulaAnchorRef.current = { rowId, fieldId };
    } else {
      nextText = insertFormulaRange(text, clicked, formulaPointingRef.current);
      formulaAnchorRef.current = { rowId, fieldId };
    }
    formulaPointingRef.current = true;
    writeFormulaDraft(nextText);
    const anchor = rangeStart;
    const move = (ev: PointerEvent) => {
      if ((ev.buttons & 1) === 0) return;
      const hit = sheetCellFromPoint(ev.clientX, ev.clientY);
      if (!hit) return;
      const ref = formulaRangeAddress(
        anchor.rowId,
        anchor.fieldId,
        hit.rowId,
        hit.fieldId,
      );
      if (!ref) return;
      writeFormulaDraft(insertFormulaRange(currentFormulaDraft(), ref, true));
    };
    const upAndFocus = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", upAndFocus);
      placeFormulaCaret();
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", upAndFocus);
    return true;
  }
  function selectRow(
    id: string | null,
    e?: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean },
  ) {
    const write = !readOnly;
    if (!id) {
      paintRibbonLive(null, write);
      onRibbonLiveRef.current?.(null);
      setSelectedRowIds([]);
      rowSelectAnchor.current = null;
      return;
    }
    const orderedIds = [
      ...displayRows.map((r) => r.id),
      ...Array.from({ length: emptyRowCount }, (_, i) => sheetPadRowId(i)),
    ];
    let nextIds: string[] | null = null;
    if (e?.shiftKey && rowSelectAnchor.current) {
      const a = orderedIds.indexOf(rowSelectAnchor.current);
      const b = orderedIds.indexOf(id);
      if (a >= 0 && b >= 0) {
        const lo = Math.min(a, b);
        const hi = Math.max(a, b);
        nextIds = orderedIds.slice(lo, hi + 1);
      }
    }
    if (!nextIds && (e?.ctrlKey || e?.metaKey)) {
      nextIds = selectedRowIds.includes(id)
        ? selectedRowIds.filter((x) => x !== id)
        : [...selectedRowIds, id];
      rowSelectAnchor.current = id;
    }
    if (!nextIds) {
      nextIds = selectedRowIds.length === 1 && selectedRowIds[0] === id ? [] : [id];
      rowSelectAnchor.current = id;
    }
    const hit = nextIds.length === 1 ? nextIds[0] : id;
    paintRibbonLive(nextIds.length ? "row" : null, write, { rowId: hit });
    onRibbonLiveRef.current?.(nextIds.length ? "row" : null, { rowId: hit });
    setSelectedRowIds(nextIds);
  }

  function deletableRowIds(ids: string[]): string[] {
    return ids.filter(
      (id) => parseSheetPadRow(id) == null && !isSheetTitleRow(id),
    );
  }

  const displayRowsRef = useRef(displayRows);
  const activeCellRef = useRef(activeCell);
  useEffect(() => {
    displayRowsRef.current = displayRows;
  }, [displayRows]);
  useEffect(() => {
    activeCellRef.current = activeCell;
    writeRef(editingCellRef, editingCell);
  }, [activeCell, editingCell]);

  const visibleRows = displayRows.slice(
    0,
    loadAll ? displayRows.length : visibleCount,
  );
  const rowWindow = loadAll
    ? displayRows.length
    : Math.min(visibleCount, displayRows.length);
  const hasMoreRows = !loadAll && visibleCount < displayRows.length;

  useEffect(() => {
    const el = scrollRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const measure = () => {
      if (workspaceSplitIsMoving() || resizeDrag.current) return;
      const { dataW, dataRows } = sheetPadRef.current;
      const z = zoomPct / 100;
      const extraW = Math.max(0, el.clientWidth - Math.max(dataW, 0) * z);
      const cols = Math.max(
        MIN_EMPTY_COLS,
        Math.ceil(extraW / (EMPTY_COL_W * z)) || MIN_EMPTY_COLS,
      );
      setEmptyColCount((n) => (n === cols ? n : cols));
      const usedH = (26 + dataRows * EMPTY_ROW_H) * z;
      const extraH = Math.max(0, el.clientHeight - usedH);
      const fill = Math.ceil(extraH / (EMPTY_ROW_H * z));
      // At least 100 rows on screen (data + empty), including a blank sheet.
      // Once 100 data rows are showing, empty rows only fill the leftover pane.
      const minEmpty = Math.max(0, ROW_PAGE - dataRows);
      const rows = Math.max(minEmpty, Number.isFinite(fill) ? fill : 0);
      setEmptyRowCount((n) => (n === rows ? n : rows));
    };
    let timer = 0;
    const schedule = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(measure, workspaceSplitIsMoving() ? 48 : 0);
    };
    const id = window.setTimeout(schedule, 0);
    const ro = new ResizeObserver(schedule);
    ro.observe(el);
    const stopMotion = afterWorkspaceSplitMotion(measure);
    return () => {
      window.clearTimeout(id);
      window.clearTimeout(timer);
      stopMotion();
      ro.disconnect();
    };
  }, [
    visibleCount,
    loadAll,
    rowsComplete,
    displayRows.length,
    fieldsKey,
    workbookKey,
    showStatus,
    columnWidths,
    zoomPct,
  ]);

  type FindMatch = {
    rowId: string;
    fieldId: string | null;
    rowIndex: number;
    start: number;
    end: number;
  };

  const findScopeFieldIds = useMemo(() => {
    const visibleIds = orderedFields
      .filter((f) => !hiddenSet.has(f.id))
      .map((f) => f.id);
    const withStatus =
      showStatus && !hiddenSet.has(STATUS_COL_KEY)
        ? [STATUS_COL_KEY, ...visibleIds]
        : visibleIds;
    if (!findReplaceOpen || findAcrossSheet || sheetSelected) return withStatus;
    if (selectedFieldIds.length && !cellRange) {
      return selectedFieldIds.filter((id) => withStatus.includes(id));
    }
    const ends = [
      cellRange?.a.fieldId,
      cellRange?.b.fieldId,
      activeCell?.fieldId,
      selectedFieldId,
    ].filter(
      (id): id is string =>
        typeof id === "string" && withStatus.includes(id),
    );
    if (!ends.length) return [];
    const idxs = ends
      .map((id) => visibleIds.indexOf(id))
      .filter((i) => i >= 0);
    if (!idxs.length) {
      return ends.includes(STATUS_COL_KEY) ? [STATUS_COL_KEY] : [];
    }
    const slice = visibleIds.slice(Math.min(...idxs), Math.max(...idxs) + 1);
    return ends.includes(STATUS_COL_KEY) ? [STATUS_COL_KEY, ...slice] : slice;
  }, [
    findReplaceOpen,
    findAcrossSheet,
    sheetSelected,
    selectedFieldIds,
    selectedFieldId,
    cellRange,
    activeCell,
    orderedFields,
    hiddenSet,
    showStatus,
  ]);

  const findMatches = useMemo(() => {
    const raw = findQuery.trim();
    if (!raw) return [] as FindMatch[];
    const scope = new Set(findScopeFieldIds);
    if (!scope.size) return [] as FindMatch[];
    const hits: FindMatch[] = [];
    displayRows.forEach((row, rowIndex) => {
      if (scope.has(STATUS_COL_KEY)) {
        const status = sheetRowStatusLabel(row, matchRole);
        for (const occ of sheetFindOccurrences(
          status,
          raw,
          findCaseSensitive,
        )) {
          hits.push({
            rowId: row.id,
            fieldId: null,
            rowIndex,
            start: occ.start,
            end: occ.end,
          });
        }
      }
      for (const field of orderedFields) {
        if (!scope.has(field.id)) continue;
        const text =
          presentFormula(row.id, field.id, field)?.text ??
          formatSheetCellDisplay(
            resolveSheetCellValue(
              field,
              row,
              session.manualValues,
              session.aiSuggestions,
              session,
            ),
            field,
          );
        for (const occ of sheetFindOccurrences(
          text,
          raw,
          findCaseSensitive,
        )) {
          hits.push({
            rowId: row.id,
            fieldId: field.id,
            rowIndex,
            start: occ.start,
            end: occ.end,
          });
        }
      }
    });
    return hits;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    findQuery,
    findCaseSensitive,
    findScopeFieldIds,
    displayRows,
    orderedFields,
    matchRole,
    session.manualValues,
    session.aiSuggestions,
  ]);

  const activeFindMatch =
    findOpen && findMatches.length
      ? findMatches[Math.min(findCursor, findMatches.length - 1)]!
      : null;

  function findMarkedText(
    text: string,
    rowId: string,
    fieldId: string | null,
  ): ReactNode {
    if (!findOpen || !findQuery.trim()) return text;
    return (
      <SheetFindText
        text={text}
        needle={findQuery}
        caseSensitive={findCaseSensitive}
        activeStart={
          activeFindMatch?.rowId === rowId &&
          activeFindMatch.fieldId === fieldId
            ? activeFindMatch.start
            : null
        }
      />
    );
  }

  function openFind(opts?: { replace?: boolean }) {
    setFindOpen(true);
    if (opts?.replace) {
      setFindReplaceOpen(true);
      setFindCursor(0);
    }
    window.setTimeout(() => findInputRef.current?.focus(), 0);
  }

  function closeFind() {
    setFindOpen(false);
    setFindReplaceOpen(false);
    setFindQuery("");
    setFindReplace("");
    setFindCursor(0);
    setFindAcrossSheet(false);
  }

  function goFind(delta: number) {
    if (!findMatches.length) return;
    setFindCursor((c) => (c + delta + findMatches.length) % findMatches.length);
  }

  function refuseViewLockedSheet(): boolean {
    if (!sheetIsViewLocked(sessionRef.current)) return false;
    onToast?.("Sheet is locked. Hold the tab lock to edit.");
    return true;
  }

  function fieldWriteLocked(fieldId: string): boolean {
    return sheetCellWriteLocked(sessionRef.current, fieldId);
  }

  function replaceFindOnce() {
    const match = activeFindMatch;
    const find = findQuery.trim();
    if (!match?.fieldId || !find) return;
    if (refuseViewLockedSheet()) return;
    if (readOnly) {
      onWriteAttempt?.({ rowId: match.rowId, fieldId: match.fieldId });
      return;
    }
    if (fieldWriteLocked(match.fieldId)) {
      onToast?.("That column is locked");
      return;
    }
    const field = session.outputFields.find((f) => f.id === match.fieldId);
    const row = displayRows.find((r) => r.id === match.rowId);
    if (!field || !row || isSheetTitleRow(match.rowId)) return;
    const text = formatSheetCellDisplay(
      resolveSheetCellValue(
        field,
        row,
        session.manualValues,
        session.aiSuggestions,
        session,
      ),
      field,
    );
    const start = match.start ?? 0;
    const end = match.end ?? start + find.length;
    if (end > text.length || start < 0) return;
    const next = text.slice(0, start) + findReplace + text.slice(end);
    setCellRef.current(match.rowId, match.fieldId, next);
    goFind(1);
  }

  function replaceFindAll() {
    const find = findQuery.trim();
    if (!find) return;
    if (refuseViewLockedSheet()) return;
    if (readOnly) {
      onWriteAttempt?.();
      return;
    }
    const ids = findScopeFieldIds.filter(
      (id) =>
        id !== STATUS_COL_KEY &&
        session.outputFields.some((f) => f.id === id) &&
        !fieldWriteLocked(id),
    );
    if (!ids.length) {
      onToast?.(
        findAcrossSheet
          ? "Those columns are locked"
          : "Select a column or turn on Find Across Sheet",
      );
      return;
    }
    const opRows = displayRows.filter((r) => !isSheetTitleRow(r.id));
    const { session: next, changed } = applySheetFindReplace(
      sessionRef.current,
      ids,
      opRows,
      {
        find,
        replace: findReplace,
        caseSensitive: findCaseSensitive,
      },
    );
    if (changed) emitChange(next);
    onToast?.(
      changed
        ? `Replaced in ${changed.toLocaleString()} cell${changed === 1 ? "" : "s"}`
        : "No matches to replace",
    );
  }

  // Find cursor → select that row + focus the match cell.
  useEffect(() => {
    if (!activeFindMatch) return;
    const t = window.setTimeout(() => {
      setEditingCell(null);
      setSheetSelected(false);
      setSelectedRowId(null);
      setSelectedRowIds([]);
      selectField(null);
      setPickedCells(null);
      setCellRange(null);
      if (activeFindMatch.fieldId) {
        setActiveCell({
          rowId: activeFindMatch.rowId,
          fieldId: activeFindMatch.fieldId,
        });
      }
    }, 0);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- match identity is row/field/cursor
  }, [activeFindMatch?.rowId, activeFindMatch?.fieldId, findCursor, findOpen]);

  // Expand Load More window so the active match is rendered, then scroll to it.
  useEffect(() => {
    if (!activeFindMatch || loadAll) return;
    if (activeFindMatch.rowIndex + 1 > visibleCount) {
      const next = Math.min(
        displayRows.length,
        Math.max(activeFindMatch.rowIndex + 1, visibleCount + ROW_PAGE),
      );
      const id = window.setTimeout(() => setVisibleCount(next), 0);
      return () => window.clearTimeout(id);
    }
  }, [activeFindMatch, visibleCount, displayRows.length, loadAll]);

  useEffect(() => {
    if (!activeFindMatch) return;
    const t = window.setTimeout(() => {
      scrollRowIntoViewRef.current(activeFindMatch.rowId);
    }, 0);
    return () => window.clearTimeout(t);
  }, [activeFindMatch, visibleCount]);

  // Ctrl/Cmd+F while Edit Values is open — always (even if focus is on the map).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (sheetKeepAliveIsParked()) return;
      const isF =
        e.key.toLowerCase() === "f" || e.code === "KeyF";
      if (!(e.ctrlKey || e.metaKey) || e.altKey || !isF) return;
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      openFind();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  // Parent can request opening Find (e.g. Ctrl+F while on Define Fields).
  useEffect(() => {
    if (!findRequestToken) return;
    const id = window.setTimeout(() => openFind(), 0);
    return () => window.clearTimeout(id);
  }, [findRequestToken]);

  useEffect(() => {
    if (!findReplaceRequestToken) return;
    const id = window.setTimeout(() => openFind({ replace: true }), 0);
    return () => window.clearTimeout(id);
  }, [findReplaceRequestToken]);

  useEffect(() => {
    if (!findOpen) return;
    const id = window.setTimeout(() => findInputRef.current?.focus(), 0);
    return () => window.clearTimeout(id);
  }, [findOpen, findReplaceOpen]);

  function onFindBarKeyDown(e: ReactKeyboardEvent<HTMLInputElement>) {
    if (e.key === "Escape") {
      e.preventDefault();
      closeFind();
      return;
    }
    if (e.key === "Enter") {
      e.preventDefault();
      goFind(e.shiftKey ? -1 : 1);
    }
  }

  const effectiveSelectedRowId =
    selectedRowId &&
    (displayRows.some((r) => r.id === selectedRowId) ||
      (() => {
        const pad = parseSheetPadRow(selectedRowId);
        return pad != null && pad < emptyRowCount;
      })())
      ? selectedRowId
      : null;
  const selectedRow = effectiveSelectedRowId
    ? (displayRows.find((r) => r.id === effectiveSelectedRowId) ?? null)
    : null;
  const selectedRowCoords = selectedRow
    ? sheetRowLatLon(session, selectedRow)
    : null;
  const selectedRowHasCoords = selectedRowCoords != null;

  const gridFieldIds = [
    ...(showStatus ? [STATUS_COL_KEY] : []),
    ...orderedFields.map((f) => f.id),
    ...Array.from({ length: emptyColCount }, (_, i) => sheetPadColId(i)),
  ];
  const gridRowIds = [
    ...visibleRows.map((r) => r.id),
    ...Array.from({ length: emptyRowCount }, (_, i) => sheetPadRowId(i)),
  ];
  const editableGridFieldIds = gridFieldIds.filter((id) => {
    if (id === STATUS_COL_KEY) return false;
    if (hiddenSet.has(id)) return false;
    if (parseSheetPadCol(id) != null) return true;
    const f = orderedFields.find((x) => x.id === id);
    return Boolean(f && !sheetIsCoordinateField(f, session));
  });

  function adoptSheetRow(rowId: string) {
    if (!rowId || isSheetTitleRow(rowId) || parseSheetPadRow(rowId) != null) {
      return;
    }
    const prev = rowsRef.current;
    if (prev.some((row) => row.id === rowId)) return;
    const next: SheetPreviewRow[] = [
      ...prev,
      {
        id: rowId,
        matchStatus: "single",
        sourceProps: {},
        geometry: null,
      },
    ];
    rowsRef.current = next;
    setRows(next);
    scheduleRowsReady(next);
  }

  function commitPadEdit(rowId: string, fieldId: string, raw: string) {
    const key = `${rowId}:${fieldId}`;
    if (padEditKeyRef.current !== key) return;
    padEditKeyRef.current = null;
    const text = closeSheetFormulaParen(raw.trim());
    setPadDraft("");
    writeRef(padDraftRef, "");
    setEditingCell((cur) =>
      cur?.rowId === rowId && cur?.fieldId === fieldId ? null : cur,
    );
    if (!text) return;
    if (isSheetFormulaDraft(text) && !isSheetTitleRow(rowId)) {
      consumeFormula(sessionRef.current, rowId, fieldId, text);
      return;
    }
    if (isSheetTitleRow(rowId) && parseSheetPadCol(fieldId) == null) {
      setCellRef.current(rowId, fieldId, text);
      return;
    }
    if (isSheetTitleRow(rowId) && parseSheetPadCol(fieldId) != null) {
      const ensured = ensureSheetCell(sessionRef.current, {
        rowId: displayRows.find((r) => !isSheetTitleRow(r.id))?.id || rowId,
        fieldId,
      });
      const created = ensured.fieldId;
      emitChange(
        updateSheetOutputField(ensured.session, created, {
          alias: text,
          name: text,
        }),
      );
      setActiveCell({ rowId: SHEET_TITLE_ROW_ID, fieldId: created });
      return;
    }
    const ensured = ensureSheetCell(sessionRef.current, { rowId, fieldId });
    if (parseSheetPadCol(ensured.fieldId) != null) return;
    if (parseSheetPadRow(ensured.rowId) != null) return;
    const prevRow = { ...(ensured.session.manualValues[ensured.rowId] || {}) };
    const value = parseSheetTypedCellValue(text);
    emitChange({
      ...ensured.session,
      manualValues: {
        ...ensured.session.manualValues,
        [ensured.rowId]: { ...prevRow, [ensured.fieldId]: value },
      },
    });
    adoptSheetRow(ensured.rowId);
    setActiveCell({ rowId: ensured.rowId, fieldId: ensured.fieldId });
  }

  function beginEdit(
    rowId: string,
    fieldId: string,
    opts?: {
      selectAll?: boolean;
      seed?: string;
      wordAtX?: number;
      initial?: string;
    },
  ) {
    cancelPendingCellSelect();
    if (refuseViewLockedSheet()) return;
    if (readOnly) {
      onWriteAttempt?.({ rowId, fieldId, seed: opts?.seed });
      return;
    }
    if (fieldId === STATUS_COL_KEY) return;
    if (hiddenSet.has(fieldId)) return;
    const headerEdit = isSheetTitleRow(rowId);
    if (
      !headerEdit &&
      fieldWriteLocked(fieldId) &&
      parseSheetPadCol(fieldId) == null
    ) {
      onToast?.("Geospatial column is locked");
      return;
    }
    setLinkUi(null);
    setSheetSelected(false);
    setCellRange(null);
    setPickedCells(null);
    selectField(null);
    setSelectedRowIds([]);
    if (isPadCell(rowId, fieldId)) {
      setSelectedRowId(null);
      setActiveCell({ rowId, fieldId });
      const draft = opts?.seed ?? "";
      setPadDraft(draft);
      writeRef(padDraftRef, draft);
      padEditKeyRef.current = `${rowId}:${fieldId}`;
      setEditingCell({
        rowId,
        fieldId,
        selectAll: Boolean(opts?.selectAll) && !opts?.seed,
        wordAtX: opts?.wordAtX,
      });
      return;
    }
    const field = session.outputFields.find((f) => f.id === fieldId);
    const stored = sessionRef.current.manualValues?.[rowId]?.[fieldId];
    const storedText =
      typeof stored === "string"
        ? stored
        : typeof stored === "number" || typeof stored === "boolean"
          ? String(stored)
          : "";
    const opened =
      opts?.seed != null
        ? headerEdit
          ? `${field ? fieldHeaderLabel(field) : ""}${opts.seed}`
          : opts.seed
        : opts?.initial != null
          ? opts.initial
          : headerEdit
            ? field
              ? fieldHeaderLabel(field)
              : ""
            : storedText;
    rememberEditText(
      typeof stored === "string" && isSheetFormulaDraft(stored)
        ? closeSheetFormulaParen(opts?.seed != null ? opened : stored)
        : opened,
    );
    setSelectedRowId(null);
    setActiveCell({ rowId, fieldId });
    setEditingCell({
      rowId,
      fieldId,
      selectAll: Boolean(opts?.selectAll),
      wordAtX: opts?.wordAtX,
    });
  }

  function consumeFormula(
    session: SheetSession,
    rowId: string,
    fieldId: string,
    raw: string,
  ): void {
    const committed = commitSheetCellFormula(session, fieldId, rowId, raw);
    const result =
      committed.kind === "error"
        ? { kind: "value" as const, formula: raw.trim() }
        : committed;
    if (result.kind === "lookup") {
      const base = result.session;
      const clearId = result.fieldId;
      const mv = { ...(base.manualValues || {}) };
      const rowVals = { ...(mv[rowId] || {}) };
      delete rowVals[fieldId];
      delete rowVals[clearId];
      mv[rowId] = rowVals;
      emitChange({ ...base, manualValues: mv });
      return;
    }
    const ensured = ensureSheetCell(session, { rowId, fieldId });
    if (parseSheetPadCol(ensured.fieldId) != null) return;
    if (parseSheetPadRow(ensured.rowId) != null) return;
    let next = ensured.session;
    const prev = { ...(next.manualValues[ensured.rowId] || {}) };
    next = {
      ...next,
      manualValues: {
        ...next.manualValues,
        [ensured.rowId]: { ...prev, [ensured.fieldId]: result.formula },
      },
    };
    if (next.aiSuggestions?.[ensured.rowId]?.[ensured.fieldId] !== undefined) {
      next = dismissSheetSuggestion(next, ensured.rowId, ensured.fieldId);
    }
    emitChange(next);
    adoptSheetRow(ensured.rowId);
    setActiveCell({ rowId: ensured.rowId, fieldId: ensured.fieldId });
  }

  function commitTypedCell(rowId: string, fieldId: string) {
    if (isPadCell(rowId, fieldId)) return;
    const fromDraft =
      editingCellRef.current?.rowId === rowId &&
      editingCellRef.current?.fieldId === fieldId &&
      editTextRef.current != null
        ? editTextRef.current
        : null;
    if (isSheetTitleRow(rowId)) {
      if (fromDraft == null) return;
      setCellRef.current(rowId, fieldId, fromDraft, { parse: true });
      return;
    }
    const stored = sessionRef.current.manualValues[rowId]?.[fieldId];
    const raw =
      fromDraft != null
        ? closeSheetFormulaParen(fromDraft)
        : typeof stored === "string"
          ? closeSheetFormulaParen(stored)
          : null;
    if (raw == null) return;
    if (isSheetFormulaDraft(raw)) {
      consumeFormula(sessionRef.current, rowId, fieldId, raw);
      return;
    }
    if (fromDraft == null && typeof stored !== "string") return;
    const parsed = parseSheetTypedCellValue(raw);
    if (fromDraft == null && parsed === raw) return;
    setCellRef.current(rowId, fieldId, raw, { parse: true });
  }

  function finishSheetEdit() {
    const cur = editingCell;
    if (!cur) return;
    if (isPadCell(cur.rowId, cur.fieldId)) {
      commitPadEdit(cur.rowId, cur.fieldId, padDraftRef.current);
      return;
    }
    commitTypedCell(cur.rowId, cur.fieldId);
    closeTypedCheckpoint();
    clearEditText();
    setEditingCell(null);
  }

  function sheetNavFieldIds() {
    return gridFieldIds.filter((id) => !hiddenSet.has(id));
  }

  function currentSheetNavIndex() {
    const rows = gridRowIds;
    const cols = sheetNavFieldIds();
    let rowIdx = activeCell
      ? rows.indexOf(activeCell.rowId)
      : effectiveSelectedRowId
        ? rows.indexOf(effectiveSelectedRowId)
        : 0;
    let fieldIdx = activeCell
      ? cols.indexOf(activeCell.fieldId)
      : selectedFieldId
        ? cols.indexOf(selectedFieldId)
        : 0;
    if (rowIdx < 0) rowIdx = 0;
    if (fieldIdx < 0) fieldIdx = 0;
    return { rowIdx, fieldIdx, rows, cols };
  }

  function applySheetCellFocus(
    rowId: string,
    fieldId: string,
    opts?: { shiftKey?: boolean },
  ) {
    const rowIdx = gridRowIds.indexOf(rowId);
    if (
      parseSheetPadRow(rowId) == null &&
      rowIdx + 1 > visibleCount &&
      rowIdx < visibleRows.length
    ) {
      setVisibleCount(
        Math.min(
          displayRows.length,
          Math.max(rowIdx + 1, visibleCount + ROW_PAGE),
        ),
      );
    }
    setLinkUi(null);
    setActiveCell({ rowId, fieldId });
    if (opts?.shiftKey) {
      setSheetSelected(false);
      setSelectedRowId(null);
      selectField(null);
      setPickedCells(null);
      const a = cellRange?.a || activeCell || { rowId, fieldId };
      setCellRange({ a, b: { rowId, fieldId } });
    } else {
      setSheetSelected(false);
      setSelectedRowId(null);
      setSelectedRowIds([]);
      selectField(null);
      setPickedCells(null);
      setCellRange({
        a: { rowId, fieldId },
        b: { rowId, fieldId },
      });
    }
    window.setTimeout(() => {
      revealSheetCellRef.current(rowId, fieldId);
    }, 0);
  }

  function moveSheetCell(
    dRow: number,
    dCol: number,
    opts: { wrap: boolean; shiftKey?: boolean },
  ) {
    const { rowIdx, fieldIdx, rows, cols } = currentSheetNavIndex();
    if (!rows.length || !cols.length) return;
    if (!activeCell) {
      const r = opts.wrap && dCol < 0 ? rows.length - 1 : 0;
      const c = opts.wrap && dCol < 0 ? cols.length - 1 : 0;
      const rowId = rows[r];
      const fieldId = cols[c];
      if (rowId && fieldId) {
        applySheetCellFocus(rowId, fieldId, { shiftKey: opts.shiftKey });
      }
      return;
    }
    let r = rowIdx + dRow;
    let c = fieldIdx + dCol;
    if (opts.wrap) {
      if (dCol !== 0 && dRow === 0) {
        if (c < 0) {
          c = cols.length - 1;
          r -= 1;
        } else if (c >= cols.length) {
          c = 0;
          r += 1;
        }
        if (r < 0) r = rows.length - 1;
        else if (r >= rows.length) r = 0;
      } else {
        if (r < 0) r = rows.length - 1;
        else if (r >= rows.length) r = 0;
        c = Math.max(0, Math.min(cols.length - 1, c));
      }
    } else {
      r = Math.max(0, Math.min(rows.length - 1, r));
      c = Math.max(0, Math.min(cols.length - 1, c));
    }
    const nextRowId = rows[r];
    const nextFieldId = cols[c];
    if (!nextRowId || !nextFieldId) return;
    applySheetCellFocus(nextRowId, nextFieldId, { shiftKey: opts.shiftKey });
  }

  function rangeBounds(
    a: { rowId: string; fieldId: string },
    b: { rowId: string; fieldId: string },
  ) {
    const r0 = gridRowIds.indexOf(a.rowId);
    const r1 = gridRowIds.indexOf(b.rowId);
    const c0 = gridFieldIds.indexOf(a.fieldId);
    const c1 = gridFieldIds.indexOf(b.fieldId);
    const rowA = r0 < 0 ? r1 : r0;
    const rowB = r1 < 0 ? r0 : r1;
    const colA = c0 < 0 ? c1 : c0;
    const colB = c1 < 0 ? c0 : c1;
    if (rowA < 0 || colA < 0) {
      return { rowIds: [] as string[], fieldIds: [] as string[], rowLo: 0, rowHi: -1, colLo: 0, colHi: -1 };
    }
    const rowLo = Math.min(rowA, rowB);
    const rowHi = Math.max(rowA, rowB);
    const colLo = Math.min(colA, colB);
    const colHi = Math.max(colA, colB);
    return {
      rowIds: gridRowIds.slice(rowLo, rowHi + 1),
      fieldIds: gridFieldIds.slice(colLo, colHi + 1),
      rowLo,
      rowHi,
      colLo,
      colHi,
    };
  }

  function statAxesNow(): SheetStatAxes {
    const columns = gridFieldIds.map((id, index) => {
      const pad = parseSheetPadCol(id) != null;
      const field = orderedFields.find((item) => item.id === id);
      const name =
        id === STATUS_COL_KEY
          ? "Status"
          : field?.name || (pad ? "" : id);
      return {
        id,
        letter: sheetColumnLetter(index),
        name,
        pad,
      };
    });
    const rows = gridRowIds.map((id, index) => ({
      id,
      number: index + 1,
      title: isSheetTitleRow(id),
      pad: parseSheetPadRow(id) != null,
    }));
    const dataRows = displayRows
      .map((row, index) => ({
        id: row.id,
        number: index + 1,
        title: isSheetTitleRow(row.id),
      }))
      .filter((row) => !row.title)
      .map((row) => ({ id: row.id, number: row.number }));
    return {
      columns,
      rows,
      dataRows,
      valueAt: (rowId, fieldId) => {
        if (parseSheetPadCol(fieldId) != null || parseSheetPadRow(rowId) != null) {
          return null;
        }
        if (isSheetTitleRow(rowId)) {
          if (fieldId === STATUS_COL_KEY) return "Status";
          const field = orderedFields.find((item) => item.id === fieldId);
          return field?.alias || field?.name || null;
        }
        const row = displayRows.find((item) => item.id === rowId);
        if (!row) return null;
        if (fieldId === STATUS_COL_KEY) {
          return sheetRowStatusLabel(row, matchRole);
        }
        const field = orderedFields.find((item) => item.id === fieldId);
        if (!field) return null;
        const scalar = formulaEngine.scalarAt(rowId, fieldId);
        if (scalar) {
          if (scalar.kind === "number") return scalar.value;
          if (scalar.kind === "bool") return scalar.value;
          if (scalar.kind === "text") return scalar.value;
          if (scalar.kind === "error") return scalar.value;
          return 0;
        }
        return resolveSheetCellValue(
          field,
          row,
          session.manualValues,
          session.aiSuggestions,
          session,
        );
      },
    };
  }

  function selectionTargetNow(): SheetSelectionTarget {
    const letterOf = (fieldId: string) => {
      const index = gridFieldIds.indexOf(fieldId);
      return index < 0 ? "?" : sheetColumnLetter(index);
    };
    const rowNumOf = (rowId: string) => {
      const index = gridRowIds.indexOf(rowId);
      return index < 0 ? null : index + 1;
    };
    const addressOf = (rowId: string, fieldId: string) => {
      const rowNum = rowNumOf(rowId);
      const letter = letterOf(fieldId);
      return rowNum == null ? letter : `${letter}${rowNum}`;
    };
    const realFields = (ids: string[]) =>
      ids.filter(
        (id) => id !== STATUS_COL_KEY && parseSheetPadCol(id) == null,
      );

    if (sheetSelected) {
      return {
        kind: "sheet",
        label: "Whole sheet",
        fieldIds: realFields(orderedFields.map((field) => field.id)),
        rowIds: [],
      };
    }
    if (pickedCells?.length) {
      const cells = pickedCells
        .map((key) => parseSheetPickKey(key))
        .filter((cell): cell is { rowId: string; fieldId: string } =>
          Boolean(cell),
        );
      const addresses = cells.map((cell) =>
        addressOf(cell.rowId, cell.fieldId),
      );
      const shown = addresses.slice(0, 6).join(", ");
      const ordered = [...cells].sort((a, b) => {
        const row = gridRowIds.indexOf(a.rowId) - gridRowIds.indexOf(b.rowId);
        if (row) return row;
        return gridFieldIds.indexOf(a.fieldId) - gridFieldIds.indexOf(b.fieldId);
      });
      return {
        kind: "cells",
        label:
          addresses.length > 6 ? `${shown}…` : shown || "Selected cells",
        fieldIds: realFields(ordered.map((cell) => cell.fieldId)),
        rowIds: [...new Set(ordered.map((cell) => cell.rowId))],
        cells: ordered.map((cell) => ({
          rowId: cell.rowId,
          fieldId: cell.fieldId,
        })),
      };
    }
    if (cellRange) {
      const bounds = rangeBounds(cellRange.a, cellRange.b);
      if (bounds.rowHi >= bounds.rowLo && bounds.colHi >= bounds.colLo) {
        const start = addressOf(
          gridRowIds[bounds.rowLo] || cellRange.a.rowId,
          gridFieldIds[bounds.colLo] || cellRange.a.fieldId,
        );
        const end = addressOf(
          gridRowIds[bounds.rowHi] || cellRange.b.rowId,
          gridFieldIds[bounds.colHi] || cellRange.b.fieldId,
        );
        const span: { rowId: string; fieldId: string }[] = [];
        for (let row = bounds.rowLo; row <= bounds.rowHi; row += 1) {
          for (let col = bounds.colLo; col <= bounds.colHi; col += 1) {
            const rowId = gridRowIds[row];
            const fieldId = gridFieldIds[col];
            if (rowId && fieldId) span.push({ rowId, fieldId });
          }
        }
        return {
          kind: "cells",
          label: start === end ? start : `${start}:${end}`,
          fieldIds: realFields(bounds.fieldIds),
          rowIds: bounds.rowIds,
          cells: span,
        };
      }
    }
    if (selectedFieldIds.length) {
      const ids = realFields(selectedFieldIds);
      const letters = ids.map(letterOf);
      return {
        kind: "columns",
        label:
          letters.length <= 1
            ? `Column ${letters[0] || "?"}`
            : `Columns ${letters.join(", ")}`,
        fieldIds: ids,
        rowIds: [],
      };
    }
    if (selectedRowIds.length) {
      const rows = selectedRowIds
        .map((rowId) => ({ rowId, number: rowNumOf(rowId) }))
        .filter(
          (row): row is { rowId: string; number: number } => row.number != null,
        );
      const numbers = rows.map((row) => row.number);
      return {
        kind: "rows",
        label:
          numbers.length <= 1
            ? `Row ${numbers[0] ?? "?"}`
            : `Rows ${numbers.join(", ")}`,
        fieldIds: [],
        rowIds: rows.map((row) => row.rowId),
      };
    }
    if (activeCell) {
      return {
        kind: "cells",
        label: addressOf(activeCell.rowId, activeCell.fieldId),
        fieldIds: realFields([activeCell.fieldId]),
        rowIds: [activeCell.rowId],
      };
    }
    return {
      kind: "none",
      label: "Nothing selected",
      fieldIds: [],
      rowIds: [],
    };
  }

  const rangeNow = cellRange || (activeCell ? { a: activeCell, b: activeCell } : null);
  const rangeSet = useMemo(() => {
    const set = new Set<string>();
    if (!rangeNow) return set;
    const b = rangeBounds(rangeNow.a, rangeNow.b);
    for (const r of b.rowIds) {
      for (const f of b.fieldIds) set.add(`${r}:${f}`);
    }
    return set;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- rangeBounds uses live grid ids
  }, [rangeNow?.a.rowId, rangeNow?.a.fieldId, rangeNow?.b.rowId, rangeNow?.b.fieldId, gridRowIds, gridFieldIds]);

  const pickedSet = useMemo(
    () => new Set(pickedCells || []),
    [pickedCells],
  );

  function cellInRange(rowId: string, fieldId: string) {
    if (sheetSelected) return true;
    if (pickedSet.size) return pickedSet.has(`${rowId}:${fieldId}`);
    return rangeSet.has(`${rowId}:${fieldId}`);
  }

  /** One highlight: whole sheet, a column, a row, or a cell/range — never stacked. */
  function selectionCovers(rowId: string, fieldId: string): boolean {
    if (findOpen && findQuery.trim() && activeFindMatch) {
      const findField = activeFindMatch.fieldId ?? STATUS_COL_KEY;
      if (
        activeFindMatch.rowId === rowId &&
        findField === fieldId
      ) {
        return false;
      }
    }
    if (sheetSelected) return true;
    if (pickedSet.size) return pickedSet.has(`${rowId}:${fieldId}`);
    if (selectedFieldSet.size && !cellRange) {
      return selectedFieldSet.has(fieldId);
    }
    if (selectedRowIds.length && !cellRange) {
      return selectedRowIds.includes(rowId);
    }
    return cellInRange(rowId, fieldId);
  }

  const fillHandleCell = ((): { rowId: string; fieldId: string } | null => {
    if (readOnly || sheetSelected) return null;
    if (pickedCells && pickedCells.length > 1) return null;
    // Fast path: for a plain cell/range selection (no whole-row, whole-column,
    // or multi-pick highlight) the handle is simply the bottom-right corner of
    // the range. Jump straight to it instead of scanning the whole grid, which
    // was an O(rows × cols) pass on every render — including every drag frame.
    if (
      !pickedSet.size &&
      !(selectedFieldSet.size && !cellRange) &&
      !(selectedRowIds.length && !cellRange) &&
      rangeNow
    ) {
      const b = rangeBounds(rangeNow.a, rangeNow.b);
      if (b.rowHi >= b.rowLo && b.colHi >= b.colLo) {
        const rowId = gridRowIds[b.rowHi];
        const fieldId = gridFieldIds[b.colHi];
        // selectionCovers only hides the corner when the Find panel is excluding
        // that exact cell; in that rare case fall through to the full scan.
        if (rowId && fieldId && selectionCovers(rowId, fieldId)) {
          return { rowId, fieldId };
        }
      }
    }
    let last: { rowId: string; fieldId: string } | null = null;
    for (const rid of gridRowIds) {
      for (const fid of gridFieldIds) {
        if (selectionCovers(rid, fid)) last = { rowId: rid, fieldId: fid };
      }
    }
    return last;
  })();

  /** Outer 1px purple edge of the selection wash. */
  function selectionEdges(
    rowId: string,
    fieldId: string,
  ): { top: boolean; right: boolean; bottom: boolean; left: boolean } | null {
    const covered = selectionCovers(rowId, fieldId);
    if (!covered) return null;
    const ri = gridRowIds.indexOf(rowId);
    const ci = gridFieldIds.indexOf(fieldId);
    if (ri < 0 || ci < 0) return boxShadowAroundCell();
    const neighbor = (r: number, c: number) => {
      if (r < 0 || c < 0 || r >= gridRowIds.length || c >= gridFieldIds.length) {
        return false;
      }
      const rid = gridRowIds[r];
      const fid = gridFieldIds[c];
      if (!rid || !fid) return false;
      return selectionCovers(rid, fid);
    };
    return boxShadowAroundEdges({
      top: !neighbor(ri - 1, ci),
      bottom: !neighbor(ri + 1, ci),
      left: !neighbor(ri, ci - 1),
      right: !neighbor(ri, ci + 1),
    });
  }


  const gridFieldIdsKey = gridFieldIds.join("\0");
  const gridRowIdsKey = gridRowIds.join("\0");
  const onFocusRowOnMapRef = useRef(onFocusRowOnMap);
  const onClearRowMapFocusRef = useRef(onClearRowMapFocus);
  const selectedRowIdRef = useRef(effectiveSelectedRowId);
  const selectedRowIdsRef = useRef(selectedRowIds);
  const selectedRowCoordsRef = useRef(selectedRowCoords);
  const onToastRef = useRef(onToast);
  const onSelectFieldRef = useRef(onSelectField);
  const onSelectFieldsRef = useRef(onSelectFields);
  const selectedFieldIdsRef = useRef(selectedFieldIds);
  const cellRangeRef = useRef(cellRange);
  const pickedCellsRef = useRef(pickedCells);
  const gridRowIdsRef = useRef(gridRowIds);
  const gridFieldIdsRef = useRef(gridFieldIds);
  const copyMenuRef = useRef<() => string | null>(() => null);
  const pasteMenuRef = useRef<(text: string) => boolean>(() => false);
  const focusedMapRowIdRef = useRef(focusedMapRowId);
  const pinIdsRef = useRef(pinIds);
  useLayoutEffect(() => {
    onFocusRowOnMapRef.current = onFocusRowOnMap;
    onClearRowMapFocusRef.current = onClearRowMapFocus;
    selectedRowIdRef.current = effectiveSelectedRowId;
    selectedRowIdsRef.current = selectedRowIds;
    selectedRowCoordsRef.current = selectedRowCoords;
    sessionRef.current = session;
    onChangeRef.current = onChange;
    onToastRef.current = onToast;
    onRowsReadyRef.current = onRowsReady;
    onSelectFieldRef.current = onSelectField;
    onSelectFieldsRef.current = onSelectFields;
    onRibbonLiveRef.current = onRibbonLive;
    selectedFieldIdsRef.current = selectedFieldIds;
    sheetSelectedRef.current = sheetSelected;
    cellRangeRef.current = cellRange;
    pickedCellsRef.current = pickedCells;
    gridRowIdsRef.current = gridRowIds;
    gridFieldIdsRef.current = gridFieldIds;
    focusedMapRowIdRef.current = focusedMapRowId;
    pinIdsRef.current = pinIds;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- gridFieldIdsKey / gridRowIdsKey stand in for arrays
  }, [
    onFocusRowOnMap,
    onClearRowMapFocus,
    effectiveSelectedRowId,
    selectedRowIds,
    selectedRowCoords,
    session,
    onChange,
    onToast,
    onRowsReady,
    onSelectField,
    onSelectFields,
    selectedFieldIds,
    sheetSelected,
    cellRange,
    pickedCells,
    gridRowIdsKey,
    gridFieldIdsKey,
    focusedMapRowId,
    pinIds,
  ]);

  function predictColumnSelection(
    id: string,
    mods: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean },
    prev: string[],
  ): string[] {
    const orderedIds = [
      ...(showStatus ? [STATUS_COL_KEY] : []),
      ...orderedSheetOutputFields(session).map((f) => f.id),
      ...Array.from({ length: emptyColCount }, (_, i) => sheetPadColId(i)),
    ];
    if (mods.shiftKey && localAnchor.current) {
      const a = orderedIds.indexOf(localAnchor.current);
      const b = orderedIds.indexOf(id);
      if (a >= 0 && b >= 0) {
        const lo = Math.min(a, b);
        const hi = Math.max(a, b);
        return orderedIds.slice(lo, hi + 1);
      }
    }
    localAnchor.current = id;
    if (mods.ctrlKey || mods.metaKey) {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      return [...prev, id];
    }
    if (prev.length === 1 && prev[0] === id) return [];
    return [id];
  }

  function selectLetterColumn(
    fieldId: string,
    mods: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean },
  ) {
    cancelPendingCellSelect();
    const prev = hotSelectionRef.current ?? selectedFieldIds;
    const next = predictColumnSelection(fieldId, mods, prev);
    hotSelectionRef.current = next;
    const gen = ++colHotGenRef.current;
    paintColumnHot(rootRef.current, next, prev);
    const rowId =
      (activeCell?.rowId &&
      displayRows.some((r) => r.id === activeCell.rowId)
        ? activeCell.rowId
        : null) ||
      effectiveSelectedRowId ||
      displayRows[0]?.id ||
      null;
    const mode = next.length ? "column" : null;
    paintRibbonLive(mode, !readOnly, { rowId, fieldId: next.length ? fieldId : null });
    selectedFieldIdsRef.current = next;
    cellRangeRef.current = null;
    selectedRowIdsRef.current = [];
    pickedCellsRef.current = null;
    sheetSelectedRef.current = false;
    if (rowId && next.length) activeCellRef.current = { rowId, fieldId };
    rootRef.current?.querySelector(":scope > style[data-sheet-cell-hot]")?.remove();
    cellHotRef.current = null;
    const commit = () => {
      colHotCommitGenRef.current = gen;
      onRibbonLiveRef.current?.(mode, { rowId, fieldId: next.length ? fieldId : null });
      setEditingCell(null);
      setSheetSelected(false);
      setCellRange(null);
      setPickedCells(null);
      setSelectedRowId(null);
      selectField(fieldId, mods);
      if (rowId) setActiveCell({ rowId, fieldId });
    };
    // Plain column clicks commit synchronously (same reason as single-cell
    // clicks) so switching selection never leaves two highlights on screen.
    // Shift/ctrl/meta keep deferring to accumulate a multi-column selection.
    if (!mods.shiftKey && !mods.ctrlKey && !mods.metaKey) {
      commit();
    } else {
      const t = window.setTimeout(() => {
        colSelectTimersRef.current = colSelectTimersRef.current.filter(
          (id) => id !== t,
        );
        commit();
      }, 0);
      colSelectTimersRef.current.push(t);
    }
  }

  function beginRangeSelect(
    rowId: string,
    fieldId: string,
    e: {
      shiftKey: boolean;
      ctrlKey?: boolean;
      metaKey?: boolean;
      button?: number;
      clientX?: number;
      clientY?: number;
    },
  ) {
    if (e.button != null && e.button !== 0) return;
    const from = "target" in e ? (e as { target?: EventTarget }).target : null;
    if (from instanceof Element && from.closest("thead")) {
      selectLetterColumn(fieldId, {
        shiftKey: e.shiftKey,
        ctrlKey: Boolean(e.ctrlKey),
        metaKey: Boolean(e.metaKey),
      });
      return;
    }
    cancelPendingColumnHot();
    const next = { rowId, fieldId };
    const key = `${rowId}:${fieldId}`;
    const write = !readOnly;
    paintRibbonLive("cell", write, { rowId, fieldId });
    paintCellHot(rootRef.current, rowId, fieldId);
    cellHotRef.current = { rowId, fieldId };
    activeCellRef.current = next;
    cellRangeRef.current = { a: next, b: next };
    selectedFieldIdsRef.current = [];
    selectedRowIdsRef.current = [];
    pickedCellsRef.current = null;
    sheetSelectedRef.current = false;
    cancelPendingCellSelect();
    const gen = ++cellSelectGenRef.current;
    const commit = () => {
      if (cellSelectGenRef.current !== gen) return;
      onRibbonLiveRef.current?.("cell", { rowId, fieldId });
      setEditingCell(null);
      setCtxMenu(null);
      setSheetSelected(false);
      setSelectedRowId(null);
      selectField(null);
      setActiveCell(next);
      if (e.ctrlKey || e.metaKey) {
        setPickedCells((prev) => {
          const base = new Set(
            prev && prev.length ? prev : sheetSelected ? [] : [...rangeSet],
          );
          if (base.has(key) && base.size > 1) base.delete(key);
          else base.add(key);
          return [...base];
        });
        setCellRange((cur) => ({ a: cur?.a || next, b: next }));
        return;
      }
      setPickedCells(null);
      if (e.shiftKey && (cellRange?.a || activeCell)) {
        const a = cellRange?.a || activeCell!;
        setCellRange({ a, b: next });
        return;
      }
      setCellRange({ a: next, b: next });
    };
    // A plain single-cell click commits synchronously so the previously
    // selected cell is un-highlighted in the same render the new one lights
    // up. Deferring (setTimeout 0) let the old cell's React-rendered highlight
    // linger behind the instant imperative paint, so clicking fast showed two
    // highlighted cells at once. Modifier clicks (shift/ctrl/meta) keep
    // deferring because they intentionally accumulate a multi-selection.
    const plainClick = !e.shiftKey && !e.ctrlKey && !e.metaKey;
    let timer = 0;
    if (plainClick) {
      commit();
      rootRef.current
        ?.querySelector(":scope > style[data-sheet-cell-hot]")
        ?.remove();
      cellHotRef.current = null;
    } else {
      timer = window.setTimeout(commit, 0);
      cellSelectTimersRef.current.push(timer);
    }
    selectDragRef.current = { a: next };
    rootRef.current?.focus({ preventScroll: true });
    const startX =
      "clientX" in e && typeof e.clientX === "number" ? e.clientX : 0;
    const startY =
      "clientY" in e && typeof e.clientY === "number" ? e.clientY : 0;
    let armed = false;
    // Coalesce pointer moves: a drag fires dozens of pointermove events per
    // second, but the selection only changes when the pointer crosses into a
    // new cell. Skip repeats in the same cell and commit at most once per
    // animation frame so we re-render on frame boundaries, not per event.
    let lastHitKey = "";
    let moveRaf = 0;
    let pendingHit: { rowId: string; fieldId: string } | null = null;
    const flushHit = () => {
      moveRaf = 0;
      if (!pendingHit || !selectDragRef.current) return;
      setCellRange({ a: selectDragRef.current.a, b: pendingHit });
      setActiveCell(pendingHit);
    };
    const onMove = (ev: PointerEvent) => {
      if (!selectDragRef.current) return;
      if (!armed) {
        const dx = ev.clientX - startX;
        const dy = ev.clientY - startY;
        if (dx * dx + dy * dy < 16) return;
        armed = true;
        window.clearTimeout(timer);
        if (cellSelectGenRef.current === gen) commit();
        rootRef.current?.setAttribute("data-sheet-dragging", "");
      }
      const hit = sheetCellFromPoint(ev.clientX, ev.clientY);
      if (!hit) return;
      if (gridRowIds.indexOf(hit.rowId) < 0 || gridFieldIds.indexOf(hit.fieldId) < 0) {
        return;
      }
      const key = `${hit.rowId}:${hit.fieldId}`;
      if (key === lastHitKey) return;
      lastHitKey = key;
      pendingHit = hit;
      if (!moveRaf) moveRaf = window.requestAnimationFrame(flushHit);
    };
    const onUp = () => {
      if (moveRaf) {
        window.cancelAnimationFrame(moveRaf);
        moveRaf = 0;
      }
      // Commit any move still waiting on a frame so the final cell sticks.
      if (pendingHit && selectDragRef.current) {
        setCellRange({ a: selectDragRef.current.a, b: pendingHit });
        setActiveCell(pendingHit);
      }
      selectDragRef.current = null;
      rootRef.current?.removeAttribute("data-sheet-dragging");
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  }

  function cellDisplay(rowId: string, fieldId: string): string {
    const field = session.outputFields.find((f) => f.id === fieldId);
    if (!field) return "";
    if (isSheetTitleRow(rowId)) return fieldHeaderLabel(field);
    const presented = presentFormula(rowId, fieldId, field);
    if (presented) return presented.text;
    const row = displayRows.find((r) => r.id === rowId);
    if (!row) return "";
    return formatSheetCellDisplay(
      resolveSheetCellValue(
        field,
        row,
        session.manualValues,
        session.aiSuggestions,
        session,
      ),
      field,
    );
  }

  function cancelFollowCellLink() {
    window.clearTimeout(followLinkTimerRef.current);
    followLinkTimerRef.current = 0;
  }

  function scheduleFollowCellLink(href: string) {
    cancelFollowCellLink();
    followLinkTimerRef.current = window.setTimeout(() => {
      followLinkTimerRef.current = 0;
      window.open(href, "_blank", "noopener,noreferrer");
    }, 280);
  }

  function openCellLinkUi(
    rowId: string,
    fieldId: string,
    mode: "edit" | "preview",
    anchor?: { clientX: number; clientY: number },
  ) {
    const text = cellDisplay(rowId, fieldId);
    const href = resolveSheetCellHref(session, rowId, fieldId, text) || "";
    let left = 24;
    let top = 24;
    if (anchor) {
      left = anchor.clientX;
      top = anchor.clientY;
    } else {
      const el = rootRef.current?.querySelector(
        `[data-sheet-row="${CSS.escape(rowId)}"][data-sheet-field="${CSS.escape(fieldId)}"]`,
      );
      const box = el?.getBoundingClientRect();
      if (box) {
        left = box.left;
        top = box.bottom;
      }
    }
    setLinkUi({
      mode,
      blockId: `${rowId}\n${fieldId}`,
      start: 0,
      end: text.length,
      text,
      href,
      left,
      top,
    });
  }

  function applyOpenCellLink(text: string, hrefRaw: string) {
    if (!linkUi || readOnly) return;
    const href = normalizeDocsHref(hrefRaw);
    if (!href) return;
    const nl = linkUi.blockId.indexOf("\n");
    if (nl < 0) return;
    const rowId = linkUi.blockId.slice(0, nl);
    const fieldId = linkUi.blockId.slice(nl + 1);
    emitChange(applySheetCellLink(sessionRef.current, rowId, fieldId, text, href));
    setLinkUi({
      ...linkUi,
      mode: "preview",
      text: text.trim() || text,
      href,
    });
  }

  function unlinkOpenCell() {
    if (!linkUi || readOnly) return;
    const nl = linkUi.blockId.indexOf("\n");
    if (nl < 0) return;
    const rowId = linkUi.blockId.slice(0, nl);
    const fieldId = linkUi.blockId.slice(nl + 1);
    emitChange(
      applySheetCellLink(sessionRef.current, rowId, fieldId, linkUi.text, null),
    );
    setLinkUi(null);
  }

  function lockFillEnd(
    src: {
      rowLo: number;
      rowHi: number;
      colLo: number;
      colHi: number;
      rowIds: string[];
      fieldIds: string[];
    },
    hover: { rowId: string; fieldId: string },
  ): { rowId: string; fieldId: string } {
    const er = gridRowIds.indexOf(hover.rowId);
    const ec = gridFieldIds.indexOf(hover.fieldId);
    const row = er < 0 ? src.rowHi : er;
    const col = ec < 0 ? src.colHi : ec;
    const single =
      src.rowIds.length === 1 && src.fieldIds.length === 1;
    if (single) {
      return {
        rowId: gridRowIds[row] || hover.rowId,
        fieldId: gridFieldIds[col] || hover.fieldId,
      };
    }
    const down = Math.max(0, row - src.rowHi);
    const up = Math.max(0, src.rowLo - row);
    const right = Math.max(0, col - src.colHi);
    const left = Math.max(0, src.colLo - col);
    if (down + up >= right + left) {
      const rowId =
        gridRowIds[down >= up ? src.rowHi + down : src.rowLo - up] ||
        src.rowIds[down >= up ? src.rowIds.length - 1 : 0]!;
      return { rowId, fieldId: src.fieldIds[src.fieldIds.length - 1]! };
    }
    const fieldId =
      gridFieldIds[right >= left ? src.colHi + right : src.colLo - left] ||
      src.fieldIds[right >= left ? src.fieldIds.length - 1 : 0]!;
    return { rowId: src.rowIds[src.rowIds.length - 1]!, fieldId };
  }

  function unionFillRange(
    src: {
      rowLo: number;
      rowHi: number;
      colLo: number;
      colHi: number;
    },
    end: { rowId: string; fieldId: string },
  ) {
    const er = gridRowIds.indexOf(end.rowId);
    const ec = gridFieldIds.indexOf(end.fieldId);
    const rowLo = Math.min(src.rowLo, er < 0 ? src.rowLo : er);
    const rowHi = Math.max(src.rowHi, er < 0 ? src.rowHi : er);
    const colLo = Math.min(src.colLo, ec < 0 ? src.colLo : ec);
    const colHi = Math.max(src.colHi, ec < 0 ? src.colHi : ec);
    return {
      rowLo,
      rowHi,
      colLo,
      colHi,
      rowIds: gridRowIds.slice(rowLo, rowHi + 1),
      fieldIds: gridFieldIds.slice(colLo, colHi + 1),
    };
  }

  function applyFillTo(
    end: { rowId: string; fieldId: string },
    srcRange: {
      a: { rowId: string; fieldId: string };
      b: { rowId: string; fieldId: string };
    },
  ) {
    if (readOnly || sheetIsViewLocked(sessionRef.current)) return;
    const src = rangeBounds(srcRange.a, srcRange.b);
    const locked = lockFillEnd(src, end);
    const dst = unionFillRange(src, locked);
    const extraDown = dst.rowHi - src.rowHi;
    const extraUp = src.rowLo - dst.rowLo;
    const extraRight = dst.colHi - src.colHi;
    const extraLeft = src.colLo - dst.colLo;
    if (extraDown < 1 && extraUp < 1 && extraRight < 1 && extraLeft < 1) {
      setCellRange(srcRange);
      return;
    }
    let next = sessionRef.current;
    const writes: Array<{
      rowId: string;
      fieldId: string;
      value: string;
      formula?: boolean;
    }> = [];
    const skipField = (fieldId: string) =>
      sheetCellWriteLocked(next, fieldId);
    const rowAt = new Map(formulaRowIds.map((id, index) => [id, index]));
    const colAt = new Map(formulaColIds.map((id, index) => [id, index]));
    const storedFormula = (rowId: string, fieldId: string) =>
      sheetArithmeticFormulaText(next, next.manualValues?.[rowId]?.[fieldId]);
    const skipFormulaTarget = (rowId: string) => {
      if (isSheetTitleRow(rowId)) return true;
      const headerId = sheetHeaderRowId(next);
      return Boolean(headerId && headerId === rowId);
    };
    let sourceHasFormula = false;
    for (const rowId of src.rowIds) {
      for (const fieldId of src.fieldIds) {
        if (storedFormula(rowId, fieldId)) sourceHasFormula = true;
      }
    }
    const pushSeries = (
      fieldIds: string[],
      seedRows: string[],
      destRows: string[],
      dir: 1 | -1,
    ) => {
      for (const fieldId of fieldIds) {
        if (skipField(fieldId)) continue;
        const seed = seedRows.map((rowId) => cellDisplay(rowId, fieldId));
        const filled = continueSheetSeries(seed, destRows.length, dir);
        destRows.forEach((rowId, i) => {
          writes.push({
            rowId,
            fieldId,
            value: filled[i] || "",
          });
        });
      }
    };
    const pushSeriesAcross = (
      rowIds: string[],
      seedCols: string[],
      destCols: string[],
      dir: 1 | -1,
    ) => {
      for (const rowId of rowIds) {
        const seed = seedCols.map((fieldId) => cellDisplay(rowId, fieldId));
        const filled = continueSheetSeries(seed, destCols.length, dir);
        destCols.forEach((fieldId, i) => {
          if (skipField(fieldId)) return;
          writes.push({ rowId, fieldId, value: filled[i] || "" });
        });
      }
    };

    if (sourceHasFormula) {
      const r0 = rowAt.get(src.rowIds[0]!) ?? -1;
      const c0 = colAt.get(src.fieldIds[0]!) ?? -1;
      const height = src.rowIds.length;
      const width = src.fieldIds.length;
      if (r0 >= 0 && c0 >= 0 && height > 0 && width > 0) {
        for (const rowId of dst.rowIds) {
          const destRow = rowAt.get(rowId);
          if (destRow == null) continue;
          for (const fieldId of dst.fieldIds) {
            const destCol = colAt.get(fieldId);
            if (destCol == null) continue;
            const dr = destRow - r0;
            const dc = destCol - c0;
            if (dr >= 0 && dr < height && dc >= 0 && dc < width) continue;
            if (skipField(fieldId)) continue;
            let slotR = dr % height;
            if (slotR < 0) slotR += height;
            let slotC = dc % width;
            if (slotC < 0) slotC += width;
            const srcRowId = src.rowIds[slotR]!;
            const srcFieldId = src.fieldIds[slotC]!;
            const formula = storedFormula(srcRowId, srcFieldId);
            if (formula) {
              if (skipFormulaTarget(rowId)) continue;
              writes.push({
                rowId,
                fieldId,
                formula: true,
                value: shiftSheetFormula(formula, dc - slotC, dr - slotR),
              });
            } else {
              writes.push({
                rowId,
                fieldId,
                value: cellDisplay(srcRowId, srcFieldId),
              });
            }
          }
        }
      }
    } else if (src.rowIds.length === 1 && src.fieldIds.length === 1) {
      const value = cellDisplay(src.rowIds[0]!, src.fieldIds[0]!);
      for (const rowId of dst.rowIds) {
        for (const fieldId of dst.fieldIds) {
          if (rowId === src.rowIds[0] && fieldId === src.fieldIds[0]) continue;
          if (skipField(fieldId)) continue;
          writes.push({ rowId, fieldId, value });
        }
      }
    } else if (extraDown >= 1 || extraUp >= 1) {
      if (extraDown >= 1) {
        pushSeries(
          src.fieldIds,
          src.rowIds,
          dst.rowIds.slice(src.rowIds.length + extraUp),
          1,
        );
      }
      if (extraUp >= 1) {
        const destRows = dst.rowIds.slice(0, extraUp).reverse();
        pushSeries(src.fieldIds, src.rowIds, destRows, -1);
      }
    } else {
      if (extraRight >= 1) {
        pushSeriesAcross(
          src.rowIds,
          src.fieldIds,
          dst.fieldIds.slice(src.fieldIds.length + extraLeft),
          1,
        );
      }
      if (extraLeft >= 1) {
        const destCols = dst.fieldIds.slice(0, extraLeft).reverse();
        pushSeriesAcross(src.rowIds, src.fieldIds, destCols, -1);
      }
    }
    const manual = { ...(next.manualValues || {}) };
    let filled = false;
    for (const w of writes) {
      if (w.value === "") continue;
      if (isSheetTitleRow(w.rowId)) continue;
      const ensured = ensureSheetCell(next, {
        rowId: w.rowId,
        fieldId: w.fieldId,
      });
      next = ensured.session;
      if (parseSheetPadCol(ensured.fieldId) != null) continue;
      if (parseSheetPadRow(ensured.rowId) != null) continue;
      const stored =
        w.formula || isSheetFormulaDraft(w.value)
          ? w.value
          : parseSheetTypedCellValue(w.value);
      manual[ensured.rowId] = {
        ...(manual[ensured.rowId] || {}),
        [ensured.fieldId]: stored,
      };
      filled = true;
      adoptSheetRow(ensured.rowId);
    }
    if (filled) next = { ...next, manualValues: manual };
    if (next !== sessionRef.current) emitChange(next);
    setCellRange({
      a: {
        rowId: dst.rowIds[0]!,
        fieldId: dst.fieldIds[0]!,
      },
      b: {
        rowId: dst.rowIds[dst.rowIds.length - 1]!,
        fieldId: dst.fieldIds[dst.fieldIds.length - 1]!,
      },
    });
  }

  function fillFormulaColumn() {
    if (readOnly || sheetIsViewLocked(sessionRef.current)) return;
    if (sheetNow() - fillColumnAtRef.current < 400) return;
    const srcRange = rangeNow;
    if (!srcRange) return;
    const src = rangeBounds(srcRange.a, srcRange.b);
    const next = sessionRef.current;
    const storedFormula = (rowId: string, fieldId: string) =>
      sheetArithmeticFormulaText(
        next,
        next.manualValues?.[rowId]?.[fieldId],
      );
    let sourceHasFormula = false;
    for (const rowId of src.rowIds) {
      for (const fieldId of src.fieldIds) {
        if (storedFormula(rowId, fieldId)) sourceHasFormula = true;
      }
    }
    if (!sourceHasFormula) return;
    const body = displayRows.filter((row) => !isSheetTitleRow(row.id));
    if (!body.length) return;
    const rowAt = new Map(formulaRowIds.map((id, index) => [id, index]));
    const colAt = new Map(formulaColIds.map((id, index) => [id, index]));
    const r0 = rowAt.get(src.rowIds[0]!) ?? -1;
    const c0 = colAt.get(src.fieldIds[0]!) ?? -1;
    const height = src.rowIds.length;
    const width = src.fieldIds.length;
    if (r0 < 0 || c0 < 0 || height < 1 || width < 1) return;
    const manual = { ...(next.manualValues || {}) };
    let any = false;
    for (const row of body) {
      const destRow = rowAt.get(row.id);
      if (destRow == null) continue;
      for (const fieldId of src.fieldIds) {
        const destCol = colAt.get(fieldId);
        if (destCol == null) continue;
        const dr = destRow - r0;
        const dc = destCol - c0;
        if (dr >= 0 && dr < height && dc >= 0 && dc < width) continue;
        if (sheetCellWriteLocked(next, fieldId)) continue;
        let slotR = dr % height;
        if (slotR < 0) slotR += height;
        let slotC = dc % width;
        if (slotC < 0) slotC += width;
        const formula = storedFormula(
          src.rowIds[slotR]!,
          src.fieldIds[slotC]!,
        );
        if (!formula) continue;
        const prev = manual[row.id] || {};
        manual[row.id] = {
          ...prev,
          [fieldId]: shiftSheetFormula(formula, dc - slotC, dr - slotR),
        };
        any = true;
      }
    }
    if (!any) return;
    fillColumnAtRef.current = sheetNow();
    emitChange({ ...next, manualValues: manual });
    setCellRange({
      a: { rowId: body[0]!.id, fieldId: src.fieldIds[0]! },
      b: {
        rowId: body[body.length - 1]!.id,
        fieldId: src.fieldIds[src.fieldIds.length - 1]!,
      },
    });
  }

  function beginFillDrag(e: ReactPointerEvent) {
    if (!rangeNow || readOnly) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.detail > 1) {
      fillFormulaColumn();
      return;
    }
    const srcRange = rangeNow;
    const src = rangeBounds(srcRange.a, srcRange.b);
    fillDragRef.current = srcRange;
    const preview = (hover: { rowId: string; fieldId: string }) => {
      const locked = lockFillEnd(src, hover);
      const dst = unionFillRange(src, locked);
      setCellRange({
        a: {
          rowId: dst.rowIds[0]!,
          fieldId: dst.fieldIds[0]!,
        },
        b: {
          rowId: dst.rowIds[dst.rowIds.length - 1]!,
          fieldId: dst.fieldIds[dst.fieldIds.length - 1]!,
        },
      });
    };
    // Same coalescing as range-drag: only repaint the fill preview when the
    // pointer enters a new cell, and at most once per animation frame.
    let lastHitKey = "";
    let moveRaf = 0;
    let pendingHit: { rowId: string; fieldId: string } | null = null;
    const flushHit = () => {
      moveRaf = 0;
      if (pendingHit) preview(pendingHit);
    };
    const onMove = (ev: PointerEvent) => {
      const hit = sheetCellFromPoint(ev.clientX, ev.clientY);
      if (!hit) return;
      const key = `${hit.rowId}:${hit.fieldId}`;
      if (key === lastHitKey) return;
      lastHitKey = key;
      pendingHit = hit;
      if (!moveRaf) moveRaf = window.requestAnimationFrame(flushHit);
    };
    const onUp = (ev: PointerEvent) => {
      if (moveRaf) {
        window.cancelAnimationFrame(moveRaf);
        moveRaf = 0;
      }
      const hit = sheetCellFromPoint(ev.clientX, ev.clientY);
      if (hit) {
        applyFillTo(hit, srcRange);
      } else {
        setCellRange(srcRange);
      }
      fillDragRef.current = null;
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  }

  function openCellMenu(
    e: { clientX: number; clientY: number; preventDefault: () => void; stopPropagation: () => void },
    rowId: string,
    fieldId: string,
  ) {
    e.preventDefault();
    e.stopPropagation();
    if (!cellInRange(rowId, fieldId)) {
      setActiveCell({ rowId, fieldId });
      setCellRange({ a: { rowId, fieldId }, b: { rowId, fieldId } });
    }
    if (readOnly) return;
    setCtxMenu({ x: e.clientX, y: e.clientY, rowId, fieldId, target: "cell" });
  }

  function openColumnMenu(
    e: {
      clientX: number;
      clientY: number;
      preventDefault: () => void;
      stopPropagation: () => void;
    },
    fieldId: string,
  ) {
    e.preventDefault();
    e.stopPropagation();
    if (!selectedFieldSet.has(fieldId)) {
      setEditingCell(null);
      setSheetSelected(false);
      setCellRange(null);
      setPickedCells(null);
      setSelectedRowId(null);
      selectField(fieldId, { shiftKey: false, ctrlKey: false, metaKey: false });
    }
    const rowId =
      displayRows[0]?.id || SHEET_TITLE_ROW_ID;
    setActiveCell({ rowId, fieldId });
    const isRealColumn =
      fieldId !== STATUS_COL_KEY &&
      parseSheetPadCol(fieldId) == null &&
      session.outputFields.some((f) => f.id === fieldId);
    if (isRealColumn) {
      // One consolidated column menu: right-click and the header filter
      // button both open the same panel (sort + filter + column actions).
      setHeaderFilter({ fieldId, x: e.clientX, y: e.clientY });
      return;
    }
    if (readOnly) return;
    setCtxMenu({ x: e.clientX, y: e.clientY, rowId, fieldId, target: "column" });
  }

  function setCellComment(rowId: string, fieldId: string, text: string, commentAt: number) {
    if (readOnly) return;
    const trimmed = text.trim();
    const curSession = sessionRef.current;
    if (!trimmed) {
      const rows = { ...(curSession.cellStyles || {}) };
      const row = { ...(rows[rowId] || {}) };
      const cur = { ...(row[fieldId] || {}) };
      delete cur.comment;
      delete cur.commentAt;
      delete cur.commentBy;
      if (Object.keys(cur).length) row[fieldId] = cur;
      else delete row[fieldId];
      if (Object.keys(row).length) rows[rowId] = row;
      else delete rows[rowId];
      emitChange({
        ...curSession,
        cellStyles: Object.keys(rows).length ? rows : undefined,
      });
      return;
    }
    emitChange(
      applySheetRangeStyle(curSession, [{ rowId, fieldId }], {
        comment: trimmed,
        commentAt,
        commentBy: "You",
      }),
    );
  }

  function openCommentUi(
    rowId: string,
    fieldId: string,
    anchor?: { clientX: number; clientY: number },
  ) {
    const existing = resolveSheetCellStyle(session, rowId, fieldId);
    let x = 24;
    let y = 24;
    if (anchor) {
      x = anchor.clientX;
      y = anchor.clientY;
    } else {
      const el = rootRef.current?.querySelector(
        `[data-sheet-row="${CSS.escape(rowId)}"][data-sheet-field="${CSS.escape(fieldId)}"]`,
      );
      const box = el?.getBoundingClientRect();
      if (box) {
        x = box.right;
        y = box.top;
      }
    }
    setCommentOpen({
      rowId,
      fieldId,
      draft: existing?.comment || "",
      x,
      y,
    });
  }

  function clearRangeValues() {
    if (!rangeNow || readOnly) return;
    const b = rangeBounds(rangeNow.a, rangeNow.b);
    const cur = sessionRef.current;
    const mv = { ...(cur.manualValues || {}) };
    for (const rowId of b.rowIds) {
      if (parseSheetPadRow(rowId) != null) continue;
      const cells = { ...(mv[rowId] || {}) };
      for (const fid of b.fieldIds) {
        if (parseSheetPadCol(fid) != null) continue;
        cells[fid] = "";
      }
      mv[rowId] = cells;
    }
    emitChange({ ...cur, manualValues: mv });
  }

  function fieldOrderForInsert(): string[] {
    return gridFieldIds.filter((id) => !hiddenSet.has(id));
  }

  function rowOrderForInsert(): string[] {
    return [
      ...displayRows.map((r) => r.id),
      ...Array.from({ length: emptyRowCount }, (_, i) => sheetPadRowId(i)),
    ];
  }

  function pickEdgeId(
    ids: string[],
    order: string[],
    edge: "start" | "end",
  ): string | null {
    let best: { id: string; i: number } | null = null;
    for (const id of ids) {
      if (!id) continue;
      const i = order.indexOf(id);
      if (i < 0) continue;
      if (!best || (edge === "start" ? i < best.i : i > best.i)) {
        best = { id, i };
      }
    }
    return best?.id ?? null;
  }

  function insertAnchorFieldId(side: "left" | "right"): string | null {
    const order = fieldOrderForInsert();
    const edge = side === "left" ? "start" : "end";
    if (selectedFieldIds.length) {
      return (
        pickEdgeId(selectedFieldIds, order, edge) ||
        selectedFieldIds[selectedFieldIds.length - 1] ||
        null
      );
    }
    if (rangeNow) {
      const bounds = rangeBounds(rangeNow.a, rangeNow.b);
      if (bounds.fieldIds.length) {
        const fromRange = pickEdgeId(bounds.fieldIds, order, edge);
        if (fromRange) return fromRange;
      }
    }
    return ctxMenu?.fieldId || activeCell?.fieldId || null;
  }

  function insertAnchorRowId(side: "above" | "below"): string | null {
    const order = rowOrderForInsert();
    const edge = side === "above" ? "start" : "end";
    if (selectedRowIds.length) {
      return (
        pickEdgeId(selectedRowIds, order, edge) ||
        selectedRowIds[selectedRowIds.length - 1] ||
        null
      );
    }
    if (rangeNow) {
      const bounds = rangeBounds(rangeNow.a, rangeNow.b);
      if (bounds.rowIds.length) {
        const fromRange = pickEdgeId(bounds.rowIds, order, edge);
        if (fromRange) return fromRange;
      }
    }
    return ctxMenu?.rowId || activeCell?.rowId || null;
  }

  function focusInsertedColumn(fieldId: string, anchorRowId: string | null) {
    const rowId =
      (anchorRowId &&
      !isSheetTitleRow(anchorRowId) &&
      parseSheetPadRow(anchorRowId) == null
        ? anchorRowId
        : null) ||
      displayRows.find((r) => !isSheetTitleRow(r.id))?.id ||
      SHEET_TITLE_ROW_ID;
    setEditingCell(null);
    setSheetSelected(false);
    setPickedCells(null);
    setSelectedRowId(null);
    selectFields([fieldId]);
    setActiveCell({ rowId, fieldId });
    setCellRange({ a: { rowId, fieldId }, b: { rowId, fieldId } });
  }

  function focusInsertedRow(rowId: string, anchorFieldId: string | null) {
    const fieldId =
      (anchorFieldId &&
      anchorFieldId !== STATUS_COL_KEY &&
      parseSheetPadCol(anchorFieldId) == null
        ? anchorFieldId
        : null) ||
      selectedFieldId ||
      orderedFields[0]?.id ||
      sheetPadColId(0);
    setEditingCell(null);
    setSheetSelected(false);
    setPickedCells(null);
    selectFields([]);
    setSelectedRowIds([rowId]);
    rowSelectAnchor.current = rowId;
    setActiveCell({ rowId, fieldId });
    setCellRange({ a: { rowId, fieldId }, b: { rowId, fieldId } });
  }

  function pinInsertedColumn(
    createdId: string,
    anchorFieldId: string,
    side: "left" | "right",
  ) {
    if (!onPinnedFieldIdsChange || !pinIds.includes(anchorFieldId)) return;
    const i = pinIds.indexOf(anchorFieldId);
    const next = [...pinIds];
    next.splice(side === "left" ? i : i + 1, 0, createdId);
    onPinnedFieldIdsChange(next);
  }

  function insertRowAtMenu(side: "above" | "below") {
    if (readOnly) return;
    if (session.sources.length) {
      onToast?.("Insert row works on a blank or uploaded sheet");
      setCtxMenu(null);
      return;
    }
    const anchor = insertAnchorRowId(side);
    if (!anchor) {
      setCtxMenu(null);
      return;
    }
    const result =
      side === "above"
        ? insertSheetWorkbookRowBefore(sessionRef.current, anchor)
        : insertSheetWorkbookRowAfter(sessionRef.current, anchor);
    emitChange(result.session);
    if (result.rowId) {
      focusInsertedRow(result.rowId, insertAnchorFieldId("left"));
    }
    setCtxMenu(null);
  }

  function rememberInheritedColumnWidth(fieldId: string, width: number) {
    const w = Math.min(COL_W_MAX, Math.max(COL_W_MIN, width));
    inheritWidthRef.current[fieldId] = w;
    widthsLiveRef.current[fieldId] = w;
  }

  function insertColumnAt(anchor: string | null, side: "left" | "right") {
    if (readOnly || !anchor) return;
    const sourceW =
      parseSheetPadCol(anchor) != null ? EMPTY_COL_W : colWidth(anchor);
    const result =
      side === "left"
        ? insertSheetEmptyColumnBefore(sessionRef.current, anchor)
        : insertSheetEmptyColumnAfter(sessionRef.current, anchor);
    if (result.fieldId) {
      rememberInheritedColumnWidth(result.fieldId, sourceW);
      emitChange(
        updateSheetView(result.session, {
          columnWidths: {
            ...(result.session.sheetView?.columnWidths || {}),
            [result.fieldId]: sourceW,
          },
        }),
      );
    } else {
      emitChange(result.session);
      onToast?.("Could not insert a column there");
    }
    if (result.fieldId) {
      pinInsertedColumn(result.fieldId, anchor, side);
      focusInsertedColumn(result.fieldId, insertAnchorRowId("above"));
    }
  }

  function insertColAtMenu(side: "left" | "right") {
    if (readOnly) return;
    const anchor = insertAnchorFieldId(side);
    if (!anchor) {
      setCtxMenu(null);
      return;
    }
    insertColumnAt(anchor, side);
    setCtxMenu(null);
  }

  function menuDeletesColumns(): boolean {
    if (!ctxMenu || readOnly) return false;
    if (ctxMenu.target === "column") return true;
    if (ctxMenu.target === "row") return false;
    return (
      realSelectedColumns().length > 0 && selectedRowIds.length === 0
    );
  }

  function menuDeletesRows(): boolean {
    if (!ctxMenu || readOnly) return false;
    if (ctxMenu.target === "row") return true;
    if (ctxMenu.target === "column") return false;
    return deletableRowIds(selectedRowIds).length > 0;
  }

  function deleteRowAtMenu() {
    if (!ctxMenu || readOnly) return;
    const fromSel = selectedRowIds.includes(ctxMenu.rowId)
      ? deletableRowIds(selectedRowIds)
      : [];
    const ids = fromSel.length ? fromSel : deletableRowIds([ctxMenu.rowId]);
    if (!ids.length) {
      setCtxMenu(null);
      return;
    }
    emitChange(excludeSheetRows(sessionRef.current, ids));
    if (projectId) {
      dropSheetRowsCacheIds(
        sheetRowsCacheKey(projectId, sessionRef.current),
        ids,
      );
    }
    setSelectedRowId(null);
    setCtxMenu(null);
  }

  function singleHeaderCandidate(): string | null {
    if (!selectionIsFullRow() || selectedRowIds.length !== 1) return null;
    const id = selectedRowIds[0] || null;
    if (!id || parseSheetPadRow(id) != null) return null;
    if (isSheetTitleRow(id)) return id;
    return rows.some((row) => row.id === id) ? id : null;
  }

  function toggleHeaderRole() {
    if (readOnly) return;
    const id = singleHeaderCandidate();
    if (!id) return;
    const current = sheetHeaderRowId(sessionRef.current);
    if (id === current) {
      const idx = visibleRows.findIndex((row) => row.id === current);
      emitChange(
        updateSheetView(sessionRef.current, {
          headerRowId: SHEET_HEADER_ROLE_OFF,
          frozenThrough:
            idx >= 0 && frozenThrough === idx + 1 ? 0 : frozenThrough,
        }),
      );
      onToast?.("Header cleared");
      return;
    }
    const idx = visibleRows.findIndex((row) => row.id === id);
    if (idx < 0) return;
    emitChange(
      updateSheetView(sessionRef.current, {
        headerRowId: id,
        frozenThrough: idx + 1,
      }),
    );
    onToast?.("Header applied");
  }

  function openGeospatialRole() {
    if (readOnly || !selectionIsFullColumn()) return;
    const ids = realSelectedColumns();
    if (!ids.length) return;
    setGeoDraft(
      guessSheetGeoDraft(
        sessionRef.current,
        displayRowsRef.current,
        ids,
        sheetHeaderRowId(sessionRef.current),
      ),
    );
    setGeoPaneOpen(true);
  }

  function headerRoleNote(): string | null {
    const id = singleHeaderCandidate();
    if (!id) return null;
    const current = sheetHeaderRowId(session);
    if (!current || current === id) return null;
    const idx = displayRows.findIndex((row) => row.id === current);
    const where = idx >= 0 ? `row ${idx + 1}` : "the current header";
    return `Unheader ${where} before this row can be the header.`;
  }

  function selectionIsFullColumn() {
    return Boolean(
      !sheetSelected &&
        selectedFieldIds.length &&
        !cellRange &&
        selectedRowIds.length === 0 &&
        !pickedCells?.length,
    );
  }

  function selectionIsFullRow() {
    return Boolean(
      !sheetSelected &&
        selectedRowIds.length &&
        !cellRange &&
        selectedFieldIds.length === 0 &&
        !pickedCells?.length,
    );
  }

  function selectionIsRowOrColumn() {
    return selectionIsFullColumn() || selectionIsFullRow();
  }

  function pinSelectedRow() {
    const id = effectiveSelectedRowId;
    if (!id || parseSheetPadRow(id) != null) {
      persistFrozenThrough(frozenThrough > 0 ? 0 : 1);
      return;
    }
    const idx = visibleRows.findIndex((r) => r.id === id);
    if (idx < 0) {
      persistFrozenThrough(frozenThrough > 0 ? 0 : 1);
      return;
    }
    const next = idx + 1;
    persistFrozenThrough(frozenThrough === next ? (next === 1 ? 0 : 1) : next);
  }

  function pinSelected() {
    const cols = selectedFieldIdsRef.current.filter(
      (id) =>
        parseSheetPadCol(id) == null &&
        (id === STATUS_COL_KEY
          ? showStatus
          : session.outputFields.some((f) => f.id === id)),
    );
    if (cols.length && !cellRangeRef.current) {
      const pinned = pinIds;
      const cur = new Set(pinned);
      const anyUnpinned = cols.some((id) => !cur.has(id));
      if (!onPinnedFieldIdsChange) return;
      if (anyUnpinned) {
        onPinnedFieldIdsChange([
          ...pinned.filter((id) => !cols.includes(id)),
          ...cols,
        ]);
      } else {
        onPinnedFieldIdsChange(pinned.filter((id) => !cols.includes(id)));
      }
      return;
    }
    pinSelectedRow();
  }

  function deleteColumnsById(fieldIds: string[]) {
    if (readOnly) return;
    const ids = fieldIds.filter((id) => {
      if (parseSheetPadCol(id) != null) return false;
      const field = session.outputFields.find((f) => f.id === id);
      return Boolean(field && !sheetOutputFieldIsProtected(field, session));
    });
    if (!ids.length) {
      onToast?.("That column is locked");
      return;
    }
    let next = sessionRef.current;
    for (const id of ids) {
      next = removeSheetOutputField(next, id);
    }
    emitChange(next);
    selectFields([]);
  }

  function hideColumnsById(fieldIds: string[]) {
    if (readOnly) return;
    const ids = fieldIds.filter(
      (id) =>
        id === STATUS_COL_KEY ||
        sessionRef.current.outputFields.some((f) => f.id === id),
    );
    if (!ids.length) return;
    const prev = sessionRef.current.sheetView?.hiddenFieldIds || [];
    const next = new Set(prev);
    for (const id of ids) next.add(id);
    const visible =
      (showStatus ? 1 : 0) +
      sessionRef.current.outputFields.length -
      next.size;
    if (visible < 1) {
      onToast?.("Keep at least one column visible");
      return;
    }
    persistSheetView({ hiddenFieldIds: [...next] });
    selectFields([]);
  }

  function deleteColAtMenu() {
    if (!ctxMenu || readOnly) return;
    const selected = selectedFieldIds.includes(ctxMenu.fieldId)
      ? selectedFieldIds
      : [ctxMenu.fieldId];
    deleteColumnsById(selected);
    setCtxMenu(null);
  }

  function deleteAtMenu() {
    if (menuDeletesColumns()) {
      deleteColAtMenu();
      return;
    }
    if (menuDeletesRows()) {
      deleteRowAtMenu();
    }
  }

  // Arrow keys move the purple focus cell only — row/column outlines stay put.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (sheetKeepAliveIsParked()) return;
      if (e.key === "Escape") {
        if (editingCell) return;
        if (findOpen) {
          closeFind();
          e.preventDefault();
          return;
        }
        const t = e.target;
        if (
          t instanceof HTMLElement &&
          t.closest(
            "input:not([readonly]), textarea, select, [contenteditable='true']",
          )
        ) {
          return;
        }
        paintRibbonLive(null, !readOnly);
        onRibbonLiveRef.current?.(null);
        selectedFieldIdsRef.current = [];
        selectedRowIdsRef.current = [];
        activeCellRef.current = null;
        cellRangeRef.current = null;
        pickedCellsRef.current = null;
        sheetSelectedRef.current = false;
        selectField(null);
        setSelectedRowId(null);
        setActiveCell(null);
        setCellRange(null);
        setPickedCells(null);
        setSheetSelected(false);
        setCtxMenu(null);
        setLinkUi(null);
        e.preventDefault();
        return;
      }
      if (
        (e.ctrlKey || e.metaKey) &&
        !e.altKey &&
        (e.key === "k" || e.key === "K")
      ) {
        if (editingCell) return;
        if (findOpen && document.activeElement === findInputRef.current) {
          return;
        }
        const t = e.target;
        if (
          t instanceof HTMLElement &&
          t.closest(
            "input:not([readonly]), textarea, select, [contenteditable='true']",
          )
        ) {
          return;
        }
        if (!activeCell) return;
        if (parseSheetPadCol(activeCell.fieldId) != null) return;
        if (parseSheetPadRow(activeCell.rowId) != null) return;
        e.preventDefault();
        openCellLinkUi(activeCell.rowId, activeCell.fieldId, "edit");
        return;
      }
      if ((e.ctrlKey || e.metaKey) && !e.altKey) {
        if (editingCell) return;
        if (findOpen && document.activeElement === findInputRef.current) {
          return;
        }
        const t = e.target;
        if (
          t instanceof HTMLElement &&
          t.closest(
            "input:not([readonly]), textarea, select, [contenteditable='true']",
          )
        ) {
          return;
        }
        const letter = e.code === "KeyA" || e.key === "a" || e.key === "A";
        const colKey =
          e.shiftKey && (e.code === "KeyC" || e.key === "c" || e.key === "C");
        const rowKey =
          e.shiftKey && (e.code === "KeyR" || e.key === "r" || e.key === "R");
        if (letter && !e.shiftKey) {
          e.preventDefault();
          selectEntireSheet();
          return;
        }
        if (colKey) {
          e.preventDefault();
          e.stopPropagation();
          selectCurrentColumnRef.current();
          return;
        }
        if (rowKey) {
          e.preventDefault();
          e.stopPropagation();
          selectCurrentRowRef.current();
          return;
        }
      }
      const isArrow =
        e.key === "ArrowLeft" ||
        e.key === "ArrowRight" ||
        e.key === "ArrowUp" ||
        e.key === "ArrowDown";
      const isTab = e.key === "Tab";
      const isEnter = e.key === "Enter";
      if (!isArrow && !isTab && !isEnter) return;
      if (findOpen && document.activeElement === findInputRef.current) return;
      const t = e.target;
      if (
        !editingCell &&
        t instanceof HTMLElement &&
        t.closest(
          "textarea, select, [contenteditable='true']",
        )
      ) {
        return;
      }
      if (
        !editingCell &&
        t instanceof HTMLElement &&
        t.closest("input:not([readonly])") &&
        !t.closest("[data-edit-cell]")
      ) {
        return;
      }
      if (!gridRowIds.length || !sheetNavFieldIds().length) return;

      if (isArrow && editingCell) return;
      if (isEnter && e.altKey && editingCell) return;
      if (isTab || isEnter) finishSheetEdit();
      else if (editingCell) return;

      e.preventDefault();
      e.stopPropagation();

      if (isTab) {
        moveSheetCell(0, e.shiftKey ? -1 : 1, { wrap: true });
        return;
      }
      if (isEnter) {
        moveSheetCell(e.shiftKey ? -1 : 1, 0, { wrap: true });
        return;
      }
      if (e.key === "ArrowLeft") {
        moveSheetCell(0, -1, { wrap: false, shiftKey: e.shiftKey });
        return;
      }
      if (e.key === "ArrowRight") {
        moveSheetCell(0, 1, { wrap: false, shiftKey: e.shiftKey });
        return;
      }
      if (e.key === "ArrowUp") {
        moveSheetCell(-1, 0, { wrap: false, shiftKey: e.shiftKey });
        return;
      }
      moveSheetCell(1, 0, { wrap: false, shiftKey: e.shiftKey });
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- selection + find; link/sheet helpers stay per-render
  }, [
    editingCell,
    findOpen,
    activeCell,
    cellRange,
    pickedCells,
    selectedFieldIds,
    selectedRowIds,
    effectiveSelectedRowId,
    selectedFieldId,
    gridRowIds,
    gridFieldIds,
    visibleCount,
    visibleRows.length,
    displayRows.length,
  ]);

  useEffect(() => {
    if (!linkUi) return;
    const onDown = (e: PointerEvent) => {
      const t = e.target;
      if (!(t instanceof Element)) return;
      if (t.closest("[data-design-chrome]")) return;
      if (t.closest("[data-sheet-link]")) return;
      setLinkUi(null);
    };
    window.addEventListener("pointerdown", onDown, true);
    return () => window.removeEventListener("pointerdown", onDown, true);
  }, [linkUi]);

  // Type into a focused cell (including empty pads) to start editing.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (sheetKeepAliveIsParked()) return;
      if (editingCell) return;
      if (!activeCell) return;
      if (findOpen && document.activeElement === findInputRef.current) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key.length !== 1) return;
      // Period, comma, minus, and other punctuation start an edit (12.5, -3).
      const t = e.target;
      if (
        t instanceof HTMLElement &&
        t.closest(
          "input:not([readonly]), textarea, select, [contenteditable='true']",
        )
      ) {
        return;
      }
      e.preventDefault();
      beginEdit(activeCell.rowId, activeCell.fieldId, { seed: e.key });
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- beginEdit is per-render
  }, [editingCell, activeCell, findOpen, session]);


  // A pin stays only on the row that asked for it. Another row drops it.
  useEffect(() => {
    if (!focusedMapRowId) return;
    if (focusedMapRowId === effectiveSelectedRowId) return;
    const clear = onClearRowMapFocusRef.current;
    if (!clear) return;
    const t = window.setTimeout(() => clear(), 0);
    return () => window.clearTimeout(t);
  }, [effectiveSelectedRowId, focusedMapRowId]);

  function cellsInIdLists(
    rows: readonly string[],
    cols: readonly string[],
    a: { rowId: string; fieldId: string },
    b: { rowId: string; fieldId: string },
  ): Array<{ rowId: string; fieldId: string }> {
    const r0 = rows.indexOf(a.rowId);
    const r1 = rows.indexOf(b.rowId);
    const c0 = cols.indexOf(a.fieldId);
    const c1 = cols.indexOf(b.fieldId);
    if (r0 < 0 || r1 < 0 || c0 < 0 || c1 < 0) return [];
    const out: Array<{ rowId: string; fieldId: string }> = [];
    for (const rowId of rows.slice(Math.min(r0, r1), Math.max(r0, r1) + 1)) {
      for (const fieldId of cols.slice(Math.min(c0, c1), Math.max(c0, c1) + 1)) {
        out.push({ rowId, fieldId });
      }
    }
    return out;
  }

  function cellsInSheetRect(
    a: { rowId: string; fieldId: string },
    b: { rowId: string; fieldId: string },
  ): Array<{ rowId: string; fieldId: string }> {
    return cellsInIdLists(
      gridRowIdsRef.current,
      gridFieldIdsRef.current,
      a,
      b,
    );
  }

  function collectCellsToClear(): Array<{ rowId: string; fieldId: string }> {
    const rows = gridRowIdsRef.current;
    const cols = gridFieldIdsRef.current;
    const dataCols = cols.filter((id) => parseSheetPadCol(id) == null);
    const dataRows = rows.filter((id) => parseSheetPadRow(id) == null);
    const picks = pickedCellsRef.current;
    if (picks?.length) {
      const out: Array<{ rowId: string; fieldId: string }> = [];
      for (const key of picks) {
        const parsed = parseSheetPickKey(key);
        if (parsed) out.push(parsed);
      }
      return out;
    }
    if (sheetSelectedRef.current) {
      const out: Array<{ rowId: string; fieldId: string }> = [];
      for (const rowId of dataRows) {
        for (const fieldId of dataCols) out.push({ rowId, fieldId });
      }
      return out;
    }
    const range = cellRangeRef.current;
    if (range) return cellsInSheetRect(range.a, range.b);
    const selectedRows = selectedRowIdsRef.current.filter(Boolean);
    if (selectedRows.length && !selectedFieldIdsRef.current.length) {
      const out: Array<{ rowId: string; fieldId: string }> = [];
      for (const rowId of selectedRows) {
        if (parseSheetPadRow(rowId) != null) continue;
        for (const fieldId of dataCols) out.push({ rowId, fieldId });
      }
      return out;
    }
    const selectedCols = selectedFieldIdsRef.current.filter(
      (id) => parseSheetPadCol(id) == null,
    );
    if (selectedCols.length) {
      const out: Array<{ rowId: string; fieldId: string }> = [];
      for (const rowId of dataRows) {
        for (const fieldId of selectedCols) out.push({ rowId, fieldId });
      }
      return out;
    }
    const active = activeCellRef.current;
    return active ? [active] : [];
  }

  /** One session write so Undo restores the whole clear. */
  function clearSelectedCellContents(): boolean {
    if (refuseViewLockedSheet()) return false;
    if (readOnly) {
      onWriteAttempt?.();
      return false;
    }
    const cells = collectCellsToClear();
    if (!cells.length) return false;
    const result = blankSheetCells(sessionRef.current, cells);
    if (!result.cleared) {
      if (result.locked) onToastRef.current?.("That column is locked");
      return false;
    }
    emitChange(result.session);
    return true;
  }
  const clearSelectedRef = useLatestRef(clearSelectedCellContents);

  function sheetKeepAliveIsParked(): boolean {
    return document.querySelector("[data-sheets-keep-alive='parked']") != null;
  }

  function sheetKeyIsTyping(t: EventTarget | null): boolean {
    if (editingCell) return true;
    if (findOpen && document.activeElement === findInputRef.current) return true;
    if (!(t instanceof HTMLElement)) return false;
    if (t.closest("[data-edit-cell]")) return true;
    const editable = t.closest(
      "input:not([readonly]), textarea, select, [contenteditable='true']",
    );
    if (!(editable instanceof HTMLElement)) return false;
    if (commentOpen) return true;
    const style = window.getComputedStyle(editable);
    const leftover =
      style.display === "none" ||
      style.visibility === "hidden" ||
      style.opacity === "0" ||
      editable.getAttribute("aria-hidden") === "true" ||
      (editable.tabIndex < 0 && editable.offsetParent === null);
    if (leftover) return false;
    return true;
  }

  function focusSheetGrid() {
    rootRef.current?.focus({ preventScroll: true });
  }

  // Delete / Backspace on a selected column removes that column. A focused
  // cell inside it must not turn the delete into a value clear that leaves
  // the column behind as Column N. A cell range with no column selected
  // still clears those cells.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (sheetKeepAliveIsParked()) return;
      if (e.key !== "Delete" && e.key !== "Backspace") return;
      if (sheetKeyIsTyping(e.target)) return;
      const hasPicks = Boolean(pickedCellsRef.current?.length);
      const colIds = selectedFieldIdsRef.current.filter(
        (id) => parseSheetPadCol(id) == null,
      );
      const range = cellRangeRef.current;
      const rangeStaysInColumns =
        !range ||
        (colIds.includes(range.a.fieldId) &&
          colIds.includes(range.b.fieldId));
      const deleteColumns =
        colIds.length > 0 &&
        rangeStaysInColumns &&
        !hasPicks &&
        !sheetSelectedRef.current;
      if (deleteColumns) {
        e.preventDefault();
        e.stopPropagation();
        const cur = sessionRef.current;
        let next = cur;
        let removed = 0;
        for (const id of colIds) {
          const after = removeSheetOutputField(next, id);
          if (after !== next) removed += 1;
          next = after;
        }
        if (next === cur) {
          onToastRef.current?.("That column can’t be deleted");
          return;
        }
        onChangeRef.current(next);
        onSelectFieldRef.current?.(null);
        setLocalSelectedIds([]);
        setEditingCell(null);
        setActiveCell(null);
        onToastRef.current?.(
          removed === 1 ? "Deleted column" : `Deleted ${removed} columns`,
        );
        return;
      }
      const targets = collectCellsToClear();
      if (!targets.length) return;
      e.preventDefault();
      e.stopPropagation();
      clearSelectedRef.current();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [editingCell, findOpen, readOnly, commentOpen]);

  useEffect(() => {
    const inDraft = (t: EventTarget | null) =>
      t instanceof HTMLElement &&
      t.closest(
        "input:not([readonly]), textarea, select, [contenteditable='true']",
      );

    function copySelectedColumns(): string | null {
      if (editingCell) return null;
      const sessionNow = sessionRef.current;
      const picks = pickedCellsRef.current;
      const range =
        cellRangeRef.current ||
        (activeCellRef.current
          ? { a: activeCellRef.current, b: activeCellRef.current }
          : null);
      const rows = gridRowIdsRef.current;
      const cols = gridFieldIdsRef.current;
      const formulaRowsNow = () => {
        const data = displayRowsRef.current.map((row) => row.id);
        const pads = rows.filter(
          (id) => parseSheetPadRow(id) != null && !data.includes(id),
        );
        return [...data, ...pads];
      };
      const cellText = (rowId: string, fieldId: string) => {
        const formula = sheetArithmeticFormulaText(
          sessionNow,
          sessionNow.manualValues?.[rowId]?.[fieldId],
        );
        if (formula) return formula;
        const field = sessionNow.outputFields.find((f) => f.id === fieldId);
        if (isSheetTitleRow(rowId)) {
          return field ? fieldHeaderLabel(field) : "";
        }
        if (!field) return "";
        const row = displayRowsRef.current.find((r) => r.id === rowId);
        if (!row) return "";
        return String(
          formatSheetCellDisplay(
            resolveSheetCellValue(
              field,
              row,
              sessionNow.manualValues,
              sessionNow.aiSuggestions,
              sessionNow,
            ),
            field,
          ),
        );
      };
      const writeClip = (
        tsv: string,
        origin?: { rowId: string; fieldId: string },
      ) => {
        if (origin) {
          const row = formulaRowsNow().indexOf(origin.rowId);
          const col = cols.indexOf(origin.fieldId);
          formulaCopyRef.current =
            row >= 0 && col >= 0 ? { tsv, row, col } : null;
        } else {
          formulaCopyRef.current = null;
        }
        if (navigator.clipboard?.writeText) {
          void navigator.clipboard.writeText(tsv).catch(() => undefined);
        }
        return tsv;
      };
      const dataCols = cols.filter((id) => parseSheetPadCol(id) == null);
      if (sheetSelectedRef.current && dataCols.length) {
        const dataRows = displayRowsRef.current.map((r) => r.id);
        if (dataRows.length) {
          const tsv = formatSheetTsvGrid(
            dataRows.map((rowId) =>
              dataCols.map((fieldId) => cellText(rowId, fieldId)),
            ),
          );
          const originRow = dataRows[0];
          const originCol = dataCols[0];
          return writeClip(
            tsv,
            originRow && originCol
              ? { rowId: originRow, fieldId: originCol }
              : undefined,
          );
        }
      }
      const selectedRows = selectedRowIdsRef.current.filter(Boolean);
      if (
        selectedRows.length &&
        !selectedFieldIdsRef.current.length &&
        dataCols.length
      ) {
        const rowTsv = formatSheetTsvGrid(
          selectedRows.map((rowId) =>
            dataCols.map((fieldId) => cellText(rowId, fieldId)),
          ),
        );
        const originRow = selectedRows[0];
        const originCol = dataCols[0];
        return writeClip(
          rowTsv,
          originRow && originCol
            ? { rowId: originRow, fieldId: originCol }
            : undefined,
        );
      }
      const copyCellsNotColumns =
        Boolean(picks?.length) ||
        Boolean(cellRangeRef.current) ||
        (Boolean(activeCellRef.current) &&
          !selectedFieldIdsRef.current.length);
      if (picks?.length && copyCellsNotColumns) {
        let rLo = Infinity;
        let rHi = -1;
        let cLo = Infinity;
        let cHi = -1;
        const set = new Set(picks);
        for (const key of picks) {
          const parsed = parseSheetPickKey(key);
          if (!parsed) continue;
          const ri = rows.indexOf(parsed.rowId);
          const ci = cols.indexOf(parsed.fieldId);
          if (ri < 0 || ci < 0) continue;
          rLo = Math.min(rLo, ri);
          rHi = Math.max(rHi, ri);
          cLo = Math.min(cLo, ci);
          cHi = Math.max(cHi, ci);
        }
        if (rHi >= rLo && cHi >= cLo) {
          const tsv = formatSheetTsvGrid(
            rows.slice(rLo, rHi + 1).map((rowId) =>
              cols
                .slice(cLo, cHi + 1)
                .map((fieldId) =>
                  set.has(`${rowId}:${fieldId}`) ? cellText(rowId, fieldId) : "",
                ),
            ),
          );
          const originRow = rows[rLo];
          const originCol = cols[cLo];
          return writeClip(
            tsv,
            originRow && originCol
              ? { rowId: originRow, fieldId: originCol }
              : undefined,
          );
        }
      }
      if (range && copyCellsNotColumns) {
        const r0 = rows.indexOf(range.a.rowId);
        const r1 = rows.indexOf(range.b.rowId);
        const c0 = cols.indexOf(range.a.fieldId);
        const c1 = cols.indexOf(range.b.fieldId);
        if (r0 >= 0 && r1 >= 0 && c0 >= 0 && c1 >= 0) {
          const rowIds = rows.slice(Math.min(r0, r1), Math.max(r0, r1) + 1);
          const fieldIds = cols.slice(Math.min(c0, c1), Math.max(c0, c1) + 1);
          if (rowIds.length && fieldIds.length) {
            const tsv = formatSheetTsvGrid(
              rowIds.map((rowId) =>
                fieldIds.map((fieldId) => cellText(rowId, fieldId)),
              ),
            );
            const originRow = rowIds[0];
            const originCol = fieldIds[0];
            return writeClip(
              tsv,
              originRow && originCol
                ? { rowId: originRow, fieldId: originCol }
                : undefined,
            );
          }
        }
      }
      formulaCopyRef.current = null;
      const selected = selectedFieldIdsRef.current.filter((id) =>
        sessionNow.outputFields.some((f) => f.id === id),
      );
      if (!selected.length) return null;
      const ids = selected;
      const rowsNow = displayRowsRef.current;
      const columns = ids.map((id) => {
        const field = sessionNow.outputFields.find((f) => f.id === id)!;
        return {
          name: field.name,
          alias: field.alias || field.name,
          type: field.type,
          values: rowsNow.map((row) => {
            const v = resolveSheetCellValue(
              field,
              row,
              sessionNow.manualValues,
              sessionNow.aiSuggestions,
              sessionNow,
            );
            if (v == null || v === "") return null;
            return v;
          }),
        };
      });
      const clip = { columns };
      const tsv = setSheetColumnClipboard(clip);
      if (tsv && navigator.clipboard?.writeText) {
        void navigator.clipboard.writeText(tsv).catch(() => undefined);
      }
      onToastRef.current?.(
        ids.length === 1
          ? `Copied ${columns[0]?.alias || "column"}`
          : `Copied ${ids.length} columns`,
      );
      return tsv;
    }

    function parsePastedCell(raw: string): string | number | boolean {
      return parseSheetTypedCellValue(raw);
    }

    function pasteCells(text: string): boolean {
      if (editingCell || readOnly) return false;
      if (sheetIsViewLocked(sessionRef.current)) return false;
      const start = sheetSelectedRef.current
        ? {
            rowId:
              displayRowsRef.current.find((r) => !isSheetTitleRow(r.id))
                ?.id ||
              displayRowsRef.current[0]?.id ||
              gridRowIdsRef.current[0] ||
              "",
            fieldId:
              gridFieldIdsRef.current.find(
                (id) => parseSheetPadCol(id) == null,
              ) ||
              gridFieldIdsRef.current[0] ||
              "",
          }
        : cellRangeRef.current?.a || activeCellRef.current;
      if (!start) return false;
      const rows = gridRowIdsRef.current;
      const cols = gridFieldIdsRef.current;
      const r0 = rows.indexOf(start.rowId);
      const c0 = cols.indexOf(start.fieldId);
      if (r0 < 0 || c0 < 0) return false;
      const grid = parseSheetPasteGrid(text);
      if (!grid.length) return false;
      const formulaRows = [
        ...displayRowsRef.current.map((row) => row.id),
        ...rows.filter(
          (id) =>
            parseSheetPadRow(id) != null &&
            !displayRowsRef.current.some((row) => row.id === id),
        ),
      ];
      const remembered = formulaCopyRef.current;
      const canShift = Boolean(
        remembered &&
          remembered.tsv.trim() === text.trim() &&
          remembered.row >= 0 &&
          remembered.col >= 0,
      );
      const destRow = formulaRows.indexOf(start.rowId);
      const destCol = cols.indexOf(start.fieldId);
      const dRow =
        canShift && remembered && destRow >= 0 ? destRow - remembered.row : 0;
      const dCol =
        canShift && remembered && destCol >= 0 ? destCol - remembered.col : 0;
      const sessionNow = sessionRef.current;
      const dataRowIds = displayRowsRef.current
        .map((row) => row.id)
        .filter((id) => !isSheetTitleRow(id));
      const fieldIds = cols.filter(
        (id) => id !== STATUS_COL_KEY && parseSheetPadCol(id) == null,
      );
      const shownDataCount = rows.filter(
        (id) => !isSheetTitleRow(id) && parseSheetPadRow(id) == null,
      ).length;
      const expanded = expandSheetForPaste(sessionNow, {
        anchorRowId: start.rowId,
        anchorFieldId: start.fieldId,
        grid,
        dataRowIds,
        fieldIds,
        shownDataCount,
        statusFieldId: STATUS_COL_KEY,
      });
      let next = expanded.session;
      const manual: SheetSession["manualValues"] = {
        ...(next.manualValues || {}),
      };
      const knownFields = new Set(next.outputFields.map((field) => field.id));
      const lockedFields = new Set(
        next.outputFields
          .filter((field) => sheetCellWriteLocked(next, field.id))
          .map((field) => field.id),
      );
      let changed = 0;
      let skippedLock = 0;
      for (let ri = 0; ri < expanded.grid.length; ri++) {
        const rowId = expanded.rowIds[ri] || "";
        if (!rowId) continue;
        const cells = expanded.grid[ri] || [];
        for (let ci = 0; ci < cells.length; ci++) {
          const fieldId = expanded.fieldIds[ci] || "";
          if (!fieldId || !knownFields.has(fieldId)) continue;
          const raw = cells[ci] ?? "";
          if (lockedFields.has(fieldId)) {
            skippedLock += 1;
            continue;
          }
          const pastedFormula = isSheetFormulaDraft(raw.trim())
            ? shiftSheetFormula(raw.trim(), dCol, dRow)
            : null;
          if (pastedFormula) {
            const headerId = sheetHeaderRowId(next);
            if (isSheetTitleRow(rowId) || (headerId && headerId === rowId)) {
              continue;
            }
          }
          if (isSheetTitleRow(rowId)) {
            const field = next.outputFields.find((item) => item.id === fieldId);
            if (!field) continue;
            const named = raw.trim();
            next = updateSheetOutputField(next, fieldId, {
              alias: raw === "" ? field.name : raw,
              ...(named ? { name: named } : null),
            });
            changed += 1;
            continue;
          }
          const prevRow = { ...(manual[rowId] || {}) };
          if (raw === "") {
            if (prevRow[fieldId] == null) continue;
            delete prevRow[fieldId];
            if (Object.keys(prevRow).length === 0) delete manual[rowId];
            else manual[rowId] = prevRow;
          } else if (pastedFormula) {
            manual[rowId] = { ...prevRow, [fieldId]: pastedFormula };
          } else {
            manual[rowId] = { ...prevRow, [fieldId]: parsePastedCell(raw) };
          }
          changed += 1;
        }
      }
      const grew = expanded.session !== sessionNow;
      if (!changed && !grew) {
        if (expanded.truncated && expanded.limit) {
          onToastRef.current?.(sheetPasteLimitLabel(expanded.limit));
          return true;
        }
        if (skippedLock) onToastRef.current?.("Those columns are locked");
        return false;
      }
      next = { ...next, manualValues: manual };
      onChangeRef.current(next);
      const countLabel =
        changed === 1 ? "Pasted" : `Pasted ${changed.toLocaleString("en-US")} cells`;
      onToastRef.current?.(
        expanded.truncated && expanded.limit
          ? `${countLabel}. ${sheetPasteLimitLabel(expanded.limit)}`
          : countLabel,
      );
      return true;
    }

    function clearCopiedCells(): boolean {
      return clearSelectedRef.current();
    }

    function pasteColumns(text: string): boolean {
      if (editingCell || readOnly) return false;
      if (sheetSelectedRef.current) return pasteCells(text);
      const copyCellsNotColumns =
        Boolean(pickedCellsRef.current?.length) ||
        Boolean(cellRangeRef.current) ||
        (Boolean(activeCellRef.current) &&
          !selectedFieldIdsRef.current.length);
      if (copyCellsNotColumns || !selectedFieldIdsRef.current.length) {
        return pasteCells(text);
      }
      const fromTsv = parseSheetColumnClipboardTsv(text);
      const stored = getSheetColumnClipboard();
      const storedTsv = stored ? formatSheetColumnClipboardTsv(stored) : "";
      const clip =
        stored && (!text || text === storedTsv) ? stored : fromTsv;
      if (!clip?.columns.length) return false;
      const sessionNow = sessionRef.current;
      const selected = selectedFieldIdsRef.current.filter((id) =>
        sessionNow.outputFields.some((f) => f.id === id),
      );
      const insertAfterFieldId = selected.length
        ? selected[selected.length - 1]
        : activeCellRef.current?.fieldId &&
            sessionNow.outputFields.some(
              (f) => f.id === activeCellRef.current?.fieldId,
            )
          ? activeCellRef.current.fieldId
          : null;
      const result = pasteSheetColumns(sessionNow, clip, {
        insertAfterFieldId,
        targetRowIds: displayRowsRef.current.map((r) => r.id),
      });
      if (!result.fieldIds.length) return false;
      onChangeRef.current(result.session);
      onSelectFieldRef.current?.(result.fieldIds[0] || null);
      onToastRef.current?.(
        result.fieldIds.length === 1
          ? "Pasted column"
          : `Pasted ${result.fieldIds.length} columns`,
      );
      return true;
    }

    copyMenuRef.current = copySelectedColumns;
    pasteMenuRef.current = pasteColumns;

    const sheetClipboardBlocked = (t: EventTarget | null) =>
      Boolean(findOpen && document.activeElement === findInputRef.current) ||
      Boolean(inDraft(t));

    const onCopy = (e: ClipboardEvent) => {
      if (sheetKeepAliveIsParked()) return;
      if (sheetClipboardBlocked(e.target)) return;
      const tsv = copySelectedColumns();
      if (tsv == null) return;
      e.preventDefault();
      e.stopPropagation();
      e.clipboardData?.setData("text/plain", tsv);
      focusSheetGrid();
    };
    const onPaste = (e: ClipboardEvent) => {
      if (sheetKeepAliveIsParked()) return;
      if (sheetClipboardBlocked(e.target)) return;
      const text = e.clipboardData?.getData("text/plain") || "";
      if (!pasteColumns(text)) return;
      e.preventDefault();
      e.stopPropagation();
    };
    const onCut = (e: ClipboardEvent) => {
      if (sheetKeepAliveIsParked()) return;
      if (sheetClipboardBlocked(e.target)) return;
      const tsv = copySelectedColumns();
      if (tsv == null) return;
      e.preventDefault();
      e.stopPropagation();
      e.clipboardData?.setData("text/plain", tsv);
      clearCopiedCells();
      focusSheetGrid();
    };
    const onKey = (e: KeyboardEvent) => {
      if (sheetKeepAliveIsParked()) return;
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      if (sheetClipboardBlocked(e.target)) return;
      if (e.shiftKey) return;
      if (e.key.toLowerCase() !== "c") return;
      const tsv = copySelectedColumns();
      if (tsv == null) return;
      void navigator.clipboard?.writeText(tsv).catch(() => undefined);
      focusSheetGrid();
    };
    window.addEventListener("copy", onCopy, true);
    window.addEventListener("cut", onCut, true);
    window.addEventListener("paste", onPaste, true);
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("copy", onCopy, true);
      window.removeEventListener("cut", onCut, true);
      window.removeEventListener("paste", onPaste, true);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [editingCell, findOpen, readOnly]);

  useEffect(() => {
    if (!mapSelectRowId || !mapSelectToken) return;
    const idx = displayRows.findIndex((r) => r.id === mapSelectRowId);
    const t = window.setTimeout(() => {
    setEditingCell(null);
    setSelectedRowId(mapSelectRowId);
    if (!loadAll && idx >= 0 && idx + 1 > visibleCount) {
      setVisibleCount(
        Math.min(
          displayRows.length,
          Math.max(idx + 1, visibleCount + ROW_PAGE),
        ),
      );
    }
      window.setTimeout(() => {
        scrollRowIntoViewRef.current(mapSelectRowId);
    }, 40);
    }, 0);
    return () => window.clearTimeout(t);
  }, [mapSelectRowId, mapSelectToken, displayRows, visibleCount, loadAll]);

  const counts = useMemo(() => {
    const c = { matched: 0, only_a: 0, only_b: 0, single: 0 };
    for (const r of activeRows) c[r.matchStatus] += 1;
    return c;
  }, [activeRows]);

  const pendingForSelected = selectedFieldId
    ? Object.values(session.aiSuggestions || {}).filter(
        (f) => f?.[selectedFieldId] !== undefined,
      ).length
    : 0;

  function applyColumnWidthMode(mode: SheetColumnWidthMode) {
    const fitRows =
      mode === "content" && rows.length > WIDTH_FIT_SAMPLE
        ? rows.slice(0, WIDTH_FIT_SAMPLE)
        : rows;
    const next =
      mode === "content"
        ? buildContentFitWidths(orderedFields, fitRows, session, showStatus)
        : mode === "wide"
          ? buildWideEqualWidths(orderedFields, showStatus)
          : buildDefaultHeaderWidths(
              orderedFields,
              showStatus,
              session.statusFieldId,
            );
    widthsLiveRef.current = next;
    applyAllColDomWidthsRef.current(next);
    persistSheetView({ columnWidths: next, columnWidthMode: mode });
  }

  function cycleColumnWidths() {
    const idx = COLUMN_WIDTH_MODES.indexOf(columnWidthMode);
    const nextMode =
      COLUMN_WIDTH_MODES[(idx + 1) % COLUMN_WIDTH_MODES.length]!;
    applyColumnWidthMode(nextMode);
  }

  function styleRangeIsSingleCell() {
    if (!cellRange) return true;
    return (
      cellRange.a.rowId === cellRange.b.rowId &&
      cellRange.a.fieldId === cellRange.b.fieldId
    );
  }

  function realSelectedColumns() {
    return selectedFieldIds.filter(
      (id) =>
        parseSheetPadCol(id) == null &&
        session.outputFields.some((f) => f.id === id),
    );
  }

  function applySelectionStyle(patch: SheetCellStyle) {
    if (readOnly) return;
    const sessionNow = sessionRef.current;
    const fieldIds = orderedSheetOutputFields(sessionNow).map((f) => f.id);
    const picks = pickedCellsRef.current;
    const sheetOn = sheetSelectedRef.current;
    const range = cellRangeRef.current;
    const selectedRows = selectedRowIdsRef.current.filter(Boolean);
    const selectedCols = selectedFieldIdsRef.current.filter(
      (id) =>
        parseSheetPadCol(id) == null &&
        sessionNow.outputFields.some((f) => f.id === id),
    );
    const rangeIsSingle =
      !range ||
      (range.a.rowId === range.b.rowId && range.a.fieldId === range.b.fieldId);

    if (sheetOn) {
      if (!fieldIds.length) return;
      emitChange(applySheetFieldStyles(sessionNow, fieldIds, patch));
      return;
    }
    if (
      selectedCols.length &&
      !selectedRows.length &&
      !picks?.length &&
      rangeIsSingle
    ) {
      emitChange(applySheetFieldStyles(sessionNow, selectedCols, patch));
      return;
    }
    if (
      selectedRows.length &&
      !selectedCols.length &&
      !picks?.length &&
      rangeIsSingle
    ) {
      const rowIds = selectedRows.filter(
        (id) => parseSheetPadRow(id) == null,
      );
      const styleFields = [
        ...(showStatus ? [STATUS_COL_KEY] : []),
        ...fieldIds,
      ];
      if (!rowIds.length || !styleFields.length) return;
      const cells = rowIds.flatMap((rowId) =>
        styleFields.map((fieldId) => ({ rowId, fieldId })),
      );
      emitChange(applySheetRangeStyle(sessionNow, cells, patch));
      return;
    }
    if (picks?.length) {
      const cells = picks.flatMap((key) => {
        const parsed = parseSheetPickKey(key);
        if (!parsed) return [];
        if (parseSheetPadCol(parsed.fieldId) != null) return [];
        if (parseSheetPadRow(parsed.rowId) != null) return [];
        return [parsed];
      });
      if (!cells.length) return;
      emitChange(applySheetRangeStyle(sessionNow, cells, patch));
      return;
    }
    const focus =
      range ||
      (activeCellRef.current
        ? { a: activeCellRef.current, b: activeCellRef.current }
        : null);
    if (!focus) return;
    const cells = cellsInSheetRect(focus.a, focus.b);
    if (!cells.length) return;
    emitChange(applySheetRangeStyle(sessionNow, cells, patch));
  }
  const applySelectionStyleRef = useLatestRef(applySelectionStyle);

  /** One more or one fewer decimal place on the selected column(s). */
  function bumpDecimals(delta: number) {
    if (readOnly) return;
    const sessionNow = sessionRef.current;
    const selectedCols = selectedFieldIdsRef.current.filter(
      (id) =>
        parseSheetPadCol(id) == null &&
        sessionNow.outputFields.some((field) => field.id === id),
    );
    const activeId = activeCellRef.current?.fieldId;
    const ids = selectedCols.length
      ? selectedCols
      : activeId &&
          parseSheetPadCol(activeId) == null &&
          sessionNow.outputFields.some((field) => field.id === activeId)
        ? [activeId]
        : sheetSelectedRef.current
          ? orderedSheetOutputFields(sessionNow).map((field) => field.id)
          : [];
    if (!ids.length) return;
    let next = sessionNow;
    for (const id of ids) {
      const explicit = next.fieldStyles?.[id]?.decimals;
      let base = explicit;
      if (base == null) {
        const field = orderedFields.find((item) => item.id === id);
        base = 0;
        if (field) {
          for (const row of activeRows.slice(0, 40)) {
            if (isSheetTitleRow(row.id)) continue;
            const digits = fractionDigitsOf(
              sheetCellView(field, row, false).displayText,
            );
            if (digits != null) {
              base = digits;
              break;
            }
          }
        }
      }
      const d = Math.max(0, Math.min(10, base + delta));
      next = applySheetFieldStyles(next, [id], { decimals: d });
    }
    emitChange(next);
  }
  const bumpDecimalsRef = useLatestRef(bumpDecimals);

  function columnFace(
    fieldId: string,
    kind: "bold" | "italic",
  ): boolean | "mixed" {
    const field = session.fieldStyles?.[fieldId];
    const body =
      kind === "bold" ? field?.bold === true : field?.italic === true;
    const flags = new Set<boolean>();
    if (headerRoleRowId) {
      const style = resolveSheetCellStyle(session, headerRoleRowId, fieldId);
      flags.add(
        kind === "bold"
          ? sheetEffectiveBold(style, true)
          : style?.italic === true,
      );
    }
    flags.add(body);
    for (const [rowId, cells] of Object.entries(session.cellStyles || {})) {
      if (rowId === headerRoleRowId) continue;
      const value = cells[fieldId]?.[kind];
      if (value == null) continue;
      flags.add(value);
      if (flags.size > 1) return "mixed";
    }
    if (flags.size > 1) return "mixed";
    return flags.has(true);
  }

  function selectionFace(kind: "bold" | "italic"): boolean | "mixed" | null {
    const flags = new Set<boolean>();
    const add = (on: boolean | "mixed") => {
      if (on === "mixed") {
        flags.add(true);
        flags.add(false);
        return;
      }
      flags.add(on);
    };
    const at = (rowId: string, fieldId: string) => {
      if (parseSheetPadCol(fieldId) != null) return;
      if (parseSheetPadRow(rowId) != null) return;
      const style = resolveSheetCellStyle(session, rowId, fieldId);
      flags.add(
        kind === "bold"
          ? sheetEffectiveBold(style, rowId === headerRoleRowId)
          : style?.italic === true,
      );
    };
    if (sheetSelected) {
      for (const field of orderedFields) {
        add(columnFace(field.id, kind));
        if (flags.size > 1) break;
      }
    } else if (
      realSelectedColumns().length &&
      styleRangeIsSingleCell() &&
      !selectedRowIds.length &&
      !pickedCells?.length
    ) {
      for (const id of realSelectedColumns()) {
        add(columnFace(id, kind));
        if (flags.size > 1) break;
      }
    } else if (
      selectedRowIds.length &&
      styleRangeIsSingleCell() &&
      !pickedCells?.length
    ) {
      const ids = [
        ...(showStatus ? [STATUS_COL_KEY] : []),
        ...orderedFields.map((field) => field.id),
      ];
      for (const rowId of selectedRowIds) {
        for (const id of ids) at(rowId, id);
        if (flags.size > 1) break;
      }
    } else if (pickedCells?.length) {
      for (const key of pickedCells) {
        const parsed = parseSheetPickKey(key);
        if (parsed) at(parsed.rowId, parsed.fieldId);
        if (flags.size > 1) break;
      }
    } else if (cellRange || activeCell) {
      const focus = cellRange || {
        a: activeCell!,
        b: activeCell!,
      };
      for (const cell of cellsInIdLists(
        gridRowIds,
        gridFieldIds,
        focus.a,
        focus.b,
      )) at(cell.rowId, cell.fieldId);
    }
    if (!flags.size) return null;
    if (flags.size > 1) return "mixed";
    return flags.has(true);
  }

  const selectionBold = selectionFace("bold");
  const selectionItalic = selectionFace("italic");

  function toggleFace(kind: "bold" | "italic") {
    const current = kind === "bold" ? selectionBold : selectionItalic;
    applySelectionStyleRef.current({ [kind]: current !== true });
  }
  const toggleFaceRef = useLatestRef(toggleFace);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (sheetKeepAliveIsParked()) return;
      if (!e.isTrusted || e.altKey || e.shiftKey) return;
      if (!(e.ctrlKey || e.metaKey)) return;
      const key = e.key.toLowerCase();
      if (key !== "b" && key !== "i") return;
      const root = rootRef.current;
      const active = document.activeElement;
      if (!(active instanceof Node) || !root?.contains(active)) return;
      if (
        active instanceof HTMLElement &&
        active.closest("input, textarea, [contenteditable='true']") &&
        !active.closest("[data-edit-cell]")
      ) {
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      toggleFaceRef.current(key === "b" ? "bold" : "italic");
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [toggleFaceRef]);

  const selectionStylePreview = ((): SheetCellStyle | null => {
    if (sheetSelected) {
      const id = orderedFields[0]?.id;
      if (!id) return null;
      return (
        resolveSheetCellStyle(session, SHEET_TITLE_ROW_ID, id) ||
        session.fieldStyles?.[id] ||
        null
      );
    }
    const cols = realSelectedColumns();
    if (cols.length && !cellRange && !selectedRowIds.length && !pickedCells?.length) {
      const id = cols[0]!;
      return (
        resolveSheetCellStyle(session, SHEET_TITLE_ROW_ID, id) ||
        session.fieldStyles?.[id] ||
        null
      );
    }
    if (activeCell) {
      return (
        resolveSheetCellStyle(
          session,
          activeCell.rowId,
          activeCell.fieldId,
        ) || null
      );
    }
    return null;
  })();

  const selectionFontSize = ((): number | "mixed" | null => {
    const sizes = new Set<number>();
    const add = (n: number) => {
      sizes.add(n);
    };
    const sizeAt = (rowId: string, fieldId: string) =>
      resolveSheetCellStyle(session, rowId, fieldId)?.fontSize ??
      SHEET_FONT_SIZE_DEFAULT;
    const addCell = (rowId: string, fieldId: string) => {
      if (parseSheetPadCol(fieldId) != null) return;
      if (parseSheetPadRow(rowId) != null) return;
      add(sizeAt(rowId, fieldId));
    };
    const addColumn = (fieldId: string) => {
      add(session.fieldStyles?.[fieldId]?.fontSize ?? SHEET_FONT_SIZE_DEFAULT);
      if (sizes.size > 1) return;
      for (const cells of Object.values(session.cellStyles || {})) {
        const n = cells[fieldId]?.fontSize;
        if (n != null) add(n);
        if (sizes.size > 1) return;
      }
    };
    if (sheetSelected) {
      for (const f of orderedFields) {
        addColumn(f.id);
        if (sizes.size > 1) break;
      }
    } else if (
      realSelectedColumns().length &&
      !cellRange &&
      !selectedRowIds.length &&
      !pickedCells?.length
    ) {
      for (const id of realSelectedColumns()) {
        addColumn(id);
        if (sizes.size > 1) break;
      }
    } else if (
      selectedRowIds.length &&
      styleRangeIsSingleCell() &&
      !pickedCells?.length
    ) {
      for (const rowId of deletableRowIds(selectedRowIds)) {
        for (const f of orderedFields) {
          addCell(rowId, f.id);
          if (sizes.size > 1) break;
        }
        if (sizes.size > 1) break;
      }
    } else if (pickedCells?.length) {
      for (const key of pickedCells) {
        const parsed = parseSheetPickKey(key);
        if (parsed) addCell(parsed.rowId, parsed.fieldId);
        if (sizes.size > 1) break;
      }
    } else {
      const range =
        cellRange || (activeCell ? { a: activeCell, b: activeCell } : null);
      if (!range) return null;
      const b = rangeBounds(range.a, range.b);
      for (const rowId of b.rowIds) {
        for (const fieldId of b.fieldIds) {
          addCell(rowId, fieldId);
          if (sizes.size > 1) break;
        }
        if (sizes.size > 1) break;
      }
    }
    if (!sizes.size) return null;
    if (sizes.size > 1) return "mixed";
    return [...sizes][0]!;
  })();

  // These two lookups only depend on the row set and the schema, not on the
  // live selection, so compute them outside selectionStats — the React
  // Compiler memoizes them on displayRows / outputFields, so they are no
  // longer rebuilt over the whole dataset on every drag frame.
  const selectionRowById = new Map(displayRows.map((r) => [r.id, r]));
  const selectionFieldById = new Map(
    session.outputFields.map((f) => [f.id, f]),
  );
  const selectionStats = useMemo((): SheetSelectionStats | null => {
    if (sheetSelected) return null;
    const texts: string[] = [];
    const rowById = selectionRowById;
    const fieldById = selectionFieldById;
    const valueAt = (rowId: string, fieldId: string): string => {
      const field = fieldById.get(fieldId);
      if (!field) return "";
      if (isSheetTitleRow(rowId)) return fieldHeaderLabel(field);
      const row = rowById.get(rowId);
      if (!row) return "";
      return formatSheetCellDisplay(cellComparable(row, fieldId), field);
    };
    const addField = (rowId: string, fieldId: string) => {
      if (parseSheetPadCol(fieldId) != null) return;
      if (parseSheetPadRow(rowId) != null) return;
      texts.push(valueAt(rowId, fieldId));
    };
    const addStatus = (rowId: string) => {
      if (!showStatus) return;
      if (isSheetTitleRow(rowId)) {
        texts.push("Status");
        return;
      }
      if (parseSheetPadRow(rowId) != null) return;
      const row = rowById.get(rowId);
      if (!row) return;
      const label = sheetRowStatusLabel(row, matchRole);
      if (label) texts.push(label);
    };

    if (pickedCells?.length) {
      for (const key of pickedCells) {
        const parsed = parseSheetPickKey(key);
        if (parsed) addField(parsed.rowId, parsed.fieldId);
      }
    } else if (selectedFieldIds.length && !cellRange) {
      const ids = selectedFieldIds.filter(
        (id) =>
          parseSheetPadCol(id) == null &&
          orderedFields.some((f) => f.id === id),
      );
      for (const row of displayRows) {
        // A column's figures are about its values, not its header.
        if (isSheetTitleRow(row.id)) continue;
        for (const id of ids) addField(row.id, id);
      }
    } else if (effectiveSelectedRowId && !cellRange) {
      addStatus(effectiveSelectedRowId);
      for (const f of orderedFields) addField(effectiveSelectedRowId, f.id);
    } else if (cellRange || activeCell) {
      const a = cellRange?.a || activeCell;
      const b = cellRange?.b || activeCell;
      if (a && b) {
        const r0 = gridRowIds.indexOf(a.rowId);
        const r1 = gridRowIds.indexOf(b.rowId);
        const c0 = gridFieldIds.indexOf(a.fieldId);
        const c1 = gridFieldIds.indexOf(b.fieldId);
        if (r0 >= 0 && r1 >= 0 && c0 >= 0 && c1 >= 0) {
          const rowLo = Math.min(r0, r1);
          const rowHi = Math.max(r0, r1);
          const colLo = Math.min(c0, c1);
          const colHi = Math.max(c0, c1);
          for (const rowId of gridRowIds.slice(rowLo, rowHi + 1)) {
            if (!rowId) continue;
            for (const fieldId of gridFieldIds.slice(colLo, colHi + 1)) {
              if (!fieldId) continue;
              addField(rowId, fieldId);
            }
          }
        } else {
          addField(a.rowId, a.fieldId);
        }
      }
    }
    const stats = summarizeSheetSelectionValues(texts);
    if (stats) return stats;
    if (
      pickedCells?.length ||
      (selectedFieldIds.length && !cellRange) ||
      (effectiveSelectedRowId && !cellRange) ||
      cellRange ||
      activeCell
    ) {
      return {
        sum: null,
        avg: null,
        min: null,
        max: null,
        count: 0,
        countNumbers: 0,
      };
    }
    return null;
  }, [
    displayRows,
    session,
    selectionRowById,
    selectionFieldById,
    showStatus,
    matchRole,
    sheetSelected,
    pickedCells,
    selectedFieldIds,
    cellRange,
    effectiveSelectedRowId,
    activeCell,
    gridFieldIdsKey,
    gridRowIdsKey,
  ]);

  function liveColumnFieldId(): string | null {
    const selected = selectedFieldIdsRef.current;
    for (let i = selected.length - 1; i >= 0; i--) {
      const id = selected[i];
      if (id && parseSheetPadCol(id) == null) return id;
    }
    const activeId = activeCellRef.current?.fieldId;
    if (activeId && parseSheetPadCol(activeId) == null) return activeId;
    return null;
  }

  const chromePublishKey = [
    loadState,
    visibleCount,
    loadAll,
    displayRows.length,
    activeRows.length,
    rowsComplete,
    counts.matched,
    counts.only_a,
    counts.only_b,
    showStatus,
    columnWidthMode,
    viewBusy,
    selectedFieldId,
    selectedFieldIds.join(","),
    activeCell?.fieldId ?? "",
    emptyColCount,
    sortFieldId,
    sortDir,
    sheetHasGeo,
    columnFilters
      .map((filter) =>
        [
          filter.fieldId,
          filter.conditionOp,
          filter.conditionValue,
          filter.conditionValue2,
          filter.excludedValues.join("\0"),
        ].join(":"),
      )
      .join("|"),
    hiddenFieldIds.join(","),
    pendingForSelected,
    effectiveSelectedRowId,
    selectedRowIds.join(","),
    sheetHeaderRowId(session) ?? "",
    session.outputFields
      .map((field) => `${field.id}:${field.geoRole || ""}`)
      .join(","),
    selectedRowHasCoords,
    error,
    Boolean(aiBusy),
    cellRange
      ? `${cellRange.a.rowId}:${cellRange.a.fieldId}:${cellRange.b.rowId}:${cellRange.b.fieldId}`
      : "",
    pickedCells?.join(",") ?? "",
    sheetSelected,
    activeCell ? `${activeCell.rowId}:${activeCell.fieldId}` : "",
    selectionStats
      ? [
          selectionStats.sum,
          selectionStats.avg,
          selectionStats.min,
          selectionStats.max,
          selectionStats.count,
          selectionStats.countNumbers,
        ].join(":")
      : "",
    pinIds.join(","),
    frozenThrough,
    zoomPct,
    normalizeSheetTextWrap(selectionStylePreview?.wrap),
    selectionStylePreview?.fontSize ?? "",
    selectionStylePreview?.fill ?? "",
    selectionStylePreview?.color ?? "",
    selectionStylePreview?.align ?? "",
    selectionStylePreview?.format ?? "",
    selectionFontSize === "mixed" ? "mixed" : String(selectionFontSize ?? ""),
  ].join("|");

  useEffect(() => {
    if (!onChromeChange) return;
    const sortTarget = columnActionFieldId();
    const selectedSortDir =
      sortTarget && sortFieldId === sortTarget ? sortDir : null;
    const id = window.setTimeout(() => {
    onChromeChange({
      loadState,
      visible: rowWindow,
      total: displayRows.length,
      allRows: activeRows,
      rowsComplete,
      getOpRows: () => activeRowsRef.current,
      getFillRows: () =>
        displayRowsRef.current.filter((r) => !isSheetTitleRow(r.id)),
      matched: counts.matched,
      onlyA: counts.only_a,
      onlyB: counts.only_b,
      showStatus,
      columnWidthMode,
      cycleColumnWidths,
      viewBusy,
      selectedFieldId,
      activeFieldId: activeCell?.fieldId ?? null,
      emptyColCount,
      clearSelection: () => {
        paintRibbonLive(null, !readOnly);
        onRibbonLiveRef.current?.(null);
        selectedFieldIdsRef.current = [];
        activeCellRef.current = null;
        cellRangeRef.current = null;
        selectField(null);
        setSelectedRowId(null);
        setActiveCell(null);
        setEditingCell(null);
        setCellRange(null);
        setPickedCells(null);
        setSheetSelected(false);
      },
      sortDir: selectedSortDir,
      sortFieldId,
      sheetSortDir: sortDir,
      sheetHasGeo,
      sortAsc: () => {
        const fieldId = liveColumnFieldId();
        if (!fieldId) return;
        persistSheetView({ sortFieldId: fieldId, sortDir: "asc" });
      },
      sortDesc: () => {
        const fieldId = liveColumnFieldId();
        if (!fieldId) return;
        persistSheetView({ sortFieldId: fieldId, sortDir: "desc" });
      },
      applySort: (fieldId, dir = "asc") => {
        if (!fieldId || parseSheetPadCol(fieldId) != null) {
          persistSheetView({ sortFieldId: null, sortDir: "asc" });
          return;
        }
        persistSheetView({ sortFieldId: fieldId, sortDir: dir });
      },
      clearSort: () => {
        persistSheetView({ sortFieldId: null, sortDir: "asc" });
      },
      columnFilter,
      columnFilters,
      loadFilterUniqueValues,
      filterActive: sheetStackedFiltersAreActive(columnFilters),
      applyColumnFilter: (next) => {
        const fieldId = next?.fieldId || liveColumnFieldId();
        if (next && (!fieldId || parseSheetPadCol(fieldId) != null)) return;
        persistSheetView({
          columnFilters: upsertSheetColumnFilter(
            sessionRef.current.sheetView?.columnFilters || [],
            next,
            fieldId,
          ),
        });
      },
      applyColumnFilters: (next) => {
        persistSheetView({
          columnFilters: next.filter((filter) =>
            sheetColumnFilterIsActive(filter),
          ),
        });
      },
      clearFilter: () => {
        persistSheetView({ columnFilters: [] });
      },
      resetSheetChrome: () => {
        const headerId = sheetHeaderRowId(sessionRef.current);
        const headerIdx = headerId
          ? visibleRows.findIndex((row) => row.id === headerId)
          : -1;
        const defaults = buildDefaultHeaderWidths(
          orderedFields,
          showStatus,
          sessionRef.current.statusFieldId,
        );
        widthsLiveRef.current = {};
        applyAllColDomWidthsRef.current(defaults);
        const cleared = clearSheetWrapStyles(sessionRef.current);
        emitChange(
          updateSheetView(cleared, {
            columnFilters: [],
            pinnedFieldIds: [],
            frozenThrough: headerIdx >= 0 ? headerIdx + 1 : 0,
            columnWidths: {},
            columnWidthMode: "header",
          }),
        );
      },
      hiddenFieldIds,
      hasHiddenColumns: hiddenFieldIds.length > 0,
      canHideSelected: (() => {
        if (!selectionIsFullColumn()) return false;
        const hideable = selectedFieldIds.some((id) => {
          if (hiddenSet.has(id) || parseSheetPadCol(id) != null) return false;
          return (
            id === STATUS_COL_KEY ||
            orderedFields.some((f) => f.id === id)
          );
        });
        const onBar = selectedFieldIds.some((id) => hiddenSet.has(id));
        return hideable && !onBar;
      })(),
      canUnhideSelected: (() => {
        if (!selectionIsFullColumn()) return false;
        const hideable = selectedFieldIds.some((id) => {
          if (hiddenSet.has(id) || parseSheetPadCol(id) != null) return false;
          return (
            id === STATUS_COL_KEY ||
            orderedFields.some((f) => f.id === id)
          );
        });
        const onBar = selectedFieldIds.some((id) => hiddenSet.has(id));
        return onBar && !hideable;
      })(),
      hideSelectedColumns: () => {
        const focusColIds = selectedFieldIdsRef.current;
        const ids = focusColIds.filter(
          (id) =>
            id === STATUS_COL_KEY ||
            sessionRef.current.outputFields.some((f) => f.id === id),
        );
        if (!ids.length) return;
        const prev = sessionRef.current.sheetView?.hiddenFieldIds || [];
        const next = new Set(prev);
        for (const id of ids) next.add(id);
        const visible =
          (showStatus ? 1 : 0) +
          sessionRef.current.outputFields.length -
          next.size;
        if (visible < 1) {
          onToastRef.current?.("Keep at least one column visible");
        } else {
          persistSheetView({ hiddenFieldIds: [...next] });
        }
        setCellRange(null);
        setPickedCells(null);
        setSheetSelected(false);
        setSelectedRowId(null);
        const fields = onSelectFieldsRef.current;
        if (fields) fields(ids);
        else onSelectFieldRef.current?.(ids[0] || null);
        const rowId =
          activeCellRef.current?.rowId ||
          displayRowsRef.current[0]?.id ||
          null;
        if (rowId && ids[0]) {
          setActiveCell({ rowId, fieldId: ids[0] });
        }
      },
      unhideSelectedColumns: () => {
        const focusColIds = selectedFieldIdsRef.current;
        if (!focusColIds.length) return;
        const drop = new Set(focusColIds);
        persistSheetView({
          hiddenFieldIds: (
            sessionRef.current.sheetView?.hiddenFieldIds || []
          ).filter((id) => !drop.has(id)),
        });
      },
      unhideAllColumns: () => {
        persistSheetView({ hiddenFieldIds: [] });
      },
      applyHiddenFieldIds: (ids) => {
        persistSheetView({
          hiddenFieldIds: ids
            .filter((id) => String(id || "").trim())
            .map(String),
        });
      },
      pendingSuggestions: pendingForSelected,
      acceptPending: () => {
        if (!selectedFieldId) return;
        emitChange(
          acceptAllSheetSuggestionsForField(
            sessionRef.current,
            selectedFieldId,
          ),
        );
      },
      clearPending: () => {
        if (!selectedFieldId) return;
        emitChange(
          clearSheetSuggestionsForField(sessionRef.current, selectedFieldId),
        );
      },
      selectedRowId: effectiveSelectedRowId,
      selectedRowHasCoords,
      viewSelectedOnMap: () => {
        const id = selectedRowIdRef.current;
        const coords = selectedRowCoordsRef.current;
        const focus = onFocusRowOnMapRef.current;
        if (!id || !coords || !focus) return;
        focus({
          lng: coords.lng,
          lat: coords.lat,
          rowId: id,
        });
      },
      selectedRowIds,
      canDeleteSelectedRows: deletableRowIds(selectedRowIds).length > 0,
      removeSelectedRow: () => {
        const ids = deletableRowIds(selectedRowIdsRef.current);
        if (!ids.length) return;
        const drop = new Set(ids);
        const next = excludeSheetRows(sessionRef.current, ids);
        onChangeRef.current(next);
        if (projectId) {
          dropSheetRowsCacheIds(
            sheetRowsCacheKey(projectId, sessionRef.current),
            ids,
          );
        }
        setSelectedRowId(null);
        setLocalSelectedIds([]);
        setEditingCell(null);
        setRows((prev) => {
          const filtered = prev.filter((r) => !drop.has(r.id));
          scheduleRowsReady(filtered);
          return filtered;
        });
        if (
          focusedMapRowIdRef.current &&
          drop.has(focusedMapRowIdRef.current)
        ) {
          onClearRowMapFocusRef.current?.();
        }
        onToastRef.current?.(
          ids.length === 1
            ? "Removed from dataset"
            : `Removed ${ids.length} rows`,
        );
      },
      canToggleHeader:
        Boolean(singleHeaderCandidate()) && !headerRoleNote(),
      headerRoleActive:
        singleHeaderCandidate() === sheetHeaderRowId(session),
      headerRoleNote: headerRoleNote(),
      toggleHeaderRole,
      canToggleGeospatial:
        selectionIsFullColumn() && realSelectedColumns().length > 0,
      geospatialRoleActive: (() => {
        const ids = realSelectedColumns();
        if (!selectionIsFullColumn() || !ids.length) return false;
        return ids.every((id) => {
          const f = session.outputFields.find((x) => x.id === id);
          return Boolean(f && sheetFieldHasGeospatialRole(f, session));
        });
      })(),
      openGeospatialRole,
      removeSelectedColumns: () => {
        const ids = selectedFieldIdsRef.current;
        if (!ids.length) return;
        const cur = sessionRef.current;
        let next = cur;
        let removed = 0;
        for (const id of ids) {
          const after = removeSheetOutputField(next, id);
          if (after !== next) removed += 1;
          next = after;
        }
        if (next === cur) {
          onToastRef.current?.("That column can’t be deleted");
          return;
        }
        onChangeRef.current(next);
        onSelectFieldRef.current?.(null);
        setLocalSelectedIds([]);
        setEditingCell(null);
        setActiveCell(null);
        onToastRef.current?.(
          removed === 1 ? "Deleted column" : `Deleted ${removed} columns`,
        );
      },
      canDeleteSelectedColumns: selectedFieldIds.some((id) => {
        const f = session.outputFields.find((x) => x.id === id);
        return Boolean(f && !sheetOutputFieldIsProtected(f, session));
      }),
      pinSelectedColumns: () => {
        const ids = selectedFieldIdsRef.current.filter(
          (id) =>
            id === STATUS_COL_KEY ||
            sessionRef.current.outputFields.some((f) => f.id === id),
        );
        if (!ids.length || !onPinnedFieldIdsChange) return;
        const pinned = pinIdsRef.current;
        const cur = new Set(pinned);
        const anyUnpinned = ids.some((id) => !cur.has(id));
        if (anyUnpinned) {
          onPinnedFieldIdsChange([
            ...pinned.filter((id) => !ids.includes(id)),
            ...ids,
          ]);
        } else {
          onPinnedFieldIdsChange(pinned.filter((id) => !ids.includes(id)));
        }
      },
      selectedColumnsPinned:
        selectedFieldIds.length > 0 &&
        selectedFieldIds.every((id) => pinSet.has(id)),
      pinnedThrough: frozenThrough,
      selectedRowPinned: (() => {
        if (!effectiveSelectedRowId) return frozenThrough > 0;
        const idx = visibleRows.findIndex((r) => r.id === effectiveSelectedRowId);
        return idx >= 0 && idx < frozenThrough;
      })(),
      pinSelected,
      openFind,
      applyFill: (fill: string) => applySelectionStyleRef.current({ fill }),
      applyTextColor: (color: string) =>
        applySelectionStyleRef.current({ color }),
      applyAlign: (align: SheetHAlign) =>
        applySelectionStyleRef.current({ align }),
      applyWrap: (wrap: SheetTextWrap) => {
        const hasTarget = Boolean(
          sheetSelectedRef.current ||
            selectedFieldIdsRef.current.length ||
            selectedRowIdsRef.current.length ||
            cellRangeRef.current ||
            pickedCellsRef.current?.length ||
            activeCellRef.current,
        );
        if (!hasTarget) {
          const ids = orderedSheetOutputFields(sessionRef.current).map(
            (field) => field.id,
          );
          emitChange(
            applySheetFieldStyles(sessionRef.current, ids, { wrap }),
          );
          return;
        }
        applySelectionStyleRef.current({ wrap });
      },
      applyFontSize: (fontSize: number) =>
        applySelectionStyleRef.current({ fontSize }),
      applyDisplayFormat: (format: SheetDisplayFormat) =>
        applySelectionStyleRef.current({ format }),
      bumpDecimals: (delta: number) => bumpDecimalsRef.current(delta),
      selectionDisplayFormat: selectionStylePreview?.format ?? null,
      toggleBold: () => toggleFaceRef.current("bold"),
      toggleItalic: () => toggleFaceRef.current("italic"),
      selectionBold,
      selectionItalic,
      selectionStyle: selectionStylePreview,
      selectionFontSize,
      hasSelection: Boolean(
        sheetSelected ||
          selectedFieldIds.length ||
          effectiveSelectedRowId ||
          cellRange ||
          pickedCells?.length ||
          activeCell,
      ),
      rowOrColumnSelected: selectionIsRowOrColumn(),
      selectionTarget: selectionTargetNow(),
      statAxes: statAxesNow(),
      selectionStats,
      error,
      aiBusy: Boolean(aiBusy),
    });
    }, 0);
    return () => window.clearTimeout(id);
    // Primitives only — object deps (session, selectionStats) re-fired this
    // every render and tripped "Maximum update depth exceeded".
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onChromeChange, chromePublishKey]);

  useEffect(() => {
    return () => onChromeChange?.(null);
  }, [onChromeChange]);

  function colWidth(key: string): number {
    const minW = key === STATUS_COL_KEY ? STATUS_COL_W : COL_W_MIN;
    const w = columnWidths[key];
    if (typeof w === "number" && Number.isFinite(w)) {
      return Math.min(COL_W_MAX, Math.max(minW, w));
    }
    const fallback = headerDefaultWidths[key];
    if (typeof fallback === "number" && Number.isFinite(fallback)) {
      return Math.min(COL_W_MAX, Math.max(minW, fallback));
    }
    if (key === STATUS_COL_KEY) return STATUS_COL_W;
    return COL_W_DEFAULT;
  }

  function layoutColWidth(key: string): number {
    if (hiddenSet.has(key)) return HIDDEN_COL_W;
    return colWidth(key);
  }

  function colBoxStyle(key: string): {
    width: number;
    minWidth: number;
    maxWidth: number;
  } {
    const w = layoutColWidth(key);
    return { width: w, minWidth: w, maxWidth: w };
  }

  function setColBoxSize(col: HTMLTableColElement, width: number) {
    const px = `${width}px`;
    col.style.width = px;
    col.style.minWidth = px;
    col.style.maxWidth = px;
  }

  function colSelector(key: string): string {
    return `col[data-col="${key.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"]`;
  }

  /** Live drag: one col + table width. Do not remount the grid. */
  function paintLiveColWidth(width: number) {
    const drag = resizeDrag.current;
    if (!drag) return;
    drag.lastW = width;
    widthsLiveRef.current[drag.key] = width;
    if (drag.colEl) setColBoxSize(drag.colEl, width);
    if (drag.tableEl) drag.tableEl.style.width = `${drag.restWidth + width}px`;
  }

  function applyColDomWidth(key: string, width: number) {
    const table = tableRef.current;
    if (!table) return;
    const col = table.querySelector(colSelector(key)) as HTMLTableColElement | null;
    if (col) setColBoxSize(col, width);
    let total = CORNER_W;
    if (showStatus) {
      total += hiddenSet.has(STATUS_COL_KEY)
        ? HIDDEN_COL_W
        : key === STATUS_COL_KEY
          ? width
          : colWidth(STATUS_COL_KEY);
    }
    for (const f of orderedFields) {
      total += hiddenSet.has(f.id)
        ? HIDDEN_COL_W
        : f.id === key
          ? width
          : colWidth(f.id);
    }
    total += emptyColCount * EMPTY_COL_W;
    table.style.width = `${total}px`;
  }

  function applyAllColDomWidths(next: Record<string, number>) {
    const table = tableRef.current;
    if (!table) return;
    for (const el of table.querySelectorAll("col[data-col]")) {
      const key = el.getAttribute("data-col");
      if (!key || key === "__corner" || key.startsWith("__empty")) continue;
      if (hiddenSet.has(key)) {
        setColBoxSize(el as HTMLTableColElement, HIDDEN_COL_W);
        continue;
      }
      const w = next[key];
      if (typeof w === "number" && Number.isFinite(w)) {
        setColBoxSize(el as HTMLTableColElement, w);
      }
    }
    let total = CORNER_W;
    if (showStatus) total += layoutColWidth(STATUS_COL_KEY);
    for (const f of orderedFields) {
      total += layoutColWidth(f.id);
    }
    total += emptyColCount * EMPTY_COL_W;
    table.style.width = `${total}px`;
  }

  function beginColResize(key: string, e: ReactPointerEvent) {
    e.preventDefault();
    e.stopPropagation();
    const now = e.timeStamp;
    const last = resizeEdgeClickRef.current;
    if (
      e.detail >= 2 ||
      (last && last.key === key && now - last.at < 400)
    ) {
      resizeEdgeClickRef.current = null;
      if (resizeDrag.current) {
        if (resizeDrag.current.raf) {
          window.cancelAnimationFrame(resizeDrag.current.raf);
        }
        resizeDrag.current = null;
      }
      autoFitOne(key);
      return;
    }
    resizeEdgeClickRef.current = { key, at: now };
    const startW = colWidth(key);
    const table = tableRef.current;
    const col = table?.querySelector(
      colSelector(key),
    ) as HTMLTableColElement | null;
    let restWidth = CORNER_W + emptyColCount * EMPTY_COL_W - startW;
    if (showStatus) restWidth += layoutColWidth(STATUS_COL_KEY);
    for (const f of orderedFields) restWidth += layoutColWidth(f.id);
    resizeDrag.current = {
      key,
      startX: e.clientX,
      startW,
      lastW: startW,
      restWidth,
      colEl: col,
      tableEl: table,
      raf: 0,
    };
    const onMove = (ev: PointerEvent) => {
      const drag = resizeDrag.current;
      if (!drag) return;
      const minW = drag.key === STATUS_COL_KEY ? STATUS_COL_W : COL_W_MIN;
      const scale = zoomPct / 100 || 1;
      drag.lastW = Math.min(
        COL_W_MAX,
        Math.max(minW, drag.startW + (ev.clientX - drag.startX) / scale),
      );
      if (drag.raf) return;
      drag.raf = window.requestAnimationFrame(() => {
        const live = resizeDrag.current;
        if (!live) return;
        live.raf = 0;
        paintLiveColWidth(live.lastW);
      });
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      const drag = resizeDrag.current;
      if (!drag) return;
      if (drag.raf) window.cancelAnimationFrame(drag.raf);
      const finalW = drag.lastW;
      paintLiveColWidth(finalW);
      resizeDrag.current = null;
      if (Math.abs(finalW - drag.startW) > 2) {
        resizeEdgeClickRef.current = null;
      }
      persistColumnWidths({
        ...(sessionRef.current.sheetView?.columnWidths || {}),
        [drag.key]: finalW,
      });
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("pointerup", onUp);
  }

  function autoFitOne(key: string) {
    if (key === STATUS_COL_KEY) {
      widthsLiveRef.current[STATUS_COL_KEY] = STATUS_COL_W;
      persistColumnWidths({
        ...(sessionRef.current.sheetView?.columnWidths || {}),
        [STATUS_COL_KEY]: STATUS_COL_W,
      });
      return;
    }
    const field = orderedFields.find((f) => f.id === key);
    if (!field) return;
    const w = autoFitSheetColumnWidth(
      field,
      fieldHeaderLabel(field),
      rows,
      session,
      null,
    );
    widthsLiveRef.current[key] = w;
    applyColDomWidth(key, w);
    persistColumnWidths({
      ...(sessionRef.current.sheetView?.columnWidths || {}),
      [key]: w,
    });
  }

  function onResizeDoubleClick(key: string, e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    autoFitOne(key);
  }

  /** Keep the viewport still unless the focused cell would leave the pane. */
  function revealSheetCell(rowId: string, fieldId: string) {
    const root = scrollRef.current;
    if (!root) return;
    const cell = root.querySelector(
      `[data-sheet-row="${CSS.escape(rowId)}"][data-sheet-field="${CSS.escape(fieldId)}"]`,
    ) as HTMLElement | null;
    if (!cell) return;
    const z = (zoomPct || 100) / 100;
    const rootRect = root.getBoundingClientRect();
    const cellRect = cell.getBoundingClientRect();
    let clipTop = rootRect.top;
    const letter = root.querySelector("[data-sheet-letter]");
    if (letter) {
      clipTop = Math.max(clipTop, letter.getBoundingClientRect().bottom);
    }
    for (const row of root.querySelectorAll("[data-sheet-sticky]")) {
      if (row.contains(cell)) continue;
      clipTop = Math.max(clipTop, row.getBoundingClientRect().bottom);
    }
    let clipLeft = rootRect.left;
    const tr = cell.parentElement;
    if (tr) {
      for (const el of tr.children) {
        if (el === cell || !(el instanceof HTMLElement)) continue;
        if (getComputedStyle(el).position !== "sticky") continue;
        clipLeft = Math.max(clipLeft, el.getBoundingClientRect().right);
      }
    }
    let dy = 0;
    const frozenRow = cell.closest("[data-sheet-sticky]");
    if (!frozenRow) {
      if (cellRect.top < clipTop) dy = cellRect.top - clipTop;
      else if (cellRect.bottom > rootRect.bottom) {
        dy = cellRect.bottom - rootRect.bottom;
      }
    }
    let dx = 0;
    const pinnedCol = getComputedStyle(cell).position === "sticky";
    if (!pinnedCol) {
      if (cellRect.left < clipLeft) dx = cellRect.left - clipLeft;
      else if (cellRect.right > rootRect.right) {
        dx = cellRect.right - rootRect.right;
      }
    }
    if (dy) root.scrollTop += dy / z;
    if (dx) root.scrollLeft += dx / z;
  }

  /** Scroll a table row to upper-center of the pane (not pinned to the bottom). */
  function scrollRowIntoView(rowId: string) {
    const row = rowRefs.current.get(rowId);
    const root = scrollRef.current;
    if (!row) return;
    if (!root) {
      row.scrollIntoView({ block: "center", inline: "nearest" });
      return;
    }
    const rootRect = root.getBoundingClientRect();
    const rowRect = row.getBoundingClientRect();
    // ~35% from the top → upper-center, clear of the sticky header.
    const targetY = rootRect.top + rootRect.height * 0.35;
    const rowMid = rowRect.top + rowRect.height / 2;
    root.scrollTop += rowMid - targetY;
  }

  /** Center the pane on a cluster of columns (Add Coordinates lat/lon/address). */
  function scrollFieldsIntoView(fieldIds: string[]): boolean {
    const root = scrollRef.current;
    if (!root || !fieldIds.length) return false;
    const first = fieldIds[0];
    const last = fieldIds[fieldIds.length - 1];
    if (!first || !last) return false;
    const start =
      (root.querySelector(
        `[data-sheet-letter][data-sheet-field="${CSS.escape(first)}"]`,
      ) as HTMLElement | null) ||
      (root.querySelector(
        `[data-sheet-field="${CSS.escape(first)}"]`,
      ) as HTMLElement | null);
    const end =
      (root.querySelector(
        `[data-sheet-letter][data-sheet-field="${CSS.escape(last)}"]`,
      ) as HTMLElement | null) ||
      (root.querySelector(
        `[data-sheet-field="${CSS.escape(last)}"]`,
      ) as HTMLElement | null) ||
      start;
    if (!start || !end) return false;
    const rootRect = root.getBoundingClientRect();
    const a = start.getBoundingClientRect();
    const b = end.getBoundingClientRect();
    const clusterMid = (Math.min(a.left, b.left) + Math.max(a.right, b.right)) / 2;
    const viewMid = rootRect.left + rootRect.width / 2;
    root.scrollLeft += clusterMid - viewMid;
    return true;
  }

  const locateFieldIdsKey = locateFieldIds.join("\0");
  const locateColsReady = locateFieldIds.every((id) =>
    orderedFields.some((f) => f.id === id),
  );
  useEffect(() => {
    if (!locateBusy || !locateFieldIds.length || !locateColsReady) return;
    let tries = 0;
    let timer = 0;
    const tick = () => {
      if (scrollFieldsIntoView(locateFieldIds)) return;
      if (tries++ >= 10) return;
      timer = window.setTimeout(tick, 50);
    };
    timer = window.setTimeout(tick, 0);
    return () => window.clearTimeout(timer);
    // scrollFieldsIntoView reads live DOM; field-id key is the signal.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [locateBusy, locateFieldIdsKey, locateColsReady]);

  function setCell(
    rowId: string,
    fieldId: string,
    raw: string,
    opts?: { parse?: boolean },
  ) {
    const cur = sessionRef.current;
    if (sheetIsViewLocked(cur)) {
      onToast?.("Sheet is locked. Hold the tab lock to edit.");
      return;
    }
    if (
      !isSheetTitleRow(rowId) &&
      parseSheetPadCol(fieldId) == null &&
      fieldWriteLocked(fieldId)
    ) {
      onToast?.("Geospatial column is locked");
      return;
    }
    if (isSheetTitleRow(rowId)) {
      if (parseSheetPadCol(fieldId) != null) return;
      const field = cur.outputFields.find((f) => f.id === fieldId);
      if (!field) return;
      const named = raw.trim();
      const next = updateSheetOutputField(cur, fieldId, {
        alias: raw,
        ...(named ? { name: named } : null),
      });
      if (opts?.parse) emitChange(next);
      else emitTypedCellChange(next);
      return;
    }
    const field = cur.outputFields.find((f) => f.id === fieldId);
    if (
      field &&
      !isSheetTitleRow(rowId) &&
      sheetIsCoordinateField(field, cur) &&
      !sheetGeospatialFieldIsUnlocked(cur, fieldId)
    ) {
      return;
    }
    const prevRow = { ...(cur.manualValues[rowId] || {}) };
    const nextManual = { ...(cur.manualValues || {}) };

    if (raw === "") {
      nextManual[rowId] = { ...prevRow, [fieldId]: null };
    } else {
      const value = opts?.parse ? parseSheetTypedCellValue(raw) : raw;
      nextManual[rowId] = { ...prevRow, [fieldId]: value };
    }

    let next: SheetSession = {
      ...cur,
      manualValues: nextManual,
    };
    if (cur.aiSuggestions?.[rowId]?.[fieldId] !== undefined) {
      next = dismissSheetSuggestion(next, rowId, fieldId);
    }
    if (opts?.parse) emitChange(next);
    else emitTypedCellChange(next);
  }

  async function runSuggestColumn(field: SheetOutputField) {
    if (aiBusy) return;
    setAiBusy({ fieldId: field.id, mode: "suggest" });
    try {
      const cells = rows
        .map((row) => {
          if (session.manualValues?.[row.id]?.[field.id] !== undefined) {
            return null;
          }
          const raw = rawSheetSourceStrings(field, row);
          if (!raw.joined) return null;
          return { rowId: row.id, value: raw.joined };
        })
        .filter(Boolean) as { rowId: string; value: string }[];
      if (!cells.length) {
        onToast?.("No cells to clean for this column");
        return;
      }
      const CHUNK = 120;
      const suggestions: { rowId: string; value: string }[] = [];
      let usedFallback = false;
      for (let i = 0; i < cells.length; i += CHUNK) {
        const chunk = cells.slice(i, i + CHUNK);
        const res = await fetch(
          `/api/projects/${projectId}/clean-ai/suggest-column`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              fieldId: field.id,
              fieldName: field.name,
              fieldAlias: field.alias,
              cells: chunk,
            }),
          },
        );
        const data = (await res.json().catch(() => ({}))) as {
          detail?: string;
          suggestions?: { rowId: string; value: string }[];
          fallback?: boolean;
        };
        if (!res.ok) {
          throw new Error(
            typeof data.detail === "string" ? data.detail : "Suggest failed",
          );
        }
        if (data.fallback) usedFallback = true;
        if (Array.isArray(data.suggestions)) {
          suggestions.push(...data.suggestions);
        }
      }
      emitChange(mergeSheetSuggestions(sessionRef.current, field.id, suggestions));
      onToast?.(
        usedFallback
          ? `Heuristic clean · ${suggestions.length} suggestions`
          : `AI clean · ${suggestions.length} suggestions (Accept to keep)`,
      );
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : "Suggest failed");
    } finally {
      setAiBusy(null);
    }
  }

  async function runFuseColumn(field: SheetOutputField) {
    if (aiBusy) return;
    let working = sessionRef.current;
    if (field.sources.length >= 2 && field.valueRule?.kind !== "ai_fuse_string") {
      working = setSheetOutputFieldFuse(working, field.id, true);
      emitChange(working);
    }
    setAiBusy({ fieldId: field.id, mode: "fuse" });
    try {
      const pairs = rows
        .map((row) => {
          if (row.matchStatus === "only_a" || row.matchStatus === "only_b") {
            return null;
          }
          if (working.manualValues?.[row.id]?.[field.id] !== undefined) {
            return null;
          }
          const raw = rawSheetSourceStrings(field, row);
          if (!raw.a && !raw.b) return null;
          return { rowId: row.id, a: raw.a, b: raw.b };
        })
        .filter(Boolean) as { rowId: string; a: string; b: string }[];
      if (!pairs.length) {
        onToast?.(
          "No paired cells to merge — need matched rows with both sides",
        );
        return;
      }
      const CHUNK = 120;
      const suggestions: { rowId: string; value: string }[] = [];
      let usedFallback = false;
      for (let i = 0; i < pairs.length; i += CHUNK) {
        const chunk = pairs.slice(i, i + CHUNK);
        const res = await fetch(
          `/api/projects/${projectId}/clean-ai/fuse-cells`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              fieldId: field.id,
              fieldName: field.name,
              fieldAlias: field.alias,
              pairs: chunk,
            }),
          },
        );
        const data = (await res.json().catch(() => ({}))) as {
          detail?: string;
          suggestions?: { rowId: string; value: string }[];
          fallback?: boolean;
        };
        if (!res.ok) {
          throw new Error(
            typeof data.detail === "string" ? data.detail : "Merge failed",
          );
        }
        if (data.fallback) usedFallback = true;
        if (Array.isArray(data.suggestions)) {
          suggestions.push(...data.suggestions);
        }
      }
      emitChange(mergeSheetSuggestions(sessionRef.current, field.id, suggestions));
      onToast?.(
        usedFallback
          ? `Heuristic merge · ${suggestions.length} suggestions`
          : `AI merge · ${suggestions.length} suggestions (Accept to keep)`,
      );
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : "Merge failed");
    } finally {
      setAiBusy(null);
    }
  }

  useEffect(() => {
    const cleanEl = cleanColumnTriggerId
      ? document.getElementById(cleanColumnTriggerId)
      : null;
    const mergeEl = mergeColumnsTriggerId
      ? document.getElementById(mergeColumnsTriggerId)
      : null;

    function onClean() {
      const field = session.outputFields.find((f) => f.id === selectedFieldId);
      if (!field) {
        onToast?.("Select a column in the table first");
        return;
      }
      void runSuggestColumn(field);
    }
    function onMerge() {
      const field = session.outputFields.find((f) => f.id === selectedFieldId);
      if (!field) {
        onToast?.("Select a column in the table first");
        return;
      }
      if (field.sources.length < 2) {
        onToast?.(
          "Merge needs a column mapped from two or more sources — Match Fields in the column recipe",
        );
        return;
      }
      void runFuseColumn(field);
    }

    cleanEl?.addEventListener("click", onClean);
    mergeEl?.addEventListener("click", onMerge);
    return () => {
      cleanEl?.removeEventListener("click", onClean);
      mergeEl?.removeEventListener("click", onMerge);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    cleanColumnTriggerId,
    mergeColumnsTriggerId,
    selectedFieldId,
    session,
    rows,
    aiBusy,
  ]);

  const dataTableWidth =
    CORNER_W +
    (showStatus ? layoutColWidth(STATUS_COL_KEY) : 0) +
    orderedFields.reduce((sum, f) => sum + layoutColWidth(f.id), 0);
  useLayoutEffect(() => {
    sheetPadRef.current = {
      dataW: dataTableWidth,
      dataRows: visibleRows.length,
    };
  }, [dataTableWidth, visibleRows.length]);
  const tableMinWidth = dataTableWidth + emptyColCount * EMPTY_COL_W;
  useLayoutEffect(() => {
    if (resizeDrag.current) return;
    const table = tableRef.current;
    if (table) table.style.width = `${tableMinWidth}px`;
  }, [tableMinWidth]);

  const fieldIndexById = useMemo(() => {
    const map = new Map<string, { field: (typeof orderedFields)[number]; index: number }>();
    orderedFields.forEach((field, index) => map.set(field.id, { field, index }));
    return map;
  }, [orderedFields]);

  const colSlots = useMemo(() => {
    const slots: GridColSlot[] = [];
    if (showStatus) {
      slots.push({
        id: STATUS_COL_KEY,
        width: layoutColWidth(STATUS_COL_KEY),
        pinned: pinSet.has(STATUS_COL_KEY),
      });
    }
    for (const f of orderedFields) {
      slots.push({
        id: f.id,
        width: layoutColWidth(f.id),
        pinned: pinSet.has(f.id),
      });
    }
    for (let i = 0; i < emptyColCount; i += 1) {
      slots.push({ id: sheetPadColId(i), width: EMPTY_COL_W });
    }
    return slots;
    // layoutColWidth reads columnWidths / hiddenSet / header defaults
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    showStatus,
    orderedFields,
    emptyColCount,
    pinSet,
    hiddenSet,
    columnWidths,
    headerDefaultWidths,
  ]);

  const forceColIds = new Set<string>();
  if (activeCell?.fieldId) forceColIds.add(activeCell.fieldId);
  if (editingCell?.fieldId) forceColIds.add(editingCell.fieldId);
  for (const id of selectedFieldSet) forceColIds.add(id);
  if (headerFilter?.fieldId) forceColIds.add(headerFilter.fieldId);
  if (fillHandleCell?.fieldId) forceColIds.add(fillHandleCell.fieldId);
  if (cellRange) {
    forceColIds.add(cellRange.a.fieldId);
    forceColIds.add(cellRange.b.fieldId);
  }

  const windowedCols = windowGridColumns(
    colSlots,
    gridView.sx,
    gridView.vw,
    GRID_COL_OVERSCAN_PX,
    forceColIds,
  );
  const windowColSpan = 1 + windowedCols.length;

  const forceRowIds = new Set<string>();
  if (activeCell?.rowId) forceRowIds.add(activeCell.rowId);
  if (editingCell?.rowId) forceRowIds.add(editingCell.rowId);
  if (effectiveSelectedRowId) forceRowIds.add(effectiveSelectedRowId);
  if (fillHandleCell?.rowId) forceRowIds.add(fillHandleCell.rowId);
  const forceRowIndexes = new Set<number>();
  visibleRows.forEach((row, i) => {
    if (forceRowIds.has(row.id)) forceRowIndexes.add(i);
  });

  const dataRowWin = windowGridRows({
    count: visibleRows.length,
    rowH: BODY_ROW_H,
    originY: LETTER_RAIL_H,
    scrollTop: gridView.sy,
    viewHeight: gridView.vh,
    frozenCount: frozenThrough,
    forceIndexes: forceRowIndexes,
  });
  const paintedSeen = new Set<number>();
  const paintedEntries: { row: (typeof visibleRows)[number]; rowIndex: number }[] =
    [];
  for (let i = 0; i < frozenThrough && i < visibleRows.length; i += 1) {
    paintedEntries.push({ row: visibleRows[i]!, rowIndex: i });
    paintedSeen.add(i);
  }
  for (let i = dataRowWin.start; i < dataRowWin.end; i += 1) {
    if (paintedSeen.has(i)) continue;
    const row = visibleRows[i];
    if (row) paintedEntries.push({ row, rowIndex: i });
  }

  const emptyOriginY = LETTER_RAIL_H + visibleRows.length * BODY_ROW_H;
  useLayoutEffect(() => {
    gridMetricsRef.current = {
      slots: colSlots,
      rowCount: visibleRows.length,
      frozen: frozenThrough,
      emptyRows: emptyRowCount,
      emptyOriginY,
    };
  }, [colSlots, visibleRows.length, frozenThrough, emptyRowCount, emptyOriginY]);
  const emptyRowWin = useMemo(
    () =>
      windowGridRows({
        count: emptyRowCount,
        rowH: EMPTY_ROW_H,
        originY: emptyOriginY,
        scrollTop: gridView.sy,
        viewHeight: gridView.vh,
      }),
    [emptyRowCount, emptyOriginY, gridView.sy, gridView.vh],
  );

  const resizeTitle = "Drag to resize · double-click to fit";
  const lastRowIndex = visibleRows.length - 1;

  function pinColLeft(fieldId: string): number | undefined {
    const i = pinIds.indexOf(fieldId);
    if (i < 0) return undefined;
    let left = CORNER_W;
    for (let j = 0; j < i; j += 1) {
      const id = pinIds[j];
      if (id) left += layoutColWidth(id);
    }
    return left;
  }

  function freezePos(
    rowIndex: number,
    kind: "cell" | "gutter",
  ): CSSProperties | undefined {
    if (rowIndex < 0 || rowIndex >= frozenThrough) {
      // Scrolling row numbers stay under the frozen header, above pinned columns.
      if (kind === "gutter") return { zIndex: 20 };
      return undefined;
    }
    const top = LETTER_RAIL_H + rowIndex * BODY_ROW_H;
    if (kind === "gutter") {
      return { position: "sticky", top, left: 0, zIndex: Z_FROZEN_GUTTER };
    }
    return { position: "sticky", top, zIndex: Z_FROZEN_CELL };
  }

  function paintCellShadow(
    rowId: string,
    fieldId: string,
    rowIndex: number,
    extra?: Array<string | null | undefined>,
  ): string {
    const sel = selectionEdges(rowId, fieldId);
    const covered = Boolean(sel);
    return [
      gridEdgeShadow({
        top: Boolean(sel?.top),
        right: Boolean(sel?.right),
        bottom: Boolean(sel?.bottom),
        left: Boolean(sel?.left),
        pinBottom: rowIndex === frozenThrough - 1 && !covered,
        pinRight:
          pinIds.length > 0 &&
          fieldId === pinIds[pinIds.length - 1] &&
          !covered,
        selected: covered,
      }),
      ...(extra || []),
    ]
      .filter(Boolean)
      .join(", ");
  }

  function paintLetterShadow(fieldId: string): string {
    const firstRowId = gridRowIds[0];
    const firstTop = Boolean(
      firstRowId && selectionEdges(firstRowId, fieldId)?.top,
    );
    return gridEdgeShadow({
      pinRight:
        pinIds.length > 0 && fieldId === pinIds[pinIds.length - 1],
      skipBottom: firstTop,
    });
  }

  function isActiveAt(rowId: string, fieldId: string): boolean {
    return activeCell?.rowId === rowId && activeCell?.fieldId === fieldId;
  }

  function bindPadCell(
    rowId: string,
    fieldId: string,
    opts: {
      isLastRow: boolean;
      rightColSelected: boolean;
      rightInRow: boolean;
      bottomRowSelected: boolean;
      freezeIndex?: number;
    },
  ) {
    const editing =
      editingCell?.rowId === rowId && editingCell?.fieldId === fieldId;
    const active = isActiveAt(rowId, fieldId);
    const inRange = selectionCovers(rowId, fieldId);
    const freezeStyle =
      opts.freezeIndex != null ? freezePos(opts.freezeIndex, "cell") : undefined;
    const showFill =
      fillHandleCell?.rowId === rowId && fillHandleCell.fieldId === fieldId;
    return {
      rowId,
      fieldId,
      active,
      inRange,
      editing: Boolean(editing),
      draft: editing ? padDraft : "",
      outlineStyle: {
        height: BODY_ROW_H,
        ...colBoxStyle(fieldId),
        ...freezeStyle,
        ...(pinColLeft(fieldId) != null
          ? {
              position: "sticky" as const,
              left: pinColLeft(fieldId),
              zIndex:
                opts.freezeIndex != null && opts.freezeIndex < frozenThrough
                  ? Z_FROZEN_PINNED
                  : Z_PINNED_SCROLL,
            }
          : {}),
        boxShadow: paintCellShadow(
          rowId,
          fieldId,
          opts.freezeIndex ?? 999,
        ),
        ...(inRange ? { backgroundColor: sheetSelectionFill() } : {}),
        ...(showFill
          ? {
              zIndex:
                opts.freezeIndex != null && opts.freezeIndex < frozenThrough
                  ? Z_FILL_HANDLE_FROZEN
                  : Z_FILL_HANDLE,
            }
          : {}),
      },
      onFocus: () => {
        setEditingCell(null);
        setActiveCell({ rowId, fieldId });
      },
      onStartEdit: (opts?: { selectAll?: boolean; wordAtX?: number }) =>
        beginEdit(rowId, fieldId, opts),
      onDraft: (value: string) => {
        formulaPointingRef.current = false;
        formulaAnchorRef.current = null;
        setSuggestHi(0);
        setSuggestHidden(false);
        setPadDraft(value);
        padDraftRef.current = value;
      },
      onFormulaPointerDown: (e: ReactPointerEvent) =>
        beginFormulaPoint(e, rowId, fieldId),
      keepFormulaEdit: () => formulaPointingRef.current,
      suggestions: Boolean(editing && isSheetFormulaDraft(padDraft)),
      suggestHi,
      suggestHidden,
      onSuggestHover: setSuggestHi,
      onSuggestPick: applyFormulaSuggestion,
      onSuggestClose: () => setSuggestHidden(true),
      onFormulaKey: onFormulaEditKey,
      onCommit: (value: string) => {
        if (skipBlurCommitRef.current) return;
        if (suppressFormulaBlurRef.current) {
          suppressFormulaBlurRef.current = false;
          placeFormulaCaret();
          return;
        }
        commitPadEdit(rowId, fieldId, value);
      },
      onRangeSelect: (e: {
        shiftKey: boolean;
        ctrlKey?: boolean;
        metaKey?: boolean;
        button?: number;
      }) => beginRangeSelect(rowId, fieldId, e),
      onMenu: (e: {
        clientX: number;
        clientY: number;
        preventDefault: () => void;
        stopPropagation: () => void;
      }) => openCellMenu(e, rowId, fieldId),
      showFillHandle: showFill,
      onFillDrag: beginFillDrag,
      onFillColumn: fillFormulaColumn,
    };
  }

  function paintColMoveSlot(
    slot: { x: number; top: number; height: number } | null,
  ) {
    const el = colSlotBarRef.current;
    if (!el) return;
    if (!slot) {
      el.classList.add("hidden");
      return;
    }
    el.classList.remove("hidden");
    el.style.left = `${slot.x}px`;
    el.style.top = `${slot.top}px`;
    el.style.height = `${slot.height}px`;
  }

  function clearColMoveTransforms() {
    const table = tableRef.current;
    if (!table) return;
    for (const node of table.querySelectorAll("[data-sheet-field]")) {
      (node as HTMLElement).style.transform = "";
    }
  }

  function applyColMoveTransforms(txs: Record<string, number>) {
    const table = tableRef.current;
    if (!table) return;
    for (const node of table.querySelectorAll("[data-sheet-field]")) {
      const id = node.getAttribute("data-sheet-field");
      if (!id) continue;
      const tx = txs[id] || 0;
      (node as HTMLElement).style.transform = tx
        ? `translateX(${tx}px)`
        : "";
    }
  }



  function selectCurrentColumn() {
    const fieldId =
      activeCell?.fieldId ||
      selectedFieldId ||
      sheetNavFieldIds()[0] ||
      null;
    if (!fieldId) return;
    setEditingCell(null);
    setSheetSelected(false);
    setCellRange(null);
    setPickedCells(null);
    setSelectedRowId(null);
    selectFields([fieldId]);
    const rowId =
      (activeCell?.rowId &&
      (displayRows.some((r) => r.id === activeCell.rowId) ||
        parseSheetPadRow(activeCell.rowId) != null)
        ? activeCell.rowId
        : null) ||
      effectiveSelectedRowId ||
      displayRows[0]?.id ||
      gridRowIds[0] ||
      null;
    if (rowId) setActiveCell({ rowId, fieldId });
  }

  function selectCurrentRow() {
    const rowId =
      activeCell?.rowId ||
      effectiveSelectedRowId ||
      displayRows[0]?.id ||
      gridRowIds[0] ||
      null;
    if (!rowId) return;
    setEditingCell(null);
    setSheetSelected(false);
    setCellRange(null);
    setPickedCells(null);
    selectField(null);
    setSelectedRowIds([rowId]);
    rowSelectAnchor.current = rowId;
    const fieldId =
      (activeCell?.fieldId &&
      sheetNavFieldIds().includes(activeCell.fieldId)
        ? activeCell.fieldId
        : null) ||
      selectedFieldId ||
      sheetNavFieldIds()[0] ||
      null;
    if (fieldId) setActiveCell({ rowId, fieldId });
  }

  useEffect(() => {
    setCellRef.current = setCell;
    revealSheetCellRef.current = revealSheetCell;
    selectCurrentColumnRef.current = selectCurrentColumn;
    selectCurrentRowRef.current = selectCurrentRow;
    scrollRowIntoViewRef.current = scrollRowIntoView;
    applyAllColDomWidthsRef.current = applyAllColDomWidths;
  });

  function beginColMove(fieldId: string, e: ReactPointerEvent) {
    if (readOnly || e.button !== 0) return;
    if (e.shiftKey || e.ctrlKey || e.metaKey) return;
    if (resizeDrag.current) return;
    const field = orderedFields.find((f) => f.id === fieldId);
    if (!field || sheetColumnReorderLocked(field, session)) return;
    const layout: { id: string; left: number; width: number; locked: boolean }[] =
      [];
    let x = CORNER_W;
    if (showStatus) x += layoutColWidth(STATUS_COL_KEY);
    for (const f of orderedFields) {
      const w = layoutColWidth(f.id);
      if (!hiddenSet.has(f.id)) {
        layout.push({
          id: f.id,
          left: x,
          width: w,
          locked: sheetColumnReorderLocked(f, session),
        });
      }
      x += w;
    }
    if (!layout.length) return;
    skipLetterClickRef.current = false;
    colMovedRef.current = false;
    const host = e.currentTarget as HTMLElement;
    colMoveRef.current = {
      fromId: fieldId,
      startX: e.clientX,
      startY: e.clientY,
      armed: false,
      beforeId: fieldId,
      layout,
    };
    colMovePointerXRef.current = e.clientX;
    const scale = zoomPct / 100 || 1;

    const paintFromClientX = (clientX: number) => {
      const drag = colMoveRef.current;
      if (!drag?.armed) return;
      const scroll = scrollRef.current;
      const table = tableRef.current;
      if (!scroll || !table || !drag.layout.length) return;
      const scrollBox = scroll.getBoundingClientRect();
      const tableBox = table.getBoundingClientRect();
      const xInTable = (clientX - tableBox.left) / scale;
      const startLeft = drag.layout[0]!.left;
      const rest = drag.layout.filter((c) => c.id !== drag.fromId);
      let packedX = startLeft;
      const packed = rest.map((c) => {
        const packedLeft = packedX;
        packedX += c.width;
        return { ...c, packedLeft };
      });
      const firstLocked = packed.findIndex((c) => c.locked);
      const movableEnd = firstLocked < 0 ? packed.length : firstLocked;
      let insertAt = movableEnd;
      let beforeId: string | null = packed[movableEnd]?.id ?? null;
      for (let i = 0; i < movableEnd; i += 1) {
        const col = packed[i]!;
        if (xInTable < col.packedLeft + col.width / 2) {
          insertAt = i;
          beforeId = col.id;
          break;
        }
      }
      drag.beforeId = beforeId;
      const fromCol = drag.layout.find((c) => c.id === drag.fromId);
      if (!fromCol) return;
      const preview = [
        ...rest.slice(0, insertAt),
        fromCol,
        ...rest.slice(insertAt),
      ];
      let px = startLeft;
      const txs: Record<string, number> = {};
      let barTableX = startLeft;
      for (const col of preview) {
        txs[col.id] = px - col.left;
        if (col.id === drag.fromId) barTableX = px;
        px += col.width;
      }
      applyColMoveTransforms(txs);
      const thead = table.querySelector("thead");
      const headBox = thead?.getBoundingClientRect();
      paintColMoveSlot({
        x: tableBox.left + barTableX * scale,
        top: headBox?.top ?? scrollBox.top,
        height: scrollBox.bottom - (headBox?.top ?? scrollBox.top),
      });
    };

    const arm = () => {
      const drag = colMoveRef.current;
      if (!drag || drag.armed) return;
      drag.armed = true;
      colMovedRef.current = true;
      try {
        host.setPointerCapture(e.pointerId);
      } catch {
        /* capture is best-effort */
      }
      setColMovingId(drag.fromId);
      document.body.style.cursor = "grabbing";
      document.body.style.userSelect = "none";
      rootRef.current?.setAttribute("data-sheet-col-moving", "");
      paintFromClientX(colMovePointerXRef.current);
    };

    const tickScroll = () => {
      colMoveRafRef.current = 0;
      const drag = colMoveRef.current;
      if (!drag?.armed) return;
      const scroll = scrollRef.current;
      if (!scroll) return;
      const box = scroll.getBoundingClientRect();
      const x = colMovePointerXRef.current;
      const edge = 40;
      let delta = 0;
      if (x > box.right - edge) delta = 16;
      else if (x < box.left + edge) delta = -16;
      if (!delta) return;
      scroll.scrollLeft += delta;
      paintFromClientX(x);
      colMoveRafRef.current = window.requestAnimationFrame(tickScroll);
    };

    colMoveHoldRef.current = window.setTimeout(arm, 160);

    const onMove = (ev: PointerEvent) => {
      const drag = colMoveRef.current;
      if (!drag) return;
      colMovePointerXRef.current = ev.clientX;
      if (!drag.armed) {
        const dx = ev.clientX - drag.startX;
        const dy = ev.clientY - drag.startY;
        if (dx * dx + dy * dy < 16) return;
        window.clearTimeout(colMoveHoldRef.current);
        arm();
      }
      ev.preventDefault();
      paintFromClientX(ev.clientX);
      if (!colMoveRafRef.current) {
        colMoveRafRef.current = window.requestAnimationFrame(tickScroll);
      }
    };

    let finished = false;
    const onUp = (ev?: Event) => {
      if (finished) return;
      finished = true;
      window.clearTimeout(colMoveHoldRef.current);
      if (colMoveRafRef.current) {
        window.cancelAnimationFrame(colMoveRafRef.current);
        colMoveRafRef.current = 0;
      }
      const drag = colMoveRef.current;
      colMoveRef.current = null;
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      host.removeEventListener("lostpointercapture", onUp);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
      rootRef.current?.removeAttribute("data-sheet-col-moving");
      paintColMoveSlot(null);
      clearColMoveTransforms();
      setColMovingId(null);
      try {
        host.releasePointerCapture(e.pointerId);
      } catch {
        /* already released */
      }
      if (drag?.armed) {
        emitChange(
          reorderSheetOutputFieldBefore(
            sessionRef.current,
            drag.fromId,
            drag.beforeId,
          ),
        );
        return;
      }
      skipLetterClickRef.current = true;
      if (ev && "shiftKey" in ev) {
        const pe = ev as PointerEvent;
        selectLetterColumn(fieldId, {
          shiftKey: pe.shiftKey,
          ctrlKey: pe.ctrlKey,
          metaKey: pe.metaKey,
        });
      } else {
        selectLetterColumn(fieldId, {
          shiftKey: false,
          ctrlKey: false,
          metaKey: false,
        });
      }
    };
    window.addEventListener("pointermove", onMove, { passive: false });
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    host.addEventListener("lostpointercapture", onUp);
  }

  const META_COL =
    "bg-zinc-50 text-zinc-400 border-zinc-100";
  const META_COL_HINT =
    "bg-[color-mix(in_srgb,var(--accent)_16%,#f4f4f5)] text-zinc-600";
  const META_COL_SELECTED = "bg-[var(--accent)] text-white";

  function metaRailClass(
    full: boolean,
    hint: boolean,
    withHover = false,
  ): string {
    if (full) return META_COL_SELECTED;
    if (hint) return META_COL_HINT;
    return withHover ? `${META_COL} hover:bg-zinc-100` : META_COL;
  }

  const fullColumnMode = Boolean(selectedFieldSet.size && !cellRange);
  const selectedRowSet = new Set(selectedRowIds);
  const fullRowMode = Boolean(
    selectedRowIds.length && !cellRange && !selectedFieldSet.size,
  );
  const hintFieldIds = new Set<string>();
  const hintRowIds = new Set<string>();
  if (!sheetSelected && !fullColumnMode && !fullRowMode) {
    for (const rid of gridRowIds) {
      for (const fid of gridFieldIds) {
        if (selectionCovers(rid, fid)) {
          hintFieldIds.add(fid);
          hintRowIds.add(rid);
        }
      }
    }
  }

  function columnChromeFull(fieldId: string): boolean {
    return sheetSelected || (fullColumnMode && selectedFieldSet.has(fieldId));
  }

  function barIsSelected(fieldId: string): boolean {
    return (
      columnChromeFull(fieldId) ||
      selectedFieldSet.has(fieldId) ||
      activeCell?.fieldId === fieldId
    );
  }

  function selectHiddenBar(
    fieldId: string,
    e: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean },
  ) {
    selectLetterColumn(fieldId, e);
    rootRef.current?.focus({ preventScroll: true });
  }

  function rowChromeFull(rowId: string): boolean {
    return sheetSelected || (fullRowMode && selectedRowSet.has(rowId));
  }

  const shownCount = rowWindow;
  const sheetTotal = Math.max(displayRows.length, previewTotal ?? 0);

  function loadMoreRows(count: number) {
    if (!hasMoreRows || viewBusy || loadAll) return;
    runWithViewBusy(() =>
      setVisibleCount((n) => Math.min(n + count, displayRows.length)),
    );
  }

  function loadAllRows() {
    if (viewBusy || loadAll) return;
    runWithViewBusy(() => {
      setLoadAll(true);
      setSheetTabLoadAll(workbookTabId, true);
      if (viewportKey) {
        writeSheetViewport(viewportKey, {
          loadAll: true,
          visibleCount: Number.MAX_SAFE_INTEGER,
        });
      }
      setVisibleCount(Number.MAX_SAFE_INTEGER);
    });
  }

  const geoColumns = orderedFields.map((field) => ({
    id: field.id,
    letter: sheetOutputFieldColumnLetter(session, field.id),
    label: field.alias || field.name,
  }));
  const geoReport =
    geoPaneOpen && geoDraft
      ? inspectSheetGeoDraft(
          session,
          displayRows,
          geoDraft,
          sheetHeaderRowId(session),
        )
      : null;
  const paintedGeoFlags =
    geoPaneOpen && geoFlags.length && geoReport
      ? geoReport.flagIssues
      : geoFlags;
  const geoFlagSet = new Set(
    paintedGeoFlags.map((issue) => `${issue.rowId}\0${issue.fieldId}`),
  );

  function focusGeoIssue(issue: SheetGeoIssue) {
    const idx = displayRows.findIndex((row) => row.id === issue.rowId);
    if (!loadAll && idx >= 0 && idx + 1 > visibleCount) {
      setVisibleCount(Math.min(displayRows.length, idx + 1));
    }
    setSheetSelected(false);
    setCellRange(null);
    setPickedCells(null);
    setSelectedRowId(null);
    selectFields([]);
    setActiveCell({ rowId: issue.rowId, fieldId: issue.fieldId });
    window.setTimeout(() => scrollRowIntoViewRef.current(issue.rowId), 40);
  }

  function continueGeoRole() {
    if (!geoDraft || !geoReport?.ready) return;
    const next = assignSheetGeoRoles(
      sessionRef.current,
      sheetGeoDraftAssignments(geoDraft),
    );
    if (next === sessionRef.current) return;
    emitChange(next);
    setGeoFlags([]);
    onToast?.("Geospatial columns are on the far right");
  }

  function clearGeoRole() {
    if (!geoDraft) return;
    const ids = [
      ...new Set(
        sheetGeoDraftAssignments(geoDraft).map((item) => item.fieldId),
      ),
    ];
    if (!ids.length) return;
    const cleared = clearSheetGeospatialFields(sessionRef.current, ids);
    emitChange(cleared);
    setGeoFlags([]);
    setGeoDraft(
      guessSheetGeoDraft(
        cleared,
        displayRowsRef.current,
        ids,
        sheetHeaderRowId(cleared),
      ),
    );
  }

  return (
    <div
      ref={rootRef}
      tabIndex={0}
      data-sheets-values
      className="relative flex h-full min-h-0 select-none flex-col outline-none [&[data-sheet-dragging]_[data-sheet-sticky]]:pointer-events-none [&[data-sheet-col-moving]_tbody]:pointer-events-none [&[data-sheet-col-moving]_[data-sheet-field]]:transition-transform [&[data-sheet-col-moving]_[data-sheet-field]]:duration-150 [&[data-sheet-col-moving]_[data-sheet-field]]:ease-out"
    >
      {geoPaneOpen && geoDraft && geoReport ? (
        <SheetGeoRolePane
          columns={geoColumns}
          draft={geoDraft}
          report={geoReport}
          onDraft={setGeoDraft}
          onContinue={continueGeoRole}
          onShowCells={() => {
            setGeoFlags(geoReport.flagIssues);
            const first = geoReport.flagIssues[0];
            if (first) focusGeoIssue(first);
          }}
          onClear={clearGeoRole}
          canClear={sheetGeoDraftAssignments(geoDraft).some((item) => {
            const field = session.outputFields.find((entry) => entry.id === item.fieldId);
            return Boolean(field && sheetFieldHasGeospatialRole(field, session));
          })}
          onClose={() => {
            if (geoFlags.length && geoReport) setGeoFlags(geoReport.flagIssues);
            setGeoPaneOpen(false);
          }}
        />
      ) : null}
      {colSlotMounted
        ? createPortal(
            <div
              ref={colSlotBarRef}
              className="pointer-events-none fixed z-[400] hidden w-0.5 bg-[var(--accent)] shadow-[0_0_0_1px_rgba(255,255,255,0.85)]"
            />,
            document.body,
          )
        : null}
      {locateBusy ? (
        <div className="pointer-events-none absolute inset-x-0 top-8 z-30 flex justify-center">
          <div className="flex items-center gap-2 rounded-md border border-zinc-200 bg-white/95 px-3 py-1.5 shadow-lg">
            <span
              aria-hidden
              className="size-3.5 shrink-0 animate-spin rounded-full border-2 border-zinc-200 border-t-[var(--accent)]"
            />
            <span className="text-[12px] font-semibold text-zinc-800">
              {(() => {
                const verb = locateProgress?.label || "Locating";
                return locateProgress && locateProgress.total
                  ? `${verb} ${locateProgress.done.toLocaleString()} / ${locateProgress.total.toLocaleString()}…`
                  : `${verb}…`;
              })()}
            </span>
          </div>
        </div>
      ) : null}
      {findOpen ? (
        <div
          className="absolute top-2 right-2 z-[120] flex w-80 flex-col gap-1.5 rounded-md border border-zinc-200 bg-white p-2 shadow-lg"
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center gap-0.5">
            <Search
              className="size-3 shrink-0 text-zinc-400"
              strokeWidth={1.75}
            />
            {findReplaceOpen ? (
              <span className="min-w-0 flex-1 px-1 text-[12px] font-medium text-zinc-500">
                Find
              </span>
            ) : (
              <input
                ref={findInputRef}
                value={findQuery}
                onChange={(e) => {
                  setFindQuery(e.target.value);
                  setFindCursor(0);
                }}
                onKeyDown={onFindBarKeyDown}
                placeholder="Find"
                className="min-w-0 flex-1 bg-transparent px-1 py-0.5 text-[12px] outline-none"
              />
            )}
            <span className="w-11 shrink-0 text-center text-[10px] tabular-nums text-zinc-500">
              {findQuery.trim()
                ? findMatches.length
                  ? `${Math.min(findCursor, findMatches.length - 1) + 1}/${findMatches.length}`
                  : "0/0"
                : ""}
            </span>
            <button
              type="button"
              className="inline-flex size-5 cursor-pointer items-center justify-center rounded text-zinc-500 hover:bg-zinc-100 disabled:opacity-40"
              onClick={() => goFind(-1)}
              disabled={!findMatches.length}
              title="Previous Match"
              aria-label="Previous match"
            >
              <ChevronUp className="size-3" strokeWidth={2} />
            </button>
            <button
              type="button"
              className="inline-flex size-5 cursor-pointer items-center justify-center rounded text-zinc-500 hover:bg-zinc-100 disabled:opacity-40"
              onClick={() => goFind(1)}
              disabled={!findMatches.length}
              title="Next Match"
              aria-label="Next match"
            >
              <ChevronDown className="size-3" strokeWidth={2} />
            </button>
            {findReplaceOpen ? null : (
            <button
              type="button"
              className="h-5 cursor-pointer px-1 text-[10px] font-semibold text-zinc-500 hover:text-zinc-700"
              onClick={() => {
                setFindReplaceOpen(true);
                setFindCursor(0);
              }}
              title="Find And Replace"
            >
              Replace
            </button>
            )}
            <button
              type="button"
              className="inline-flex size-5 cursor-pointer items-center justify-center rounded text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
              onClick={closeFind}
              aria-label="Close find"
            >
              <X className="size-3" strokeWidth={2} />
            </button>
          </div>
          {findReplaceOpen ? (
            <div className="flex flex-col gap-1.5">
              <input
                ref={findInputRef}
                value={findQuery}
                onChange={(e) => {
                  setFindQuery(e.target.value);
                  setFindCursor(0);
                }}
                onKeyDown={onFindBarKeyDown}
                placeholder="Find"
                className="w-full rounded border border-zinc-200 px-1.5 py-1 text-[12px] outline-none focus:border-[var(--accent)]"
              />
              <input
                value={findReplace}
                onChange={(e) => setFindReplace(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    replaceFindOnce();
                  }
                }}
                placeholder="Replace With"
                className="w-full rounded border border-zinc-200 px-1.5 py-1 text-[12px] outline-none focus:border-[var(--accent)]"
              />
            </div>
          ) : null}
          {findReplaceOpen ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <label className="flex items-center gap-1.5 text-[10px] text-zinc-600">
              <input
                type="checkbox"
                checked={findCaseSensitive}
                onChange={(e) => setFindCaseSensitive(e.target.checked)}
                className="size-3"
              />
              Case Sensitive
            </label>
            <label className="flex items-center gap-1.5 text-[10px] text-zinc-600">
              <input
                type="checkbox"
                checked={findAcrossSheet}
                onChange={(e) => {
                  setFindAcrossSheet(e.target.checked);
                  setFindCursor(0);
                }}
                className="size-3"
              />
              Find Across Sheet
            </label>
          </div>
          ) : null}
          {findReplaceOpen ? (
            <div className="flex gap-1">
              <button
                type="button"
                onClick={replaceFindOnce}
                disabled={!findQuery.trim() || !activeFindMatch?.fieldId}
                className="flex-1 rounded bg-[var(--accent)] px-2 py-0.5 text-[10px] font-semibold text-white disabled:opacity-40"
              >
                Replace
              </button>
              <button
                type="button"
                onClick={replaceFindAll}
                disabled={!findQuery.trim()}
                className="flex-1 rounded border border-zinc-200 px-2 py-0.5 text-[10px] font-semibold text-zinc-700 hover:bg-zinc-50 disabled:opacity-40"
              >
                Replace All
              </button>
            </div>
          ) : null}
        </div>
      ) : null}
      {session.sources.length > 0 &&
      rows.length === 0 &&
      loadState !== "error" &&
      !(loadState === "ready" && rowsComplete) ? (
        <div
          className="flex shrink-0 items-center gap-2 border-b border-zinc-200 bg-zinc-50 px-3 py-1.5"
          role="status"
          aria-live="polite"
        >
          <span
            aria-hidden
            className="size-3 shrink-0 animate-spin rounded-full border-2 border-zinc-200 border-t-[var(--accent)]"
          />
          <span className="text-[12px] font-medium text-zinc-700">
            Loading…
          </span>
        </div>
      ) : null}
      <div
        ref={scrollRef}
        data-sheet-scroll=""
        className={`min-h-0 flex-1 overflow-auto overscroll-x-none overscroll-y-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ${
          viewBusy ? "opacity-60" : ""
        }`}
        style={
          {
            backgroundColor: sheetIsViewLocked(session)
              ? SHEET_LOCKED_SHEET_FILL
              : undefined,
            "--sheet-cell": sheetIsViewLocked(session)
              ? SHEET_LOCKED_SHEET_FILL
              : "#ffffff",
          } as CSSProperties
        }
      >
        <div
          className="relative pb-2 pr-2"
          style={{ zoom: zoomPct / 100 } as CSSProperties}
      >
        <table
          ref={tableRef}
          className="cursor-default select-none border-separate border-spacing-0 text-left text-[11px]"
          style={{ tableLayout: "fixed" }}
        >
          <colgroup>
            <col
              data-col="__corner"
              style={{ width: CORNER_W, minWidth: CORNER_W, maxWidth: CORNER_W }}
            />
            {windowedCols.map((item) =>
              item.kind === "spacer" ? (
                <GridColSpacer key={item.key} width={item.width} as="col" />
              ) : (
                <col
                  key={item.id}
                  data-col={item.id}
                  style={{
                    width: item.width,
                    minWidth: item.width,
                    maxWidth: item.width,
                  }}
                />
              ),
            )}
          </colgroup>
          {/* Sticky on cells only — sticky thead + sticky left corner fights and jitters. */}
          <thead data-sheet-sticky className="relative z-[80]">
            <tr className="h-[14px] text-[8px] font-medium leading-none tracking-wide">
              <th
                className={`sticky top-0 left-0 z-[82] cursor-pointer px-0.5 py-0 text-center text-[8px] font-medium ${
                  sheetSelected ? META_COL_SELECTED : META_COL
                }`}
                style={{
                  width: CORNER_W,
                  minWidth: CORNER_W,
                  maxWidth: CORNER_W,
                  height: LETTER_RAIL_H,
                  boxShadow: gridEdgeShadow({
                    pinRight: pinIds.length > 0,
                  }),
                }}
                title="Select All"
                aria-label="Select all"
                onClick={(e) => {
                  e.stopPropagation();
                  selectEntireSheet();
                }}
              >
                #
              </th>
              {windowedCols.map((item) => {
                if (item.kind === "spacer") {
                  return (
                    <GridColSpacer
                      key={item.key}
                      width={item.width}
                      height={LETTER_RAIL_H}
                      as="th"
                    />
                  );
                }
                if (item.id === STATUS_COL_KEY) {
                  return hiddenSet.has(STATUS_COL_KEY) ? (
                  <HiddenColumnGutter
                    key={STATUS_COL_KEY}
                    fieldId={STATUS_COL_KEY}
                    height={LETTER_RAIL_H}
                    stickyTop
                    stickyLeft={pinColLeft(STATUS_COL_KEY)}
                    selected={barIsSelected(STATUS_COL_KEY)}
                    onSelect={selectHiddenBar}
                  />
                ) : (
                <th
                  key={STATUS_COL_KEY}
                  data-sheet-letter=""
                  data-sheet-field={STATUS_COL_KEY}
                  title="Status"
                  onClick={(e) => {
                    e.stopPropagation();
                    selectLetterColumn(STATUS_COL_KEY, {
                      shiftKey: e.shiftKey,
                      ctrlKey: e.ctrlKey,
                      metaKey: e.metaKey,
                    });
                  }}
                  onContextMenu={(e) => openColumnMenu(e, STATUS_COL_KEY)}
                  style={{
                    ...colBoxStyle(STATUS_COL_KEY),
                    height: LETTER_RAIL_H,
                    ...(pinColLeft(STATUS_COL_KEY) != null
                      ? {
                          position: "sticky",
                          left: pinColLeft(STATUS_COL_KEY),
                          zIndex: Z_LETTER_PINNED,
                          top: 0,
                        }
                      : {}),
                    boxShadow: paintLetterShadow(STATUS_COL_KEY),
                  }}
                  className={`sticky top-0 z-[80] relative cursor-pointer px-1 py-0 text-center align-middle ${
                    metaRailClass(
                      columnChromeFull(STATUS_COL_KEY),
                      hintFieldIds.has(STATUS_COL_KEY),
                    )
                  }`}
                >
                  <div className="flex min-w-0 items-center justify-center gap-0.5 pr-1">
                    <span className="w-full text-center text-[8px] font-medium leading-none tracking-wide">
                      {sheetColumnLetter(0)}
                    </span>
                    {sortFieldId === STATUS_COL_KEY ? (
                      sortDir === "asc" ? (
                        <ArrowDownAZ
                          className={`size-2.5 shrink-0 ${
                            columnChromeFull(STATUS_COL_KEY)
                              ? "text-white"
                              : "text-[var(--accent)]"
                          }`}
                          strokeWidth={1.75}
                        />
                      ) : (
                        <ArrowUpAZ
                          className={`size-2.5 shrink-0 ${
                            columnChromeFull(STATUS_COL_KEY)
                              ? "text-white"
                              : "text-[var(--accent)]"
                          }`}
                          strokeWidth={1.75}
                        />
                      )
                    ) : null}
                  </div>
                  <div
                    role="separator"
                    aria-orientation="vertical"
                    title={resizeTitle}
                    className="absolute top-0 right-0 z-20 h-full w-2.5 cursor-col-resize hover:bg-[var(--accent)]/40"
                    onPointerDown={(e) => beginColResize(STATUS_COL_KEY, e)}
                    onDoubleClick={(e) =>
                      onResizeDoubleClick(STATUS_COL_KEY, e)
                    }
                  />
                </th>
                );
                }
                const padIndex = parseSheetPadCol(item.id);
                if (padIndex != null) {
                  const i = padIndex;
                  const padId = item.id;
                  const selected = columnChromeFull(padId);
                  const hinted = hintFieldIds.has(padId);
                  return (
                <th
                  key={`empty-h-${i}`}
                  data-sheet-letter=""
                  data-sheet-field={padId}
                  title={undefined}
                  onClick={(e) => {
                    e.stopPropagation();
                    selectLetterColumn(padId, {
                      shiftKey: e.shiftKey,
                      ctrlKey: e.ctrlKey,
                      metaKey: e.metaKey,
                    });
                  }}
                  onContextMenu={(e) => openColumnMenu(e, padId)}
                  style={{
                    height: LETTER_RAIL_H,
                    boxShadow: paintLetterShadow(padId),
                  }}
                  className={`sticky top-0 z-[80] cursor-pointer px-1 py-0 text-center align-middle ${
                    metaRailClass(selected, hinted, true)
                  }`}
                >
                  <span className="block w-full text-center text-[8px] font-medium leading-none tracking-wide">
                    {gridColLetter(orderedFields.length + i)}
                  </span>
                  </th>
                  );
                }
                const found = fieldIndexById.get(item.id);
                if (!found) return null;
                const f = found.field;
                const fieldIndex = found.index;
                if (hiddenSet.has(f.id)) {
                  return (
                    <HiddenColumnGutter
                      key={f.id}
                      fieldId={f.id}
                      height={LETTER_RAIL_H}
                      stickyTop
                      stickyLeft={pinColLeft(f.id)}
                      selected={barIsSelected(f.id)}
                      onSelect={selectHiddenBar}
                    />
                  );
                }
                const selected = columnChromeFull(f.id);
                const hinted = hintFieldIds.has(f.id);
                const isSorted = sortFieldId === f.id;
                const geoLocked = sheetColumnReorderLocked(f, session);
                const moving = colMovingId === f.id;
                return (
                  <th
                    key={f.id}
                    data-sheet-letter=""
                    data-sheet-field={f.id}
                    title={
                      geoLocked
                        ? hoverData(f.alias || f.name)
                        : "Drag to move column"
                    }
                    onPointerDown={(e) => {
                      if (
                        e.target instanceof Element &&
                        e.target.closest("[role='separator']")
                      ) {
                        return;
                      }
                      beginColMove(f.id, e);
                    }}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (colMovedRef.current || skipLetterClickRef.current) {
                        colMovedRef.current = false;
                        skipLetterClickRef.current = false;
                        return;
                      }
                      selectLetterColumn(f.id, {
                        shiftKey: e.shiftKey,
                        ctrlKey: e.ctrlKey,
                        metaKey: e.metaKey,
                      });
                    }}
                    onContextMenu={(e) => openColumnMenu(e, f.id)}
                    style={{
                      ...colBoxStyle(f.id),
                      height: LETTER_RAIL_H,
                      ...(pinColLeft(f.id) != null
                        ? {
                            position: "sticky",
                            left: pinColLeft(f.id),
                            zIndex: Z_LETTER_PINNED,
                            top: 0,
                          }
                        : {}),
                      boxShadow: paintLetterShadow(f.id),
                      opacity: moving ? 0.45 : undefined,
                    }}
                    className={`sticky top-0 z-[80] relative touch-none px-1 py-0 text-center align-middle ${
                      geoLocked ? "cursor-pointer" : "cursor-grab"
                    } ${metaRailClass(selected, hinted)} ${
                      moving ? "cursor-grabbing" : ""
                    }`}
                  >
                    <div className="flex min-w-0 items-center justify-center gap-0.5 pr-1">
                      <span
                        className="w-full text-center text-[8px] font-medium leading-none tracking-wide"
                      >
                        {gridColLetter(fieldIndex)}
                      </span>
                      {isSorted ? (
                        sortDir === "asc" ? (
                          <ArrowDownAZ
                            className={`size-2.5 shrink-0 ${
                              selected ? "text-white" : "text-[var(--accent)]"
                            }`}
                            strokeWidth={1.75}
                          />
                        ) : (
                          <ArrowUpAZ
                            className={`size-2.5 shrink-0 ${
                              selected ? "text-white" : "text-[var(--accent)]"
                            }`}
                            strokeWidth={1.75}
                          />
                        )
                      ) : null}
                    </div>
                    <div
                      role="separator"
                      aria-orientation="vertical"
                      title={resizeTitle}
                      className="absolute top-0 right-0 z-20 h-full w-2.5 cursor-col-resize hover:bg-[var(--accent)]/40"
                      onPointerDown={(e) => beginColResize(f.id, e)}
                      onDoubleClick={(e) => onResizeDoubleClick(f.id, e)}
                    />
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {paintedEntries.map(({ row, rowIndex }, entryIndex) => {
                const prev = paintedEntries[entryIndex - 1];
                const gapAbove =
                  prev && rowIndex > prev.rowIndex + 1
                    ? (rowIndex - prev.rowIndex - 1) * BODY_ROW_H
                    : entryIndex === 0 && rowIndex > 0
                      ? rowIndex * BODY_ROW_H
                      : 0;
                const rowGutterSelected = rowChromeFull(row.id);
                const rowGutterHinted = hintRowIds.has(row.id);
                const isTitleRow = isSheetTitleRow(row.id);
                const isHeaderRole = row.id === headerRoleRowId;
                return (
                <Fragment key={row.id}>
                <GridRowSpacer height={gapAbove} colSpan={windowColSpan} />
                <tr
                  data-sheet-sticky={
                    rowIndex < frozenThrough ? "" : undefined
                  }
                  ref={(el) => {
                    if (el) rowRefs.current.set(row.id, el);
                    else rowRefs.current.delete(row.id);
                  }}
                >
                  <td
                    onClick={(e) => {
                      e.stopPropagation();
                      if (e.shiftKey || e.ctrlKey || e.metaKey) e.preventDefault();
                      setEditingCell(null);
                      setSheetSelected(false);
                      setCellRange(null);
                      setPickedCells(null);
                      selectField(null);
                      selectRow(row.id, {
                        shiftKey: e.shiftKey,
                        ctrlKey: e.ctrlKey,
                        metaKey: e.metaKey,
                      });
                      const fieldId =
                        (activeCell?.fieldId &&
                        orderedFields.some((f) => f.id === activeCell.fieldId)
                          ? activeCell.fieldId
                          : null) ||
                        selectedFieldId ||
                        orderedFields[0]?.id ||
                        null;
                      if (fieldId) {
                        setActiveCell({ rowId: row.id, fieldId });
                      }
                    }}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      if (readOnly) return;
                      setSelectedRowId(row.id);
                      setCtxMenu({
                        x: e.clientX,
                        y: e.clientY,
                        target: "row",
                        rowId: row.id,
                        fieldId:
                          selectedFieldId ||
                          orderedFields[0]?.id ||
                          sheetPadColId(0),
                      });
                    }}
                    title={isHeaderRole ? "Header" : undefined}
                    className={`sticky left-0 z-20 cursor-pointer px-0 py-0.5 text-center align-middle ${
                      metaRailClass(rowGutterSelected, rowGutterHinted, true)
                    }`}
                    style={{
                        width: CORNER_W,
                        minWidth: CORNER_W,
                        maxWidth: CORNER_W,
                        height: BODY_ROW_H,
                        ...freezePos(rowIndex, "gutter"),
                        boxShadow: gridEdgeShadow({
                          pinBottom: rowIndex === frozenThrough - 1,
                          pinRight: pinIds.length > 0,
                        }),
                    }}
                  >
                    <span className="text-[10px] tabular-nums leading-none">
                      {rowIndex + 1}
                    </span>
                  </td>
                  {windowedCols.map((item) => {
                    if (item.kind === "spacer") {
                      return (
                        <GridColSpacer
                          key={item.key}
                          width={item.width}
                          height={BODY_ROW_H}
                        />
                      );
                    }
                    if (item.id === STATUS_COL_KEY) {
                      const showStatusHandle =
                        fillHandleCell?.rowId === row.id &&
                        fillHandleCell.fieldId === STATUS_COL_KEY;
                      return hiddenSet.has(STATUS_COL_KEY) ? (
                      <HiddenColumnGutter
                        key={STATUS_COL_KEY}
                        fieldId={STATUS_COL_KEY}
                        height={BODY_ROW_H}
                        stickyLeft={pinColLeft(STATUS_COL_KEY)}
                        extraStyle={freezePos(rowIndex, "cell")}
                        selected={barIsSelected(STATUS_COL_KEY)}
                        rowId={row.id}
                        onSelect={selectHiddenBar}
                      />
                    ) : (
                    <td
                      key={STATUS_COL_KEY}
                      data-sheet-cell=""
                      data-sheet-row={row.id}
                      data-sheet-field={STATUS_COL_KEY}
                      onPointerDown={(e) => {
                        if (e.button !== 0) return;
                        if (e.shiftKey || e.ctrlKey || e.metaKey) {
                          e.preventDefault();
                        }
                        beginRangeSelect(row.id, STATUS_COL_KEY, e);
                      }}
                      onContextMenu={(e) =>
                        openCellMenu(e, row.id, STATUS_COL_KEY)
                      }
                      style={{
                          ...colBoxStyle(STATUS_COL_KEY),
                          height: BODY_ROW_H,
                          minHeight: BODY_ROW_H,
                          ...freezePos(rowIndex, "cell"),
                          ...(pinColLeft(STATUS_COL_KEY) != null
                            ? {
                                position: "sticky",
                                left: pinColLeft(STATUS_COL_KEY),
                                zIndex:
                                  rowIndex < frozenThrough
                                    ? Z_FROZEN_PINNED
                                    : Z_PINNED_SCROLL,
                              }
                            : {}),
                          ...(showStatusHandle
                            ? {
                                zIndex:
                                  rowIndex < frozenThrough
                                    ? Z_FILL_HANDLE_FROZEN
                                    : Z_FILL_HANDLE,
                              }
                            : {}),
                          boxShadow: paintCellShadow(
                            row.id,
                            STATUS_COL_KEY,
                            rowIndex,
                          ),
                          ...(selectionCovers(row.id, STATUS_COL_KEY)
                            ? { backgroundColor: sheetSelectionFill() }
                            : {}),
                      }}
                      className={`relative isolate px-1 py-px align-middle ${
                        sheetEffectiveBold(
                          resolveSheetCellStyle(session, row.id, STATUS_COL_KEY),
                          isHeaderRole,
                        )
                          ? "font-bold"
                          : ""
                      } ${
                        resolveSheetCellStyle(session, row.id, STATUS_COL_KEY)
                          ?.italic
                          ? "italic"
                          : ""
                      } ${
                        rowIndex < frozenThrough &&
                        !selectionCovers(row.id, STATUS_COL_KEY)
                          ? "bg-[var(--sheet-cell,white)]"
                          : ""
                      } ${
                        showStatusHandle
                          ? rowIndex < frozenThrough
                            ? ""
                            : "z-[18]"
                          : pinColLeft(STATUS_COL_KEY) != null &&
                              rowIndex >= frozenThrough
                            ? "z-[10]"
                            : rowIndex < frozenThrough
                              ? ""
                              : "z-0"
                      }`}
                    >
                      {isTitleRow ? (
                        <span className="min-w-0 truncate px-1 py-px text-[11px]">
                          Status
                      </span>
                      ) : sheetRowStatusLabel(row, matchRole) ? (
                        <span className="min-w-0 truncate px-1 py-px text-[11px] font-medium">
                          {findMarkedText(
                            sheetRowStatusLabel(row, matchRole),
                            row.id,
                            null,
                          )}
                        </span>
                      ) : null}
                      {showStatusHandle ? (
                        <SheetFillHandle
                          onPointerDown={beginFillDrag}
                          onFillColumn={fillFormulaColumn}
                        />
                      ) : null}
                    </td>
                    );
                    }
                    const padIndex = parseSheetPadCol(item.id);
                    if (padIndex != null) {
                      const i = padIndex;
                      return (
                    <SheetPadCell
                      key={`empty-${row.id}-${i}`}
                      {...bindPadCell(row.id, sheetPadColId(i), {
                        isLastRow: emptyRowCount === 0 && rowIndex === lastRowIndex,
                        rightColSelected:
                          i < emptyColCount - 1 &&
                          selectedFieldSet.has(sheetPadColId(i + 1)),
                        rightInRow: i < emptyColCount - 1,
                        bottomRowSelected: Boolean(
                          visibleRows[rowIndex + 1]
                            ? effectiveSelectedRowId ===
                              visibleRows[rowIndex + 1]!.id
                            : emptyRowCount > 0 &&
                                effectiveSelectedRowId === sheetPadRowId(0),
                        ),
                        freezeIndex: rowIndex,
                      })}
                    />
                      );
                    }
                    const found = fieldIndexById.get(item.id);
                    if (!found) return null;
                    const field = found.field;
                    if (hiddenSet.has(field.id)) {
                      return (
                        <HiddenColumnGutter
                          key={field.id}
                          fieldId={field.id}
                          height={BODY_ROW_H}
                          stickyLeft={pinColLeft(field.id)}
                          extraStyle={freezePos(rowIndex, "cell")}
                          selected={barIsSelected(field.id)}
                          rowId={row.id}
                          onSelect={selectHiddenBar}
                        />
                      );
                    }
                    const cv = sheetCellView(field, row, isTitleRow);
                    const value = cv.value;
                    const isManual = cv.isManual;
                    const isSuggestion = cv.isSuggestion;
                    const empty = cv.empty;
                    const measurePending =
                      empty &&
                      !isTitleRow &&
                      !rowsComplete &&
                      (field.valueRule?.kind === "polygon_area" ||
                        field.valueRule?.kind === "geometry_length");
                    const fillPending =
                      (columnFillBusy || measurePending) &&
                      empty &&
                      (measurePending ||
                        isSheetSpatialWithinField(field) ||
                        isSheetLookupField(field)) &&
                      !session.columnFillResults?.[row.id]?.[field.id];
                    const locatePending =
                      locateBusy &&
                      empty &&
                      !isTitleRow &&
                      locateFieldIds.includes(field.id);
                    const polygonFillResult =
                      session.columnFillResults?.[row.id]?.[field.id];
                    const polygonFillHint =
                      empty &&
                      !fillPending &&
                      isSheetSpatialWithinField(field)
                        ? sheetPolygonFillEmptyHint(
                            polygonFillResult,
                            field.valueRule?.kind === "spatial_within"
                              ? field.valueRule.nameField
                              : undefined,
                          )
                        : null;
                    const polygonFillPlaceholder =
                      empty &&
                      !fillPending &&
                      isSheetSpatialWithinField(field)
                        ? sheetPolygonFillPlaceholder(polygonFillResult)
                        : null;
                    const findHit = session.findResults?.[row.id]?.[field.id];
                    const viewLocked = sheetIsViewLocked(session);
                    const isCoord = sheetIsCoordinateField(field, session);
                    const geoUnlocked = sheetGeospatialFieldIsUnlocked(
                      session,
                      field.id,
                    );
                    const isCellLocked =
                      !isTitleRow &&
                      (viewLocked || (isCoord && !geoUnlocked));
                    const cellStyle = cv.cellStyle;
                    const isEditing =
                      !isCellLocked &&
                      editingCell?.rowId === row.id &&
                      editingCell?.fieldId === field.id;
                    const covered = selectionCovers(row.id, field.id);
                    const storedRaw = session.manualValues?.[row.id]?.[field.id];
                    const presented = cv.presented;
                    const displayText = cv.displayText;
                    const liveDraft =
                      isEditing && editText != null ? editText : null;
                    const formulaEditing =
                      isEditing &&
                      isSheetFormulaDraft(
                        liveDraft ??
                          (typeof storedRaw === "string" ? storedRaw : ""),
                      );
                    const storedHref = isEditing ? null : cv.storedHref;
                    const linkRuns = isEditing ? [] : cv.linkRuns;
                    const hasLinks = isEditing ? false : cv.hasLinks;
                    const editValue =
                      liveDraft != null
                        ? liveDraft
                        : formulaEditing
                          ? String(storedRaw)
                          : displayText;
                    const freezeStyle = freezePos(rowIndex, "cell");
                    const pinLeft = pinColLeft(field.id);
                    const wrapMode = normalizeSheetTextWrap(cellStyle?.wrap);
                    const isWrap = wrapMode === "wrap";
                    const hasHardBreaks = displayText.includes("\n");
                    /** Row grows for Wrap or for Alt+Enter lines; Cut does not wrap a long line. */
                    const growCell = isWrap || hasHardBreaks;
                    const showHandle =
                      fillHandleCell?.rowId === row.id &&
                      fillHandleCell.fieldId === field.id &&
                      !isEditing;
                    const cellShadows = paintCellShadow(
                      row.id,
                      field.id,
                      rowIndex,
                    );
                    const showGeoLock = isHeaderRole && isCoord && !viewLocked;
                    const showHeaderFilter = isHeaderRole && !isCoord;
                    const headerClipPad =
                      isHeaderRole && !isEditing && !isWrap
                        ? (showGeoLock ? 14 : 0) + (showHeaderFilter ? 14 : 0)
                        : 0;
                    const textOverflowClass = isWrap
                      ? "whitespace-pre-wrap break-words"
                      : hasHardBreaks
                        ? "block w-full min-w-0 overflow-hidden whitespace-pre"
                        : isHeaderRole
                          ? "overflow-hidden whitespace-nowrap"
                          : "truncate";
                    const editWrapClass = isWrap
                      ? "whitespace-pre-wrap break-words"
                      : hasHardBreaks
                        ? "whitespace-pre"
                        : "whitespace-nowrap";
                    return (
                      <td
                        key={field.id}
                        data-sheet-cell=""
                        data-sheet-row={row.id}
                        data-sheet-field={field.id}
                        onPointerDown={(e) => {
                          if (beginFormulaPoint(e, row.id, field.id)) return;
                          if (isEditing) {
                            const area = e.currentTarget.querySelector(
                              "[data-edit-cell]",
                            );
                            if (
                              area instanceof HTMLTextAreaElement &&
                              document.activeElement !== area &&
                              !(
                                e.target instanceof Element &&
                                e.target.closest("[data-edit-cell]")
                              )
                            ) {
                              area.focus();
                            }
                            return;
                          }
                          if (e.button !== 0) return;
                          if (e.shiftKey || e.ctrlKey || e.metaKey) {
                            e.preventDefault();
                          }
                          beginRangeSelect(row.id, field.id, e);
                        }}
                        onContextMenu={(e) =>
                          openCellMenu(e, row.id, field.id)
                        }
                        onClick={(e) => {
                          e.stopPropagation();
                          if (e.detail >= 3) {
                            e.preventDefault();
                            if (isCellLocked) return;
                            const formula =
                              typeof storedRaw === "string" &&
                              isSheetFormulaDraft(storedRaw);
                            beginEdit(row.id, field.id, {
                              selectAll: true,
                              initial: formula
                                ? closeSheetFormulaParen(storedRaw)
                                : displayText,
                            });
                            return;
                          }
                          if (isEditing) return;
                        }}
                        onDoubleClick={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          cancelFollowCellLink();
                          if (isCellLocked) return;
                          const formula =
                            typeof storedRaw === "string" &&
                            isSheetFormulaDraft(storedRaw);
                          beginEdit(row.id, field.id, {
                            initial: formula
                              ? closeSheetFormulaParen(storedRaw)
                              : displayText,
                            wordAtX: formula ? undefined : e.clientX,
                          });
                        }}
                        title={
                          isEditing
                            ? undefined
                            : hoverData(displayText) ||
                              hoverData(polygonFillHint) ||
                              (isCellLocked ? "Locked" : undefined)
                        }
                        style={{
                          ...colBoxStyle(field.id),
                          minHeight: BODY_ROW_H,
                          height: growCell ? undefined : BODY_ROW_H,
                          ...freezeStyle,
                          ...(pinLeft != null
                            ? {
                                position: "sticky",
                                left: pinLeft,
                                zIndex:
                                  rowIndex < frozenThrough
                                    ? Z_FROZEN_PINNED
                                    : Z_PINNED_SCROLL,
                              }
                            : {}),
                          ...(showHandle
                            ? {
                                zIndex:
                                  rowIndex < frozenThrough
                                    ? Z_FILL_HANDLE_FROZEN
                                    : Z_FILL_HANDLE,
                              }
                            : {}),
                          ...(cellStyle?.fill
                            ? {
                                backgroundColor: covered
                                  ? sheetSelectionFill(cellStyle.fill)
                                  : cellStyle.fill,
                              }
                            : covered
                              ? { backgroundColor: sheetSelectionFill() }
                              : {}),
                          ...(cellStyle?.color ? { color: cellStyle.color } : {}),
                          ...(cellStyle?.align
                            ? { textAlign: cellStyle.align }
                            : !isTitleRow &&
                                !formulaEditing &&
                                (presented
                                  ? presented.numeric
                                  : field.type === "number" ||
                                    typeof value === "number" ||
                                    parseSheetTypedCellValue(displayText) !==
                                      displayText)
                              ? { textAlign: "right" }
                              : {}),
                          ...(cellStyle?.fontSize
                            ? { fontSize: `${cellStyle.fontSize}px` }
                            : {}),
                          boxShadow: cellShadows,
                        }}
                        className={`${
                          isHeaderRole ? "pl-1 pr-px" : "px-1"
                        } py-px ${
                          growCell ? "align-top" : "align-middle"
                        } ${
                          sheetEffectiveBold(cellStyle, isHeaderRole)
                            ? "font-bold"
                            : ""
                        } ${cellStyle?.italic ? "italic" : ""} ${
                          (isEditing && isTitleRow && !isWrap) ||
                          !(
                            isEditing ||
                            showHandle ||
                            isWrap ||
                            (findSourceOpen?.rowId === row.id &&
                              findSourceOpen.fieldId === field.id)
                          )
                            ? "relative overflow-hidden"
                            : "relative isolate overflow-visible"
                        } ${
                          showHandle
                            ? rowIndex < frozenThrough
                              ? ""
                              : "z-[18]"
                            : rowIndex < frozenThrough
                              ? ""
                              : pinLeft != null
                                ? "z-[10]"
                                : "z-0"
                        } ${
                          rowIndex < frozenThrough &&
                          !cellStyle?.fill &&
                          !covered
                            ? "bg-[var(--sheet-cell,white)]"
                                  : ""
                        }`}
                      >
                        <div
                          className={`relative flex min-h-[22px] min-w-0 ${
                            isHeaderRole ? "gap-0" : "gap-0.5"
                          } ${
                            isWrap
                              ? "items-start overflow-visible whitespace-pre-wrap"
                              : growCell
                                ? "items-start overflow-hidden"
                                : isEditing &&
                                    formulaDraftHasRefColors(editValue)
                                  ? "items-center overflow-visible"
                                  : "items-center overflow-hidden"
                          }`}
                        >
                          {isEditing ? (
                          <>
                          <textarea
                            data-edit-cell={`${row.id}:${field.id}`}
                            tabIndex={0}
                            wrap={isWrap ? "soft" : "off"}
                            rows={Math.max(1, editValue.split("\n").length)}
                            value={editValue}
                            onPointerDown={(e) => e.stopPropagation()}
                            onChange={(e) => {
                              if (isCellLocked) return;
                              formulaPointingRef.current = false;
                              formulaAnchorRef.current = null;
                              setSuggestHi(0);
                              setSuggestHidden(false);
                              rememberEditText(e.target.value);
                            }}
                            onBlur={() => {
                              if (skipBlurCommitRef.current) return;
                              if (suppressFormulaBlurRef.current) {
                                suppressFormulaBlurRef.current = false;
                                placeFormulaCaret();
                                return;
                              }
                              if (editTextRef.current == null) {
                                setEditingCell((cur) =>
                                  cur?.rowId === row.id &&
                                  cur?.fieldId === field.id
                                    ? null
                                    : cur,
                                );
                                return;
                              }
                              commitTypedCell(row.id, field.id);
                              closeTypedCheckpoint();
                              clearEditText();
                              setEditingCell((cur) =>
                                cur?.rowId === row.id &&
                                cur?.fieldId === field.id
                                  ? null
                                  : cur,
                              );
                            }}
                            onMouseDown={(e) => {
                              if (e.detail >= 3) e.preventDefault();
                            }}
                            onMouseUp={(e) => {
                              if (e.detail >= 2) {
                                e.preventDefault();
                                applyInputClickSelect(e.currentTarget, e);
                              }
                            }}
                            onClick={(e) => {
                              if (e.detail >= 2) {
                                e.preventDefault();
                                applyInputClickSelect(e.currentTarget, e);
                              }
                            }}
                            onKeyDown={(e) => {
                              onFormulaEditKey(e, editValue);
                              if (e.defaultPrevented) return;
                              if (e.key === "Enter" && e.altKey) {
                                e.preventDefault();
                                e.stopPropagation();
                                if (isCellLocked) return;
                                insertEditorNewline(e.currentTarget, (next) =>
                                  rememberEditText(next),
                                );
                                return;
                              }
                              if (e.key === "Escape") {
                                e.currentTarget.blur();
                              }
                            }}
                            style={{
                              ...formulaEditStyle(editValue),
                              ...(!isSheetFormulaDraft(editValue)
                                ? {
                                    color: "inherit",
                                    caretColor: cellStyle?.color || "#27272a",
                                  }
                                : {}),
                            }}
                            className={`no-scrollbar relative z-[1] w-full min-w-0 resize-none overflow-hidden select-text py-px outline-none ${
                              isSheetFormulaDraft(editValue)
                                ? FORMULA_FACE
                                : "bg-transparent text-[11px] leading-snug"
                            } ${
                              isHeaderRole ? "px-0" : "px-1"
                            } ${editWrapClass} ${
                              isSuggestion && !cellStyle?.fill
                                ? "border-violet-300 bg-violet-50/70"
                                : ""
                            }`}
                          />
                          <FormulaSuggestMenu
                            draft={editValue}
                            hi={suggestHi}
                            hidden={suggestHidden}
                            onHover={setSuggestHi}
                            onPick={applyFormulaSuggestion}
                            onClose={() => setSuggestHidden(true)}
                          />
                          </>
                          ) : hasLinks ? (
                            <span
                              className={`min-w-0 flex-1 text-[11px] ${
                                isHeaderRole ? "px-0" : "px-1"
                              } ${textOverflowClass} ${
                                growCell ? "block leading-snug" : ""
                              }`}
                              style={{
                                color: cellStyle?.color || "inherit",
                                ...(headerClipPad
                                  ? { paddingRight: headerClipPad }
                                  : {}),
                              }}
                            >
                              {linkRuns.map((run, i) =>
                                run.kind === "link" ? (
                                  <span
                                    key={`lnk-${i}-${run.href}`}
                                    data-sheet-link=""
                                    data-docs-href={run.href}
                                    title={run.href}
                                    className="underline decoration-[0.5px] underline-offset-2"
                                    style={{
                                      color:
                                        cellStyle?.color || DOCS_LINK_COLOR,
                                    }}
                                    onClick={(e) => {
                                      e.preventDefault();
                                      e.stopPropagation();
                                      if (e.detail >= 2) {
                                        cancelFollowCellLink();
                                        return;
                                      }
                                      scheduleFollowCellLink(run.href);
                                    }}
                                  >
                                    {findMarkedText(
                                      run.text,
                                      row.id,
                                      field.id,
                                    )}
                                  </span>
                                ) : (
                                  <span key={`txt-${i}`}>
                                    {findMarkedText(
                                      run.text,
                                      row.id,
                                      field.id,
                                    )}
                                  </span>
                                ),
                              )}
                            </span>
                          ) : (
                            <span
                              className={`min-w-0 flex-1 py-px text-[11px] ${
                                isHeaderRole ? "px-0" : "px-1"
                              } ${textOverflowClass} ${
                                growCell ? "block leading-snug" : ""
                              } ${
                                presented?.error ? "font-medium" : ""
                              } ${
                                isSuggestion && !cellStyle?.fill
                                  ? "rounded border border-violet-300 bg-violet-50/70"
                                  : ""
                              }`}
                              style={{
                                color: presented?.error
                                  ? "#b91c1c"
                                  : cellStyle?.color || "inherit",
                                ...(headerClipPad
                                  ? { paddingRight: headerClipPad }
                                  : {}),
                              }}
                            >
                              {findMarkedText(displayText, row.id, field.id)}
                            </span>
                          )}
                          {isHeaderRole && !isEditing ? (
                            <span
                              className={`flex shrink-0 items-center gap-px ${
                                isWrap
                                  ? ""
                                  : "absolute top-1/2 right-0 -translate-y-1/2"
                              }`}
                            >
                              {showGeoLock ? (
                                <SheetHoldLockButton
                                  locked={!geoUnlocked}
                                  title={
                                    geoUnlocked
                                      ? "Lock geospatial column"
                                      : "Hold to unlock geospatial column"
                                  }
                                  onLock={() =>
                                    emitChange(
                                      setSheetGeospatialFieldUnlocked(
                                        sessionRef.current,
                                        field.id,
                                        false,
                                      ),
                                    )
                                  }
                                  onUnlock={() =>
                                    emitChange(
                                      setSheetGeospatialFieldUnlocked(
                                        sessionRef.current,
                                        field.id,
                                        true,
                                      ),
                                    )
                                  }
                                />
                              ) : null}
                              {showHeaderFilter ? (
                                <button
                                  type="button"
                                  tabIndex={-1}
                                  title="Filter"
                                  aria-label="Filter column"
                                  onPointerDown={(e) => e.stopPropagation()}
                                  onMouseDown={(e) => e.stopPropagation()}
                                  onClick={(e) => {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    selectFields([field.id]);
                                    const rect =
                                      e.currentTarget.getBoundingClientRect();
                                    setHeaderFilter({
                                      fieldId: field.id,
                                      x: rect.left + rect.width / 2,
                                      y: rect.bottom,
                                    });
                                  }}
                                  className={`relative z-10 flex size-3 items-center justify-center hover:text-zinc-600 ${
                                    sheetColumnFilterIsActive(
                                      filterForSheetField(
                                        columnFilters,
                                        field.id,
                                      ),
                                    )
                                      ? "text-[var(--accent)]"
                                      : "text-zinc-400"
                                  }`}
                                >
                                  <ListFilter
                                    className="size-2"
                                    strokeWidth={2.25}
                                  />
                                </button>
                              ) : null}
                            </span>
                          ) : null}
                          {fillPending || locatePending ? (
                            <span
                              aria-hidden
                              className={`pointer-events-none absolute left-1.5 size-3 animate-spin rounded-full border-2 ${
                                locatePending
                                  ? "border-zinc-200 border-t-[var(--accent)]"
                                  : "border-amber-200 border-t-amber-700"
                              }`}
                            />
                          ) : null}
                          {!isEditing &&
                          !fillPending &&
                          !locatePending &&
                          polygonFillPlaceholder ? (
                            <span
                              aria-hidden
                              className="pointer-events-none absolute left-1.5 right-1.5 truncate text-[11px] text-amber-900/80"
                            >
                              {polygonFillPlaceholder}
                            </span>
                          ) : null}
                          {isSuggestion ? (
                            <button
                              type="button"
                              title="Accept"
                              onClick={(e) => {
                                e.stopPropagation();
                                emitChange(
                                  acceptSheetSuggestion(
                                    sessionRef.current,
                                    row.id,
                                    field.id,
                                  ),
                                );
                              }}
                              className="inline-flex size-5 shrink-0 items-center justify-center rounded text-emerald-600 hover:bg-emerald-50"
                            >
                              <Check className="size-3" strokeWidth={2} />
                            </button>
                          ) : null}
                          {findHit && !isEditing ? (
                            <button
                              type="button"
                              title={
                                findHit.url
                                  ? findHit.title || "Open source"
                                  : findHit.status === "answered"
                                    ? findHit.title || "Source"
                                    : "Not found"
                              }
                              onClick={(e) => {
                                e.stopPropagation();
                                setFindSourceOpen((cur) =>
                                  cur?.rowId === row.id &&
                                  cur.fieldId === field.id
                                    ? null
                                    : { rowId: row.id, fieldId: field.id },
                                );
                              }}
                              className={`inline-flex size-5 shrink-0 items-center justify-center rounded ${
                                findHit.url
                                  ? "text-sky-700 hover:bg-sky-50"
                                  : "text-zinc-400 hover:bg-zinc-100"
                              }`}
                            >
                              {findHit.url ? (
                                <ExternalLink
                                  className="size-3"
                                  strokeWidth={1.75}
                                />
                              ) : findHit.status === "answered" ? (
                                <FileText
                                  className="size-3"
                                  strokeWidth={1.75}
                                />
                              ) : (
                                <span className="text-[9px] font-bold">?</span>
                              )}
                            </button>
                          ) : null}
                          {findSourceOpen?.rowId === row.id &&
                          findSourceOpen.fieldId === field.id &&
                          findHit ? (
                            <FindSourcePopover
                              result={findHit}
                              onClose={() => setFindSourceOpen(null)}
                            />
                          ) : null}
                        </div>
                        {geoFlagSet.has(`${row.id}\0${field.id}`) && !isEditing ? (
                          <span
                            title={
                              paintedGeoFlags.find(
                                (issue) =>
                                  issue.rowId === row.id &&
                                  issue.fieldId === field.id,
                              )?.detail || "Check this value"
                            }
                            className="pointer-events-none absolute bottom-0 left-0 z-20 h-0 w-0 border-b-[8px] border-r-[8px] border-b-amber-500 border-r-transparent"
                          />
                        ) : null}
                        {cellStyle?.comment && !isEditing ? (
                          <button
                            type="button"
                            title="Comment"
                            aria-label="Comment"
                            onClick={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              openCommentUi(row.id, field.id, {
                                clientX: e.clientX,
                                clientY: e.clientY,
                              });
                            }}
                            onPointerEnter={(e) => {
                              if (commentOpen) return;
                              openCommentUi(row.id, field.id, {
                                clientX: e.clientX,
                                clientY: e.clientY,
                              });
                            }}
                            className="absolute top-0 right-0 z-20 h-0 w-0 border-t-[8px] border-l-[8px] border-t-amber-400 border-l-transparent p-0"
                          />
                        ) : null}
                        {showHandle ? (
                          <SheetFillHandle
                            onPointerDown={beginFillDrag}
                            onFillColumn={fillFormulaColumn}
                          />
                        ) : null}
                      </td>
                    );
                  })}
                </tr>
                </Fragment>
                );
              })}
            <GridRowSpacer height={dataRowWin.bottomPad} colSpan={windowColSpan} />
            <GridRowSpacer height={emptyRowWin.topPad} colSpan={windowColSpan} />
            {emptyRowCount > 0
              ? Array.from(
                  { length: Math.max(0, emptyRowWin.end - emptyRowWin.start) },
                  (_, k) => {
                  const i = emptyRowWin.start + k;
                  const padRowId = sheetPadRowId(i);
                  const rowSelected = rowChromeFull(padRowId);
                  const rowHinted = hintRowIds.has(padRowId);
                  const isLastRow = i === emptyRowCount - 1;
                  const bottomRowSelected =
                    !isLastRow &&
                    selectedRowSet.has(sheetPadRowId(i + 1));
                  return (
                  <tr
                    key={`pad-row-${i}`}
                    ref={(el) => {
                      if (el) rowRefs.current.set(padRowId, el);
                      else rowRefs.current.delete(padRowId);
                    }}
                  >
                    <td
                      onClick={(e) => {
                        e.stopPropagation();
                        if (e.shiftKey || e.ctrlKey || e.metaKey) e.preventDefault();
                        setEditingCell(null);
                        setSheetSelected(false);
                        setCellRange(null);
                        setPickedCells(null);
                        selectField(null);
                        selectRow(padRowId, {
                          shiftKey: e.shiftKey,
                          ctrlKey: e.ctrlKey,
                          metaKey: e.metaKey,
                        });
                        const fieldId =
                          (activeCell?.fieldId &&
                          (orderedFields.some(
                            (f) => f.id === activeCell.fieldId,
                          ) ||
                            parseSheetPadCol(activeCell.fieldId) != null)
                            ? activeCell.fieldId
                            : null) ||
                          selectedFieldId ||
                          orderedFields[0]?.id ||
                          sheetPadColId(0);
                        setActiveCell({ rowId: padRowId, fieldId });
                      }}
                      title={undefined}
                      className={`sticky left-0 z-20 cursor-pointer px-0 py-0.5 text-center align-middle ${
                        metaRailClass(rowSelected, rowHinted, true)
                      }`}
                      style={{
                        width: CORNER_W,
                        minWidth: CORNER_W,
                        maxWidth: CORNER_W,
                        height: EMPTY_ROW_H,
                        boxShadow: gridEdgeShadow({
                          pinRight: pinIds.length > 0,
                        }),
                      }}
                    >
                      <span className="text-[10px] tabular-nums leading-none">
                        {visibleRows.length + i + 1}
                      </span>
                    </td>
                    {windowedCols.map((item) => {
                      if (item.kind === "spacer") {
                        return (
                          <GridColSpacer
                            key={item.key}
                            width={item.width}
                            height={EMPTY_ROW_H}
                          />
                        );
                      }
                      if (item.id === STATUS_COL_KEY) {
                        return hiddenSet.has(STATUS_COL_KEY) ? (
                        <HiddenColumnGutter
                          key={STATUS_COL_KEY}
                          fieldId={STATUS_COL_KEY}
                          height={EMPTY_ROW_H}
                          stickyLeft={pinColLeft(STATUS_COL_KEY)}
                          selected={barIsSelected(STATUS_COL_KEY)}
                          rowId={padRowId}
                          onSelect={selectHiddenBar}
                        />
                      ) : (
                      <td
                        key={STATUS_COL_KEY}
                        className={
                          selectionCovers(padRowId, STATUS_COL_KEY)
                            ? ""
                            : "bg-[var(--sheet-cell,white)]"
                        }
                        style={{
                          boxShadow: paintCellShadow(
                            padRowId,
                            STATUS_COL_KEY,
                            999,
                          ),
                          ...(selectionCovers(padRowId, STATUS_COL_KEY)
                            ? { backgroundColor: sheetSelectionFill() }
                            : {}),
                        }}
                      />
                      );
                      }
                      const padIndex = parseSheetPadCol(item.id);
                      if (padIndex != null) {
                        const j = padIndex;
                        return (
                      <SheetPadCell
                        key={`pad-${i}-e-${j}`}
                        {...bindPadCell(padRowId, sheetPadColId(j), {
                          isLastRow,
                          rightColSelected:
                            j < emptyColCount - 1 &&
                            selectedFieldSet.has(sheetPadColId(j + 1)),
                          rightInRow: j < emptyColCount - 1,
                          bottomRowSelected,
                        })}
                      />
                        );
                      }
                      const found = fieldIndexById.get(item.id);
                      if (!found) return null;
                      const f = found.field;
                      const fieldIndex = found.index;
                      return hiddenSet.has(f.id) ? (
                        <HiddenColumnGutter
                          key={`pad-${i}-${f.id}`}
                          fieldId={f.id}
                          height={EMPTY_ROW_H}
                          stickyLeft={pinColLeft(f.id)}
                          selected={barIsSelected(f.id)}
                          rowId={padRowId}
                          onSelect={selectHiddenBar}
                        />
                      ) : (
                      <SheetPadCell
                        key={`pad-${i}-${f.id}`}
                        {...bindPadCell(padRowId, f.id, {
                          isLastRow,
                          rightColSelected: Boolean(
                            orderedFields[fieldIndex + 1] &&
                            !hiddenSet.has(orderedFields[fieldIndex + 1]!.id)
                              ? selectedFieldSet.has(
                                  orderedFields[fieldIndex + 1]!.id,
                                )
                              : emptyColCount > 0 &&
                                  selectedFieldSet.has(sheetPadColId(0)),
                          ),
                          rightInRow:
                            fieldIndex < orderedFields.length - 1 ||
                            emptyColCount > 0,
                          bottomRowSelected,
                        })}
                      />
                      );
                    })}
                </tr>
                );
              })
              : null}
            <GridRowSpacer height={emptyRowWin.bottomPad} colSpan={windowColSpan} />
            {displayRows.length > 0 ? (
              <tr>
                <td
                  colSpan={windowColSpan}
                  className="border-t border-zinc-100 bg-zinc-50/80 px-3 py-2.5"
                >
                  <div
                    className="flex items-center justify-center gap-3 sticky left-0"
                    style={
                      scrollViewportW > 0
                        ? { width: scrollViewportW }
                        : undefined
                    }
                  >
                    {hasMoreRows ? (
                      <button
                        type="button"
                        disabled={viewBusy}
                        onClick={() => loadMoreRows(adaptiveRowPage)}
                        className="text-[11px] font-semibold text-zinc-600 hover:text-zinc-900 disabled:opacity-50"
                      >
                        {viewBusy
                          ? "Loading…"
                          : `Load ${adaptiveRowPage.toLocaleString()} More`}
                      </button>
                    ) : null}
                    <span className="text-[11px] tabular-nums text-zinc-500">
                      {rowsComplete || displayRows.length > 0
                        ? `${Math.min(shownCount, sheetTotal).toLocaleString()} of ${sheetTotal.toLocaleString()}`
                        : "Loading…"}
                    </span>
                  </div>
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
        {formulaBoxes.map((box, i) => (
          <div
            key={`${box.color}:${box.left}:${box.top}:${box.width}:${box.height}:${i}`}
            aria-hidden
            className="pointer-events-none absolute"
            style={{
              left: box.left,
              top: box.top,
              width: box.width,
              height: box.height,
              outline: `2px dotted ${box.color}`,
              outlineOffset: "-2px",
              zIndex: 16,
            }}
          />
        ))}
      </div>
    </div>
      {headerFilter ? (
        <SheetColumnFilterMenu
          fieldId={headerFilter.fieldId}
          loadUniqueValues={() =>
            loadFilterUniqueValues(headerFilter.fieldId)
          }
          applied={filterForSheetField(
            columnFilters,
            headerFilter.fieldId,
          )}
          sortDir={
            sortFieldId === headerFilter.fieldId ? sortDir : null
          }
          onApply={(next, nextSort) => {
            const base = sessionRef.current.sheetView;
            const patch: Partial<
              NonNullable<SheetSession["sheetView"]>
            > = {
              columnFilters: upsertSheetColumnFilter(
                base?.columnFilters || [],
                next,
                headerFilter.fieldId,
              ),
            };
            if (nextSort == null) {
              // Only clear sort if THIS column was the sorted one — leave
              // another column's sort untouched.
              if (base?.sortFieldId === headerFilter.fieldId) {
                patch.sortFieldId = null;
                patch.sortDir = "asc";
              }
            } else {
              patch.sortFieldId = headerFilter.fieldId;
              patch.sortDir = nextSort;
            }
            persistSheetView(patch);
          }}
          onClose={() => setHeaderFilter(null)}
          {...(readOnly
            ? {}
            : {
                onInsertLeft: () => {
                  insertColumnAt(headerFilter.fieldId, "left");
                  setHeaderFilter(null);
                },
                onInsertRight: () => {
                  insertColumnAt(headerFilter.fieldId, "right");
                  setHeaderFilter(null);
                },
                onRename: () => {
                  const id = headerFilter.fieldId;
                  setHeaderFilter(null);
                  beginEdit(SHEET_TITLE_ROW_ID, id, { selectAll: true });
                },
                onHide: () => {
                  hideColumnsById([headerFilter.fieldId]);
                  setHeaderFilter(null);
                },
              })}
          {...(!readOnly && headerFilterCanDelete
            ? {
                onDelete: () => {
                  deleteColumnsById([headerFilter.fieldId]);
                  setHeaderFilter(null);
                },
              }
            : {})}
          anchor={{ x: headerFilter.x, y: headerFilter.y }}
        />
      ) : null}
      {ctxMenu && !readOnly ? (
        <div
          className="fixed inset-0 z-[80]"
          onPointerDown={() => setCtxMenu(null)}
        >
          <div
            role="menu"
            className="absolute w-56 rounded border border-zinc-200 bg-white py-1 shadow-lg"
            style={{
              left: Math.max(
                8,
                Math.min(ctxMenu.x, window.innerWidth - 240),
              ),
              top: Math.max(
                8,
                Math.min(ctxMenu.y, window.innerHeight - 420),
              ),
            }}
            onPointerDown={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              role="menuitem"
              disabled={readOnly}
              onClick={() => {
                copyMenuRef.current();
                clearRangeValues();
                setCtxMenu(null);
              }}
              className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-[12px] text-zinc-800 hover:bg-zinc-100 disabled:text-zinc-300"
            >
              <Scissors className="size-3.5 shrink-0 text-zinc-500" strokeWidth={1.75} />
              <span className="flex-1">Cut</span>
              <span className="text-[10px] text-zinc-400">Ctrl+X</span>
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                copyMenuRef.current();
                setCtxMenu(null);
              }}
              className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-[12px] text-zinc-800 hover:bg-zinc-100"
            >
              <Copy className="size-3.5 shrink-0 text-zinc-500" strokeWidth={1.75} />
              <span className="flex-1">Copy</span>
              <span className="text-[10px] text-zinc-400">Ctrl+C</span>
            </button>
            <button
              type="button"
              role="menuitem"
              disabled={readOnly}
              onClick={() => {
                void navigator.clipboard
                  ?.readText()
                  .then((t) => pasteMenuRef.current(t || ""))
                  .catch(() => undefined);
                setCtxMenu(null);
              }}
              className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-[12px] text-zinc-800 hover:bg-zinc-100 disabled:text-zinc-300"
            >
              <ClipboardPaste className="size-3.5 shrink-0 text-zinc-500" strokeWidth={1.75} />
              <span className="flex-1">Paste</span>
              <span className="text-[10px] text-zinc-400">Ctrl+V</span>
            </button>
            <div className="my-1 border-t border-zinc-100" />
            <button
              type="button"
              role="menuitem"
              disabled={parseSheetPadCol(ctxMenu.fieldId) != null}
              onClick={() => {
                const fid = ctxMenu.fieldId;
                if (parseSheetPadCol(fid) != null) return;
                persistSheetView({ sortFieldId: fid, sortDir: "asc" });
                setCtxMenu(null);
              }}
              className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-[12px] text-zinc-800 hover:bg-zinc-100 disabled:text-zinc-300"
            >
              <ArrowDownAZ className="size-3.5 shrink-0 text-zinc-500" strokeWidth={1.75} />
              <span>Sort A → Z</span>
            </button>
            <button
              type="button"
              role="menuitem"
              disabled={parseSheetPadCol(ctxMenu.fieldId) != null}
              onClick={() => {
                const fid = ctxMenu.fieldId;
                if (parseSheetPadCol(fid) != null) return;
                persistSheetView({ sortFieldId: fid, sortDir: "desc" });
                setCtxMenu(null);
              }}
              className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-[12px] text-zinc-800 hover:bg-zinc-100 disabled:text-zinc-300"
            >
              <ArrowUpAZ className="size-3.5 shrink-0 text-zinc-500" strokeWidth={1.75} />
              <span>Sort Z → A</span>
            </button>
            <button
              type="button"
              role="menuitem"
              disabled={parseSheetPadCol(ctxMenu.fieldId) != null}
              onClick={() => {
                const fid = ctxMenu.fieldId;
                if (parseSheetPadCol(fid) != null) return;
                selectFields([fid]);
                setHeaderFilter({
                  fieldId: fid,
                  x: ctxMenu.x,
                  y: ctxMenu.y,
                });
                setCtxMenu(null);
              }}
              className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-[12px] text-zinc-800 hover:bg-zinc-100 disabled:text-zinc-300"
            >
              <ListFilter className="size-3.5 shrink-0 text-zinc-500" strokeWidth={1.75} />
              <span>Filter</span>
            </button>
            <div className="my-1 border-t border-zinc-100" />
            <button
              type="button"
              role="menuitem"
              disabled={readOnly}
              onClick={() => {
                openCellLinkUi(ctxMenu.rowId, ctxMenu.fieldId, "edit", {
                  clientX: ctxMenu.x,
                  clientY: ctxMenu.y,
                });
                setCtxMenu(null);
              }}
              className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-[12px] text-zinc-800 hover:bg-zinc-100 disabled:text-zinc-300"
            >
              <Link className="size-3.5 shrink-0 text-zinc-500" strokeWidth={1.75} />
              <span className="min-w-0 flex-1 truncate">Link</span>
              <span className="shrink-0 text-[10px] text-zinc-400">Ctrl+K</span>
            </button>
            <button
              type="button"
              role="menuitem"
              disabled={readOnly}
              onClick={() => {
                openCommentUi(ctxMenu.rowId, ctxMenu.fieldId, {
                  clientX: ctxMenu.x,
                  clientY: ctxMenu.y,
                });
                setCtxMenu(null);
              }}
              className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-[12px] text-zinc-800 hover:bg-zinc-100 disabled:text-zinc-300"
            >
              <MessageSquarePlus className="size-3.5 shrink-0 text-zinc-500" strokeWidth={1.75} />
              <span>Comment</span>
            </button>
            <div className="my-1 border-t border-zinc-100" />
            <button
              type="button"
              role="menuitem"
              disabled={readOnly}
              onClick={() => insertRowAtMenu("above")}
              className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-[12px] text-zinc-800 hover:bg-zinc-100 disabled:text-zinc-300"
            >
              <Rows3 className="size-3.5 shrink-0 text-zinc-500" strokeWidth={1.75} />
              <span>Insert 1 Row Above</span>
            </button>
            <button
              type="button"
              role="menuitem"
              disabled={readOnly}
              onClick={() => insertRowAtMenu("below")}
              className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-[12px] text-zinc-800 hover:bg-zinc-100 disabled:text-zinc-300"
            >
              <Rows3 className="size-3.5 shrink-0 text-zinc-500" strokeWidth={1.75} />
              <span>Insert 1 Row Below</span>
            </button>
            <button
              type="button"
              role="menuitem"
              disabled={readOnly}
              onClick={() => insertColAtMenu("left")}
              className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-[12px] text-zinc-800 hover:bg-zinc-100 disabled:text-zinc-300"
            >
              <Columns2 className="size-3.5 shrink-0 text-zinc-500" strokeWidth={1.75} />
              <span>Insert 1 Column Left</span>
            </button>
            <button
              type="button"
              role="menuitem"
              disabled={readOnly}
              onClick={() => insertColAtMenu("right")}
              className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-[12px] text-zinc-800 hover:bg-zinc-100 disabled:text-zinc-300"
            >
              <Columns2 className="size-3.5 shrink-0 text-zinc-500" strokeWidth={1.75} />
              <span>Insert 1 Column Right</span>
            </button>
            <button
              type="button"
              role="menuitem"
              disabled={
                readOnly || (!menuDeletesColumns() && !menuDeletesRows())
              }
              onClick={deleteAtMenu}
              className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-[12px] text-zinc-800 hover:bg-zinc-100 disabled:text-zinc-300"
            >
              <Trash2 className="size-3.5 shrink-0 text-zinc-500" strokeWidth={1.75} />
              <span>Delete</span>
            </button>
          </div>
        </div>
      ) : null}
      {commentOpen ? (
        <div
          className="fixed inset-0 z-[85]"
          onPointerDown={() => {
            setCellComment(
              commentOpen.rowId,
              commentOpen.fieldId,
              commentOpen.draft,
              Date.now(),
            );
            setCommentOpen(null);
          }}
        >
          <div
            className="absolute w-64 rounded-md border border-zinc-200 bg-zinc-50 p-2.5 shadow-lg"
            style={{
              left: Math.min(commentOpen.x + 8, window.innerWidth - 280),
              top: Math.min(commentOpen.y + 8, window.innerHeight - 180),
            }}
            onPointerDown={(e) => e.stopPropagation()}
          >
            <div className="mb-1.5 flex items-center gap-2">
              <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-zinc-900 text-[10px] font-semibold text-white">
                YO
              </span>
              <div className="min-w-0">
                <p className="truncate text-[12px] font-semibold text-zinc-900">You</p>
                <p className="text-[10px] text-zinc-500">
                  {resolveSheetCellStyle(
                    session,
                    commentOpen.rowId,
                    commentOpen.fieldId,
                  )?.commentAt
                    ? new Date(
                        resolveSheetCellStyle(
                          session,
                          commentOpen.rowId,
                          commentOpen.fieldId,
                        )!.commentAt!,
                      ).toLocaleString(undefined, {
                    hour: "numeric",
                    minute: "2-digit",
                    month: "short",
                    day: "numeric",
                  })
                    : null}
                </p>
              </div>
            </div>
            <textarea
              autoFocus
              value={commentOpen.draft}
              onChange={(e) =>
                setCommentOpen((cur) =>
                  cur ? { ...cur, draft: e.target.value } : cur,
                )
              }
              onBlur={() => {
                setCellComment(
                  commentOpen.rowId,
                  commentOpen.fieldId,
                  commentOpen.draft,
                  Date.now(),
                );
              }}
              placeholder="Comment"
              className="h-20 w-full resize-none rounded border border-zinc-200 bg-white px-2 py-1.5 text-[12px] text-zinc-800 outline-none focus:border-zinc-400"
            />
          </div>
        </div>
      ) : null}
      {linkUi ? (
        <DocsLinkPopover
          key={`${linkUi.blockId}:${linkUi.start}:${linkUi.href}`}
          state={linkUi}
          onClose={() => setLinkUi(null)}
          onApply={applyOpenCellLink}
          onUnlink={unlinkOpenCell}
          onSwitchMode={(mode) =>
            setLinkUi((cur) => (cur ? { ...cur, mode } : cur))
          }
        />
      ) : null}
    </div>
  );
}
