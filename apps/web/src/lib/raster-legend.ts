/** Shared raster legend: class code → attributes stored on the raster. */

export type RasterLegend = {
  columns: string[];
  entries: Record<string, string[]>;
  source?: "attribute_table" | "categories" | "none";
  charts?: string[];
};

export type RasterPaletteRow = {
  value: string;
  color: string;
  count: number;
  percent: number;
};

export function emptyLegend(): RasterLegend {
  return { columns: [], entries: {}, source: "none", charts: [] };
}

export function valuesFor(legend: RasterLegend, code: string): string[] {
  const stored = legend.entries[code] || [];
  return legend.columns.map((_, index) => stored[index] || "");
}

/** Roll pixel counts up to one attribute column. */
export function aggregateByAttribute(
  palette: RasterPaletteRow[],
  legend: RasterLegend,
  column: string,
): { label: string; color: string; count: number; percent: number }[] {
  const index = legend.columns.indexOf(column);
  if (index < 0) return [];
  const buckets = new Map<string, { count: number; color: string; best: number }>();
  let total = 0;
  for (const row of palette) {
    const count = Number(row.count) || 0;
    if (count <= 0) continue;
    total += count;
    const label = (valuesFor(legend, row.value)[index] || "").trim() || "Unlabeled";
    const current = buckets.get(label) || {
      count: 0,
      color: row.color,
      best: -1,
    };
    current.count += count;
    if (count > current.best) {
      current.best = count;
      current.color = row.color;
    }
    buckets.set(label, current);
  }
  const rows = [...buckets.entries()].map(([label, bucket]) => ({
    label,
    color: bucket.color,
    count: bucket.count,
    percent: total > 0 ? (bucket.count / total) * 100 : 0,
  }));
  rows.sort((a, b) => b.count - a.count);
  return rows;
}
