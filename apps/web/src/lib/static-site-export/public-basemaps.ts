/**
 * Public basemaps for standalone zips — no SI proxy and no platform key.
 * Default Light Grey / Dark Grey are OpenFreeMap. A zip may use CARTO only
 * when the exporter pastes their own basemap API key. Terrain / satellite
 * stay Esri.
 */

import { normalizeBasemapId } from "@/lib/basemap-tiles";
import {
  PUBLIC_OFM_STYLE_DARK,
  PUBLIC_OFM_STYLE_POSITRON,
} from "@/lib/map-basemap";

const ESRI = {
  hillshade:
    "https://services.arcgisonline.com/ArcGIS/rest/services/Elevation/World_Hillshade/MapServer/tile/{z}/{y}/{x}",
  imagery:
    "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
} as const;

export function publicVectorBasemapStyleUrl(
  id?: string | null,
): string | null {
  const raw = normalizeBasemapId(id);
  if (raw === "dark-matter") return PUBLIC_OFM_STYLE_DARK;
  if (raw === "positron") return PUBLIC_OFM_STYLE_POSITRON;
  return null;
}

export function publicBasemapTiles(): Record<string, string> {
  return {
    terrain: ESRI.hillshade,
    satellite: ESRI.imagery,
  };
}

export function publicBasemapTileUrl(
  id?: string | null,
  _showLabels = true,
): string {
  const tiles = publicBasemapTiles();
  const raw = normalizeBasemapId(id);
  return tiles[raw] || tiles.satellite!;
}

export const PUBLIC_BASEMAP_ATTRIBUTION =
  "© OpenFreeMap · © OpenStreetMap · Terrain/satellite © Esri";
