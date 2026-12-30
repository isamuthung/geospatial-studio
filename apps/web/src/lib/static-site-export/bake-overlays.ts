/**
 * Snapshot MapLibre paint + legend + indexed GeoJSON for the static zip.
 * Preview uses paintForLayerStyle at runtime; the zip cannot import that React
 * map view, so we bake JSON-serializable paint here at download time.
 */

import { pointSortKey, type SizeLegendRow } from "@/lib/point-size-by-value";
import { buildMapLegendEntry, type MapLegendEntry } from "@/lib/map-legend";
import {
  filterExcludedValues,
  lineSortKey, paintForLayerStyle,
} from "@/lib/layer-symbology";
import type { FeatureCollection, GeoJsonFeature } from "@/lib/layer-filter";
import type { LayerStyleSpec } from "@/lib/symbology-schema";

export type BakedOverlayPaint = {
  fill?: Record<string, unknown>;
  line?: Record<string, unknown>;
  circle?: Record<string, unknown>;
  glowLine?: Record<string, unknown>;
  glowCircle?: Record<string, unknown>;
  silhouette?: {
    color: string;
    opacity: number;
    spread: number;
    blur: number;
    lines: boolean;
    points: boolean;
    pointRadius: number;
  };
};

export type BakedLegendList = {
  kind: "list";
  title: string;
  layerTitle: string;
  items: { color: string; label: string }[];
  sizes?: SizeLegendRow[];
  sizesTitle?: string;
};

export type BakedLegendBivariate = {
  kind: "bivariate";
  title: string;
  layerTitle: string;
  fieldX: string;
  fieldY: string;
  classesX: number;
  classesY: number;
  colors: string[];
};

export type BakedLegend = BakedLegendList | BakedLegendBivariate;

export type OverlayLike = {
  id?: string;
  data?: FeatureCollection;
  color?: string;
  visible?: boolean;
  projectLayerId?: string;
  mapBlockId?: string;
  style?: LayerStyleSpec | null;
  kind?: string;
  title?: string;
  rasterTiles?: string[];
  imageServiceUrl?: string;
  vectorTiles?: string[];
  vectorMinZoom?: number;
  vectorMaxZoom?: number;
  vectorGeometry?: "point" | "line" | "polygon" | "mixed";
  paint?: BakedOverlayPaint;
  legend?: BakedLegend | null;
  pointSortKey?: unknown[];
  lineSortKey?: unknown[];
  fieldKeys?: string[];
};

type MapLike = {
  stack?: { projectLayerId?: string; title?: string }[];
};

function fallbackPaint(color: string): BakedOverlayPaint {
  return {
    fill: { "fill-color": color, "fill-opacity": 0.35 },
    line: { "line-color": color, "line-width": 1.5 },
    circle: {
      "circle-radius": 5,
      "circle-color": color,
      "circle-stroke-width": 1,
      "circle-stroke-color": "#fff",
    },
  };
}

function indexFeatures(data: FeatureCollection): FeatureCollection {
  return {
    type: "FeatureCollection",
    features: (data.features || []).map((f, i) => {
      const raw = f as GeoJsonFeature & { id?: string | number };
      return {
        ...f,
        id:
          typeof raw.id === "number" || typeof raw.id === "string" ? raw.id : i,
        properties: { ...(f.properties || {}), __i: i },
      } as GeoJsonFeature;
    }),
  };
}

function collectFieldKeys(data: FeatureCollection | undefined): string[] {
  const keys: string[] = [];
  const seen = new Set<string>();
  for (const f of data?.features || []) {
    const props = f.properties || {};
    for (const k of Object.keys(props)) {
      if (!k || k.startsWith("__") || seen.has(k)) continue;
      seen.add(k);
      keys.push(k);
    }
  }
  return keys;
}

function stripLiveOnlyPaint(paint: BakedOverlayPaint): BakedOverlayPaint {
  const fill = paint.fill ? { ...paint.fill } : undefined;
  if (fill && "fill-pattern" in fill) {
    delete fill["fill-pattern"];
  }
  return { ...paint, fill };
}

