import { needCount } from "@/lib/sheet-formulas/read";
import { defineFormula, type FormulaCall } from "@/lib/sheet-formulas/types";
import {
  bool,
  err,
  isErr,
  isList,
  sameValue,
  type SheetFormulaScalar,
} from "@/lib/sheet-formulas/value";

function asBool(v: SheetFormulaScalar): boolean | SheetFormulaScalar {
  if (isErr(v)) return v;
  if (v.kind === "blank") return false;
  if (v.kind === "bool") return v.value;
  if (v.kind === "number") return v.value !== 0;
  return err("#VALUE!");
}

function eachBool(
  call: FormulaCall,
  onTrue: "stop" | "count",
): SheetFormulaScalar | { trues: number; seen: boolean } {
  let trues = 0;
  let seen = false;
  for (let i = 0; i < call.count; i += 1) {
    const cells = call.cells(i);
    if (!isList(cells)) return cells;
    for (const cell of cells) {
      if (cell.kind === "blank") continue;
      if (isErr(cell)) return cell;
      const flag = asBool(cell);
      if (typeof flag !== "boolean") return flag;
      seen = true;
      if (flag) {
        trues += 1;
        if (onTrue === "stop") return bool(true);
      } else if (onTrue === "count") {
        return bool(false);
      }
    }
  }
  return { trues, seen };
}

export const LOGIC_FORMULAS = [
  defineFormula(
    "IF",
    "logic",
    'IF(A2>10, "yes", "no")',
    "One condition, then a value when it is true and a value when it is false.",
    (call) => {
      const bad = needCount(call, 2, 3);
      if (bad) return bad;
      const flag = asBool(call.value(0));
      if (typeof flag !== "boolean") return flag;
      if (flag) return call.value(1);
      if (call.count === 3) return call.value(2);
      return bool(false);
    },
  ),
  defineFormula("AND", "logic", "AND(A2>10, B2<>\"\")", "True when every condition is true.", (call) => {
    if (needCount(call, 1, null)) return err("#VALUE!");
    const hit = eachBool(call, "count");
    if ("kind" in hit) return hit;
    if (!hit.seen) return err("#VALUE!");
    return bool(true);
  }),
  defineFormula("OR", "logic", "OR(A2=\"sma\", A2=\"eia\")", "True when any condition is true.", (call) => {
    if (needCount(call, 1, null)) return err("#VALUE!");
    const hit = eachBool(call, "stop");
    if ("kind" in hit) return hit;
    if (!hit.seen) return err("#VALUE!");
    return bool(false);
  }),
  defineFormula("NOT", "logic", "NOT(A2=\"\")", "The opposite of a condition.", (call) => {
    const bad = needCount(call, 1);
    if (bad) return bad;
    const flag = asBool(call.value(0));
    if (typeof flag !== "boolean") return flag;
    return bool(!flag);
  }),
  defineFormula("XOR", "logic", "XOR(A2>10, B2>10)", "True when an odd number of conditions are true.", (call) => {
    if (needCount(call, 1, null)) return err("#VALUE!");
    let trues = 0;
    let seen = false;
    for (let i = 0; i < call.count; i += 1) {
      const cells = call.cells(i);
      if (!isList(cells)) return cells;
      for (const cell of cells) {
        if (cell.kind === "blank") continue;
        if (isErr(cell)) return cell;
        const flag = asBool(cell);
        if (typeof flag !== "boolean") return flag;
        seen = true;
        if (flag) trues += 1;
      }
    }
    if (!seen) return err("#VALUE!");
    return bool(trues % 2 === 1);
  }),
  defineFormula(
    "IFS",
    "logic",
    'IFS(A2>10, "high", A2>0, "low")',
    "The value for the first condition that is true.",
    (call) => {
      if (call.count < 2 || call.count % 2 !== 0) return err("#VALUE!");
      for (let i = 0; i < call.count; i += 2) {
        const flag = asBool(call.value(i));
        if (typeof flag !== "boolean") return flag;
        if (flag) return call.value(i + 1);
      }
      return err("#N/A");
    },
  ),
  defineFormula(
    "SWITCH",
    "logic",
    'SWITCH(A2, "sma", "small", "other")',
    "Match a value against cases. The last argument is the default when the count is odd.",
    (call) => {
      if (call.count < 3) return err("#VALUE!");
      const expr = call.value(0);
      if (isErr(expr)) return expr;
      const rest = call.count - 1;
      const hasDefault = rest % 2 === 1;
      const pairs = hasDefault ? rest - 1 : rest;
      for (let i = 0; i < pairs; i += 2) {
        const item = call.value(1 + i);
        const same = sameValue(expr, item);
        if (typeof same !== "boolean") return same;
        if (same) return call.value(2 + i);
      }
      if (hasDefault) return call.value(call.count - 1);
      return err("#N/A");
    },
  ),
  defineFormula(
    "IFERROR",
    "logic",
    'IFERROR(A2/B2, "none")',
    "The first value, or the second when the first is an error. A missing second value is blank.",
    (call) => {
      const bad = needCount(call, 1, 2);
      if (bad) return bad;
      const value = call.value(0);
      if (!isErr(value)) return value;
      if (call.count === 2) return call.value(1);
      return { kind: "blank" };
    },
  ),
  defineFormula(
    "IFNA",
    "logic",
    'IFNA(MATCH(A2, B:B, 0), "missing")',
    "The first value, or the second when the first is #N/A.",
    (call) => {
      const bad = needCount(call, 2);
      if (bad) return bad;
      const value = call.value(0);
      if (isErr(value) && value.value === "#N/A") return call.value(1);
      return value;
    },
  ),
  defineFormula("TRUE", "logic", "TRUE()", "The value TRUE.", (call) => {
    const bad = needCount(call, 0);
    if (bad) return bad;
    return bool(true);
  }),
  defineFormula("FALSE", "logic", "FALSE()", "The value FALSE.", (call) => {
    const bad = needCount(call, 0);
    if (bad) return bad;
    return bool(false);
  }),
];
