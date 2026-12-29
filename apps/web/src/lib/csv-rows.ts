/** RFC 4180 CSV from attribute rows (sheet / table / GeoJSON props). */

import { rankFieldsForDisplay } from "@/lib/field-priority";

function cell(v: unknown): string {
  if (v == null) return "";
  const s = String(v);
  if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function availableKeys(rows: Record<string, unknown>[]): string[] {
  const seen = new Set<string>();
  const keys: string[] = [];
  for (const row of rows) {
    for (const k of Object.keys(row)) {
      if (!k || k.startsWith("__") || seen.has(k)) continue;
      seen.add(k);
      keys.push(k);
    }
  }
  return keys;
}

/** Keep `preferred` order; map aliases onto real property keys. */
export function orderCsvColumns(
  preferred: string[] | undefined,
  available: string[],
): string[] {
  const avail = available.filter((k) => k && !k.startsWith("__"));
  if (!preferred?.length) return avail;
  const exact = new Set(avail);
  const lower = new Map(avail.map((k) => [k.toLowerCase(), k]));
  const out: string[] = [];
  const seen = new Set<string>();
  for (const p of preferred) {
    if (!p || p.startsWith("__")) continue;
    const hit = exact.has(p) ? p : lower.get(p.toLowerCase());
    if (!hit || seen.has(hit)) continue;
    out.push(hit);
    seen.add(hit);
  }
  return out.length ? out : avail;
}

export function rowsToCsv(
  rows: Record<string, unknown>[],
  columns?: string[],
): string {
  if (!rows.length && !columns?.length) return "";
  const available = availableKeys(rows);
  const keys = columns?.length
    ? orderCsvColumns(columns, available.length ? available : columns)
    : rankFieldsForDisplay(available, { rows });
  if (!keys.length) return "";
  const lines = [keys.map(cell).join(",")];
  for (const row of rows) {
    lines.push(keys.map((k) => cell(row[k])).join(","));
  }
  return lines.join("\r\n");
}

export function csvDownloadName(title: string): string {
  const base = (title || "dataset")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 48);
  return `${base || "dataset"}.csv`;
}

export function downloadCsvText(filename: string, csv: string) {
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename.endsWith(".csv") ? filename : `${filename}.csv`;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
}
