/**
 * Field humanization + display ranking for inspect popups and attribute tables.
 * Prefers readable name-like columns; uniqueness + value kind refine order.
 * Never hardcodes a single dataset column — heuristics only.
 */

/** Strip join prefixes (b_) and internal markers for scoring / labels. */
export function stripFieldPrefix(name: string): string {
  const raw = String(name || "").trim();
  if (/^b_/i.test(raw)) return raw.slice(2);
  return raw;
}

/** Plant_Code / b_CWP_NAME / matchDistanceM → readable label. */
export function humanizeFieldName(name: string): string {
  let raw = String(name || "").trim();
  if (!raw) return "";

  const isB = /^b_/i.test(raw);
  raw = stripFieldPrefix(raw);

  const meta: Record<string, string> = {
    match_distance_m: "Match Distance (m)",
    match_distance_mi: "Match Distance (mi)",
    match_priority: "Match Priority",
    match_candidates_n: "Match Candidates",
    match_needs_review: "Needs Review",
    a_feature_id: "Layer A Feature Id",
    b_feature_id: "Layer B Feature Id",
    a_layer_title: "Layer A Title",
    b_layer_title: "Layer B Title",
  };
  if (meta[raw.toLowerCase()] || meta[name.toLowerCase()]) {
    return meta[raw.toLowerCase()] || meta[name.toLowerCase()]!;
  }

  let spaced = raw.replace(/[_\-]+/g, " ");
  spaced = spaced.replace(/([a-z0-9])([A-Z])/g, "$1 $2");
  spaced = spaced.replace(/\s+/g, " ").trim();
  if (!spaced) return name;

  const titled = spaced
    .split(" ")
    .map((part) => {
      if (part.length <= 3 && part === part.toUpperCase()) return part;
      const upper = part.toUpperCase();
      if (["EPA", "FRS", "CHP", "CWP", "ZIP", "ID", "MW", "KW"].includes(upper)) {
        return upper;
      }
      return part.charAt(0).toUpperCase() + part.slice(1).toLowerCase();
    })
    .join(" ");

  return isB ? `${titled} (B)` : titled;
}

const NAME_TOKEN_RE =
  /\b(facility|plant|project|site|station|building|company|organization|org|owner|operator|utility|customer|business|location|place|label|title|display.?name|full.?name|common.?name|facility.?name|plant.?name|project.?name|site.?name|name)\b/i;

const ADDRESS_TOKEN_RE = /\b(address|street|addr)\b/i;

const DEMOTED_EXACT = new Set([
  "state",
  "st",
  "stusps",
  "country",
  "nation",
  "zip",
  "zipcode",
  "zip_code",
  "postal",
  "postcode",
  "fips",
  "geoid",
  "objectid",
  "fid",
  "gid",
  "oid",
  "shape",
  "shape_length",
  "shape_area",
  "latitude",
  "longitude",
  "lat",
  "lng",
  "lon",
  "x",
  "y",
  "fac_lat",
  "fac_long",
  "fac_lon",
  "cwp_zip",
]);

const MATCH_META_RE =
  /^(match_|a_feature_id|b_feature_id|a_layer_title|b_layer_title|source_|__)/i;

function normalizeKey(name: string): string {
  return stripFieldPrefix(name)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "");
}

/**
 * Lower score = earlier (left) column.
 * Heuristic only — uniqueness + value kind refine when row samples exist.
 */
