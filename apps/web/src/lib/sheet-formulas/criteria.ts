import type { SheetFormulaScalar } from "@/lib/sheet-formulas/value";
import { err, isErr, parseNumeric } from "@/lib/sheet-formulas/value";

type CmpOp = "=" | "<>" | "<" | ">" | "<=" | ">=";

type Spec =
  | { op: CmpOp; kind: "num"; n: number }
  | { op: CmpOp; kind: "text"; s: string; wild: boolean }
  | { op: CmpOp; kind: "bool"; b: boolean }
  | { op: CmpOp; kind: "blank" };

function specOf(criterion: SheetFormulaScalar): Spec {
  if (criterion.kind === "number") return { op: "=", kind: "num", n: criterion.value };
  if (criterion.kind === "bool") return { op: "=", kind: "bool", b: criterion.value };
  if (criterion.kind === "blank") return { op: "=", kind: "blank" };
  const raw = criterion.kind === "text" ? criterion.value : "";
  const m = /^(<=|>=|<>|=|<|>)([\s\S]*)$/.exec(raw);
  const op = (m?.[1] || "=") as CmpOp;
  const rest = (m ? m[2] : raw) ?? "";
  if (rest === "") return { op, kind: "blank" };
  if (/^true$/i.test(rest)) return { op, kind: "bool", b: true };
  if (/^false$/i.test(rest)) return { op, kind: "bool", b: false };
  const n = parseNumeric(rest);
  if (n != null && !/[*?]/.test(rest)) return { op, kind: "num", n };
  return { op, kind: "text", s: rest, wild: /[*?]/.test(rest) };
}

export function wildcardBody(pattern: string): string {
  let body = "";
  for (let i = 0; i < pattern.length; i += 1) {
    const ch = pattern[i]!;
    if (ch === "~" && i + 1 < pattern.length) {
      const next = pattern[i + 1]!;
      if (next === "*" || next === "?" || next === "~") {
        body += next.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        i += 1;
        continue;
      }
    }
    if (ch === "*") body += ".*?";
    else if (ch === "?") body += ".";
    else body += ch.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }
  return body;
}

export function wildcardToRegExp(pattern: string, insensitive: boolean): RegExp {
  return new RegExp(`^(?:${wildcardBody(pattern)})$`, insensitive ? "i" : "");
}

function textEquals(cellText: string, spec: string, wild: boolean): boolean {
  if (!wild) return cellText.toLowerCase() === spec.toLowerCase();
  return wildcardToRegExp(spec, true).test(cellText);
}

function cellText(cell: SheetFormulaScalar): string {
  if (cell.kind === "text") return cell.value;
  if (cell.kind === "blank") return "";
  if (cell.kind === "bool") return cell.value ? "TRUE" : "FALSE";
  if (cell.kind === "number") return String(cell.value);
  return "";
}

function equal(cell: SheetFormulaScalar, spec: Spec): boolean {
  if (spec.kind === "blank") return cell.kind === "blank" || (cell.kind === "text" && cell.value === "");
  if (spec.kind === "bool") {
    if (cell.kind === "bool") return cell.value === spec.b;
    if (cell.kind === "text" && /^(true|false)$/i.test(cell.value)) {
      return /^true$/i.test(cell.value) === spec.b;
    }
    return false;
  }
  if (spec.kind === "num") {
    if (cell.kind === "number") return cell.value === spec.n;
    if (cell.kind === "text") {
      const n = parseNumeric(cell.value);
      return n != null && n === spec.n;
    }
    return false;
  }
  if (cell.kind === "blank") return spec.s === "";
  return textEquals(cellText(cell), spec.s, spec.wild);
}

function compareNum(cell: SheetFormulaScalar, spec: Spec): number | null {
  if (spec.kind === "num") {
    if (cell.kind === "number") return cell.value - spec.n;
    if (cell.kind === "text") {
      const n = parseNumeric(cell.value);
      if (n != null) return n - spec.n;
    }
    return null;
  }
  if (spec.kind === "text" && !spec.wild && cell.kind === "text") {
    const as = cell.value.toLowerCase();
    const bs = spec.s.toLowerCase();
    return as < bs ? -1 : as > bs ? 1 : 0;
  }
  return null;
}

/**
 * Criteria compare the cell's own value. A word does not become 0 here.
 * An error cell does not match. An error criterion is returned as that error.
 */
export function matchesCriterion(
  cell: SheetFormulaScalar,
  criterion: SheetFormulaScalar,
): boolean | SheetFormulaScalar {
  if (isErr(criterion)) return criterion;
  if (isErr(cell)) return false;
  const spec = specOf(criterion);
  if (spec.op === "=") return equal(cell, spec);
  if (spec.op === "<>") return !equal(cell, spec);
  const delta = compareNum(cell, spec);
  if (delta == null) return false;
  if (spec.op === "<") return delta < 0;
  if (spec.op === ">") return delta > 0;
  if (spec.op === "<=") return delta <= 0;
  return delta >= 0;
}

export function criterionError(
  hit: boolean | SheetFormulaScalar,
): SheetFormulaScalar | null {
  if (typeof hit === "boolean") return null;
  return isErr(hit) ? hit : err("#VALUE!");
}
