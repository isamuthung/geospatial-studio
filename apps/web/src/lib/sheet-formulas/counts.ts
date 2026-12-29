import { criterionError, matchesCriterion } from "@/lib/sheet-formulas/criteria";
import { needCount, parallel } from "@/lib/sheet-formulas/read";
import { defineFormula } from "@/lib/sheet-formulas/types";
import { err, isErr, isList, num, type SheetFormulaScalar } from "@/lib/sheet-formulas/value";

function uniqueKey(cell: SheetFormulaScalar): string {
  if (cell.kind === "blank") return "blank";
  if (cell.kind === "number") return `n:${cell.value}`;
  if (cell.kind === "bool") return `b:${cell.value ? 1 : 0}`;
  if (cell.kind === "text") return `t:${cell.value}`;
  return `e:${cell.value}`;
}

export const COUNT_FORMULAS = [
  defineFormula("COUNT", "counts", "COUNT(A2:A200)", "How many cells hold a number.", (call) => {
    if (needCount(call, 1, null)) return err("#VALUE!");
    let n = 0;
    for (let i = 0; i < call.count; i += 1) {
      const cells = call.cells(i);
      if (!isList(cells)) return cells;
      for (const cell of cells) {
        if (isErr(cell)) return cell;
        if (cell.kind === "number") n += 1;
      }
    }
    return num(n);
  }),
  defineFormula("COUNTA", "counts", "COUNTA(A2:A200)", "How many cells are filled.", (call) => {
    if (needCount(call, 1, null)) return err("#VALUE!");
    let n = 0;
    for (let i = 0; i < call.count; i += 1) {
      const cells = call.cells(i);
      if (!isList(cells)) return cells;
      for (const cell of cells) {
        if (isErr(cell)) return cell;
        if (cell.kind !== "blank") n += 1;
      }
    }
    return num(n);
  }),
  defineFormula("COUNTBLANK", "counts", "COUNTBLANK(A2:A200)", "How many cells are empty.", (call) => {
    if (needCount(call, 1, null)) return err("#VALUE!");
    let n = 0;
    for (let i = 0; i < call.count; i += 1) {
      const cells = call.cells(i);
      if (!isList(cells)) return cells;
      for (const cell of cells) {
        if (isErr(cell)) return cell;
        if (cell.kind === "blank" || (cell.kind === "text" && cell.value === "")) n += 1;
      }
    }
    return num(n);
  }),
  defineFormula(
    "COUNTIF",
    "counts",
    'COUNTIF(A2:A200, "sma")',
    "How many cells match a condition.",
    (call) => {
      const bad = needCount(call, 2);
      if (bad) return bad;
      const crit = call.value(1);
      if (isErr(crit)) return crit;
      const cells = call.cells(0);
      if (!isList(cells)) return cells;
      let n = 0;
      for (const cell of cells) {
        const hit = matchesCriterion(cell, crit);
        const stop = criterionError(hit);
        if (stop) return stop;
        if (hit) n += 1;
      }
      return num(n);
    },
  ),
  defineFormula(
    "COUNTIFS",
    "counts",
    'COUNTIFS(A2:A200, "sma", B2:B200, ">10")',
    "How many rows match every condition.",
    (call) => {
      if (call.count < 2 || call.count % 2 !== 0) return err("#VALUE!");
      const ranges: SheetFormulaScalar[][] = [];
      const crits: SheetFormulaScalar[] = [];
      for (let i = 0; i < call.count; i += 2) {
        const range = call.cells(i);
        if (!isList(range)) return range;
        const crit = call.value(i + 1);
        if (isErr(crit)) return crit;
        ranges.push(range);
        crits.push(crit);
      }
      const bad = parallel(ranges);
      if (bad) return bad;
      let n = 0;
      const rows = ranges[0]?.length ?? 0;
      for (let row = 0; row < rows; row += 1) {
        let ok = true;
        for (let c = 0; c < crits.length; c += 1) {
          const hit = matchesCriterion(ranges[c]![row]!, crits[c]!);
          const stop = criterionError(hit);
          if (stop) return stop;
          if (!hit) {
            ok = false;
            break;
          }
        }
        if (ok) n += 1;
      }
      return num(n);
    },
  ),
  defineFormula(
    "COUNTUNIQUE",
    "counts",
    "COUNTUNIQUE(A2:A200)",
    "How many different values appear, including one empty value if any cell is empty.",
    (call) => {
      if (needCount(call, 1, null)) return err("#VALUE!");
      const keys = new Set<string>();
      for (let i = 0; i < call.count; i += 1) {
        const cells = call.cells(i);
        if (!isList(cells)) return cells;
        for (const cell of cells) {
          if (isErr(cell)) return cell;
          keys.add(uniqueKey(cell));
        }
      }
      return num(keys.size);
    },
  ),
];
