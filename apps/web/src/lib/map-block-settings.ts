/** Per-map-block display settings (CRS label + CARTO vs free basemap). */

export type MapCoordinateSystem = "web_mercator" | "wgs84";

export function mapUsesCarto(map?: { useCarto?: boolean } | null): boolean {
  return map?.useCarto !== false;
}

export function mapCoordinateSystem(
  map?: { coordinateSystem?: string } | null,
): MapCoordinateSystem {
  return map?.coordinateSystem === "wgs84" ? "wgs84" : "web_mercator";
}

export type MapCursorFormat = "lnglat" | "analysis";

export function mapCursorFormat(
  map?: { cursorFormat?: string } | null,
): MapCursorFormat {
  return map?.cursorFormat === "analysis" ? "analysis" : "lnglat";
}

export const MAP_COORDINATE_SYSTEMS: Array<[MapCoordinateSystem, string]> = [
  ["web_mercator", "Web Mercator"],
  ["wgs84", "WGS 84"],
];
