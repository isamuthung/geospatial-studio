/** Bivariate color matrix — quantile classes, presets, MapLibre expressions. */

import {
  PLATFORM_DEFAULTS,
  bivariateColors as resolveBivariateColors,
  platformPalettesOfKind,
  type ColorPalette,
} from "@/lib/color-system";

export type BivariatePaletteId = string;

export type BivariatePreset = {
  id: BivariatePaletteId;
  label: string;
  /** Row-major, X fastest: index = y * classesX + x */
  colorsFor: (classesX: number, classesY: number) => string[];
};

function toPreset(p: ColorPalette): BivariatePreset {
  return {
    id: p.id,
    label: p.name,
    colorsFor: (cx, cy) => resolveBivariateColors(p.id, cx, cy),
  };
}

export const BIVARIATE_PRESETS: BivariatePreset[] =
  platformPalettesOfKind("bivariate").map(toPreset);

export function bivariatePresetById(
  id: string | null | undefined,
): BivariatePreset {
  return (
    BIVARIATE_PRESETS.find((p) => p.id === id) ||
    BIVARIATE_PRESETS.find((p) => p.id === PLATFORM_DEFAULTS.bivariate) ||
    BIVARIATE_PRESETS[0]!
  );
}

/** Quantile breaks (internal edges only). */
export function quantileBreaks(values: number[], classes: number): number[] {
  if (!values.length || classes < 2) return [];
  const sorted = [...values].sort((a, b) => a - b);
  const breaks: number[] = [];
  for (let i = 1; i < classes; i++) {
    const idx = (i / classes) * (sorted.length - 1);
    const lo = Math.floor(idx);
    const hi = Math.ceil(idx);
    const v =
      lo === hi
        ? sorted[lo]!
        : sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (idx - lo);
    breaks.push(v);
  }
  return breaks;
}

/** Step stops must rise. Equal quantile edges are dropped so the expression stays valid. */
function strictlyRising(breaks: number[]): number[] {
  const out: number[] = [];
  for (const raw of breaks) {
    const n = Number(raw);
    if (!Number.isFinite(n)) continue;
    if (!out.length || n > out[out.length - 1]!) out.push(n);
  }
  return out;
}

/** Class index 0..n. A bare number when there is no stop — `step` needs at least one. */
function classIndexExpression(field: string, stops: number[]): unknown {
  if (!stops.length) return 0;
  const expr: unknown[] = ["step", ["to-number", ["get", field]], 0];
  stops.forEach((stop, i) => expr.push(stop, i + 1));
  return expr;
}

export function classIndex(value: number, breaks: number[]): number {
  let i = 0;
  for (; i < breaks.length; i++) {
    if (value < breaks[i]!) break;
  }
  return i;
}

/**
 * MapLibre match/step expression for bivariate fill.
 * Row-major, X fastest: colorIndex = classY * classesX + classX
 */
export function bivariateColorExpression(
  fieldX: string,
  fieldY: string,
  breaksX: number[],
  breaksY: number[],
  colors: string[],
  fallback: string,
): unknown {
  if (!fieldX || !fieldY || !colors.length) return fallback;

  const xStops = strictlyRising(breaksX);
  const yStops = strictlyRising(breaksY);
  const classesX = xStops.length + 1;
  const classesY = yStops.length + 1;
  const xExpr = classIndexExpression(fieldX, xStops);
  const yExpr = classIndexExpression(fieldY, yStops);

  const indexExpr: unknown[] = ["+", ["*", yExpr, classesX], xExpr];

  const matchExpr: unknown[] = ["match", indexExpr];
  for (let i = 0; i < classesX * classesY; i++) {
    matchExpr.push(i, colors[Math.min(i, colors.length - 1)]!);
  }
  matchExpr.push(fallback);
  // "to-number" turns a missing value into 0, which would paint it as the lowest class.
  return [
    "case",
    ["any", ["==", ["get", fieldX], null], ["==", ["get", fieldY], null]],
    fallback,
    matchExpr,
  ];
}

export function defaultBivariateColors(
  classesX = 3,
  classesY = 3,
  paletteId: BivariatePaletteId = PLATFORM_DEFAULTS.bivariate,
): string[] {
  return resolveBivariateColors(paletteId, classesX, classesY);
}
