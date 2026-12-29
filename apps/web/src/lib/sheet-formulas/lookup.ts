import { wildcardToRegExp } from "@/lib/sheet-formulas/criteria";
import { needCount } from "@/lib/sheet-formulas/read";
import { defineFormula, type FormulaRef } from "@/lib/sheet-formulas/types";
import {
  asInt,
  err,
  isErr,
  isList,
  num,
  parseNumeric,
  sameValue,
  type SheetFormulaScalar,
} from "@/lib/sheet-formulas/value";

function asBoolFlag(v: SheetFormulaScalar): boolean | SheetFormulaScalar {
  if (isErr(v)) return v;
  if (v.kind === "bool") return v.value;
  if (v.kind === "number") return v.value !== 0;
  if (v.kind === "blank") return false;
  if (v.kind === "text") {
    if (/^true$/i.test(v.value)) return true;
    if (/^false$/i.test(v.value)) return false;
  }
  return err("#VALUE!");
}

function vector(grid: SheetFormulaScalar[][]): SheetFormulaScalar[] | SheetFormulaScalar {
  if (!grid.length || !grid[0]?.length) return err("#N/A");
  const rows = grid.length;
  const cols = grid[0].length;
  if (rows > 1 && cols > 1) return err("#N/A");
  const cells: SheetFormulaScalar[] = [];
  if (cols === 1) {
    for (const row of grid) cells.push(row[0]!);
  } else {
    cells.push(...grid[0]!);
  }
  return cells;
}

function deltaOf(
  cell: SheetFormulaScalar,
  key: SheetFormulaScalar,
): number | null | SheetFormulaScalar {
  if (isErr(cell)) return cell;
  const na =
    cell.kind === "number"
      ? cell.value
      : cell.kind === "text"
        ? parseNumeric(cell.value)
        : null;
  const nk =
    key.kind === "number" ? key.value : key.kind === "text" ? parseNumeric(key.value) : null;
  if (na != null && nk != null) return na - nk;
  if (cell.kind === "text" && key.kind === "text" && na == null && nk == null) {
    const a = cell.value.toLowerCase();
    const b = key.value.toLowerCase();
    return a < b ? -1 : a > b ? 1 : 0;
  }
  return null;
}

function exactAt(
  cells: SheetFormulaScalar[],
  key: SheetFormulaScalar,
  reverse: boolean,
): number | SheetFormulaScalar {
  const wild = key.kind === "text" && /[*?]/.test(key.value);
  const start = reverse ? cells.length - 1 : 0;
  const step = reverse ? -1 : 1;
  for (let i = start; reverse ? i >= 0 : i < cells.length; i += step) {
    const cell = cells[i]!;
    if (isErr(cell)) return cell;
    if (wild && key.kind === "text") {
      const shown =
        cell.kind === "text"
          ? cell.value
          : cell.kind === "number"
            ? String(cell.value)
            : cell.kind === "bool"
              ? cell.value
                ? "TRUE"
                : "FALSE"
              : "";
      if (cell.kind !== "blank" && wildcardToRegExp(key.value, true).test(shown)) return i;
      continue;
    }
    const same = sameValue(cell, key);
    if (typeof same !== "boolean") return same;
    if (same) return i;
  }
  return -1;
}

function approxAt(
  cells: SheetFormulaScalar[],
  key: SheetFormulaScalar,
  mode: "le" | "ge",
): number | SheetFormulaScalar {
  let best = -1;
  let bestDelta = mode === "le" ? -Infinity : Infinity;
  for (let i = 0; i < cells.length; i += 1) {
    const delta = deltaOf(cells[i]!, key);
    if (typeof delta !== "number" && delta != null) return delta;
    if (delta == null) continue;
    if (mode === "le" && delta <= 0 && delta > bestDelta) {
      bestDelta = delta;
      best = i;
    }
    if (mode === "ge" && delta >= 0 && delta < bestDelta) {
      bestDelta = delta;
      best = i;
    }
  }
  return best;
}

function refOf(callRef: FormulaRef | SheetFormulaScalar | null): FormulaRef | SheetFormulaScalar {
  if (callRef == null) return err("#VALUE!");
  if ("kind" in callRef) return callRef;
  if (!callRef.rows || !callRef.cols) return err("#REF!");
  return callRef;
}

