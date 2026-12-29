/**
 * Optional per-layer inspect card. Absent or empty → the default field list.
 * The static zip repeats these rules in viewer-js.ts.
 */

export type CardNumberFormat = "raw" | "number" | "integer" | "percent";

export type CardFieldSpec = {
  field?: string;
  /** Glob. `*` is any run of characters, `?` is one. Example: `*_pctile`. */
  pattern?: string;
  label?: string;
  format?: CardNumberFormat;
  decimals?: number;
  units?: string;
};

export type CardTemplateBlock =
  | { id: string; type: "fields"; items: CardFieldSpec[] }
  | {
      id: string;
      type: "bars";
      /** `fixed` uses min/max. `symmetric` centers the bar on zero. */
      scale: "fixed" | "symmetric";
      min?: number;
      max?: number;
      items: CardFieldSpec[];
    }
  | { id: string; type: "list"; field: string; delimiter?: string; label?: string }
  | { id: string; type: "text"; text: string };

export type CardTemplate = {
  headerField?: string | null;
  subheaderField?: string | null;
  blocks: CardTemplateBlock[];
};

export type CardFieldRow = {
  key: string;
  label: string;
  text: string;
  raw: unknown;
};

export type CardBarRow = {
  key: string;
  label: string;
  value: number | null;
  /** 0–1 from the left, or from the center when symmetric (can be negative). */
  start: number;
  width: number;
  text: string;
};

export type CardViewBlock =
  | { type: "fields"; rows: CardFieldRow[] }
  | { type: "bars"; rows: CardBarRow[] }
  | { type: "list"; label: string | null; items: string[] }
  | { type: "text"; text: string };

export type CardView = {
  title: string;
  subheader: string | null;
  blocks: CardViewBlock[];
};

const FORMATS = new Set<CardNumberFormat>(["raw", "number", "integer", "percent"]);

export function fieldNameMatches(name: string, pattern: string): boolean {
  const n = String(name);
  const p = String(pattern);
  if (!p.includes("*") && !p.includes("?")) return n === p;
  let i = 0;
  let j = 0;
  let star = -1;
  let mark = -1;
  while (i < n.length) {
    if (j < p.length && (p[j] === "?" || p[j] === n[i])) {
      i += 1;
      j += 1;
    } else if (j < p.length && p[j] === "*") {
      star = j;
      mark = i;
      j += 1;
    } else if (star >= 0) {
      j = star + 1;
      mark += 1;
      i = mark;
    } else {
      return false;
    }
  }
  while (j < p.length && p[j] === "*") j += 1;
  return j === p.length;
}

export function fieldsMatchingPattern(names: string[], pattern: string): string[] {
  return names.filter((name) => name && !name.startsWith("__") && fieldNameMatches(name, pattern));
}

function cleanName(value: unknown, max = 120): string | null {
  if (typeof value !== "string") return null;
  const text = value.trim();
  if (!text || text.length > max || text.startsWith("__")) return null;
  return text;
}

function cleanPattern(value: unknown): string | null {
  const text = cleanName(value, 80);
  if (!text || !/^[\w.*?-]+$/.test(text) || !/[*?]/.test(text)) return null;
  return text;
}

function cleanSpec(raw: unknown): CardFieldSpec | null {
  if (!raw || typeof raw !== "object") return null;
  const row = raw as Record<string, unknown>;
  const field = cleanName(row.field);
  const pattern = cleanPattern(row.pattern);
  if (!field && !pattern) return null;
  const spec: CardFieldSpec = {};
  if (field) spec.field = field;
  if (pattern) spec.pattern = pattern;
  const label = cleanName(row.label, 80);
  if (label) spec.label = label;
  if (typeof row.format === "string" && FORMATS.has(row.format as CardNumberFormat)) {
    spec.format = row.format as CardNumberFormat;
  }
  if (typeof row.decimals === "number" && Number.isFinite(row.decimals)) {
    spec.decimals = Math.max(0, Math.min(8, Math.round(row.decimals)));
  }
  const units = cleanName(row.units, 16);
  if (units) spec.units = units;
  return spec;
}

function cleanItems(raw: unknown): CardFieldSpec[] {
  if (!Array.isArray(raw)) return [];
  return raw.map(cleanSpec).filter((item): item is CardFieldSpec => item != null).slice(0, 40);
}

