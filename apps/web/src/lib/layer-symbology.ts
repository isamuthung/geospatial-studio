/** Build MapLibre paint props from LayerStyleSpec (no data refetch). */

import { maxOf, minOf } from "@/lib/array-stats";
import {
  bivariateColorExpression,
  defaultBivariateColors,
  quantileBreaks,
} from "@/lib/bivariate";
import { PLATFORM_DEFAULTS, familyColors } from "@/lib/color-system";
import { categoryLabel } from "@/lib/chart-model";
import { pointSizeExpression } from "@/lib/point-size-by-value";
import type {
  CategoricalValueStyle,
  LayerStyleSpec,
  SimpleStyle,
} from "@/lib/symbology-schema";
import {
  MIN_POINT_ICON_RADIUS,
  defaultLayerStyle,
  effectivePointFillColor,
  effectiveStyleIconId,
  pointIconCircleRadius,
  resolvePointIconColors,
} from "@/lib/symbology-schema";

function mul(a: number, b: number) {
  return Math.max(0, Math.min(1, a * b));
}

function strokeOn(s: SimpleStyle, geometry: LayerStyleSpec["geometry"]): boolean {
  if (geometry === "line") return true;
  if (s.strokeEnabled === false) return false;
  if ((s.strokeWidth ?? 0) <= 0) return false;
  if ((s.strokeOpacity ?? 0) <= 0) return false;
  return true;
}

/** Flat radius, or zoom-interpolated when `radiusByZoom` is set. */
function circleRadiusPaint(
  s: SimpleStyle,
): number | unknown[] {
  const stops = s.radiusByZoom;
  if (stops && stops.length >= 4 && stops.length % 2 === 0) {
    return ["interpolate", ["linear"], ["zoom"], ...stops];
  }
  return effectiveStyleIconId(s) ? pointIconCircleRadius(s) : (s.radius ?? 5);
}

/** MapLibre fill outlines are fixed ~1px; variable width uses the line layer. */
function fillOutlineColor(
  s: SimpleStyle,
  geometry: LayerStyleSpec["geometry"],
  outlined: boolean,
): string {
  if (!outlined) return "rgba(0,0,0,0)";
  // Prefer the controllable line layer for polygon outlines so width responds.
  if (geometry === "fill") return "rgba(0,0,0,0)";
  return s.strokeColor;
}

function outlineLineWidth(s: SimpleStyle, outlined: boolean): number {
  if (!outlined) return 0;
  const w = Number(s.strokeWidth);
  return Number.isFinite(w) && w > 0 ? w : 0;
}

/** Soft outer halo. Opacity is 0 until Glow is on, and only for that geometry. */
export type GlowSilhouetteStyle = {
  color: string;
  opacity: number;
  spread: number;
  blur: number;
  lines: boolean;
  points: boolean;
  pointRadius: number;
};

/** Paint stays off until Glow leaves the Coming soon stub in the symbology pane. */
export function glowIsAvailable(): boolean {
  return false;
}

export function glowPaint(style: LayerStyleSpec): {
  glowLine: Record<string, unknown>;
  glowCircle: Record<string, unknown>;
  silhouette: GlowSilhouetteStyle;
} {
  const s = style.simple;
  const on = glowIsAvailable() && s.glowEnabled === true;
  const intensity = Math.max(
    0,
    Math.min(1, Number(s.glowIntensity ?? 0.75) || 0),
  );
  const color = s.glowColor || s.strokeColor || s.fillColor || "#93c5fd";
  const fade = style.opacityMultiplier ?? 1;
  const glowOpacity = Math.max(
    0,
    Math.min(1, Number(s.glowOpacity ?? 0.75) || 0),
  );
  // Outside reach of the rim, in CSS pixels. Default hugs the outline.
  const spread = 6 + intensity * 18;
  const blur = 4 + intensity * 3;
  const opacity = on ? mul(glowOpacity, fade) : 0;
  const pointGlow = style.geometry === "circle";
  const base = circleRadiusPaint(s);
  const pad = 3 + intensity * 10;
  const glowRadius =
    typeof base === "number" ? base + pad : ["+", base, pad];
  const pointRadius = typeof base === "number" ? base : 5;
  return {
    glowLine: {
      "line-color": color,
      "line-width": spread,
      "line-blur": blur,
      "line-opacity": pointGlow ? 0 : opacity,
    },
    glowCircle: {
      "circle-color": color,
      "circle-radius": glowRadius,
      "circle-blur": Math.min(1.6, 0.4 + intensity * 0.85),
      "circle-opacity": pointGlow ? opacity : 0,
      "circle-stroke-width": 0,
    },
    silhouette: {
      color,
      opacity,
      spread,
      blur,
      lines: !pointGlow,
      points: pointGlow,
      pointRadius,
    },
  };
}

