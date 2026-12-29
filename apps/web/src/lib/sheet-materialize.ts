/**
 * Clean AI — build Values preview rows and materialize a FeatureCollection
 * for Save as layer.
 */

import type { Feature, FeatureCollection, Geometry } from "geojson";

import { convertArea, convertLength, isAreaDisplayUnit, isLengthDisplayUnit } from "@/lib/toolbox/measure";

import {
  addSheetOutputField,
  activeSheetMatchRole,
  sheetRowStatusLabel,
  sheetSessionHasVirtualStatus,
  collapseSheetCoordinateSourceFields,
  SHEET_POLYGON_OUTSIDE_LABEL,
  SHEET_POLYGON_OVERLAP_JOIN,
  SHEET_FIND_DEFAULT_MISS_LABEL,
  SHEET_PULL_ALL_CAP,
  SHEET_UNIQUE_VALUES_CAP,
  sheetIsCoordinateField,
  sheetGeometryMeasureKey,
  sheetIsLocatedAddressField,
  ensureSheetCoordinateFieldsRight,
  guessSheetPlaceFieldId,
  orderedSheetOutputFields,
  isSheetFindMetricField,
  isSheetTitleRow,
  SHEET_TITLE_ROW_ID,
  sheetShowsTitleRow,
  sheetActiveSheetName,
  isSheetLookupField,
  isCrossSheetLookupField,
  isSheetSpatialWithinField,
  type SheetDisplayFormat,
  normalizeSheetPolygonMissMode,
  normalizeSheetPolygonOverlapMode,
  type SheetColumnFillResult,
  type SheetFindCellResult,
  type SheetOutputField,
  type SheetPolygonMissMode,
  type SheetPolygonOverlapMode,
  type SheetPullMode,
  type SheetSession,
  type SheetSourceFieldMeta,
} from "@/lib/sheet-document";
import {
  createSheetFormulaEngine,
  shiftSheetFormula,
} from "@/lib/sheet-formula-eval";
import type { SheetFormulaScalar } from "@/lib/sheet-formulas/value";
import { sheetArithmeticFormulaText } from "@/lib/sheet-formulas";
import {
  sheetBundleCacheKey,
  clearSheetBundleInflight,
  sheetBundleIsNetworked,
  getSheetBundleCache,
  getSheetBundleInflight,
  markSheetBundleNetworked,
  setSheetBundleCache,
  setSheetBundleInflight,
} from "@/lib/sheet-preview-cache";
import {
  activeProjectFormat,
  formatCoordinateValue,
  formatProjectDate,
  formatProjectNumber,
  looksLikeCoordinateField,
} from "@/lib/project-format";
import {
  fetchLayerGeojson,
  type LayerGeojsonPayload,
} from "@/lib/workspace-actions";
import {
  cellPassesColumnFilter,
  sheetColumnFilterIsActive,
  sheetStackedFiltersAreActive,
} from "@/lib/sheet-column-filter";

export const SHEET_PREVIEW_LAYER_ID = "__clean_ai_preview";

function propValueForField(
  props: Record<string, unknown>,
  field: string,
): unknown {
  const want = field.trim().toLowerCase();
  if (!want) return undefined;
  if (Object.prototype.hasOwnProperty.call(props, field)) return props[field];
  for (const [k, v] of Object.entries(props)) {
    if (k.toLowerCase() === want) return v;
  }
  return undefined;
}

export function valuesFromFeatureProperties(
  features: Feature[] | undefined,
  field: string,
  mode: SheetPullMode,
  cap: number,
): { values: string[]; truncated: boolean } {
  const raw: string[] = [];
  for (const feat of features || []) {
    const props =
      feat.properties && typeof feat.properties === "object"
        ? (feat.properties as Record<string, unknown>)
        : {};
    const found = propValueForField(props, field);
    const text = found == null ? "" : String(found).trim();
    if (!text) continue;
    raw.push(text);
  }
  if (mode === "all") {
    return { values: raw.slice(0, cap), truncated: raw.length > cap };
  }
  const seen = new Set<string>();
  const out: string[] = [];
  for (const v of raw) {
    const fold = v.toLowerCase();
    if (seen.has(fold)) continue;
    seen.add(fold);
    out.push(v);
  }
  out.sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
  return { values: out.slice(0, cap), truncated: out.length > cap };
}

/** Pull a column from a clipped layer. Prefers unique-values API, then GeoJSON. */
export async function pullSheetLayerColumn(
  projectId: string,
  layerId: string,
  field: string,
  mode: SheetPullMode,
): Promise<{ values: string[]; truncated: boolean }> {
  const cap =
    mode === "all" ? SHEET_PULL_ALL_CAP : SHEET_UNIQUE_VALUES_CAP;
  try {
    const res = await fetch(
      `/api/projects/${projectId}/clean-ai/unique-values`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ layerId, field, mode }),
      },
    );
    const data = (await res.json().catch(() => ({}))) as {
      values?: string[];
      truncated?: boolean;
    };
    if (res.ok && Array.isArray(data.values)) {
      return {
        values: data.values.map((v) => String(v ?? "").trim()).filter(Boolean),
        truncated: Boolean(data.truncated),
      };
    }
  } catch {
    // Running API may not have unique-values yet — clip GeoJSON still works.
  }
  const gj = await fetchLayerGeojson(projectId, layerId);
  return valuesFromFeatureProperties(gj.features || [], field, mode, cap);
}

export type SheetMatchStatus = "matched" | "only_a" | "only_b" | "single";

export type SheetPreviewRow = {
  id: string;
  matchStatus: SheetMatchStatus;
  /** Props keyed by source key (A / B / …). */
  sourceProps: Record<string, Record<string, unknown>>;
  geometry: Geometry | null;
};

export type SheetMapFeaturePick = {
  token?: number;
  projectLayerId: string;
  featureId?: string | null;
  properties: Record<string, unknown>;
  lngLat?: [number, number];
};

/**
 * Map-only FeatureCollection for Edit Values: one feature per preview row with
 * geometry, indexed for highlight + click → row sync.
 * Prefers Latitude/Longitude fields (including Locate results) over source geom.
 */
export function buildSheetEditValuesMapData(
  rows: SheetPreviewRow[],
  session?: SheetSession | null,
): FeatureCollection {
  const features: Feature[] = [];
  for (const row of rows) {
    const fromFields = session ? sheetRowLatLon(session, row) : null;
    const geometry: Geometry | null = fromFields
      ? { type: "Point", coordinates: [fromFields.lng, fromFields.lat] }
      : row.geometry;
    if (!geometry) continue;
    const i = features.length;
    features.push({
      type: "Feature",
      geometry,
      properties: {
        __row_id: row.id,
        __feature_id: row.id,
        __i: i,
      },
    });
  }
  return { type: "FeatureCollection", features };
}

export function sheetEditValuesFocusIndex(
  data: FeatureCollection,
  focusedRowId: string | null | undefined,
): number[] {
  if (!focusedRowId) return [];
  const idx = data.features.findIndex(
    (f) => String(f.properties?.__row_id || "") === focusedRowId,
  );
  return idx >= 0 ? [idx] : [];
}

const MATCH_META = new Set([
  "a_feature_id",
  "b_feature_id",
  "match_distance_m",
  "match_distance_mi",
  "match_priority",
  "match_candidates_n",
  "match_needs_review",
  "a_layer_title",
  "b_layer_title",
  "source_a_layer_id",
  "source_b_layer_id",
  "match_distance_threshold_m",
]);

const INFER_SKIP_FIELD = /^(id|fid|objectid|gid|__)/i;

function asProps(raw: unknown): Record<string, unknown> {
  return raw && typeof raw === "object" && !Array.isArray(raw)
    ? (raw as Record<string, unknown>)
    : {};
}

function splitMatchedProps(props: Record<string, unknown>): {
  a: Record<string, unknown>;
  b: Record<string, unknown>;
} {
  const a: Record<string, unknown> = {};
  const b: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(props)) {
    if (MATCH_META.has(k) || k.startsWith("__")) {
      if (
        k === "__square_feet" ||
        k === "__square_meters" ||
        k === "__length_feet" ||
        k === "__length_meters" ||
        k === "__perimeter_feet" ||
        k === "__perimeter_meters"
      ) {
        a[k] = v;
      }
      continue;
    }
    if (k.startsWith("b_")) {
      b[k.slice(2)] = v;
    } else {
      a[k] = v;
    }
  }
  return { a, b };
}

function geometrySourceKey(session: SheetSession): string {
  if (session.join.kind === "none") {
    return session.sources[0]?.key || "A";
  }
  return session.join.geometrySourceKey || "A";
}

function activeSourceKeyForRow(
  row: SheetPreviewRow,
  session?: SheetSession | null,
): string {
  if (row.matchStatus === "only_a") return "A";
  if (row.matchStatus === "only_b") return "B";
  if (session) return geometrySourceKey(session);
  return "A";
}

const LAT_PROP =
  /^(lat|latitude|fac_?lat|y|point_y|cent_?lat)$/i;
const LON_PROP =
  /^(lon|lng|long|longitude|fac_?long|fac_?lng|x|point_x|cent_?lon|cent_?lng)$/i;

function coordKindForField(field: SheetOutputField): "lat" | "lon" | null {
  if (field.geoRole === "lat" || field.geoRole === "lon") return field.geoRole;
  const name = field.name.trim();
  const alias = (field.alias || "").trim();
  if (LON_PROP.test(name) || LON_PROP.test(alias)) return "lon";
  if (LAT_PROP.test(name) || LAT_PROP.test(alias)) return "lat";
  return null;
}

function pickCoordFromProps(
  props: Record<string, unknown>,
  kind: "lat" | "lon",
): string | number | boolean | null {
  const re = kind === "lat" ? LAT_PROP : LON_PROP;
  for (const [k, raw] of Object.entries(props)) {
    if (!re.test(k)) continue;
    if (raw === null || raw === undefined || raw === "") continue;
    if (typeof raw === "boolean" || typeof raw === "number") return raw;
    return raw as string | number | boolean;
  }
  return null;
}

function asFiniteNumber(raw: unknown): number | null {
  if (typeof raw === "number" && Number.isFinite(raw)) return raw;
  if (typeof raw === "string" && raw.trim()) {
    const n = Number(raw);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

/**
 * Resolve New Dataset lat/lon for a preview row (manual → mapped fields →
 * Point geometry). Used for Edit Values “view on map”.
 */
export function sheetRowLatLon(
  session: SheetSession,
  row: SheetPreviewRow,
  opts?: { geometryFallback?: boolean },
): { lng: number; lat: number } | null {
  let lat: number | null = null;
  let lng: number | null = null;
  for (const field of session.outputFields) {
    const kind = coordKindForField(field);
    if (!kind) continue;
    const n = asFiniteNumber(
      resolveSheetCellValue(
        field,
        row,
        session.manualValues,
        session.aiSuggestions,
        session,
      ),
    );
    if (n == null) continue;
    if (kind === "lat") lat = n;
    else lng = n;
  }
  if (lat != null && lng != null) return { lng, lat };

  if (opts?.geometryFallback === false) return null;

  const g = row.geometry;
  if (g && g.type === "Point" && Array.isArray(g.coordinates)) {
    const [x, y] = g.coordinates;
    if (typeof x === "number" && typeof y === "number" &&
        Number.isFinite(x) && Number.isFinite(y)) {
      return { lng: x, lat: y };
    }
  }
  return null;
}

function readSheetMeasureProp(row: SheetPreviewRow, key: string): number | null {
  for (const props of Object.values(row.sourceProps)) {
    const raw = props[key];
    if (typeof raw === "number" && Number.isFinite(raw)) return raw;
    if (typeof raw === "string" && raw.trim()) {
      const parsed = Number(raw);
      if (Number.isFinite(parsed)) return parsed;
    }
  }
  return null;
}

function sheetFeatureId(row: SheetPreviewRow): string {
  for (const props of Object.values(row.sourceProps || {})) {
    const raw = props?.__feature_id ?? props?.feature_id;
    if (raw != null && String(raw).trim()) return String(raw).trim();
  }
  const match = /^single:([^:]+)/.exec(row.id);
  const fromRow = match?.[1] || "";
  // 0, 1, 2… are rebuild indexes. A stored measurement is keyed by the feature id.
  if (fromRow && !/^\d+$/.test(fromRow)) return fromRow;
  return "";
}

export function resolveSheetCellValue(
  field: SheetOutputField,
  row: SheetPreviewRow,
  manualValues: SheetSession["manualValues"],
  aiSuggestions?: SheetSession["aiSuggestions"],
  session?: SheetSession | null,
): string | number | boolean | null {
  // Calculate stores each result on single:<feature id>. A later row rebuild
  // can change the row id; the feature id still finds the stored text.
  if (
    manualValues &&
    field.sources.length === 0 &&
    field.valueRule?.kind === "manual"
  ) {
    const featureId = sheetFeatureId(row);
    if (featureId) {
      const stored = manualValues[`single:${featureId}`]?.[field.id];
      if (stored !== undefined && stored !== null && stored !== "") return stored;
    }
  }
  const manual = manualValues?.[row.id]?.[field.id];
  if (manual !== undefined) return manual;

  const suggestion = aiSuggestions?.[row.id]?.[field.id];
  if (suggestion !== undefined && suggestion !== "") return suggestion;

  if (session?.statusFieldId && field.id === session.statusFieldId) {
    return sheetRowStatusLabel(row, activeSheetMatchRole(session));
  }

  const rule = field.valueRule?.kind || "passthrough";
  if (rule === "constant" && field.valueRule?.kind === "constant") {
    return field.valueRule.value;
  }
  if (rule === "by_match_status" && field.valueRule?.kind === "by_match_status") {
    const status = row.matchStatus;
    if (
      status === "matched" ||
      status === "only_a" ||
      status === "only_b"
    ) {
      if (field.valueRule.when.includes(status)) {
        return field.valueRule.value;
      }
    }
    const otherwise = field.valueRule.otherwise;
    return otherwise === undefined ? null : otherwise;
  }

  if (rule === "find_metric_source" && field.valueRule?.kind === "find_metric_source") {
    const url =
      session?.findResults?.[row.id]?.[field.valueRule.answerFieldId]?.url;
    return url || null;
  }

  if (rule === "polygon_area") {
    const unit =
      field.valueRule?.kind === "polygon_area" && isAreaDisplayUnit(field.valueRule.unit)
        ? field.valueRule.unit
        : "ft2";
    return convertArea(
      readSheetMeasureProp(row, "__square_feet"),
      readSheetMeasureProp(row, "__square_meters"),
      unit,
    );
  }

  if (rule === "geometry_length" && field.valueRule?.kind === "geometry_length") {
    const edge = field.valueRule.edge === "perimeter" ? "perimeter" : "length";
    const unit = isLengthDisplayUnit(field.valueRule.unit) ? field.valueRule.unit : "ft";
    return convertLength(
      readSheetMeasureProp(row, `__${edge}_feet`),
      readSheetMeasureProp(row, `__${edge}_meters`),
      unit,
    );
  }

  const preferred = activeSourceKeyForRow(row, session);
  const orderedSources = [...field.sources].sort((a, b) => {
    if (a.sourceKey === preferred && b.sourceKey !== preferred) return -1;
    if (b.sourceKey === preferred && a.sourceKey !== preferred) return 1;
    return 0;
  });

  for (const src of orderedSources) {
    const props = row.sourceProps[src.sourceKey] || {};
    const raw = props[src.field];
    if (raw === null || raw === undefined || raw === "") continue;
    if (typeof raw === "boolean" || typeof raw === "number") return raw;
    return raw as string | number | boolean;
  }

  // Only-B (and only-A / matched) coord columns: fill from the active side's
  // lat/lon props even when New Dataset mapped a different source's field name.
  const kind = coordKindForField(field);
  if (kind) {
    const active = preferred;
    const picked = pickCoordFromProps(row.sourceProps[active] || {}, kind);
    if (picked !== null) return picked;
  }

  return null;
}

export function formatSheetCellDisplay(
  value: string | number | boolean | null,
  field?: SheetOutputField,
): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "boolean") {
    if (
      field?.valueRule?.kind === "find_metric" &&
      field.valueRule.booleanFormat === "yes_no"
    ) {
      return value ? "Yes" : "No";
    }
    return value ? "True" : "False";
  }
  if (typeof value === "string") {
    const lower = value.trim().toLowerCase();
    if (
      field?.valueRule?.kind === "find_metric" &&
      field.valueRule.booleanFormat === "yes_no"
    ) {
      if (lower === "true" || lower === "yes") return "Yes";
      if (lower === "false" || lower === "no") return "No";
    }
    if (lower === "true") return "True";
    if (lower === "false") return "False";
    const dated = formatProjectDate(value, activeProjectFormat().numberDateFormat);
    if (dated) return dated;
  }
  const fmt = activeProjectFormat();
  const fieldName = field?.name || field?.id;
  if (
    typeof value === "number" &&
    Number.isFinite(value)
  ) {
    if (fmt.coordinateDisplay === "dms" && looksLikeCoordinateField(fieldName)) {
      return formatCoordinateValue(value, fieldName, "dms");
    }
    if (field?.valueRule?.kind === "number_format") {
      return formatProjectNumber(value, fmt.numberDateFormat, field.valueRule.decimals);
    }
    return formatProjectNumber(value, fmt.numberDateFormat);
  }
  if (
    typeof value === "string" &&
    /^-?\d+(\.\d+)?$/.test(value.trim())
  ) {
    const n = Number(value);
    if (Number.isFinite(n)) {
      if (fmt.coordinateDisplay === "dms" && looksLikeCoordinateField(fieldName)) {
        return formatCoordinateValue(n, fieldName, "dms");
      }
      return formatProjectNumber(n, fmt.numberDateFormat);
    }
  }
  return String(value);
}