/** Drop a stored template that is not a card. Unknown block types are skipped. */
export function parseCardTemplate(raw: unknown): CardTemplate | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const row = raw as Record<string, unknown>;
  const blocksIn = Array.isArray(row.blocks) ? row.blocks : [];
  const blocks: CardTemplateBlock[] = [];
  for (const entry of blocksIn.slice(0, 24)) {
    if (!entry || typeof entry !== "object") continue;
    const block = entry as Record<string, unknown>;
    const id = cleanName(block.id, 40) || `b${blocks.length + 1}`;
    if (block.type === "fields") {
      blocks.push({ id, type: "fields", items: cleanItems(block.items) });
    } else if (block.type === "bars") {
      const scale = block.scale === "symmetric" ? "symmetric" : "fixed";
      const min =
        typeof block.min === "number" && Number.isFinite(block.min)
          ? block.min
          : scale === "fixed"
            ? 0
            : undefined;
      const max =
        typeof block.max === "number" && Number.isFinite(block.max)
          ? block.max
          : scale === "fixed"
            ? 100
            : undefined;
      blocks.push({
        id,
        type: "bars",
        scale,
        ...(min != null ? { min } : {}),
        ...(max != null ? { max } : {}),
        items: cleanItems(block.items),
      });
    } else if (block.type === "list") {
      const field = cleanName(block.field);
      if (!field) continue;
      const delimiter = typeof block.delimiter === "string" ? block.delimiter.slice(0, 8) : ",";
      const label = cleanName(block.label, 80);
      blocks.push({
        id,
        type: "list",
        field,
        delimiter: delimiter || ",",
        ...(label ? { label } : {}),
      });
    } else if (block.type === "text") {
      const text = typeof block.text === "string" ? block.text.slice(0, 500) : "";
      blocks.push({ id, type: "text", text });
    }
  }
  const headerField = cleanName(row.headerField);
  const subheaderField = cleanName(row.subheaderField);
  if (!headerField && !subheaderField && blocks.length === 0) return null;
  return {
    ...(headerField ? { headerField } : {}),
    ...(subheaderField ? { subheaderField } : {}),
    blocks,
  };
}

function unitSuffix(units: string | undefined): string {
  if (!units) return "";
  return units.startsWith("%") ? units : ` ${units}`;
}

export function formatCardValue(value: unknown, spec?: CardFieldSpec | null): string {
  if (value == null || value === "") return "—";
  const format = spec?.format || "raw";
  if (format === "raw") return String(value);
  const n = typeof value === "number" ? value : Number(String(value).trim());
  if (!Number.isFinite(n)) return String(value);
  const decimals =
    spec?.decimals != null
      ? spec.decimals
      : format === "integer"
        ? 0
        : format === "percent"
          ? 0
          : 2;
  const shown = format === "percent" ? n * 100 : n;
  const suffix =
    format === "percent" ? spec?.units ? unitSuffix(spec.units) : "%" : unitSuffix(spec?.units);
  const text = shown.toLocaleString(undefined, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  return `${text}${suffix}`;
}

function humanize(name: string): string {
  const raw = name.replace(/^b_/i, "").replace(/[_-]+/g, " ").replace(/([a-z0-9])([A-Z])/g, "$1 $2").trim();
  if (!raw) return name;
  return raw.replace(/\b\w/g, (c) => c.toUpperCase());
}

function labelFor(
  key: string,
  spec: CardFieldSpec,
  aliases?: Record<string, string> | null,
  useAlias = true,
): string {
  if (spec.label && !spec.pattern) return spec.label;
  if (useAlias && aliases?.[key]) return aliases[key];
  if (spec.label) return spec.label.split("{field}").join(humanize(key));
  return humanize(key);
}

function propertyKeys(properties: Record<string, unknown>): string[] {
  return Object.keys(properties).filter((key) => key && !key.startsWith("__"));
}

export function expandFieldSpecs(
  items: CardFieldSpec[],
  properties: Record<string, unknown>,
): { key: string; spec: CardFieldSpec }[] {
  const keys = propertyKeys(properties);
  const out: { key: string; spec: CardFieldSpec }[] = [];
  const seen = new Set<string>();
  for (const spec of items) {
    const matched = spec.pattern
      ? keys.filter((key) => fieldNameMatches(key, spec.pattern || ""))
      : spec.field && Object.prototype.hasOwnProperty.call(properties, spec.field)
        ? [spec.field]
        : [];
    for (const key of matched) {
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ key, spec });
    }
  }
  return out;
}