export function paintForSimple(
  style: LayerStyleSpec,
): {
  fill?: Record<string, unknown>;
  line?: Record<string, unknown>;
  circle?: Record<string, unknown>;
} {
  const s = style.simple;
  const o = style.opacityMultiplier ?? 1;
  const outlined = strokeOn(s, style.geometry);
  const fillOpacity =
    style.geometry === "line" ? 0 : mul(s.fillOpacity, o);
  const lineOpacity = outlined ? mul(s.strokeOpacity, o) : 0;
  const lineWidth = outlineLineWidth(s, outlined);

  return {
    fill: {
      "fill-color": s.fillColor,
      "fill-opacity": fillOpacity,
      "fill-outline-color": fillOutlineColor(s, style.geometry, outlined),
    },
    line: {
      "line-color": s.strokeColor,
      "line-width": lineWidth,
      "line-opacity": lineOpacity,
    },
    circle: {
      "circle-color": effectiveStyleIconId(s)
        ? resolvePointIconColors(s).disc
        : effectivePointFillColor(s),
      "circle-radius": circleRadiusPaint(s),
      "circle-opacity": mul(s.fillOpacity, o),
      "circle-stroke-color": s.strokeColor,
      "circle-stroke-width": lineWidth,
      "circle-stroke-opacity": outlined ? mul(s.strokeOpacity, o) : 0,
    },
  };
}

export function equalBreaks(values: number[], classes: number): number[] {
  if (!values.length || classes < 2) return [];
  const min = minOf(values);
  const max = maxOf(values);
  if (min === max) return [min];
  const step = (max - min) / classes;
  const breaks: number[] = [];
  for (let i = 1; i < classes; i++) breaks.push(min + step * i);
  return breaks;
}

/** Drop explicit exclude sentinels from a value sample. */
export function filterExcludedValues(
  values: number[],
  excludeValues?: number[] | null,
): number[] {
  if (!excludeValues?.length) return values;
  const ban = new Set(excludeValues.filter((n) => Number.isFinite(n)));
  if (!ban.size) return values;
  return values.filter((v) => !ban.has(v));
}

/** Common GIS nodata / overflow codes (CalEnviroScreen, Census extracts, etc.). */
export const COMMON_NUMERIC_SENTINELS = [
  -99999, -9999, -999, -99, -9, 9999, 99999,
] as const;

export function isCommonNumericSentinel(n: number): boolean {
  return (COMMON_NUMERIC_SENTINELS as readonly number[]).includes(n);
}

export const GRADUATED_CLASS_MIN = 2;
export const GRADUATED_CLASS_MAX = 24;
export const MAX_DISTINCT_CATEGORIES = 96;

type FeatureProps = { properties?: Record<string, unknown> | null };

const BOOLEANISH_LABELS = new Set([
  "true",
  "false",
  "yes",
  "no",
  "insufficient",
]);

function isBooleanishField(
  features: FeatureProps[],
  field: string,
): boolean {
  for (const f of features) {
    const label = categoryLabel(f.properties?.[field]);
    if (BOOLEANISH_LABELS.has(label.toLowerCase())) return true;
  }
  return false;
}

function numericZeroOrOne(raw: unknown): 0 | 1 | null {
  if (typeof raw === "boolean") return raw ? 1 : 0;
  if (typeof raw === "number" && Number.isFinite(raw)) {
    if (raw === 0) return 0;
    if (raw === 1) return 1;
    return null;
  }
  const s = String(raw).trim();
  if (s === "0") return 0;
  if (s === "1") return 1;
  return null;
}

/** Empty / whitespace is not a class. 0/1 fold into False/True on T/F fields. */
export function propertyToCategoryKey(
  raw: unknown,
  booleanish = false,
): string | null {
  if (raw == null || raw === "") return null;
  if (typeof raw === "string" && !raw.trim()) return null;
  if (booleanish) {
    const bit = numericZeroOrOne(raw);
    if (bit === 0) return "False";
    if (bit === 1) return "True";
  }
  const label = categoryLabel(raw);
  return label === "(empty)" ? null : label;
}