/**
 * Grid / filter / Derive appearance. `decimals` rounds the number (0.014 → 0.01
 * at 2 places). Percent, financial, and scientific keep their markers.
 */
export function formatSheetShownNumber(
  value: string | number | boolean | null,
  format: SheetDisplayFormat | null | undefined,
  decimals: number | null | undefined,
  fallback: string,
): string {
  const shown = formatSheetByDisplayFormat(value, format, fallback);
  if (decimals == null || !Number.isFinite(decimals)) return shown;
  const n = coerceSheetDisplayNumber(value);
  if (n == null) return shown;
  const d = Math.max(0, Math.min(10, Math.floor(decimals)));
  if (format === "text") return shown;
  if (format === "percent") return `${(n * 100).toFixed(d)}%`;
  if (format === "scientific") return n.toExponential(d);
  if (format === "financial") {
    const abs = Math.abs(n).toLocaleString("en-US", {
      minimumFractionDigits: d,
      maximumFractionDigits: d,
    });
    return n < 0 ? `($${abs})` : `$${abs}`;
  }
  return n.toLocaleString("en-US", {
    minimumFractionDigits: d,
    maximumFractionDigits: d,
  });
}

/** Rounded number for Derive / export when a column has a decimal setting. */
export function roundSheetExportNumber(
  value: string | number | boolean | null,
  decimals: number | null | undefined,
): string | number | boolean | null {
  if (decimals == null || !Number.isFinite(decimals)) return value;
  const n = coerceSheetDisplayNumber(value);
  if (n == null) return value;
  const d = Math.max(0, Math.min(10, Math.floor(decimals)));
  return Number(n.toFixed(d));
}

function coerceSheetDisplayNumber(
  value: string | number | boolean | null,
): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value !== "string") return null;
  const t = value.trim().replace(/,/g, "");
  if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(t)) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

function trimSheetFraction(n: number, digits: number): string {
  const rounded = Number(n.toFixed(digits));
  if (Object.is(rounded, -0)) return "0";
  return String(rounded);
}

/**
 * Display-only. A number becomes Text, Number, Percentage, Financial, or
 * Scientific. Anything else keeps `fallback` (the cell's ordinary text).
 * Percentage treats the stored number as a fraction: 0.05 → 5%.
 */
