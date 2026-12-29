/**
 * Swap the workspace basemap without tearing down overlays when possible.
 *
 * Hosted maps (workspace, Design embeds, `/m/{slug}`, `/s/{slug}`) use CARTO
 * vector when the map's `useCarto` is on (default) and
 * NEXT_PUBLIC_CARTO_BASEMAP_API_KEY is set. Opting a map off uses
 * OpenFreeMap. Static zips and onboarding stay key-free OpenFreeMap.
 * Terrain / satellite stay Esri raster.
 *
 * Do not server-proxy CARTO tiles (Basemap Terms §9); load styles from
 * basemaps.cartocdn.com in the browser.
 */

import type {
  FilterSpecification,
  LayerSpecification,
  Map as MapLibreMap,
  RasterSourceSpecification,
  StyleSpecification,
} from "maplibre-gl";

import {
  basemapLabelTileUrl,
  basemapTileUrls,
  normalizeBasemapId,
} from "@/lib/basemap-tiles";

export const PUBLIC_OFM_STYLE_POSITRON =
  "https://tiles.openfreemap.org/styles/positron";
export const PUBLIC_OFM_STYLE_DARK =
  "https://tiles.openfreemap.org/styles/dark";

/** @deprecated prefer PUBLIC_OFM_* or vectorBasemapStyleUrl() */
export const OFM_STYLE_POSITRON = PUBLIC_OFM_STYLE_POSITRON;
export const OFM_STYLE_DARK = PUBLIC_OFM_STYLE_DARK;

const CARTO_STYLE_POSITRON =
  "https://basemaps.cartocdn.com/gl/positron-gl-style/style.json";
const CARTO_STYLE_DARK =
  "https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json";

/** MapLibre workers call `new Request(url)` — relative paths throw. */
export function mapLibreTransformRequest(url: string): { url: string } {
  if (
    /^https?:\/\//i.test(url) ||
    url.startsWith("blob:") ||
    url.startsWith("data:")
  ) {
    return { url };
  }
  if (typeof window === "undefined") return { url };
  return { url: new URL(url, window.location.origin).href };
}

export const DEFAULT_BASEMAP_CREDIT = "© OpenFreeMap · © OpenStreetMap";
export const CARTO_BASEMAP_CREDIT = "© CARTO · © OpenStreetMap";

/** Last vector style URL applied to a map — avoid setStyle on first load. */
const appliedVectorStyle = new WeakMap<MapLibreMap, string>();

/** Hosted surfaces opt in per map; static zips force OpenFreeMap. */
export type BasemapOptions = {
  preferCarto?: boolean;
};

export function cartoBasemapApiKey(): string {
  return (process.env.NEXT_PUBLIC_CARTO_BASEMAP_API_KEY || "").trim();
}

export function workspaceUsesCartoBasemap(): boolean {
  return Boolean(cartoBasemapApiKey());
}

function withCartoKey(styleUrl: string): string {
  const key = cartoBasemapApiKey();
  if (!key) return styleUrl;
  const join = styleUrl.includes("?") ? "&" : "?";
  return `${styleUrl}${join}key=${encodeURIComponent(key)}`;
}

function preferCartoBasemap(opts?: BasemapOptions): boolean {
  return Boolean(opts?.preferCarto && workspaceUsesCartoBasemap());
}

export function isVectorBasemap(id?: string | null): boolean {
  const raw = normalizeBasemapId(id);
  return raw === "positron" || raw === "dark-matter";
}

export function basemapCredit(
  id?: string | null,
  opts?: BasemapOptions,
): string {
  const raw = normalizeBasemapId(id);
  if (raw === "satellite" || raw === "terrain") {
    return "© Esri · © Earthstar Geographics";
  }
  if (preferCartoBasemap(opts)) return CARTO_BASEMAP_CREDIT;
  return DEFAULT_BASEMAP_CREDIT;
}

/**
 * Vector style URL. CARTO when `preferCarto` and the key is present.
 * Static zips / onboarding pass false so they stay on OpenFreeMap.
 */
export function vectorBasemapStyleUrl(
  id?: string | null,
  opts?: BasemapOptions,
): string {
  const raw = normalizeBasemapId(id);
  const dark = raw === "dark-matter";
  if (preferCartoBasemap(opts)) {
    return withCartoKey(dark ? CARTO_STYLE_DARK : CARTO_STYLE_POSITRON);
  }
  return dark ? PUBLIC_OFM_STYLE_DARK : PUBLIC_OFM_STYLE_POSITRON;
}