export const LOOKUP_FORMULAS = [
  defineFormula(
    "INDEX",
    "lookup",
    "INDEX(A2:C20, 4, 2)",
    "The cell at a row and column inside a range. A single column needs only the row.",
    (call) => {
      const bad = needCount(call, 1, 3);
      if (bad) return bad;
      const grid = call.grid(0);
      if (!isList(grid)) return grid;
      const rows = grid.length;
      const cols = grid[0]?.length ?? 0;
      if (!rows || !cols) return err("#REF!");
      if (call.count === 1) {
        if (rows === 1 && cols === 1) return grid[0]![0]!;
        return err("#VALUE!");
      }
      let row = asInt(call.value(1));
      if (typeof row !== "number") return row;
      let col = call.count === 3 ? asInt(call.value(2)) : 1;
      if (typeof col !== "number") return col;
      if (call.count === 2 && rows === 1 && cols > 1) {
        col = row;
        row = 1;
      }
      if (row < 1 || col < 1 || row > rows || col > cols) return err("#REF!");
      return grid[row - 1]![col - 1]!;
    },
  ),
  defineFormula(
    "MATCH",
    "lookup",
    "MATCH(A2, B2:B20, 0)",
    "Position of a match. 0 is an exact match and is the default. 1 is the next smaller, -1 the next larger.",
    (call) => {
      const bad = needCount(call, 2, 3);
      if (bad) return bad;
      const key = call.value(0);
      if (isErr(key)) return key;
      const grid = call.grid(1);
      if (!isList(grid)) return grid;
      const cells = vector(grid);
      if (!isList(cells)) return cells;
      const type = call.count === 3 ? asInt(call.value(2)) : 0;
      if (typeof type !== "number") return type;
      const at =
        type === 0 ? exactAt(cells, key, false) : type === 1 ? approxAt(cells, key, "le") : type === -1 ? approxAt(cells, key, "ge") : err("#VALUE!");
      if (typeof at !== "number") return at;
      if (at < 0) return err("#N/A");
      return num(at + 1);
    },
  ),
  defineFormula(
    "VLOOKUP",
    "lookup",
    "VLOOKUP(A2, A2:C20, 3, FALSE)",
    "Find a key in the first column and return another column of that row. The match is exact unless the fourth argument is TRUE. Three column letters on another sheet still fill a column.",
    (call) => {
      const bad = needCount(call, 3, 4);
      if (bad) return bad;
      const key = call.value(0);
      if (isErr(key)) return key;
      const grid = call.grid(1);
      if (!isList(grid)) return grid;
      const index = asInt(call.value(2));
      if (typeof index !== "number") return index;
      const sorted = call.count === 4 ? asBoolFlag(call.value(3)) : false;
      if (typeof sorted !== "boolean") return sorted;
      const cols = grid[0]?.length ?? 0;
      if (!grid.length || !cols) return err("#N/A");
      if (index < 1) return err("#VALUE!");
      if (index > cols) return err("#REF!");
      const first = grid.map((row) => row[0]!);
      const at = sorted ? approxAt(first, key, "le") : exactAt(first, key, false);
      if (typeof at !== "number") return at;
      if (at < 0) return err("#N/A");
      return grid[at]![index - 1]!;
    },
  ),
  defineFormula(
    "XLOOKUP",
    "lookup",
    'XLOOKUP(A2, A2:A20, C2:C20, "missing")',
    "Find a key and return the cell in the same position from the result range. Match 0 is exact, -1 the next smaller, 1 the next larger.",
    (call) => {
      const bad = needCount(call, 3, 6);
      if (bad) return bad;
      const key = call.value(0);
      if (isErr(key)) return key;
      const lookGrid = call.grid(1);
      if (!isList(lookGrid)) return lookGrid;
      const resultGrid = call.grid(2);
      if (!isList(resultGrid)) return resultGrid;
      const look = vector(lookGrid);
      if (!isList(look)) return look;
      const result = vector(resultGrid);
      if (!isList(result)) return result;
      if (look.length !== result.length) return err("#VALUE!");
      const mode = call.count >= 5 ? asInt(call.value(4)) : 0;
      if (typeof mode !== "number") return mode;
      const search = call.count >= 6 ? asInt(call.value(5)) : 1;
      if (typeof search !== "number") return search;
      if (mode !== 0 && mode !== -1 && mode !== 1 && mode !== 2) return err("#VALUE!");
      const reverse = search === -1 || search === -2;
      const at =
        mode === 0 || mode === 2
          ? exactAt(look, key, reverse)
          : approxAt(look, key, mode === -1 ? "le" : "ge");
      if (typeof at !== "number") return at;
      if (at < 0) return call.count >= 4 ? call.value(3) : err("#N/A");
      return result[at]!;
    },
  ),
  defineFormula("ROW", "lookup", "ROW(A2)", "The row number. With no cell, the row of this formula.", (call) => {
    const bad = needCount(call, 0, 1);
    if (bad) return bad;
    if (!call.count) return call.here ? num(call.here.row) : err("#VALUE!");
    const ref = refOf(call.ref(0));
    if ("kind" in ref) return ref;
    return num(ref.rLo);
  }),
  defineFormula("COLUMN", "lookup", "COLUMN(C2)", "The column number, with A as 1. With no cell, the column of this formula.", (call) => {
    const bad = needCount(call, 0, 1);
    if (bad) return bad;
    if (!call.count) return call.here ? num(call.here.col + 1) : err("#VALUE!");
    const ref = refOf(call.ref(0));
    if ("kind" in ref) return ref;
    return num(ref.cLo + 1);
  }),
  defineFormula("ROWS", "lookup", "ROWS(A2:C20)", "How many rows are in a range.", (call) => {
    const bad = needCount(call, 1);
    if (bad) return bad;
    const ref = refOf(call.ref(0));
    if ("kind" in ref) return ref;
    return num(ref.rows);
  }),
  defineFormula("COLUMNS", "lookup", "COLUMNS(A2:C20)", "How many columns are in a range.", (call) => {
    const bad = needCount(call, 1);
    if (bad) return bad;
    const ref = refOf(call.ref(0));
    if ("kind" in ref) return ref;
    return num(ref.cols);
  }),
];