export function formatSheetByDisplayFormat(
  value: string | number | boolean | null,
  format: SheetDisplayFormat | null | undefined,
  fallback: string,
): string {
  if (!format) return fallback;
  if (value === null || value === undefined || value === "") return "";
  const n = coerceSheetDisplayNumber(value);
  if (n == null) return fallback;
  if (format === "text") {
    if (Number.isInteger(n)) return String(n);
    return String(Number(n.toPrecision(12)));
  }
  if (format === "number") {
    const digits = Number.isInteger(n) ? 0 : Math.abs(n) >= 100 ? 2 : 4;
    return n.toLocaleString("en-US", {
      maximumFractionDigits: digits,
      minimumFractionDigits: 0,
    });
  }
  if (format === "percent") return `${trimSheetFraction(n * 100, 2)}%`;
  if (format === "financial") {
    const abs = Math.abs(n).toLocaleString("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
    return n < 0 ? `($${abs})` : `$${abs}`;
  }
  return n.toExponential(2).replace("e", "E");
}

/** Raw source-side string for AI suggest / fuse (ignores suggestions/manual). */
export function rawSheetSourceStrings(
  field: SheetOutputField,
  row: SheetPreviewRow,
): { a: string; b: string; joined: string } {
  const vals: string[] = [];
  for (const src of field.sources) {
    const props = row.sourceProps[src.sourceKey] || {};
    const raw = props[src.field];
    if (raw === null || raw === undefined || raw === "") {
      vals.push("");
    } else {
      vals.push(String(raw));
    }
  }
  return {
    a: vals[0] || "",
    b: vals[1] || "",
    joined: vals.find((v) => v !== "") || "",
  };
}

function featureById(
  fc: FeatureCollection | null | undefined,
  featureId: string,
): Feature | null {
  if (!fc?.features?.length || !featureId) return null;
  for (const f of fc.features) {
    if (String(f.id) === featureId) return f;
    const props = asProps(f.properties);
    if (String(props.__feature_id || "") === featureId) return f;
  }
  return null;
}

function geometryPoint(g: Geometry | null | undefined): {
  lng: number;
  lat: number;
} | null {
  if (!g) return null;
  const walk = (coords: unknown): { lng: number; lat: number } | null => {
    if (!Array.isArray(coords) || coords.length === 0) return null;
    if (typeof coords[0] === "number" && typeof coords[1] === "number") {
      if (Number.isFinite(coords[0]) && Number.isFinite(coords[1])) {
        return { lng: coords[0], lat: coords[1] };
      }
      return null;
    }
    return walk(coords[0]);
  };
  if ("coordinates" in g) return walk(g.coordinates);
  return null;
}

function fillCoordIfEmpty(
  props: Record<string, unknown>,
  keys: string[],
  value: number,
) {
  const occupied = keys.some((k) => {
    const raw = props[k];
    return raw !== null && raw !== undefined && raw !== "";
  });
  if (occupied) return;
  const key = keys[0];
  if (key) props[key] = value;
}

function hasDataProps(props: Record<string, unknown> | undefined): boolean {
  if (!props) return false;
  for (const name of Object.keys(props)) {
    if (!name || name.startsWith("__") || MATCH_META.has(name)) continue;
    if (INFER_SKIP_FIELD.test(name)) continue;
    return true;
  }
  return false;
}

function pointIndexKey(lng: number, lat: number): string {
  return `${lng.toFixed(6)},${lat.toFixed(6)}`;
}

function indexFeaturesByPoint(
  fc: FeatureCollection | null | undefined,
): Map<string, Feature> {
  const out = new Map<string, Feature>();
  for (const f of fc?.features || []) {
    const ll = geometryPoint(f.geometry as Geometry | null);
    if (!ll) continue;
    const k = pointIndexKey(ll.lng, ll.lat);
    if (!out.has(k)) out.set(k, f);
  }
  return out;
}

function propsFromLayerFeature(
  geojsonByLayerId: Record<string, FeatureCollection | null | undefined>,
  layerId: string | undefined,
  featureId: string,
  pointIndex?: Map<string, Feature>,
  geometry?: Geometry | null,
): Record<string, unknown> {
  if (layerId && featureId) {
    const hit = featureById(geojsonByLayerId[layerId], featureId);
    if (hit) return asProps(hit.properties);
  }
  if (pointIndex && geometry) {
    const ll = geometryPoint(geometry);
    if (ll) {
      const hit = pointIndex.get(pointIndexKey(ll.lng, ll.lat));
      if (hit) return asProps(hit.properties);
    }
  }
  return {};
}

function featureSid(f: Feature): string {
  const props = asProps(f.properties);
  return String(
    f.id ??
      props.__feature_id ??
      props.b_feature_id ??
      props.a_feature_id ??
      "",
  );
}

/** Only-A / Only-B copies (not matched pairs, which have both ids + match_*). */
function isOnlySideFeature(f: Feature, side: "a" | "b"): boolean {
  const p = asProps(f.properties);
  if (p.match_distance_m != null || p.match_candidates_n != null) return false;
  if (side === "b") return Boolean(p.b_feature_id) && !p.a_feature_id;
  return Boolean(p.a_feature_id) && !p.b_feature_id;
}

function scanBundleForOnlySide(
  bundle: Record<string, FeatureCollection | null | undefined>,
  side: "a" | "b",
): Feature[] {
  const out: Feature[] = [];
  const seen = new Set<string>();
  for (const fc of Object.values(bundle)) {
    for (const f of fc?.features || []) {
      if (!isOnlySideFeature(f, side)) continue;
      const id = featureSid(f) || `scan-${out.length}`;
      if (seen.has(id)) continue;
      seen.add(id);
      out.push(f);
    }
  }
  return out;
}

/**
 * Prefer the Only-A / Only-B layer. If that GeoJSON is empty (common for
 * Just B), recover unmatched rows from the original source, then scan every
 * loaded collection for only-side copies under a different layer id.
 */
function onlySideFeatures(
  only: Feature[],
  source: FeatureCollection | null | undefined,
  matchedIds: Set<string>,
  side: "a" | "b",
  bundle: Record<string, FeatureCollection | null | undefined>,
): Feature[] {
  if (only.length) return only;
  const scanned = scanBundleForOnlySide(bundle, side);
  if (scanned.length) return scanned;
  const out: Feature[] = [];
  for (const f of source?.features || []) {
    const props = asProps(f.properties);
    const id = featureSid(f);
    const alt = String(
      side === "b" ? props.b_feature_id || "" : props.a_feature_id || "",
    );
    if ((id && matchedIds.has(id)) || (alt && matchedIds.has(alt))) continue;
    out.push(f);
  }
  return out;
}

function fillSparseSide(
  existing: Record<string, unknown>,
  incoming: Record<string, unknown>,
): Record<string, unknown> {
  if (!hasDataProps(incoming)) return existing;
  if (hasDataProps(existing)) return existing;
  return { ...incoming, ...existing };
}

/** Copy Point (or first vertex) into lat/lon props so every match row has coords. */
function withInjectedPointCoords(row: SheetPreviewRow): SheetPreviewRow {
  const ll = geometryPoint(row.geometry);
  if (!ll) return row;
  const sides =
    row.matchStatus === "matched"
      ? (["A", "B"] as const)
      : row.matchStatus === "only_b"
        ? (["B"] as const)
        : (["A"] as const);
  const sourceProps = { ...row.sourceProps };
  for (const side of sides) {
    const props = { ...(sourceProps[side] || {}) };
    fillCoordIfEmpty(props, ["latitude", "lat"], ll.lat);
    fillCoordIfEmpty(props, ["longitude", "lng", "lon", "long"], ll.lng);
    sourceProps[side] = props;
  }
  return { ...row, sourceProps };
}

/** Column names from in-memory GeoJSON and/or catalog field aliases. */
export function inferSheetSourceFieldsFromGeojson(
  fc: FeatureCollection | null | undefined,
  aliases?: Record<string, string> | null,
): SheetSourceFieldMeta[] {
  const bag = new Map<string, SheetSourceFieldMeta>();
  if (aliases) {
    for (const [name, alias] of Object.entries(aliases)) {
      const n = String(name || "").trim();
      if (
        !n ||
        n.startsWith("__") ||
        INFER_SKIP_FIELD.test(n) ||
        MATCH_META.has(n)
      ) {
        continue;
      }
      bag.set(n, {
        name: n,
        alias: (alias || n).trim() || n,
        type: "string",
      });
    }
  }
  for (const f of fc?.features || []) {
    const props = asProps(f.properties);
    for (const [name, value] of Object.entries(props)) {
      if (
        !name ||
        name.startsWith("__") ||
        INFER_SKIP_FIELD.test(name) ||
        MATCH_META.has(name) ||
        bag.has(name)
      ) {
        continue;
      }
      bag.set(name, {
        name,
        alias: name,
        type: typeof value === "number" ? "number" : "string",
      });
    }
    if (bag.size >= 80) break;
  }
  return collapseSheetCoordinateSourceFields([...bag.values()]);
}

/**
 * Union of A/B property keys on match-result rows — used to seed the Results
 * sheet when the attributes API does not return source schemas.
 */
export function inferSheetSourceFieldsFromPreviewRows(
  rows: SheetPreviewRow[],
): Record<string, SheetSourceFieldMeta[]> {
  const maps: Record<string, Map<string, SheetSourceFieldMeta>> = {
    A: new Map(),
    B: new Map(),
  };
  for (const row of rows) {
    for (const side of ["A", "B"] as const) {
      const props = row.sourceProps[side] || {};
      const bag = maps[side]!;
      for (const [name, value] of Object.entries(props)) {
        if (!name || name.startsWith("__") || INFER_SKIP_FIELD.test(name)) {
          continue;
        }
        if (MATCH_META.has(name) || bag.has(name)) continue;
        bag.set(name, {
          name,
          alias: name,
          type: typeof value === "number" ? "number" : "string",
        });
      }
    }
  }
  return {
    A: collapseSheetCoordinateSourceFields([...maps.A.values()]),
    B: collapseSheetCoordinateSourceFields([...maps.B.values()]),
  };
}

function namesToSourceMeta(names: string[]): SheetSourceFieldMeta[] {
  const out: SheetSourceFieldMeta[] = [];
  const seen = new Set<string>();
  for (const raw of names) {
    const name = String(raw || "").trim();
    if (
      !name ||
      name.startsWith("__") ||
      MATCH_META.has(name) ||
      INFER_SKIP_FIELD.test(name) ||
      seen.has(name)
    ) {
      continue;
    }
    seen.add(name);
    out.push({ name, alias: name, type: "string" });
  }
  return out;
}

/**
 * Split matched-layer attribute names into A vs B (`b_` prefix) for schema seed.
 */
export function partitionMatchAnalysisFieldNames(names: string[]): {
  A: SheetSourceFieldMeta[];
  B: SheetSourceFieldMeta[];
} {
  const aNames: string[] = [];
  const bNames: string[] = [];
  for (const raw of names) {
    const name = String(raw || "").trim();
    if (!name || name.startsWith("__") || MATCH_META.has(name)) continue;
    if (name.startsWith("b_")) {
      const rest = name.slice(2);
      if (rest) bNames.push(rest);
    } else {
      aNames.push(name);
    }
  }
  return {
    A: collapseSheetCoordinateSourceFields(namesToSourceMeta(aNames)),
    B: collapseSheetCoordinateSourceFields(namesToSourceMeta(bNames)),
  };
}

export function mergeSheetSourceFieldMeta(
  ...lists: Array<SheetSourceFieldMeta[] | undefined>
): SheetSourceFieldMeta[] {
  const out: SheetSourceFieldMeta[] = [];
  const seen = new Set<string>();
  for (const list of lists) {
    for (const f of list || []) {
      if (!f?.name || seen.has(f.name)) continue;
      seen.add(f.name);
      out.push(f);
    }
  }
  return out;
}

/** True when cached match rows are missing Just B or have no A/B attributes. */
export function sheetMatchPreviewNeedsRebuild(
  session: SheetSession,
  rows: SheetPreviewRow[],
  hints?: Record<string, FeatureCollection | null | undefined>,
): boolean {
  if (session.join.kind !== "match_analysis") return false;
  const hasOnlyB = rows.some((r) => r.matchStatus === "only_b");
  const onlyBHint = hints?.[session.join.onlyBLayerId]?.features?.length ?? 0;
  if (onlyBHint > 0 && !hasOnlyB) return true;
  if (!hasOnlyB && hints && scanBundleForOnlySide(hints, "b").length) {
    return true;
  }
  const inferred = inferSheetSourceFieldsFromPreviewRows(rows);
  if (inferred.A?.length || inferred.B?.length) return false;
  const ids = [
    session.join.matchedLayerId,
    session.join.onlyALayerId,
    session.join.onlyBLayerId,
    ...session.sources.map((s) => s.projectLayerId),
  ];
  for (const id of ids) {
    for (const f of hints?.[id]?.features || []) {
      if (hasDataProps(asProps(f.properties))) return true;
    }
  }
  return false;
}

function mergeGeojsonHints(
  bundle: Record<string, FeatureCollection | null>,
  hints?: Record<string, FeatureCollection | null | undefined>,
): Record<string, FeatureCollection | null> {
  if (!hints) return bundle;
  const out = { ...bundle };
  for (const [id, fc] of Object.entries(hints)) {
    if (!id || !fc?.features?.length) continue;
    const cur = out[id]?.features?.length ?? 0;
    if (fc.features.length >= cur) out[id] = fc;
  }
  return out;
}

/** Build preview rows from loaded GeoJSON keyed by projectLayerId. */
export function buildSheetPreviewRows(
  session: SheetSession,
  geojsonByLayerId: Record<string, FeatureCollection | null | undefined>,
  opts?: { limit?: number },
): SheetPreviewRow[] {
  const geomKey = geometrySourceKey(session);
  const byKey = Object.fromEntries(
    session.sources.map((s) => [s.key, s.projectLayerId]),
  );

  if (session.join.kind === "match_analysis") {
    const matched =
      geojsonByLayerId[session.join.matchedLayerId]?.features || [];
    const onlyARaw =
      geojsonByLayerId[session.join.onlyALayerId]?.features || [];
    const onlyBRaw =
      geojsonByLayerId[session.join.onlyBLayerId]?.features || [];
    const aLayerId =
      session.join.sourceALayerId ||
      byKey.A ||
      String(asProps(matched[0]?.properties).source_a_layer_id || "");
    const bLayerId =
      session.join.sourceBLayerId ||
      byKey.B ||
      String(asProps(matched[0]?.properties).source_b_layer_id || "");
    const matchedAIds = new Set<string>();
    const matchedBIds = new Set<string>();
    for (const f of matched) {
      const props = asProps(f.properties);
      const aId = String(props.a_feature_id || "");
      const bId = String(props.b_feature_id || "");
      if (aId) matchedAIds.add(aId);
      if (bId) matchedBIds.add(bId);
    }
    const onlyA = onlySideFeatures(
      onlyARaw,
      geojsonByLayerId[aLayerId],
      matchedAIds,
      "a",
      geojsonByLayerId,
    );
    const onlyB = onlySideFeatures(
      onlyBRaw,
      geojsonByLayerId[bLayerId],
      matchedBIds,
      "b",
      geojsonByLayerId,
    );
    const aByPoint = indexFeaturesByPoint(geojsonByLayerId[aLayerId]);
    const bByPoint = indexFeaturesByPoint(geojsonByLayerId[bLayerId]);
    const rows: SheetPreviewRow[] = [];
    const limit = opts?.limit;
    const role = activeSheetMatchRole(session);
    const wantMatched = !role || role === "matched";
    const wantA = !role || role === "only_a";
    const wantB = !role || role === "only_b";
    const atCap = () => limit != null && rows.length >= limit;

    if (wantMatched) for (const f of matched) {
      if (atCap()) break;
      const props = asProps(f.properties);
      const { a, b } = splitMatchedProps(props);
      const aId = String(props.a_feature_id || f.id || "");
      const bId = String(props.b_feature_id || "");
      let geometry = (f.geometry as Geometry | null) ?? null;
      if (!geometry && geomKey === "A" && aLayerId && aId) {
        geometry =
          (featureById(geojsonByLayerId[aLayerId], aId)?.geometry as
            | Geometry
            | null) || null;
      } else if (!geometry && geomKey === "B" && bLayerId && bId) {
        geometry =
          (featureById(geojsonByLayerId[bLayerId], bId)?.geometry as
            | Geometry
            | null) || null;
      }
      rows.push(
        withInjectedPointCoords({
          id: `match:${aId}:${bId}`,
          matchStatus: "matched",
          sourceProps: {
            A: fillSparseSide(
              a,
              propsFromLayerFeature(
                geojsonByLayerId,
                aLayerId,
                aId,
                aByPoint,
                geometry,
              ),
            ),
            B: fillSparseSide(
              b,
              propsFromLayerFeature(
                geojsonByLayerId,
                bLayerId,
                bId,
                bByPoint,
                geometry,
              ),
            ),
          },
          geometry,
        }),
      );
    }

    if (wantA) for (const f of onlyA) {
      if (atCap()) break;
      const props = asProps(f.properties);
      const fid = String(f.id ?? props.__feature_id ?? "");
      const origId = String(props.a_feature_id || fid);
      const geometry =
        ((f.geometry as Geometry | null) ?? null) ||
        ((featureById(geojsonByLayerId[aLayerId], origId)?.geometry as
          | Geometry
          | null) || null);
      rows.push(
        withInjectedPointCoords({
          id: `only_a:${fid}`,
          matchStatus: "only_a",
          sourceProps: {
            A: fillSparseSide(
              props,
              propsFromLayerFeature(
                geojsonByLayerId,
                aLayerId,
                origId,
                aByPoint,
                geometry,
              ),
            ),
            B: {},
          },
          geometry,
        }),
      );
    }

    if (wantB) for (const f of onlyB) {
      if (atCap()) break;
      const props = asProps(f.properties);
      const fid = String(f.id ?? props.__feature_id ?? "");
      const origId = String(props.b_feature_id || fid);
      const geometry =
        ((f.geometry as Geometry | null) ?? null) ||
        ((featureById(geojsonByLayerId[bLayerId], origId)?.geometry as
          | Geometry
          | null) || null);
      rows.push(
        withInjectedPointCoords({
          id: `only_b:${fid}`,
          matchStatus: "only_b",
          sourceProps: {
            A: {},
            B: fillSparseSide(
              props,
              propsFromLayerFeature(
                geojsonByLayerId,
                bLayerId,
                origId,
                bByPoint,
                geometry,
              ),
            ),
          },
          geometry,
        }),
      );
    }

    return filterExcludedSheetRows(session, rows);
  }

  if (!session.sources.length) {
    const ids = (session.workbookRowIds || []).slice(
      0,
      opts?.limit ?? undefined,
    );
    const stored = session.workbookGeometries || {};
    const workbookRows: SheetPreviewRow[] = ids.map((id) => {
      const stub: SheetPreviewRow = {
        id,
        matchStatus: "single",
        sourceProps: {},
        geometry: stored[id] ?? null,
      };
      if (stub.geometry) return stub;
      const ll = sheetRowLatLon(session, stub, { geometryFallback: false });
      if (!ll) return stub;
      return {
        ...stub,
        geometry: {
          type: "Point",
          coordinates: [ll.lng, ll.lat],
        },
      };
    });
    return filterExcludedSheetRows(session, workbookRows);
  }

  // Single source (or multi without match pairing): rows from primary / geom source.
  const primaryKey =
    session.sources.find((s) => s.key === geomKey)?.key ||
    session.sources[0]?.key;
  if (!primaryKey) return [];
  const layerId = byKey[primaryKey];
  if (!layerId) return [];
  const features = geojsonByLayerId[layerId]?.features || [];
  const sheetRole = activeSheetMatchRole(session);
  const take =
    opts?.limit != null ? features.slice(0, opts.limit) : features;
  const seenIds = new Set<string>();
  const singleRows = take.map((f, i) => {
    const props = asProps(f.properties);
    const rawId = f.id ?? props.__feature_id ?? props.feature_id;
    const fid =
      rawId != null && String(rawId).trim() !== "" ? String(rawId).trim() : "";
    const stable = fid || String(i);
    let id = `single:${stable}`;
    if (seenIds.has(id)) id = `single:${stable}:${i}`;
    seenIds.add(id);
    const stamped = fid ? { ...props, __feature_id: fid } : props;
    const sourceProps: Record<string, Record<string, unknown>> = {};
    for (const s of session.sources) {
      sourceProps[s.key] = s.key === primaryKey ? stamped : {};
    }
    return {
      id,
      matchStatus: sheetRole || ("single" as const),
      sourceProps,
      geometry: (f.geometry as Geometry | null) ?? null,
    };
  });
  return filterExcludedSheetRows(session, singleRows);
}

function filterExcludedSheetRows(
  session: SheetSession,
  rows: SheetPreviewRow[],
): SheetPreviewRow[] {
  const excluded = session.excludedRowIds;
  if (!excluded?.length) return rows;
  const set = new Set(excluded);
  return rows.filter((r) => !set.has(r.id));
}

/** True when cached preview rows already include every row the bundle can build. */
export function sheetPreviewCacheCoversBundle(
  session: SheetSession,
  cached: SheetPreviewRow[] | null | undefined,
  bundle: Record<string, FeatureCollection | null | undefined>,
): boolean {
  if (!cached?.length) return false;
  const probe = buildSheetPreviewRows(session, bundle, {
    limit: cached.length + 1,
  });
  return probe.length <= cached.length;
}

/** True when the cache has the rows but dropped shapes the bundle still has. */
export function sheetPreviewCacheDropsShapes(
  session: SheetSession,
  cached: SheetPreviewRow[] | null | undefined,
  bundle: Record<string, FeatureCollection | null | undefined>,
): boolean {
  if (!cached?.length || cached.some((row) => row.geometry)) return false;
  const probe = buildSheetPreviewRows(session, bundle, {
    limit: Math.min(cached.length, 8),
  });
  return probe.some((row) => row.geometry);
}

/**
 * Map click → Dataset AI preview row id (table reverse-highlight).
 * Recognizes New Dataset preview overlay, match / only-A / only-B layers, and sources.
 */
export function matchSheetPreviewRowFromMapPick(
  session: SheetSession,
  rows: SheetPreviewRow[],
  pick: SheetMapFeaturePick,
): string | null {
  if (!rows.length || !pick.projectLayerId) return null;
  const props = pick.properties || {};

  // Edit Values New Dataset overlay — pick carries __row_id.
  if (pick.projectLayerId === SHEET_PREVIEW_LAYER_ID) {
    const id = String(
      props.__row_id || pick.featureId || props.__feature_id || "",
    );
    return id && rows.some((r) => r.id === id) ? id : null;
  }

  const fid = String(
    pick.featureId ||
      props.__feature_id ||
      (props.id != null ? props.id : "") ||
      "",
  );

  if (session.join.kind === "match_analysis") {
    const join = session.join;
    const aLayerId = session.sources.find((s) => s.key === "A")?.projectLayerId;
    const bLayerId = session.sources.find((s) => s.key === "B")?.projectLayerId;

    if (pick.projectLayerId === join.matchedLayerId) {
      const aId = String(props.a_feature_id || "");
      const bId = String(props.b_feature_id || "");
      const id = `match:${aId}:${bId}`;
      if (rows.some((r) => r.id === id)) return id;
      const fuzzy = rows.find(
        (r) =>
          r.matchStatus === "matched" &&
          (aId ? r.id.includes(`match:${aId}:`) : false) &&
          (bId ? r.id.endsWith(`:${bId}`) : true),
      );
      return fuzzy?.id ?? null;
    }

    if (
      pick.projectLayerId === join.onlyALayerId ||
      pick.projectLayerId === aLayerId
    ) {
      if (!fid) return null;
      const only = `only_a:${fid}`;
      if (rows.some((r) => r.id === only)) return only;
      const matched = rows.find(
        (r) =>
          r.matchStatus === "matched" && r.id.startsWith(`match:${fid}:`),
      );
      return matched?.id ?? null;
    }

    if (
      pick.projectLayerId === join.onlyBLayerId ||
      pick.projectLayerId === bLayerId
    ) {
      if (!fid) return null;
      const only = `only_b:${fid}`;
      if (rows.some((r) => r.id === only)) return only;
      const matched = rows.find(
        (r) =>
          r.matchStatus === "matched" &&
          r.id.startsWith("match:") &&
          r.id.endsWith(`:${fid}`),
      );
      return matched?.id ?? null;
    }

    return null;
  }

  const geomKey = geometrySourceKey(session);
  const primary =
    session.sources.find((s) => s.key === geomKey) || session.sources[0];
  if (!primary || pick.projectLayerId !== primary.projectLayerId) return null;
  if (!fid) return null;
  const id = `single:${fid}`;
  return rows.some((r) => r.id === id) ? id : null;
}

/** True when a map layer is part of this Dataset AI session’s join/sources. */
export function sheetSessionOwnsMapLayer(
  session: SheetSession,
  projectLayerId: string,
): boolean {
  if (!projectLayerId) return false;
  if (projectLayerId === SHEET_PREVIEW_LAYER_ID) return true;
  if (session.sources.some((s) => s.projectLayerId === projectLayerId)) {
    return true;
  }
  if (session.join.kind === "match_analysis") {
    const j = session.join;
    return (
      projectLayerId === j.matchedLayerId ||
      projectLayerId === j.onlyALayerId ||
      projectLayerId === j.onlyBLayerId
    );
  }
  if (session.outputLayerId && session.outputLayerId === projectLayerId) {
    return true;
  }
  return false;
}

function unionGeojsonWithAttrRows(
  fc: FeatureCollection<Geometry | null> | null | undefined,
  rows: Record<string, unknown>[],
): FeatureCollection<Geometry | null> {
  // Attribute order is the table. Display GeoJSON is area-sorted and can
  // omit feature ids, which is how a filled column later looked cleared.
  const geometryById = new Map<string, Geometry | null>();
  const extras: Feature<Geometry | null>[] = [];
  for (const feature of (fc?.features || []) as Feature<Geometry | null>[]) {
    const props = asProps(feature.properties);
    const raw = feature.id ?? props.__feature_id ?? props.feature_id;
    const id = raw != null ? String(raw).trim() : "";
    if (!id) continue;
    if (feature.geometry) geometryById.set(id, feature.geometry);
    extras.push({
      ...feature,
      id,
      properties: { ...props, __feature_id: props.__feature_id ?? id },
    });
  }
  const features: Feature<Geometry | null>[] = [];
  const seen = new Set<string>();
  for (const props of rows) {
    const raw = props.__feature_id ?? props.feature_id;
    const id = raw != null ? String(raw).trim() : "";
    if (!id || seen.has(id)) continue;
    seen.add(id);
    features.push({
      type: "Feature",
      id,
      properties: { ...props, __feature_id: id },
      geometry: geometryById.get(id) ?? null,
    });
  }
  for (const feature of extras) {
    const id = String(feature.id);
    if (seen.has(id)) continue;
    seen.add(id);
    features.push(feature);
  }
  return { type: "FeatureCollection", features };
}

/** Full feature count when a layer's attributes are a preview, not the whole table. */
export function sheetPreviewTotal(
  bundle: Record<string, object | null | undefined>,
): number | null {
  let best: number | null = null;
  for (const fc of Object.values(bundle)) {
    const n =
      fc && "previewTotal" in fc
        ? (fc as { previewTotal?: unknown }).previewTotal
        : undefined;
    if (typeof n === "number" && Number.isFinite(n) && (best == null || n > best)) {
      best = n;
    }
  }
  return best;
}

const MEASURE_STAMP_KEYS = [
  "__square_feet",
  "__square_meters",
  "__length_feet",
  "__length_meters",
  "__perimeter_feet",
  "__perimeter_meters",
];

function rowsHaveMeasureStamp(rows: Record<string, unknown>[]): boolean {
  return rows.some((row) =>
    MEASURE_STAMP_KEYS.some((key) => row[key] != null && row[key] !== ""),
  );
}

/** First page of attribute rows — no GeoJSON, so the grid can paint quickly. */
export const SHEET_ATTR_FIRST_PAGE = 100;

async function fetchLayerAttributesPage(
  projectId: string,
  layerId: string,
  limit: number,
  squareFeet: boolean,
): Promise<{
  fc: FeatureCollection<Geometry | null>;
  complete: boolean;
}> {
  const measure = squareFeet ? "&measure=area" : "";
  let rows: Record<string, unknown>[] = [];
  let truncated = false;
  let ok = false;
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await fetch(
      `/api/projects/${projectId}/layers/${layerId}/attributes?limit=${limit}${measure}`,
    );
    const data = (await res.json().catch(() => ({}))) as {
      rows?: Record<string, unknown>[];
      truncated?: boolean;
    };
    ok = res.ok;
    rows = Array.isArray(data.rows) ? data.rows : [];
    truncated = data.truncated === true;
    if (!squareFeet || !rows.length || rowsHaveMeasureStamp(rows)) break;
  }
  return {
    fc: unionGeojsonWithAttrRows(null, rows),
    complete: ok && rows.length < limit && !truncated,
  };
}

