/**
 * Platform polygon fills.
 * Land-use colors follow common cartographic convention (not Esri swatches).
 * Patterns are procedural SVG — no photographed cropland / glacier tiles.
 */

export type FillPattern =
  | "solid"
  | "outline"
  | "dashed-outline"
  | "hatch"
  | "hatch-horizontal"
  | "crosshatch"
  | "dots"
  | "dots-dense"
  | "stipple"
  | "stripes"
  | "waves";

export type PointFolderLike = {
  id: string;
  name: string;
  children?: { id: string; name: string }[];
};

export type PlatformPolygonFill = {
  id: string;
  name: string;
  folder: string;
  group: string;
  /** Default fill (overridable). */
  fill: string;
  stroke?: string;
  pattern: FillPattern;
  defaultStarred?: boolean;
  custom?: boolean;
};

export const POLYGON_FOLDERS: PointFolderLike[] = [
  { id: "land-use", name: "Land Use" },
  { id: "landscape", name: "Landscape" },
  { id: "neutrals", name: "Neutrals" },
  { id: "accents", name: "Accents" },
  { id: "patterns", name: "Patterns" },
  { id: "custom", name: "My Fills" },
];

function fill(
  id: string,
  name: string,
  folder: string,
  group: string,
  hex: string,
  pattern: FillPattern = "solid",
  extra?: { stroke?: string; defaultStarred?: boolean },
): PlatformPolygonFill {
  return {
    id,
    name,
    folder,
    group,
    fill: hex,
    pattern,
    stroke: extra?.stroke,
    defaultStarred: extra?.defaultStarred,
  };
}

/**
 * Pale land-use set used on most zoning / basemap legends.
 * One swatch per use — skip the second “darker row” from the gallery.
 */