export function fieldImportanceScore(name: string): number {
  const raw = String(name || "");
  const key = normalizeKey(raw);
  const bare = stripFieldPrefix(raw);

  if (MATCH_META_RE.test(raw) || MATCH_META_RE.test(key)) return 900;
  if (DEMOTED_EXACT.has(key)) return 800;
  if (/^(lat|lon|lng|long|x|y)_?/.test(key) || /_(lat|lon|lng|long)$/.test(key))
    return 780;
  if (/(_id|id_|_fid|fid_|objectid)$/.test(key) || key === "id") return 750;
  if (/^(city|county|region|province)$/.test(key)) return 650;

  if (/^(name|title|label)$/i.test(bare)) return 10;
  if (NAME_TOKEN_RE.test(bare) || NAME_TOKEN_RE.test(key.replace(/_/g, " "))) {
    if (/\b(facility|plant|project|site)\b.*\bname\b/i.test(bare)) return 5;
    if (/\bname\b/i.test(bare)) return 15;
    return 25;
  }
  if (ADDRESS_TOKEN_RE.test(bare) || ADDRESS_TOKEN_RE.test(key)) return 40;

  if (/^b_/i.test(raw)) return 120;

  return 200;
}

export type FieldValueKind = "empty" | "boolean" | "number" | "string" | "mixed";

export type FieldUniqueness = {
  ratio: number;
  distinct: number;
  emptyRatio: number;
  kind: FieldValueKind;
};

function classifyValue(v: unknown): FieldValueKind {
  if (v == null || v === "") return "empty";
  if (typeof v === "boolean") return "boolean";
  if (typeof v === "number" && Number.isFinite(v)) return "number";
  const s = String(v).trim();
  if (!s) return "empty";
  if (/^(true|false|yes|no|y|n|0|1)$/i.test(s)) return "boolean";
  if (/^-?\d+(\.\d+)?([eE][+-]?\d+)?$/.test(s)) return "number";
  return "string";
}

/** Estimate uniqueness + value kind from attribute rows (sample). */
export function fieldUniqueness(
  field: string,
  rows: Record<string, unknown>[],
  sample = 200,
): FieldUniqueness {
  const slice = rows.slice(0, sample);
  const seen = new Set<string>();
  let nonEmpty = 0;
  let empty = 0;
  const kindCounts: Record<FieldValueKind, number> = {
    empty: 0,
    boolean: 0,
    number: 0,
    string: 0,
    mixed: 0,
  };
  for (const row of slice) {
    const v = row[field];
    const kind = classifyValue(v);
    if (kind === "empty") {
      empty += 1;
      continue;
    }
    nonEmpty += 1;
    kindCounts[kind] += 1;
    seen.add(String(v));
  }
  const total = slice.length || 1;
  if (!nonEmpty) {
    return { ratio: 0, distinct: 0, emptyRatio: empty / total, kind: "empty" };
  }
  let kind: FieldValueKind = "mixed";
  let best = 0;
  for (const k of ["string", "number", "boolean"] as FieldValueKind[]) {
    if (kindCounts[k] > best) {
      best = kindCounts[k];
      kind = k;
    }
  }
  if (best < nonEmpty * 0.7) kind = "mixed";
  return {
    ratio: seen.size / nonEmpty,
    distinct: seen.size,
    emptyRatio: empty / total,
    kind,
  };
}

/** Adjust importance from uniqueness / value kind (added to score; higher = later). */
function uniquenessPenalty(u: FieldUniqueness): number {
  if (u.kind === "empty" || u.distinct === 0) return 500;
  if (u.emptyRatio > 0.7) return 350;
  if (u.distinct <= 1) return 400;
  if (u.ratio < 0.08 && u.distinct <= 4) return 280;
  if (u.kind === "boolean" || (u.distinct <= 6 && u.ratio < 0.15)) return 180;
  if (u.kind === "string" && u.ratio > 0.45 && u.distinct > 3) return -55;
  if (u.kind === "string" && u.ratio > 0.25) return -25;
  if (u.kind === "number" && u.ratio > 0.45 && u.distinct > 3) return -20;
  if (u.kind === "number" && u.ratio > 0.25) return -5;
  return 0;
}

/**
 * Order fields for tables / inspect:
 * unique strings → unique numbers → enums/booleans → sparse/geo/ids/meta.
 */