/**
 * Fast inspect page: properties only (limit 100). Does not touch the
 * networked GeoJSON cache so the full fetch can still upgrade the sheet.
 */
export async function loadSheetAttributesPage(
  projectId: string,
  session: SheetSession,
  limit = SHEET_ATTR_FIRST_PAGE,
): Promise<Record<string, FeatureCollection | null>> {
  const ids = new Set<string>();
  if (session.join.kind === "match_analysis") {
    const j = session.join;
    for (const id of [j.matchedLayerId, j.onlyALayerId, j.onlyBLayerId]) {
      if (id) ids.add(id);
    }
  } else {
    for (const s of session.sources) {
      if (s.projectLayerId) ids.add(s.projectLayerId);
    }
  }
  const out: Record<string, FeatureCollection | null> = {};
  await Promise.all(
    [...ids].map(async (id) => {
      try {
        const loaded = await fetchLayerAttributesPage(
          projectId,
          id,
          limit,
          Boolean(sheetGeometryMeasureKey(session)),
        );
        out[id] = loaded.fc as FeatureCollection;
      } catch {
        out[id] = null;
      }
    }),
  );
  return hydrateMatchBundle(session, out);
}

/** Full layer rows for the sheet — map GeoJSON omits null-geom features. */
async function fetchLayerFeaturesOrAttrs(
  projectId: string,
  layerId: string,
  squareFeet: boolean,
): Promise<{
  fc: FeatureCollection<Geometry | null> | null;
  complete: boolean;
}> {
  try {
    const [geo, attr] = await Promise.all([
      fetchLayerGeojson(projectId, layerId)
        .then((fc) => ({
          fc: fc as FeatureCollection<Geometry | null>,
          ok: true,
        }))
        .catch(() => ({
          fc: null as FeatureCollection<Geometry | null> | null,
          ok: false,
        })),
      (async () => {
        const pageSize = 500;
        const rows: Record<string, unknown>[] = [];
        let totalFeatures: number | null = null;
        let preview = false;
        let ok = true;
        let offset = 0;
        while (offset <= 500_000) {
          let page: Record<string, unknown>[] = [];
          let pageOk = false;
          let pageTruncated: boolean | undefined;
          let pagePreview = false;
          let pageTotal: number | undefined;
          for (let attempt = 0; attempt < 3; attempt++) {
            const res = await fetch(
              `/api/projects/${projectId}/layers/${layerId}/attributes?limit=${pageSize}&offset=${offset}${squareFeet ? "&measure=area" : ""}`,
            );
            const data = (await res.json().catch(() => ({}))) as {
              rows?: Record<string, unknown>[];
              preview?: boolean;
              truncated?: boolean;
              totalFeatures?: number;
            };
            pageOk = res.ok;
            if (!res.ok) break;
            page = Array.isArray(data.rows) ? data.rows : [];
            pagePreview = data.preview === true;
            pageTruncated = data.truncated;
            if (typeof data.totalFeatures === "number") pageTotal = data.totalFeatures;
            if (!squareFeet || !page.length || rowsHaveMeasureStamp(page)) break;
          }
          if (!pageOk) {
            ok = rows.length > 0;
            break;
          }
          rows.push(...page);
          if (pageTotal != null) totalFeatures = pageTotal;
          preview = pagePreview;
          if (page.length < pageSize || pageTruncated === false) break;
          if (totalFeatures != null && rows.length >= totalFeatures) break;
          // The layer stores every match. A large table stays paged; the total is totalFeatures.
          if (totalFeatures != null && totalFeatures > 5000) break;
          offset += page.length;
        }
        return { ok, rows, preview, totalFeatures };
      })()
        .then((loaded) => loaded)
        .catch(() => ({
          ok: false,
          rows: [] as Record<string, unknown>[],
          preview: false,
          totalFeatures: null as number | null,
        })),
    ]);
    const rows = attr.rows;
    const tileTable =
      geo.fc != null &&
      "displayMode" in geo.fc &&
      (geo.fc as { displayMode?: string }).displayMode === "tiles";
    if (tileTable && (!attr.ok || !rows.length)) {
      throw new Error("The attribute table did not load");
    }
    if (!attr.ok || !rows.length) {
      const got = geo.fc?.features?.length ?? 0;
      return {
        fc: geo.fc || {
          type: "FeatureCollection",
          features: [],
        },
        complete: got > 0 && !attr.preview,
      };
    }
    const merged = unionGeojsonWithAttrRows(geo.fc, rows) as FeatureCollection<
      Geometry | null
    > & { previewTotal?: number };
    if (attr.totalFeatures != null && attr.totalFeatures >= rows.length) {
      merged.previewTotal = attr.totalFeatures;
    }
    const expected = attr.totalFeatures;
    return {
      fc: merged,
      complete:
        !attr.preview &&
        (expected == null || rows.length >= expected),
    };
  } catch {
    return { fc: null, complete: false };
  }
}

function hydrateNullGeometriesFromSource(
  dest: FeatureCollection | null,
  source: FeatureCollection | null | undefined,
  idProp: "a_feature_id" | "b_feature_id",
): FeatureCollection | null {
  if (!dest?.features?.length || !source?.features?.length) return dest;
  const byId = new Map<string, Feature>();
  for (const f of source.features) {
    const id = featureSid(f);
    if (id) byId.set(id, f);
  }
  let changed = false;
  const features = dest.features.map((f) => {
    if (f.geometry) return f;
    const props = asProps(f.properties);
    const hit = byId.get(String(props[idProp] || featureSid(f) || ""));
    if (!hit?.geometry) return f;
    changed = true;
    return { ...f, geometry: hit.geometry };
  });
  return changed ? { ...dest, features } : dest;
}

function hydrateMatchBundle(
  session: SheetSession,
  bundle: Record<string, FeatureCollection | null>,
): Record<string, FeatureCollection | null> {
  if (session.join.kind !== "match_analysis") return bundle;
  const sample = asProps(
    bundle[session.join.matchedLayerId]?.features?.[0]?.properties,
  );
  const sourceA =
    bundle[session.join.sourceALayerId || ""] ||
    bundle[String(sample.source_a_layer_id || "")] ||
    null;
  const sourceB =
    bundle[session.join.sourceBLayerId || ""] ||
    bundle[String(sample.source_b_layer_id || "")] ||
    null;
  const out = { ...bundle };
  if (session.join.onlyALayerId) {
    out[session.join.onlyALayerId] = hydrateNullGeometriesFromSource(
      out[session.join.onlyALayerId],
      sourceA,
      "a_feature_id",
    );
  }
  if (session.join.onlyBLayerId) {
    out[session.join.onlyBLayerId] = hydrateNullGeometriesFromSource(
      out[session.join.onlyBLayerId],
      sourceB,
      "b_feature_id",
    );
  }
  return out;
}

export async function loadSheetGeojsonBundle(
  projectId: string,
  session: SheetSession,
  hints?: Record<string, FeatureCollection | null | undefined>,
): Promise<Record<string, FeatureCollection | null>> {
  const cacheKey = sheetBundleCacheKey(projectId, session);
  const cached = getSheetBundleCache(cacheKey);
  // MapLibre viewport features are not the sheet. Never fold hints into a
  // completed network fetch — that is how a 370-row layer became 94/94.
  if (cached && sheetBundleIsNetworked(cacheKey)) {
    return hydrateMatchBundle(session, cached);
  }
  const pending = getSheetBundleInflight(cacheKey);
  if (pending) {
    return hydrateMatchBundle(session, await pending);
  }

  const task = (async () => {
    const out: Record<string, FeatureCollection | null> = {};
    let layersComplete = true;
    const loadOne = async (id: string) => {
      if (!id || id in out) return;
      try {
        const loaded = await fetchLayerFeaturesOrAttrs(
          projectId,
          id,
          Boolean(sheetGeometryMeasureKey(session)),
        );
        out[id] = loaded.fc as FeatureCollection | null;
        if (!loaded.complete) layersComplete = false;
      } catch {
        out[id] = null;
        layersComplete = false;
      }
    };

    if (session.join.kind === "match_analysis") {
      const j = session.join;
      await Promise.all(
        [j.matchedLayerId, j.onlyALayerId, j.onlyBLayerId]
          .filter(Boolean)
          .map((id) => loadOne(id)),
      );
      const sample = asProps(
        out[j.matchedLayerId]?.features?.[0]?.properties,
      );
      const recover: string[] = [];
      if (!(out[j.onlyALayerId]?.features?.length)) {
        recover.push(
          j.sourceALayerId || String(sample.source_a_layer_id || ""),
        );
      }
      if (!(out[j.onlyBLayerId]?.features?.length)) {
        recover.push(
          j.sourceBLayerId || String(sample.source_b_layer_id || ""),
        );
      }
      await Promise.all(recover.filter(Boolean).map((id) => loadOne(id)));
    } else {
      await Promise.all(
        session.sources
          .map((s) => s.projectLayerId)
          .filter(Boolean)
          .map((id) => loadOne(id)),
      );
    }
    const fetchedAny = Object.values(out).some(
      (fc) => (fc?.features?.length ?? 0) > 0,
    );
    // Prefer the larger of a prior cache vs this fetch. Do not store map hints.
    const merged = cached ? mergeGeojsonHints(cached, out) : out;
    setSheetBundleCache(cacheKey, merged);
    if (fetchedAny && layersComplete) markSheetBundleNetworked(cacheKey);
    return merged;
  })().finally(() => {
    clearSheetBundleInflight(cacheKey);
  });
  setSheetBundleInflight(cacheKey, task);
  const fetched = await task;
  if (Object.values(fetched).some((fc) => (fc?.features?.length ?? 0) > 0)) {
    return hydrateMatchBundle(session, fetched);
  }
  return hydrateMatchBundle(session, mergeGeojsonHints(fetched, hints));
}

const SHEET_FORMULA_STATUS_COL = "__status";

function formulaScalarToCell(
  scalar: SheetFormulaScalar,
): string | number | boolean | null {
  if (scalar.kind === "number") {
    return Number.isFinite(scalar.value)
      ? Number(scalar.value.toPrecision(12))
      : null;
  }
  if (scalar.kind === "text" || scalar.kind === "bool" || scalar.kind === "error") {
    return scalar.value;
  }
  return null;
}

/**
 * Column ids in the same left→right order the sheet formula engine uses
 * (pinned fields first, then the rest), so `=B2` still means column B.
 */
function formulaColumnFields(session: SheetSession): SheetOutputField[] {
  const schema = orderedSheetOutputFields(session);
  const allowed = new Set(schema.map((field) => field.id));
  const pins = (session.sheetView?.pinnedFieldIds || []).filter(
    (id) => id !== SHEET_FORMULA_STATUS_COL && allowed.has(id),
  );
  if (!pins.length) return schema;
  const pinSet = new Set(pins);
  return [
    ...pins
      .map((id) => schema.find((field) => field.id === id))
      .filter((field): field is SheetOutputField => Boolean(field)),
    ...schema.filter((field) => !pinSet.has(field.id)),
  ];
}

export type SheetChartFormula = {
  /** Field name shown in Quick Summary. */
  name: string;
  /** Formula written for the first data row, such as `=B2/F2`. */
  formula: string;
  decimals?: number;
};

export type SheetChartFormulaPlan = {
  /** Names in formula-letter order. `__status` is the virtual status column. */
  columns: string[];
  /** Row 1 is the title, so the first data formula addresses row 2. */
  titleRow: boolean;
  formulas: SheetChartFormula[];
  /** Column name → polygon area, when that column is not a stored property. */
  areas?: Record<string, "ft2" | "m2">;
};

