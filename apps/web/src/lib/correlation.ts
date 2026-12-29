import { toNumber } from "@/lib/chart-model";
import { isCommonNumericSentinel } from "@/lib/layer-symbology";

export type CorrelationStrength = "none" | "weak" | "moderate" | "strong";

export type CorrelationResult = {
  r: number;
  n: number;
  strength: CorrelationStrength;
  direction: "positive" | "negative" | null;
  correlated: boolean;
  headline: string;
  error?: string;
};

function plottablePair(
  x: number | null,
  y: number | null,
): { x: number; y: number } | null {
  if (x == null || y == null) return null;
  if (isCommonNumericSentinel(x) || isCommonNumericSentinel(y)) return null;
  return { x, y };
}

export function pairedFieldValues(
  geojson:
    | { features?: { properties?: Record<string, unknown> | null }[] }
    | null
    | undefined,
  fieldX: string,
  fieldY: string,
): { xs: number[]; ys: number[] } {
  const xs: number[] = [];
  const ys: number[] = [];
  for (const f of geojson?.features || []) {
    const p = f.properties || {};
    const pair = plottablePair(toNumber(p[fieldX]), toNumber(p[fieldY]));
    if (!pair) continue;
    xs.push(pair.x);
    ys.push(pair.y);
  }
  return { xs, ys };
}

/** Pair numeric columns from flat chart/attribute rows (workflow preview). */
export function pairedRowValues(
  rows: Record<string, unknown>[] | null | undefined,
  fieldX: string,
  fieldY: string,
): { xs: number[]; ys: number[] } {
  const xs: number[] = [];
  const ys: number[] = [];
  for (const row of rows || []) {
    const pair = plottablePair(toNumber(row[fieldX]), toNumber(row[fieldY]));
    if (!pair) continue;
    xs.push(pair.x);
    ys.push(pair.y);
  }
  return { xs, ys };
}

export function pearsonCorrelationFromRows(
  rows: Record<string, unknown>[] | null | undefined,
  fieldX: string,
  fieldY: string,
): CorrelationResult {
  const { xs, ys } = pairedRowValues(rows, fieldX, fieldY);
  return pearsonCorrelation(xs, ys);
}

export function pearsonCorrelation(xs: number[], ys: number[]): CorrelationResult {
  const n = Math.min(xs.length, ys.length);
  if (n < 3) {
    return {
      r: 0,
      n,
      strength: "none",
      direction: null,
      correlated: false,
      headline: "Not enough paired values to assess correlation",
      error: "Not enough paired values to assess correlation",
    };
  }

  let sumX = 0;
  let sumY = 0;
  let sumXX = 0;
  let sumYY = 0;
  let sumXY = 0;
  for (let i = 0; i < n; i++) {
    const x = xs[i]!;
    const y = ys[i]!;
    sumX += x;
    sumY += y;
    sumXX += x * x;
    sumYY += y * y;
    sumXY += x * y;
  }
  const denom = Math.sqrt(
    (n * sumXX - sumX * sumX) * (n * sumYY - sumY * sumY),
  );
  const r = denom === 0 ? 0 : (n * sumXY - sumX * sumY) / denom;
  const clamped = Math.max(-1, Math.min(1, r));
  const abs = Math.abs(clamped);

  let strength: CorrelationStrength;
  if (abs < 0.2) strength = "none";
  else if (abs < 0.4) strength = "weak";
  else if (abs < 0.7) strength = "moderate";
  else strength = "strong";

  const direction =
    abs > 0.05 ? (clamped > 0 ? "positive" : "negative") : null;
  const correlated = strength === "moderate" || strength === "strong";

  let headline: string;
  if (strength === "none") {
    headline = "No meaningful linear correlation";
  } else if (strength === "weak") {
    headline = `Weak ${direction || ""} correlation (r = ${clamped.toFixed(2)}) — interpret cautiously`.replace(
      /\s+/g,
      " ",
    );
  } else {
    const dir = direction || "linear";
    headline = `${capitalize(strength)} ${dir} correlation (r = ${clamped.toFixed(2)})`;
  }

  return {
    r: clamped,
    n,
    strength,
    direction,
    correlated,
    headline,
  };
}

function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
