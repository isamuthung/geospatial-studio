/** Build plottable series from attribute rows / GeoJSON props. */

import { maxOf, minOf } from "@/lib/array-stats";
import { classIndex, quantileBreaks } from "@/lib/bivariate";
import {
  type ChartConfig,
  type ChartRow,
  type ChartStyle,
  type ChartType,
  categoryLabel,
  isNumericColumn,
  seriesColor,
  toNumber,
  validateChart,
} from "@/lib/chart-model";
import { isCommonNumericSentinel } from "@/lib/layer-symbology";

export type ChartDatum = {
  label: string;
  value: number;
  color?: string;
  x?: number;
  y?: number;
};

export type BuiltChart = {
  type: ChartType;
  points: ChartDatum[];
  seriesLabels: string[];
  error: string | null;
  xTitle: string;
  yTitle: string;
};

export type ChartBuildOptions = {
  /** Resolve raw field names for default axis titles (aliases). */
  fieldTitle?: (field: string) => string;
  /** Extra numeric values to drop (layer + chart excludeValues). */
  excludeValues?: number[] | null;
  /** Drop null / empty cells for plotted fields. */
  excludeBlank?: boolean;
};

/** Hard caps after Other grouping. */
const MAX_CATEGORIES_PIE = 16;
const MAX_CATEGORIES_BAR = 16;
const MAX_SCATTER = 2000;

export function buildChartFromRows(
  rows: ChartRow[],
  chartType: ChartType,
  config: ChartConfig,
  style?: ChartStyle,
  opts?: ChartBuildOptions,
): BuiltChart {
  const xField = config.xField || "";
  const seriesField =
    config.series?.[0]?.field && config.series[0].field !== "__count__"
      ? config.series[0].field
      : null;
  const err = validateChart({
    rows,
    chartType,
    xField,
    valueField: seriesField || xField,
    yField: seriesField,
  });
  if (err) {
    return empty(chartType, err, style);
  }

  if (chartType === "scatter") {
    return buildScatter(rows, xField, seriesField || "", style, config, opts);
  }
  if (chartType === "histogram") {
    return buildHistogram(rows, seriesField || xField, style, config, opts);
  }
  if (chartType === "pie") {
    return buildCategorical(
      rows,
      xField,
      seriesField,
      style,
      true,
      config,
      opts,
    );
  }
  return buildCategorical(
    rows,
    xField,
    seriesField,
    style,
    false,
    config,
    opts,
  );
}

function excludeBan(
  config?: ChartConfig,
  opts?: ChartBuildOptions,
): Set<number> {
  return new Set(
    [...(config?.excludeValues || []), ...(opts?.excludeValues || [])].filter(
      (n) => Number.isFinite(n),
    ),
  );
}

function wantExcludeBlank(
  config?: ChartConfig,
  opts?: ChartBuildOptions,
): boolean {
  return Boolean(config?.excludeBlank || opts?.excludeBlank);
}

function isBlankCell(v: unknown): boolean {
  return v == null || (typeof v === "string" && v.trim() === "");
}

function dropExcludedNumber(
  n: number | null,
  ban: Set<number>,
  dropSentinels: boolean,
): number | null {
  if (n == null) return null;
  if (ban.has(n)) return null;
  if (dropSentinels && isCommonNumericSentinel(n)) return null;
  return n;
}

function fieldTitle(
  field: string,
  opts?: ChartBuildOptions,
  fallback = "",
): string {
  if (!field) return fallback;
  return opts?.fieldTitle?.(field) || field;
}

function empty(
  type: ChartType,
  error: string,
  style?: ChartStyle,
): BuiltChart {
  return {
    type,
    points: [],
    seriesLabels: [],
    error,
    xTitle: style?.xAxisTitle || "",
    yTitle: style?.yAxisTitle || "",
  };
}

/** Color scatter points from a bivariate class matrix (same as map symbology). */
export function applyBivariateScatterColors(
  points: ChartDatum[],
  colors: string[],
  classesX: number,
  classesY: number,
): ChartDatum[] {
  const cx = Math.min(5, Math.max(2, classesX));
  const cy = Math.min(5, Math.max(2, classesY));
  if (!points.length || colors.length !== cx * cy) return points;
  const xs: number[] = [];
  const ys: number[] = [];
  for (const p of points) {
    if (p.x != null && p.y != null) {
      xs.push(p.x);
      ys.push(p.y);
    }
  }
  if (!xs.length) return points;
  const breaksX = quantileBreaks(xs, cx);
  const breaksY = quantileBreaks(ys, cy);
  return points.map((p) => {
    if (p.x == null || p.y == null) return p;
    const ix = classIndex(p.x, breaksX);
    const iy = classIndex(p.y, breaksY);
    return { ...p, color: colors[iy * cx + ix] || p.color };
  });
}