/** Formulas Quick Summary can replay on a random sample of stored rows. */
export function sheetChartFormulaPlan(
  session: SheetSession,
  rows: SheetPreviewRow[],
): SheetChartFormulaPlan | null {
  const manuals = session.manualValues || {};
  const ordered = formulaColumnFields(session);
  const showStatus = sheetSessionHasVirtualStatus(session);
  const columns = [
    ...(showStatus ? [SHEET_FORMULA_STATUS_COL] : []),
    ...ordered.map((field) => field.name),
  ];
  const areas: Record<string, "ft2" | "m2"> = {};
  for (const field of ordered) {
    if (field.valueRule?.kind !== "polygon_area") continue;
    if (field.valueRule.unit === "m2") areas[field.name] = "m2";
    else if (field.valueRule.unit === "ft2" || !field.valueRule.unit) {
      areas[field.name] = "ft2";
    }
  }
  const dataRows = rows.filter((row) => !isSheetTitleRow(row.id));
  const formulas: SheetChartFormula[] = [];
  for (const field of ordered) {
    let found: { formula: string; dataIndex: number } | null = null;
    for (let i = 0; i < dataRows.length; i += 1) {
      const text = sheetArithmeticFormulaText(
        session,
        manuals[dataRows[i]!.id]?.[field.id],
      );
      if (!text) continue;
      found = { formula: text, dataIndex: i };
      break;
    }
    if (!found) continue;
    formulas.push({
      name: field.name,
      formula: shiftSheetFormula(found.formula, 0, -found.dataIndex),
      decimals: session.fieldStyles?.[field.id]?.decimals,
    });
  }
  if (!formulas.length) return null;
  return {
    columns,
    titleRow: sheetShowsTitleRow(session),
    formulas,
    areas: Object.keys(areas).length ? areas : undefined,
  };
}

/**
 * Run the sheet's formulas on rows that are not the loaded page.
 * Each record is keyed by field name, the same way a stored feature is.
 */
export function evaluateFormulaSample(
  plan: SheetChartFormulaPlan,
  rows: Record<string, unknown>[],
): Record<string, unknown>[] {
  if (!plan.formulas.length || !rows.length) return rows;
  const formulaByName = new Map(plan.formulas.map((spec) => [spec.name, spec]));
  const rowIds = plan.titleRow
    ? [SHEET_TITLE_ROW_ID, ...rows.map((_, index) => `s${index}`)]
    : rows.map((_, index) => `s${index}`);
  const engine = createSheetFormulaEngine({
    activeKey: "sample",
    grids: [
      {
        key: "sample",
        name: "Sheet",
        rowIds,
        colIds: plan.columns,
        dataRows: rowIds.length,
        dataCols: plan.columns.length,
        formulaAt(rowId, colId) {
          const spec = formulaByName.get(colId);
          if (!spec || isSheetTitleRow(rowId)) return null;
          const index = Number(rowId.slice(1));
          if (!Number.isFinite(index)) return null;
          return shiftSheetFormula(spec.formula, 0, index);
        },
        valueAt(rowId, colId) {
          if (isSheetTitleRow(rowId)) return colId;
          if (formulaByName.has(colId)) return null;
          const index = Number(rowId.slice(1));
          const row = rows[index];
          if (!row) return null;
          const value = row[colId];
          if (
            typeof value === "string" ||
            typeof value === "number" ||
            typeof value === "boolean"
          ) {
            return value;
          }
          if (value == null) return null;
          return String(value);
        },
      },
    ],
  });
  return rows.map((row, index) => {
    const next: Record<string, unknown> = { ...row };
    for (const spec of plan.formulas) {
      const scalar = engine.scalarAt(`s${index}`, spec.name);
      if (!scalar || scalar.kind === "blank") continue;
      const rounded = roundSheetExportNumber(
        formulaScalarToCell(scalar),
        spec.decimals,
      );
      if (rounded != null) next[spec.name] = rounded;
    }
    return next;
  });
}

export type SheetComputeNode =
  | { k: "num"; n: number }
  | { k: "field"; name: string }
  | { k: "area"; unit: "ft2" | "m2" }
  | { k: "un"; op: "-"; v: SheetComputeNode }
  | {
      k: "bin";
      op: "+" | "-" | "*" | "/";
      l: SheetComputeNode;
      r: SheetComputeNode;
    };

export type SheetComputeField = {
  expr: SheetComputeNode;
  decimals?: number;
};

function sheetColumnIndex(letters: string): number {
  let n = 0;
  for (const ch of letters.toUpperCase()) {
    const code = ch.charCodeAt(0);
    if (code < 65 || code > 90) return -1;
    n = n * 26 + (code - 64);
  }
  return n - 1;
}

/** `=B2/F2` as a tree of stored field names. Functions and ranges return null. */
function compileSheetArithmetic(
  formula: string,
  columns: string[],
  areas?: Record<string, "ft2" | "m2">,
): SheetComputeNode | null {
  const body = formula.trim().replace(/^=/, "");
  let i = 0;
  const skip = () => {
    while (body[i] === " " || body[i] === "\t") i += 1;
  };
  function parseExpr(): SheetComputeNode | null {
    let left = parseTerm();
    if (!left) return null;
    for (;;) {
      skip();
      const op = body[i];
      if (op !== "+" && op !== "-") break;
      i += 1;
      const right = parseTerm();
      if (!right) return null;
      left = { k: "bin", op, l: left, r: right };
    }
    return left;
  }
  function parseTerm(): SheetComputeNode | null {
    let left = parseUnary();
    if (!left) return null;
    for (;;) {
      skip();
      const op = body[i];
      if (op !== "*" && op !== "/") break;
      i += 1;
      const right = parseUnary();
      if (!right) return null;
      left = { k: "bin", op, l: left, r: right };
    }
    return left;
  }
  function parseUnary(): SheetComputeNode | null {
    skip();
    if (body[i] === "+") {
      i += 1;
      return parseUnary();
    }
    if (body[i] === "-") {
      i += 1;
      const inner = parseUnary();
      return inner ? { k: "un", op: "-", v: inner } : null;
    }
    return parsePrimary();
  }
  function parsePrimary(): SheetComputeNode | null {
    skip();
    if (body[i] === "(") {
      i += 1;
      const inner = parseExpr();
      skip();
      if (!inner || body[i] !== ")") return null;
      i += 1;
      return inner;
    }
    const ch = body[i];
    if (ch && (ch === "." || (ch >= "0" && ch <= "9"))) {
      const start = i;
      i += 1;
      while (i < body.length) {
        const next = body[i]!;
        if ((next === "+" || next === "-") && body[i - 1] !== "e" && body[i - 1] !== "E") {
          break;
        }
        if (!/[0-9.eE+-]/.test(next)) break;
        i += 1;
      }
      const n = Number(body.slice(start, i));
      return Number.isFinite(n) ? { k: "num", n } : null;
    }
    if (body[i] === "$") i += 1;
    const start = i;
    while (i < body.length && /[A-Za-z]/.test(body[i]!)) i += 1;
    if (i === start) return null;
    if (body[i] === "(") return null;
    const letters = body.slice(start, i);
    if (body[i] === "$") i += 1;
    const rowStart = i;
    while (i < body.length && body[i]! >= "0" && body[i]! <= "9") i += 1;
    if (i === rowStart || body[i] === ":") return null;
    const index = sheetColumnIndex(letters);
    const name = index >= 0 ? columns[index] : undefined;
    if (!name || name === "__status") return null;
    const area = areas?.[name];
    if (area) return { k: "area", unit: area };
    return { k: "field", name };
  }
  const expr = parseExpr();
  skip();
  if (!expr || i !== body.length) return null;
  return expr;
}

/**
 * Every value the derive copy should write onto each row: formula results,
 * plus the polygon area a square-footage column reads (`__square_feet`).
 */
export function sheetDeriveCopyComputed(
  plan: SheetChartFormulaPlan | null | undefined,
): Record<string, SheetComputeField> {
  const out = sheetFormulaComputeFields(plan);
  let feet = false;
  let meters = false;
  for (const unit of Object.values(plan?.areas || {})) {
    if (unit === "m2") meters = true;
    else feet = true;
  }
  if (feet) {
    out.__square_feet = { expr: { k: "area", unit: "ft2" }, decimals: 2 };
  }
  if (meters) {
    out.__square_meters = { expr: { k: "area", unit: "m2" }, decimals: 2 };
  }
  return out;
}

/** Arithmetic formula columns Derive can count across every stored row. */
export function sheetFormulaComputeFields(
  plan: SheetChartFormulaPlan | null | undefined,
): Record<string, SheetComputeField> {
  if (!plan) return {};
  const out: Record<string, SheetComputeField> = {};
  for (const spec of plan.formulas) {
    const expr = compileSheetArithmetic(spec.formula, plan.columns, plan.areas);
    if (!expr) continue;
    const field: SheetComputeField = { expr };
    if (typeof spec.decimals === "number") field.decimals = spec.decimals;
    out[spec.name] = field;
  }
  return out;
}

/**
 * Evaluate arithmetic formulas (`=B2/F2`) to the values the sheet shows.
 * Returns null when the sheet has no formulas, so callers keep the raw cell.
 * Row 1 is the header when the sheet shows one — same numbering as the grid.
 */
function sheetFormulaExportEngine(
  session: SheetSession,
  rows: SheetPreviewRow[],
) {
  const manuals = session.manualValues || {};
  let hasFormula = false;
  for (const row of Object.values(manuals)) {
    for (const value of Object.values(row || {})) {
      if (typeof value === "string" && value.trim().startsWith("=")) {
        hasFormula = true;
        break;
      }
    }
    if (hasFormula) break;
  }
  if (!hasFormula) return null;

  const showStatus = sheetSessionHasVirtualStatus(session);
  const ordered = formulaColumnFields(session);
  const colIds = [
    ...(showStatus ? [SHEET_FORMULA_STATUS_COL] : []),
    ...ordered.map((field) => field.id),
  ];
  const fieldById = new Map(ordered.map((field) => [field.id, field]));
  const dataRows = rows.filter((row) => !isSheetTitleRow(row.id));
  const showTitle = sheetShowsTitleRow(session);
  const rowIds = showTitle
    ? [SHEET_TITLE_ROW_ID, ...dataRows.map((row) => row.id)]
    : dataRows.map((row) => row.id);
  const rowsById = new Map(dataRows.map((row) => [row.id, row]));
  const matchRole = activeSheetMatchRole(session);
  const key = session.activeSheetId || "active";

  return createSheetFormulaEngine({
    activeKey: key,
    grids: [
      {
        key,
        name: sheetActiveSheetName(session) || session.title || "Sheet",
        rowIds,
        colIds,
        dataRows: rowIds.length,
        dataCols: colIds.length,
        formulaAt(rowId, colId) {
          return sheetArithmeticFormulaText(
            session,
            manuals[rowId]?.[colId],
          );
        },
        valueAt(rowId, colId) {
          if (isSheetTitleRow(rowId)) {
            if (colId === SHEET_FORMULA_STATUS_COL) return "Status";
            const field = fieldById.get(colId);
            return field ? field.alias || field.name : null;
          }
          const row = rowsById.get(rowId);
          if (!row) return null;
          if (colId === SHEET_FORMULA_STATUS_COL) {
            return sheetRowStatusLabel(row, matchRole);
          }
          const field = fieldById.get(colId);
          if (!field) return null;
          const manual = manuals[rowId]?.[colId];
          if (typeof manual === "string" && manual.trim().startsWith("=")) {
            return null;
          }
          return resolveSheetCellValue(
            field,
            row,
            manuals,
            session.aiSuggestions,
            session,
          );
        },
      },
    ],
  });
}

function exportCellValue(
  session: SheetSession,
  row: SheetPreviewRow,
  field: SheetOutputField,
  engine: ReturnType<typeof sheetFormulaExportEngine>,
): string | number | boolean | null {
  const scalar = engine?.scalarAt(row.id, field.id);
  if (scalar && scalar.kind !== "blank") return formulaScalarToCell(scalar);
  return resolveSheetCellValue(
    field,
    row,
    session.manualValues,
    session.aiSuggestions,
    session,
  );
}

export function materializeSheetFeatureCollection(
  session: SheetSession,
  rows: SheetPreviewRow[],
  opts?: {
    includeMatchStatus?: boolean;
    keepRowsWithoutGeometry?: boolean;
    /** Replace `=B2/F2` with the number the sheet calculates. */
    evaluateFormulas?: boolean;
    /** Round numbers to each column's decimal-place setting. */
    applyDecimals?: boolean;
  },
): FeatureCollection<Geometry | null> {
  const includeStatus = opts?.includeMatchStatus !== false;
  const keepEmptyGeom = Boolean(opts?.keepRowsWithoutGeometry);
  const applyDecimals = Boolean(opts?.applyDecimals);
  const formulaEngine = opts?.evaluateFormulas
    ? sheetFormulaExportEngine(session, rows)
    : null;
  const prepared: { row: SheetPreviewRow; geometry: Geometry | null }[] = [];
  for (const row of rows) {
    if (isSheetTitleRow(row.id)) continue;
    const ll = sheetRowLatLon(session, row);
    const geometry: Geometry | null =
      row.geometry ??
      (ll
        ? { type: "Point", coordinates: [ll.lng, ll.lat] }
        : null);
    prepared.push({ row, geometry });
  }
  const hasGeom = prepared.some((p) => p.geometry);
  // Emit properties in the tab's column order (same ordering the CSV export
  // uses) so a downloaded GeoJSON reflects any column reordering.
  const orderedFields = orderedSheetOutputFields(session);
  const features: Feature<Geometry | null>[] = [];
  for (const { row, geometry } of prepared) {
    if (!geometry && hasGeom && !keepEmptyGeom) continue;
    const properties: Record<string, unknown> = {};
    for (const field of orderedFields) {
      const raw = formulaEngine
        ? exportCellValue(session, row, field, formulaEngine)
        : resolveSheetCellValue(
            field,
            row,
            session.manualValues,
            session.aiSuggestions,
            session,
          );
      const rounded = applyDecimals
        ? roundSheetExportNumber(raw, session.fieldStyles?.[field.id]?.decimals)
        : raw;
      properties[field.name] =
        typeof rounded === "boolean" ? (rounded ? "True" : "False") : rounded;
    }
    if (includeStatus && row.matchStatus !== "single") {
      properties.match_status = row.matchStatus;
    }
    features.push({
      type: "Feature",
      geometry,
      properties,
    });
  }
  return { type: "FeatureCollection", features };
}

/** CSV text for Export (legacy virtual Status only when not yet a real field). */
export function materializeSheetCsv(
  session: SheetSession,
  rows: SheetPreviewRow[],
): string {
  const includeStatus = sheetSessionHasVirtualStatus(session);
  const matchRole = activeSheetMatchRole(session);
  const fields = orderedSheetOutputFields(session);
  const headers = [
    ...(includeStatus ? ["Status"] : []),
    ...fields.map((f) => f.name),
  ];
  const escape = (v: unknown) => {
    if (v === null || v === undefined) return "";
    const s = String(v);
    if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
    return s;
  };
  const lines = [headers.join(",")];
  for (const row of rows) {
    const cells: string[] = [];
    if (includeStatus) {
      cells.push(escape(sheetRowStatusLabel(row, matchRole)));
    }
    for (const field of fields) {
      cells.push(
        escape(
          resolveSheetCellValue(
            field,
            row,
            session.manualValues,
            session.aiSuggestions,
            session,
          ),
        ),
      );
    }
    lines.push(cells.join(","));
  }
  return lines.join("\n");
}

