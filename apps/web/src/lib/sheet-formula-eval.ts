import { sheetColumnLetter } from "@/lib/sheet-document";
import {
  SHEET_FORMULA_COLORS,
  parseSheetColumnLetter,
} from "@/lib/sheet-formulas";
import { sheetFormulaByName } from "@/lib/sheet-formulas/catalog";
import type { FormulaCall, FormulaRef } from "@/lib/sheet-formulas/types";
import {
  asMath as asNumber,
  err,
  errorCode,
  isErr,
  isList,
  num,
  parsePlainNumber,
} from "@/lib/sheet-formulas/value";

/**
 * Arithmetic for one cell. The cell stores the formula text.
 * Function behavior lives in `sheet-formulas/`. This file parses and
 * hands each call to that catalog.
 * A successful 3-argument LOOKUP / VLOOKUP / FIRST / AVERAGE / JOIN is
 * compiled to `sheet_lookup` before it gets here.
 */

export type {
  SheetFormulaErrorCode,
  SheetFormulaScalar,
} from "@/lib/sheet-formulas/value";
import type {
  SheetFormulaErrorCode,
  SheetFormulaScalar,
} from "@/lib/sheet-formulas/value";

export type SheetFormulaGrid = {
  key: string;
  name: string;
  /** Rows are not loaded. Every ref into this sheet is #REF!. */
  unavailable?: boolean;
  /** Row 1 is index 0 (header included when the sheet shows one). */
  rowIds: string[];
  /** Column A is index 0. */
  colIds: string[];
  /**
   * Dataset size. Indexes past this are the empty pad, not data.
   * A reference past these counts is #REF!. Omitted means the whole grid.
   */
  dataRows?: number;
  dataCols?: number;
  formulaAt: (rowId: string, colId: string) => string | null;
  valueAt: (rowId: string, colId: string) => string | number | boolean | null;
};

export type SheetFormulaEngine = {
  /** Null when this cell is not an arithmetic formula. */
  scalarAt: (rowId: string, colId: string) => SheetFormulaScalar | null;
};

type Endpoint = {
  col: number;
  row: number | null;
  absCol: boolean;
  absRow: boolean;
};

type ParsedRef = {
  sheet: string | null;
  a: Endpoint;
  b: Endpoint | null;
};

type Ast =
  | { k: "num"; n: number }
  | { k: "str"; s: string }
  | { k: "bool"; b: boolean }
  | { k: "err"; e: SheetFormulaErrorCode }
  | { k: "ref"; ref: ParsedRef }
  | { k: "un"; op: "-"; v: Ast }
  | { k: "bin"; op: string; l: Ast; r: Ast }
  | { k: "call"; name: string; args: Ast[] };

type Tok =
  | { k: "num"; n: number }
  | { k: "str"; s: string }
  | { k: "id"; name: string }
  | { k: "ref"; ref: ParsedRef }
  | { k: "err"; e: SheetFormulaErrorCode }
  | { k: "op"; op: string }
  | { k: "lp" }
  | { k: "rp" }
  | { k: "comma" }
  | { k: "bad" }
  | { k: "eof" };

export type SheetFormulaEvalEnv = {
  cell: (sheet: string | null, col: number, row: number) => SheetFormulaScalar;
  /** Negative when the sheet is missing or its rows are not loaded. */
  rowCount: (sheet: string | null) => number;
  colCount: (sheet: string | null) => number;
  /** The cell being calculated. Nested reads save and restore it. */
  here: { col: number; row: number } | null;
  hasFormula: (sheet: string | null, col: number, row: number) => boolean;
};

const ERROR_LITERAL =
  /^#(REF!|NUM!|N\/A|VALUE!|DIV\/0!|NAME\?)/i;

const CELL_RE = /^(\$)?([A-Za-z]+)(\$)?(\d+)?/;


function readEndpoint(
  src: string,
  i: number,
): { ep: Endpoint; end: number } | null {
  const m = CELL_RE.exec(src.slice(i));
  if (!m || !m[2]) return null;
  const col = parseSheetColumnLetter(m[2]);
  if (col == null) return null;
  const row = m[4] ? Number(m[4]) : null;
  if (row != null && (!Number.isInteger(row) || row < 1)) return null;
  if (m[3] && row == null) return null;
  return {
    ep: {
      col,
      row,
      absCol: Boolean(m[1]),
      absRow: Boolean(m[3]),
    },
    end: i + m[0].length,
  };
}

