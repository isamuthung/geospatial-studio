"use client";

import { maxOf, minOf } from "@/lib/array-stats";
import { APP_LIMITS } from "@/lib/app-limits";
import {
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type Ref,
} from "react";
import {
  AppWindow,
  ArrowDownAZ,
  ArrowUpAZ,
  BarChart3,
  ChevronDown,
  Download,
  GitBranch,
  Loader2,
  MoreHorizontal,
  Pin,
  PinOff,
  ScanSearch,
  Search,
  Sigma,
  Table2,
  X,
} from "lucide-react";

import type { TableMapZoomMode } from "@/lib/map-table-focus";
import {
  ATTR_COL_W_DEFAULT,
  ATTR_COL_W_MAX,
  ATTR_COL_W_MIN,
  DOM_ROW_CAP,
  autoFitColumnWidth,
  getAttrTableSession,
  newAttrViewId,
  setAttrTableSession,
  type AttrTableSavedView,
} from "@/lib/attr-table-session";
import { detectNumericFields, isNumericColumn, toNumber } from "@/lib/chart-model";
import { fieldLabel } from "@/lib/field-labels";
import { rankFieldsForDisplay } from "@/lib/field-priority";
import { suggestExcludeValues } from "@/lib/layer-symbology";
import type { LayerCondition } from "@/lib/layer-filter";
import {
  countMatching,
  emptyCondition,
  inferFieldsFromGeoJson,
  usableRules,
  type FeatureCollection,
} from "@/lib/layer-filter";
import {
  SheetSelectionStatsChip,
  summarizeSheetSelectionValues,
} from "@/components/workspace/sheets/SheetChrome";
import { ConditionBuilder } from "@/components/workspace/ConditionBuilder";
import {
  FloatingPaneWindow,
  type FloatingPaneGeometry,
} from "@/components/workspace/FloatingPaneWindow";

export type AttributeTablePlacement = "overlay" | "float" | "tab" | "fixed" | "fill";

type AttrPayload = {
  fields: string[];
  rows: Record<string, unknown>[];
  totalFeatures: number;
  preview?: boolean;
};

export type AttrTablePayload = AttrPayload;

