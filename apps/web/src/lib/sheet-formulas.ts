import { SHEET_FORMULAS, sheetFormulaByName } from "@/lib/sheet-formulas/catalog";
import {
  sheetSessionForSheet,
  sheetSessionHasVirtualStatus,
  ensureSheetCell,
  orderedSheetOutputFields,
  parseSheetPadCol,
  updateSheetOutputField,
  type SheetSession,
  type SheetLookupAggregate,
} from "@/lib/sheet-document";

/**
 * Cell formulas.
 * A 3-argument LOOKUP / VLOOKUP / FIRST / AVERAGE / JOIN compiles to one
 * `sheet_lookup` column. Other `=` math (`=B2*C2`, SUM, a one-range
 * AVERAGE, MIN, MAX, COUNT, COUNTA, ROUND, ABS, IF) stays on the cell:
 * `manualValues` keeps the formula text and the grid paints the result.
 * Reference colors are the order a formula mentions ranges. Text in the
 * cell and the outline on those cells share one color. They repeat after 16.
 */
export const SHEET_FORMULA_COLORS = [
  "#A14A2A",
  "#1C7A72",
  "#3A4E9A",
  "#8F6410",
  "#8E3A58",
  "#2F6B45",
  "#2A6790",
  "#5C4A72",
  "#5E6B24",
  "#8C3B32",
  "#2E5E66",
  "#7A5420",
  "#24685A",
  "#7A4060",
  "#3D5278",
  "#4A6230",
] as const;

export type SheetFormulaFn = {
  name: string;
  aliases: string[];
  insert: string;
  signature: string;
  hint: string;
  aggregate: SheetLookupAggregate;
};

export const SHEET_FORMULA_FNS: SheetFormulaFn[] = [
  {
    name: "LOOKUP",
    aliases: ["VLOOKUP", "MATCH"],
    insert: "LOOKUP(",
    signature: "LOOKUP(A2, 'Other'!A:A, 'Other'!C:C)",
    hint: "Match names on another sheet and copy a column. Several hits keep the first value.",
    aggregate: "first",
  },
  {
    name: "AVERAGE",
    aliases: ["AVG"],
    insert: "AVERAGE(",
    signature: "AVERAGE(A2, 'Other'!A:A, 'Other'!C:C)",
    hint: "Same match as LOOKUP, but average numbers when several rows share a name (50 EIA rows vs hundreds of map rows).",
    aggregate: "average",
  },
  {
    name: "JOIN",
    aliases: ["TEXTJOIN"],
    insert: "JOIN(",
    signature: "JOIN(A2, 'Other'!A:A, 'Other'!C:C)",
    hint: "Same match; several hits become a comma-separated list.",
    aggregate: "join",
  },
  {
    name: "FIRST",
    aliases: [],
    insert: "FIRST(",
    signature: "FIRST(A2, 'Other'!A:A, 'Other'!C:C)",
    hint: "Same as LOOKUP — first matching row on the other sheet.",
    aggregate: "first",
  },
];

/** Cell functions, from the shared catalog. A one-range AVERAGE is this, not a lookup. */
export type SheetCellFormula = {
  name: string;
  aliases: string[];
  signature: string;
  hint: string;
};

export const SHEET_CELL_FORMULAS: SheetCellFormula[] = SHEET_FORMULAS.map((fn) => ({
  name: fn.name,
  aliases: fn.aliases || [],
  signature: fn.signature,
  hint: fn.hint,
}));

export type SheetFormulaRef = {
  sheetName: string | null;
  letter: string;
  start: number;
  end: number;
};

export type ParsedSheetLookupFormula = {
  aggregate: SheetLookupAggregate;
  rowKeyFieldId: string;
  sheetId: string;
  keyFieldId: string;
  valueFieldId: string;
  alias: string;
};

const REF_RE = /(?:'((?:[^']|'')+)'!)?([A-Za-z]+)/g;

export function parseSheetColumnLetter(letter: string): number | null {
  const s = letter.trim().toUpperCase();
  if (!/^[A-Z]+$/.test(s)) return null;
  let n = 0;
  for (let i = 0; i < s.length; i += 1) {
    n = n * 26 + (s.charCodeAt(i) - 64);
  }
  return n - 1;
}

export function isSheetFormulaDraft(text: string): boolean {
  return text.trimStart().startsWith("=");
}

export type SheetFormulaSuggestion = {
  name: string;
  signature: string;
  hint: string;
  /** Text that replaces the name being typed, including `(`. */
  insert: string;
};