export function uniqueFieldValues(
  features: FeatureProps[] | null | undefined,
  field: string,
  cap = MAX_DISTINCT_CATEGORIES,
): { values: string[]; total: number; truncated: boolean } {
  if (!field || !features?.length) {
    return { values: [], total: 0, truncated: false };
  }
  const booleanish = isBooleanishField(features, field);
  const seen = new Set<string>();
  for (const f of features) {
    const key = propertyToCategoryKey(f.properties?.[field], booleanish);
    if (key) seen.add(key);
  }
  const all = [...seen].sort((a, b) =>
    a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" }),
  );
  return {
    values: all.slice(0, cap),
    total: all.length,
    truncated: all.length > cap,
  };
}

const SKIP_CATEGORICAL_FIELD =
  /^(id|fid|gid|oid|objectid|shapeid|shape|geom|geometry|lat|latitude|lon|lng|longitude|x|y|area|length|perimeter)$/i;

const NAMEISH_CATEGORICAL_FIELD = [
  /^name$/i,
  /^title$/i,
  /^label$/i,
  /^acronym$/i,
  /name$/i,
  /^type$/i,
  /type$/i,
  /^class$/i,
  /class$/i,
  /^utility/i,
  /^owner/i,
];

/** Prefer a name-like attribute with a handful of unique values. */
export function suggestCategoricalField(
  fields: string[] | null | undefined,
  features?: FeatureProps[] | null,
): string {
  const list = (fields || []).filter(
    (f) => f && !f.startsWith("__") && !SKIP_CATEGORICAL_FIELD.test(f),
  );
  if (!list.length) return "";
  const scored = list.map((field) => {
    const unique = uniqueFieldValues(features, field);
    let rank = 500;
    for (let i = 0; i < NAMEISH_CATEGORICAL_FIELD.length; i++) {
      if (NAMEISH_CATEGORICAL_FIELD[i]!.test(field)) {
        rank = i;
        break;
      }
    }
    const n = unique.values.length;
    if (n <= 1) rank += 200;
    else if (n > 48) rank += 80;
    return { field, rank, n };
  });
  scored.sort((a, b) => a.rank - b.rank || a.n - b.n);
  return (scored.find((s) => s.n >= 2) || scored[0])?.field || "";
}

export function assignDistinctColors(
  values: string[],
  paletteId?: string | null,
  reversed = false,
): Record<string, string> {
  if (!values.length) return {};
  const sampled = familyColors(
    paletteId || PLATFORM_DEFAULTS.sequential,
    values.length,
    Math.max(values.length, 8),
  );
  const ramp = reversed ? [...sampled].reverse() : sampled;
  const out: Record<string, string> = {};
  values.forEach((v, i) => {
    out[v] = ramp[i] || ramp[ramp.length - 1] || "#668be1";
  });
  return out;
}

function withoutExcludedCategories(
  values: string[],
  excluded?: string[] | null,
): string[] {
  if (!excluded?.length) return values;
  const skip = new Set(
    excluded.map((value) => value.trim().toLowerCase()).filter(Boolean),
  );
  return values.filter((value) => !skip.has(value.trim().toLowerCase()));
}

export function resolveCategoricalColors(
  style: LayerStyleSpec,
  features?: FeatureProps[] | null,
): Record<string, string> {
  const cat = style.categorical;
  if (!cat?.field) return {};
  const unique = uniqueFieldValues(features, cat.field);
  const names = withoutExcludedCategories(
    unique.values.length ? unique.values : Object.keys(cat.colors || {}),
    cat.excludedValues,
  );
  if (cat.assignment === "custom") {
    const out: Record<string, string> = {};
    for (const name of names) {
      out[name] =
        cat.valueStyles?.[name]?.fillColor ||
        cat.colors?.[name] ||
        cat.defaultColor ||
        style.simple.fillColor;
    }
    return out;
  }
  // Family: always sample the current palette so a Family click is not stuck
  // on stale `categorical.colors`.
  if (names.length) {
    return assignDistinctColors(names, cat.paletteId, Boolean(cat.reversed));
  }
  return {};
}

export function seedCategoricalValueStyles(
  values: string[],
  colors: Record<string, string>,
  simple: SimpleStyle,
  existing?: Record<string, CategoricalValueStyle> | null,
): Record<string, CategoricalValueStyle> {
  const out: Record<string, CategoricalValueStyle> = {
    ...(existing || {}),
  };
  for (const name of values) {
    if (out[name]) continue;
    out[name] = {
      fillColor: colors[name] || simple.fillColor,
      fillOpacity: simple.fillOpacity,
      strokeColor: simple.strokeColor,
      strokeWidth: simple.strokeWidth,
      strokeOpacity: simple.strokeOpacity,
      strokeEnabled: simple.strokeEnabled,
      radius: simple.radius,
    };
  }
  return out;
}