function buildScatter(
  rows: ChartRow[],
  xField: string,
  yField: string,
  style?: ChartStyle,
  config?: ChartConfig,
  opts?: ChartBuildOptions,
): BuiltChart {
  if (!xField || !yField || xField === yField) {
    return empty("scatter", "Scatter needs two distinct numeric fields.", style);
  }
  const ban = excludeBan(config, opts);
  const dropBlank = wantExcludeBlank(config, opts);
  const points: ChartDatum[] = [];
  for (const row of rows) {
    if (dropBlank && (isBlankCell(row[xField]) || isBlankCell(row[yField]))) {
      continue;
    }
    const x = dropExcludedNumber(toNumber(row[xField]), ban, true);
    const y = dropExcludedNumber(toNumber(row[yField]), ban, true);
    if (x == null || y == null) continue;
    points.push({
      label: `${x}, ${y}`,
      value: y,
      x,
      y,
      color: seriesColor(style, "points", 0),
    });
    if (points.length >= MAX_SCATTER) break;
  }
  if (!points.length) {
    return empty(
      "scatter",
      `No numeric pairs for ${xField} × ${yField}.`,
      style,
    );
  }
  const meta = config?.meta;
  const colored =
    meta?.kind === "correlation" &&
    meta.bivariateColors?.length &&
    meta.bivariateClassesX &&
    meta.bivariateClassesY
      ? applyBivariateScatterColors(
          points,
          meta.bivariateColors,
          meta.bivariateClassesX,
          meta.bivariateClassesY,
        )
      : points;
  return {
    type: "scatter",
    points: colored,
    seriesLabels: ["points"],
    error: null,
    xTitle: style?.xAxisTitle || fieldTitle(xField, opts),
    yTitle: style?.yAxisTitle || fieldTitle(yField, opts),
  };
}

function buildHistogram(
  rows: ChartRow[],
  field: string,
  style?: ChartStyle,
  config?: ChartConfig,
  opts?: ChartBuildOptions,
): BuiltChart {
  const ban = excludeBan(config, opts);
  const dropBlank = wantExcludeBlank(config, opts);
  const vals: number[] = [];
  for (const row of rows) {
    if (dropBlank && isBlankCell(row[field])) continue;
    const n = dropExcludedNumber(toNumber(row[field]), ban, false);
    if (n != null) vals.push(n);
  }
  if (!vals.length) return empty("histogram", "No data to plot.", style);
  const n = vals.length;
  // More bins when the sample is large so ranges stay readable.
  const bins = Math.min(16, Math.max(5, Math.ceil(Math.sqrt(n))));
  const min = minOf(vals);
  const max = maxOf(vals);
  const width = max === min ? 1 : (max - min) / bins;
  const counts = Array.from({ length: bins }, () => 0);
  for (const v of vals) {
    const i = Math.min(bins - 1, Math.floor((v - min) / width));
    counts[i]!++;
  }
  const points = counts.map((count, i) => {
    const a = min + i * width;
    const b = a + width;
    const label =
      max === min ? String(min) : `${formatNum(a)}–${formatNum(b)}`;
    return {
      label,
      value: count,
      color: seriesColor(style, label, i),
    };
  });
  return {
    type: "histogram",
    points,
    seriesLabels: points.map((p) => p.label),
    error: null,
    xTitle: style?.xAxisTitle || fieldTitle(field, opts),
    yTitle: style?.yAxisTitle || "Count",
  };
}

function buildCategorical(
  rows: ChartRow[],
  xField: string,
  valueField: string | null,
  style: ChartStyle | undefined,
  asPie: boolean,
  config: ChartConfig,
  opts?: ChartBuildOptions,
): BuiltChart {
  const type = asPie ? "pie" : config.chartType;
  const useCount =
    !valueField ||
    valueField === "__count__" ||
    Boolean(xField && valueField === xField);
  const counts = new Map<string, number>();
  const ban = excludeBan(config, opts);
  const dropBlank = wantExcludeBlank(config, opts);

  if (!xField) {
    // single numeric aggregate → one bar of sum/count
    if (useCount) {
      counts.set("All", rows.length);
    } else {
      let sum = 0;
      for (const row of rows) {
        if (dropBlank && isBlankCell(row[valueField!])) continue;
        const n = dropExcludedNumber(toNumber(row[valueField!]), ban, false);
        if (n != null) sum += n;
      }
      counts.set(fieldTitle(valueField!, opts, valueField!), sum);
    }
  } else if (useCount) {
    for (const row of rows) {
      if (dropBlank && isBlankCell(row[xField])) continue;
      const key = categoryLabel(row[xField]);
      counts.set(key, (counts.get(key) || 0) + 1);
    }
  } else if (isNumericColumn(rows, valueField)) {
    for (const row of rows) {
      if (dropBlank && isBlankCell(row[valueField!])) continue;
      const key = categoryLabel(row[xField]);
      const n = dropExcludedNumber(toNumber(row[valueField!]), ban, false);
      if (n == null) continue;
      counts.set(key, (counts.get(key) || 0) + n);
    }
  } else {
    for (const row of rows) {
      if (dropBlank && isBlankCell(row[xField])) continue;
      const key = categoryLabel(row[xField]);
      counts.set(key, (counts.get(key) || 0) + 1);
    }
  }

  let entries = [...counts.entries()].sort((a, b) => b[1] - a[1]);
  if (!entries.length) return empty(type, "No data to plot.", style);

  const maxCats = asPie ? MAX_CATEGORIES_PIE : MAX_CATEGORIES_BAR;
  const minPct = config.minSlicePercent ?? 1;
  // Thin pie slices are unreadable, so they fold by default. A short bar is
  // still readable, so bars only fold when asked.
  const wantGroup = asPie
    ? config.groupSmallSlices !== false
    : type === "bar" && config.groupSmallSlices === true;

  if (wantGroup) {
    entries = foldSmallCategories(entries, minPct, maxCats);
  } else if (entries.length > maxCats) {
    const head = entries.slice(0, maxCats - 1);
    const rest = entries.slice(maxCats - 1);
    const otherSum = rest.reduce((s, [, v]) => s + v, 0);
    entries = withOther(head, otherSum);
  }

  const points = entries.map(([label, value], i) => ({
    label,
    value,
    color: seriesColor(style, label, i),
  }));

  return {
    type,
    points,
    seriesLabels: points.map((p) => p.label),
    error: null,
    // An empty string means "no title"; only an unset title falls back to the field.
    xTitle: style?.xAxisTitle ?? fieldTitle(xField, opts, "Category"),
    yTitle:
      style?.yAxisTitle ||
      (useCount ? "Count" : fieldTitle(valueField || "", opts, "Value")),
  };
}