function readSheetPrefix(
  src: string,
  i: number,
): { name: string; end: number } | null {
  if (src[i] === "'") {
    let j = i + 1;
    let name = "";
    while (j < src.length) {
      if (src[j] === "'" && src[j + 1] === "'") {
        name += "'";
        j += 2;
        continue;
      }
      if (src[j] === "'") {
        if (src[j + 1] !== "!") return null;
        return { name, end: j + 2 };
      }
      name += src[j] || "";
      j += 1;
    }
    return null;
  }
  const m = /^([A-Za-z_][A-Za-z0-9_.]*)!/.exec(src.slice(i));
  if (!m) return null;
  if (!readEndpoint(src, i + m[0].length)) return null;
  return { name: m[1]!, end: i + m[0].length };
}

function readRefAt(
  src: string,
  i: number,
): { ref: ParsedRef; end: number } | null {
  const prefix = readSheetPrefix(src, i);
  const j = prefix ? prefix.end : i;
  const start = readEndpoint(src, j);
  if (!start) return null;
  let b: Endpoint | null = null;
  let end = start.end;
  if (src[end] === ":") {
    const second = readEndpoint(src, end + 1);
    if (!second) return null;
    b = second.ep;
    end = second.end;
  } else if (start.ep.row == null) {
    return null;
  }
  return {
    ref: { sheet: prefix ? prefix.name : null, a: start.ep, b },
    end,
  };
}

/** `LOG10(` is a function. `LOG10` alone is still a cell. */
function refIsFunctionName(
  src: string,
  hit: { ref: ParsedRef; end: number },
): boolean {
  return src[hit.end] === "(" && !hit.ref.b && hit.ref.sheet == null;
}

function scanRefs(
  src: string,
): Array<{ ref: ParsedRef; from: number; to: number }> {
  const out: Array<{ ref: ParsedRef; from: number; to: number }> = [];
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (ch === '"') {
      i += 1;
      while (i < src.length) {
        if (src[i] === '"') {
          if (src[i + 1] === '"') {
            i += 2;
            continue;
          }
          i += 1;
          break;
        }
        i += 1;
      }
      continue;
    }
    const prev = i > 0 ? src[i - 1] : "";
    if (prev && /[A-Za-z0-9_]/.test(prev)) {
      i += 1;
      continue;
    }
    const hit = readRefAt(src, i);
    if (hit && hit.end > i && !refIsFunctionName(src, hit)) {
      out.push({ ref: hit.ref, from: i, to: hit.end });
      i = hit.end;
      continue;
    }
    i += 1;
  }
  return out;
}

function formatEp(ep: Endpoint): string {
  const col = sheetColumnLetter(ep.col);
  const absC = ep.absCol ? "$" : "";
  if (ep.row == null) return `${absC}${col}`;
  const absR = ep.absRow ? "$" : "";
  return `${absC}${col}${absR}${ep.row}`;
}

function shiftEp(ep: Endpoint, dCol: number, dRow: number): Endpoint | null {
  const col = ep.absCol ? ep.col : ep.col + dCol;
  if (col < 0) return null;
  if (ep.row == null) return { ...ep, col };
  const row = ep.absRow ? ep.row : ep.row + dRow;
  if (row < 1) return null;
  return { ...ep, col, row };
}

function formatRef(ref: ParsedRef): string {
  const sheet =
    ref.sheet != null ? `'${ref.sheet.replace(/'/g, "''")}'!` : "";
  const a = formatEp(ref.a);
  if (!ref.b) return `${sheet}${a}`;
  return `${sheet}${a}:${formatEp(ref.b)}`;
}

/** Move relative A1 refs. `$` locks stay. A ref that leaves the sheet becomes `#REF!`. */
export function shiftSheetFormula(
  formula: string,
  dCol: number,
  dRow: number,
): string {
  if (!dCol && !dRow) return formula;
  const refs = scanRefs(formula);
  if (!refs.length) return formula;
  let out = "";
  let cursor = 0;
  for (const hit of refs) {
    out += formula.slice(cursor, hit.from);
    const a = shiftEp(hit.ref.a, dCol, dRow);
    const b = hit.ref.b ? shiftEp(hit.ref.b, dCol, dRow) : null;
    if (!a || (hit.ref.b && !b)) out += "#REF!";
    else out += formatRef({ sheet: hit.ref.sheet, a, b });
    cursor = hit.to;
  }
  out += formula.slice(cursor);
  return out;
}