export function rasterBasemapStyle(
  id?: string | null,
  showLabels = true,
): StyleSpecification {
  const tiles = basemapTileUrls(id, showLabels);
  const labels = basemapLabelTileUrl(id, showLabels);
  const attribution = basemapCredit(id);
  const sources: Record<string, RasterSourceSpecification> = {
    basemap: {
      type: "raster",
      tiles,
      tileSize: 256,
      maxzoom: 19,
      attribution,
    },
  };
  const layers: LayerSpecification[] = [
    {
      id: "basemap",
      type: "raster",
      source: "basemap",
      paint: { "raster-fade-duration": 0 },
    },
  ];
  if (labels) {
    sources["basemap-labels"] = {
      type: "raster",
      tiles: [labels],
      tileSize: 256,
      maxzoom: 19,
      attribution,
    };
    layers.push({
      id: "basemap-labels",
      type: "raster",
      source: "basemap-labels",
      paint: { "raster-fade-duration": 0 },
    });
  }
  return { version: 8, sources, layers };
}

export function firstDataLayerId(map: MapLibreMap): string | undefined {
  const skip = new Set([
    "openmaptiles",
    "ne2_shaded",
    "basemap",
    "basemap-labels",
  ]);
  for (const layer of map.getStyle()?.layers || []) {
    const src = "source" in layer ? layer.source : undefined;
    if (!src || skip.has(String(src))) continue;
    return layer.id;
  }
  return undefined;
}

const OVERLAY_LAYER_RE =
  /-(?:fill|line|circle|symbol|label|hl-fill|hl-line|hl-circle)/;

/** Keep place-name / vector labels above user polygons after overlay reorder. */
export function raiseBasemapLabels(map: MapLibreMap): void {
  if (map.getLayer("basemap-labels")) {
    try {
      map.moveLayer("basemap-labels");
    } catch {
      /* style swap */
    }
  }
  for (const layer of map.getStyle()?.layers || []) {
    if (layer.type !== "symbol") continue;
    if (OVERLAY_LAYER_RE.test(layer.id)) continue;
    if (!map.getLayer(layer.id)) continue;
    try {
      map.moveLayer(layer.id);
    } catch {
      /* layer may be mid-remove */
    }
  }
}

/** Style for Map constructor: vector URL or raster spec. */
export function basemapStyleForMap(
  id?: string | null,
  showLabels = true,
  opts?: BasemapOptions,
): string | StyleSpecification {
  if (isVectorBasemap(id)) return vectorBasemapStyleUrl(id, opts);
  return rasterBasemapStyle(id, showLabels);
}

/** Stock Positron hides admin_level 3–6 until z8 — states vanish at a US overview. */
const STATE_BOUNDARY_FILTER: FilterSpecification = [
  "all",
  [">=", ["get", "admin_level"], 3],
  ["<=", ["get", "admin_level"], 4],
  ["!=", ["get", "maritime"], 1],
  ["!=", ["get", "disputed"], 1],
  ["!", ["has", "claimed_by"]],
];

const COUNTY_BOUNDARY_FILTER: FilterSpecification = [
  "all",
  [">=", ["get", "admin_level"], 5],
  ["<=", ["get", "admin_level"], 6],
  ["!=", ["get", "maritime"], 1],
  ["!=", ["get", "disputed"], 1],
  ["!", ["has", "claimed_by"]],
];

/**
 * Country + state/province lines from low zoom (CARTO Positron density).
 * Counties stay at z8+. Dark already has `boundary_state` from z0.
 */
export function emphasizeVectorAdminBoundaries(map: MapLibreMap): void {
  if (map.getLayer("boundary_state")) {
    try {
      map.setPaintProperty("boundary_state", "line-dasharray", [1, 0]);
      map.setPaintProperty("boundary_state", "line-width", [
        "interpolate",
        ["linear"],
        ["zoom"],
        3,
        0.35,
        5,
        0.5,
        12,
        0.75,
      ]);
    } catch {
      /* style swap mid-patch */
    }
  }
  if (!map.getLayer("boundary_3")) return;
  try {
    map.setFilter("boundary_3", STATE_BOUNDARY_FILTER);
    map.setLayerZoomRange("boundary_3", 3, 24);
    map.setPaintProperty("boundary_3", "line-color", "#5c5c5c");
    map.setPaintProperty("boundary_3", "line-opacity", 1);
    map.setPaintProperty("boundary_3", "line-dasharray", [1, 0]);
    map.setPaintProperty("boundary_3", "line-width", [
      "interpolate",
      ["linear"],
      ["zoom"],
      3,
      0.35,
      5,
      0.5,
      8,
      0.6,
      11,
      0.7,
    ]);
    if (map.getLayer("boundary_2")) {
      map.setPaintProperty("boundary_2", "line-color", "#404040");
      map.setPaintProperty("boundary_2", "line-opacity", 1);
      map.setPaintProperty("boundary_2", "line-dasharray", [1, 0]);
      map.setPaintProperty("boundary_2", "line-width", [
        "interpolate",
        ["linear"],
        ["zoom"],
        2,
        0.45,
        5,
        0.65,
        12,
        1,
      ]);
    }
    if (!map.getLayer("boundary_county")) {
      map.addLayer(
        {
          id: "boundary_county",
          type: "line",
          source: "openmaptiles",
          "source-layer": "boundary",
          minzoom: 8,
          filter: COUNTY_BOUNDARY_FILTER,
          paint: {
            "line-color": "hsl(0,0%,62%)",
            "line-dasharray": [1, 0],
            "line-width": [
              "interpolate",
              ["linear"],
              ["zoom"],
              8,
              0.35,
              11,
              0.5,
            ],
          },
        },
        map.getLayer("boundary_2") ? "boundary_2" : undefined,
      );
    }
  } catch {
    /* style swap mid-patch */
  }
}

