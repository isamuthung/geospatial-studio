import { wildcardBody } from "@/lib/sheet-formulas/criteria";
import { formatWith, parseDateText } from "@/lib/sheet-formulas/dates";
import { needCount } from "@/lib/sheet-formulas/read";
import { defineFormula, type FormulaCall } from "@/lib/sheet-formulas/types";
import {
  asInt,
  err,
  isErr,
  isList,
  num,
  parseNumeric,
  scalarText,
  text,
  type SheetFormulaScalar,
} from "@/lib/sheet-formulas/value";

function asText(v: SheetFormulaScalar): string | SheetFormulaScalar {
  return scalarText(v);
}

function joinArgs(call: FormulaCall, from: number): string | SheetFormulaScalar {
  let out = "";
  for (let i = from; i < call.count; i += 1) {
    const cells = call.cells(i);
    if (!isList(cells)) return cells;
    for (const cell of cells) {
      const part = asText(cell);
      if (typeof part !== "string") return part;
      out += part;
    }
  }
  return out;
}

function formatNumber(n: number, format: string): string | null {
  if (!/^[#0,\.]+$/.test(format)) return null;
  const decimals = format.includes(".") ? (format.split(".")[1] || "").replace(/[^0#]/g, "").length : 0;
  const grouped = format.includes(",");
  const neg = n < 0;
  const abs = Math.abs(n);
  const rounded = decimals ? Number(abs.toFixed(decimals)) : Math.round(abs);
  const [whole, frac = ""] = rounded.toFixed(decimals).split(".");
  let body = whole || "0";
  if (grouped) body = body.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const shown = decimals ? `${body}.${frac}` : body;
  return neg ? `-${shown}` : shown;
}

export const TEXT_FORMULAS = [
  defineFormula("CONCAT", "text", 'CONCAT(A2, " ", B2)', "Join text, in order.", (call) => {
    if (needCount(call, 1, null)) return err("#VALUE!");
    const joined = joinArgs(call, 0);
    if (typeof joined !== "string") return joined;
    return text(joined);
  }),
  defineFormula("CONCATENATE", "text", 'CONCATENATE(A2, " ", B2)', "Join text, in order.", (call) => {
    if (needCount(call, 1, null)) return err("#VALUE!");
    const joined = joinArgs(call, 0);
    if (typeof joined !== "string") return joined;
    return text(joined);
  }),
  defineFormula(
    "TEXTJOIN",
    "text",
    'TEXTJOIN(", ", TRUE, A2:A10)',
    "Join text with a separator. TRUE skips empty cells.",
    (call) => {
      if (needCount(call, 3, null)) return err("#VALUE!");
      const delim = asText(call.value(0));
      if (typeof delim !== "string") return delim;
      const skip = call.value(1);
      if (isErr(skip)) return skip;
      const ignore =
        skip.kind === "bool"
          ? skip.value
          : skip.kind === "number"
            ? skip.value !== 0
            : skip.kind === "text"
              ? /^true$/i.test(skip.value)
              : false;
      const parts: string[] = [];
      for (let i = 2; i < call.count; i += 1) {
        const cells = call.cells(i);
        if (!isList(cells)) return cells;
        for (const cell of cells) {
          const part = asText(cell);
          if (typeof part !== "string") return part;
          if (ignore && part === "") continue;
          parts.push(part);
        }
      }
      return text(parts.join(delim));
    },
  ),
  defineFormula("LEFT", "text", "LEFT(A2, 3)", "The first characters. The count defaults to 1.", (call) => {
    const bad = needCount(call, 1, 2);
    if (bad) return bad;
    const s = asText(call.value(0));
    if (typeof s !== "string") return s;
    const n = call.count === 2 ? asInt(call.value(1)) : 1;
    if (typeof n !== "number") return n;
    if (n < 0) return err("#VALUE!");
    return text(s.slice(0, n));
  }),
  defineFormula("RIGHT", "text", "RIGHT(A2, 3)", "The last characters. The count defaults to 1.", (call) => {
    const bad = needCount(call, 1, 2);
    if (bad) return bad;
    const s = asText(call.value(0));
    if (typeof s !== "string") return s;
    const n = call.count === 2 ? asInt(call.value(1)) : 1;
    if (typeof n !== "number") return n;
    if (n < 0) return err("#VALUE!");
    return text(n === 0 ? "" : s.slice(-n));
  }),
  defineFormula("MID", "text", "MID(A2, 2, 4)", "Characters from a start position.", (call) => {
    const bad = needCount(call, 3);
    if (bad) return bad;
    const s = asText(call.value(0));
    if (typeof s !== "string") return s;
    const start = asInt(call.value(1));
    if (typeof start !== "number") return start;
    const len = asInt(call.value(2));
    if (typeof len !== "number") return len;
    if (start < 1 || len < 0) return err("#VALUE!");
    return text(s.slice(start - 1, start - 1 + len));
  }),
  defineFormula("LEN", "text", "LEN(A2)", "How many characters.", (call) => {
    const bad = needCount(call, 1);
    if (bad) return bad;
    const s = asText(call.value(0));
    if (typeof s !== "string") return s;
    return num(s.length);
  }),
  defineFormula("TRIM", "text", "TRIM(A2)", "Remove extra spaces.", (call) => {
    const bad = needCount(call, 1);
    if (bad) return bad;
    const s = asText(call.value(0));
    if (typeof s !== "string") return s;
    return text(s.replace(/ +/g, " ").trim());
  }),
  defineFormula("UPPER", "text", "UPPER(A2)", "Capital letters.", (call) => {
    const bad = needCount(call, 1);
    if (bad) return bad;
    const s = asText(call.value(0));
    if (typeof s !== "string") return s;
    return text(s.toUpperCase());
  }),
  defineFormula("LOWER", "text", "LOWER(A2)", "Small letters.", (call) => {
    const bad = needCount(call, 1);
    if (bad) return bad;
    const s = asText(call.value(0));
    if (typeof s !== "string") return s;
    return text(s.toLowerCase());
  }),
  defineFormula("PROPER", "text", "PROPER(A2)", "A capital letter at the start of each word.", (call) => {
    const bad = needCount(call, 1);
    if (bad) return bad;
    const s = asText(call.value(0));
    if (typeof s !== "string") return s;
    return text(
      s.toLowerCase().replace(/(^|[^0-9A-Za-z])([a-z])/g, (_all, lead: string, ch: string) => lead + ch.toUpperCase()),
    );
  }),
  defineFormula(
    "SUBSTITUTE",
    "text",
    'SUBSTITUTE(A2, "St", "Street", 1)',
    "Replace text. The last argument replaces only that occurrence.",
    (call) => {
      const bad = needCount(call, 3, 4);
      if (bad) return bad;
      const s = asText(call.value(0));
      if (typeof s !== "string") return s;
      const from = asText(call.value(1));
      if (typeof from !== "string") return from;
      const to = asText(call.value(2));
      if (typeof to !== "string") return to;
      if (!from) return text(s);
      if (call.count === 3) return text(s.split(from).join(to));
      const nth = asInt(call.value(3));
      if (typeof nth !== "number") return nth;
      if (nth < 1) return err("#VALUE!");
      let seen = 0;
      let out = "";
      let i = 0;
      while (i < s.length) {
        if (s.startsWith(from, i)) {
          seen += 1;
          if (seen === nth) {
            out += to;
            i += from.length;
            out += s.slice(i);
            return text(out);
          }
        }
        out += s[i];
        i += 1;
      }
      return text(s);
    },
  ),
  defineFormula(
    "REPLACE",
    "text",
    'REPLACE(A2, 1, 3, "New")',
    "Replace a stretch of characters by position.",
    (call) => {
      const bad = needCount(call, 4);
      if (bad) return bad;
      const s = asText(call.value(0));
      if (typeof s !== "string") return s;
      const start = asInt(call.value(1));
      if (typeof start !== "number") return start;
      const len = asInt(call.value(2));
      if (typeof len !== "number") return len;
      const next = asText(call.value(3));
      if (typeof next !== "string") return next;
      if (start < 1 || len < 0 || start > s.length + 1) return err("#VALUE!");
      return text(s.slice(0, start - 1) + next + s.slice(start - 1 + len));
    },
  ),
  defineFormula("FIND", "text", 'FIND("St", A2)', "Where text starts. Matching is case-sensitive.", (call) => {
    const bad = needCount(call, 2, 3);
    if (bad) return bad;
    const needle = asText(call.value(0));
    if (typeof needle !== "string") return needle;
    const hay = asText(call.value(1));
    if (typeof hay !== "string") return hay;
    const start = call.count === 3 ? asInt(call.value(2)) : 1;
    if (typeof start !== "number") return start;
    if (start < 1 || start > hay.length + 1) return err("#VALUE!");
    const at = hay.indexOf(needle, start - 1);
    if (at < 0) return err("#VALUE!");
    return num(at + 1);
  }),
  defineFormula(
    "SEARCH",
    "text",
    'SEARCH("st*", A2)',
    "Where text starts. Matching ignores case. * and ? are wildcards.",
    (call) => {
      const bad = needCount(call, 2, 3);
      if (bad) return bad;
      const needle = asText(call.value(0));
      if (typeof needle !== "string") return needle;
      const hay = asText(call.value(1));
      if (typeof hay !== "string") return hay;
      const start = call.count === 3 ? asInt(call.value(2)) : 1;
      if (typeof start !== "number") return start;
      if (start < 1 || start > hay.length + 1) return err("#VALUE!");
      const slice = hay.slice(start - 1);
      if (!/[*?]/.test(needle)) {
        const at = slice.toLowerCase().indexOf(needle.toLowerCase());
        if (at < 0) return err("#VALUE!");
        return num(start + at);
      }
      const re = new RegExp(wildcardBody(needle), "i");
      const hit = re.exec(slice);
      if (!hit || hit.index < 0) return err("#VALUE!");
      return num(start + hit.index);
    },
  ),
  defineFormula(
    "TEXT",
    "text",
    'TEXT(A2, "0.00")',
    'Format a number ("0.00", "#,##0") or a date ("YYYY-MM-DD").',
    (call) => {
      const bad = needCount(call, 2);
      if (bad) return bad;
      const format = asText(call.value(1));
      if (typeof format !== "string") return format;
      const value = call.value(0);
      if (isErr(value)) return value;
      const shown = asText(value);
      if (typeof shown !== "string") return shown;
      const dt = parseDateText(shown);
      if (dt && /[yYmMdDhHsS]/.test(format) && !/^[#0,\.]+$/.test(format)) {
        const formatted = formatWith(dt, format);
        if (formatted == null) return err("#VALUE!");
        return text(formatted);
      }
      const n = value.kind === "number" ? value.value : parseNumeric(shown);
      if (n == null) return err("#VALUE!");
      const formatted = formatNumber(n, format);
      if (formatted == null) return err("#VALUE!");
      return text(formatted);
    },
  ),
  defineFormula("VALUE", "text", "VALUE(A2)", "Read a number from text, including % and $.", (call) => {
    const bad = needCount(call, 1);
    if (bad) return bad;
    const value = call.value(0);
    if (isErr(value)) return value;
    if (value.kind === "number") return value;
    if (value.kind === "bool") return num(value.value ? 1 : 0);
    if (value.kind === "blank") return num(0);
    const n = parseNumeric(value.value);
    if (n == null) return err("#VALUE!");
    return num(n);
  }),
];
