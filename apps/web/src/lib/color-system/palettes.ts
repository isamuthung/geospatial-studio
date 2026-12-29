/**
 * Platform color palette registry — continuous ramps plus leftover bivariate matrices.
 */

import {
  namedHex,
  type NamedColorId,
} from "@/lib/color-system/named-colors";
import {
  bivariateMatrixFromCorners,
  expandBivariateMatrix,
  liftHex,
  sampleRamp,
  shadeHex,
  tintHex,
  type RampInterpolation,
} from "@/lib/color-system/interpolate";
import { canonicalPaletteId } from "@/lib/color-system/legacy-palette-ids";
import platformRampsJson from "@/lib/color-system/platform-ramps.json";

export type PaletteKind = "sequential" | "categorical" | "bivariate";

export type ColorPalette = {
  id: string;
  name: string;
  kind: PaletteKind;
  /** Compact-picker hint; stars are the live SSOT. */
  featured: boolean;
  blurb?: string;
  anchors: NamedColorId[];
  colors: string[];
  matrix3?: string[];
  interpolation?: RampInterpolation;
  family?: string;
};

export type PlatformRampRecord = {
  id: string;
  name: string;
  family: string;
  interpolation: RampInterpolation;
  stops: string[];
  defaultStarred?: boolean;
};

const rampFile = platformRampsJson as { ramps: PlatformRampRecord[] };

function hex(id: NamedColorId): string {
  return liftHex(namedHex(id), 0.22);
}

function biv(
  id: string,
  name: string,
  anchors: NamedColorId[],
  corners: {
    lowLow: NamedColorId;
    highX: NamedColorId;
    highY: NamedColorId;
    highHigh: NamedColorId;
  },
  featured: boolean,
  blurb?: string,
): ColorPalette {
  const matrix3 = bivariateMatrixFromCorners({
    lowLow: hex(corners.lowLow),
    highX: hex(corners.highX),
    highY: hex(corners.highY),
    highHigh: hex(corners.highHigh),
  });
  return {
    id,
    name,
    kind: "bivariate",
    featured,
    blurb,
    anchors,
    colors: matrix3,
    matrix3,
  };
}

function rampToPalette(r: PlatformRampRecord): ColorPalette {
  const stops = r.stops.map((s) => s.toLowerCase());
  return {
    id: r.id,
    name: r.name,
    kind: "sequential",
    featured: !!r.defaultStarred,
    blurb: r.interpolation === "diverging" ? "Diverging" : r.interpolation === "spectral" ? "Multi-hue" : "Sequential",
    anchors: [],
    colors: sampleRamp(stops, 16, r.interpolation, 16),
    interpolation: r.interpolation,
    family: r.family,
  };
}

const BIVARIATE_PALETTES: ColorPalette[] = [
  biv(
    "biv-flamingo-eucalyptus",
    "Flamingo × Eucalyptus",
    ["flamingo", "eucalyptus", "tomato", "basil"],
    {
      lowLow: "birch",
      highX: "flamingo",
      highY: "eucalyptus",
      highHigh: "basil",
    },
    true,
    "Warm × teal matrix",
  ),
  biv(
    "biv-peacock-amethyst",
    "Peacock × Amethyst",
    ["peacock", "amethyst", "cobalt", "grape"],
    {
      lowLow: "birch",
      highX: "peacock",
      highY: "amethyst",
      highHigh: "grape",
    },
    true,
    "Blue × violet matrix",
  ),
  biv(
    "biv-mango-cobalt",
    "Mango × Cobalt",
    ["mango", "cobalt", "tangerine", "blueberry"],
    {
      lowLow: "birch",
      highX: "mango",
      highY: "cobalt",
      highHigh: "blueberry",
    },
    false,
    "Gold × indigo",
  ),
];

export const PLATFORM_RAMPS: PlatformRampRecord[] = rampFile.ramps;

export const DEFAULT_STARRED_IDS: string[] = PLATFORM_RAMPS.filter(
  (r) => r.defaultStarred,
).map((r) => r.id);

export const PLATFORM_PALETTES: ColorPalette[] = [
  ...PLATFORM_RAMPS.map(rampToPalette),
  ...BIVARIATE_PALETTES,
];

export const PALETTE_FOLDERS: { id: string; name: string }[] = [
  { id: "custom", name: "My Palettes" },
  { id: "sequential", name: "Sequential" },
  { id: "diverging", name: "Diverging" },
  { id: "spectral", name: "Multi-hue" },
];

export const PLATFORM_DEFAULTS = {
  sequential: DEFAULT_STARRED_IDS[0] || "ramp-viridis",
  categorical: "ramp-spectral",
  bivariate: "biv-peacock-amethyst",
  accent: "peacock" as NamedColorId,
} as const;

