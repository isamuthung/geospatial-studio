/**
 * Basemap tile URLs for MapLibre.
 * Raster templates (terrain / satellite) use same-origin `/api/basemap/...`
 * so WebGL canvases stay exportable. Light Grey / Dark Grey in the workspace
 * prefer CARTO vector styles when NEXT_PUBLIC_CARTO_BASEMAP_API_KEY is set
 * (see map-basemap.ts); otherwise OpenFreeMap. Published / static zips stay
 * on OpenFreeMap via public-basemaps.ts.
 */

export const DEFAULT_BASEMAP_ID = "positron";

/** Picker ids and labels — Streets / Voyager is retired (treated as Light Grey). */
export const BASEMAP_PICKER_OPTIONS = [
  ["positron", "Light Grey"],
  ["dark-matter", "Dark Grey"],
  ["terrain", "Terrain"],
  ["satellite", "Satellite"],
] as const;

export function normalizeBasemapId(id?: string | null): string {
  const raw = (id || DEFAULT_BASEMAP_ID).toLowerCase();
  if (raw.includes("satellite")) return "satellite";
  if (raw.includes("terrain")) return "terrain";
  if (raw.includes("dark")) return "dark-matter";
  return DEFAULT_BASEMAP_ID;
}

export const BASEMAP_TILE_TEMPLATES: Record<string, string> = {
  positron: "/api/basemap/light_all/{z}/{x}/{y}.png",
  "positron-nolabels": "/api/basemap/light_nolabels/{z}/{x}/{y}.png",
  dark: "/api/basemap/dark_all/{z}/{x}/{y}.png",
  "dark-nolabels": "/api/basemap/dark_nolabels/{z}/{x}/{y}.png",
  "dark-matter": "/api/basemap/dark_all/{z}/{x}/{y}.png",
  "dark-matter-nolabels":
    "/api/basemap/dark_nolabels/{z}/{x}/{y}.png",
  voyager: "/api/basemap/light_all/{z}/{x}/{y}.png",
  "voyager-nolabels": "/api/basemap/light_nolabels/{z}/{x}/{y}.png",
  terrain: "/api/basemap/terrain/{z}/{x}/{y}.png",
  satellite: "/api/basemap/satellite/{z}/{x}/{y}.jpg",
};

const LABEL_TEMPLATES: Record<string, string> = {
  positron: "/api/basemap/light_ref/{z}/{x}/{y}.png",
  dark: "/api/basemap/dark_ref/{z}/{x}/{y}.png",
  "dark-matter": "/api/basemap/dark_ref/{z}/{x}/{y}.png",
};

export function basemapTileUrls(
  id?: string | null,
  showLabels = true,
): string[] {
  const raw = normalizeBasemapId(id);
  const key = showLabels ? raw : `${raw}-nolabels`;
  const template =
    BASEMAP_TILE_TEMPLATES[key] ||
    BASEMAP_TILE_TEMPLATES[raw] ||
    BASEMAP_TILE_TEMPLATES.positron!;
  return [template];
}

/** Place-name overlay for grey canvas (satellite / terrain skip). */
export function basemapLabelTileUrl(
  id?: string | null,
  showLabels = true,
): string | null {
  if (!showLabels) return null;
  const raw = normalizeBasemapId(id);
  return LABEL_TEMPLATES[raw] || null;
}