/** The function name being typed, or null once `(` has started or this is not a formula. */
export function sheetFormulaNameQuery(draft: string): string | null {
  const t = draft.trim();
  if (!t.startsWith("=")) return null;
  const inner = t.slice(1).trim();
  if (inner.includes("(")) return null;
  return inner.replace(/\($/, "").trim().toUpperCase();
}

/** Names that match what the user has typed after `=`, before `(`. */
export function sheetFormulaSuggestions(
  draft: string,
): SheetFormulaSuggestion[] {
  const q = sheetFormulaNameQuery(draft);
  if (q == null) return [];
  const cell: SheetFormulaSuggestion[] = SHEET_CELL_FORMULAS.map((fn) => ({
    name: fn.name,
    signature: fn.signature,
    hint: fn.hint,
    insert: `${fn.name}(`,
  }));
  const lookup: SheetFormulaSuggestion[] = SHEET_FORMULA_FNS.filter(
    (fn) => !sheetFormulaByName(fn.name),
  ).map((fn) => ({
    name: fn.name,
    signature: fn.signature,
    hint: fn.hint,
    insert: fn.insert,
  }));
  const all = [...cell, ...lookup];
  if (!q) return all;
  return all.filter((fn) => suggestionNames(fn.name).some((n) => n.startsWith(q)));
}

function suggestionNames(name: string): string[] {
  const cell = sheetFormulaByName(name);
  if (cell) return [cell.name, ...(cell.aliases || [])];
  const lookup = SHEET_FORMULA_FNS.find((fn) => fn.name === name);
  if (!lookup) return [name];
  return [
    lookup.name,
    ...lookup.aliases.filter((alias) => !sheetFormulaByName(alias)),
  ];
}

export function applySheetFormulaSuggestion(
  draft: string,
  insert: string,
): string {
  const m = draft.match(/^(\s*=\s*)[A-Za-z]*\s*$/);
  if (!m) return draft;
  return `${m[1]}${insert}`;
}

export function sheetFormulaFnMatches(draft: string): SheetFormulaFn[] {
  const t = draft.trim();
  if (!t.startsWith("=")) return [];
  const inner = t.slice(1).trim();
  if (inner.includes("(")) return [];
  const q = inner.replace(/\($/, "").trim().toUpperCase();
  if (!q) return SHEET_FORMULA_FNS;
  return SHEET_FORMULA_FNS.filter((fn) => {
    const names = [fn.name, ...fn.aliases];
    return names.some((n) => n.startsWith(q) || q.startsWith(n));
  });
}

export function tokenizeSheetFormula(src: string): SheetFormulaRef[] {
  const out: SheetFormulaRef[] = [];
  const s = src || "";
  const open = s.indexOf("(");
  const body = open >= 0 ? s.slice(open + 1) : "";
  const offset = open >= 0 ? open + 1 : 0;
  if (!body) return out;
  REF_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = REF_RE.exec(body))) {
    const full = m[0];
    if (!full) continue;
    const idx = m.index ?? 0;
    const before = body[idx - 1];
    if (before && /[A-Za-z0-9_]/.test(before)) continue;
    const sheetRaw = m[1] ? m[1].replace(/''/g, "'") : null;
    out.push({
      sheetName: sheetRaw,
      letter: (m[2] || "").toUpperCase(),
      start: offset + idx,
      end: offset + idx + full.length,
    });
  }
  return out;
}

function splitFormulaArgs(inner: string): string[] {
  const out: string[] = [];
  let cur = "";
  let inQ = false;
  for (let i = 0; i < inner.length; i += 1) {
    const ch = inner[i];
    if (ch === "'" && inner[i + 1] === "'") {
      cur += "''";
      i += 1;
      continue;
    }
    if (ch === "'") {
      inQ = !inQ;
      cur += ch;
      continue;
    }
    if (ch === "," && !inQ) {
      out.push(cur.trim());
      cur = "";
      continue;
    }
    cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

function parseRefToken(raw: string): { sheetName: string | null; letter: string } | null {
  const t = raw.trim();
  const m = t.match(
    /^(?:'((?:[^']|'')+)'!)?\$?([A-Za-z]+)\$?(?:\d+)?(?::\$?[A-Za-z]+\$?(?:\d+)?)?$/,
  );
  if (!m) return null;
  return {
    sheetName: m[1] ? m[1].replace(/''/g, "'") : null,
    letter: m[2]!.toUpperCase(),
  };
}

