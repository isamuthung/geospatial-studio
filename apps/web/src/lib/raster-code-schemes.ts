/**
 * Class names for known raster coding schemes.
 * The legend asks the scheme by the catalog layer title. Frames do not
 * carry their own code tables.
 */

const NLCD: Record<string, string> = {
  "11": "Open Water",
  "12": "Perennial Ice/Snow",
  "21": "Developed, Open Space",
  "22": "Developed, Low Intensity",
  "23": "Developed, Medium Intensity",
  "24": "Developed, High Intensity",
  "31": "Barren Land",
  "41": "Deciduous Forest",
  "42": "Evergreen Forest",
  "43": "Mixed Forest",
  "51": "Dwarf Scrub",
  "52": "Shrub/Scrub",
  "71": "Grassland/Herbaceous",
  "72": "Sedge/Herbaceous",
  "73": "Lichens",
  "74": "Moss",
  "81": "Pasture/Hay",
  "82": "Cultivated Crops",
  "90": "Woody Wetlands",
  "95": "Emergent Herbaceous Wetlands",
};

/** Scott & Burgan FBFM40 model numbers used by LANDFIRE. */
const FBFM40: Record<string, string> = {
  "91": "Urban / Developed",
  "92": "Snow / Ice",
  "93": "Agriculture",
  "98": "Open Water",
  "99": "Bare Ground",
  "101": "Short, Sparse Dry Climate Grass",
  "102": "Low Load, Dry Climate Grass",
  "103": "Low Load, Very Coarse, Humid Climate Grass",
  "104": "Moderate Load, Dry Climate Grass",
  "105": "Low Load, Humid Climate Grass",
  "106": "Moderate Load, Humid Climate Grass",
  "107": "High Load, Dry Climate Grass",
  "108": "High Load, Very Coarse, Humid Climate Grass",
  "109": "Very High Load, Humid Climate Grass",
  "121": "Low Load, Dry Climate Grass-Shrub",
  "122": "Moderate Load, Dry Climate Grass-Shrub",
  "123": "Moderate Load, Humid Climate Grass-Shrub",
  "124": "High Load, Humid Climate Grass-Shrub",
  "141": "Low Load, Dry Climate Shrub",
  "142": "Moderate Load, Dry Climate Shrub",
  "143": "Moderate Load, Humid Climate Shrub",
  "144": "Low Load, Humid Climate Shrub",
  "145": "High Load, Dry Climate Shrub",
  "146": "Low Load, Humid Climate Shrub",
  "147": "Very High Load, Dry Climate Shrub",
  "148": "High Load, Humid Climate Shrub",
  "149": "Very High Load, Humid Climate Shrub",
  "161": "Low Load, Dry Climate Timber-Grass-Shrub",
  "162": "Moderate Load, Humid Climate Timber-Shrub",
  "163": "Moderate Load, Humid Climate Timber-Grass-Shrub",
  "164": "Dwarf Conifer Understory",
  "165": "Very High Load, Dry Climate Timber-Shrub",
  "181": "Low Load Compact Conifer Litter",
  "182": "Low Load Broadleaf Litter",
  "183": "Moderate Load Conifer Litter",
  "184": "Small Downed Logs",
  "185": "High Load Conifer Litter",
  "186": "Moderate Load Broadleaf Litter",
  "187": "Large Downed Logs",
  "188": "Long-Needle Litter",
  "189": "Very High Load Broadleaf Litter",
  "201": "Low Load Activity Fuel",
  "202": "Moderate Load Activity Fuel",
  "203": "High Load Activity Fuel",
  "204": "High Load Blowdown",
};

const SCHEMES = {
  nlcd: NLCD,
  fbfm40: FBFM40,
} as const;

export type RasterCodeSchemeId = keyof typeof SCHEMES;

/** Which scheme this catalog layer uses, from its title. */
export function rasterSchemeId(title: string | null | undefined): RasterCodeSchemeId | null {
  const text = (title || "").toLowerCase();
  if (text.includes("nlcd") && text.includes("land cover")) return "nlcd";
  if (text.includes("fbfm")) return "fbfm40";
  return null;
}

export function rasterSchemeLabel(
  scheme: RasterCodeSchemeId,
  value: string,
): string | null {
  const key = String(value).trim();
  return SCHEMES[scheme][key] ?? null;
}

export type ContinuousLegendKind = "elevation" | "percent" | null;

/** Continuous measures whose legend is a labeled gradient, not class swatches. */
export function continuousLegendKind(
  title: string | null | undefined,
): ContinuousLegendKind {
  const text = (title || "").toLowerCase();
  if (
    text.includes("elevation") ||
    text.includes("3dep") ||
    /\bdem\b/.test(text)
  ) {
    return "elevation";
  }
  if (text.includes("canopy") || text.includes("percent")) return "percent";
  return null;
}
