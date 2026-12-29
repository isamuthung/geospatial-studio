/** Layer filter / derived-layer condition model + client rematerialization. */

export type LayerBlockKind = "catalog" | "filter";

export type LayerFilterOp =
  | "eq"
  | "neq"
  | "gt"
  | "gte"
  | "lt"
  | "lte"
  | "contains";

export type LayerFilterRule = {
  field: string;
  op: LayerFilterOp;
  value: string;
};

export type LayerCondition = {
  combine: "and" | "or";
  rules: LayerFilterRule[];
};

/** Legacy single-filter shape → condition. */
export type LayerFilter = {
  field: string;
  op: LayerFilterOp;
  value: string;
};

export function emptyCondition(): LayerCondition {
  return { combine: "and", rules: [{ field: "", op: "eq", value: "" }] };
}

export function conditionFromFilter(f: LayerFilter | null | undefined): LayerCondition {
  if (!f || !f.field) return emptyCondition();
  return {
    combine: "and",
    rules: [{ field: f.field, op: f.op || "eq", value: String(f.value ?? "") }],
  };
}

export function conditionKey(c: LayerCondition | null | undefined): string {
  if (!c) return "";
  return JSON.stringify(c);
}

/** Incomplete rules (empty field) do not constrain. */
export function usableRules(c: LayerCondition | null | undefined): LayerFilterRule[] {
  if (!c?.rules?.length) return [];
  return c.rules.filter((r) => r.field.trim().length > 0);
}

function matchRule(
  props: Record<string, unknown>,
  rule: LayerFilterRule,
): boolean {
  const raw = props[rule.field];
  const left = raw == null ? "" : String(raw);
  const right = rule.value;
  const nL = Number(left);
  const nR = Number(right);
  const bothNum = left !== "" && right !== "" && !Number.isNaN(nL) && !Number.isNaN(nR);

  switch (rule.op) {
    case "eq":
      return bothNum ? nL === nR : left.toLowerCase() === right.toLowerCase();
    case "neq":
      return bothNum ? nL !== nR : left.toLowerCase() !== right.toLowerCase();
    case "gt":
      return bothNum && nL > nR;
    case "gte":
      return bothNum && nL >= nR;
    case "lt":
      return bothNum && nL < nR;
    case "lte":
      return bothNum && nL <= nR;
    case "contains":
      return left.toLowerCase().includes(right.toLowerCase());
    default:
      return true;
  }
}

export type GeoJsonFeature = {
  type: "Feature";
  geometry: GeoJSON.Geometry | null;
  properties: Record<string, unknown> | null;
};

export type FeatureCollection = {
  type: "FeatureCollection";
  features: GeoJsonFeature[];
};

/** Rematerialize derived layer from base GeoJSON + condition. */
export function applyLayerCondition(
  fc: FeatureCollection | null | undefined,
  condition: LayerCondition | null | undefined,
): FeatureCollection {
  const empty: FeatureCollection = { type: "FeatureCollection", features: [] };
  if (!fc?.features?.length) return empty;
  const rules = usableRules(condition);
  if (!rules.length) return empty;

  const combine = condition?.combine === "or" ? "or" : "and";
  const features = fc.features.filter((f) => {
    const props = (f.properties || {}) as Record<string, unknown>;
    if (combine === "or") return rules.some((r) => matchRule(props, r));
    return rules.every((r) => matchRule(props, r));
  });
  return { type: "FeatureCollection", features };
}

export function countMatching(
  fc: FeatureCollection | null | undefined,
  condition: LayerCondition | null | undefined,
): number {
  return applyLayerCondition(fc, condition).features.length;
}

/** Cell values that sometimes leak into GeoJSON as extra property keys. */
const VALUE_LIKE_FIELD =
  /^(true|false|yes|no|insufficient|insufficent|not found|n\/a|na|null|none|unknown)$/i;

function propertyValueLabel(v: unknown): string | null {
  if (v == null || v === "") return null;
  if (typeof v === "boolean") return v ? "True" : "False";
  const s = String(v).trim();
  return s || null;
}

export function inferFieldsFromGeoJson(
  fc: FeatureCollection | null | undefined,
  sample = 40,
  opts?: { preserveOrder?: boolean },
): string[] {
  if (!fc?.features?.length) return [];
  const keyCount = new Map<string, number>();
  const valueCount = new Map<string, number>();
  const n = fc.features.length;
  for (let i = 0; i < n; i++) {
    const p = fc.features[i]!.properties || {};
    const countValues = i < sample;
    for (const [k, v] of Object.entries(p)) {
      if (!k || k.startsWith("__")) continue;
      keyCount.set(k, (keyCount.get(k) || 0) + 1);
      if (!countValues) continue;
      const label = propertyValueLabel(v);
      if (label) {
        valueCount.set(label, (valueCount.get(label) || 0) + 1);
        const folded = label.toLowerCase();
        if (folded !== label) {
          valueCount.set(folded, (valueCount.get(folded) || 0) + 1);
        }
      }
    }
  }
  const filtered = [...keyCount.keys()].filter((k) => {
    if (!VALUE_LIKE_FIELD.test(k)) return true;
    const asValue = Math.max(
      valueCount.get(k) || 0,
      valueCount.get(k.toLowerCase()) || 0,
    );
    if (asValue <= 0) return true;
    return asValue < (keyCount.get(k) || 0);
  });
  // Keys are collected in property insertion order, which mirrors the data's
  // column order. Callers that want that order (e.g. Derive) pass
  // preserveOrder; everyone else keeps the historical alphabetical listing.
  if (opts?.preserveOrder) return filtered;
  return filtered.sort((a, b) =>
    a.localeCompare(b, undefined, { sensitivity: "base" }),
  );
}