function fieldByLetter(
  session: SheetSession,
  letter: string,
): { id: string; alias: string; name: string } | null {
  const idx = parseSheetColumnLetter(letter);
  if (idx == null) return null;
  const offset = sheetSessionHasVirtualStatus(session) ? 1 : 0;
  if (idx < offset) return null;
  const f = orderedSheetOutputFields(session)[idx - offset];
  return f ? { id: f.id, alias: f.alias, name: f.name } : null;
}

function sheetByName(
  session: SheetSession,
  name: string | null,
): { id: string; name: string } | null {
  const sheets = session.sheets || [];
  if (!name) {
    const id = session.activeSheetId || sheets[0]?.id;
    const sh = sheets.find((s) => s.id === id) || sheets[0];
    return sh ? { id: sh.id, name: sh.name } : null;
  }
  const want = name.trim().toLowerCase();
  const sh = sheets.find((s) => s.name.trim().toLowerCase() === want);
  return sh ? { id: sh.id, name: sh.name } : null;
}

export function formatSheetRef(sheetName: string, letter: string): string {
  const name = sheetName.replace(/'/g, "''");
  return `'${name}'!${letter.toUpperCase()}`;
}

export function sheetNameMatches(
  draft: string,
  session: SheetSession,
): string[] {
  const m = draft.match(/'([^']*)$/);
  if (!m) return [];
  const q = m[1]!.toLowerCase();
  return (session.sheets || [])
    .map((s) => s.name)
    .filter((name) => !q || name.toLowerCase().includes(q));
}

export function insertSheetName(draft: string, sheetName: string): string {
  const prefix = `'${sheetName.replace(/'/g, "''")}'!`;
  const m = draft.match(/^(.*)'[^']*$/);
  if (m) return `${m[1]}${prefix}`;
  return `${draft}${prefix}`;
}

export function insertSheetFormulaRef(
  draft: string,
  ref: string,
): string {
  const s = draft || "=";
  const trimmed = s.replace(/\s+$/, "");
  if (trimmed === "=") return `=${ref}`;
  if (/[,(]\s*$/.test(trimmed) || trimmed.endsWith("(")) {
    return `${trimmed}${trimmed.endsWith("(") ? "" : " "}${ref}`;
  }
  if (/(?:'(?:[^']|'')+'![A-Za-z]+|[A-Za-z]+)$/.test(trimmed) && !/\)$/.test(trimmed)) {
    return `${trimmed}, ${ref}`;
  }
  if (/\)$/.test(trimmed)) {
    return `${trimmed.slice(0, -1)}, ${ref})`;
  }
  return `${trimmed}, ${ref}`;
}

export function parseSheetLookupFormula(
  text: string,
  session: SheetSession,
): { ok: true; value: ParsedSheetLookupFormula } | { ok: false; error: string } {
  const raw = text.trim();
  if (!raw.startsWith("=")) {
    return { ok: false, error: "Formulas start with =" };
  }
  const m = raw.match(
    /^=\s*([A-Za-z]+)\s*\(\s*([\s\S]*)\s*\)\s*$/,
  );
  if (!m) {
    return {
      ok: false,
      error: "Finish the formula, e.g. =VLOOKUP(A2, 'Facilities'!A:A, 'Facilities'!C:C)",
    };
  }
  const name = m[1]!.toUpperCase();
  const fn = SHEET_FORMULA_FNS.find(
    (f) => f.name === name || f.aliases.includes(name),
  );
  if (!fn) {
    return {
      ok: false,
      error: "Unknown function. Use LOOKUP, AVERAGE, JOIN, or FIRST.",
    };
  }
  const args = splitFormulaArgs(m[2] || "");
  if (args.length < 3) {
    return {
      ok: false,
      error: `${fn.name} needs this-sheet key, other match column, and return column`,
    };
  }
  const thisRef = parseRefToken(args[0]!);
  const matchRef = parseRefToken(args[1]!);
  const returnRef = parseRefToken(args[2]!);
  if (!thisRef || !matchRef || !returnRef) {
    return {
      ok: false,
      error: "Use a column like A2 or 'Facilities'!C:C",
    };
  }
  const thisField = fieldByLetter(session, thisRef.letter);
  if (!thisField) {
    return { ok: false, error: `No column ${thisRef.letter} on this sheet` };
  }
  const otherName = matchRef.sheetName || returnRef.sheetName;
  if (!otherName) {
    return {
      ok: false,
      error: "Point the match column at another sheet, e.g. 'Facilities'!A",
    };
  }
  const otherSheet = sheetByName(session, otherName);
  if (!otherSheet) {
    return { ok: false, error: `No sheet named ${otherName}` };
  }
  const other = sheetSessionForSheet(session, otherSheet.id);
  if (!other) {
    return { ok: false, error: `Could not open ${otherName}` };
  }
  const matchField = fieldByLetter(other, matchRef.letter);
  const returnField = fieldByLetter(other, returnRef.letter);
  if (!matchField) {
    return { ok: false, error: `No ${matchRef.letter} on ${otherName}` };
  }
  if (!returnField) {
    return { ok: false, error: `No ${returnRef.letter} on ${otherName}` };
  }
  return {
    ok: true,
    value: {
      aggregate: fn.aggregate,
      rowKeyFieldId: thisField.id,
      sheetId: otherSheet.id,
      keyFieldId: matchField.id,
      valueFieldId: returnField.id,
      alias: returnField.alias || returnField.name || fn.name,
    },
  };
}