export const PLATFORM_POLYGON_FILLS: PlatformPolygonFill[] = [
  fill("poly-airport", "Airport", "land-use", "land-use", "#e8dcc4"),
  fill("poly-building", "Building", "land-use", "land-use", "#d4d0c8"),
  fill("poly-cemetery", "Cemetery", "land-use", "land-use", "#e4d0d0"),
  fill("poly-commercial", "Commercial", "land-use", "land-use", "#f2b8b8", "solid", {
    defaultStarred: true,
  }),
  fill("poly-cultural", "Cultural", "land-use", "land-use", "#d8cce8"),
  fill("poly-education", "Education", "land-use", "land-use", "#f5e8b0"),
  fill("poly-government", "Government", "land-use", "land-use", "#c8d4e8", "solid", {
    defaultStarred: true,
  }),
  fill("poly-health", "Health", "land-use", "land-use", "#f0c8d4"),
  fill("poly-industrial", "Industrial", "land-use", "land-use", "#c8c0d4", "solid", {
    defaultStarred: true,
  }),
  fill("poly-land", "Land", "land-use", "land-use", "#e4e0d0"),
  fill("poly-landmark", "Landmark", "land-use", "land-use", "#f0e4a0"),
  fill("poly-park", "Park", "land-use", "land-use", "#c4e0b4", "solid", {
    defaultStarred: true,
  }),
  fill("poly-recreation", "Recreation", "land-use", "land-use", "#a8d48c"),
  fill("poly-water", "Water", "land-use", "land-use", "#b0d4e8", "solid", {
    defaultStarred: true,
  }),

  fill("poly-cropland", "Cropland", "landscape", "landscape", "#e4e09a", "hatch", {
    defaultStarred: true,
  }),
  fill("poly-orchard", "Orchard", "landscape", "landscape", "#c8dca0", "hatch"),
  fill("poly-vineyard", "Vineyard", "landscape", "landscape", "#c4d4a8", "stripes"),
  fill("poly-sand", "Sand", "landscape", "landscape", "#e8d8b0", "stipple"),
  fill("poly-snow", "Snow", "landscape", "landscape", "#f4f6f8", "dots"),
  fill("poly-glacier", "Glacier", "landscape", "landscape", "#e4f0f6", "stipple"),
  fill("poly-swamp", "Swamp", "landscape", "landscape", "#a8c4b0", "dots-dense"),
  fill("poly-water-waves", "Water (Waves)", "landscape", "landscape", "#b0d4e8", "waves"),

  fill("poly-white", "White", "neutrals", "neutrals", "#ffffff", "solid", {
    stroke: "#d4d4d8",
  }),
  fill("poly-grey-10", "Grey 10%", "neutrals", "neutrals", "#e5e5e5"),
  fill("poly-grey-20", "Grey 20%", "neutrals", "neutrals", "#d4d4d4"),
  fill("poly-grey-30", "Grey 30%", "neutrals", "neutrals", "#a3a3a3", "solid", {
    defaultStarred: true,
  }),
  fill("poly-grey-40", "Grey 40%", "neutrals", "neutrals", "#737373"),
  fill("poly-grey-50", "Grey 50%", "neutrals", "neutrals", "#525252"),
  fill("poly-grey-60", "Grey 60%", "neutrals", "neutrals", "#404040"),
  fill("poly-black", "Black", "neutrals", "neutrals", "#18181b"),
  fill("poly-outline", "Outline", "neutrals", "neutrals", "#ffffff", "outline", {
    stroke: "#18181b",
    defaultStarred: true,
  }),
  fill("poly-dashed", "Dashed Outline", "neutrals", "neutrals", "#ffffff", "dashed-outline", {
    stroke: "#18181b",
  }),

  fill("poly-green", "Green", "accents", "accents", "#86efac"),
  fill("poly-blue", "Blue", "accents", "accents", "#93c5fd"),
  fill("poly-yellow", "Yellow", "accents", "accents", "#fde047"),
  fill("poly-orange", "Orange", "accents", "accents", "#fdba74"),
  fill("poly-pink", "Pink", "accents", "accents", "#f9a8d4"),
  fill("poly-red", "Red", "accents", "accents", "#f87171"),

  fill("poly-hatch", "Hatch", "patterns", "patterns", "#525252", "hatch", {
    defaultStarred: true,
  }),
  fill("poly-hatch-h", "Horizontal Hatch", "patterns", "patterns", "#525252", "hatch-horizontal"),
  fill("poly-crosshatch", "Crosshatch", "patterns", "patterns", "#525252", "crosshatch", {
    defaultStarred: true,
  }),
  fill("poly-dots", "Dot Fill", "patterns", "patterns", "#525252", "dots"),
  fill("poly-dots-dense", "Dot Fill Dense", "patterns", "patterns", "#525252", "dots-dense"),
  fill("poly-stripes", "Stripes", "patterns", "patterns", "#525252", "stripes"),
  fill("poly-waves", "Waves", "patterns", "patterns", "#3b82f6", "waves"),
];

export const DEFAULT_STARRED_POLYGON_IDS: string[] =
  PLATFORM_POLYGON_FILLS.filter((p) => p.defaultStarred).map((p) => p.id);

export function polygonFillById(
  id: string | null | undefined,
): PlatformPolygonFill | undefined {
  if (!id) return undefined;
  return PLATFORM_POLYGON_FILLS.find((p) => p.id === id);
}

export function polygonFolderLabel(id: string): string {
  return POLYGON_FOLDERS.find((f) => f.id === id)?.name || id;
}

/**
 * Rotation used when Distinct Hues → Texture assigns a fill to each value.
 * Patterns first, then land-use colors, so neighboring values stay distinct.
 */
export const TEXTURE_HUE_IDS: string[] = [
  "poly-hatch",
  "poly-crosshatch",
  "poly-dots",
  "poly-stripes",
  "poly-waves",
  "poly-hatch-h",
  "poly-dots-dense",
  "poly-cropland",
  "poly-vineyard",
  "poly-sand",
  "poly-swamp",
  "poly-park",
  "poly-water",
  "poly-water-waves",
  "poly-commercial",
  "poly-industrial",
  "poly-government",
  "poly-education",
  "poly-orchard",
];

export function seedTextureValueFills(
  values: string[],
  existing?: Record<string, string> | null,
): Record<string, string> {
  const out: Record<string, string> = { ...(existing || {}) };
  const cycle = TEXTURE_HUE_IDS.filter((id) => polygonFillById(id));
  if (!cycle.length) return out;
  values.forEach((name, i) => {
    if (!out[name]) out[name] = cycle[i % cycle.length]!;
  });
  return out;
}