/** Match unique-value labels case-insensitively (True / true / boolean). */
export function categoricalMatchExpression(
  field: string,
  mapping: Record<string, string | number>,
  fallback: string | number,
): string | number | unknown[] {
  const expr: unknown[] = [
    "match",
    ["downcase", ["to-string", ["get", field]]],
  ];
  const seen = new Set<string>();
  for (const [key, val] of Object.entries(mapping)) {
    const k = String(key).trim().toLowerCase();
    if (!k || seen.has(k) || val == null) continue;
    const aliases = [k];
    if (k === "false" || k === "no") aliases.push("0");
    if (k === "true" || k === "yes") aliases.push("1");
    for (const alias of aliases) {
      if (seen.has(alias)) continue;
      seen.add(alias);
      expr.push(alias, val);
    }
  }
  if (seen.size < 1 || !field) return fallback;
  expr.push(fallback);
  return expr;
}

export function categoricalColorExpression(
  field: string,
  colors: Record<string, string>,
  fallback: string,
): unknown[] | string {
  const expr = categoricalMatchExpression(field, colors, fallback);
  return Array.isArray(expr) ? expr : fallback;
}

const COMMON_SENTINELS = COMMON_NUMERIC_SENTINELS;

/**
 * Suggest exclude values: common GIS nodata sentinels present in the sample,
 * plus mild IQR outliers that appear rarely (≤2% of features).
 */
export function suggestExcludeValues(values: number[]): number[] {
  if (!values.length) return [];
  const counts = new Map<number, number>();
  for (const v of values) {
    counts.set(v, (counts.get(v) || 0) + 1);
  }
  const suggested = new Set<number>();
  for (const s of COMMON_SENTINELS) {
    if (counts.has(s)) suggested.add(s);
  }
  if (values.length >= 8) {
    const sorted = [...values].sort((a, b) => a - b);
    const q1 = sorted[Math.floor(sorted.length * 0.25)]!;
    const q3 = sorted[Math.floor(sorted.length * 0.75)]!;
    const iqr = q3 - q1;
    if (iqr > 0) {
      const low = q1 - 3 * iqr;
      const high = q3 + 3 * iqr;
      const rareCap = Math.max(1, Math.floor(values.length * 0.02));
      for (const [v, c] of counts) {
        if (c <= rareCap && (v < low || v > high)) suggested.add(v);
      }
    }
  }
  return [...suggested].sort((a, b) => a - b);
}

/**
 * Whole-number equal intervals for choropleth (e.g. 0–20, 21–40, 41–60).
 * Returns inclusive integer [lo, hi] per class with no shared endpoints.
 */
export function equalIntegerClassBounds(
  values: number[],
  classes: number,
): { lo: number; hi: number }[] {
  if (!values.length || classes < 1) return [];
  const minV = Math.floor(minOf(values));
  const maxV = Math.ceil(maxOf(values));
  if (minV === maxV) {
    return Array.from({ length: classes }, () => ({ lo: minV, hi: maxV }));
  }
  // Bin width on the continuous range (60÷3 → 20), not count of integers (+1).
  const range = maxV - minV;
  const step = Math.max(1, Math.round(range / classes));
  const out: { lo: number; hi: number }[] = [];
  for (let i = 0; i < classes; i++) {
    const lo = i === 0 ? minV : out[i - 1]!.hi + 1;
    const hi = i === classes - 1 ? maxV : minV + (i + 1) * step;
    out.push({ lo, hi: Math.max(lo, hi) });
  }
  return out;
}

/** Shared-edge decimal bounds from equal / custom breaks. */
export function equalDecimalClassBounds(
  values: number[],
  classes: number,
  breaks?: number[],
): { lo: number; hi: number }[] {
  if (!values.length || classes < 1) return [];
  const min = minOf(values);
  const max = maxOf(values);
  const edges =
    breaks && breaks.length
      ? breaks
      : equalBreaks(values, Math.max(2, classes));
  const out: { lo: number; hi: number }[] = [];
  for (let i = 0; i < classes; i++) {
    const lo = i === 0 ? min : (edges[i - 1] ?? min);
    const hi = i === classes - 1 ? max : (edges[i] ?? max);
    out.push({ lo, hi });
  }
  return out;
}