export function downloadSheetBlob(filename: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

/** How many preview rows have a non-empty value for an output field mapping. */
export function coverageForOutputField(
  field: SheetOutputField,
  rows: SheetPreviewRow[],
  session: SheetSession,
): { filled: number; total: number } {
  const total = rows.length;
  let filled = 0;
  for (const row of rows) {
    const v = resolveSheetCellValue(
      field,
      row,
      session.manualValues,
      session.aiSuggestions,
      session,
    );
    if (v !== null && v !== undefined && v !== "") filled += 1;
  }
  return { filled, total };
}

function isEmptyCellValue(v: string | number | boolean | null): boolean {
  return v === null || v === undefined || v === "";
}

/**
 * Fill selected cells from a source layer field into manualValues.
 * By default skips rows that already have a non-empty resolved value.
 */
export function applySheetImportValues(
  session: SheetSession,
  fieldId: string,
  rowIds: string[],
  sourceKey: string,
  sourceField: string,
  rows: SheetPreviewRow[],
  opts?: { overwrite?: boolean },
): { session: SheetSession; imported: number } {
  const field = session.outputFields.find((f) => f.id === fieldId);
  if (!field || !sourceField || !rowIds.length) {
    return { session, imported: 0 };
  }
  const overwrite = Boolean(opts?.overwrite);
  const rowById = new Map(rows.map((r) => [r.id, r]));
  let imported = 0;
  const manualValues: SheetSession["manualValues"] = {
    ...(session.manualValues || {}),
  };

  for (const rowId of rowIds) {
    const row = rowById.get(rowId);
    if (!row) continue;
    const props = row.sourceProps[sourceKey] || {};
    const raw = props[sourceField];
    if (raw === null || raw === undefined || raw === "") continue;

    if (!overwrite) {
      const existing = resolveSheetCellValue(
        field,
        row,
        manualValues,
        session.aiSuggestions,
        session,
      );
      if (!isEmptyCellValue(existing)) continue;
    }

    let value: string | number | boolean | null = raw as
      | string
      | number
      | boolean
      | null;
    if (typeof raw === "boolean" || typeof raw === "number") {
      value = raw;
    } else {
      value = String(raw);
    }

    const prevRow = manualValues[rowId] || {};
    manualValues[rowId] = { ...prevRow, [fieldId]: value };
    imported += 1;
  }

  if (!imported) return { session, imported: 0 };
  return { session: { ...session, manualValues }, imported };
}

function cellToEditableString(
  value: string | number | boolean | null,
): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return null;
    return String(value);
  }
  const s = String(value);
  return s.length ? s : null;
}

/**
 * Substring find/replace across one or more columns into manualValues.
 * Empty `find` is a no-op. Default match is case-insensitive.
 */
export function applySheetFindReplace(
  session: SheetSession,
  fieldId: string | string[],
  rows: SheetPreviewRow[],
  opts: { find: string; replace: string; caseSensitive?: boolean },
): { session: SheetSession; changed: number } {
  const fieldIds = Array.isArray(fieldId) ? fieldId : [fieldId];
  const find = opts.find;
  if (!fieldIds.length || !find || !rows.length) {
    return { session, changed: 0 };
  }
  const caseSensitive = Boolean(opts.caseSensitive);
  const replace = opts.replace ?? "";
  let changed = 0;
  const manualValues: SheetSession["manualValues"] = {
    ...(session.manualValues || {}),
  };

  for (const id of fieldIds) {
    const field = session.outputFields.find((f) => f.id === id);
    if (!field) continue;
    for (const row of rows) {
      const current = resolveSheetCellValue(
        field,
        row,
        manualValues,
        session.aiSuggestions,
        session,
      );
      const text = cellToEditableString(current);
      if (text == null) continue;

      let next: string;
      if (caseSensitive) {
        if (!text.includes(find)) continue;
        next = text.split(find).join(replace);
      } else {
        const lower = text.toLowerCase();
        const needle = find.toLowerCase();
        if (!lower.includes(needle)) continue;
        const parts: string[] = [];
        let i = 0;
        while (i < text.length) {
          const idx = lower.indexOf(needle, i);
          if (idx < 0) {
            parts.push(text.slice(i));
            break;
          }
          parts.push(text.slice(i, idx), replace);
          i = idx + find.length;
        }
        next = parts.join("");
      }
      if (next === text) continue;
      manualValues[row.id] = {
        ...(manualValues[row.id] || {}),
        [id]: next,
      };
      changed += 1;
    }
  }

  if (!changed) return { session, changed: 0 };
  return { session: { ...session, manualValues }, changed };
}

export type SheetCapitalizeMode =
  | "upper"
  | "lower"
  | "title"
  | "sentence";

function applyCapitalizeMode(
  text: string,
  mode: SheetCapitalizeMode,
): string {
  if (mode === "upper") return text.toUpperCase();
  if (mode === "lower") return text.toLowerCase();
  if (mode === "sentence") {
    const trimmed = text.trimStart();
    if (!trimmed) return text;
    const lead = text.length - trimmed.length;
    const first = trimmed.charAt(0).toUpperCase();
    const rest = trimmed.slice(1).toLowerCase();
    return text.slice(0, lead) + first + rest;
  }
  // title: capitalize first letter of each word
  return text
    .toLowerCase()
    .replace(/(^|[^\p{L}\p{N}])(\p{L})/gu, (_, sep: string, ch: string) => {
      return `${sep}${ch.toUpperCase()}`;
    });
}

/** Apply capitalization transform to every non-empty cell in a column. */
export function applySheetCapitalization(
  session: SheetSession,
  fieldId: string,
  rows: SheetPreviewRow[],
  mode: SheetCapitalizeMode,
): { session: SheetSession; changed: number } {
  const field = session.outputFields.find((f) => f.id === fieldId);
  if (!field || !rows.length) return { session, changed: 0 };

  let changed = 0;
  const manualValues: SheetSession["manualValues"] = {
    ...(session.manualValues || {}),
  };

  for (const row of rows) {
    const current = resolveSheetCellValue(
      field,
      row,
      manualValues,
      session.aiSuggestions,
      session,
    );
    const text = cellToEditableString(current);
    if (text == null) continue;
    const next = applyCapitalizeMode(text, mode);
    if (next === text) continue;
    manualValues[row.id] = {
      ...(manualValues[row.id] || {}),
      [fieldId]: next,
    };
    changed += 1;
  }

  if (!changed) return { session, changed: 0 };
  return { session: { ...session, manualValues }, changed };
}

export const SHEET_LOCATE_CAP = 80;
export const SHEET_LOCATE_BATCH = 8;
export const SHEET_LOCATED_ADDRESS_NAME = "located_address";
export const SHEET_FIND_CAP = 20;
export const SHEET_FIND_TEST_ROWS = 5;
export const SHEET_SPATIAL_WITHIN_CAP = 500;
/** Client posts this many points per request so Utility cells fill top-down. */
export const SHEET_SPATIAL_WITHIN_BATCH = 40;
export const SHEET_LOOKUP_CAP = 2000;

export type SheetLocateHit = {
  id: string;
  ok?: boolean;
  lat?: number | null;
  lng?: number | null;
  label?: string | null;
  tier?: string | null;
  reason?: string | null;
};

const LOCATE_PLACEHOLDER = new Set([
  "n/a",
  "na",
  "none",
  "null",
  "nil",
  "unknown",
  "unk",
  "tbd",
  "tba",
  "-",
  "--",
  "—",
  ".",
  "...",
  "empty",
  "undefined",
]);