function fillText(text: string, properties: Record<string, unknown>): string {
  return text.replace(/\{([A-Za-z0-9_]+)\}/g, (token, name: string) => {
    if (!Object.prototype.hasOwnProperty.call(properties, name)) return "—";
    const value = properties[name];
    if (value == null || value === "") return "—";
    return String(value);
  });
}

function barGeometry(
  value: number,
  scale: "fixed" | "symmetric",
  min: number,
  max: number,
): { start: number; width: number } {
  if (scale === "symmetric") {
    const extent = Math.max(Math.abs(min), Math.abs(max), Math.abs(value), 1e-9);
    const half = Math.max(-1, Math.min(1, value / extent)) * 0.5;
    if (half >= 0) return { start: 0.5, width: half };
    return { start: 0.5 + half, width: -half };
  }
  const span = max - min;
  const t = span === 0 ? 0 : (value - min) / span;
  const clamped = Math.max(0, Math.min(1, t));
  return { start: 0, width: clamped };
}

export function resolveCardTemplate(
  raw: unknown,
  properties: Record<string, unknown> | null | undefined,
  opts?: {
    fallbackTitle?: string;
    aliases?: Record<string, string> | null;
    useAlias?: boolean;
  },
): CardView | null {
  const template = parseCardTemplate(raw);
  if (!template) return null;
  const props = properties || {};
  const useAlias = opts?.useAlias !== false;
  const header = template.headerField ? props[template.headerField] : undefined;
  const title =
    header != null && String(header).trim()
      ? String(header)
      : opts?.fallbackTitle || "Feature";
  const subRaw = template.subheaderField ? props[template.subheaderField] : undefined;
  const subheader =
    subRaw != null && String(subRaw).trim() ? String(subRaw) : null;
  const blocks: CardViewBlock[] = [];
  for (const block of template.blocks) {
    if (block.type === "fields") {
      const rows: CardFieldRow[] = expandFieldSpecs(block.items, props).map(({ key, spec }) => ({
        key,
        label: labelFor(key, spec, opts?.aliases, useAlias),
        text: formatCardValue(props[key], spec),
        raw: props[key],
      }));
      blocks.push({ type: "fields", rows });
    } else if (block.type === "bars") {
      const expanded = expandFieldSpecs(block.items, props);
      const numbers = expanded
        .map(({ key }) =>
          typeof props[key] === "number" ? props[key] : Number(String(props[key] ?? "").trim()),
        )
        .filter((n): n is number => Number.isFinite(n));
      const dataExtent = Math.max(1e-9, ...numbers.map((n) => Math.abs(n)));
      const min = block.scale === "symmetric" ? (block.min ?? -dataExtent) : (block.min ?? 0);
      const max = block.scale === "symmetric" ? (block.max ?? dataExtent) : (block.max ?? 100);
      const rows: CardBarRow[] = expanded.map(({ key, spec }) => {
        const n = typeof props[key] === "number" ? props[key] : Number(String(props[key] ?? "").trim());
        const value = Number.isFinite(n) ? n : null;
        const geom =
          value == null
            ? { start: 0, width: 0 }
            : barGeometry(value, block.scale, min, max);
        return {
          key,
          label: labelFor(key, spec, opts?.aliases, useAlias),
          value,
          start: geom.start,
          width: geom.width,
          text: formatCardValue(props[key], spec?.format ? spec : { ...spec, format: "number", decimals: spec.decimals ?? 0 }),
        };
      });
      blocks.push({ type: "bars", rows });
    } else if (block.type === "list") {
      const rawValue = props[block.field];
      const text = rawValue == null ? "" : String(rawValue);
      const delimiter = block.delimiter || ",";
      const items = text
        .split(delimiter)
        .map((part) => part.trim())
        .filter(Boolean);
      blocks.push({ type: "list", label: block.label || humanize(block.field), items });
    } else if (block.type === "text") {
      blocks.push({ type: "text", text: fillText(block.text, props) });
    }
  }
  return { title, subheader, blocks };
}

export function emptyCardTemplate(): CardTemplate {
  return { blocks: [] };
}

export function newBlockId(): string {
  return `b_${Math.random().toString(36).slice(2, 10)}`;
}