export function rankFieldsForDisplay(
  fields: string[],
  opts?: {
    displayField?: string | null;
    rows?: Record<string, unknown>[] | null;
  },
): string[] {
  const display = (opts?.displayField || "").trim();
  const rows = opts?.rows || null;

  const uniq = new Map<string, FieldUniqueness>();
  if (rows?.length) {
    for (const f of fields) uniq.set(f, fieldUniqueness(f, rows));
  }

  return [...fields].sort((a, b) => {
    if (display) {
      if (a === display && b !== display) return -1;
      if (b === display && a !== display) return 1;
      if (
        a.toLowerCase() === display.toLowerCase() &&
        b.toLowerCase() !== display.toLowerCase()
      )
        return -1;
      if (
        b.toLowerCase() === display.toLowerCase() &&
        a.toLowerCase() !== display.toLowerCase()
      )
        return 1;
    }

    let sa = fieldImportanceScore(a);
    let sb = fieldImportanceScore(b);

    if (rows?.length) {
      const ua = uniq.get(a);
      const ub = uniq.get(b);
      if (ua && ub) {
        sa += uniquenessPenalty(ua);
        sb += uniquenessPenalty(ub);
      }
    }

    if (sa !== sb) return sa - sb;
    return a.localeCompare(b, undefined, { sensitivity: "base" });
  });
}

/**
 * Pick the best single display / label field for a layer or join side.
 * Uses catalog displayField when present, else rankFieldsForDisplay[0].
 */
export function pickDisplayField(
  fields: string[],
  opts?: {
    displayField?: string | null;
    rows?: Record<string, unknown>[] | null;
    filter?: (field: string) => boolean;
  },
): string | null {
  const list = opts?.filter ? fields.filter(opts.filter) : [...fields];
  if (!list.length) return null;
  const display = (opts?.displayField || "").trim();
  if (display) {
    const hit = list.find(
      (f) => f === display || f.toLowerCase() === display.toLowerCase(),
    );
    if (hit) return hit;
  }
  const ranked = rankFieldsForDisplay(list, {
    displayField: display || null,
    rows: opts?.rows,
  });
  return ranked[0] || null;
}

/** Label for one row using pickDisplayField (or an explicit field). */
export function labelFromRow(
  row: Record<string, unknown>,
  opts?: {
    field?: string | null;
    fields?: string[];
    displayField?: string | null;
    rows?: Record<string, unknown>[] | null;
    filter?: (field: string) => boolean;
    fallback?: string;
  },
): string {
  const fields = opts?.fields || Object.keys(row);
  const field =
    opts?.field ||
    pickDisplayField(fields, {
      displayField: opts?.displayField,
      rows: opts?.rows || [row],
      filter: opts?.filter,
    });
  if (field && row[field] != null && String(row[field]).trim()) {
    return String(row[field]).trim().slice(0, 160);
  }
  return opts?.fallback || "Feature";
}

export function isLayerAField(name: string): boolean {
  const n = String(name || "");
  if (/^b_/i.test(n)) return false;
  if (MATCH_META_RE.test(n)) return false;
  return true;
}

export function isLayerBField(name: string): boolean {
  return /^b_/i.test(String(name || ""));
}

/** @deprecated Prefer pickDisplayField + labelFromRow. */
export const FEATURE_NAME_PRIORITY = [
  "facility_name",
  "Facility_Name",
  "FacilityName",
  "FACILITY_NAME",
  "plant_name",
  "Plant_Name",
  "PlantName",
  "project_name",
  "Project_Name",
  "ProjectName",
  "site_name",
  "Site_Name",
  "display_name",
  "Display_Name",
  "common_name",
  "NAME",
  "name",
  "Name",
  "title",
  "TITLE",
  "Title",
  "label",
  "Label",
  "facility",
  "Facility",
  "plant",
  "Plant",
  "project",
  "Project",
  "Address",
  "address",
  "city",
  "City",
  "tract",
  "TRACT",
  "type",
  "TYPE",
  "id",
  "ID",
  "OBJECTID",
  "FID",
];