export function platformPaletteById(id: string | null | undefined): ColorPalette | undefined {
  const cid = canonicalPaletteId(id);
  if (!cid) return undefined;
  return PLATFORM_PALETTES.find((p) => p.id === cid);
}

export function platformPalettesOfKind(kind: PaletteKind): ColorPalette[] {
  if (kind === "bivariate") {
    return PLATFORM_PALETTES.filter((p) => p.kind === "bivariate");
  }
  return PLATFORM_PALETTES.filter((p) => p.kind === "sequential");
}

export function featuredPalettes(kind: PaletteKind): ColorPalette[] {
  return platformPalettesOfKind(kind).filter((p) => p.featured);
}

export function defaultPalette(kind: PaletteKind): ColorPalette {
  const id = PLATFORM_DEFAULTS[kind];
  return (
    platformPaletteById(id) ||
    PLATFORM_PALETTES.find((p) =>
      kind === "bivariate" ? p.kind === "bivariate" : p.kind === "sequential",
    )!
  );
}

let resolveExtraPalette: ((id: string) => ColorPalette | undefined) | null =
  null;

export function registerPaletteResolver(
  fn: (id: string) => ColorPalette | undefined,
) {
  resolveExtraPalette = fn;
}

function resolvePalette(id: string | null | undefined): ColorPalette | undefined {
  const cid = canonicalPaletteId(id);
  if (!cid) return undefined;
  return platformPaletteById(cid) || resolveExtraPalette?.(cid) || resolveExtraPalette?.(id || "");
}

export function interpolationFor(palette: ColorPalette | undefined): RampInterpolation {
  return palette?.interpolation || "sequential";
}

export function sequentialColors(
  paletteId: string | null | undefined,
  classCount: number,
  maxCount = 12,
): string[] {
  const p =
    resolvePalette(paletteId) ||
    (paletteId ? undefined : defaultPalette("sequential"));
  if (!p || p.kind === "bivariate") {
    return sampleRamp(
      [namedHex(PLATFORM_DEFAULTS.accent)],
      classCount,
      "sequential",
      maxCount,
    );
  }
  return sampleRamp(p.colors, classCount, interpolationFor(p), maxCount);
}

/** One distinct shade per category, sampled from a continuous ramp. */
export function familyColors(
  paletteId: string | null | undefined,
  count: number,
  maxCount = 256,
): string[] {
  const n = Math.max(1, Math.min(maxCount, Math.round(count) || 1));
  const p =
    resolvePalette(paletteId) ||
    (paletteId ? undefined : defaultPalette("sequential"));
  if (p && p.kind !== "bivariate" && p.colors.length) {
    return sampleRamp(p.colors, n, interpolationFor(p), maxCount);
  }
  return sequentialColors(PLATFORM_DEFAULTS.sequential, n, maxCount);
}

export function categoricalColors(
  paletteId: string | null | undefined,
  count = 8,
): string[] {
  return familyColors(paletteId || PLATFORM_DEFAULTS.categorical, count, 256);
}

export function bivariateColors(
  paletteId: string | null | undefined,
  classesX = 3,
  classesY = 3,
): string[] {
  const p =
    resolvePalette(paletteId) ||
    (paletteId ? undefined : defaultPalette("bivariate"));
  const matrix =
    p?.matrix3 && p.kind === "bivariate"
      ? p.matrix3
      : p?.kind === "bivariate" && p.colors.length >= 9
        ? p.colors.slice(0, 9)
        : defaultPalette("bivariate").matrix3!;
  return expandBivariateMatrix(matrix, classesX, classesY);
}

export function platformAccentHex(): string {
  return liftHex(namedHex(PLATFORM_DEFAULTS.accent), 0.18);
}

export function platformSimpleColors(): {
  fill: string;
  stroke: string;
  fillSoft: string;
} {
  const fill = shadeHex(namedHex(PLATFORM_DEFAULTS.accent), 0.28);
  return {
    fill,
    stroke: shadeHex(fill, 0.18),
    fillSoft: tintHex(fill, 0.45),
  };
}

export function palettePreviewColors(p: ColorPalette, max = 5): string[] {
  if (p.kind === "bivariate" && (p.matrix3 || p.colors.length >= 9)) {
    const m = p.matrix3 || p.colors;
    return [m[0]!, m[4]!, m[8]!, m[2]!, m[6]!].slice(0, max);
  }
  const n = Math.min(max, Math.max(5, p.colors.length));
  return sampleRamp(p.colors, n, interpolationFor(p), n);
}

export const MAX_STARRED_PALETTES = 10;