/** Fold slices under minPct into Other (pie/bar default). */
/** Add to the data's own "Other" category when it has one, so it never shows twice. */
function withOther(
  entries: [string, number][],
  sum: number,
): [string, number][] {
  if (!(sum > 0)) return entries;
  const at = entries.findIndex(([k]) => k.trim().toLowerCase() === "other");
  if (at < 0) return [...entries, ["Other", sum]];
  const [label, value] = entries[at]!;
  return [...entries.filter((_, i) => i !== at), [label, value + sum]];
}

export function foldSmallCategories(
  entries: [string, number][],
  minPct: number,
  maxCats: number,
): [string, number][] {
  const total = entries.reduce((s, [, v]) => s + v, 0) || 1;
  const named: [string, number][] = [];
  const small: [string, number][] = [];
  for (const [k, v] of entries) {
    if ((v / total) * 100 < minPct) small.push([k, v]);
    else named.push([k, v]);
  }
  // Folding one category only hides its name.
  if (small.length === 1) named.push(small.pop()!);
  const other = small.reduce((s, [, v]) => s + v, 0);
  if (!named.length) {
    const keepN = Math.min(8, entries.length);
    const head = entries.slice(0, keepN);
    const restSum = entries.slice(keepN).reduce((s, [, v]) => s + v, 0);
    return withOther(head, restSum);
  }
  let out = withOther(named, other);
  if (out.length > maxCats) {
    const head = out.slice(0, maxCats - 1);
    const restSum = out.slice(maxCats - 1).reduce((s, [, v]) => s + v, 0);
    out = withOther(head, restSum);
  }
  return out;
}

function formatNum(n: number): string {
  if (Math.abs(n) >= 1000) return n.toFixed(0);
  if (Math.abs(n) >= 10) return n.toFixed(1);
  return n.toFixed(2);
}

/** Integer percents that sum to 100 (largest remainder). Zero slices stay 0. */
export function integerPercents(values: number[]): number[] {
  const total = values.reduce((s, v) => s + v, 0);
  if (!values.length) return [];
  if (!(total > 0)) return values.map(() => 0);
  const raw = values.map((v) => (v / total) * 100);
  const floors = raw.map((r) => Math.floor(r + 1e-12));
  let leftover = 100 - floors.reduce((s, x) => s + x, 0);
  const order = values
    .map((v, i) => ({ i, frac: raw[i]! - floors[i]!, v }))
    .filter((x) => x.v > 0)
    .sort((a, b) => b.frac - a.frac || b.v - a.v);
  const out = [...floors];
  let k = 0;
  while (leftover > 0 && order.length) {
    out[order[k % order.length]!.i] += 1;
    leftover -= 1;
    k += 1;
  }
  return out;
}

export function formatChartCount(n: number): string {
  if (!Number.isFinite(n)) return "0";
  const rounded = Math.round(n);
  if (Math.abs(rounded) >= 1_000_000) {
    return `${(rounded / 1_000_000).toFixed(1)}M`;
  }
  return rounded.toLocaleString("en-US");
}

/** Pie share: `47% (312)`. Positive slices that round to 0 show `<1%`. */
export function formatPieShare(value: number, pct: number): string {
  const count = formatChartCount(value);
  if (value > 0 && pct <= 0) return `<1% (${count})`;
  return `${pct}% (${count})`;
}

/** Rows from GeoJSON features (properties). */
export function rowsFromGeoJson(
  fc: {
    features?: { properties?: Record<string, unknown> | null }[];
  } | null | undefined,
): ChartRow[] {
  return (fc?.features || [])
    .map((f) => f.properties || {})
    .filter((p) => p && typeof p === "object");
}