function paintForOverlay(ov: OverlayLike): BakedOverlayPaint {
  const color = ov.color || "#0f766e";
  const style = ov.style;
  const features = ov.data?.features;
  if (!style) return fallbackPaint(color);
  const mode = style.renderMode || style.mode;
  const g = style.graduated;
  if (mode === "bivariate" && g?.field && g.field2 && features) {
    const sampleX: number[] = [];
    const sampleY: number[] = [];
    for (const f of features) {
      const px = Number(f.properties?.[g.field]);
      const py = Number(f.properties?.[g.field2]);
      if (Number.isFinite(px)) sampleX.push(px);
      if (Number.isFinite(py)) sampleY.push(py);
    }
    return stripLiveOnlyPaint(
      paintForLayerStyle(style, sampleX, sampleY, features),
    );
  }
  if (g?.field && features) {
    const sample: number[] = [];
    for (const f of features) {
      const n = Number(f.properties?.[g.field]);
      if (Number.isFinite(n)) sample.push(n);
    }
    return stripLiveOnlyPaint(
      paintForLayerStyle(
        style,
        filterExcludedValues(sample, g.excludeValues),
        undefined,
        features,
      ),
    );
  }
  return stripLiveOnlyPaint(
    paintForLayerStyle(style, undefined, undefined, features),
  );
}

function compactLegend(entry: MapLegendEntry | null): BakedLegend | null {
  if (!entry || entry.legendHidden) return null;
  if (entry.kind === "bivariate") {
    return {
      kind: "bivariate",
      title: entry.title,
      layerTitle: entry.layerTitle,
      fieldX: entry.fieldX,
      fieldY: entry.fieldY,
      classesX: entry.classesX,
      classesY: entry.classesY,
      colors: entry.colors,
    };
  }
  if (entry.kind === "gradient") {
    return {
      kind: "list",
      title: entry.title,
      layerTitle: entry.layerTitle,
      items: entry.labels.map((label, index) => ({
        label,
        color: entry.stops[Math.min(index, entry.stops.length - 1)] || "#888888",
      })),
    };
  }
  return {
    kind: "list",
    title: entry.title,
    layerTitle: entry.layerTitle,
    items: entry.items,
    ...(entry.sizes ? { sizes: entry.sizes, sizesTitle: entry.sizesTitle } : {}),
  };
}

function overlayTitle(ov: OverlayLike, maps?: MapLike[] | null): string {
  if (ov.title && ov.title.trim()) return ov.title.trim();
  const layerId = ov.projectLayerId;
  if (layerId && maps) {
    for (const m of maps) {
      for (const e of m.stack || []) {
        if (e.projectLayerId === layerId && e.title?.trim()) {
          return e.title.trim();
        }
      }
    }
  }
  return layerId || "Layer";
}

/** Bake paint, legend, field keys, and __i so the zip viewer matches Preview. */
export function bakeOverlayForExport(
  ov: OverlayLike,
  maps?: MapLike[] | null,
): OverlayLike {
  if (ov.kind === "markers") {
    return {
      ...ov,
      title: overlayTitle(ov, maps),
      data: ov.data ? indexFeatures(ov.data) : ov.data,
    };
  }
  const data = ov.data ? indexFeatures(ov.data) : ov.data;
  const withData = { ...ov, data };
  const title = overlayTitle(ov, maps);
  const legend = compactLegend(
    buildMapLegendEntry({
      layerId: ov.id || ov.projectLayerId || title,
      layerTitle: title,
      style: ov.style,
      features: data?.features,
    }),
  );
  const publicTiles =
    ov.kind === "image" && ov.imageServiceUrl ? [ov.imageServiceUrl] : ov.rasterTiles;
  return {
    ...withData,
    rasterTiles: publicTiles,
    title,
    paint: paintForOverlay(withData),
    legend,
    pointSortKey: pointSortKey(ov.style),
    lineSortKey: lineSortKey(ov.style),
    fieldKeys: collectFieldKeys(data),
  };
}

export function bakeOverlaysForExport<T>(
  overlays: T[] | null | undefined,
  maps?: MapLike[] | null,
): T[] {
  return (overlays || []).map(
    (ov) => bakeOverlayForExport(ov as OverlayLike, maps) as T,
  );
}