/** MapLibre step edges from per-class bounds (next class lo, or this hi). */
export function breaksFromClassBounds(
  bounds: { lo: number; hi: number }[],
  mode: "exclusive" | "shared" = "shared",
): number[] {
  if (bounds.length < 2) return [];
  if (mode === "exclusive") {
    return bounds.slice(1).map((b) => b.lo);
  }
  return bounds.slice(0, -1).map((b) => b.hi);
}

/** True when class i overlaps or inverts relative to neighbors. */
export function classBoundsOverlapFlags(
  bounds: { lo: number; hi: number }[],
): boolean[] {
  return bounds.map((b, i) => {
    const hi = Number.isFinite(b.hi) ? b.hi : b.lo;
    if (!Number.isFinite(b.lo) || b.lo > hi) return true;
    const prev = bounds[i - 1];
    const next = bounds[i + 1];
    const prevHi = prev ? (Number.isFinite(prev.hi) ? prev.hi : prev.lo) : NaN;
    const nextLo = next?.lo;
    // A blank max means “this value”. Shared edges of ranges still meet.
    if (prev && b.lo === hi && prev.lo === prevHi && b.lo === prev.lo) return true;
    if (prev && b.lo < prevHi) return true;
    if (next && Number.isFinite(nextLo) && hi > nextLo) return true;
    return false;
  });
}

/** Inclusive [lo, hi] bounds for each graduated class from sample values. */
export function graduatedClassBounds(
  values: number[],
  classes: number,
  breaks?: number[],
  classBounds?: { lo: number; hi: number }[],
): { lo: number; hi: number }[] {
  if (classBounds?.length === classes) {
    return classBounds.map((b) => ({ lo: b.lo, hi: b.hi }));
  }
  return equalDecimalClassBounds(values, classes, breaks);
}

function formatBreakNum(n: number, whole = false): string {
  if (!Number.isFinite(n)) return "—";
  if (whole || Number.isInteger(n)) {
    return String(Math.round(n));
  }
  if (Math.abs(n) >= 1000) {
    return Number.isInteger(n) ? String(n) : n.toFixed(0);
  }
  const abs = Math.abs(n);
  if (abs >= 10) return n.toFixed(1);
  if (abs >= 1) return n.toFixed(2);
  return n.toPrecision(3).replace(/\.?0+$/, "");
}

/** Auto legend labels like "12.4 – 28.1" for numeric graduated classes. */
export function graduatedRangeLabels(
  values: number[],
  classes: number,
  breaks?: number[],
  opts?: {
    classBounds?: { lo: number; hi: number }[];
    wholeNumbers?: boolean;
  },
): string[] {
  const bounds = graduatedClassBounds(
    values,
    classes,
    breaks,
    opts?.classBounds,
  );
  if (!bounds.length) {
    return Array.from({ length: classes }, (_, i) => `Class ${i + 1}`);
  }
  const whole = Boolean(opts?.wholeNumbers);
  return bounds.map(({ lo, hi }) =>
    lo === hi
      ? formatBreakNum(lo, whole)
      : `${formatBreakNum(lo, whole)} – ${formatBreakNum(hi, whole)}`,
  );
}

/** Features with no value in the styled field. */
export const NO_DATA_COLOR = "#d4d4d8";

export function graduatedColorExpression(
  field: string,
  breaks: number[],
  palette: string[],
  fallback: string,
  excludeValues?: number[] | null,
): unknown[] {
  if (!field || !breaks.length) return ["literal", fallback];
  const expr: unknown[] = ["step", ["to-number", ["get", field]], palette[0]];
  for (let i = 0; i < breaks.length; i++) {
    expr.push(breaks[i], palette[Math.min(i + 1, palette.length - 1)]);
  }
  const excludes = (excludeValues || []).filter((n) => Number.isFinite(n));
  // "to-number" turns a missing value into 0, which would paint it as the lowest class.
  const cases: unknown[] = ["case", ["==", ["get", field], null], fallback];
  for (const v of excludes) {
    cases.push(["==", ["to-number", ["get", field]], v], fallback);
  }
  cases.push(expr);
  return cases;
}

