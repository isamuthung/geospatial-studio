export const SHEET_FILTER_BLANK = "";
export const SHEET_FILTER_BLANK_LABEL = "(Blanks)";

export type SheetFilterConditionOp =
  | "none"
  | "contains"
  | "notContains"
  | "equals"
  | "notEquals"
  | "startsWith"
  | "endsWith"
  | "isEmpty"
  | "isNotEmpty"
  | "gt"
  | "gte"
  | "lt"
  | "lte"
  | "eqNum"
  | "neqNum"
  | "between";

export type SheetColumnFilterState = {
  fieldId: string;
  conditionOp: SheetFilterConditionOp;
  conditionValue: string;
  conditionValue2: string;
  /** Display texts that are unchecked. Empty = every unique value is included. */
  excludedValues: string[];
};

export const SHEET_FILTER_CONDITION_OPTIONS: {
  op: SheetFilterConditionOp;
  label: string;
  group: "none" | "text" | "number";
  values: 0 | 1 | 2;
}[] = [
  { op: "none", label: "None", group: "none", values: 0 },
  { op: "contains", label: "Text contains", group: "text", values: 1 },
  { op: "notContains", label: "Text does not contain", group: "text", values: 1 },
  { op: "equals", label: "Text is exactly", group: "text", values: 1 },
  { op: "notEquals", label: "Text is not", group: "text", values: 1 },
  { op: "startsWith", label: "Text starts with", group: "text", values: 1 },
  { op: "endsWith", label: "Text ends with", group: "text", values: 1 },
  { op: "isEmpty", label: "Is empty", group: "text", values: 0 },
  { op: "isNotEmpty", label: "Is not empty", group: "text", values: 0 },
  { op: "gt", label: "Greater than", group: "number", values: 1 },
  { op: "gte", label: "Greater than or equal", group: "number", values: 1 },
  { op: "lt", label: "Less than", group: "number", values: 1 },
  { op: "lte", label: "Less than or equal", group: "number", values: 1 },
  { op: "eqNum", label: "Number equals", group: "number", values: 1 },
  { op: "neqNum", label: "Number is not", group: "number", values: 1 },
  { op: "between", label: "Is between", group: "number", values: 2 },
];

export function emptySheetColumnFilter(
  fieldId: string,
): SheetColumnFilterState {
  return {
    fieldId,
    conditionOp: "none",
    conditionValue: "",
    conditionValue2: "",
    excludedValues: [],
  };
}

export function cloneSheetColumnFilter(
  filter: SheetColumnFilterState,
): SheetColumnFilterState {
  return { ...filter, excludedValues: [...filter.excludedValues] };
}

export function filterForSheetField(
  filters: SheetColumnFilterState[] | null | undefined,
  fieldId: string | null | undefined,
): SheetColumnFilterState | null {
  if (!fieldId) return null;
  return filters?.find((f) => f.fieldId === fieldId) ?? null;
}

export function sheetStackedFiltersAreActive(
  filters: SheetColumnFilterState[] | null | undefined,
): boolean {
  return Boolean(filters?.some((f) => sheetColumnFilterIsActive(f)));
}

/** Replace or drop one column’s filter; other columns stay. */
export function upsertSheetColumnFilter(
  filters: SheetColumnFilterState[],
  next: SheetColumnFilterState | null,
  fieldId?: string | null,
): SheetColumnFilterState[] {
  const id = String(next?.fieldId || fieldId || "").trim();
  if (!id) return filters;
  const rest = filters.filter((f) => f.fieldId !== id);
  if (!next || !sheetColumnFilterIsActive(next)) return rest;
  return [...rest, cloneSheetColumnFilter({ ...next, fieldId: id })];
}

export function sheetColumnFilterIsActive(
  filter: SheetColumnFilterState | null,
): boolean {
  if (!filter) return false;
  if (filter.excludedValues.length) return true;
  if (filter.conditionOp === "none") return false;
  const needed = filterConditionValueCount(filter.conditionOp);
  if (needed === 0) return true;
  if (!filter.conditionValue.trim()) return false;
  if (needed >= 2 && !filter.conditionValue2.trim()) return false;
  return true;
}

export function filterConditionValueCount(
  op: SheetFilterConditionOp,
): 0 | 1 | 2 {
  return (
    SHEET_FILTER_CONDITION_OPTIONS.find((o) => o.op === op)?.values ?? 0
  );
}

function parseFilterNumber(raw: string): number | null {
  const t = String(raw || "")
    .trim()
    .replace(/,/g, "");
  if (!t || /^(true|false)$/i.test(t)) return null;
  if (!/^-?\d/.test(t)) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

export function formatSheetFilterValueLabel(value: string): string {
  return value === SHEET_FILTER_BLANK
    ? SHEET_FILTER_BLANK_LABEL
    : value;
}

export function cellPassesColumnFilter(
  display: string,
  filter: SheetColumnFilterState,
): boolean {
  const text = String(display ?? "");
  const folded = text.trim().toLowerCase();
  const blank = !folded;
  const key = blank ? SHEET_FILTER_BLANK : text;
  if (filter.excludedValues.includes(key)) return false;

  const needle = filter.conditionValue.trim().toLowerCase();
  const n = parseFilterNumber(text);
  const a = parseFilterNumber(filter.conditionValue);
  const b = parseFilterNumber(filter.conditionValue2);

  switch (filter.conditionOp) {
    case "none":
      return true;
    case "contains":
      return !needle || folded.includes(needle);
    case "notContains":
      return !needle || !folded.includes(needle);
    case "equals":
      return folded === needle;
    case "notEquals":
      return folded !== needle;
    case "startsWith":
      return !needle || folded.startsWith(needle);
    case "endsWith":
      return !needle || folded.endsWith(needle);
    case "isEmpty":
      return blank;
    case "isNotEmpty":
      return !blank;
    case "gt":
      return n != null && a != null && n > a;
    case "gte":
      return n != null && a != null && n >= a;
    case "lt":
      return n != null && a != null && n < a;
    case "lte":
      return n != null && a != null && n <= a;
    case "eqNum":
      return n != null && a != null && n === a;
    case "neqNum":
      return n == null || a == null || n !== a;
    case "between": {
      if (n == null || a == null || b == null) return false;
      const lo = Math.min(a, b);
      const hi = Math.max(a, b);
      return n >= lo && n <= hi;
    }
    default:
      return true;
  }
}

export function collectSheetUniqueValues(
  values: string[],
  cap = 400,
): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  let hasBlank = false;
  for (const raw of values) {
    const text = String(raw ?? "");
    if (!text.trim()) {
      hasBlank = true;
      continue;
    }
    if (seen.has(text)) continue;
    seen.add(text);
    out.push(text);
    if (out.length >= cap) break;
  }
  out.sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  if (hasBlank) out.push(SHEET_FILTER_BLANK);
  return out;
}