export function applyParsedSheetLookupFormula(
  session: SheetSession,
  originFieldId: string,
  parsed: ParsedSheetLookupFormula,
  originRowId?: string,
): { session: SheetSession; fieldId: string } {
  const rule = {
    kind: "sheet_lookup" as const,
    sheetId: parsed.sheetId,
    keyFieldId: parsed.keyFieldId,
    valueFieldId: parsed.valueFieldId,
    rowKeyFieldId: parsed.rowKeyFieldId,
    ...(parsed.aggregate !== "first"
      ? { aggregate: parsed.aggregate }
      : {}),
  };
  const type = parsed.aggregate === "average" ? "number" : undefined;
  let next = session;
  let fieldId = originFieldId;
  if (parseSheetPadCol(originFieldId) != null) {
    const ensured = ensureSheetCell(next, {
      rowId: originRowId || (next.workbookRowIds || [])[0] || "row",
      fieldId: originFieldId,
    });
    next = ensured.session;
    fieldId = ensured.fieldId;
  }
  next = updateSheetOutputField(next, fieldId, {
    valueRule: rule,
    ...(type ? { type } : {}),
    alias: parsed.alias,
  });
  return { session: next, fieldId };
}

export type SheetFormulaCommit =
  | { kind: "lookup"; session: SheetSession; fieldId: string }
  | { kind: "value"; formula: string }
  | { kind: "error"; error: string };

function formulaCallName(text: string): string {
  return (text.match(/^=\s*([A-Za-z]+)\s*\(/)?.[1] || "").toUpperCase();
}

/**
 * Formula text stored on a cell that should calculate here.
 * A successful 3-argument lookup is not arithmetic (it becomes `sheet_lookup`).
 * A broken VLOOKUP / JOIN / FIRST stays text and is not evaluated.
 * A one-range AVERAGE is arithmetic.
 */
export function sheetArithmeticFormulaText(
  session: SheetSession,
  raw: unknown,
): string | null {
  if (typeof raw !== "string") return null;
  const text = raw.trim();
  if (!isSheetFormulaDraft(text)) return null;
  const name = formulaCallName(text);
  if (!name) return text;
  const lookup = SHEET_FORMULA_FNS.find(
    (fn) => fn.name === name || fn.aliases.includes(name),
  );
  if (!lookup) return text;
  const parsed = parseSheetLookupFormula(text, session);
  if (parsed.ok) return null;
  return text;
}

/** Compile `=` in a cell. Lookup fills a column. Anything else is cell math. */
export function commitSheetCellFormula(
  session: SheetSession,
  fieldId: string,
  rowId: string,
  text: string,
): SheetFormulaCommit {
  const raw = text.trim();
  if (!isSheetFormulaDraft(raw)) {
    return { kind: "error", error: "Formulas start with =" };
  }
  const name = formulaCallName(raw);
  if (name) {
    const lookup = SHEET_FORMULA_FNS.find(
      (fn) => fn.name === name || fn.aliases.includes(name),
    );
    if (lookup) {
      const parsed = parseSheetLookupFormula(raw, session);
      if (parsed.ok) {
        const applied = applyParsedSheetLookupFormula(
          session,
          fieldId,
          parsed.value,
          rowId,
        );
        return {
          kind: "lookup",
          session: applied.session,
          fieldId: applied.fieldId,
        };
      }
      if (name !== "AVERAGE" && name !== "AVG") {
        return { kind: "error", error: parsed.error };
      }
    }
  }
  return { kind: "value", formula: raw };
}