export function paintForBivariate(
  style: LayerStyleSpec,
  sampleX?: number[],
  sampleY?: number[],
): {
  fill?: Record<string, unknown>;
  line?: Record<string, unknown>;
  circle?: Record<string, unknown>;
} {
  const g = style.graduated;
  const s = style.simple;
  const o = style.opacityMultiplier ?? 1;
  const outlined = strokeOn(s, style.geometry);
  const lineWidth = outlineLineWidth(s, outlined);
  const fallback = g?.defaultColor || NO_DATA_COLOR;

  if (!g?.field || !g.field2) {
    return paintForSimple(style);
  }

  const cx = Math.min(5, Math.max(2, g.bivariateClassesX || 3));
  const cy = Math.min(5, Math.max(2, g.bivariateClassesY || 3));
  const breaksX = g.bivariateEdgesX?.length
    ? g.bivariateEdgesX
    : g.breaks?.length
      ? g.breaks
      : quantileBreaks(sampleX || [], cx);
  const breaksY = g.bivariateBreaksY?.length
    ? g.bivariateBreaksY
    : g.bivariateEdgesY?.length
      ? g.bivariateEdgesY
      : quantileBreaks(sampleY || [], cy);
  const colors =
    g.bivariateColors?.length === cx * cy
      ? g.bivariateColors
      : defaultBivariateColors(
          cx,
          cy,
          (g.paletteId as string) ||
            PLATFORM_DEFAULTS.bivariate,
        );

  const colorExpr = bivariateColorExpression(
    g.field,
    g.field2,
    breaksX,
    breaksY,
    colors,
    fallback,
  );

  return {
    fill: {
      "fill-color": colorExpr,
      "fill-opacity": mul(s.fillOpacity, o),
      "fill-outline-color": fillOutlineColor(s, style.geometry, outlined),
    },
    line: {
      "line-color": s.strokeColor,
      "line-width": lineWidth,
      "line-opacity": outlined ? mul(s.strokeOpacity, o) : 0,
    },
    circle: {
      "circle-color": colorExpr,
      "circle-radius": circleRadiusPaint(s),
      "circle-opacity": mul(s.fillOpacity, o),
      "circle-stroke-color": s.strokeColor,
      "circle-stroke-width": lineWidth,
      "circle-stroke-opacity": outlined ? mul(s.strokeOpacity, o) : 0,
    },
  };
}

/** `line-sort-key`: where categories set their own widths, thicker lines draw on top. */
export function lineSortKey(style: LayerStyleSpec | null | undefined): unknown[] | undefined {
  const cat = style?.categorical;
  if (style?.geometry !== "line" || (style.renderMode || style.mode) !== "categorical") {
    return undefined;
  }
  if (!cat?.field || cat.assignment !== "custom") return undefined;
  const widths: Record<string, number> = {};
  for (const [name, st] of Object.entries(cat.valueStyles || {})) {
    if (st.strokeWidth != null) widths[name] = st.strokeWidth;
  }
  const expr = categoricalMatchExpression(cat.field, widths, 0);
  return Array.isArray(expr) ? expr : undefined;
}