const LOCATE_BAD_HEADER =
  /^(id|#|no|num|number|code|key|fid|oid|objectid|uuid|guid|rowid|pk|count|amount|acres|index)$/i;
const LOCATE_BAD_HEADER_TOKEN =
  /\b(objectid|fid|uuid|guid|rowid|amount|acres|percent|ratio)\b/i;

export function isSheetLocatablePlaceText(raw: string): boolean {
  const q = raw.trim().replace(/\s+/g, " ");
  if (q.length < 3) return false;
  if (LOCATE_PLACEHOLDER.has(q.toLowerCase())) return false;
  if (/^[-–—_./\\|,\s]+$/.test(q)) return false;
  if (/^https?:\/\//i.test(q) || /^www\./i.test(q)) return false;
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(q)) return false;
  if (
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(q)
  ) {
    return false;
  }
  if (/^\d+(\.\d+)?$/.test(q)) return false;
  if (!/[a-zA-Z]/.test(q)) return false;
  const letters = (q.match(/[a-zA-Z]/g) || []).length;
  return letters >= 2;
}

export function sheetLocateFieldRejectReason(
  field: SheetOutputField,
  session: SheetSession,
): string | null {
  if (sheetIsCoordinateField(field, session)) {
    return "Select a name column, not coordinates";
  }
  if (field.type === "boolean" || field.type === "geometry") {
    return "Select a name or address column";
  }
  const title = (field.alias || field.name).trim();
  if (LOCATE_BAD_HEADER.test(title) || LOCATE_BAD_HEADER_TOKEN.test(title)) {
    return "That column looks like an ID or number, not a place name";
  }
  return null;
}

export function collectSheetLocateQueries(
  session: SheetSession,
  rows: SheetPreviewRow[],
  field: SheetOutputField,
  cap = SHEET_LOCATE_CAP,
): {
  items: { id: string; query: string }[];
  skippedCoords: number;
  skippedInvalid: number;
  nonempty: number;
  capped: boolean;
  reason: string | null;
} {
  const headerReason = sheetLocateFieldRejectReason(field, session);
  if (headerReason) {
    return {
      items: [],
      skippedCoords: 0,
      skippedInvalid: 0,
      nonempty: 0,
      capped: false,
      reason: headerReason,
    };
  }
  const cityId = guessSheetPlaceFieldId(session, "city");
  const stateId = guessSheetPlaceFieldId(session, "state");
  const cityField = cityId
    ? session.outputFields.find((f) => f.id === cityId)
    : null;
  const stateField = stateId
    ? session.outputFields.find((f) => f.id === stateId)
    : null;
  const items: { id: string; query: string }[] = [];
  let skippedCoords = 0;
  let skippedInvalid = 0;
  let nonempty = 0;
  let capped = false;
  for (const row of rows) {
    if (isSheetTitleRow(row.id)) continue;
    const raw = formatSheetCellDisplay(
      resolveSheetCellValue(
        field,
        row,
        session.manualValues,
        session.aiSuggestions,
        session,
      ),
      field,
    ).trim();
    if (raw) nonempty += 1;
    if (!isSheetLocatablePlaceText(raw)) {
      if (raw) skippedInvalid += 1;
      continue;
    }
    if (sheetRowLatLon(session, row, { geometryFallback: false })) {
      skippedCoords += 1;
      continue;
    }
    if (items.length >= cap) {
      capped = true;
      continue;
    }
    const extra: string[] = [];
    if (cityField && cityField.id !== field.id) {
      const city = formatSheetCellDisplay(
        resolveSheetCellValue(
          cityField,
          row,
          session.manualValues,
          session.aiSuggestions,
          session,
        ),
        cityField,
      ).trim();
      if (isSheetLocatablePlaceText(city)) extra.push(city);
    }
    if (stateField && stateField.id !== field.id) {
      const state = formatSheetCellDisplay(
        resolveSheetCellValue(
          stateField,
          row,
          session.manualValues,
          session.aiSuggestions,
          session,
        ),
        stateField,
      ).trim();
      if (
        isSheetLocatablePlaceText(state) ||
        /^[A-Za-z]{2}$/.test(state)
      ) {
        extra.push(state);
      }
    }
    const query = [raw, ...extra].join(", ").slice(0, 400);
    items.push({ id: row.id, query });
  }
  if (!nonempty) {
    return {
      items: [],
      skippedCoords,
      skippedInvalid,
      nonempty,
      capped: false,
      reason: "That column is empty",
    };
  }
  if (
    nonempty >= 4 &&
    skippedInvalid / nonempty > 0.6 &&
    items.length < 2
  ) {
    return {
      items: [],
      skippedCoords,
      skippedInvalid,
      nonempty,
      capped: false,
      reason: "Too many cells don't look like place names — pick the Name column",
    };
  }
  if (!items.length && skippedCoords) {
    return {
      items: [],
      skippedCoords,
      skippedInvalid,
      nonempty,
      capped: false,
      reason: "Rows already have coordinates",
    };
  }
  if (!items.length) {
    return {
      items: [],
      skippedCoords,
      skippedInvalid,
      nonempty,
      capped: false,
      reason: "No locatable names in that column",
    };
  }
  return {
    items,
    skippedCoords,
    skippedInvalid,
    nonempty,
    capped,
    reason: null,
  };
}

function findLocateCoordFieldId(
  session: SheetSession,
  kind: "lat" | "lon",
): string | null {
  for (const field of session.outputFields) {
    if (coordKindForField(field) === kind) return field.id;
  }
  return null;
}

function findLocateAddressFieldId(session: SheetSession): string | null {
  for (const field of session.outputFields) {
    if (sheetIsLocatedAddressField(field)) return field.id;
  }
  return null;
}

/** Ensure Latitude / Longitude / Address fields exist for Add Coordinates. */
export function ensureSheetLocateCoordFields(session: SheetSession): {
  session: SheetSession;
  latFieldId: string;
  lonFieldId: string;
  addressFieldId: string;
} {
  let next = session;
  let latFieldId = findLocateCoordFieldId(next, "lat");
  let lonFieldId = findLocateCoordFieldId(next, "lon");
  let addressFieldId = findLocateAddressFieldId(next);
  if (!latFieldId) {
    next = addSheetOutputField(next, {
      name: "latitude",
      alias: "Latitude",
      type: "number",
      sources: [],
      valueRule: { kind: "manual" },
    });
    latFieldId = findLocateCoordFieldId(next, "lat");
  }
  if (!lonFieldId) {
    next = addSheetOutputField(next, {
      name: "longitude",
      alias: "Longitude",
      type: "number",
      sources: [],
      valueRule: { kind: "manual" },
    });
    lonFieldId = findLocateCoordFieldId(next, "lon");
  }
  if (!addressFieldId) {
    const hasAddressTitle = next.outputFields.some((f) =>
      /^(address)$/i.test((f.alias || f.name).trim()),
    );
    next = addSheetOutputField(next, {
      name: SHEET_LOCATED_ADDRESS_NAME,
      alias: hasAddressTitle ? "Located Address" : "Address",
      type: "string",
      sources: [],
      valueRule: { kind: "manual" },
    });
    addressFieldId =
      findLocateAddressFieldId(next) ||
      next.outputFields[next.outputFields.length - 1]?.id ||
      null;
  }
  if (!latFieldId || !lonFieldId || !addressFieldId) {
    throw new Error("Could not add Latitude / Longitude / Address fields");
  }
  next = ensureSheetCoordinateFieldsRight(next);
  latFieldId = findLocateCoordFieldId(next, "lat") || latFieldId;
  lonFieldId = findLocateCoordFieldId(next, "lon") || lonFieldId;
  addressFieldId = findLocateAddressFieldId(next) || addressFieldId;
  return { session: next, latFieldId, lonFieldId, addressFieldId };
}

/**
 * Write geocode hits into Latitude / Longitude / Address. Skips rows that already have coords.
 */
export function applySheetLocateHits(
  session: SheetSession,
  rows: SheetPreviewRow[],
  hits: SheetLocateHit[],
): {
  session: SheetSession;
  located: number;
  skipped: number;
  unresolved: number;
} {
  const ensured = ensureSheetLocateCoordFields(session);
  const next = ensured.session;
  const { latFieldId, lonFieldId, addressFieldId } = ensured;
  const byId = new Map(rows.map((r) => [r.id, r]));
  const manualValues: SheetSession["manualValues"] = {
    ...(next.manualValues || {}),
  };
  let located = 0;
  let skipped = 0;
  let unresolved = 0;

  for (const hit of hits) {
    const row = byId.get(hit.id);
    if (!row) {
      unresolved += 1;
      continue;
    }
    if (sheetRowLatLon(next, row, { geometryFallback: false })) {
      skipped += 1;
      continue;
    }
    const lat = asFiniteNumber(hit.lat);
    const lng = asFiniteNumber(hit.lng);
    if (!hit.ok || lat == null || lng == null) {
      unresolved += 1;
      continue;
    }
    const cells: Record<string, string | number | boolean | null> = {
      ...(manualValues[row.id] || {}),
      [latFieldId]: lat,
      [lonFieldId]: lng,
    };
    const address = String(hit.label || "").trim();
    if (address) cells[addressFieldId] = address;
    manualValues[row.id] = cells;
    located += 1;
  }

  if (!located) {
    return { session: next, located, skipped, unresolved };
  }
  return {
    session: { ...next, manualValues },
    located,
    skipped,
    unresolved,
  };
}

function cellIsFilled(
  value: string | number | boolean | null | undefined,
): boolean {
  if (value === undefined || value === null) return false;
  if (typeof value === "string") return value.trim() !== "";
  return true;
}

export function coerceSheetFindAnswer(
  raw: string,
  type: SheetOutputField["type"],
): string | number | boolean | null {
  const t = raw.trim();
  if (!t) return null;
  if (type === "boolean") {
    const lower = t.toLowerCase();
    if (
      /^(yes|true|y|1|present|exists|found)$/.test(lower) ||
      lower.startsWith("yes")
    ) {
      return true;
    }
    if (
      /^(no|false|n|0|absent|none|not present)$/.test(lower) ||
      lower.startsWith("no ")
    ) {
      return false;
    }
    return t;
  }
  if (type === "number") {
    const m = t.replace(/,/g, "").match(/-?\d+(?:\.\d+)?/);
    if (!m) return t;
    const n = Number(m[0]);
    return Number.isFinite(n) ? n : t;
  }
  return t;
}

/**
 * Merge Find metric hits into the session. Never overwrites a filled manual cell.
 */
export function applySheetFindResults(
  session: SheetSession,
  hits: Array<{
    rowId: string;
    fields: Record<string, SheetFindCellResult>;
  }>,
): {
  session: SheetSession;
  answered: number;
  unknown: number;
  skipped: number;
} {
  const findFields = new Set(
    session.outputFields.filter(isSheetFindMetricField).map((f) => f.id),
  );
  if (!findFields.size || !hits.length) {
    return { session, answered: 0, unknown: 0, skipped: 0 };
  }
  const fieldById = new Map(session.outputFields.map((f) => [f.id, f]));
  const manualValues = { ...session.manualValues };
  const findResults = { ...(session.findResults || {}) };
  const cellStyles: NonNullable<SheetSession["cellStyles"]> = {
    ...(session.cellStyles || {}),
  };
  let answered = 0;
  let unknown = 0;
  let skipped = 0;
  let mutated = false;

  for (const hit of hits) {
    const rowId = String(hit.rowId || "").trim();
    if (!rowId || !hit.fields) continue;
    const rowManual = { ...(manualValues[rowId] || {}) };
    const rowFind = { ...(findResults[rowId] || {}) };
    const rowStyles = { ...(cellStyles[rowId] || {}) };
    for (const [fieldId, cell] of Object.entries(hit.fields)) {
      if (!findFields.has(fieldId) || !cell) continue;
      if (cellIsFilled(rowManual[fieldId])) {
        skipped += 1;
        continue;
      }
      const field = fieldById.get(fieldId);
      const findRule =
        field?.valueRule?.kind === "find_metric" ? field.valueRule : null;
      const sourceId = findRule?.sourceFieldId;
      const status: SheetFindCellResult["status"] =
        cell.status === "answered"
          ? "answered"
          : cell.status === "unsupported"
            ? "unsupported"
            : "unknown";
      let value = cell.value;
      if (status === "answered" && typeof cell.value === "string" && field) {
        value = coerceSheetFindAnswer(cell.value, field.type);
      }
      if (status === "answered" && cellIsFilled(value)) {
        if (rowManual[fieldId] !== value) mutated = true;
        rowManual[fieldId] = value;
        answered += 1;
        const url = String(cell.url || rowFind[fieldId]?.url || "").trim();
        if (sourceId && url) {
          if (rowManual[sourceId] !== url) mutated = true;
          rowManual[sourceId] = url;
          rowStyles[sourceId] = { ...(rowStyles[sourceId] || {}), href: url };
        }
      } else {
        unknown += 1;
        if (findRule?.missMode === "label") {
          const label =
            (findRule.missLabel || SHEET_FIND_DEFAULT_MISS_LABEL).trim() ||
            SHEET_FIND_DEFAULT_MISS_LABEL;
          if (rowManual[fieldId] !== label) mutated = true;
          rowManual[fieldId] = label;
          value = label;
        } else {
          value = null;
        }
      }
      const nextCell = {
        status,
        value,
        url: cell.url || rowFind[fieldId]?.url,
        title: cell.title || rowFind[fieldId]?.title,
        excerpt: cell.excerpt || rowFind[fieldId]?.excerpt,
      };
      const prevCell = rowFind[fieldId];
      if (
        !prevCell ||
        prevCell.status !== nextCell.status ||
        prevCell.value !== nextCell.value ||
        prevCell.url !== nextCell.url ||
        prevCell.title !== nextCell.title ||
        prevCell.excerpt !== nextCell.excerpt
      ) {
        mutated = true;
      }
      rowFind[fieldId] = nextCell;
    }
    if (Object.keys(rowManual).length) manualValues[rowId] = rowManual;
    else delete manualValues[rowId];
    if (Object.keys(rowFind).length) findResults[rowId] = rowFind;
    else delete findResults[rowId];
    if (Object.keys(rowStyles).length) cellStyles[rowId] = rowStyles;
    else delete cellStyles[rowId];
  }

  if (!mutated) {
    return { session, answered, unknown, skipped };
  }

  return {
    session: {
      ...session,
      manualValues,
      findResults: Object.keys(findResults).length ? findResults : undefined,
      cellStyles: Object.keys(cellStyles).length ? cellStyles : undefined,
    },
    answered,
    unknown,
    skipped,
  };
}

export type SheetColumnFillHit = {
  id: string;
  status?: string;
  value?: string | number | boolean | null;
  featureId?: string;
  overlapN?: number;
  overlapValues?: string[];
  matchedKey?: string;
};

function ringContainsLngLat(
  lng: number,
  lat: number,
  ring: unknown,
): boolean {
  if (!Array.isArray(ring) || ring.length < 3) return false;
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i];
    const b = ring[j];
    if (!Array.isArray(a) || !Array.isArray(b)) continue;
    const xi = Number(a[0]);
    const yi = Number(a[1]);
    const xj = Number(b[0]);
    const yj = Number(b[1]);
    if (![xi, yi, xj, yj].every(Number.isFinite)) continue;
    const intersect =
      yi > lat !== yj > lat &&
      lng < ((xj - xi) * (lat - yi)) / (yj - yi || Number.EPSILON) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function polygonContainsLngLat(lng: number, lat: number, coords: unknown): boolean {
  if (!Array.isArray(coords) || !coords.length) return false;
  if (!ringContainsLngLat(lng, lat, coords[0])) return false;
  for (let i = 1; i < coords.length; i++) {
    if (ringContainsLngLat(lng, lat, coords[i])) return false;
  }
  return true;
}

function geometryContainsLngLat(
  geometry: Geometry | null | undefined,
  lng: number,
  lat: number,
): boolean {
  if (!geometry) return false;
  if (geometry.type === "Polygon") {
    return polygonContainsLngLat(lng, lat, geometry.coordinates);
  }
  if (geometry.type === "MultiPolygon") {
    return geometry.coordinates.some((poly) =>
      polygonContainsLngLat(lng, lat, poly),
    );
  }
  if (geometry.type === "GeometryCollection") {
    return (geometry.geometries || []).some((g) =>
      geometryContainsLngLat(g, lng, lat),
    );
  }
  return false;
}

function geojsonPropValue(
  props: Record<string, unknown> | null | undefined,
  nameField: string,
): string {
  if (!props) return "";
  const want = nameField.trim().toLowerCase();
  if (props[nameField] != null && String(props[nameField]).trim()) {
    return String(props[nameField]).trim();
  }
  for (const [k, v] of Object.entries(props)) {
    if (k.toLowerCase() === want && v != null && String(v).trim()) {
      return String(v).trim();
    }
  }
  return "";
}

function ringShoelaceArea(ring: unknown): number {
  if (!Array.isArray(ring) || ring.length < 3) return 0;
  let sum = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i];
    const b = ring[j];
    if (!Array.isArray(a) || !Array.isArray(b)) continue;
    const xi = Number(a[0]);
    const yi = Number(a[1]);
    const xj = Number(b[0]);
    const yj = Number(b[1]);
    if (![xi, yi, xj, yj].every(Number.isFinite)) continue;
    sum += xj * yi - xi * yj;
  }
  return Math.abs(sum) / 2;
}

function polygonArea(coords: unknown): number {
  if (!Array.isArray(coords) || !coords.length) return 0;
  let area = ringShoelaceArea(coords[0]);
  for (let i = 1; i < coords.length; i++) {
    area -= ringShoelaceArea(coords[i]);
  }
  return Math.max(0, area);
}

function geometryArea(geometry: Geometry | null | undefined): number {
  if (!geometry) return 0;
  if (geometry.type === "Polygon") {
    return polygonArea(geometry.coordinates);
  }
  if (geometry.type === "MultiPolygon") {
    return geometry.coordinates.reduce((sum, poly) => sum + polygonArea(poly), 0);
  }
  if (geometry.type === "GeometryCollection") {
    return (geometry.geometries || []).reduce(
      (sum, g) => sum + geometryArea(g),
      0,
    );
  }
  return 0;
}

function collapsePolygonContainsHits(
  groups: Map<
    string,
    { featureId: string; value: string; area: number }[]
  >,
  overlapMode: SheetPolygonOverlapMode,
  missMode: SheetPolygonMissMode,
): SheetColumnFillHit[] {
  const hits: SheetColumnFillHit[] = [];
  for (const [id, pairs] of groups) {
    const named = pairs.filter((x) => x.value);
    const unique: string[] = [];
    const seen = new Set<string>();
    for (const x of named) {
      const k = x.value.toLowerCase();
      if (seen.has(k)) continue;
      seen.add(k);
      unique.push(x.value);
    }
    const overlapValues = unique.slice(0, 8);
    if (unique.length === 1) {
      hits.push({
        id,
        status: "answered",
        value: unique[0],
        featureId: named[0]?.featureId,
        overlapN: pairs.length,
        overlapValues,
      });
      continue;
    }
    if (!unique.length) {
      if (missMode === "label" && pairs.length === 0) {
        hits.push({
          id,
          status: "answered",
          value: SHEET_POLYGON_OUTSIDE_LABEL,
          overlapN: 0,
          overlapValues: [],
        });
        continue;
      }
      hits.push({
        id,
        status: "empty",
        value: null,
        overlapN: pairs.length,
        overlapValues: [],
      });
      continue;
    }
    if (overlapMode === "join") {
      hits.push({
        id,
        status: "answered",
        value: unique.join(SHEET_POLYGON_OVERLAP_JOIN),
        featureId: named[0]?.featureId,
        overlapN: pairs.length,
        overlapValues,
      });
      continue;
    }
    if (overlapMode === "smallest" || overlapMode === "largest") {
      const withArea = named.filter((x) => x.area > 0);
      if (withArea.length) {
        const pick = withArea.reduce((best, cur) => {
          if (overlapMode === "smallest") {
            return cur.area < best.area ? cur : best;
          }
          return cur.area > best.area ? cur : best;
        });
        hits.push({
          id,
          status: "answered",
          value: pick.value,
          featureId: pick.featureId,
          overlapN: pairs.length,
          overlapValues,
        });
        continue;
      }
    }
    hits.push({
      id,
      status: "overlap",
      value: null,
      overlapN: pairs.length,
      overlapValues,
    });
  }
  return hits;
}

/** Same contain rules as the API, using the GeoJSON the map already loaded. */
export function hitsFromPolygonGeojson(
  points: { id: string; lng: number; lat: number }[],
  fc: FeatureCollection | null | undefined,
  nameField: string,
  opts?: {
    overlapMode?: SheetPolygonOverlapMode | string;
    missMode?: SheetPolygonMissMode | string;
  },
): SheetColumnFillHit[] {
  const overlapMode = normalizeSheetPolygonOverlapMode(opts?.overlapMode);
  const missMode = normalizeSheetPolygonMissMode(opts?.missMode);
  const groups = new Map<
    string,
    { featureId: string; value: string; area: number }[]
  >();
  for (const p of points) groups.set(p.id, []);
  for (const feat of fc?.features || []) {
    const g = feat.geometry;
    if (!g) continue;
    const value = geojsonPropValue(
      (feat.properties || {}) as Record<string, unknown>,
      nameField,
    );
    const fid = String(
      feat.id ?? (feat.properties as { id?: unknown } | null)?.id ?? "",
    );
    const area = geometryArea(g);
    for (const p of points) {
      if (!geometryContainsLngLat(g, p.lng, p.lat)) continue;
      groups.get(p.id)!.push({ featureId: fid, value, area });
    }
  }
  return collapsePolygonContainsHits(groups, overlapMode, missMode);
}

export function polygonFillHitIsOutside(
  hit: SheetColumnFillHit | undefined,
): boolean {
  if (!hit) return true;
  if (hit.status === "answered" || hit.status === "overlap") return false;
  return !(typeof hit.overlapN === "number" && hit.overlapN > 0);
}

export function polygonFillHitQuality(hits: SheetColumnFillHit[]): number {
  let n = 0;
  for (const h of hits) {
    if (!polygonFillHitIsOutside(h)) n += 1;
  }
  return n;
}

/** Keep PostGIS hits; replace false "Outside" with map-GeoJSON contains. */
export function mergePolygonFillHits(
  primary: SheetColumnFillHit[],
  fallback: SheetColumnFillHit[],
): SheetColumnFillHit[] {
  if (!fallback.length) return primary;
  if (!primary.length) return fallback;
  const byId = new Map<string, SheetColumnFillHit>();
  for (const h of primary) {
    const id = String(h.id || "").trim();
    if (id) byId.set(id, h);
  }
  for (const h of fallback) {
    const id = String(h.id || "").trim();
    if (!id) continue;
    const cur = byId.get(id);
    if (polygonFillHitIsOutside(cur) && !polygonFillHitIsOutside(h)) {
      byId.set(id, h);
    } else if (!cur) {
      byId.set(id, h);
    }
  }
  return [...byId.values()];
}

