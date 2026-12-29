/** Session memory for attribute table tools (per layer). */

import type { SheetColumnFilterState } from "@/lib/sheet-column-filter";

export type AttrTableTool =
  | "browse"
  | "sort"
  | "filter"
  | "statistic"
  | "visualize"
  | "derive"
  | "extract";

/** Saved layout/filter snapshot the user can toggle. */
export type AttrTableSavedView = {
  id: string;
  name: string;
  /** System views (e.g. Results Matched) are not deletable. */
  system?: boolean;
  /** When set, switching this view changes the backing project layer. */
  projectLayerId?: string;
  columnOrder?: string[];
  columnWidths?: Record<string, number>;
  pinnedFields?: string[];
  sortField?: string | null;
  sortDir?: "asc" | "desc";
  findQuery?: string;
  columnFilters?: Record<string, string>;
  /** Sheets column filter (condition + unchecked unique values). */
  sheetFilter?: SheetColumnFilterState | null;
  /** Stacked column filters (AND). Preferred over `sheetFilter`. */
  sheetFilters?: SheetColumnFilterState[];
  /** View-only hidden column ids. To sheet drops these. */
  hiddenFieldIds?: string[];
};

export type AttrTableSession = {
  lastTool?: AttrTableTool;
  sortField?: string;
  sortDir?: "asc" | "desc";
  /** Field names pinned to the left (scroll-sticky), in pin order. */
  pinnedFields?: string[];
  /** Per-field pixel widths (user-resized). */
  columnWidths?: Record<string, number>;
  /** Explicit column order (field names). */
  columnOrder?: string[];
  columnFilters?: Record<string, string>;
  deriveDraft?: unknown;
  statDraft?: unknown;
  vizDraft?: unknown;
  selectedRowIndices?: number[];
  /** User + system saved views. */
  views?: AttrTableSavedView[];
  activeViewId?: string | null;
  findQuery?: string;
};

export const ATTR_COL_W_DEFAULT = 112;
export const ATTR_COL_W_MIN = 64;
export const ATTR_COL_W_MAX = 360;

const memory = new Map<string, AttrTableSession>();

export function getAttrTableSession(layerId: string): AttrTableSession {
  return memory.get(layerId) || {};
}

export function setAttrTableSession(
  layerId: string,
  patch: Partial<AttrTableSession>,
): AttrTableSession {
  const next = { ...getAttrTableSession(layerId), ...patch };
  memory.set(layerId, next);
  return next;
}

export function clearAttrTableSession(layerId: string) {
  memory.delete(layerId);
}

export const DOM_ROW_CAP = 100;

export function newAttrViewId(): string {
  return `view-${Math.random().toString(36).slice(2, 9)}`;
}

/** Measure max content width for a field across rows (chars → px heuristic). */
export function autoFitColumnWidth(
  field: string,
  label: string,
  rows: Record<string, unknown>[],
): number {
  let maxChars = Math.max(label.length, field.length, 4);
  for (const row of rows) {
    const s = String(row[field] ?? "");
    if (s.length > maxChars) maxChars = s.length;
  }
  // ~7px per character + padding; clamp.
  const px = Math.ceil(maxChars * 7 + 24);
  return Math.min(ATTR_COL_W_MAX, Math.max(ATTR_COL_W_MIN, px));
}