export function paintForCategorical(
  style: LayerStyleSpec,
  features?: FeatureProps[] | null,
): {
  fill?: Record<string, unknown>;
  line?: Record<string, unknown>;
  circle?: Record<string, unknown>;
} {
  const cat = style.categorical;
  const colors = resolveCategoricalColors(style, features);
  if (!cat?.field || !Object.keys(colors).length) {
    return paintForSimple(style);
  }
  const s = style.simple;
  const o = style.opacityMultiplier ?? 1;
  const outlined = strokeOn(s, style.geometry);
  const lineWidth = outlineLineWidth(s, outlined);
  const fallback = cat.defaultColor || s.fillColor || "#7c6bc7";
  const colorExpr = categoricalColorExpression(cat.field, colors, fallback);
  const custom = cat.assignment === "custom";
  const vs = cat.valueStyles || {};
  const strokeColors: Record<string, string> = {};
  const strokeWidths: Record<string, number> = {};
  const strokeOps: Record<string, number> = {};
  const fillOps: Record<string, number> = {};
  const radii: Record<string, number> = {};
  if (custom) {
    for (const [name, st] of Object.entries(vs)) {
      if (st.strokeColor) strokeColors[name] = st.strokeColor;
      if (st.strokeWidth != null) strokeWidths[name] = st.strokeWidth;
      if (st.strokeEnabled === false) strokeOps[name] = 0;
      else if (st.strokeOpacity != null) {
        strokeOps[name] = mul(st.strokeOpacity, o);
      }
      if (st.fillOpacity != null) fillOps[name] = mul(st.fillOpacity, o);
      if (st.radius != null) radii[name] = st.radius;
    }
  }
  // A line class with no stored weight still has to read on a light basemap.
  // Darker stored colors (highways) draw heavier than lighter ones (trails).
  if (style.geometry === "line" && !Object.keys(strokeWidths).length) {
    for (const [name, color] of Object.entries(colors)) {
      strokeWidths[name] = lineWeightForColor(color);
    }
  }
  const lineIsFeature = style.geometry === "line";
  const strokeColorExpr = custom
    ? categoricalMatchExpression(cat.field, strokeColors, s.strokeColor)
    : lineIsFeature
      ? colorExpr
      : s.strokeColor;
  const strokeWidthExpr = Object.keys(strokeWidths).length
    ? categoricalMatchExpression(
        cat.field,
        strokeWidths,
        Math.max(lineWidth, lineIsFeature ? 1.6 : lineWidth),
      )
    : lineIsFeature
      ? Math.max(outlineLineWidth(s, true) || s.strokeWidth || 1.6, 1.6)
      : lineWidth;
  const strokeOpFallback = outlined ? mul(s.strokeOpacity, o) : 0;
  const strokeOpExpr = custom
    ? categoricalMatchExpression(cat.field, strokeOps, strokeOpFallback)
    : lineIsFeature
      ? mul(s.strokeOpacity ?? s.fillOpacity ?? 1, o)
      : strokeOpFallback;
  const fillOpFallback =
    style.geometry === "line" ? 0 : mul(s.fillOpacity, o);
  const fillOpExpr = custom
    ? categoricalMatchExpression(cat.field, fillOps, fillOpFallback)
    : fillOpFallback;
  const radiusFallback = Math.max(s.radius ?? 5, style.geometry === "circle" ? 7 : 0);
  const paintedRadius = circleRadiusPaint(s);
  const radiusExpr = custom
    ? categoricalMatchExpression(cat.field, radii, radiusFallback)
    : style.geometry === "circle" && typeof paintedRadius === "number"
      ? Math.max(paintedRadius, 7)
      : paintedRadius;
  const pointStroke = style.geometry === "circle";
  return {
    fill: {
      "fill-color": colorExpr,
      "fill-opacity": fillOpExpr,
      "fill-outline-color": fillOutlineColor(s, style.geometry, outlined),
    },
    line: {
      "line-color": lineIsFeature ? colorExpr : strokeColorExpr,
      "line-width": strokeWidthExpr,
      "line-opacity": strokeOpExpr,
    },
    circle: {
      "circle-color": colorExpr,
      "circle-radius": pointSizeExpression(style) ?? radiusExpr,
      "circle-opacity": fillOpExpr,
      "circle-stroke-color": pointStroke ? "#ffffff" : strokeColorExpr,
      "circle-stroke-width": pointStroke ? 1.5 : strokeWidthExpr,
      "circle-stroke-opacity": strokeOpExpr,
    },
  };
}

function lineWeightForColor(hex: string): number {
  const raw = hex.trim().replace("#", "");
  const full =
    raw.length === 3
      ? raw
          .split("")
          .map((ch) => ch + ch)
          .join("")
      : raw;
  if (!/^[0-9a-fA-F]{6}$/.test(full)) return 1.8;
  const channel = (start: number) => parseInt(full.slice(start, start + 2), 16) / 255;
  const lum =
    0.2126 * channel(0) + 0.7152 * channel(2) + 0.0722 * channel(4);
  return Math.round((1.6 + (1 - lum) * 2) * 10) / 10;
}