/** Excel-style column letter: 0→A, 25→Z, 26→AA, … */
export function columnLetter(index: number): string {
  let n = index;
  let s = "";
  do {
    s = String.fromCharCode(65 + (n % 26)) + s;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return s;
}

const SHEET_YELLOW = "#fde68a";
const SHEET_EDGE = "rgb(202, 138, 4)";
const SHEET_INNER = "rgb(63, 63, 70)";
const SHEET_GRID = "rgb(228, 228, 231)";
const PUB_WASH = "color-mix(in srgb, var(--accent) 22%, white)";
const PUB_EDGE = "var(--accent)";

function attrSheetShadow(opts: {
  selected: boolean;
  top?: boolean;
  right?: boolean;
  bottom?: boolean;
  left?: boolean;
  edge?: string;
  inner?: string;
}): string {
  const edge = opts.edge ?? SHEET_EDGE;
  const inner = opts.inner ?? (opts.selected ? SHEET_INNER : SHEET_GRID);
  const parts: string[] = [];
  if (opts.top) parts.push(`inset 0 1px 0 0 ${edge}`);
  if (opts.right) parts.push(`inset -1px 0 0 0 ${edge}`);
  else parts.push(`inset -1px 0 0 0 ${inner}`);
  if (opts.bottom) parts.push(`inset 0 -1px 0 0 ${edge}`);
  else parts.push(`inset 0 -1px 0 0 ${inner}`);
  if (opts.left) parts.push(`inset 1px 0 0 0 ${edge}`);
  return parts.join(", ");
}

/** Row-# gutter width for sticky offsets. */
const ATTR_ROW_NUM_W = 32;

export type AttributeTablePanelHandle = {
  selectAdjacent: (dir: -1 | 1) => boolean;
  canSelectPrev: boolean;
  canSelectNext: boolean;
};

export type AttributeActiveRowDetail = {
  index: number;
  properties: Record<string, unknown>;
  featureId: string | null;
};

type CellRange = { r0: number; c0: number; r1: number; c1: number };

type Props = {
  open: boolean;
  projectId: string;
  projectLayerId: string;
  title: string;
  placement: AttributeTablePlacement;
  geometry: FloatingPaneGeometry;
  geojson?: FeatureCollection | null;
  /**
   * When set, skip the layers attributes API and use this table payload
   * (e.g. an uploaded CSV). Session key still uses projectLayerId.
   */
  localData?: AttrPayload | null;
  /** Hide popup/tab/close chrome (upload sheet owns the tab). */
  hidePlacementChrome?: boolean;
  /** Published maps: no chart Visualize (workspace-only). */
  hideVisualize?: boolean;
  /** Hide the Views ribbon (published maps). */
  hideViews?: boolean;
  /**
   * Published maps: Search / Clear / Stats on the left, Export on the right.
   * Column sort / pin still appear when a column is selected.
   */
  publishedToolbar?: boolean;
  /** Sheets-style yellow cell wash instead of accent purple. */
  sheetHighlight?: boolean;
  onPlacementChange: (p: AttributeTablePlacement) => void;
  onGeometryChange: (g: FloatingPaneGeometry) => void;
  onClose: () => void;
  onRowSelect: (indices: number[]) => void;
  /**
   * Single-row focus for the shared map detail pane (docked tab / 50/50).
   * Null when selection is empty or multi-row.
   */
  onActiveRowDetail?: (detail: AttributeActiveRowDetail | null) => void;
  /** Fixed (default) vs dynamic map zoom while stepping rows. */
  mapZoomMode?: TableMapZoomMode;
  onMapZoomModeChange?: (mode: TableMapZoomMode) => void;
  /** Imperative prev/next for the map detail pane arrows. */
  tableNavRef?: Ref<AttributeTablePanelHandle | null>;
  onNavStateChange?: (state: {
    canSelectPrev: boolean;
    canSelectNext: boolean;
  }) => void;
  onDerive?: (
    condition: LayerCondition,
    opts?: { includeFields?: string[] },
  ) => void;
  onExtract?: (selectedIndices: number[]) => void;
  onExportChart?: (
    field: string,
    chartType: "bar" | "line" | "pie" | "scatter" | "area" | "histogram",
    valueField?: string,
    opts?: { excludeValues?: number[]; excludeBlank?: boolean },
  ) => void;
  onSaveFigure?: (opts: {
    field: string;
    measure: "count" | "sum" | "mean" | "min" | "max";
    scope: "all" | "selected";
    excludeValues?: number[];
    excludeBlank?: boolean;
  }) => void;
  onAddTableAsset?: () => void;
  /** @deprecated Quick Analysis lives on the layer ⋮ menu only. */
  onQuickAnalysis?: () => void;
  onMoveRowsToWorkspace?: (opts: {
    indices: number[];
    visibleFields: string[];
    rows: Record<string, unknown>[];
    selectionCriteria: import("@/lib/workspace-board").TableRowSelectionCriteria;
  }) => void;
  /** Optional field allow-list (e.g. derived layer column strip). */
  visibleFields?: string[] | null;
  onToast?: (msg: string) => void;
  /** Optional catalog aliases keyed by source field name (admin). */
  fieldAliases?: Record<string, string>;
  /** When false, show raw field names. Default true. */
  useFieldAlias?: boolean;
  /** Badge above the title (e.g. Analysis Results). */
  tableBadge?: string | null;
  /**
   * Locked system views (Analysis Results). Switching may change projectLayerId
   * via onSystemViewChange.
   */
  systemViews?: AttrTableSavedView[] | null;
  activeSystemViewId?: string | null;
  onSystemViewChange?: (viewId: string) => void;
  /** Host creates a board table block from the current view export. */
  onExportViewAsTable?: (opts: {
    viewName: string;
    fields: string[];
    rows: Record<string, unknown>[];
  }) => void;
};

export function AttributeTablePanel(props: Props) {
  const {
    open,
    projectId,
    projectLayerId,
    title,
    placement,
    geometry,
    geojson,
    localData = null,
    hidePlacementChrome = false,
    hideVisualize = false,
    hideViews = false,
    publishedToolbar = false,
    sheetHighlight = false,
    onPlacementChange,
    onGeometryChange,
    onClose,
    onRowSelect,
    onActiveRowDetail,
    mapZoomMode = "fixed",
    onMapZoomModeChange,
    tableNavRef,
    onNavStateChange,
    onDerive,
    onExtract,
    onExportChart,
    onSaveFigure,
    onAddTableAsset,
    onQuickAnalysis: _onQuickAnalysis,
    onMoveRowsToWorkspace,
    visibleFields: visibleFieldsProp = null,
    onToast,
    fieldAliases,
    useFieldAlias = true,
    tableBadge = null,
    systemViews = null,
    activeSystemViewId = null,
    onSystemViewChange,
    onExportViewAsTable,
  } = props;

  const [data, setData] = useState<AttrPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [lastClicked, setLastClicked] = useState<number | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [sortField, setSortField] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");
  const [deriveOpen, setDeriveOpen] = useState(false);
  const [deriveMatches, setDeriveMatches] = useState<number | null>(null);
  const [deriveTotal, setDeriveTotal] = useState<number | null>(null);
  const [deriveCounting, setDeriveCounting] = useState(false);
  const [condition, setCondition] = useState(emptyCondition());
  const [deriveIncludeFields, setDeriveIncludeFields] = useState<Set<string>>(
    new Set(),
  );
  const [statsOpen, setStatsOpen] = useState(false);
  const [vizOpen, setVizOpen] = useState(false);
  const [statMeasure, setStatMeasure] = useState<
    "count" | "sum" | "mean" | "min" | "max"
  >("count");
  const [statScope, setStatScope] = useState<"all" | "selected">("all");
  const [vizType, setVizType] = useState<
    "bar" | "line" | "pie" | "scatter" | "area" | "histogram"
  >("bar");
  const [vizCategory, setVizCategory] = useState<string | null>(null);
  const [vizMeasure, setVizMeasure] = useState<string>("__count__");
  /** Nodata / blank exclusions for Stats + Visualize (bubble chips). */
  const [excludeValues, setExcludeValues] = useState<number[]>([]);
  const [excludeBlank, setExcludeBlank] = useState(false);
  const [excludeDraft, setExcludeDraft] = useState("");
  /** Columns highlighted for Stats / Visualize / Derive (ctrl+click multi). */
  const [selectedCols, setSelectedCols] = useState<Set<string>>(new Set());
  /** Sticky left columns (pin order). */
  const [pinnedFields, setPinnedFields] = useState<string[]>([]);
  const [columnOrder, setColumnOrder] = useState<string[] | null>(null);
  const [columnWidths, setColumnWidths] = useState<Record<string, number>>({});
  const [savedViews, setSavedViews] = useState<AttrTableSavedView[]>([]);
  const [activeViewId, setActiveViewId] = useState<string | null>(null);
  const [viewsMenuId, setViewsMenuId] = useState<string | null>(null);
  const [saveViewOpen, setSaveViewOpen] = useState(false);
  const [saveViewName, setSaveViewName] = useState("My view");
  const [colDragField, setColDragField] = useState<string | null>(null);
  const [colDropTarget, setColDropTarget] = useState<string | null>(null);
  const resizeDrag = useRef<{
    field: string;
    startX: number;
    startW: number;
  } | null>(null);
  const colAnchorRef = useRef<string | null>(null);
  const [findOpen, setFindOpen] = useState(false);
  const [findQuery, setFindQuery] = useState("");
  const [findCursor, setFindCursor] = useState(0);
  const [moveRowsOpen, setMoveRowsOpen] = useState(false);
  const [moveRowFields, setMoveRowFields] = useState<Set<string>>(new Set());
  const [moveRowSearch, setMoveRowSearch] = useState("");
  /** Rectangular cell selection (drag / shift). */
  const [cellSel, setCellSel] = useState<CellRange | null>(null);
  /** Extra cells toggled with Ctrl/⌘ (disjoint). */
  const [cellExtras, setCellExtras] = useState<Set<string>>(new Set());
  const cellDrag = useRef(false);
  const cellSelRef = useRef<CellRange | null>(null);
  cellSelRef.current = cellSel;
  const cellAnchor = useRef<{ r: number; c: number } | null>(null);
  const dragSelecting = useRef(false);
  const dragAdditive = useRef(false);
  const dragAnchor = useRef<number | null>(null);
  const selectedRef = useRef(selected);
  selectedRef.current = selected;
  const panelRef = useRef<HTMLDivElement>(null);
  const findInputRef = useRef<HTMLInputElement>(null);
  const rowRefs = useRef<Map<number, HTMLTableRowElement>>(new Map());

  const tierCap = APP_LIMITS.tableRows;

  function labelForField(name: string): string {
    return fieldLabel(name, fieldAliases, { useAlias: useFieldAlias });
  }

  function cellKey(r: number, c: number) {
    return `${r}:${c}`;
  }

  useEffect(() => {
    if (!open || !projectLayerId) return;

    let cancelled = false;
    const id = window.setTimeout(() => {
      const sess = getAttrTableSession(projectLayerId);
      if (sess.sortField) setSortField(sess.sortField);
      if (sess.sortDir) setSortDir(sess.sortDir);
      if (sess.pinnedFields?.length) setPinnedFields(sess.pinnedFields);
      if (sess.columnWidths) setColumnWidths(sess.columnWidths);
      if (sess.columnOrder?.length) setColumnOrder(sess.columnOrder);
      if (sess.views?.length) setSavedViews(sess.views);
      if (sess.activeViewId !== undefined) setActiveViewId(sess.activeViewId || null);
      if (sess.findQuery) {
        setFindQuery(sess.findQuery);
        setFindOpen(true);
      }
      if (sess.selectedRowIndices) setSelected(new Set(sess.selectedRowIndices));

      if (localData) {
        setData(localData);
        setLoading(false);
        return;
      }

      setLoading(true);
      void (async () => {
        try {
          const res = await fetch(
            `/api/projects/${projectId}/layers/${projectLayerId}/attributes?limit=${tierCap}`,
          );
          if (!res.ok) return;
          const json = (await res.json()) as AttrPayload;
          if (!cancelled) setData(json);
        } finally {
          if (!cancelled) setLoading(false);
        }
      })();
    }, 0);

    return () => {
      cancelled = true;
      window.clearTimeout(id);
    };
  }, [open, projectId, projectLayerId, tierCap, localData]);

  const rawFields = data?.fields?.length
    ? data.fields
    : inferFieldsFromGeoJson(geojson || undefined);

  const fields = useMemo(() => {
    let list = [...rawFields];
    if (visibleFieldsProp?.length) {
      const allow = new Set(visibleFieldsProp);
      list = list.filter((f) => allow.has(f));
    }
    if (columnOrder?.length) {
      const seen = new Set<string>();
      const ordered: string[] = [];
      for (const f of columnOrder) {
        if (list.includes(f) && !seen.has(f)) {
          ordered.push(f);
          seen.add(f);
        }
      }
      for (const f of list) {
        if (!seen.has(f)) ordered.push(f);
      }
      return ordered;
    }
    // Prefer facility/project names + unique values; push State/ZIP/IDs/match meta right.
    return rankFieldsForDisplay(list, {
      rows: data?.rows || null,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- labelForField is stable via aliases
  }, [
    rawFields,
    visibleFieldsProp,
    columnOrder,
    fieldAliases,
    useFieldAlias,
    data?.rows,
  ]);

  /** Pinned columns first (sticky), then the rest in normal order. */
  const displayFields = useMemo(() => {
    const pinned = pinnedFields.filter((f) => fields.includes(f));
    const pinSet = new Set(pinned);
    return [...pinned, ...fields.filter((f) => !pinSet.has(f))];
  }, [fields, pinnedFields]);

  const pinnedSet = useMemo(() => new Set(pinnedFields), [pinnedFields]);

  const rows = useMemo(() => {
    const list = [...(data?.rows || [])];
    if (sortField) {
      list.sort((a, b) => {
        const av = a[sortField];
        const bv = b[sortField];
        const an = Number(av);
        const bn = Number(bv);
        let cmp = 0;
        if (
          av != null &&
          bv != null &&
          av !== "" &&
          bv !== "" &&
          !Number.isNaN(an) &&
          !Number.isNaN(bn)
        ) {
          cmp = an - bn;
        } else {
          cmp = String(av ?? "").localeCompare(String(bv ?? ""), undefined, {
            numeric: true,
            sensitivity: "base",
          });
        }
        return sortDir === "asc" ? cmp : -cmp;
      });
    }
    return list;
  }, [data, sortField, sortDir]);

  const visibleRows = showAll ? rows : rows.slice(0, DOM_ROW_CAP);
  const deriveConditionKey = JSON.stringify(condition);
  const deriveHasRules = usableRules(condition).length > 0;
  useEffect(() => {
    if (!deriveOpen || !deriveHasRules || !projectId || !projectLayerId) return;
    let cancelled = false;
    const clear = window.setTimeout(() => {
      setDeriveMatches(null);
      setDeriveCounting(true);
    }, 0);
    const timer = window.setTimeout(() => {
      void fetch(
        `/api/projects/${projectId}/layers/${projectLayerId}/filter-count`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ condition: JSON.parse(deriveConditionKey) }),
        },
      )
        .then(async (res) => {
          const body = (await res.json().catch(() => ({}))) as {
            total?: number;
            matches?: number;
          };
          if (!res.ok) throw new Error("count failed");
          return body;
        })
        .then((body) => {
          if (cancelled) return;
          if (typeof body.matches === "number") setDeriveMatches(body.matches);
          if (typeof body.total === "number") setDeriveTotal(body.total);
        })
        .catch(() => {
          if (!cancelled) setDeriveMatches(null);
        })
        .finally(() => {
          if (!cancelled) setDeriveCounting(false);
        });
    }, 300);
    return () => {
      cancelled = true;
      window.clearTimeout(clear);
      window.clearTimeout(timer);
    };
  }, [deriveOpen, deriveHasRules, deriveConditionKey, projectId, projectLayerId]);

  const matchCount = deriveOpen
    ? deriveHasRules
      ? deriveMatches
      : countMatching(geojson || undefined, condition)
    : null;

  const findMatches = useMemo(() => {
    const q = findQuery.trim().toLowerCase();
    if (!q) return [] as number[];
    const hits: number[] = [];
    visibleRows.forEach((row, i) => {
      const hit = fields.some((f) =>
        String(row[f] ?? "")
          .toLowerCase()
          .includes(q),
      );
      if (hit) hits.push(i);
    });
    return hits;
  }, [findQuery, visibleRows, fields]);

  const findHitSet = useMemo(() => new Set(findMatches), [findMatches]);

  // Keep Visualize X/Y in sync with Ctrl-selected columns.
  useEffect(() => {
    if (!vizOpen || selectedCols.size < 1) return;
    seedVizFromSelection([...selectedCols], vizType);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- seed on column selection only
  }, [vizOpen, selectedCols]);

  useEffect(() => {
    if (!findOpen || !findMatches.length) return;
    const idx = findMatches[Math.min(findCursor, findMatches.length - 1)];
    rowRefs.current.get(idx)?.scrollIntoView({ block: "nearest" });
  }, [findCursor, findMatches, findOpen]);

  // Ctrl/Cmd+F works in popup and tab (capture before browser find)
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== "f") return;
      const active = document.activeElement as HTMLElement | null;
      const inPanel =
        panelRef.current?.contains(active) ||
        active?.closest("[data-attr-table-panel]") ||
        active?.closest('[data-floating-pane="attribute-table"]');
      if (!inPanel) return;
      e.preventDefault();
      e.stopPropagation();
      openFind();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open]);

  function openFind() {
    setFindOpen(true);
    window.setTimeout(() => findInputRef.current?.focus(), 0);
  }

  function closeFind() {
    setFindOpen(false);
    setFindQuery("");
    setFindCursor(0);
  }

  function goFind(delta: number) {
    if (!findMatches.length) return;
    setFindCursor((c) => (c + delta + findMatches.length) % findMatches.length);
  }

  function onPanelKeyDown(e: ReactKeyboardEvent) {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "c" && cellSel) {
      e.preventDefault();
      copyCellSelection();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f") {
      e.preventDefault();
      e.stopPropagation();
      openFind();
      return;
    }
    if (e.key === "Escape") {
      if (cellSel) {
        e.preventDefault();
        setCellSel(null);
      } else if (findOpen) {
        e.preventDefault();
        closeFind();
      } else if (selectedCols.size || cellSel || cellExtras.size) {
        e.preventDefault();
        setSelectedCols(new Set());
        setCellSel(null);
        setCellExtras(new Set());
      }
    }
    if (findOpen && e.key === "Enter") {
      e.preventDefault();
      goFind(e.shiftKey ? -1 : 1);
    }
  }

  function commitSelection(next: Set<number>, anchor?: number) {
    setSelected(next);
    setCellSel(null);
    if (anchor != null) setLastClicked(anchor);
    const arr = [...next].sort((a, b) => a - b);
    setAttrTableSession(projectLayerId, { selectedRowIndices: arr });
    onRowSelect(arr);
    if (arr.length === 1) {
      const idx = arr[0]!;
      const row = visibleRows[idx];
      if (row) {
        const fidRaw = row.__feature_id;
        onActiveRowDetail?.({
          index: idx,
          properties: row,
          featureId:
            fidRaw != null && String(fidRaw).trim()
              ? String(fidRaw)
              : null,
        });
        return;
      }
    }
    onActiveRowDetail?.(null);
  }

  const activeRowIndex =
    selected.size === 1 ? [...selected][0]! : -1;
  const canSelectPrev = activeRowIndex > 0;
  const canSelectNext =
    activeRowIndex >= 0 && activeRowIndex < visibleRows.length - 1;

  function selectAdjacent(dir: -1 | 1): boolean {
    if (activeRowIndex < 0) return false;
    const next = activeRowIndex + dir;
    if (next < 0 || next >= visibleRows.length) return false;
    commitSelection(new Set([next]), next);
    const el = rowRefs.current.get(next);
    el?.scrollIntoView({ block: "nearest" });
    return true;
  }

  useImperativeHandle(
    tableNavRef,
    () => ({
      selectAdjacent,
      canSelectPrev,
      canSelectNext,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keep handle fresh for pane arrows
    [canSelectPrev, canSelectNext, activeRowIndex, visibleRows],
  );

  useEffect(() => {
    onNavStateChange?.({ canSelectPrev, canSelectNext });
  }, [canSelectPrev, canSelectNext, onNavStateChange]);

  function selectAllVisibleRows() {
    const next = new Set(visibleRows.map((_, i) => i));
    commitSelection(next, visibleRows.length ? 0 : undefined);
  }

  function colWidth(field: string): number {
    const w = columnWidths[field];
    if (typeof w === "number" && Number.isFinite(w)) {
      return Math.min(ATTR_COL_W_MAX, Math.max(ATTR_COL_W_MIN, w));
    }
    return ATTR_COL_W_DEFAULT;
  }

  function persistColumnWidths(next: Record<string, number>) {
    setColumnWidths(next);
    setAttrTableSession(projectLayerId, { columnWidths: next });
  }

  function beginColResize(field: string, e: ReactPointerEvent) {
    e.preventDefault();
    e.stopPropagation();
    resizeDrag.current = {
      field,
      startX: e.clientX,
      startW: colWidth(field),
    };
    const onMove = (ev: PointerEvent) => {
      const drag = resizeDrag.current;
      if (!drag) return;
      const delta = ev.clientX - drag.startX;
      const nextW = Math.min(
        ATTR_COL_W_MAX,
        Math.max(ATTR_COL_W_MIN, drag.startW + delta),
      );
      setColumnWidths((prev) => ({ ...prev, [drag.field]: nextW }));
    };
    const onUp = () => {
      const drag = resizeDrag.current;
      resizeDrag.current = null;
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      if (!drag) return;
      setColumnWidths((prev) => {
        const merged = { ...prev };
        setAttrTableSession(projectLayerId, { columnWidths: merged });
        return merged;
      });
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  }

  function autoFitOneColumn(field: string) {
    const next = {
      ...columnWidths,
      [field]: autoFitColumnWidth(field, labelForField(field), visibleRows),
    };
    persistColumnWidths(next);
  }

  function autoFitAllColumns() {
    const next: Record<string, number> = { ...columnWidths };
    for (const f of displayFields) {
      next[f] = autoFitColumnWidth(f, labelForField(f), visibleRows);
    }
    persistColumnWidths(next);
  }

  function captureCurrentView(name: string): AttrTableSavedView {
    return {
      id: newAttrViewId(),
      name: name.trim() || "View",
      columnOrder: columnOrder?.length ? [...columnOrder] : [...fields],
      columnWidths: { ...columnWidths },
      pinnedFields: [...pinnedFields],
      sortField,
      sortDir,
      findQuery: findQuery.trim() || undefined,
    };
  }

  function applySavedView(view: AttrTableSavedView) {
    if (view.system && view.projectLayerId && onSystemViewChange) {
      onSystemViewChange(view.id);
      setActiveViewId(view.id);
      setAttrTableSession(projectLayerId, { activeViewId: view.id });
      return;
    }
    if (view.columnOrder?.length) setColumnOrder([...view.columnOrder]);
    if (view.columnWidths) setColumnWidths({ ...view.columnWidths });
    if (view.pinnedFields) setPinnedFields([...view.pinnedFields]);
    if (view.sortField) {
      setSortField(view.sortField);
      setSortDir(view.sortDir || "asc");
    } else {
      setSortField(null);
      setSortDir("asc");
    }
    if (view.findQuery) {
      setFindQuery(view.findQuery);
      setFindOpen(true);
    } else {
      setFindQuery("");
    }
    setActiveViewId(view.id);
    setAttrTableSession(projectLayerId, {
      activeViewId: view.id,
      columnOrder: view.columnOrder,
      columnWidths: view.columnWidths,
      pinnedFields: view.pinnedFields,
      sortField: view.sortField || undefined,
      sortDir: view.sortDir,
      findQuery: view.findQuery,
    });
  }

  function saveCurrentView() {
    setSaveViewName("My view");
    setSaveViewOpen(true);
  }

  function commitSaveView() {
    const name = saveViewName.trim();
    if (!name) return;
    const view = captureCurrentView(name);
    const next = [...savedViews.filter((v) => !v.system), view];
    setSavedViews(next);
    setActiveViewId(view.id);
    setSaveViewOpen(false);
    setAttrTableSession(projectLayerId, {
      views: next,
      activeViewId: view.id,
      columnOrder: view.columnOrder,
      columnWidths: view.columnWidths,
      pinnedFields: view.pinnedFields,
    });
  }

  function deleteSavedView(viewId: string) {
    const target = savedViews.find((v) => v.id === viewId);
    if (!target || target.system) return;
    const next = savedViews.filter((v) => v.id !== viewId);
    setSavedViews(next);
    const nextActive = activeViewId === viewId ? null : activeViewId;
    setActiveViewId(nextActive);
    setViewsMenuId(null);
    setAttrTableSession(projectLayerId, {
      views: next,
      activeViewId: nextActive,
    });
  }

  function exportViewCsv(view: AttrTableSavedView) {
    applySavedView(view);
    window.setTimeout(() => exportCsv(), 0);
    setViewsMenuId(null);
  }

  function exportViewAsTable(view: AttrTableSavedView) {
    if (!onExportViewAsTable) {
      onToast?.("Export as table is not available here");
      setViewsMenuId(null);
      return;
    }
    const exportFields =
      view.columnOrder?.filter((f) => fields.includes(f)) || fields;
    onExportViewAsTable({
      viewName: view.name,
      fields: exportFields,
      rows: visibleRows.map((r) => {
        const out: Record<string, unknown> = {};
        for (const f of exportFields) out[f] = r[f];
        return out;
      }),
    });
    setViewsMenuId(null);
  }

  function cellInSel(r: number, c: number): boolean {
    if (cellExtras.has(cellKey(r, c))) return true;
    if (!cellSel) return false;
    const rMin = Math.min(cellSel.r0, cellSel.r1);
    const rMax = Math.max(cellSel.r0, cellSel.r1);
    const cMin = Math.min(cellSel.c0, cellSel.c1);
    const cMax = Math.max(cellSel.c0, cellSel.c1);
    return r >= rMin && r <= rMax && c >= cMin && c <= cMax;
  }

  function readCellCoords(el: Element | null): { r: number; c: number } | null {
    const cell = el?.closest?.("[data-attr-cell]") as HTMLElement | null;
    if (!cell) return null;
    const r = Number(cell.dataset.row);
    const c = Number(cell.dataset.col);
    if (!Number.isFinite(r) || !Number.isFinite(c)) return null;
    return { r, c };
  }

  function beginCellSel(r: number, c: number, e: ReactPointerEvent) {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    dragSelecting.current = false;
    dragAnchor.current = null;
    setSelected(new Set());
    onRowSelect([]);
    setSelectedCols(new Set());
    if (publishedToolbar) {
      const row = visibleRows[r];
      if (row) {
        const fidRaw = row.__feature_id;
        onActiveRowDetail?.({
          index: r,
          properties: row,
          featureId:
            fidRaw != null && String(fidRaw).trim()
              ? String(fidRaw)
              : null,
        });
      }
    }

    if (e.ctrlKey || e.metaKey) {
      cellDrag.current = false;
      const key = cellKey(r, c);
      setCellExtras((prev) => {
        const next = new Set(prev);
        if (next.has(key)) next.delete(key);
        else next.add(key);
        return next;
      });
      cellAnchor.current = { r, c };
      return;
    }

    if (e.shiftKey && cellAnchor.current) {
      cellDrag.current = false;
      const a = cellAnchor.current;
      const next = { r0: a.r, c0: a.c, r1: r, c1: c };
      cellSelRef.current = next;
      setCellSel(next);
      setCellExtras(new Set());
      return;
    }

    cellDrag.current = true;
    cellAnchor.current = { r, c };
    setCellExtras(new Set());
    const next = { r0: r, c0: c, r1: r, c1: c };
    cellSelRef.current = next;
    setCellSel(next);
    try {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
  }

  function extendCellSel(r: number, c: number) {
    if (!cellDrag.current) return;
    setCellSel((prev) => {
      const base = prev ?? cellSelRef.current;
      const next = base
        ? { ...base, r1: r, c1: c }
        : { r0: r, c0: c, r1: r, c1: c };
      cellSelRef.current = next;
      return next;
    });
  }

  function endCellSel(e?: ReactPointerEvent) {
    if (!cellDrag.current) return;
    cellDrag.current = false;
    if (e) {
      try {
        (e.currentTarget as HTMLElement).releasePointerCapture?.(e.pointerId);
      } catch {
        /* ignore */
      }
    }
  }

  function onCellPointerMove(e: ReactPointerEvent) {
    if (!cellDrag.current) return;
    const hit =
      readCellCoords(e.target as Element) ||
      readCellCoords(document.elementFromPoint(e.clientX, e.clientY));
    if (!hit) return;
    extendCellSel(hit.r, hit.c);
  }

  function copyCellSelection() {
    if (!cellSel || !fields.length) return;
    const rMin = Math.min(cellSel.r0, cellSel.r1);
    const rMax = Math.max(cellSel.r0, cellSel.r1);
    const cMin = Math.min(cellSel.c0, cellSel.c1);
    const cMax = Math.max(cellSel.c0, cellSel.c1);
    const lines: string[] = [];
    for (let r = rMin; r <= rMax; r++) {
      const row = visibleRows[r];
      if (!row) continue;
      const cells: string[] = [];
      for (let c = cMin; c <= cMax; c++) {
        const f = fields[c];
        if (!f) continue;
        cells.push(String(row[f] ?? ""));
      }
      lines.push(cells.join("\t"));
    }
    const text = lines.join("\n");
    if (!text) return;
    void navigator.clipboard.writeText(text).then(
      () => onToast?.("Copied"),
      () => onToast?.("Copy failed"),
    );
  }

  function toggleRow(i: number, e: { shiftKey: boolean; metaKey: boolean; ctrlKey: boolean }) {
    setCellSel(null);
    const next = new Set(selectedRef.current);
    if (e.shiftKey && lastClicked != null) {
      const a = Math.min(lastClicked, i);
      const b = Math.max(lastClicked, i);
      if (!(e.metaKey || e.ctrlKey)) next.clear();
      for (let k = a; k <= b; k++) next.add(k);
    } else if (e.metaKey || e.ctrlKey) {
      if (next.has(i)) next.delete(i);
      else next.add(i);
    } else {
      next.clear();
      next.add(i);
    }
    commitSelection(next, i);
  }

  function onRowPointerEnter(i: number) {
    if (!dragSelecting.current || dragAnchor.current == null) return;
    const a = Math.min(dragAnchor.current, i);
    const b = Math.max(dragAnchor.current, i);
    const next = dragAdditive.current
      ? new Set(selectedRef.current)
      : new Set<number>();
    // When additive drag, start from selection at pointer-down — re-apply range from anchor
    if (dragAdditive.current) {
      // Keep existing, ensure range from anchor is included
      for (let k = a; k <= b; k++) next.add(k);
    } else {
      for (let k = a; k <= b; k++) next.add(k);
    }
    commitSelection(next, dragAnchor.current);
  }

  function onRowPointerUp() {
    dragSelecting.current = false;
    dragAnchor.current = null;
  }

  function exportCsv() {
    if (!fields.length || !rows.length) return;
    const source =
      selected.size > 0
        ? [...selected]
            .sort((a, b) => a - b)
            .map((i) => visibleRows[i])
            .filter(Boolean)
        : rows;
    const header = fields.join(",");
    const body = source
      .map((r) =>
        fields
          .map((f) => {
            const v = String(r![f] ?? "");
            return v.includes(",") || v.includes('"')
              ? `"${v.replace(/"/g, '""')}"`
              : v;
          })
          .join(","),
      )
      .join("\n");
    const blob = new Blob([`${header}\n${body}`], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${title.replace(/\s+/g, "_")}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const activeField =
    [...selectedCols][0] || sortField || fields[0] || "";
  const selectedFieldList = [...selectedCols].filter((f) => fields.includes(f));
  const analysisFields =
    selectedFieldList.length > 0
      ? selectedFieldList
      : activeField
        ? [activeField]
        : [];
  const numericFields = detectNumericFields(rows);
  const scatterFieldOptions = [
    ...numericFields,
    ...fields.filter((f) => !numericFields.includes(f)),
  ];

  function applyColumnSort(field: string, dir: "asc" | "desc") {
    setSortField(field);
    setSortDir(dir);
    setAttrTableSession(projectLayerId, {
      sortField: field,
      sortDir: dir,
      lastTool: "sort",
    });
  }

  function clearColumnSort() {
    setSortField(null);
    setSortDir("asc");
    setAttrTableSession(projectLayerId, {
      sortField: undefined,
      sortDir: undefined,
      lastTool: "browse",
    });
  }

  function dismissColumnChrome() {
    if (sortField) clearColumnSort();
    setSelectedCols(new Set());
  }

  /** Prefer Ctrl-selected columns as Visualize / Stats field defaults. */
  function seedVizFromSelection(cols: string[], chartType: typeof vizType) {
    const picked = cols.filter((f) => fields.includes(f));
    if (chartType === "scatter") {
      const fromSel = picked.filter((f) => numericFields.includes(f));
      const pool = fromSel.length >= 2 ? fromSel : [...fromSel, ...numericFields];
      const uniq = [...new Set(pool)];
      const x = uniq[0] || numericFields[0] || picked[0] || fields[0];
      const y =
        uniq.find((f) => f !== x) ||
        numericFields.find((f) => f !== x) ||
        fields.find((f) => f !== x);
      if (x) setVizCategory(x);
      if (y) setVizMeasure(y);
      return;
    }
    const x = picked[0];
    const y = picked[1];
    if (x) setVizCategory(x);
    if (chartType === "histogram") {
      if (x) setVizMeasure(x);
    } else if (y) {
      setVizMeasure(y);
    } else {
      setVizMeasure("__count__");
    }
  }

  function onColumnHeaderClick(f: string, e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    setCellSel(null);
    setCellExtras(new Set());
    if (e.shiftKey && colAnchorRef.current) {
      const a = displayFields.indexOf(colAnchorRef.current);
      const b = displayFields.indexOf(f);
      if (a >= 0 && b >= 0) {
        const lo = Math.min(a, b);
        const hi = Math.max(a, b);
        setSelectedCols(new Set(displayFields.slice(lo, hi + 1)));
        return;
      }
    }
    if (e.ctrlKey || e.metaKey) {
      setSelectedCols((prev) => {
        const next = new Set(prev);
        if (next.has(f)) next.delete(f);
        else next.add(f);
        return next;
      });
      colAnchorRef.current = f;
      return;
    }
    setSelectedCols(new Set([f]));
    colAnchorRef.current = f;
  }

  function togglePinSelectedColumns() {
    const selected = [...selectedCols].filter((f) => fields.includes(f));
    if (!selected.length) return;
    const anyUnpinned = selected.some((f) => !pinnedSet.has(f));
    if (anyUnpinned) {
      // Pin all selected that aren't pinned yet (append in selection / display order).
      const toAdd = displayFields.filter(
        (f) => selectedCols.has(f) && !pinnedSet.has(f),
      );
      const next = [...pinnedFields.filter((f) => fields.includes(f)), ...toAdd];
      setPinnedFields(next);
      setAttrTableSession(projectLayerId, { pinnedFields: next });
    } else {
      const drop = new Set(selected);
      const next = pinnedFields.filter((f) => !drop.has(f));
      setPinnedFields(next);
      setAttrTableSession(projectLayerId, { pinnedFields: next });
    }
  }

  function pinnedStickyLeft(pinIndex: number): number {
    const pinned = pinnedFields.filter((f) => fields.includes(f));
    let left = ATTR_ROW_NUM_W;
    for (let i = 0; i < pinIndex; i++) {
      left += colWidth(pinned[i]!);
    }
    return left;
  }

  function reorderColumn(fromField: string, toField: string) {
    if (fromField === toField) return;
    // Reorder within pinned strip when both are pinned.
    if (pinnedSet.has(fromField) && pinnedSet.has(toField)) {
      const next = [...pinnedFields];
      const from = next.indexOf(fromField);
      const to = next.indexOf(toField);
      if (from < 0 || to < 0) return;
      next.splice(from, 1);
      next.splice(to, 0, fromField);
      setPinnedFields(next);
      setAttrTableSession(projectLayerId, { pinnedFields: next });
      return;
    }
    const base = columnOrder?.length ? [...columnOrder] : [...fields];
    const from = base.indexOf(fromField);
    const to = base.indexOf(toField);
    if (from < 0 || to < 0) return;
    base.splice(from, 1);
    base.splice(to, 0, fromField);
    setColumnOrder(base);
    setAttrTableSession(projectLayerId, { columnOrder: base });
  }

  function clearAllSelections() {
    setSelected(new Set());
    setCellSel(null);
    setCellExtras(new Set());
    setSelectedCols(new Set());
    onRowSelect([]);
  }

  function openDerive() {
    if (selectedCols.size < 1) {
      onToast?.("Select a column first");
      return;
    }
    const seed = [...selectedCols][0]!;
    setCondition({
      combine: "and",
      rules: [{ field: seed, op: "eq", value: "" }],
    });
    setDeriveIncludeFields(new Set(fields));
    setDeriveOpen(true);
    setStatsOpen(false);
    setVizOpen(false);
  }

  function openMoveRows() {
    if (!selected.size) {
      onToast?.("Select one or more rows first");
      return;
    }
    setMoveRowFields(new Set(fields));
    setMoveRowSearch("");
    setMoveRowsOpen(true);
  }

  function confirmMoveRows() {
    if (!onMoveRowsToWorkspace || !selected.size) return;
    const indices = [...selected].sort((a, b) => a - b);
    const visible = fields.filter((f) => moveRowFields.has(f));
    const snap = indices
      .map((i) => visibleRows[i])
      .filter(Boolean) as Record<string, unknown>[];
    const criteria =
      sortField && indices.length <= 5 && indices.every((i, n) => i === n)
        ? {
            mode: "sorted-top" as const,
            sortField,
            sortDir,
            take: indices.length,
          }
        : {
            mode: "manual" as const,
            sourceIndices: indices,
            ...(sortField ? { sortField, sortDir } : {}),
          };
    onMoveRowsToWorkspace({
      indices,
      visibleFields: visible.length ? visible : fields,
      rows: snap.map((r) => {
        const out: Record<string, unknown> = {};
        for (const f of visible.length ? visible : fields) out[f] = r[f];
        return out;
      }),
      selectionCriteria: criteria,
    });
    setMoveRowsOpen(false);
  }

  const statResult = useMemo(() => {
    const pool =
      statScope === "selected" && selected.size
        ? ([...selected]
            .map((i) => visibleRows[i])
            .filter(Boolean) as Record<string, unknown>[])
        : rows;
    const field = analysisFields[0] || activeField;
    const ban = new Set(excludeValues);
    const nums: number[] = [];
    let counted = 0;
    for (const r of pool) {
      const raw = r[field];
      if (excludeBlank && (raw == null || String(raw).trim() === "")) continue;
      if (statMeasure === "count") {
        counted++;
        continue;
      }
      const n = toNumber(raw);
      if (n == null || ban.has(n)) continue;
      nums.push(n);
    }
    if (statMeasure === "count") return counted;
    if (!nums.length) return "—";
    if (statMeasure === "sum") return nums.reduce((a, b) => a + b, 0);
    if (statMeasure === "mean")
      return nums.reduce((a, b) => a + b, 0) / nums.length;
    if (statMeasure === "min") return minOf(nums);
    return maxOf(nums);
  }, [
    analysisFields,
    activeField,
    excludeBlank,
    excludeValues,
    rows,
    selected,
    statMeasure,
    statScope,
    visibleRows,
  ]);

  function commitExcludeValues(next: number[]) {
    setExcludeValues(
      [...new Set(next.filter((n) => Number.isFinite(n)))].sort((a, b) => a - b),
    );
  }

  function addExcludeValue() {
    const n = Number(excludeDraft.trim());
    if (!Number.isFinite(n)) return;
    if (excludeValues.includes(n)) {
      setExcludeDraft("");
      return;
    }
    commitExcludeValues([...excludeValues, n]);
    setExcludeDraft("");
  }

  function suggestExcludesForFields(fieldNames: string[]) {
    const sample: number[] = [];
    for (const f of fieldNames) {
      if (!f) continue;
      for (const r of rows.slice(0, 4000)) {
        const n = toNumber(r[f]);
        if (n != null) sample.push(n);
      }
    }
    const suggested = suggestExcludeValues(sample);
    if (!suggested.length) {
      onToast?.("No common nodata values found in this field");
      return;
    }
    commitExcludeValues([...excludeValues, ...suggested]);
  }

  const excludeValuesBar = (
    <div className="w-full space-y-1 rounded-md border border-zinc-200 bg-zinc-50/70 px-2 py-1.5">
      <div className="flex flex-wrap items-center justify-between gap-1">
        <p className="text-[10px] font-medium tracking-wide text-zinc-500 uppercase">
          Exclude values
        </p>
        <button
          type="button"
          className="text-[10px] font-medium text-[var(--accent)] hover:underline"
          onClick={() => {
            const fieldsForSuggest =
              vizOpen && vizType === "scatter"
                ? [
                    vizCategory || analysisFields[0] || activeField,
                    vizMeasure !== "__count__"
                      ? vizMeasure
                      : analysisFields[1] || "",
                  ].filter(Boolean)
                : [analysisFields[0] || activeField || vizCategory || ""].filter(
                    Boolean,
                  );
            suggestExcludesForFields(fieldsForSuggest as string[]);
          }}
        >
          Suggest outliers
        </button>
      </div>
      <p className="text-[10px] leading-snug text-zinc-500">
        Drop nodata sentinels (e.g. −999) or blanks so they do not skew stats
        and charts.
      </p>
      <div className="flex flex-wrap items-center gap-1">
        <button
          type="button"
          title={excludeBlank ? "Include blanks" : "Exclude blanks"}
          onClick={() => setExcludeBlank((v) => !v)}
          className={`inline-flex items-center gap-0.5 rounded-full border px-1.5 py-0.5 text-[10px] ${
            excludeBlank
              ? "border-amber-300 bg-amber-50 text-amber-900"
              : "border-dashed border-zinc-300 bg-white text-zinc-500 hover:border-zinc-400"
          }`}
        >
          blank
          {excludeBlank ? <span aria-hidden>×</span> : <span aria-hidden>+</span>}
        </button>
        {excludeValues.map((v) => (
          <button
            key={`ex-${v}`}
            type="button"
            title="Remove exclude"
            onClick={() =>
              commitExcludeValues(excludeValues.filter((x) => x !== v))
            }
            className="inline-flex items-center gap-0.5 rounded-full border border-zinc-200 bg-white px-1.5 py-0.5 text-[10px] tabular-nums text-zinc-700 hover:border-red-200 hover:text-red-700"
          >
            {v}
            <span aria-hidden>×</span>
          </button>
        ))}
        <input
          type="number"
          value={excludeDraft}
          onChange={(e) => setExcludeDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              addExcludeValue();
            }
          }}
          placeholder="−999"
          className="w-[4.5rem] rounded border border-zinc-200 bg-white px-1 py-0.5 text-[10px] tabular-nums outline-none focus:ring-1 focus:ring-[var(--accent-ring)]"
          aria-label="Add exclude value"
        />
        <button
          type="button"
          className="rounded border border-zinc-200 bg-white px-1.5 py-0.5 text-[10px] font-medium text-zinc-600 hover:bg-zinc-100"
          onClick={addExcludeValue}
        >
          Add
        </button>
      </div>
    </div>
  );

  const showWindowChrome = placement === "float" || placement === "overlay";

  const placementChrome = (
    <>
      {placement === "tab" ? (
        <PlacementBtn
          active={false}
          title="Pop out"
          onClick={() => onPlacementChange("float")}
        >
          <AppWindow className="size-3.5" strokeWidth={1.75} />
        </PlacementBtn>
      ) : (
        <PlacementBtn
          active={false}
          title="Dock as tab"
          onClick={() => onPlacementChange("tab")}
        >
          <Table2 className="size-3.5" strokeWidth={1.75} />
        </PlacementBtn>
      )}
      <button
        type="button"
        className="inline-flex size-6 cursor-pointer items-center justify-center rounded text-zinc-400 hover:bg-zinc-100 hover:text-zinc-800"
        onClick={onClose}
        onPointerDown={(e) => e.stopPropagation()}
        title="Close"
        aria-label="Close"
      >
        <X className="size-3.5" strokeWidth={1.75} />
      </button>
    </>
  );

  const sheetStats = useMemo(() => {
    if (!publishedToolbar) return null;
    const texts: string[] = [];
    const pushRow = (row: Record<string, unknown> | undefined) => {
      if (!row) return;
      for (const field of displayFields) {
        const raw = row[field];
        if (raw == null) continue;
        const text = String(raw).trim();
        if (text) texts.push(text);
      }
    };
    if (cellSel) {
      const r0 = Math.min(cellSel.r0, cellSel.r1);
      const r1 = Math.max(cellSel.r0, cellSel.r1);
      const c0 = Math.min(cellSel.c0, cellSel.c1);
      const c1 = Math.max(cellSel.c0, cellSel.c1);
      for (let r = r0; r <= r1; r++) {
        const row = visibleRows[r];
        if (!row) continue;
        for (let c = c0; c <= c1; c++) {
          const field = displayFields[c];
          if (!field) continue;
          const raw = row[field];
          if (raw == null) continue;
          const text = String(raw).trim();
          if (text) texts.push(text);
        }
      }
    } else if (selected.size) {
      for (const index of selected) pushRow(visibleRows[index]);
    } else if (selectedCols.size) {
      for (const row of visibleRows) {
        for (const field of selectedCols) {
          const raw = row[field];
          if (raw == null) continue;
          const text = String(raw).trim();
          if (text) texts.push(text);
        }
      }
    } else {
      return null;
    }
    return summarizeSheetSelectionValues(texts);
  }, [
    publishedToolbar,
    cellSel,
    selected,
    selectedCols,
    displayFields,
    visibleRows,
  ]);

  const toolbar = (
    <div className="shrink-0 border-b border-zinc-100 bg-white">
      {/* Title + placement — only when docked as tab (popup uses window chrome) */}
      {!showWindowChrome && !hidePlacementChrome ? (
        <div className="flex items-center gap-1 px-2 py-1.5">
          <span className="mr-auto min-w-0 max-w-[16rem] truncate text-[12px] font-semibold text-zinc-800">
            {tableBadge ? (
              <span className="mr-1.5 inline-block rounded bg-[var(--accent-soft)] px-1.5 py-0.5 text-[9px] font-semibold tracking-wide text-[var(--accent)] uppercase">
                {tableBadge}
              </span>
            ) : null}
            {title}
          </span>
          {placementChrome}
        </div>
      ) : !showWindowChrome && hidePlacementChrome && !publishedToolbar ? (
        <div className="flex items-center gap-1 px-2 py-1.5">
          <span className="mr-auto min-w-0 truncate text-[12px] font-semibold text-zinc-800">
            {tableBadge ? (
              <span className="mr-1.5 inline-block rounded bg-[var(--accent-soft)] px-1.5 py-0.5 text-[9px] font-semibold tracking-wide text-[var(--accent)] uppercase">
                {tableBadge}
              </span>
            ) : null}
            {title}
          </span>
        </div>
      ) : null}

      {/* Primary tools */}
      <div className="flex flex-wrap items-center gap-1 bg-[var(--accent-soft)]/45 px-2 py-1.5">
        {placement === "tab" && onMapZoomModeChange && !publishedToolbar ? (
          <ToolBtn
            label={
              mapZoomMode === "dynamic" ? "Dynamic zoom" : "Fixed zoom"
            }
            icon={<ScanSearch className="size-3.5" strokeWidth={1.75} />}
            active={mapZoomMode === "dynamic"}
            onClick={() =>
              onMapZoomModeChange(
                mapZoomMode === "dynamic" ? "fixed" : "dynamic",
              )
            }
            hint={
              mapZoomMode === "dynamic"
                ? "Dynamic zoom on — map zooms to each selected row. Click for fixed zoom."
                : "Fixed zoom — highlight only. Click to zoom to each selected row."
            }
          />
        ) : null}
        <ToolBtn
          label="Search"
          icon={<Search className="size-3.5" strokeWidth={1.75} />}
          active={findOpen}
          onClick={() => (findOpen ? closeFind() : openFind())}
          hint="Search all cells (Ctrl+F / ⌘F)"
        />
        {onDerive && !publishedToolbar ? (
          <ToolBtn
            label="Derive"
            icon={<GitBranch className="size-3.5" strokeWidth={1.75} />}
            active={deriveOpen}
            disabled={selectedCols.size < 1}
            onClick={() => (deriveOpen ? setDeriveOpen(false) : openDerive())}
            hint={
              selectedCols.size < 1
                ? "Select a column to filter & derive"
                : "Filter & derive a new layer from conditions"
            }
          />
        ) : null}
        <ToolBtn
          label="Clear"
          onClick={clearAllSelections}
          hint="Clear cell, column, and row selections"
        />
        <span className="mx-0.5 h-4 w-px bg-zinc-200/90" />
        <ToolBtn
          label="Stats"
          icon={<Sigma className="size-3.5" strokeWidth={1.75} />}
          active={statsOpen}
          disabled={analysisFields.length < 1}
          onClick={() => {
            if (analysisFields.length < 1) {
              onToast?.("Select at least one column");
              return;
            }
            setStatsOpen((v) => !v);
            setVizOpen(false);
            setDeriveOpen(false);
          }}
          hint="Summary stats for the selected column(s)"
        />
        {!hideVisualize && !publishedToolbar ? (
          <ToolBtn
            label="Visualize"
            icon={<BarChart3 className="size-3.5" strokeWidth={1.75} />}
            active={vizOpen}
            disabled={analysisFields.length < 1}
            onClick={() => {
              if (analysisFields.length < 1) {
                onToast?.("Select at least one column");
                return;
              }
              const opening = !vizOpen;
              setVizOpen(opening);
              setStatsOpen(false);
              setDeriveOpen(false);
              if (opening) {
                seedVizFromSelection(analysisFields, vizType);
              }
            }}
            hint="Chart the selected column(s)"
          />
        ) : null}
        {!publishedToolbar ? (
          <ToolBtn
            label="Export CSV"
            icon={<Download className="size-3.5" strokeWidth={1.75} />}
            onClick={() => exportCsv()}
            hint="Download visible / selected rows as CSV"
          />
        ) : null}
        {onMoveRowsToWorkspace && selected.size > 0 ? (
          <ToolBtn
            label="Move Row to Workspace"
            icon={<Table2 className="size-3.5" strokeWidth={1.75} />}
            onClick={openMoveRows}
            hint="Create a board table from the selected row(s)"
          />
        ) : null}
        {selectedCols.size > 0 ? (
          <>
            <span className="mx-0.5 h-4 w-px bg-zinc-200/90" />
            <ToolBtn
              label={
                [...selectedCols].some((f) => !pinnedSet.has(f))
                  ? "Pin"
                  : "Unpin"
              }
              icon={
                [...selectedCols].some((f) => !pinnedSet.has(f)) ? (
                  <Pin className="size-3.5" strokeWidth={1.75} />
                ) : (
                  <PinOff className="size-3.5" strokeWidth={1.75} />
                )
              }
              active={[...selectedCols].every((f) => pinnedSet.has(f))}
              onClick={togglePinSelectedColumns}
              hint={
                [...selectedCols].some((f) => !pinnedSet.has(f))
                  ? "Pin selected column(s) to the left while scrolling"
                  : "Unpin selected column(s)"
              }
            />
            <ToolBtn
              label="A → Z"
              icon={<ArrowDownAZ className="size-3.5" strokeWidth={1.75} />}
              active={
                sortField === [...selectedCols][0] && sortDir === "asc"
              }
              onClick={() => {
                const field = [...selectedCols][0];
                if (field) applyColumnSort(field, "asc");
              }}
              hint={`Sort ${labelForField([...selectedCols][0]!)} A → Z`}
            />
            <ToolBtn
              label="Z → A"
              icon={<ArrowUpAZ className="size-3.5" strokeWidth={1.75} />}
              active={
                sortField === [...selectedCols][0] && sortDir === "desc"
              }
              onClick={() => {
                const field = [...selectedCols][0];
                if (field) applyColumnSort(field, "desc");
              }}
              hint={`Sort ${labelForField([...selectedCols][0]!)} Z → A`}
            />
            <ToolBtn
              label={sortField ? "Unselect" : "Cancel"}
              onClick={dismissColumnChrome}
              hint={
                sortField
                  ? "Clear sort and deselect the column"
                  : "Deselect the column"
              }
            />
          </>
        ) : null}
        {publishedToolbar ? (
          <span className="ml-auto">
            <ToolBtn
              label="Export CSV"
              icon={<Download className="size-3.5" strokeWidth={1.75} />}
              onClick={() => exportCsv()}
              hint="Download visible / selected rows as CSV"
            />
          </span>
        ) : null}
      </div>

      {/* Views ribbon */}
      {!hideViews ? (() => {
        const system = systemViews || [];
        const userViews = savedViews.filter((v) => !v.system);
        const chips = [...system, ...userViews];
        const activeId = activeSystemViewId || activeViewId;
        return (
          <div className="flex flex-wrap items-center gap-1 border-t border-zinc-100 bg-white px-2 py-1">
            <span className="mr-0.5 text-[9px] font-semibold tracking-wide text-zinc-400 uppercase">
              Views
            </span>
            {chips.map((v) => {
              const active = activeId === v.id;
              return (
                <div key={v.id} className="relative flex items-center">
                  <button
                    type="button"
                    onClick={() => applySavedView(v)}
                    className={`cursor-pointer rounded-md px-2 py-0.5 text-[10px] font-medium ${
                      active
                        ? "bg-[var(--accent)] text-white"
                        : "border border-zinc-200 text-zinc-600 hover:bg-zinc-50"
                    }`}
                  >
                    {v.name}
                  </button>
                  {!v.system ? (
                    <button
                      type="button"
                      className="ml-0.5 cursor-pointer rounded p-0.5 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
                      aria-label={`View options for ${v.name}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        setViewsMenuId((cur) => (cur === v.id ? null : v.id));
                      }}
                    >
                      <MoreHorizontal className="size-3" strokeWidth={1.75} />
                    </button>
                  ) : null}
                  {viewsMenuId === v.id ? (
                    <div className="absolute top-full left-0 z-40 mt-0.5 min-w-[140px] rounded-md border border-zinc-200 bg-white py-0.5 shadow-lg">
                      <button
                        type="button"
                        className="block w-full px-2.5 py-1 text-left text-[10px] text-zinc-700 hover:bg-zinc-50"
                        onClick={() => exportViewCsv(v)}
                      >
                        Export View CSV
                      </button>
                      {onExportViewAsTable ? (
                        <button
                          type="button"
                          className="block w-full px-2.5 py-1 text-left text-[10px] text-zinc-700 hover:bg-zinc-50"
                          onClick={() => exportViewAsTable(v)}
                        >
                          Export as Table Block
                        </button>
                      ) : null}
                      <button
                        type="button"
                        className="block w-full px-2.5 py-1 text-left text-[10px] text-red-600 hover:bg-red-50"
                        onClick={() => deleteSavedView(v.id)}
                      >
                        Delete View
                      </button>
                    </div>
                  ) : null}
                </div>
              );
            })}
            <button
              type="button"
              className="cursor-pointer rounded-md border border-dashed border-zinc-300 px-2 py-0.5 text-[10px] font-medium text-zinc-500 hover:border-[var(--accent)] hover:text-[var(--accent)]"
              onClick={saveCurrentView}
            >
              Save View
            </button>
            {saveViewOpen ? (
              <div className="flex items-center gap-1">
                <input
                  value={saveViewName}
                  onChange={(e) => setSaveViewName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      commitSaveView();
                    } else if (e.key === "Escape") {
                      setSaveViewOpen(false);
                    }
                  }}
                  className="w-28 rounded border border-zinc-200 px-1.5 py-0.5 text-[10px] outline-none focus:border-[var(--accent)]"
                  autoFocus
                />
                <button
                  type="button"
                  className="btn-accent cursor-pointer rounded px-1.5 py-0.5 text-[10px] font-medium"
                  onClick={commitSaveView}
                >
                  Save
                </button>
                <button
                  type="button"
                  className="cursor-pointer rounded px-1.5 py-0.5 text-[10px] text-zinc-500 hover:bg-zinc-50"
                  onClick={() => setSaveViewOpen(false)}
                >
                  Cancel
                </button>
              </div>
            ) : null}
          </div>
        );
      })() : null}

      {/* Find bar (Ctrl+F) */}
      {findOpen ? (
        <div className="flex items-center gap-1.5 border-t border-zinc-100 bg-white px-2 py-1.5">
          <Search className="size-3.5 shrink-0 text-[var(--accent)]" strokeWidth={1.75} />
          <input
            ref={findInputRef}
            value={findQuery}
            onChange={(e) => {
              setFindQuery(e.target.value);
              setFindCursor(0);
            }}
            placeholder="Find in table…"
            className="min-w-0 flex-1 rounded border border-zinc-200 bg-zinc-50 px-2 py-1 text-[11px] outline-none focus:border-[var(--accent)] focus:ring-1 focus:ring-[var(--accent-ring)]"
          />
          <span className="shrink-0 text-[10px] text-zinc-500">
            {findQuery.trim()
              ? findMatches.length
                ? `${Math.min(findCursor, findMatches.length - 1) + 1} of ${findMatches.length}`
                : "No matches"
              : "Type to search"}
          </span>
          <button
            type="button"
            className="cursor-pointer rounded px-1.5 py-1 text-[10px] text-zinc-600 hover:bg-zinc-100"
            onClick={() => goFind(-1)}
            disabled={!findMatches.length}
          >
            Prev
          </button>
          <button
            type="button"
            className="cursor-pointer rounded px-1.5 py-1 text-[10px] text-zinc-600 hover:bg-zinc-100"
            onClick={() => goFind(1)}
            disabled={!findMatches.length}
          >
            Next
          </button>
          <button
            type="button"
            className="cursor-pointer rounded p-1 text-zinc-400 hover:bg-zinc-100"
            onClick={closeFind}
            aria-label="Close find"
          >
            <X className="size-3.5" />
          </button>
        </div>
      ) : null}
    </div>
  );

  const body = (
    <div
      ref={panelRef}
      data-attr-table-panel
      tabIndex={-1}
      onKeyDownCapture={onPanelKeyDown}
      onPointerDownCapture={() => {
        panelRef.current?.focus({ preventScroll: true });
      }}
      className="flex h-full min-h-0 flex-col bg-zinc-50 outline-none"
    >
      {toolbar}
      {statsOpen ? (
        <div className="space-y-1.5 border-b border-zinc-200 bg-white px-2 py-1.5 text-[10px]">
          <div className="no-scrollbar flex flex-wrap items-end gap-2">
          <label className="block">
            Field
            <select
              value={analysisFields[0] || activeField}
              onChange={(e) => setSelectedCols(new Set([e.target.value]))}
              className="mt-0.5 block rounded border border-zinc-200 px-1.5 py-0.5"
            >
              {fields.map((f) => (
                <option key={f} value={f}>
                  {labelForField(f)}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            Measure
            <select
              value={statMeasure}
              onChange={(e) =>
                setStatMeasure(e.target.value as typeof statMeasure)
              }
              className="mt-0.5 block rounded border border-zinc-200 px-1.5 py-0.5"
            >
              <option value="count">Count</option>
              <option value="sum">Sum</option>
              <option value="mean">Mean</option>
              <option value="min">Min</option>
              <option value="max">Max</option>
            </select>
          </label>
          <label className="block">
            Scope
            <select
              value={statScope}
              onChange={(e) =>
                setStatScope(e.target.value as "all" | "selected")
              }
              className="mt-0.5 block rounded border border-zinc-200 px-1.5 py-0.5"
            >
              <option value="all">All</option>
              <option value="selected">Selected</option>
            </select>
          </label>
          <p className="rounded border border-emerald-200 bg-emerald-50 px-2 py-1 font-semibold text-emerald-900">
            Result:{" "}
            {typeof statResult === "number"
              ? Number.isInteger(statResult)
                ? statResult
                : Number(statResult.toFixed(4))
              : statResult}
          </p>
          <button
            type="button"
            className="rounded border border-zinc-200 px-2 py-1 text-zinc-700 hover:bg-zinc-50"
            onClick={() => {
              const field = analysisFields[0] || activeField;
              if (!field) {
                onToast?.("Select a field first");
                return;
              }
              if (statScope === "selected") {
                onToast?.(
                  "Figure uses the full clipped layer (Workflow rematerialize)",
                );
              }
              if (onSaveFigure) {
                onSaveFigure({
                  field,
                  measure: statMeasure,
                  scope: "all",
                  excludeValues: excludeValues.length
                    ? excludeValues
                    : undefined,
                  excludeBlank: excludeBlank || undefined,
                });
              } else {
                onToast?.(
                  `Saved figure · ${field} ${statMeasure} = ${statResult}`,
                );
              }
            }}
          >
            Save as Figure
          </button>
          </div>
          {excludeValuesBar}
        </div>
      ) : null}
      {vizOpen ? (
        <div className="space-y-1.5 border-b border-zinc-200 bg-white px-2 py-1.5 text-[10px]">
          <div className="no-scrollbar flex flex-wrap items-end gap-2">
            <label className="block">
              Chart type
              <select
                value={vizType}
                onChange={(e) => {
                  const next = e.target.value as typeof vizType;
                  setVizType(next);
                  seedVizFromSelection(analysisFields, next);
                }}
                className="mt-0.5 block rounded border border-zinc-200 px-1.5 py-0.5"
              >
                <option value="bar">Bar</option>
                <option value="line">Line</option>
                <option value="pie">Pie</option>
                <option value="scatter">Scatter</option>
                <option value="area">Area</option>
                <option value="histogram">Histogram</option>
              </select>
            </label>
            <label className="block">
              {vizType === "scatter" ? "X numeric" : "Category / X"}
              <select
                value={vizCategory || analysisFields[0] || activeField || ""}
                onChange={(e) => {
                  const x = e.target.value;
                  setVizCategory(x);
                  setSelectedCols((prev) => {
                    const rest = [...prev].filter((f) => f !== x);
                    return new Set([x, ...rest].slice(0, 2));
                  });
                }}
                className="mt-0.5 block rounded border border-zinc-200 px-1.5 py-0.5"
              >
                {(vizType === "scatter" ? scatterFieldOptions : fields).map(
                  (f) => (
                    <option key={f} value={f}>
                      {labelForField(f)}
                      {vizType === "scatter" && !numericFields.includes(f)
                        ? " (text)"
                        : ""}
                    </option>
                  ),
                )}
              </select>
            </label>
            <label className="block">
              {vizType === "scatter" ? "Y numeric" : "Measure / Y"}
              <select
                value={
                  vizType === "scatter" &&
                  (vizMeasure === "__count__" || !vizMeasure)
                    ? numericFields.find(
                        (f) =>
                          f !==
                          (vizCategory || analysisFields[0] || activeField),
                      ) || ""
                    : vizMeasure
                }
                onChange={(e) => {
                  const y = e.target.value;
                  setVizMeasure(y);
                  if (y !== "__count__") {
                    setSelectedCols((prev) => {
                      const x =
                        vizCategory ||
                        analysisFields[0] ||
                        [...prev][0] ||
                        "";
                      if (!x) return new Set([y]);
                      return new Set([x, y]);
                    });
                  }
                }}
                className="mt-0.5 block rounded border border-zinc-200 px-1.5 py-0.5"
              >
                {vizType !== "scatter" && vizType !== "histogram" ? (
                  <option value="__count__">Count</option>
                ) : null}
                {(vizType === "scatter" ? scatterFieldOptions : fields).map(
                  (f) => (
                    <option key={f} value={f}>
                      {labelForField(f)}
                      {vizType === "scatter" && !numericFields.includes(f)
                        ? " (text)"
                        : ""}
                    </option>
                  ),
                )}
              </select>
            </label>
            <button
              type="button"
              className="rounded bg-zinc-900 px-2.5 py-1 font-medium text-white hover:bg-zinc-800"
              onClick={() => {
                const cat = vizCategory || analysisFields[0] || activeField;
                if (!cat) return;
                let measure =
                  vizMeasure === "__count__" ? undefined : vizMeasure;
                if (vizType === "scatter") {
                  if (!measure || measure === "__count__") {
                    measure = numericFields.find((f) => f !== cat);
                  }
                  if (!measure || measure === cat) {
                    onToast?.(
                      "Scatter needs two different numeric columns",
                    );
                    return;
                  }
                  if (
                    !isNumericColumn(rows, cat) ||
                    !isNumericColumn(rows, measure)
                  ) {
                    onToast?.(
                      "Scatter X and Y must be numeric — text columns like Energy Source won’t plot",
                    );
                    return;
                  }
                }
                setAttrTableSession(projectLayerId, { lastTool: "visualize" });
                if (onExportChart) {
                  onExportChart(cat, vizType, measure, {
                    excludeValues: excludeValues.length
                      ? excludeValues
                      : undefined,
                    excludeBlank: excludeBlank || undefined,
                  });
                } else {
                  onToast?.(`Create ${vizType} chart · ${cat}`);
                }
              }}
            >
              Create {vizType.charAt(0).toUpperCase() + vizType.slice(1)}
            </button>
          </div>
          {excludeValuesBar}
          {analysisFields.length >= 2 ? (
            <p className="text-[9.5px] text-zinc-500">
              Using selected columns: {labelForField(analysisFields[0]!)}
              {analysisFields[1]
                ? ` × ${labelForField(analysisFields[1]!)}`
                : ""}
            </p>
          ) : null}
        </div>
      ) : null}
      {deriveOpen && onDerive ? (
        <div className="space-y-2 border-b border-zinc-200 bg-white p-2">
          <p className="text-[10px] font-semibold tracking-wide text-zinc-500 uppercase">
            Filter &amp; Derive
          </p>
          <ConditionBuilder
            condition={condition}
            fields={fields}
            fieldAliases={fieldAliases}
            useFieldAlias={useFieldAlias}
            matchCount={matchCount}
            features={geojson?.features}
            onChange={setCondition}
          />
          <div className="rounded-md border border-zinc-200 bg-zinc-50/80 p-2">
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <p className="text-[10px] font-semibold text-zinc-700">
                Columns to keep
              </p>
              <div className="flex gap-1">
                <button
                  type="button"
                  className="cursor-default rounded px-1.5 py-0.5 text-[9px] font-medium text-[var(--accent)] hover:bg-white"
                  onClick={() => setDeriveIncludeFields(new Set(fields))}
                >
                  All
                </button>
                <button
                  type="button"
                  className="cursor-default rounded px-1.5 py-0.5 text-[9px] font-medium text-zinc-500 hover:bg-white"
                  onClick={() => setDeriveIncludeFields(new Set())}
                >
                  None
                </button>
              </div>
            </div>
            <div className="no-scrollbar max-h-28 space-y-0.5 overflow-y-auto">
              {fields.map((f) => (
                <label
                  key={f}
                  className="flex cursor-default items-center gap-2 rounded px-1 py-0.5 hover:bg-white"
                >
                  <input
                    type="checkbox"
                    className="size-3 accent-[var(--accent)]"
                    checked={deriveIncludeFields.has(f)}
                    onChange={(e) => {
                      setDeriveIncludeFields((prev) => {
                        const next = new Set(prev);
                        if (e.target.checked) next.add(f);
                        else next.delete(f);
                        return next;
                      });
                    }}
                  />
                  <span className="truncate text-[10px] text-zinc-700">
                    {labelForField(f)}
                  </span>
                </label>
              ))}
            </div>
          </div>
          <p className="text-[10px] text-zinc-500">
            {deriveHasRules
              ? deriveCounting || deriveMatches == null
                ? "Counting…"
                : `${deriveMatches.toLocaleString()} of ${(deriveTotal ?? data?.totalFeatures ?? rows.length).toLocaleString()} match`
              : matchCount != null
                ? `${matchCount} of ${geojson?.features?.length ?? rows.length} match`
                : null}
          </p>
          <button
            type="button"
            className="rounded bg-zinc-900 px-2.5 py-1 text-[10px] font-medium text-white hover:bg-zinc-800 disabled:opacity-40"
            disabled={deriveIncludeFields.size < 1}
            onClick={() =>
              onDerive(condition, {
                includeFields: [...deriveIncludeFields],
              })
            }
          >
            Create derived layer
          </button>
        </div>
      ) : null}
      {moveRowsOpen && onMoveRowsToWorkspace ? (
        <div className="space-y-2 border-b border-zinc-200 bg-white p-2">
          <p className="text-[10px] font-semibold tracking-wide text-zinc-500 uppercase">
            Move {selected.size} row{selected.size === 1 ? "" : "s"} to Workspace
          </p>
          {sortField ? (
            <p className="rounded-md border border-[var(--accent)]/25 bg-[var(--accent-soft)]/50 px-2 py-1 text-[10px] text-zinc-700">
              Selection hint for Workflow:{" "}
              {sortField &&
              [...selected].sort((a, b) => a - b).every((i, n) => i === n)
                ? `top ${selected.size} by ${labelForField(sortField)} (${sortDir === "asc" ? "A→Z" : "Z→A"})`
                : `manual rows · sorted view by ${labelForField(sortField)}`}
            </p>
          ) : null}
          <input
            value={moveRowSearch}
            onChange={(e) => setMoveRowSearch(e.target.value)}
            placeholder="Search columns…"
            className="w-full rounded border border-zinc-200 bg-zinc-50 px-2 py-1 text-[11px] outline-none focus:border-[var(--accent)]"
          />
          <div className="mb-1 flex gap-1">
            <button
              type="button"
              className="cursor-default rounded px-1.5 py-0.5 text-[9px] font-medium text-[var(--accent)] hover:bg-zinc-50"
              onClick={() => setMoveRowFields(new Set(fields))}
            >
              Select all
            </button>
            <button
              type="button"
              className="cursor-default rounded px-1.5 py-0.5 text-[9px] font-medium text-zinc-500 hover:bg-zinc-50"
              onClick={() => setMoveRowFields(new Set())}
            >
              Deselect all
            </button>
          </div>
          <div className="no-scrollbar max-h-36 space-y-0.5 overflow-y-auto rounded-md border border-zinc-200 p-1">
            {fields
              .filter((f) =>
                labelForField(f)
                  .toLowerCase()
                  .includes(moveRowSearch.trim().toLowerCase()),
              )
              .map((f) => (
                <label
                  key={f}
                  className="flex cursor-default items-center gap-2 rounded px-1.5 py-0.5 hover:bg-zinc-50"
                >
                  <input
                    type="checkbox"
                    className="size-3 accent-[var(--accent)]"
                    checked={moveRowFields.has(f)}
                    onChange={(e) => {
                      setMoveRowFields((prev) => {
                        const next = new Set(prev);
                        if (e.target.checked) next.add(f);
                        else next.delete(f);
                        return next;
                      });
                    }}
                  />
                  <span className="truncate text-[10px] text-zinc-800">
                    {labelForField(f)}
                  </span>
                </label>
              ))}
          </div>
          <div className="flex justify-end gap-1.5">
            <button
              type="button"
              className="cursor-default rounded-md border border-zinc-200 px-2.5 py-1 text-[10px] text-zinc-600 hover:bg-zinc-50"
              onClick={() => setMoveRowsOpen(false)}
            >
              Cancel
            </button>
            <button
              type="button"
              className="cursor-default rounded-md bg-zinc-900 px-2.5 py-1 text-[10px] font-medium text-white hover:bg-zinc-800 disabled:opacity-40"
              disabled={moveRowFields.size < 1}
              onClick={confirmMoveRows}
            >
              Add to board
            </button>
          </div>
        </div>
      ) : null}
      <div className="no-scrollbar min-h-0 flex-1 overflow-auto">
        {loading ? (
          <div className="space-y-2 p-3">
            <div className="flex items-center gap-2 text-[11px] text-zinc-500">
              <Loader2 className="size-3.5 animate-spin" />
              Loading attributes…
            </div>
            {Array.from({ length: 8 }).map((_, i) => (
              <div
                key={i}
                className="h-6 animate-pulse rounded bg-zinc-200/80"
                style={{ width: `${70 + (i % 3) * 10}%` }}
              />
            ))}
          </div>
        ) : (
          <table className="w-full cursor-default border-collapse select-none text-left text-[10px]">
            <thead className="sticky top-0 z-10 bg-[#f4f4f5] text-zinc-500">
              <tr>
                <th
                  className="sticky left-0 z-30 w-8 cursor-pointer border-b border-r border-zinc-200 bg-zinc-100 px-1.5 py-1 text-center text-[9px] font-medium text-zinc-400 hover:bg-[var(--accent-soft)] hover:text-[var(--accent)]"
                  title="Auto Fit"
                  onDoubleClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    autoFitAllColumns();
                  }}
                >
                  #
                </th>
                {displayFields.map((f, fi) => {
                  const colSelected = selectedCols.has(f);
                  const isSorted = sortField === f;
                  const isPinned = pinnedSet.has(f);
                  const pinIndex = isPinned
                    ? pinnedFields.filter((p) => fields.includes(p)).indexOf(f)
                    : -1;
                  const width = colWidth(f);
                  return (
                    <th
                      key={f}
                      draggable
                      onDragStart={(e) => {
                        if (resizeDrag.current) {
                          e.preventDefault();
                          return;
                        }
                        setColDragField(f);
                        e.dataTransfer.effectAllowed = "move";
                        e.dataTransfer.setData("text/plain", f);
                      }}
                      onDragOver={(e) => {
                        e.preventDefault();
                        setColDropTarget(f);
                      }}
                      onDragLeave={() => {
                        setColDropTarget((cur) => (cur === f ? null : cur));
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        const from =
                          e.dataTransfer.getData("text/plain") || colDragField;
                        if (from) reorderColumn(from, f);
                        setColDragField(null);
                        setColDropTarget(null);
                      }}
                      onDragEnd={() => {
                        setColDragField(null);
                        setColDropTarget(null);
                      }}
                      style={
                        isPinned && pinIndex >= 0
                          ? {
                              position: "sticky",
                              left: pinnedStickyLeft(pinIndex),
                              zIndex: 25,
                              width,
                              minWidth: width,
                              maxWidth: width,
                            }
                          : { width, minWidth: width, maxWidth: width }
                      }
                      className={`relative border-b border-zinc-200 px-1.5 py-1 text-center ${
                        colSelected
                          ? publishedToolbar
                            ? "bg-[color-mix(in_srgb,var(--accent)_22%,white)] text-[var(--accent)]"
                            : "bg-[var(--accent-soft)]"
                          : "bg-[#f4f4f5]"
                      } ${
                        isPinned ? "border-r border-zinc-200 shadow-[2px_0_4px_-2px_rgba(0,0,0,0.12)]" : ""
                      } ${
                        colDropTarget === f
                          ? "shadow-[inset_3px_0_0_0_var(--accent)]"
                          : ""
                      }`}
                    >
                      <button
                        type="button"
                        title={
                          useFieldAlias && fieldAliases?.[f]
                            ? `${labelForField(f)} (alias for “${f}”) · Ctrl/Shift+click to multi-select`
                            : `Column ${columnLetter(fi)} · “${f}” · Ctrl/Shift+click to multi-select`
                        }
                        className="flex w-full cursor-default flex-col items-center gap-0"
                        onClick={(e) => onColumnHeaderClick(f, e)}
                      >
                        <span className={`inline-flex items-center gap-0.5 text-[9px] font-medium tracking-wide ${
                          publishedToolbar && colSelected
                            ? "text-[var(--accent)]"
                            : "text-zinc-400"
                        }`}>
                          {columnLetter(fi)}
                          {isPinned ? (
                            <Pin
                              className="size-2.5 text-[var(--accent)]"
                              strokeWidth={2}
                            />
                          ) : null}
                          {isSorted ? (
                            sortDir === "asc" ? (
                              <ArrowDownAZ
                                className="size-2.5 text-[var(--accent)]"
                                strokeWidth={2}
                              />
                            ) : (
                              <ArrowUpAZ
                                className="size-2.5 text-[var(--accent)]"
                                strokeWidth={2}
                              />
                            )
                          ) : null}
                        </span>
                        <span
                          className={`w-full truncate text-[9px] font-medium normal-case ${
                            publishedToolbar && colSelected
                              ? "text-[var(--accent)]"
                              : colSelected
                                ? "text-[var(--accent)]"
                                : "text-zinc-600"
                          }`}
                        >
                          {labelForField(f)}
                        </span>
                      </button>
                      <div
                        role="separator"
                        aria-orientation="vertical"
                        title="Resize"
                        className="absolute top-0 right-0 z-20 h-full w-1.5 cursor-col-resize hover:bg-[var(--accent)]/40"
                        onPointerDown={(e) => beginColResize(f, e)}
                        onDoubleClick={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          autoFitOneColumn(f);
                        }}
                      />
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody onPointerUp={endCellSel} onPointerCancel={endCellSel}>
              {visibleRows.map((row, i) => {
                const isFindHit = findHitSet.has(i);
                const isFindCurrent =
                  findOpen &&
                  findMatches.length > 0 &&
                  findMatches[Math.min(findCursor, findMatches.length - 1)] ===
                    i;
                return (
                  <tr
                    key={i}
                    ref={(el) => {
                      if (el) rowRefs.current.set(i, el);
                      else rowRefs.current.delete(i);
                    }}
                    onPointerEnter={() => onRowPointerEnter(i)}
                    onPointerUp={onRowPointerUp}
                    onPointerCancel={onRowPointerUp}
                    className={`${
                      selected.has(i) && !publishedToolbar
                        ? sheetHighlight
                          ? "bg-[#fde68a]"
                          : "bg-[var(--accent-soft)]"
                        : isFindCurrent
                          ? "bg-[color-mix(in_srgb,var(--accent)_22%,white)]"
                          : isFindHit
                            ? "bg-[color-mix(in_srgb,var(--accent)_10%,white)]"
                            : findQuery.trim() && findOpen
                              ? "opacity-40 hover:bg-zinc-50 hover:opacity-100"
                              : "hover:bg-zinc-50/80"
                    }`}
                  >
                    <td
                      onPointerDown={(e) => {
                        if (e.button !== 0) return;
                        e.stopPropagation();
                        dragSelecting.current = true;
                        cellDrag.current = false;
                        cellSelRef.current = null;
                        setCellSel(null);
                        setCellExtras(new Set());
                        setSelectedCols(new Set());
                        dragAdditive.current = e.metaKey || e.ctrlKey;
                        dragAnchor.current = i;
                        toggleRow(i, e);
                      }}
                      className={`sticky left-0 z-20 border-r border-b border-zinc-200 px-1.5 py-1 text-center text-[9px] font-medium ${
                        selected.has(i)
                          ? publishedToolbar
                            ? "bg-[color-mix(in_srgb,var(--accent)_22%,white)] text-[var(--accent)]"
                            : sheetHighlight
                              ? "border-y border-l border-[rgb(202,138,4)] bg-[#fde68a] text-zinc-700"
                              : "border-y border-l border-[var(--accent)] bg-[color-mix(in_srgb,var(--accent)_18%,white)] text-[var(--accent)]"
                          : "bg-[#f4f4f5] text-zinc-400"
                      }`}
                      title="Select row"
                    >
                      {i + 1}
                    </td>
                    {displayFields.map((f, fi) => {
                      const cellOn = cellInSel(i, fi) || selectedCols.has(f);
                      const rowOn = selected.has(i);
                      const painted = cellOn || rowOn;
                      const isPinned = pinnedSet.has(f);
                      const pinIndex = isPinned
                        ? pinnedFields
                            .filter((p) => fields.includes(p))
                            .indexOf(f)
                        : -1;
                      const rowBg = selected.has(i)
                        ? sheetHighlight
                          ? SHEET_YELLOW
                          : publishedToolbar
                            ? PUB_WASH
                            : "color-mix(in srgb, var(--accent) 18%, white)"
                        : undefined;
                      const width = colWidth(f);
                      const lastCol = fi === displayFields.length - 1;
                      const lastRow = i === visibleRows.length - 1;
                      const handleR = cellSel
                        ? Math.max(cellSel.r0, cellSel.r1)
                        : selected.size
                          ? Math.max(...selected)
                          : selectedCols.size
                            ? Math.max(0, visibleRows.length - 1)
                            : -1;
                      const handleC = cellSel
                        ? Math.max(cellSel.c0, cellSel.c1)
                        : selected.size
                          ? displayFields.length - 1
                          : selectedCols.size
                            ? Math.max(
                                ...displayFields.map((field, idx) =>
                                  selectedCols.has(field) ? idx : -1,
                                ),
                              )
                            : -1;
                      const showHandle =
                        publishedToolbar &&
                        painted &&
                        handleR === i &&
                        handleC === fi;
                      const sheetStyle = publishedToolbar
                        ? {
                            background: painted ? PUB_WASH : "#fff",
                            boxShadow: attrSheetShadow({
                              selected: painted,
                              edge: PUB_EDGE,
                              inner: SHEET_GRID,
                              top: painted && (rowOn || !cellInSel(i - 1, fi)),
                              bottom:
                                painted &&
                                (rowOn || lastRow || !cellInSel(i + 1, fi)),
                              left: painted && (rowOn ? fi === 0 : !cellInSel(i, fi - 1)),
                              right:
                                painted &&
                                (rowOn ? lastCol : !cellInSel(i, fi + 1)),
                            }),
                          }
                        : null;
                      return (
                        <td
                          key={f}
                          data-attr-cell
                          data-row={i}
                          data-col={fi}
                          onPointerDown={(e) => beginCellSel(i, fi, e)}
                          onPointerMove={onCellPointerMove}
                          onPointerUp={endCellSel}
                          onPointerCancel={endCellSel}
                          style={
                            isPinned && pinIndex >= 0
                              ? {
                                  position: "sticky",
                                  left: pinnedStickyLeft(pinIndex),
                                  zIndex: 15,
                                  width,
                                  minWidth: width,
                                  maxWidth: width,
                                  ...(sheetStyle || {
                                    background: cellOn
                                      ? sheetHighlight
                                        ? SHEET_YELLOW
                                        : "color-mix(in srgb, var(--accent) 28%, white)"
                                      : rowBg || "#fafafa",
                                  }),
                                }
                              : {
                                  width,
                                  minWidth: width,
                                  maxWidth: width,
                                  ...(sheetStyle || {}),
                                }
                          }
                          className={`cursor-default truncate px-2 py-1 text-zinc-700 ${
                            publishedToolbar
                              ? showHandle
                                ? "relative overflow-visible"
                                : ""
                              : cellOn
                                ? sheetHighlight
                                  ? "border-r border-b border-zinc-200 bg-[#fde68a] ring-1 ring-inset ring-[rgb(202,138,4)]"
                                  : "border-r border-b border-zinc-200 bg-[color-mix(in_srgb,var(--accent)_28%,white)] ring-1 ring-inset ring-[var(--accent)]"
                                : selected.has(i)
                                  ? sheetHighlight
                                    ? `border-y border-zinc-200 border-[rgb(202,138,4)] bg-[#fde68a] ${
                                        lastCol ? "border-r" : ""
                                      }`
                                    : `border-y border-zinc-200 border-[var(--accent)] bg-[color-mix(in_srgb,var(--accent)_18%,white)] ${
                                        lastCol ? "border-r" : ""
                                      }`
                                  : isPinned
                                    ? "border-r border-b border-zinc-200 bg-zinc-50"
                                    : "border-r border-b border-zinc-200 bg-white"
                          } ${
                            isPinned
                              ? "shadow-[2px_0_4px_-2px_rgba(0,0,0,0.08)]"
                              : ""
                          }`}
                          title={String(row[f] ?? "")}
                        >
                          {String(row[f] ?? "")}
                          {showHandle ? (
                            <span
                              aria-hidden
                              className="pointer-events-none absolute right-0 bottom-0 z-30 size-2 translate-x-1/2 translate-y-1/2 rounded-full border-[1.5px] border-white shadow-[0_1px_2px_rgba(24,24,27,0.35)]"
                              style={{ background: "var(--accent)" }}
                            />
                          ) : null}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
      <div
        className={`flex items-center gap-2 border-t border-zinc-200 bg-[#fafafa] px-2 py-1 text-[10px] text-zinc-500 ${
          publishedToolbar ? "justify-end" : "justify-between"
        }`}
      >
        {publishedToolbar ? (
          sheetStats ? <SheetSelectionStatsChip stats={sheetStats} /> : null
        ) : (
          <>
        <span>
          {visibleRows.length}
          {rows.length !== visibleRows.length ? ` of ${rows.length}` : ""} row
          {rows.length === 1 ? "" : "s"}
          {data?.preview && (data.totalFeatures ?? 0) > rows.length
            ? ` · first ${rows.length.toLocaleString()} of ${data.totalFeatures.toLocaleString()}`
            : data?.totalFeatures != null && data.totalFeatures > tierCap
              ? ` · first ${tierCap.toLocaleString()} of ${data.totalFeatures.toLocaleString()}`
              : ""}
        </span>
        <span className="ml-auto">
          {cellSel
            ? (() => {
                const rowsN =
                  Math.abs(cellSel.r1 - cellSel.r0) + 1;
                const colsN =
                  Math.abs(cellSel.c1 - cellSel.c0) + 1;
                return `${rowsN}×${colsN} cells · ${columnLetter(Math.min(cellSel.c0, cellSel.c1))}${Math.min(cellSel.r0, cellSel.r1) + 1}:${columnLetter(Math.max(cellSel.c0, cellSel.c1))}${Math.max(cellSel.r0, cellSel.r1) + 1}`;
              })()
            : selected.size
              ? `${selected.size} of ${rows.length} rows selected`
              : `${rows.length} rows`}
        </span>
          </>
        )}
        {rows.length > DOM_ROW_CAP && !showAll ? (
          <button
            type="button"
            className="text-[var(--accent)] hover:underline"
            onClick={() => setShowAll(true)}
          >
            Show all {rows.length} rows
          </button>
        ) : rows.length > DOM_ROW_CAP && showAll ? (
          <button
            type="button"
            className="text-[var(--accent)] hover:underline"
            onClick={() => setShowAll(false)}
          >
            Show top {DOM_ROW_CAP}
          </button>
        ) : null}
      </div>
    </div>
  );

  if (!open) return null;

  if (placement === "fill") {
    return <div className="flex h-full min-h-0 flex-col bg-white">{body}</div>;
  }

  if (placement === "fixed") {
    return (
      <div className="pointer-events-auto fixed right-4 bottom-4 z-40 flex h-[min(26rem,46vh)] w-[min(56rem,calc(100vw-min(340px,88vw)-2rem))] max-w-[56rem] flex-col overflow-hidden rounded-lg border border-zinc-200 bg-white shadow-xl">
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-zinc-200 px-3 py-1.5">
          <span className="min-w-0 truncate text-[12px] font-semibold text-zinc-800">
            {title}
          </span>
          <button
            type="button"
            className="inline-flex size-6 cursor-pointer items-center justify-center rounded text-zinc-400 hover:bg-zinc-100 hover:text-zinc-800"
            onClick={onClose}
            title="Close"
            aria-label="Close"
          >
            <X className="size-3.5" strokeWidth={1.75} />
          </button>
        </div>
        <div className="min-h-0 flex-1">{body}</div>
      </div>
    );
  }

  // Legacy "overlay" → popup float window
  if (placement === "float" || placement === "overlay") {
    return (
      <FloatingPaneWindow
        title={tableBadge ? `${tableBadge} · ${title}` : title}
        open
        geometry={
          geometry.w < 800
            ? { ...geometry, w: Math.max(geometry.w, 900), h: Math.max(geometry.h, 540) }
            : geometry
        }
        onGeometryChange={onGeometryChange}
        onClose={onClose}
        paneId="attribute-table"
        headerEnd={placementChrome}
      >
        {body}
      </FloatingPaneWindow>
    );
  }

  // tab placement rendered by shell in tab content
  return (
    <div className="flex h-full min-h-0 flex-col border-t border-zinc-200 bg-zinc-50">
      {body}
    </div>
  );
}

function PlacementBtn({
  active,
  onClick,
  title,
  children,
}: {
  active: boolean;
  onClick: () => void;
  title: string;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      aria-pressed={active}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      onPointerDown={(e) => e.stopPropagation()}
      className={`inline-flex size-6 cursor-pointer items-center justify-center rounded ${
        active
          ? "bg-[var(--accent-soft)] text-[var(--accent)]"
          : "text-zinc-500 hover:bg-[var(--accent-soft)] hover:text-[var(--accent)]"
      }`}
    >
      {children}
    </button>
  );
}

function ToolBtn({
  label,
  onClick,
  active,
  icon,
  hint,
  disabled,
}: {
  label: string;
  onClick: () => void;
  active?: boolean;
  icon?: ReactNode;
  hint?: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      title={hint || label}
      disabled={disabled}
      onClick={onClick}
      className={`inline-flex cursor-default items-center gap-1.5 rounded-md px-2 py-1.5 text-[11px] leading-none disabled:cursor-not-allowed disabled:opacity-40 ${
        active
          ? "bg-white text-[var(--accent)] shadow-sm ring-1 ring-[var(--accent-ring)]"
          : "bg-white/70 text-zinc-700 hover:bg-white hover:text-zinc-900"
      }`}
    >
      {icon}
      <span className="font-medium">{label}</span>
    </button>
  );
}

function RibbonMenu({
  open,
  onOpenChange,
  label,
  icon,
  hint,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  label: string;
  icon?: ReactNode;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <div className="relative">
      <button
        type="button"
        title={hint || label}
        aria-expanded={open}
        onClick={() => onOpenChange(!open)}
        className={`inline-flex cursor-pointer items-center gap-1.5 rounded-md px-2 py-1.5 text-[11px] leading-none ${
          open
            ? "bg-white text-[var(--accent)] shadow-sm ring-1 ring-[var(--accent-ring)]"
            : "bg-white/70 text-zinc-700 hover:bg-white hover:text-zinc-900"
        }`}
      >
        {icon}
        <span className="font-medium">{label}</span>
        <ChevronDown className="size-3 opacity-60" strokeWidth={2} />
      </button>
      {open ? (
        <>
          <button
            type="button"
            className="fixed inset-0 z-40 cursor-default"
            aria-label="Dismiss menu"
            onClick={() => onOpenChange(false)}
          />
          <div className="absolute top-full left-0 z-50 mt-1 min-w-[11rem] rounded-md border border-zinc-200 bg-white py-1 shadow-lg">
            {children}
          </div>
        </>
      ) : null}
    </div>
  );
}

function MenuItem({
  label,
  onClick,
  icon,
  active,
}: {
  label: string;
  onClick: () => void;
  icon?: ReactNode;
  active?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex w-full cursor-pointer items-center gap-2 px-2.5 py-1.5 text-left text-[11px] ${
        active
          ? "bg-[var(--accent-soft)] text-[var(--accent)]"
          : "text-zinc-700 hover:bg-zinc-50"
      }`}
    >
      {icon}
      {label}
    </button>
  );
}