/**
 * One unmatched `(` at the end of a simple formula gets its `)`.
 * `=SUM(A1:A10` becomes `=SUM(A1:A10)`. Two or more open parens are left alone.
 */
export function closeSheetFormulaParen(formula: string): string {
  const trimmed = formula.trimEnd();
  if (!trimmed.startsWith("=")) return formula;
  let depth = 0;
  let inString = false;
  for (let i = 0; i < trimmed.length; i += 1) {
    const ch = trimmed[i];
    if (inString) {
      if (ch === '"') {
        if (trimmed[i + 1] === '"') {
          i += 1;
          continue;
        }
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === "(") depth += 1;
    else if (ch === ")") depth -= 1;
    if (depth < 0) return formula;
  }
  if (depth !== 1) return formula;
  return `${trimmed})`;
}

/** `=` or `=SUM(` is waiting for a cell. `=SUM` is still the function name. */
export function formulaReadyForPoint(formula: string): boolean {
  const t = formula.trimEnd();
  if (!t.startsWith("=")) return false;
  const body = t.slice(1).trim();
  if (/^[A-Za-z]*$/.test(body)) return body.length === 0;
  return /[=(,+\-*/^<>&]$/.test(t);
}

/** Insert `A1` or `A1:B4`. `replace` swaps the reference at the end. */
export function insertFormulaRange(
  formula: string,
  refText: string,
  replace: boolean,
): string {
  const trimmed = formula.trimEnd();
  if (replace) {
    const refs = scanRefs(trimmed);
    const last = refs[refs.length - 1];
    if (last && last.to === trimmed.length) {
      return trimmed.slice(0, last.from) + refText;
    }
  }
  return trimmed + refText;
}

export function sheetFormulaColorRuns(
  formula: string,
): Array<{ text: string; color: string | null }> {
  const refs = scanRefs(formula);
  if (!refs.length) return [{ text: formula, color: null }];
  const out: Array<{ text: string; color: string | null }> = [];
  let cursor = 0;
  refs.forEach((hit, i) => {
    if (hit.from > cursor) {
      out.push({ text: formula.slice(cursor, hit.from), color: null });
    }
    out.push({
      text: formula.slice(hit.from, hit.to),
      color: SHEET_FORMULA_COLORS[i % SHEET_FORMULA_COLORS.length]!,
    });
    cursor = hit.to;
  });
  if (cursor < formula.length) {
    out.push({ text: formula.slice(cursor), color: null });
  }
  return out.flatMap((run, index) => {
    if (run.color || index !== 0) return [run];
    const lead = run.text.match(/^(=)([A-Za-z]*)([\s\S]*)$/);
    if (!lead) return [run];
    const tint = "#1e3a8a";
    const parts: Array<{ text: string; color: string | null }> = [];
    if (lead[1]) parts.push({ text: lead[1], color: tint });
    if (lead[2]) parts.push({ text: lead[2], color: tint });
    if (lead[3]) parts.push({ text: lead[3], color: null });
    return parts.length ? parts : [run];
  });
}

function sameSheet(refSheet: string | null, activeName: string | null): boolean {
  if (!refSheet) return true;
  if (!activeName) return false;
  return refSheet.trim().toLowerCase() === activeName.trim().toLowerCase();
}

function indexSpan(
  start: number | null,
  end: number | null,
  count: number,
): { lo: number; hi: number } | null {
  if (count < 1) return null;
  const a = start == null ? 0 : start;
  const b = end == null ? count - 1 : end;
  let lo = Math.min(a, b);
  let hi = Math.max(a, b);
  if (hi < 0 || lo >= count) return null;
  lo = Math.max(0, lo);
  hi = Math.min(count - 1, hi);
  return { lo, hi };
}

export type SheetFormulaOutlineRect = {
  rLo: number;
  rHi: number;
  cLo: number;
  cHi: number;
  color: string;
};

/** One rectangle per reference, in mention order. A range is one block, not a cell. */
export function sheetFormulaOutlineRects(
  formula: string,
  rowIds: string[],
  colIds: string[],
  activeSheetName: string | null,
): SheetFormulaOutlineRect[] {
  const refs = scanRefs(formula);
  const out: SheetFormulaOutlineRect[] = [];
  refs.forEach((hit, i) => {
    if (!sameSheet(hit.ref.sheet, activeSheetName)) return;
    const rows = indexSpan(
      hit.ref.a.row == null ? null : hit.ref.a.row - 1,
      hit.ref.b
        ? hit.ref.b.row == null
          ? null
          : hit.ref.b.row - 1
        : hit.ref.a.row == null
          ? null
          : hit.ref.a.row - 1,
      rowIds.length,
    );
    const cols = indexSpan(
      hit.ref.a.col,
      hit.ref.b ? hit.ref.b.col : hit.ref.a.col,
      colIds.length,
    );
    if (!rows || !cols) return;
    out.push({
      rLo: rows.lo,
      rHi: rows.hi,
      cLo: cols.lo,
      cHi: cols.hi,
      color: SHEET_FORMULA_COLORS[i % SHEET_FORMULA_COLORS.length]!,
    });
  });
  return out;
}

/** Cells on this sheet a formula mentions, in reference order. Ranges share one color. */
export function sheetFormulaOutlinedCells(
  formula: string,
  rowIds: string[],
  colIds: string[],
  activeSheetName: string | null,
): Array<{ rowId: string; fieldId: string; color: string }> {
  const refs = scanRefs(formula);
  const seen = new Set<string>();
  const out: Array<{ rowId: string; fieldId: string; color: string }> = [];
  refs.forEach((hit, i) => {
    if (!sameSheet(hit.ref.sheet, activeSheetName)) return;
    const color = SHEET_FORMULA_COLORS[i % SHEET_FORMULA_COLORS.length]!;
    const rows = indexSpan(
      hit.ref.a.row == null ? null : hit.ref.a.row - 1,
      hit.ref.b
        ? hit.ref.b.row == null
          ? null
          : hit.ref.b.row - 1
        : hit.ref.a.row == null
          ? null
          : hit.ref.a.row - 1,
      rowIds.length,
    );
    const cols = indexSpan(
      hit.ref.a.col,
      hit.ref.b ? hit.ref.b.col : hit.ref.a.col,
      colIds.length,
    );
    if (!rows || !cols) return;
    for (let r = rows.lo; r <= rows.hi; r += 1) {
      for (let c = cols.lo; c <= cols.hi; c += 1) {
        const rowId = rowIds[r];
        const fieldId = colIds[c];
        if (!rowId || !fieldId) continue;
        const key = `${rowId}\0${fieldId}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({ rowId, fieldId, color });
      }
    }
  });
  return out;
}

function lex(src: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  const n = src.length;
  while (i < n) {
    const ch = src[i]!;
    if (ch === " " || ch === "\t" || ch === "\n" || ch === "\r") {
      i += 1;
      continue;
    }
    if (ch === '"') {
      let j = i + 1;
      let s = "";
      let closed = false;
      while (j < n) {
        if (src[j] === '"') {
          if (src[j + 1] === '"') {
            s += '"';
            j += 2;
            continue;
          }
          closed = true;
          j += 1;
          break;
        }
        s += src[j];
        j += 1;
      }
      if (!closed) {
        out.push({ k: "bad" });
        break;
      }
      out.push({ k: "str", s });
      i = j;
      continue;
    }
    const errM = ERROR_LITERAL.exec(src.slice(i));
    if (errM) {
      const code = errorCode(errM[0]);
      out.push({ k: "err", e: code || "#VALUE!" });
      i += errM[0].length;
      continue;
    }
    const ref = readRefAt(src, i);
    if (ref && !refIsFunctionName(src, ref)) {
      out.push({ k: "ref", ref: ref.ref });
      i = ref.end;
      continue;
    }
    const numM = /^(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/.exec(src.slice(i));
    if (numM && (ch === "." || (ch >= "0" && ch <= "9"))) {
      out.push({ k: "num", n: Number(numM[0]) });
      i += numM[0].length;
      continue;
    }
    const idM = /^[A-Za-z_][A-Za-z0-9_]*/.exec(src.slice(i));
    if (idM) {
      out.push({ k: "id", name: idM[0].toUpperCase() });
      i += idM[0].length;
      continue;
    }
    const two = src.slice(i, i + 2);
    if (two === "<=" || two === ">=" || two === "<>") {
      out.push({ k: "op", op: two });
      i += 2;
      continue;
    }
    if ("+-*/^=<>".includes(ch)) {
      out.push({ k: "op", op: ch });
      i += 1;
      continue;
    }
    if (ch === "(") {
      out.push({ k: "lp" });
      i += 1;
      continue;
    }
    if (ch === ")") {
      out.push({ k: "rp" });
      i += 1;
      continue;
    }
    if (ch === ",") {
      out.push({ k: "comma" });
      i += 1;
      continue;
    }
    out.push({ k: "bad" });
    i += 1;
  }
  out.push({ k: "eof" });
  return out;
}

function parseFormula(src: string): Ast {
  const body = src.trim().replace(/^=/, "");
  const toks = lex(body);
  let i = 0;
  const peek = () => toks[i] || { k: "eof" as const };
  const eat = () => {
    const t = peek();
    i += 1;
    return t;
  };
  const bad = (): Ast => ({ k: "err", e: "#VALUE!" });

  function parseComparison(): Ast {
    let left = parseAdd();
    for (;;) {
      const t = peek();
      if (t.k === "op" && "<=>".includes(t.op[0] || "") && t.op !== "=") {
        // handled below
      }
      if (
        t.k !== "op" ||
        (t.op !== "=" &&
          t.op !== "<>" &&
          t.op !== "<" &&
          t.op !== ">" &&
          t.op !== "<=" &&
          t.op !== ">=")
      ) {
        break;
      }
      eat();
      const right = parseAdd();
      left = { k: "bin", op: t.op, l: left, r: right };
    }
    return left;
  }

  function parseAdd(): Ast {
    let left = parseMul();
    for (;;) {
      const t = peek();
      if (t.k !== "op" || (t.op !== "+" && t.op !== "-")) break;
      eat();
      const right = parseMul();
      left = { k: "bin", op: t.op, l: left, r: right };
    }
    return left;
  }

  function parseMul(): Ast {
    let left = parsePow();
    for (;;) {
      const t = peek();
      if (t.k !== "op" || (t.op !== "*" && t.op !== "/")) break;
      eat();
      const right = parsePow();
      left = { k: "bin", op: t.op, l: left, r: right };
    }
    return left;
  }

  function parsePow(): Ast {
    const left = parseUnary();
    const t = peek();
    if (t.k === "op" && t.op === "^") {
      eat();
      const right = parsePow();
      return { k: "bin", op: "^", l: left, r: right };
    }
    return left;
  }

  function parseUnary(): Ast {
    const t = peek();
    if (t.k === "op" && t.op === "+") {
      eat();
      return parseUnary();
    }
    if (t.k === "op" && t.op === "-") {
      eat();
      return { k: "un", op: "-", v: parseUnary() };
    }
    return parsePrimary();
  }

  function parsePrimary(): Ast {
    const t = eat();
    if (t.k === "num") return { k: "num", n: t.n };
    if (t.k === "str") return { k: "str", s: t.s };
    if (t.k === "err") return { k: "err", e: t.e };
    if (t.k === "ref") return { k: "ref", ref: t.ref };
    if (t.k === "lp") {
      if (peek().k === "rp") return bad();
      const inner = parseComparison();
      if (eat().k !== "rp") return bad();
      return inner;
    }
    if (t.k === "id") {
      if ((t.name === "TRUE" || t.name === "FALSE") && peek().k !== "lp") {
        return { k: "bool", b: t.name === "TRUE" };
      }
      if (peek().k !== "lp") return { k: "err", e: "#NAME?" };
      eat();
      const args: Ast[] = [];
      if (peek().k !== "rp") {
        for (;;) {
          args.push(parseComparison());
          if (peek().k === "comma") {
            eat();
            continue;
          }
          break;
        }
      }
      if (eat().k !== "rp") return bad();
      return { k: "call", name: t.name, args };
    }
    return bad();
  }

  if (peek().k === "eof") return bad();
  const ast = parseComparison();
  if (peek().k !== "eof") return bad();
  return ast;
}

type CmpAtom =
  | { kind: "number"; n: number }
  | { kind: "text"; s: string }
  | { kind: "error"; value: SheetFormulaErrorCode };

function cmpAtom(self: SheetFormulaScalar, other: SheetFormulaScalar): CmpAtom {
  if (isErr(self)) return self;
  if (self.kind === "number") return { kind: "number", n: self.value };
  if (self.kind === "bool") return { kind: "number", n: self.value ? 1 : 0 };
  if (self.kind === "blank") {
    if (other.kind === "text") return { kind: "text", s: "" };
    return { kind: "number", n: 0 };
  }
  if (self.kind === "text") {
    if (other.kind === "text" || other.kind === "blank") {
      return { kind: "text", s: self.value };
    }
    const n = parsePlainNumber(self.value);
    if (n != null) return { kind: "number", n };
    return { kind: "error", value: "#VALUE!" };
  }
  return { kind: "error", value: "#VALUE!" };
}

function compare(
  left: SheetFormulaScalar,
  right: SheetFormulaScalar,
  op: string,
): SheetFormulaScalar {
  if (isErr(left)) return left;
  if (isErr(right)) return right;
  const a = cmpAtom(left, right);
  const b = cmpAtom(right, left);
  if (a.kind === "error") return a;
  if (b.kind === "error") return b;
  let n = 0;
  if (a.kind === "number" && b.kind === "number") n = a.n - b.n;
  else if (a.kind === "text" && b.kind === "text") {
    const as = a.s.toLowerCase();
    const bs = b.s.toLowerCase();
    n = as < bs ? -1 : as > bs ? 1 : 0;
  } else return err("#VALUE!");
  const ok =
    op === "="
      ? n === 0
      : op === "<>"
        ? n !== 0
        : op === "<"
          ? n < 0
          : op === ">"
            ? n > 0
            : op === "<="
              ? n <= 0
              : n >= 0;
  return { kind: "bool", value: ok };
}

export function evaluateSheetFormula(
  formula: string,
  env: SheetFormulaEvalEnv,
): SheetFormulaScalar {
  try {
    const ast = parseFormula(closeSheetFormulaParen(formula));
    return evalAst(ast, env);
  } catch {
    return err("#VALUE!");
  }
}

function evalAst(ast: Ast, env: SheetFormulaEvalEnv): SheetFormulaScalar {
  switch (ast.k) {
    case "num":
      return num(ast.n);
    case "str":
      return { kind: "text", value: ast.s };
    case "bool":
      return { kind: "bool", value: ast.b };
    case "err":
      return err(ast.e);
    case "ref":
      return evalRef(ast.ref, env);
    case "un": {
      const v = evalAst(ast.v, env);
      const n = asNumber(v);
      if (typeof n !== "number") return n;
      return num(-n);
    }
    case "bin":
      return evalBin(ast.op, ast.l, ast.r, env);
    case "call":
      return evalCall(ast.name, ast.args, env);
    default:
      return err("#VALUE!");
  }
}

function evalRef(ref: ParsedRef, env: SheetFormulaEvalEnv): SheetFormulaScalar {
  if (ref.b) return err("#VALUE!");
  if (ref.a.row == null) return err("#VALUE!");
  return env.cell(ref.sheet, ref.a.col, ref.a.row);
}

function evalBin(
  op: string,
  l: Ast,
  r: Ast,
  env: SheetFormulaEvalEnv,
): SheetFormulaScalar {
  if (op === "=" || op === "<>" || op === "<" || op === ">" || op === "<=" || op === ">=") {
    return compare(evalAst(l, env), evalAst(r, env), op);
  }
  const left = asNumber(evalAst(l, env));
  if (typeof left !== "number") return left;
  const right = asNumber(evalAst(r, env));
  if (typeof right !== "number") return right;
  if (op === "+") return num(left + right);
  if (op === "-") return num(left - right);
  if (op === "*") return num(left * right);
  if (op === "/") {
    if (right === 0) return err("#DIV/0!");
    return num(left / right);
  }
  if (op === "^") {
    if (left === 0 && right === 0) return err("#NUM!");
    return num(left ** right);
  }
  return err("#VALUE!");
}

type RangeBounds = {
  sheet: string | null;
  rLo: number;
  rHi: number;
  cLo: number;
  cHi: number;
};

function rangeBounds(
  ref: ParsedRef,
  env: SheetFormulaEvalEnv,
): RangeBounds | SheetFormulaScalar {
  const rows = env.rowCount(ref.sheet);
  const cols = env.colCount(ref.sheet);
  if (rows < 0 || cols < 0) return err("#REF!");
  const r1 = ref.a.row == null ? 1 : ref.a.row;
  const r2 = ref.b ? (ref.b.row == null ? rows : ref.b.row) : r1;
  const c1 = ref.a.col;
  const c2 = ref.b ? ref.b.col : c1;
  const rowPast = (row: number | null) => row != null && (row < 1 || row > rows);
  const colPast = (col: number) => col < 0 || col >= cols;
  if (
    rowPast(ref.a.row) ||
    rowPast(ref.b?.row ?? null) ||
    colPast(ref.a.col) ||
    (ref.b != null && colPast(ref.b.col))
  ) {
    return err("#REF!");
  }
  if (rows === 0 || cols === 0) {
    return { sheet: ref.sheet, rLo: 1, rHi: 0, cLo: 0, cHi: -1 };
  }
  const rLo = Math.min(r1, r2);
  const rHi = Math.max(r1, r2);
  const cLo = Math.min(c1, c2);
  const cHi = Math.max(c1, c2);
  return { sheet: ref.sheet, rLo, rHi, cLo, cHi };
}

function refBounds(
  ref: ParsedRef,
  env: SheetFormulaEvalEnv,
): RangeBounds | SheetFormulaScalar {
  return rangeBounds(ref.b ? ref : { ...ref, b: ref.a }, env);
}

function gridFrom(
  ast: Ast,
  env: SheetFormulaEvalEnv,
): SheetFormulaScalar[][] | SheetFormulaScalar {
  if (ast.k === "ref") {
    const bounds = refBounds(ast.ref, env);
    if ("kind" in bounds) return bounds;
    const rows: SheetFormulaScalar[][] = [];
    for (let r = bounds.rLo; r <= bounds.rHi; r += 1) {
      const row: SheetFormulaScalar[] = [];
      for (let c = bounds.cLo; c <= bounds.cHi; c += 1) {
        row.push(env.cell(bounds.sheet, c, r));
      }
      rows.push(row);
    }
    return rows;
  }
  return [[evalAst(ast, env)]];
}

function makeCall(args: Ast[], env: SheetFormulaEvalEnv): FormulaCall {
  return {
    count: args.length,
    value(index) {
      const ast = args[index];
      if (!ast) return err("#VALUE!");
      return evalAst(ast, env);
    },
    cells(index) {
      const ast = args[index];
      if (!ast) return err("#VALUE!");
      const grid = gridFrom(ast, env);
      if (!isList(grid)) return grid;
      return grid.flat();
    },
    grid(index) {
      const ast = args[index];
      if (!ast) return err("#VALUE!");
      return gridFrom(ast, env);
    },
    ref(index): FormulaRef | SheetFormulaScalar | null {
      const ast = args[index];
      if (!ast || ast.k !== "ref") return null;
      const bounds = refBounds(ast.ref, env);
      if ("kind" in bounds) return bounds;
      const rows = bounds.rHi >= bounds.rLo ? bounds.rHi - bounds.rLo + 1 : 0;
      const cols = bounds.cHi >= bounds.cLo ? bounds.cHi - bounds.cLo + 1 : 0;
      return {
        sheet: bounds.sheet,
        rLo: bounds.rLo,
        rHi: bounds.rHi,
        cLo: bounds.cLo,
        cHi: bounds.cHi,
        rows,
        cols,
      };
    },
    get here() {
      return env.here;
    },
    isFormula(col, row, sheet) {
      return env.hasFormula(sheet ?? null, col, row);
    },
  };
}

function evalCall(
  name: string,
  args: Ast[],
  env: SheetFormulaEvalEnv,
): SheetFormulaScalar {
  const def = sheetFormulaByName(name);
  if (!def) return err("#NAME?");
  return def.eval(makeCall(args, env));
}

function coerceStored(
  raw: string | number | boolean | null | undefined,
): SheetFormulaScalar {
  if (raw == null) return { kind: "blank" };
  if (typeof raw === "number") {
    return Number.isFinite(raw) ? { kind: "number", value: raw } : err("#VALUE!");
  }
  if (typeof raw === "boolean") return { kind: "bool", value: raw };
  const trimmed = raw.trim();
  if (!trimmed) return { kind: "blank" };
  const code = errorCode(trimmed);
  if (code) return err(code);
  if (/^true$/i.test(trimmed)) return { kind: "bool", value: true };
  if (/^false$/i.test(trimmed)) return { kind: "bool", value: false };
  const n = parsePlainNumber(trimmed);
  if (n != null) return { kind: "number", value: n };
  return { kind: "text", value: raw };
}

const CHAIN_CAP = 256;

export function createSheetFormulaEngine(opts: {
  activeKey: string;
  grids: SheetFormulaGrid[];
}): SheetFormulaEngine {
  const grids = opts.grids;
  const active =
    grids.find((g) => g.key === opts.activeKey) || grids[0] || null;
  const cache = new Map<string, SheetFormulaScalar>();
  const stack = new Set<string>();

  function gridFor(sheetName: string | null): SheetFormulaGrid | "missing" {
    if (!active) return "missing";
    if (!sheetName) return active;
    const want = sheetName.trim().toLowerCase();
    if (want === active.name.trim().toLowerCase()) return active;
    const found = grids.find((g) => g.name.trim().toLowerCase() === want);
    return found || "missing";
  }

  const env: SheetFormulaEvalEnv = {
    cell: (sheet, col, row) => readCell(sheet, col, row),
    rowCount: (sheet) => {
      const g = gridFor(sheet);
      if (g === "missing" || g.unavailable) return -1;
      return g.dataRows ?? g.rowIds.length;
    },
    colCount: (sheet) => {
      const g = gridFor(sheet);
      if (g === "missing" || g.unavailable) return -1;
      return g.dataCols ?? g.colIds.length;
    },
    here: null,
    hasFormula(sheet, col, row) {
      const g = gridFor(sheet);
      if (g === "missing" || g.unavailable) return false;
      if (row < 1 || col < 0 || row > g.rowIds.length || col >= g.colIds.length) {
        return false;
      }
      return Boolean(g.formulaAt(g.rowIds[row - 1]!, g.colIds[col]!));
    },
  };

  function readCell(
    sheetName: string | null,
    col: number,
    row: number,
    entry = false,
  ): SheetFormulaScalar {
    const g = gridFor(sheetName);
    if (g === "missing" || g.unavailable) return err("#REF!");
    if (row < 1 || col < 0) return err("#REF!");
    const rowLimit = entry ? g.rowIds.length : (g.dataRows ?? g.rowIds.length);
    const colLimit = entry ? g.colIds.length : (g.dataCols ?? g.colIds.length);
    if (row > rowLimit || col >= colLimit) return err("#REF!");
    if (row > g.rowIds.length || col >= g.colIds.length) return err("#REF!");
    const rowId = g.rowIds[row - 1]!;
    const colId = g.colIds[col]!;
    const id = `${g.key}\0${rowId}\0${colId}`;
    const hit = cache.get(id);
    if (hit) return hit;
    if (stack.has(id) || stack.size > CHAIN_CAP) return err("#REF!");
    const formula = g.formulaAt(rowId, colId);
    if (formula) {
      const prev = env.here;
      env.here = { col, row };
      stack.add(id);
      let result = evaluateSheetFormula(formula, env);
      stack.delete(id);
      env.here = prev;
      if (result.kind === "blank") result = { kind: "number", value: 0 };
      cache.set(id, result);
      return result;
    }
    const stored = coerceStored(g.valueAt(rowId, colId));
    cache.set(id, stored);
    return stored;
  }

  return {
    scalarAt(rowId, colId) {
      if (!active) return null;
      const formula = active.formulaAt(rowId, colId);
      if (!formula) return null;
      const row = active.rowIds.indexOf(rowId);
      const col = active.colIds.indexOf(colId);
      if (row < 0 || col < 0) return err("#REF!");
      return readCell(null, col, row + 1, true);
    },
  };
}