export function paintForLayerStyle(
  style: LayerStyleSpec | null | undefined,
  sampleValues?: number[],
  sampleY?: number[],
  features?: FeatureProps[] | null,
): {
  fill?: Record<string, unknown>;
  line?: Record<string, unknown>;
  circle?: Record<string, unknown>;
  glowLine?: Record<string, unknown>;
  glowCircle?: Record<string, unknown>;
  silhouette?: GlowSilhouetteStyle;
} {
  const spec = style || defaultLayerStyle();
  const glow = glowPaint(spec);
  const mode = spec.renderMode || spec.mode;

  if (mode === "bivariate") {
    return { ...paintForBivariate(spec, sampleValues, sampleY), ...glow };
  }

  if (mode === "categorical") {
    return { ...paintForCategorical(spec, features), ...glow };
  }

  if (mode === "simple" || !spec.graduated?.field) {
    return { ...paintForSimple(spec), ...glow };
  }

  const g = spec.graduated;
  const categoryColors: Record<string, string> = {};
  if (g.valueClasses?.length) {
    g.valueClasses.forEach((name, i) => {
      const color = g.palette[Math.min(i, Math.max(g.palette.length - 1, 0))];
      if (name && color) categoryColors[name] = color;
    });
  }
  const breaks = g.valueClasses?.length
    ? []
    : g.classBounds?.length
    ? breaksFromClassBounds(
        g.classBounds,
        g.method === "equal" ? "exclusive" : "shared",
      )
    : g.breaks?.length
      ? g.breaks
      : equalBreaks(
          filterExcludedValues(sampleValues || [], g.excludeValues),
          g.classes,
        );
  const excludeFallback = g.defaultColor || "#e4e4e7";
  const colorExpr = g.valueClasses?.length
    ? categoricalColorExpression(g.field, categoryColors, excludeFallback)
    : graduatedColorExpression(
        g.field,
        breaks,
        g.palette,
        excludeFallback,
        g.excludeValues,
      );
  const o = spec.opacityMultiplier ?? 1;
  const s = spec.simple;
  const outlined = strokeOn(s, spec.geometry);
  const lineWidth = outlineLineWidth(s, outlined);
  const storedFill = mul(s.fillOpacity, o);
  // Nearly opaque polygon fills hide overlaps and the basemap. About 60%
  // keeps the class color and lets what is underneath show through.
  const fillOpacity =
    spec.geometry === "fill" && storedFill >= 0.75 ? 0.6 : storedFill;
  const outlineWidth =
    spec.geometry === "fill" ? Math.max(lineWidth, 1) : lineWidth;

  const fill = {
    "fill-color": colorExpr,
    "fill-opacity": fillOpacity,
    "fill-outline-color": fillOutlineColor(s, spec.geometry, outlined),
  };
  // Line layers are the feature itself — drive line-color from the graduated
  // expression. Polygon/boundary outlines keep the static stroke color.
  const lineIsFeature = spec.geometry === "line";
  const lineColor =
    lineIsFeature && g.channel !== "radius" ? colorExpr : s.strokeColor;
  const line = {
    "line-color": lineColor,
    "line-width": lineIsFeature
      ? Math.max(outlineLineWidth(s, true) || s.strokeWidth || 1.5, 0.5)
      : outlineWidth,
    "line-opacity": lineIsFeature
      ? mul(s.strokeOpacity ?? s.fillOpacity ?? 1, o)
      : outlined
        ? mul(s.strokeOpacity, o)
        : 0,
  };
  const circle: Record<string, unknown> = {
    "circle-color":
      g.channel === "radius" ? s.fillColor : colorExpr,
    "circle-opacity": mul(s.fillOpacity, o),
    "circle-stroke-color": s.strokeColor,
    "circle-stroke-width": lineWidth,
    "circle-stroke-opacity": outlined ? mul(s.strokeOpacity, o) : 0,
  };
  if (
    !g.valueClasses?.length &&
    (g.channel === "radius" || g.channel === "both")
  ) {
    const rMin = Math.max(
      effectiveStyleIconId(s) ? MIN_POINT_ICON_RADIUS : 0.5,
      Number(g.radiusMin ?? 3),
    );
    const rMax = Math.max(rMin, Number(g.radiusMax ?? 12));
    const v0 = breaks[0] ?? 0;
    const v1 = breaks[breaks.length - 1] ?? v0 + 1;
    circle["circle-radius"] = [
      "interpolate",
      ["linear"],
      ["to-number", ["get", g.field]],
      v0,
      rMin,
      v1 === v0 ? v0 + 1 : v1,
      rMax,
    ];
  } else {
    circle["circle-radius"] = circleRadiusPaint(s);
  }
  return { fill, line, circle, ...glow };
}

export function normalizeStyle(raw: unknown): LayerStyleSpec {
  if (!raw || typeof raw !== "object") return defaultLayerStyle();
  const r = raw as Partial<LayerStyleSpec>;
  const base = defaultLayerStyle(r.geometry || "fill");
  const mode = r.renderMode || r.mode || base.mode;
  return {
    ...base,
    ...r,
    mode,
    renderMode: mode,
    simple: { ...base.simple, ...(r.simple as SimpleStyle) },
    graduated: r.graduated
      ? { ...base.graduated!, ...r.graduated }
      : base.graduated,
    categorical: r.categorical
      ? {
          ...(base.categorical || {
            field: "",
            colors: {},
            defaultColor: base.simple.fillColor,
          }),
          ...r.categorical,
          colors: r.categorical.colors || {},
          valueStyles: r.categorical.valueStyles || {},
          assignment:
            r.categorical.assignment === "custom" ? "custom" : "family",
        }
      : r.categorical,
  };
}
