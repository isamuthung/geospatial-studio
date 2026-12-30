/** Dots sized by a number field, on top of colors by category. */

import type { ExpressionSpecification } from "maplibre-gl";

import type { CategoricalStyle, LayerStyleSpec } from "@/lib/symbology-schema";

export const DEFAULT_SIZE_MIN = 3;
export const DEFAULT_SIZE_MAX = 14;

export type SizeLegendRow = { radius: number; label: string };

function sizing(style: LayerStyleSpec | null | undefined): CategoricalStyle | null {
  if (!style || style.geometry !== "circle") return null;
  if ((style.renderMode || style.mode) !== "categorical") return null;
  const cat = style.categorical;
  return cat?.sizeField && cat.sizeBreaks?.length ? cat : null;
}

export function sizesPointsByValue(style: LayerStyleSpec | null | undefined): boolean {
  return sizing(style) != null;
}

/** One radius per class, smallest first. */
function classRadii(cat: CategoricalStyle): number[] {
  const steps = cat.sizeBreaks!.length;
  const min = Math.max(0.5, cat.sizeMin ?? DEFAULT_SIZE_MIN);
  const max = Math.max(min, cat.sizeMax ?? DEFAULT_SIZE_MAX);
  return Array.from(
    { length: steps + 1 },
    (_, i) => Math.round((min + ((max - min) * i) / steps) * 10) / 10,
  );
}

/** `circle-radius`, or null when dots share one size. A missing number draws smallest. */
export function pointSizeExpression(
  style: LayerStyleSpec | null | undefined,
  extra = 0,
): unknown[] | null {
  const cat = sizing(style);
  if (!cat) return null;
  const radii = classRadii(cat);
  const expr: unknown[] = [
    "step",
    ["to-number", ["get", cat.sizeField], 0],
    radii[0]! + extra,
  ];
  cat.sizeBreaks!.forEach((edge, i) => expr.push(edge, radii[i + 1]! + extra));
  return expr;
}

/** `circle-sort-key`, so a small dot is never hidden under a big one. */
export function pointSortKey(
  style: LayerStyleSpec | null | undefined,
): unknown[] | undefined {
  const cat = sizing(style);
  return cat ? ["-", 0, ["to-number", ["get", cat.sizeField], 0]] : undefined;
}

/** Layer layout with the sort key, or without the property: MapLibre rejects an undefined one. */
export function pointSortLayout(
  style: LayerStyleSpec | null | undefined,
): { "circle-sort-key"?: ExpressionSpecification } {
  const key = pointSortKey(style);
  return key ? { "circle-sort-key": key as ExpressionSpecification } : {};
}

export function largestPointRadius(style: LayerStyleSpec | null | undefined): number | null {
  const cat = sizing(style);
  return cat ? Math.max(...classRadii(cat)) : null;
}

export function pointSizeLegend(
  style: LayerStyleSpec | null | undefined,
): SizeLegendRow[] {
  const cat = sizing(style);
  if (!cat) return [];
  const edges = cat.sizeBreaks!;
  const text = (n: number) => n.toLocaleString("en-US");
  return classRadii(cat).map((radius, i) => ({
    radius,
    label:
      i === 0
        ? `Under ${text(edges[0]!)}`
        : i === edges.length
          ? `${text(edges[i - 1]!)} or more`
          : `${text(edges[i - 1]!)} to ${text(edges[i]!)}`,
  }));
}

/** Rising numbers only. Reads "10, 50, 200". */
export function parseSizeBreaks(text: string): number[] {
  const numbers = text
    .split(/[,;\s]+/)
    .filter(Boolean)
    .map(Number)
    .filter(Number.isFinite);
  return [...new Set(numbers)].sort((a, b) => a - b).slice(0, 6);
}

/** Round class edges. Most fields have many small values and a few large ones. */
export function suggestSizeBreaks(values: number[]): number[] {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (!sorted.length || sorted[0] === sorted[sorted.length - 1]) return [];
  const edges = [0.5, 0.75, 0.9, 0.97].map((share) => {
    const n = sorted[Math.floor(share * (sorted.length - 1))]!;
    return n === 0 ? 0 : Number(n.toPrecision(1));
  });
  return parseSizeBreaks(edges.filter((n) => n > sorted[0]!).join(","));
}