function setVectorLabelVisibility(map: MapLibreMap, show: boolean) {
  const vis = show ? "visible" : "none";
  const layers = map.getStyle()?.layers || [];
  for (const layer of layers) {
    if (layer.type !== "symbol") continue;
    try {
      map.setLayoutProperty(layer.id, "visibility", vis);
    } catch {
      /* layer may be gone during a style swap */
    }
  }
}

function stripRasterBasemap(map: MapLibreMap) {
  if (map.getLayer("basemap-labels")) map.removeLayer("basemap-labels");
  if (map.getSource("basemap-labels")) map.removeSource("basemap-labels");
  if (map.getLayer("basemap")) map.removeLayer("basemap");
  if (map.getSource("basemap")) map.removeSource("basemap");
}

function applyRasterLayers(
  map: MapLibreMap,
  id?: string | null,
  showLabels = true,
): void {
  const style = map.getStyle();
  if (!style?.layers) return;
  const next = rasterBasemapStyle(id, showLabels);
  const before = style.layers.find(
    (layer) => layer.id !== "basemap" && layer.id !== "basemap-labels",
  )?.id;
  stripRasterBasemap(map);
  const base = next.sources.basemap as RasterSourceSpecification;
  map.addSource("basemap", base);
  map.addLayer(
    {
      id: "basemap",
      type: "raster",
      source: "basemap",
      paint: { "raster-fade-duration": 0 },
    },
    before && before !== "basemap" ? before : undefined,
  );
  const labelSrc = next.sources["basemap-labels"] as
    | RasterSourceSpecification
    | undefined;
  if (labelSrc) {
    map.addSource("basemap-labels", labelSrc);
    const afterBase = map.getStyle()?.layers?.find(
      (layer) => layer.id !== "basemap" && layer.id !== "basemap-labels",
    )?.id;
    map.addLayer(
      {
        id: "basemap-labels",
        type: "raster",
        source: "basemap-labels",
        paint: { "raster-fade-duration": 0 },
      },
      afterBase,
    );
  }
}

/**
 * Apply Light Grey / Dark Grey / Terrain / Satellite.
 * When the style family changes (vector ↔ raster), overlays must be re-added
 * via `onStyleReplaced`. Pass `{ preferCarto: true }` from the workspace map
 * board and in-app Design embeds. Published `/m` `/s` and static zips stay
 * on OpenFreeMap.
 */
export function applyBasemap(
  map: MapLibreMap,
  id?: string | null,
  showLabels = true,
  onStyleReplaced?: () => void,
  opts?: BasemapOptions,
): void {
  const wantVector = isVectorBasemap(id);
  const hasVector = Boolean(
    map.getSource("openmaptiles") || map.getSource("carto"),
  );
  const hasRaster = Boolean(map.getSource("basemap"));
  const wantUrl = wantVector ? vectorBasemapStyleUrl(id, opts) : null;
  const glyphs = String(map.getStyle()?.glyphs || "");
  const knownVectorStyle =
    glyphs.includes("openfreemap.org") ||
    glyphs.includes("basemap-ofm") ||
    glyphs.includes("cartocdn.com");

  if (wantVector && wantUrl) {
    const prev = appliedVectorStyle.get(map);
    if (hasVector && (!prev || prev === wantUrl)) {
      appliedVectorStyle.set(map, wantUrl);
      emphasizeVectorAdminBoundaries(map);
      setVectorLabelVisibility(map, showLabels);
      return;
    }
    if (!hasVector && knownVectorStyle && (!prev || prev === wantUrl)) {
      appliedVectorStyle.set(map, wantUrl);
      emphasizeVectorAdminBoundaries(map);
      return;
    }
  }

  if (!wantVector && hasRaster) {
    appliedVectorStyle.delete(map);
    applyRasterLayers(map, id, showLabels);
    return;
  }

  map.setStyle(wantVector ? wantUrl! : rasterBasemapStyle(id, showLabels), {
    diff: true,
  });
  if (wantUrl) appliedVectorStyle.set(map, wantUrl);
  else appliedVectorStyle.delete(map);
  map.once("style.load", () => {
    if (wantVector) {
      emphasizeVectorAdminBoundaries(map);
      setVectorLabelVisibility(map, showLabels);
    }
    onStyleReplaced?.();
  });
}

/** @deprecated use applyBasemap */
export function applyRasterBasemap(
  map: MapLibreMap,
  id?: string | null,
  showLabels = true,
  onStyleReplaced?: () => void,
): void {
  applyBasemap(map, id, showLabels, onStyleReplaced);
}
