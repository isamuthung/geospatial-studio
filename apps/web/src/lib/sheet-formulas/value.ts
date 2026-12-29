/**
 * Shared formula values.
 * Math uses `asMath` (other text and blanks are 0). Positions, formats, and
 * criteria use `asStrict` (other text is `#VALUE!`). Change coercion here.
 */

export type SheetFormulaErrorCode =
  | "#NAME?"
  | "#VALUE!"
  | "#DIV/0!"
  | "#REF!"
  | "#N/A"
  | "#NUM!";

export type SheetFormulaScalar =
  | { kind: "number"; value: number }
  | { kind: "text"; value: string }
  | { kind: "bool"; value: boolean }
  | { kind: "blank" }
  | { kind: "error"; value: SheetFormulaErrorCode };

export function err(code: SheetFormulaErrorCode): SheetFormulaScalar {
  return { kind: "error", value: code };
}

export function isErr(
  v: SheetFormulaScalar,
): v is { kind: "error"; value: SheetFormulaErrorCode } {
  return v.kind === "error";
}

/** A calculated list, rather than an error scalar. */
export function isList<T>(v: T[] | SheetFormulaScalar): v is T[] {
  return Array.isArray(v);
}

export function blank(): SheetFormulaScalar {
  return { kind: "blank" };
}

export function bool(value: boolean): SheetFormulaScalar {
  return { kind: "bool", value };
}

export function text(value: string): SheetFormulaScalar {
  return { kind: "text", value };
}

export function num(n: number): SheetFormulaScalar {
  if (!Number.isFinite(n)) return err("#NUM!");
  return { kind: "number", value: n };
}

export function errorCode(raw: string): SheetFormulaErrorCode | null {
  const t = raw.trim().toUpperCase();
  if (t === "#NAME?") return "#NAME?";
  if (t === "#VALUE!") return "#VALUE!";
  if (t === "#DIV/0!") return "#DIV/0!";
  if (t === "#REF!") return "#REF!";
  if (t === "#N/A") return "#N/A";
  if (t === "#NUM!") return "#NUM!";
  return null;
}

/** A plain number, with commas allowed. `$` and `%` stay text. */
export function parsePlainNumber(raw: string): number | null {
  const t = raw.trim().replace(/,/g, "");
  if (!t || !/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(t)) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

export function parseNumeric(raw: string): number | null {
  const t = raw.trim().replace(/[$,]/g, "");
  if (!t) return null;
  let body = t;
  let percent = false;
  if (body.endsWith("%")) {
    percent = true;
    body = body.slice(0, -1).trim();
  }
  if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(body)) return null;
  const n = Number(body);
  if (!Number.isFinite(n)) return null;
  return percent ? n / 100 : n;
}

/** Numbers pass through. Numeric text parses. Other text and blanks are 0. */
export function asMath(
  v: SheetFormulaScalar,
): number | SheetFormulaScalar {
  if (isErr(v)) return v;
  if (v.kind === "number") return v.value;
  if (v.kind === "bool") return v.value ? 1 : 0;
  if (v.kind === "text") {
    const n = parseNumeric(v.value);
    if (n != null) return n;
  }
  return 0;
}

/** Like `asMath`, except non-numeric text is `#VALUE!`. */
export function asStrict(
  v: SheetFormulaScalar,
): number | SheetFormulaScalar {
  if (isErr(v)) return v;
  if (v.kind === "blank") return 0;
  if (v.kind === "number") return v.value;
  if (v.kind === "bool") return v.value ? 1 : 0;
  if (v.kind === "text") {
    const n = parseNumeric(v.value);
    if (n != null) return n;
  }
  return err("#VALUE!");
}

export function asInt(
  v: SheetFormulaScalar,
): number | SheetFormulaScalar {
  const n = asStrict(v);
  if (typeof n !== "number") return n;
  return Math.trunc(n);
}

export function numberText(n: number): string {
  if (Object.is(n, -0)) return "0";
  if (Number.isInteger(n)) return String(n);
  const rounded = Math.round(n * 1e10) / 1e10;
  return String(rounded);
}

export function scalarText(v: SheetFormulaScalar): string | SheetFormulaScalar {
  if (isErr(v)) return v;
  if (v.kind === "blank") return "";
  if (v.kind === "bool") return v.value ? "TRUE" : "FALSE";
  if (v.kind === "number") return numberText(v.value);
  return v.value;
}

function numericOf(v: SheetFormulaScalar): number | null {
  if (v.kind === "number") return v.value;
  if (v.kind === "text") return parseNumeric(v.value);
  return null;
}

/** Case-insensitive text, numeric text as a number, blank as empty text. */
export function sameValue(
  a: SheetFormulaScalar,
  b: SheetFormulaScalar,
): boolean | SheetFormulaScalar {
  if (isErr(a)) return a;
  if (isErr(b)) return b;
  if (a.kind === "bool" || b.kind === "bool") {
    if (a.kind === "bool" && b.kind === "bool") return a.value === b.value;
    const word = a.kind === "text" ? a.value : b.kind === "text" ? b.value : null;
    const flag = a.kind === "bool" ? a.value : b.kind === "bool" ? b.value : null;
    if (word != null && flag != null && /^(true|false)$/i.test(word)) {
      return /^true$/i.test(word) === flag;
    }
    return false;
  }
  const na = numericOf(a);
  const nb = numericOf(b);
  if (na != null && nb != null) return na === nb;
  const ta = a.kind === "blank" ? "" : a.kind === "text" ? a.value : null;
  const tb = b.kind === "blank" ? "" : b.kind === "text" ? b.value : null;
  if (ta != null && tb != null) return ta.toLowerCase() === tb.toLowerCase();
  return false;
}

export function roundHalfAway(value: number, digits: number): number {
  const d = Math.trunc(digits);
  const p = 10 ** d;
  const shifted = value * p;
  const sign = shifted < 0 || Object.is(shifted, -0) ? -1 : 1;
  const abs = Math.abs(shifted);
  const base = Math.floor(abs);
  const frac = abs - base;
  const rounded = frac + 1e-10 >= 0.5 ? base + 1 : base;
  return (sign * rounded) / p;
}

export function scaleDigits(digits: number): number | SheetFormulaScalar {
  const d = Math.trunc(digits);
  if (Math.abs(d) > 20) return err("#NUM!");
  return 10 ** d;
}
