/**
 * Schema-agnostic helpers for the Quick Analysis floating pane.
 */

import {
  detectNumericFields,
  isNumericColumn,
  toNumber,
  type ChartRow,
} from "@/lib/chart-model";
import { rowsFromGeoJson } from "@/lib/chart-data";
import type { FeatureCollection } from "@/lib/layer-filter";

export type FieldSummary = {
  rowCount: number;
  fieldCount: number;
  numericFields: string[];
  textFields: string[];
  fields: string[];
};

export type ExtremeRow = {
  value: number;
  label: string;
  row: ChartRow;
};

export type FrequencyRow = {
  value: string;
  count: number;
};

export type IqrOutlierResult = {
  values: number[];
  q1: number;
  q3: number;
  iqr: number;
  fenceLow: number;
  fenceHigh: number;
  outliers: ExtremeRow[];
  inlierCount: number;
};

/** Prefer GeoJSON properties; fall back to attribute API rows. */
export function rowsFromLayer(
  geojson: FeatureCollection | null | undefined,
  attrRows?: ChartRow[] | null,
): ChartRow[] {
  const fromGeo = rowsFromGeoJson(geojson);
  if (fromGeo.length) return fromGeo;
  return attrRows || [];
}

export function fieldSummary(rows: ChartRow[]): FieldSummary {
  const fields =
    rows.length > 0
      ? Object.keys(rows[0]!).sort((a, b) => a.localeCompare(b))
      : [];
  const numericFields = detectNumericFields(rows);
  const numericSet = new Set(numericFields);
  const textFields = fields.filter((f) => !numericSet.has(f));
  return {
    rowCount: rows.length,
    fieldCount: fields.length,
    numericFields,
    textFields,
    fields,
  };
}

function displayLabel(row: ChartRow, labelField?: string | null): string {
  if (labelField && row[labelField] != null && row[labelField] !== "") {
    return String(row[labelField]);
  }
  for (const key of ["name", "Name", "title", "Title", "id", "ID", "label", "Label"]) {
    if (row[key] != null && row[key] !== "") return String(row[key]);
  }
  return "—";
}

export function topExtremes(
  rows: ChartRow[],
  field: string,
  which: "max" | "min",
  n = 10,
  labelField?: string | null,
): ExtremeRow[] {
  const scored: ExtremeRow[] = [];
  for (const row of rows) {
    const value = toNumber(row[field]);
    if (value == null) continue;
    scored.push({
      value,
      label: displayLabel(row, labelField),
      row,
    });
  }
  scored.sort((a, b) => (which === "min" ? a.value - b.value : b.value - a.value));
  return scored.slice(0, Math.max(1, n));
}

export function valueFrequencies(
  rows: ChartRow[],
  field: string,
  cap = 40,
): FrequencyRow[] {
  const counts = new Map<string, number>();
  for (const row of rows) {
    const raw = row[field];
    const key =
      raw == null || raw === ""
        ? "(empty)"
        : String(raw).trim() || "(empty)";
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  return [...counts.entries()]
    .map(([value, count]) => ({ value, count }))
    .sort((a, b) => b.count - a.count || a.value.localeCompare(b.value))
    .slice(0, Math.max(1, cap));
}

function quantile(sorted: number[], q: number): number {
  if (!sorted.length) return 0;
  if (sorted.length === 1) return sorted[0]!;
  const pos = (sorted.length - 1) * q;
  const base = Math.floor(pos);
  const rest = pos - base;
  const a = sorted[base]!;
  const b = sorted[Math.min(sorted.length - 1, base + 1)]!;
  return a + rest * (b - a);
}

export function iqrOutliers(
  rows: ChartRow[],
  field: string,
  labelField?: string | null,
): IqrOutlierResult | null {
  if (!isNumericColumn(rows, field)) return null;
  const values: number[] = [];
  const paired: ExtremeRow[] = [];
  for (const row of rows) {
    const value = toNumber(row[field]);
    if (value == null) continue;
    values.push(value);
    paired.push({
      value,
      label: displayLabel(row, labelField),
      row,
    });
  }
  if (values.length < 4) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const q1 = quantile(sorted, 0.25);
  const q3 = quantile(sorted, 0.75);
  const iqr = q3 - q1;
  const fenceLow = q1 - 1.5 * iqr;
  const fenceHigh = q3 + 1.5 * iqr;
  const outliers = paired
    .filter((p) => p.value < fenceLow || p.value > fenceHigh)
    .sort((a, b) => Math.abs(b.value) - Math.abs(a.value));
  return {
    values: sorted,
    q1,
    q3,
    iqr,
    fenceLow,
    fenceHigh,
    outliers,
    inlierCount: paired.length - outliers.length,
  };
}

/** Infer a rough geometry kind from the first feature. */
export function inferGeometryKindLabel(
  geojson: FeatureCollection | null | undefined,
): string | null {
  const g = geojson?.features?.[0]?.geometry;
  if (!g || typeof g !== "object" || !("type" in g)) return null;
  const t = String((g as { type?: string }).type || "");
  if (t.includes("Point")) return "Point";
  if (t.includes("Line")) return "Line";
  if (t.includes("Polygon")) return "Polygon";
  return t || null;
}

export function formatAnalysisNumber(n: number): string {
  if (Number.isInteger(n)) return n.toLocaleString();
  return Number(n.toPrecision(6)).toLocaleString();
}