/**
 * Merge From polygon / From table hits. Never overwrites a filled manual cell.
 * Unique contain / unique key → value; miss or overlap → empty + provenance.
 */
export function applySheetColumnFillHits(
  session: SheetSession,
  fieldId: string,
  hits: SheetColumnFillHit[],
): {
  session: SheetSession;
  filled: number;
  skipped: number;
  empty: number;
  overlap: number;
} {
  const field = session.outputFields.find((f) => f.id === fieldId);
  if (
    !field ||
    (!isSheetSpatialWithinField(field) &&
      !isSheetLookupField(field)) ||
    !hits.length
  ) {
    return { session, filled: 0, skipped: 0, empty: 0, overlap: 0 };
  }
  const manualValues = { ...session.manualValues };
  const columnFillResults = { ...(session.columnFillResults || {}) };
  const findResults = { ...(session.findResults || {}) };
  const lookupRule =
    field.valueRule?.kind === "lookup" ? field.valueRule : null;
  const sourceTitle = (lookupRule?.sourceTitle || "").trim();
  const sourceUrl = (lookupRule?.sourceUrl || "").trim();
  let filled = 0;
  let skipped = 0;
  let empty = 0;
  let overlap = 0;

  for (const hit of hits) {
    const rowId = String(hit.id || "").trim();
    if (!rowId) continue;
    const rowManual = { ...(manualValues[rowId] || {}) };
    if (cellIsFilled(rowManual[fieldId])) {
      skipped += 1;
      continue;
    }
    const statusRaw = String(hit.status || "empty");
    const status: SheetColumnFillResult["status"] =
      statusRaw === "answered" ||
      statusRaw === "overlap" ||
      statusRaw === "unmatched"
        ? statusRaw
        : "empty";
    const rawValue: string | number | boolean | null =
      status === "answered" && cellIsFilled(hit.value)
        ? (hit.value as string | number | boolean)
        : null;
    const value: string | number | boolean | null =
      field.type === "number" && typeof rawValue === "string"
        ? (() => {
            const n = Number(String(rawValue).replace(/[,$%\s]/g, ""));
            return Number.isFinite(n) ? n : rawValue;
          })()
        : rawValue;
    const result: SheetColumnFillResult = {
      status,
      value,
      ...(hit.featureId ? { featureId: hit.featureId } : {}),
      ...(typeof hit.overlapN === "number" ? { overlapN: hit.overlapN } : {}),
      ...(Array.isArray(hit.overlapValues) && hit.overlapValues.length
        ? {
            overlapValues: hit.overlapValues
              .map((v) => String(v || "").trim())
              .filter(Boolean)
              .slice(0, 8),
          }
        : {}),
      ...(hit.matchedKey ? { matchedKey: hit.matchedKey } : {}),
    };
    if (status === "answered" && cellIsFilled(value)) {
      rowManual[fieldId] = value as string | number | boolean;
      filled += 1;
      if (lookupRule && (sourceTitle || sourceUrl)) {
        const matched = String(hit.matchedKey || "").trim();
        const label = sourceTitle || sourceUrl;
        const rowFind = { ...(findResults[rowId] || {}) };
        rowFind[fieldId] = {
          status: "answered",
          value,
          ...(sourceUrl ? { url: sourceUrl } : {}),
          title: label,
          excerpt: matched
            ? `Matched ${lookupRule.lookupKeyField} = ${matched} in ${label}`
            : `From ${label}`,
        };
        findResults[rowId] = rowFind;
      }
    } else if (status === "overlap") {
      overlap += 1;
      empty += 1;
    } else {
      empty += 1;
    }
    if (Object.keys(rowManual).length) manualValues[rowId] = rowManual;
    columnFillResults[rowId] = {
      ...(columnFillResults[rowId] || {}),
      [fieldId]: result,
    };
  }

  return {
    session: {
      ...session,
      manualValues,
      columnFillResults: Object.keys(columnFillResults).length
        ? columnFillResults
        : undefined,
      findResults: Object.keys(findResults).length ? findResults : undefined,
    },
    filled,
    skipped,
    empty,
    overlap,
  };
}

function foldSheetLookupKey(raw: unknown): string {
  return String(raw ?? "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}

function foldSheetLookupFieldName(field: SheetOutputField): string {
  return `${field.alias || ""} ${field.name}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function isSheetLookupLocationField(field: SheetOutputField): boolean {
  const words = foldSheetLookupFieldName(field).split(" ").filter(Boolean);
  return (
    words.includes("state") ||
    words.includes("province") ||
    words.includes("county") ||
    words.includes("st")
  );
}

function sheetLookupCellText(
  session: SheetSession,
  field: SheetOutputField,
  row: SheetPreviewRow,
): string {
  return foldSheetLookupKey(
    resolveSheetCellValue(
      field,
      row,
      session.manualValues,
      session.aiSuggestions,
      session,
    ),
  );
}

export function sheetRowPassesSheetView(
  session: SheetSession,
  row: SheetPreviewRow,
): boolean {
  const filters = session.sheetView?.columnFilters;
  if (!sheetStackedFiltersAreActive(filters)) return true;
  return (filters || []).every((filter) => {
    if (!sheetColumnFilterIsActive(filter)) return true;
    if (filter.fieldId === "__status") {
      return cellPassesColumnFilter(sheetRowStatusLabel(row, activeSheetMatchRole(session)), filter);
    }
    const field = session.outputFields.find((item) => item.id === filter.fieldId);
    if (!field) return true;
    const display = formatSheetCellDisplay(
      resolveSheetCellValue(
        field,
        row,
        session.manualValues,
        session.aiSuggestions,
        session,
      ),
      field,
    );
    return cellPassesColumnFilter(display, filter);
  });
}

/** Hidden columns stay off the saved copy. The open sheet is unchanged. */
export function sheetSessionWithoutHiddenFields(session: SheetSession): SheetSession {
  const hidden = new Set(session.sheetView?.hiddenFieldIds || []);
  if (!hidden.size) return session;
  return {
    ...session,
    outputFields: session.outputFields.filter((field) => !hidden.has(field.id)),
  };
}

function sheetLookupSharedExtraNames(
  thisSession: SheetSession,
  otherSession: SheetSession,
  excludeFieldIds: Set<string>,
): string[] {
  const thisByName = new Map<string, SheetOutputField>();
  for (const field of thisSession.outputFields) {
    if (
      excludeFieldIds.has(field.id) ||
      sheetIsCoordinateField(field, thisSession)
    ) {
      continue;
    }
    const name = foldSheetLookupFieldName(field);
    if (name) thisByName.set(name, field);
  }
  const names: string[] = [];
  const seen = new Set<string>();
  for (const field of otherSession.outputFields) {
    if (
      excludeFieldIds.has(field.id) ||
      sheetIsCoordinateField(field, otherSession)
    ) {
      continue;
    }
    const name = foldSheetLookupFieldName(field);
    if (!name || seen.has(name) || !thisByName.has(name)) continue;
    seen.add(name);
    names.push(name);
  }
  names.sort((a, b) => {
    const aLoc = a === "state" || a === "st" || a.endsWith(" state") ? 0 : 1;
    const bLoc = b === "state" || b === "st" || b.endsWith(" state") ? 0 : 1;
    return aLoc - bLoc || a.localeCompare(b);
  });
  return names;
}

function sheetLookupExtras(
  session: SheetSession,
  row: SheetPreviewRow,
  names: string[],
): Record<string, string> {
  const byName = new Map<string, SheetOutputField>();
  for (const field of session.outputFields) {
    const name = foldSheetLookupFieldName(field);
    if (name && !byName.has(name)) byName.set(name, field);
  }
  const extras: Record<string, string> = {};
  for (const name of names) {
    const f = byName.get(name);
    if (!f) continue;
    extras[name] = sheetLookupCellText(session, f, row);
  }
  return extras;
}

type SheetLookupHit = {
  value: string | number | boolean;
  extras: Record<string, string>;
};

function narrowSheetLookupHits(
  hits: SheetLookupHit[],
  srcExtras: Record<string, string>,
  extraNames: string[],
): SheetLookupHit[] {
  if (hits.length <= 1) return hits;
  let next = hits;
  for (const name of extraNames) {
    const want = srcExtras[name];
    if (!want) continue;
    const narrowed = next.filter((hit) => hit.extras[name] === want);
    if (narrowed.length) next = narrowed;
    if (next.length <= 1) return next;
  }
  return next;
}

function sheetLookupLocationNames(
  otherSession: SheetSession,
  extraNames: string[],
): string[] {
  const byName = new Map<string, SheetOutputField>();
  for (const field of otherSession.outputFields) {
    const name = foldSheetLookupFieldName(field);
    if (name && !byName.has(name)) byName.set(name, field);
  }
  return extraNames.filter((name) => {
    const f = byName.get(name);
    return f
      ? isSheetLookupLocationField(f)
      : name === "state" || name === "st";
  });
}

function consensusSheetLookupLocation(
  pairs: Array<{ srcExtras: Record<string, string>; hits: SheetLookupHit[] }>,
  locationNames: string[],
): Record<string, string> {
  const picked: Record<string, string> = {};
  for (const name of locationNames) {
    const counts = new Map<string, number>();
    for (const pair of pairs) {
      if (pair.srcExtras[name]) continue;
      if (pair.hits.length !== 1) continue;
      const loc = pair.hits[0]!.extras[name];
      if (!loc) continue;
      counts.set(loc, (counts.get(loc) || 0) + 1);
    }
    let best = "";
    let bestN = 0;
    for (const [loc, n] of counts) {
      if (n > bestN) {
        best = loc;
        bestN = n;
      }
    }
    if (best) picked[name] = best;
  }
  return picked;
}

function aggregateSheetLookupHits(
  hits: Array<string | number | boolean>,
  mode: "first" | "average" | "join",
): string | number | boolean | null {
  if (!hits.length) return null;
  if (mode === "average") {
    const nums = hits
      .map((v) =>
        typeof v === "number" ? v : Number(String(v).replace(/,/g, "")),
      )
      .filter((n) => Number.isFinite(n));
    if (!nums.length) return hits[0]!;
    const avg = nums.reduce((a, b) => a + b, 0) / nums.length;
    return Math.round(avg * 1000) / 1000;
  }
  if (mode === "join") {
    return [...new Set(hits.map((v) => String(v).trim()).filter(Boolean))].join(
      ", ",
    );
  }
  return hits[0]!;
}

/**
 * Fill a sheet_lookup column from another workbook sheet (exact folded key,
 * not contains). Shared columns such as State break ties when one name
 * appears on several lookup rows (PacifiCorp in CA vs OR).
 */
export function applySheetLookup(input: {
  session: SheetSession;
  field: SheetOutputField;
  thisRows: SheetPreviewRow[];
  otherSession: SheetSession;
  otherRows: SheetPreviewRow[];
}): {
  session: SheetSession;
  filled: number;
  skipped: number;
  unmatched: number;
} {
  const { field, thisRows, otherSession, otherRows } = input;
  if (!isCrossSheetLookupField(field) || field.valueRule?.kind !== "sheet_lookup") {
    return { session: input.session, filled: 0, skipped: 0, unmatched: 0 };
  }
  const rule = field.valueRule;
  const keyField = otherSession.outputFields.find((f) => f.id === rule.keyFieldId);
  const valueField = otherSession.outputFields.find(
    (f) => f.id === rule.valueFieldId,
  );
  const rowKey = input.session.outputFields.find(
    (f) => f.id === rule.rowKeyFieldId,
  );
  if (!keyField || !valueField || !rowKey) {
    return { session: input.session, filled: 0, skipped: 0, unmatched: 0 };
  }
  const extraNames = sheetLookupSharedExtraNames(
    input.session,
    otherSession,
    new Set([keyField.id, valueField.id, rowKey.id, field.id]),
  );
  const locationNamesOnLookup = otherSession.outputFields
    .filter(
      (f) =>
        isSheetLookupLocationField(f) &&
        f.id !== keyField.id &&
        f.id !== valueField.id,
    )
    .map((f) => foldSheetLookupFieldName(f))
    .filter(Boolean);
  const extraForHits = [...new Set([...extraNames, ...locationNamesOnLookup])];
  const buckets = new Map<string, SheetLookupHit[]>();
  for (const row of otherRows) {
    if (isSheetTitleRow(row.id)) continue;
    if (!sheetRowPassesSheetView(otherSession, row)) continue;
    const k = sheetLookupCellText(otherSession, keyField, row);
    if (!k) continue;
    const v = resolveSheetCellValue(
      valueField,
      row,
      otherSession.manualValues,
      otherSession.aiSuggestions,
      otherSession,
    );
    if (v == null || v === "") continue;
    const list = buckets.get(k) || [];
    list.push({
      value: v,
      extras: sheetLookupExtras(otherSession, row, extraForHits),
    });
    buckets.set(k, list);
  }
  const mode = rule.aggregate === "average" || rule.aggregate === "join"
    ? rule.aggregate
    : "first";
  const pending: Array<{
    row: SheetPreviewRow;
    k: string;
    srcExtras: Record<string, string>;
    hits: SheetLookupHit[];
  }> = [];
  for (const row of thisRows) {
    if (isSheetTitleRow(row.id)) continue;
    const k = sheetLookupCellText(input.session, rowKey, row);
    const srcExtras = sheetLookupExtras(input.session, row, extraNames);
    const raw = k ? buckets.get(k) || [] : [];
    const hits = narrowSheetLookupHits(raw, srcExtras, extraNames);
    pending.push({ row, k, srcExtras, hits });
  }
  const locationNames = sheetLookupLocationNames(otherSession, extraForHits);
  const consensus = consensusSheetLookupLocation(pending, locationNames);
  const manualValues = { ...input.session.manualValues };
  const columnFillResults = { ...(input.session.columnFillResults || {}) };
  let filled = 0;
  const skipped = 0;
  let unmatched = 0;
  for (const item of pending) {
    const rowManual = { ...(manualValues[item.row.id] || {}) };
    let hits = item.hits;
    if (hits.length > 1 && Object.keys(consensus).length) {
      const narrowed = narrowSheetLookupHits(hits, consensus, locationNames);
      if (narrowed.length) hits = narrowed;
    }
    const value = hits.length
      ? aggregateSheetLookupHits(
          hits.map((h) => h.value),
          mode,
        )
      : null;
    if (value == null || value === "") {
      unmatched += 1;
      continue;
    }
    rowManual[field.id] = value;
    manualValues[item.row.id] = rowManual;
    columnFillResults[item.row.id] = {
      ...(columnFillResults[item.row.id] || {}),
      [field.id]: { status: "answered", value, matchedKey: item.k || undefined },
    };
    filled += 1;
  }
  return {
    session: {
      ...input.session,
      manualValues,
      columnFillResults: Object.keys(columnFillResults).length
        ? columnFillResults
        : undefined,
    },
    filled,
    skipped,
    unmatched,
  };
}

export function sheetLineagePayload(session: SheetSession): Record<
  string,
  unknown
> {
  return {
    sources: session.sources,
    join: session.join,
    primaryFieldId: session.primaryFieldId ?? null,
    geometryFieldId: session.geometryFieldId ?? null,
    outputFields: session.outputFields.map((f) => ({
      id: f.id,
      name: f.name,
      alias: f.alias,
      description: f.description,
      type: f.type,
      sources: f.sources,
      valueRule: f.valueRule,
    })),
  };
}
