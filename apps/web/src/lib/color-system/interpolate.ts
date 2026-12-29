/** Color interpolation helpers for sequential / diverging palettes. */

function clampByte(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)));
}

export function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const h = hex.replace("#", "").trim();
  const full =
    h.length === 3
      ? h
          .split("")
          .map((c) => c + c)
          .join("")
      : h.padStart(6, "0").slice(0, 6);
  const n = Number.parseInt(full, 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

export function rgbToHex(r: number, g: number, b: number): string {
  return (
    "#" +
    [r, g, b]
      .map((v) => clampByte(v).toString(16).padStart(2, "0"))
      .join("")
  );
}

/** Mix toward white (amount 0–1). */
export function tintHex(hex: string, amount: number): string {
  const { r, g, b } = hexToRgb(hex);
  const a = Math.max(0, Math.min(1, amount));
  return rgbToHex(r + (255 - r) * a, g + (255 - g) * a, b + (255 - b) * a);
}

/**
 * Soft “glow” lift for charts/maps — lighter, less heavy hues while
 * keeping the named-library identity. Slight white mix only.
 */
export function liftHex(hex: string, amount = 0.24): string {
  return tintHex(hex, amount);
}

/** Clamp a ramp length; invalid counts fall back to 2 (choropleth default). */
export function clampRampCount(count: number, maxCount = 12): number {
  const max = Math.max(1, Math.round(maxCount) || 12);
  if (!Number.isFinite(count)) return Math.min(2, max);
  const rounded = Math.round(count);
  if (rounded < 1) return Math.min(2, max);
  return Math.min(max, rounded);
}

/** Mix toward near-black (amount 0–1). */
export function shadeHex(hex: string, amount: number): string {
  const { r, g, b } = hexToRgb(hex);
  const a = Math.max(0, Math.min(1, amount));
  const dark = 28;
  return rgbToHex(
    r + (dark - r) * a,
    g + (dark - g) * a,
    b + (dark - b) * a,
  );
}

export function mixHex(a: string, b: string, t: number): string {
  return mixHexOklab(a, b, t);
}

/** RGB lerp — only for bivariate / tint helpers that want channel-wise mix. */
export function mixHexRgb(a: string, b: string, t: number): string {
  const A = hexToRgb(a);
  const B = hexToRgb(b);
  const u = Math.max(0, Math.min(1, t));
  return rgbToHex(
    A.r + (B.r - A.r) * u,
    A.g + (B.g - A.g) * u,
    A.b + (B.b - A.b) * u,
  );
}

function srgbToLinear(c: number): number {
  const x = c / 255;
  return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
}

function linearToSrgb(x: number): number {
  const y = x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055;
  return clampByte(y * 255);
}

type Oklab = { L: number; a: number; b: number };

function rgbToOklab(r: number, g: number, b: number): Oklab {
  const lr = srgbToLinear(r);
  const lg = srgbToLinear(g);
  const lb = srgbToLinear(b);
  const l = 0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb;
  const m = 0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb;
  const s = 0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb;
  const l_ = Math.cbrt(l);
  const m_ = Math.cbrt(m);
  const s_ = Math.cbrt(s);
  return {
    L: 0.2104542553 * l_ + 0.793617785 * m_ - 0.0040720468 * s_,
    a: 1.9779984951 * l_ - 2.428592205 * m_ + 0.4505937099 * s_,
    b: 0.0259040371 * l_ + 0.7827717662 * m_ - 0.808675766 * s_,
  };
}

function oklabToRgb(lab: Oklab): { r: number; g: number; b: number } {
  const l_ = lab.L + 0.3963377774 * lab.a + 0.2158037573 * lab.b;
  const m_ = lab.L - 0.1055613458 * lab.a - 0.0638541728 * lab.b;
  const s_ = lab.L - 0.0894841775 * lab.a - 1.291485548 * lab.b;
  const l = l_ * l_ * l_;
  const m = m_ * m_ * m_;
  const s = s_ * s_ * s_;
  const lr = +4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
  const lg = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
  const lb = -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s;
  return {
    r: linearToSrgb(lr),
    g: linearToSrgb(lg),
    b: linearToSrgb(lb),
  };
}

export function mixHexOklab(a: string, b: string, t: number): string {
  const A = hexToRgb(a);
  const B = hexToRgb(b);
  const u = Math.max(0, Math.min(1, t));
  const La = rgbToOklab(A.r, A.g, A.b);
  const Lb = rgbToOklab(B.r, B.g, B.b);
  const mixed = oklabToRgb({
    L: La.L + (Lb.L - La.L) * u,
    a: La.a + (Lb.a - La.a) * u,
    b: La.b + (Lb.b - La.b) * u,
  });
  return rgbToHex(mixed.r, mixed.g, mixed.b);
}

export type RampInterpolation = "sequential" | "diverging" | "spectral";

function lerpStops(colors: string[], count: number, maxCount: number): string[] {
  const n = clampRampCount(count, maxCount);
  if (!colors.length) return Array.from({ length: n }, () => "#7c7c7c");
  if (colors.length === 1) return sequentialFromAnchors(colors, n, maxCount);
  if (colors.length === n) return [...colors];
  return Array.from({ length: n }, (_, i) => {
    const t = n <= 1 ? 0 : i / (n - 1);
    const pos = t * (colors.length - 1);
    const lo = Math.floor(pos);
    const hi = Math.min(colors.length - 1, lo + 1);
    return mixHexOklab(colors[lo]!, colors[hi]!, pos - lo);
  });
}

/**
 * Sample a continuous ramp to N classes.
 * Diverging pins the middle stop as the hinge and samples each wing.
 * Spectral / sequential walk the full piecewise path (never two endpoints only).
 */
export function sampleRamp(
  colors: string[],
  count: number,
  interpolation: RampInterpolation = "sequential",
  maxCount = 24,
): string[] {
  const n = clampRampCount(count, maxCount);
  if (interpolation === "diverging" && colors.length >= 3 && n >= 3) {
    const mid = Math.floor((colors.length - 1) / 2);
    const left = colors.slice(0, mid + 1);
    const right = colors.slice(mid);
    const leftN = Math.floor(n / 2) + 1;
    const rightN = n - leftN + 1;
    const L = lerpStops(left, leftN, maxCount);
    const R = lerpStops(right, rightN, maxCount);
    return [...L.slice(0, -1), ...R];
  }
  return lerpStops(colors, n, maxCount);
}

/**
 * Build an N-stop sequential ramp from ordered anchors
 * (typically light → dark). Pads by tinting first / shading last.
 */
export function sequentialFromAnchors(
  anchors: string[],
  count: number,
  maxCount = 12,
): string[] {
  const n = clampRampCount(count, maxCount);
  if (!anchors.length) return Array.from({ length: n }, () => "#7c7c7c");
  if (anchors.length === 1) {
    const mid = anchors[0]!;
    return Array.from({ length: n }, (_, i) => {
      const t = n <= 1 ? 0.5 : i / (n - 1);
      return mixHex(tintHex(mid, 0.78), shadeHex(mid, 0.35), t);
    });
  }
  const ends = [
    tintHex(anchors[0]!, 0.82),
    ...anchors.map((a) => tintHex(a, 0.12)),
    shadeHex(tintHex(anchors[anchors.length - 1]!, 0.1), 0.12),
  ];
  return Array.from({ length: n }, (_, i) => {
    const t = n === 1 ? 0 : i / (n - 1);
    const pos = t * (ends.length - 1);
    const lo = Math.floor(pos);
    const hi = Math.min(ends.length - 1, lo + 1);
    const f = pos - lo;
    return mixHex(ends[lo]!, ends[hi]!, f);
  });
}

/** Resample an existing palette to a new class count (OKLab piecewise). */
export function resamplePalette(
  colors: string[],
  count: number,
  maxCount = 12,
): string[] {
  if (!colors.length) return sequentialFromAnchors(["#668be1"], count, maxCount);
  return sampleRamp(colors, count, "sequential", maxCount);
}

/**
 * Expand a 3×3 bivariate matrix to arbitrary class counts
 * (nearest-neighbor in the [0,2]×[0,2] grid).
 */
export function expandBivariateMatrix(
  base3: string[],
  classesX: number,
  classesY: number,
): string[] {
  const out: string[] = [];
  for (let y = 0; y < classesY; y++) {
    for (let x = 0; x < classesX; x++) {
      const sx = Math.min(
        2,
        Math.round((x / Math.max(1, classesX - 1)) * 2),
      );
      const sy = Math.min(
        2,
        Math.round((y / Math.max(1, classesY - 1)) * 2),
      );
      out.push(base3[sy * 3 + sx] || base3[0] || "#7c7c7c");
    }
  }
  return out;
}

/** Build a 3×3 bivariate from low/high X and Y corner colors. */
export function bivariateMatrixFromCorners(opts: {
  lowLow: string;
  highX: string;
  highY: string;
  highHigh: string;
}): string[] {
  const { lowLow, highX, highY, highHigh } = opts;
  const midX = mixHexRgb(lowLow, highX, 0.5);
  const midY = mixHexRgb(lowLow, highY, 0.5);
  const midBoth = mixHexRgb(mixHexRgb(highX, highY, 0.5), highHigh, 0.35);
  return [
    tintHex(lowLow, 0.55),
    midX,
    highX,
    midY,
    midBoth,
    mixHex(highX, highHigh, 0.55),
    highY,
    mixHex(highY, highHigh, 0.55),
    highHigh,
  ];
}
