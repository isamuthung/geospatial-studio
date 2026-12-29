/**
 * In-visit sheet scroll, selection, and Load More window.
 * Survives workspace / subsheet tab switches. A full page reload clears it.
 * Not part of Undo.
 */

/** Fallback / empty-row-pad minimum. Data loading uses the adaptive page below. */
export const SHEET_ROW_PAGE = 500;

/** Clean whole-number options the adaptive initial / Load-More page snaps to. */
const SHEET_ROW_PAGE_STEPS = [100, 150, 200, 250, 300, 400, 500, 750, 1000];
/**
 * Target cells (rows × columns) to paint on the first load. Tuned so the first
 * render stays snappy while every column is always fully rendered.
 */
const SHEET_TARGET_CELLS = 24000;

/**
 * Adaptive initial / Load-More row page. Columns are always fully rendered, so
 * the row count scales inversely with the column count: a narrow new dataset
 * shows a lot of rows, while a wide one (analysis, services, many-field derives)
 * shows fewer so the first paint stays fast. The user can always scroll / Load
 * More, and filter / sort / new columns / formulas still act on the whole
 * dataset regardless of how many rows are loaded. Generalized — never hardcoded
 * per creation path. Result is a clean whole number within [100, 1000].
 */
export function sheetAdaptiveRowPage(columnCount: number): number {
  const cols = Math.max(1, Math.floor(columnCount || 0) || 1);
  const raw = SHEET_TARGET_CELLS / cols;
  const lo = SHEET_ROW_PAGE_STEPS[0]!;
  const hi = SHEET_ROW_PAGE_STEPS[SHEET_ROW_PAGE_STEPS.length - 1]!;
  const clamped = Math.min(hi, Math.max(lo, raw));
  let best = lo;
  for (const step of SHEET_ROW_PAGE_STEPS) {
    if (Math.abs(step - clamped) <= Math.abs(best - clamped)) best = step;
  }
  return best;
}

export type SheetCellRef = {
  rowId: string;
  fieldId: string;
};

export type SheetViewport = {
  visibleCount: number;
  /** True after Load All — show every loaded row, even as more stream in. */
  loadAll?: boolean;
  sx: number;
  sy: number;
  /** Focused cell. Null = none. */
  activeCell?: SheetCellRef | null;
  cellRange?: {
    a: SheetCellRef;
    b: SheetCellRef;
  } | null;
  pickedCells?: string[] | null;
  selectedRowIds?: string[];
  selectedFieldIds?: string[];
  sheetSelected?: boolean;
};

const store = new Map<string, SheetViewport>();
/** Workbook tab ids that clicked Load All this visit. */
const loadAllTabs = new Set<string>();

export function sheetViewportKey(
  tabId: string | undefined,
  sheetId: string | undefined,
): string {
  return `${tabId || "tab"}:${sheetId || "sheet"}`;
}

export function setSheetTabLoadAll(
  tabId: string | undefined,
  on: boolean,
): void {
  const id = String(tabId || "").trim();
  if (!id) return;
  if (on) loadAllTabs.add(id);
  else loadAllTabs.delete(id);
}

export function sheetTabLoadAll(tabId: string | undefined): boolean {
  const id = String(tabId || "").trim();
  return Boolean(id && loadAllTabs.has(id));
}

export function readSheetViewport(
  key: string,
): SheetViewport | undefined {
  return store.get(key);
}

export function writeSheetViewport(
  key: string,
  patch: Partial<SheetViewport>,
): void {
  const prev = store.get(key) || {
    visibleCount: SHEET_ROW_PAGE,
    sx: 0,
    sy: 0,
  };
  const next = { ...prev, ...patch };
  const tabId = key.split(":")[0];
  if (sheetTabLoadAll(tabId) || next.loadAll) {
    next.loadAll = true;
    next.visibleCount = Number.MAX_SAFE_INTEGER;
  }
  store.set(key, next);
}

/** True when the grid pane is already collapsed — live scrollLeft/Top are not usable. */
export function sheetScrollLiveUnusable(el: {
  clientHeight: number;
  clientWidth: number;
}): boolean {
  return el.clientHeight < 16 || el.clientWidth < 16;
}
