"use client";

import {
  useEffect,
  useLayoutEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  forwardRef,
  memo,
} from "react";
import { createPortal } from "react-dom";
import type { Feature, FeatureCollection, Geometry } from "geojson";
import { Info, Layers, Loader2, Lock, Map as MapIcon, MapPin, Minus, Plus, Ruler } from "lucide-react";
import maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";

import {
  largestPointRadius,
  pointSizeExpression,
  pointSortKey,
  pointSortLayout,
} from "@/lib/point-size-by-value";
import type { MapCamera } from "@/lib/workspace-board";
import { featureClickTargetZoom } from "@/lib/workspace-board";
import { BASEMAP_PICKER_OPTIONS, normalizeBasemapId } from "@/lib/basemap-tiles";
import { applyBasemap, basemapCredit, basemapStyleForMap, firstDataLayerId, mapLibreTransformRequest, raiseBasemapLabels, workspaceUsesCartoBasemap } from "@/lib/map-basemap";
import { lineSortKey, paintForLayerStyle, filterExcludedValues, glowPaint } from "@/lib/layer-symbology";
import { ensureSmoothGlow } from "@/components/map/smooth-glow-layer";
import {
  applyOverlayLibraryChrome,
  fillPatternLayerId,
  pointIconLayerId,
} from "@/lib/map-style-library";
import { useLatestRef } from "@/lib/use-latest-ref";
import { scaleBarForSpan } from "@/lib/map-scale";
import { quietDroppedTileFetches } from "@/lib/map-tile-errors";
import { useProjectFormat } from "@/components/workspace/ProjectFormatContext";
import {
  ensureMapMarkerImage,
  ensureMarkerLabelBubbleImage,
  type LayerMarkerStyle,
} from "@/lib/layer-markers";
import { SELECTION } from "@/lib/selection-colors";
import {
  POLYGON_SQUARE_MIN_ZOOM,
  polygonFeatureZoom,
  simplifiedTilesAhead,
  interleaveTileUrls,
  tileCellsForBounds,
  tileUrlsForZoom,
  warmSimplifiedTiles,
  VIEWPORT_OVERVIEW_MIN_ZOOM,
  type LngLatBounds,
} from "@/lib/viewport-tiles";
import type { LayerStyleSpec } from "@/lib/symbology-schema";
import { defaultLayerStyle } from "@/lib/symbology-schema";
import { studyAreaMaskHoles } from "@/lib/study-area-shapes";
import {
  MAP_POINT_SIZE_PRESETS,
  overlayLooksLikePoints,
  type MapPointSizePreset,
} from "@/lib/map-point-size";

export type MapOverlay = {
  id: string;
  data: FeatureCollection;
  color?: string;
  visible?: boolean;
  /** project layer id for events */
  projectLayerId?: string;
  /** Display title for legends / inspectors. */
  title?: string;
  /** When set, Design embeds prefer overlays tagged for their map card. */
  mapBlockId?: string;
  style?: LayerStyleSpec;
  highlightIndices?: number[];
  /** Condition markers — rendered as symbol icons (canvas → exports). */
  kind?: "layer" | "markers" | "raster" | "vector" | "image";
  /** XYZ PNG template for raster and image overlays. */
  rasterTiles?: string[];
  /** Public ImageServer URL used by a static export. The app draws rasterTiles. */
  imageServiceUrl?: string;
  /** Photographs use linear resampling. Class grids stay nearest. */
  rasterResampling?: "linear" | "nearest";
  /** Close-Up blanks coarse zooms. Wide View averages colors instead. */
  rasterRender?: "close" | "wide";
  /** First zoom that draws original raster cells. */
  rasterNativeZoom?: number;
  /** XYZ MVT template for layers too large to copy into the browser. */
  vectorTiles?: string[];
  /** Zoom where tiles replace the footprint. */
  tileMinZoom?: number;
  /** How a large-layer tile source is painted. */
  vectorGeometry?: "point" | "line" | "polygon" | "mixed";
  /** Catalog raster lineage so a Design legend matches the map card. */
  lineage?: Record<string, unknown> | null;
  /** Draw real features from the overview zoom instead of the staircase. */
  vectorDetail?: boolean;
  /** Hide this overlay at this zoom. Used so a coarse copy yields to full-resolution tiles. */
  coarseMaxZoom?: number;
  /** First zoom that requests vector tiles. Skips the large-dataset staircase. */
  vectorMinZoom?: number;
  /** Hide this layer at this zoom and closer. */
  vectorMaxZoom?: number;
  /** The tile source includes attribute columns, so the layer style can paint them. */
  vectorAttributes?: boolean;
  /** When zoomed in, replace this overlay with original catalog vertices in the view. */
  sourceDetail?: boolean;
  markerStyle?: LayerMarkerStyle;
  /** Inspect card for this layer. Absent keeps the default field list. */
  cardTemplate?: import("@/lib/feature-card-template").CardTemplate | null;
  /** Frame source line from the layer citation. Empty keeps the basemap credit. */
  sourceLine?: string;
};

const overlayDataTokens = new WeakMap<object, number>();
let overlayDataTokenSeq = 1;

function overlayDataToken(data: object | null | undefined): number {
  if (!data) return 0;
  const existing = overlayDataTokens.get(data);
  if (existing != null) return existing;
  const next = overlayDataTokenSeq++;
  overlayDataTokens.set(data, next);
  return next;
}

/** Identity for the overlay paint. A new array with the same layers does not repaint. */
function mapOverlayApplyKey(
  overlays: MapOverlay[],
  outlinesOn: boolean,
  focusZoom: number | null,
): string {
  let key = `${outlinesOn ? 1 : 0}\t${focusZoom ?? ""}`;
  for (const ov of overlays) {
    key +=
      `\n${ov.id}\t${ov.kind || ""}\t${ov.visible === false ? 0 : 1}` +
      `\t${ov.color || ""}\t${overlayDataToken(ov.data)}` +
      `\t${ov.projectLayerId || ""}\t${ov.mapBlockId || ""}` +
      `\t${(ov.vectorTiles || []).join(",")}` +
      `\t${(ov.rasterTiles || []).join(",")}` +
      `\t${ov.rasterRender || ""}\t${ov.rasterNativeZoom ?? ""}` +
      `\t${ov.tileMinZoom ?? ""}\t${ov.vectorGeometry || ""}` +
      `\t${ov.vectorDetail ? 1 : 0}\t${ov.coarseMaxZoom ?? ""}` +
      `\t${ov.vectorMinZoom ?? ""}\t${ov.vectorMaxZoom ?? ""}` +
      `\t${ov.sourceDetail ? 1 : 0}` +
      `\t${ov.highlightIndices ? ov.highlightIndices.join(",") : ""}` +
      `\t${JSON.stringify(ov.style || null)}` +
      `\t${JSON.stringify(ov.markerStyle || null)}`;
  }
  return key;
}

function setMapTilesPaused(map: maplibregl.Map, paused: boolean) {
  const managers = map.style?.tileManagers;
  if (!managers) return;
  for (const manager of Object.values(managers)) {
    if (paused) manager.pause();
    else manager.resume();
  }
}

export type WorkspaceMapHandle = {
  zoomIn: () => void;
  zoomOut: () => void;
  showPlace: (place: {
    lng: number;
    lat: number;
    zoom?: number;
    geometry?: {
      type: string;
      coordinates?: unknown;
    } | null;
  }) => void;
  clearPlace: () => void;
  fitBounds: (
    bounds: [number, number, number, number],
    opts?: {
      minZoom?: number;
      lock?: boolean;
      keepHighlight?: boolean;
      /** Fires when the camera ease has finished, or when the fit cannot run. */
      onFitted?: () => void;
    },
  ) => void;
  /** Light-blue highlight for a clicked large-dataset polygon. */
  highlightFeature: (geometry: { type: string; coordinates?: unknown } | null) => void;
};

export type FeatureClickInfo = {
  projectLayerId: string;
  properties: Record<string, unknown>;
  lngLat: [number, number];
  /** Index into the overlay FeatureCollection (from `__i`). */
  featureIndex?: number;
  /** Stable feature id when available (GeoJSON `id` / `__feature_id`). */
  featureId?: string | null;
  /** Overlay id that was hit (useful when multiple overlays share a layer). */
  overlayId?: string;
  /** Map zoom at the click, so identify uses the same scale as the picture. */
  zoom?: number;
  /** The piece under the pointer, so the highlight can paint before the rest of the view finishes. */
  geometry?: { type: string; coordinates?: unknown } | null;
};

type Props = {
  studyArea: Record<string, unknown> | null | undefined;
  /**
   * Sheet is the surface. Keep the last frame and stop requesting tiles
   * until the pointer is on the map or Locate wakes it.
   */
  suspended?: boolean;
  /** Symbology for the study boundary outline (defaults to boundary style). */
  studyAreaStyle?: LayerStyleSpec | null;
  camera: MapCamera;
  overlays?: MapOverlay[];
  basemap?: string;
  onCameraChange?: (cam: NonNullable<MapCamera>) => void;
  onFeatureClick?: (info: FeatureClickInfo) => void;
  onStudyAreaClick?: () => void;
  fitToken?: number;
  /** What fitToken should frame: study+layers (default), study only, or layers only. */
  fitMode?: "all" | "study" | "layers";
  applyCameraToken?: number;
  showMapLabels?: boolean;
  hideOutsideStudyArea?: boolean;
  /** When false, hide the study-area outline (fill + line). Default true. */
  showStudyAreaBoundary?: boolean;
  /** Zoom toward a clicked point (polygons / lines highlight only). Default true. */
  zoomOnFeatureClick?: boolean;
  /** Zoom levels to add on feature click (0.5 | 1 | 1.5 | 2.5 | 4). Default 1. */
  featureClickZoomNudge?: number;
  /** When a map legend is available (e.g. bivariate), show a hide/show control. */
  legendAvailable?: boolean;
  legendVisible?: boolean;
  onToggleLegend?: () => void;
  /** Current basemap id (positron / dark-matter / terrain / satellite). */
  basemapId?: string;
  onBasemapChange?: (id: string) => void;
  /** Point size for simple dots on this map (Tiny → Huge). Null = custom/mixed. */
  pointSizePreset?: MapPointSizePreset | null;
  onPointSizeChange?: (preset: MapPointSizePreset) => void;
  /** Extra top padding so focus sits below floating review/inspect panels. */
  cameraPaddingTop?: number;
  /**
   * Width of the top-left attribute card, in rem. The zoom and lock bar
   * shifts right by this much so the two do not sit on each other.
   */
  detailClearanceRem?: number;
  className?: string;
  /**
   * Workspace vector styles: CARTO when keyed. False forces OpenFreeMap
   * (does not change published `/m` `/s` / zip).
   */
  preferCarto?: boolean;
  projectId?: string;
  /** Large vector layers whose tiles are still loading for this view. */
  onVectorDetailLoading?: (projectLayerIds: string[]) => void;
  /** User changed the zoom. The click highlight and attribute card should close. */
  onZoomLevelChange?: () => void;
  /** Clicked empty map, or the temporary sheet pin. */
  onBackgroundClick?: () => void;
};

/** Keep floating map-chrome menus against their button (narrow split + Sheets). */
function placeMapChromeMenu(
  anchor: DOMRect,
  menuW: number,
): { left: number; top?: number; bottom?: number } {
  const pad = 8;
  const gap = 4;
  let left = anchor.left;
  if (left + menuW > window.innerWidth - pad) {
    left = Math.max(pad, anchor.right - menuW);
  }
  if (left < pad) left = pad;
  // Anchor the near edge so a short menu does not float in a tall reserved slot.
  if (anchor.top > 96) {
    return { left, bottom: window.innerHeight - anchor.top + gap };
  }
  return { left, top: anchor.bottom + gap };
}

function PointSizeIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      className={className}
      aria-hidden
    >
      <circle
        cx="8"
        cy="8"
        r="6"
        stroke="currentColor"
        strokeWidth="1.25"
      />
      <circle cx="8" cy="8" r="2.35" fill="currentColor" />
    </svg>
  );
}

const OVERLAY_COLORS = ["#2563eb", "#059669", "#d97706", "#db2777", "#0891b2"];

function withFeatureIndex(data: FeatureCollection): FeatureCollection {
  return {
    type: "FeatureCollection",
    features: data.features.map((f, i) => ({
      ...f,
      id: typeof f.id === "number" || typeof f.id === "string" ? f.id : i,
      properties: { ...(f.properties || {}), __i: i },
    })),
  };
}

/** Stable identity for GeoJSON without full stringify (keeps pan/click smooth). */
function dataIdentity(data: FeatureCollection): string {
  const n = data.features?.length ?? 0;
  if (n === 0) return "0";
  // Prefer object identity via WeakMap-backed counter when same FC is reused
  let id = fcIdentity.get(data);
  if (!id) {
    id = `fc-${++fcIdentitySeq}`;
    fcIdentity.set(data, id);
  }
  return `${id}:${n}`;
}

const fcIdentity = new WeakMap<object, string>();
let fcIdentitySeq = 0;

const EMPTY_FC: FeatureCollection = { type: "FeatureCollection", features: [] };

function highlightSubset(
  data: FeatureCollection,
  indices?: number[],
): FeatureCollection {
  if (!indices?.length) {
    return EMPTY_FC;
  }
  const set = new Set(indices);
  const features: Feature[] = [];
  data.features.forEach((f, i) => {
    if (!set.has(i)) return;
    features.push({
      ...f,
      id: typeof f.id === "number" || typeof f.id === "string" ? f.id : i,
      properties: { ...(f.properties || {}), __i: i },
    });
  });
  return { type: "FeatureCollection", features };
}

function pointLngLatFromFeature(
  f: Feature | undefined | null,
): { lat: number; lng: number } | null {
  const g = f?.geometry;
  if (!g) return null;
  if (g.type === "Point" && Array.isArray(g.coordinates) && g.coordinates.length >= 2) {
    const lng = Number(g.coordinates[0]);
    const lat = Number(g.coordinates[1]);
    if (Number.isFinite(lat) && Number.isFinite(lng)) return { lat, lng };
  }
  if (
    g.type === "MultiPoint" &&
    Array.isArray(g.coordinates) &&
    Array.isArray(g.coordinates[0]) &&
    g.coordinates[0].length >= 2
  ) {
    const lng = Number(g.coordinates[0][0]);
    const lat = Number(g.coordinates[0][1]);
    if (Number.isFinite(lat) && Number.isFinite(lng)) return { lat, lng };
  }
  return null;
}

/**
 * Exactly one highlighted / focus point → Google Maps button.
 * Non-point highlights hide the control.
 */
function singleHighlightedMapPoint(
  overlays: MapOverlay[],
): { lat: number; lng: number } | null {
  const pts: { lat: number; lng: number }[] = [];
  for (const ov of overlays) {
    if (ov.visible === false) continue;
    const idxs = ov.highlightIndices;
    if (idxs?.length) {
      for (const i of idxs) {
        const p = pointLngLatFromFeature(ov.data?.features?.[i]);
        if (!p) return null;
        pts.push(p);
      }
      continue;
    }
    // Dataset AI row focus pin (no highlightIndices).
    if (ov.id === "__clean_ai_row_focus") {
      const feats = ov.data?.features || [];
      if (feats.length !== 1) continue;
      const p = pointLngLatFromFeature(feats[0]);
      if (!p) return null;
      pts.push(p);
    }
  }
  return pts.length === 1 ? pts[0]! : null;
}

/** Paint highlight immediately (no React round-trip). */
const VIEWPORT_CLICK_HL = "viewport-click-hl";
const viewportSelectionPending = new WeakMap<
  maplibregl.Map,
  { type: string; coordinates?: unknown } | null
>();
const viewportSelectionWaiting = new WeakSet<maplibregl.Map>();

/** Light-blue wash for the polygon under a click on a large tile layer. */
function paintViewportSelection(
  map: maplibregl.Map,
  geometry: { type: string; coordinates?: unknown } | null,
) {
  // addSource throws "Style is not done loading" if a tab switch clears the
  // highlight before the basemap style arrives. A clear with no source yet
  // has nothing to remove.
  if (!map.isStyleLoaded()) {
    viewportSelectionPending.set(map, geometry);
    if (!geometry && !viewportSelectionWaiting.has(map)) {
      viewportSelectionPending.delete(map);
      return;
    }
    if (viewportSelectionWaiting.has(map)) return;
    viewportSelectionWaiting.add(map);
    map.once("idle", () => {
      viewportSelectionWaiting.delete(map);
      const next = viewportSelectionPending.get(map) ?? null;
      viewportSelectionPending.delete(map);
      if (!map.isStyleLoaded()) {
        if (next) paintViewportSelection(map, next);
        return;
      }
      paintViewportSelection(map, next);
    });
    return;
  }
  const data: FeatureCollection = {
    type: "FeatureCollection",
    features: geometry
      ? [{ type: "Feature", properties: {}, geometry: geometry as Geometry }]
      : [],
  };
  const existing = map.getSource(VIEWPORT_CLICK_HL) as maplibregl.GeoJSONSource | undefined;
  if (!existing) {
    if (!geometry) return;
    map.addSource(VIEWPORT_CLICK_HL, { type: "geojson", data });
    map.addLayer({
      id: `${VIEWPORT_CLICK_HL}-fill`,
      type: "fill",
      source: VIEWPORT_CLICK_HL,
      paint: {
        "fill-color": SELECTION.polygonFill,
        "fill-opacity": 0.55,
      },
    });
    map.addLayer({
      id: `${VIEWPORT_CLICK_HL}-line`,
      type: "line",
      source: VIEWPORT_CLICK_HL,
      paint: {
        "line-color": SELECTION.polygonStroke,
        "line-width": SELECTION.polygonLineWidth,
      },
    });
    map.addLayer({
      id: `${VIEWPORT_CLICK_HL}-circle`,
      type: "circle",
      source: VIEWPORT_CLICK_HL,
      filter: [
        "match",
        ["geometry-type"],
        ["Point", "MultiPoint"],
        true,
        false,
      ],
      paint: {
        "circle-color": SELECTION.pointFill,
        "circle-radius": SELECTION.pointRadius,
        "circle-stroke-width": SELECTION.pointStrokeWidth,
        "circle-stroke-color": SELECTION.pointStroke,
      },
    });
    return;
  }
  existing.setData(data);
  if (!map.getLayer(`${VIEWPORT_CLICK_HL}-circle`)) {
    map.addLayer({
      id: `${VIEWPORT_CLICK_HL}-circle`,
      type: "circle",
      source: VIEWPORT_CLICK_HL,
      filter: [
        "match",
        ["geometry-type"],
        ["Point", "MultiPoint"],
        true,
        false,
      ],
      paint: {
        "circle-color": SELECTION.pointFill,
        "circle-radius": SELECTION.pointRadius,
        "circle-stroke-width": SELECTION.pointStrokeWidth,
        "circle-stroke-color": SELECTION.pointStroke,
      },
    });
  }
  for (const lid of [
    `${VIEWPORT_CLICK_HL}-fill`,
    `${VIEWPORT_CLICK_HL}-line`,
    `${VIEWPORT_CLICK_HL}-circle`,
  ]) {
    if (map.getLayer(lid)) map.moveLayer(lid);
  }
}

function applyOverlayHighlightNow(
  map: maplibregl.Map,
  ovId: string,
  data: FeatureCollection | undefined,
  indices: number[] | undefined,
) {
  const hasHl = Boolean(indices?.length && data);
  const hlSrc = map.getSource(`${ovId}-hl`) as maplibregl.GeoJSONSource | undefined;
  hlSrc?.setData(hasHl ? highlightSubset(data!, indices) : EMPTY_FC);
  const vis = hasHl ? "visible" : "none";
  for (const lid of [
    `${ovId}-hl-fill`,
    `${ovId}-hl-line-outer`,
    `${ovId}-hl-line`,
    `${ovId}-hl-circle-halo`,
    `${ovId}-hl-circle`,
  ]) {
    if (map.getLayer(lid)) map.setLayoutProperty(lid, "visibility", vis);
  }
}

function fallbackPaint(color: string) {
  return {
    fill: {
      "fill-color": color,
      "fill-opacity": 0.35,
    } as Record<string, unknown>,
    line: {
      "line-color": color,
      "line-width": 1.5,
    } as Record<string, unknown>,
    circle: {
      "circle-radius": 5,
      "circle-color": color,
      "circle-stroke-width": 1,
      "circle-stroke-color": "#fff",
    } as Record<string, unknown>,
  };
}

function applyPaintProps(
  map: maplibregl.Map,
  layerId: string,
  paint: Record<string, unknown> | undefined,
) {
  if (!paint || !map.getLayer(layerId)) return;
  for (const [key, value] of Object.entries(paint)) {
    const next = Array.isArray(value) ? [...value] : value;
    try {
      map.setPaintProperty(layerId, key, next);
    } catch {
      try {
        map.setPaintProperty(layerId, key, undefined as never);
        map.setPaintProperty(layerId, key, next);
      } catch {
        /* ignore unsupported */
      }
    }
  }
}

/** GeoJSON overlays can wait until a closer zoom, and can drop out past a max zoom. */
function overlayZoomSpec(ov: MapOverlay): { minzoom?: number; maxzoom?: number } {
  const spec: { minzoom?: number; maxzoom?: number } = {};
  if (ov.vectorMinZoom != null) spec.minzoom = ov.vectorMinZoom;
  const ceil = ov.vectorMaxZoom ?? ov.coarseMaxZoom;
  if (ceil != null) spec.maxzoom = ceil;
  return spec;
}

function applyOverlayZoomRange(map: maplibregl.Map, ov: MapOverlay) {
  const ceil = ov.vectorMaxZoom ?? ov.coarseMaxZoom;
  const floor = ov.vectorMinZoom ?? 0;
  const top = ceil ?? 24;
  for (const layer of map.getStyle()?.layers || []) {
    if (layer.id === ov.id || layer.id.startsWith(`${ov.id}-`)) {
      if (!map.getLayer(layer.id)) continue;
      try {
        map.setLayerZoomRange(layer.id, floor, top);
      } catch {
        /* A custom glow layer keeps its own range. */
      }
    }
  }
}

/** Soft halo under the feature. One blur for the whole shape, so overlaps stay smooth. */
function ensureGlowLayers(
  map: maplibregl.Map,
  id: string,
  source: string,
  glow: {
    fill?: unknown;
    silhouette?: {
      color: string;
      opacity: number;
      spread: number;
      blur: number;
      lines: boolean;
      points: boolean;
      pointRadius: number;
    };
  },
  opts?: { sourceLayer?: string; minzoom?: number; circle?: boolean },
) {
  const lineId = `${id}-glow-line`;
  const circleId = `${id}-glow-circle`;
  const silhouette = glow.silhouette;
  if (!silhouette) return;
  if (map.getLayer(circleId)) map.removeLayer(circleId);
  const current = map.getLayer(lineId) as { type?: string } | undefined;
  if (current && current.type !== "custom") map.removeLayer(lineId);
  const before = map.getLayer(`${id}-fill`)
    ? `${id}-fill`
    : map.getLayer(`${id}-line`)
      ? `${id}-line`
      : map.getLayer(`${id}-circle`)
        ? `${id}-circle`
        : undefined;
  ensureSmoothGlow(map, lineId, source, {
    ...silhouette,
    lines: silhouette.lines,
    points: opts?.circle === false ? false : opts?.circle === true || silhouette.points,
  }, {
    sourceLayer: opts?.sourceLayer,
    minzoom: opts?.minzoom,
    beforeId: before,
  });
}

function overlayLayerIds(id: string): string[] {
  return [
    `${id}-raster`,
    `${id}-extent-fill`,
    `${id}-extent-line`,
    `${id}-near-glow-line`,
    `${id}-near-fill`,
    `${id}-near-line`,
    `${id}-glow-line`,
    `${id}-fill`,
    fillPatternLayerId(id),
    `${id}-line`,
    `${id}-line-outer`,
    `${id}-glow-circle`,
    `${id}-circle`,
    `${id}-circle-hit`,
    pointIconLayerId(id),
    `${id}-symbol`,
    `${id}-label`,
    `${id}-hl-fill`,
    `${id}-hl-line-outer`,
    `${id}-hl-line`,
    `${id}-hl-circle-halo`,
    `${id}-hl-circle`,
  ];
}

/** Invisible hit target — at least this large, and a bit bigger than the drawn dot. */
const POINT_HIT_RADIUS_PX = 4;

function pointHitRadiusPx(style?: LayerStyleSpec | null): number {
  const r = style?.simple?.radius;
  const n = typeof r === "number" && Number.isFinite(r) && r > 0 ? r : 5;
  return Math.max(POINT_HIT_RADIUS_PX, n + 1);
}

function pointHitRadiusPaint(
  style?: LayerStyleSpec | null,
): number | maplibregl.ExpressionSpecification {
  const sized = pointSizeExpression(style, 1);
  return sized ? (sized as maplibregl.ExpressionSpecification) : pointHitRadiusPx(style);
}

/** Layout with the sort key left out when there is none: MapLibre rejects an undefined one. */
function lineSortLayout(
  style?: LayerStyleSpec | null,
): { "line-sort-key"?: maplibregl.ExpressionSpecification } {
  const key = lineSortKey(style);
  return key ? { "line-sort-key": key as maplibregl.ExpressionSpecification } : {};
}

function overlayClickEligible(ov: MapOverlay): boolean {
  if (ov.visible === false) return false;
  if (ov.id === "__match_review_radius") return false;
  const isReviewMarker = ov.id.startsWith("__match_review_");
  if (!ov.projectLayerId && !isReviewMarker) return false;
  return true;
}

/** Point layers keep a padded hitbox; polygons/lines use the exact pixel. */
function overlayIsPointHit(ov: MapOverlay): boolean {
  if (ov.kind === "markers") return true;
  const g = ov.style?.geometry;
  if (g === "circle") return true;
  if (g === "fill" || g === "line" || g === "boundary") return false;
  const t = ov.data?.features?.find((f) => f.geometry)?.geometry?.type;
  return t === "Point" || t === "MultiPoint";
}

/** Same order as enforceOverlayPaintOrder, topmost first. */
function overlaysTopFirst(overlays: MapOverlay[]): MapOverlay[] {
  const data = overlays.filter((o) => o.kind !== "markers");
  const markers = overlays.filter((o) => o.kind === "markers");
  return [...data, ...markers].reverse();
}

function ringBoxArea(coords: unknown): number {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const walk = (node: unknown) => {
    if (!Array.isArray(node) || node.length === 0) return;
    if (typeof node[0] === "number" && typeof node[1] === "number") {
      const x = node[0] as number;
      const y = node[1] as number;
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
      return;
    }
    for (const child of node) walk(child);
  };
  walk(coords);
  if (!Number.isFinite(minX) || maxX <= minX || maxY <= minY) return Infinity;
  return (maxX - minX) * (maxY - minY);
}

/** The feature drawn under the pointer. A large polygon must not hide a smaller one. */
function smallestDrawnHit(
  hits: maplibregl.MapGeoJSONFeature[],
): maplibregl.MapGeoJSONFeature {
  let best = hits[0]!;
  let bestArea = Infinity;
  for (const hit of hits) {
    const area = ringBoxArea(hit.geometry && "coordinates" in hit.geometry ? hit.geometry.coordinates : null);
    if (area < bestArea) {
      best = hit;
      bestArea = area;
    }
  }
  return best;
}

function nearestPointHit(
  map: maplibregl.Map,
  hits: maplibregl.MapGeoJSONFeature[],
  point: { x: number; y: number },
  maxDistPx: number,
): maplibregl.MapGeoJSONFeature | null {
  let chosen: maplibregl.MapGeoJSONFeature | null = null;
  let bestDist = Infinity;
  const maxSq = maxDistPx * maxDistPx;
  for (const hit of hits) {
    const g = hit.geometry;
    if (g?.type === "Point" && Array.isArray(g.coordinates)) {
      const projected = map.project(g.coordinates as [number, number]);
      const dx = projected.x - point.x;
      const dy = projected.y - point.y;
      const d = dx * dx + dy * dy;
      if (d <= maxSq && d < bestDist) {
        bestDist = d;
        chosen = hit;
      }
      continue;
    }
    if (!chosen) chosen = hit;
  }
  return chosen;
}

/**
 * Walk the paint stack top → bottom. Polygon/line layers hit only at the
 * exact pixel (gaps fall through). Point layers use a padded radius.
 */
function pickClickedOverlayFeature(
  map: maplibregl.Map,
  point: { x: number; y: number },
  overlays: MapOverlay[],
): maplibregl.MapGeoJSONFeature | null {
  for (const ov of overlaysTopFirst(overlays)) {
    if (!overlayClickEligible(ov)) continue;
    if (!overlayIsPointHit(ov)) {
      const squareLayers = [
        `${ov.id}-fill`,
        fillPatternLayerId(ov.id),
        `${ov.id}-line`,
      ].filter((id) => Boolean(map.getLayer(id)));
      const near = [`${ov.id}-near-fill`, `${ov.id}-near-line`].filter((id) =>
        Boolean(map.getLayer(id)),
      );
      // When parcel outlines are drawn, don't let a coarse square take the click.
      const layers = near.length ? near : squareLayers;
      if (!layers.length) continue;
      let hits: maplibregl.MapGeoJSONFeature[] = [];
      try {
        hits = map.queryRenderedFeatures(
          [
            [point.x - 4, point.y - 4],
            [point.x + 4, point.y + 4],
          ],
          { layers },
        );
      } catch {
        hits = [];
      }
      if (hits.length) return smallestDrawnHit(hits);
      continue;
    }
    const layers = [
      `${ov.id}-circle`,
      `${ov.id}-circle-hit`,
      pointIconLayerId(ov.id),
      `${ov.id}-symbol`,
      `${ov.id}-label`,
    ].filter((id) => Boolean(map.getLayer(id)));
    if (!layers.length) continue;
    // Sized dots are tested at their drawn size, so a click beside a small one misses it.
    const largest = largestPointRadius(ov.style);
    const pad = largest ? largest + 3 : pointHitRadiusPx(ov.style);
    const reach = largest ? 2 : pad;
    const hits = map.queryRenderedFeatures(
      [
        [point.x - reach, point.y - reach],
        [point.x + reach, point.y + reach],
      ],
      { layers },
    );
    if (!hits.length) continue;
    const chosen = nearestPointHit(map, hits, point, pad);
    if (chosen) return chosen;
  }
  return null;
}

function geometryIsPoint(type: string | undefined): boolean {
  return type === "Point" || type === "MultiPoint";
}

/** Raise overlay layers so array order is bottom→top; labels above every fill. */
function enforceOverlayPaintOrder(
  map: maplibregl.Map,
  overlays: { id: string; kind?: string }[],
) {
  const data = overlays.filter((o) => o.kind !== "markers");
  const markers = overlays.filter((o) => o.kind === "markers");
  const bands = [
    (id: string) => [`${id}-raster`],
    (id: string) => [
      `${id}-glow-line`,
      `${id}-extent-fill`,
      `${id}-fill`,
      `${id}-near-glow-line`,
      `${id}-near-fill`,
      fillPatternLayerId(id),
    ],
    (id: string) => [`${id}-extent-line`, `${id}-line`, `${id}-near-line`],
    (id: string) => [
      `${id}-glow-circle`,
      `${id}-circle`,
      `${id}-circle-hit`,
      pointIconLayerId(id),
    ],
    (id: string) => [
      `${id}-hl-fill`,
      `${id}-hl-line-outer`,
      `${id}-hl-line`,
      `${id}-hl-circle-halo`,
      `${id}-hl-circle`,
    ],
    (id: string) => [`${id}-symbol`, `${id}-label`],
  ];
  const raiseIds = (ids: string[]) => {
    for (const lid of ids) {
      if (!map.getLayer(lid)) continue;
      try {
        map.moveLayer(lid);
      } catch {
        /* layer may be mid-remove */
      }
    }
  };
  for (const band of bands) {
    for (const ov of data) raiseIds(band(ov.id));
  }
  for (const ov of markers) raiseIds(overlayLayerIds(ov.id));
  // The click highlight is added beside the fills. Keep it above them or a
  // parcel click looks like it did nothing.
  raiseIds([
    "viewport-click-hl-fill",
    "viewport-click-hl-line",
    "viewport-click-hl-circle",
  ]);
  raiseBasemapLabels(map);
}

const rasterSourceSig = new Map<string, string>();

export function applyRasterOverlay(
  map: maplibregl.Map,
  ov: MapOverlay,
  visible: boolean,
) {
  const tiles = ov.rasterTiles || [];
  if (!tiles.length) return;
  const existingSource = map.getSource(ov.id);
  if (
    map.getLayer(`${ov.id}-fill`) ||
    (existingSource && existingSource.type !== "raster")
  ) {
    removeOverlayLayers(map, ov.id);
  }
  const opacity =
    typeof ov.style?.opacityMultiplier === "number"
      ? ov.style.opacityMultiplier
      : 0.85;
  const resampling =
    ov.rasterResampling || (ov.rasterRender === "wide" ? "linear" : "nearest");
  const sig = `${tiles.join("|")}|${resampling}`;
  if (map.getSource(ov.id) && rasterSourceSig.get(ov.id) !== sig) {
    if (map.getLayer(`${ov.id}-raster`)) map.removeLayer(`${ov.id}-raster`);
    map.removeSource(ov.id);
    rasterSourceSig.delete(ov.id);
  }
  if (!map.getSource(ov.id)) {
    map.addSource(ov.id, {
      type: "raster",
      tiles,
      tileSize: 256,
      scheme: "xyz",
      maxzoom: 22,
    });
    map.addLayer({
      id: `${ov.id}-raster`,
      type: "raster",
      source: ov.id,
      ...overlayZoomSpec(ov),
      paint: {
        "raster-opacity": opacity,
        "raster-fade-duration": 700,
        "raster-resampling": resampling,
      },
      layout: { visibility: visible ? "visible" : "none" },
    });
    rasterSourceSig.set(ov.id, sig);
    applyOverlayZoomRange(map, ov);
    return;
  }
  if (map.getLayer(`${ov.id}-raster`)) {
    map.setLayoutProperty(
      `${ov.id}-raster`,
      "visibility",
      visible ? "visible" : "none",
    );
    map.setPaintProperty(`${ov.id}-raster`, "raster-opacity", opacity);
    map.setPaintProperty(`${ov.id}-raster`, "raster-fade-duration", 700);
    map.setPaintProperty(`${ov.id}-raster`, "raster-resampling", resampling);
  }
  applyOverlayZoomRange(map, ov);
}

function vectorPaintMode(ov: MapOverlay): "point" | "line" | "polygon" | "mixed" {
  if (ov.vectorGeometry) return ov.vectorGeometry;
  const g = ov.style?.geometry;
  if (g === "circle") return "point";
  if (g === "line") return "line";
  return "polygon";
}

function removeNearOverlay(map: maplibregl.Map, id: string) {
  for (const lid of [`${id}-near-glow-line`, `${id}-near-fill`, `${id}-near-line`]) {
    if (map.getLayer(lid)) map.removeLayer(lid);
  }
  if (map.getSource(`${id}-near`)) map.removeSource(`${id}-near`);
}

function focusTileUrls(tiles: string[]): string[] {
  return tiles.map((url) =>
    url.includes("focus=1")
      ? url
      : `${url}${url.includes("?") ? "&" : "?"}focus=1`,
  );
}

function removeSquareSource(map: maplibregl.Map, id: string) {
  for (const lid of [
    `${id}-glow-line`,
    `${id}-fill`,
    `${id}-line`,
    `${id}-glow-circle`,
    `${id}-line-outer`,
    `${id}-circle`,
    `${id}-circle-hit`,
  ]) {
    if (map.getLayer(lid)) map.removeLayer(lid);
  }
  if (map.getSource(id)) map.removeSource(id);
}

type TilePaint = string | number | maplibregl.ExpressionSpecification;

function addNearOverlay(
  map: maplibregl.Map,
  ov: MapOverlay,
  tiles: string[],
  closeZoom: number,
  show: "visible" | "none",
  fill: TilePaint,
  fillOpacity: TilePaint,
  line: TilePaint,
  lineWidth: TilePaint,
  lineOpacity: TilePaint,
) {
  if (map.getSource(`${ov.id}-near`)) return;
  map.addSource(`${ov.id}-near`, {
    type: "vector",
    tiles,
    minzoom: closeZoom,
    maxzoom: 22,
  });
  map.addLayer({
    id: `${ov.id}-near-fill`,
    type: "fill",
    source: `${ov.id}-near`,
    "source-layer": "features",
    minzoom: closeZoom,
    paint: {
      "fill-color": fill,
      "fill-opacity": fillOpacity,
    } as maplibregl.FillLayerSpecification["paint"],
    layout: { visibility: show },
  });
  map.addLayer({
    id: `${ov.id}-near-line`,
    type: "line",
    source: `${ov.id}-near`,
    "source-layer": "features",
    minzoom: closeZoom,
    paint: {
      "line-color": line,
      "line-width": lineWidth,
      "line-opacity": lineOpacity,
    } as maplibregl.LineLayerSpecification["paint"],
    layout: { visibility: show, "line-join": "miter", "line-cap": "butt" },
  });
}

export function applyVectorOverlay(
  map: maplibregl.Map,
  ov: MapOverlay,
  visible: boolean,
  color: string,
  outlines: boolean,
  focusZoom: number | null,
) {
  const tiles = ov.vectorTiles || [];
  if (!tiles.length) return;
  const mode = vectorPaintMode(ov);
  const detailZoom = ov.tileMinZoom ?? 13;
  const styleMode = ov.style?.renderMode || ov.style?.mode;
  const classified = styleMode === "categorical" || styleMode === "graduated";
  // Squares through the last coarse zoom. The next zoom draws each feature.
  // Detailed starts that one zoom sooner than Fast. A classified style needs
  // the feature tiles, which carry the class attribute, from zoom 12.
  const closeZoom = classified
    ? Math.min(polygonFeatureZoom(true), 12)
    : polygonFeatureZoom(Boolean(ov.vectorDetail));
  // A layer that should stay hidden until its real shapes are useful skips the
  // square staircase. Those squares would draw, then vanish at the same zoom.
  const floor = ov.vectorMinZoom ?? null;
  const holdForDetail =
    mode === "polygon" && floor != null && floor >= closeZoom;
  const polygonTiers = mode === "polygon" && !holdForDetail;
  const minZoom = polygonTiers
    ? POLYGON_SQUARE_MIN_ZOOM
    : (ov.vectorMinZoom ?? VIEWPORT_OVERVIEW_MIN_ZOOM);
  // The source minimum is the first zoom that has squares. A higher minimum
  // leaves the map blank, because this MapLibre build does not draw a later
  // tile while the view is still below that zoom.
  const sourceMinZoom = polygonTiers ? POLYGON_SQUARE_MIN_ZOOM : minZoom;
  const layerMinZoom = polygonTiers ? 0 : minZoom;
  const sourceMax = polygonTiers ? closeZoom - 1 : 22;
  const existing = map.getSource(ov.id) as maplibregl.VectorTileSource | undefined;
  const modeMismatch =
    (mode !== "point" && map.getLayer(`${ov.id}-circle`) && mode !== "mixed") ||
    (existing &&
      (existing.minzoom !== sourceMinZoom ||
        (polygonTiers && existing.maxzoom !== sourceMax)));
  if ((existing && existing.type !== "vector") || modeMismatch) {
    removeOverlayLayers(map, ov.id);
  }
  let fill: TilePaint = ov.style?.simple?.fillColor || color;
  let fillOpacity: TilePaint = ov.style?.simple?.fillOpacity ?? 0.45;
  let line: TilePaint = ov.style?.simple?.strokeColor || color;
  let lineWidth: TilePaint = ov.style?.simple?.strokeWidth ?? 1.25;
  let lineOpacity: TilePaint = ov.style?.simple?.strokeOpacity ?? 0.95;
  let circleRadius: TilePaint = Math.max(ov.style?.simple?.radius ?? 4.5, mode === "point" ? 7 : 0);
  let circleStroke: TilePaint = mode === "point" ? "#ffffff" : line;
  let circleStrokeWidth: TilePaint = mode === "point" ? 1.5 : 1;
  if (ov.vectorAttributes && ov.style) {
    const styled = paintForLayerStyle(ov.style);
    const styledFill = styled.fill?.["fill-color"];
    const styledLine = styled.line?.["line-color"];
    const styledFillOpacity = styled.fill?.["fill-opacity"];
    const styledLineWidth = styled.line?.["line-width"];
    const styledLineOpacity = styled.line?.["line-opacity"];
    const styledRadius = styled.circle?.["circle-radius"];
    const styledCircleStroke = styled.circle?.["circle-stroke-color"];
    const styledCircleStrokeWidth = styled.circle?.["circle-stroke-width"];
    if (styledFill != null) fill = styledFill as TilePaint;
    if (styledLine != null) line = styledLine as TilePaint;
    if (styledFillOpacity != null) fillOpacity = styledFillOpacity as TilePaint;
    if (styledLineWidth != null) lineWidth = styledLineWidth as TilePaint;
    if (styledLineOpacity != null) lineOpacity = styledLineOpacity as TilePaint;
    if (styledRadius != null) circleRadius = styledRadius as TilePaint;
    if (styledCircleStroke != null) circleStroke = styledCircleStroke as TilePaint;
    if (styledCircleStrokeWidth != null) {
      circleStrokeWidth = styledCircleStrokeWidth as TilePaint;
    }
  }
  const show = visible ? "visible" : "none";
  const radius = circleRadius;
  const thinAtDistance =
    ov.vectorDetail && minZoom < detailZoom && typeof lineWidth === "number";
  const lineWidthPaint: TilePaint = thinAtDistance
    ? ([
        "interpolate",
        ["linear"],
        ["zoom"],
        minZoom,
        0.35,
        detailZoom,
        lineWidth,
      ] as maplibregl.ExpressionSpecification)
    : lineWidth;
  const radiusPaint: TilePaint = thinAtDistance && typeof radius === "number"
    ? ([
        "interpolate",
        ["linear"],
        ["zoom"],
        minZoom,
        0.6,
        detailZoom,
        radius,
      ] as maplibregl.ExpressionSpecification)
    : radius;
  const parcelFocus =
    polygonTiers &&
    outlines &&
    focusZoom != null &&
    focusZoom >= closeZoom;
  if (parcelFocus) {
    removeSquareSource(map, ov.id);
  }
  if (!map.getSource(ov.id) && !parcelFocus) {
    map.addSource(ov.id, {
      type: "vector",
      tiles,
      minzoom: sourceMinZoom,
      maxzoom: sourceMax,
    });
    // Overview tiles are polygons even for points and lines, so the fill is always on.
    map.addLayer({
      id: `${ov.id}-fill`,
      type: "fill",
      source: ov.id,
      "source-layer": "features",
      minzoom: layerMinZoom,
      paint: {
      "fill-color": fill,
      "fill-opacity": fillOpacity,
    } as maplibregl.FillLayerSpecification["paint"],
      layout: { visibility: show },
    });
    map.addLayer({
      id: `${ov.id}-line`,
      type: "line",
      source: ov.id,
      "source-layer": "features",
      minzoom: layerMinZoom,
      paint: {
        "line-color": line,
        "line-width": lineWidthPaint,
        "line-opacity": lineOpacity,
      } as maplibregl.LineLayerSpecification["paint"],
      layout: { visibility: show, "line-join": "miter", "line-cap": "butt" },
    });
    if (mode === "point" || mode === "mixed") {
      map.addLayer({
        id: `${ov.id}-circle`,
        type: "circle",
        source: ov.id,
        "source-layer": "features",
        minzoom: minZoom,
        filter: ["==", "$type", "Point"],
        paint: {
          "circle-color": fill,
          "circle-radius": radiusPaint,
          "circle-opacity": fillOpacity,
          "circle-stroke-color": circleStroke,
          "circle-stroke-width": circleStrokeWidth,
          "circle-stroke-opacity": lineOpacity,
        } as maplibregl.CircleLayerSpecification["paint"],
        layout: { visibility: show },
      });
    }
  } else if (map.getSource(ov.id)) {
    for (const lid of [
      `${ov.id}-glow-line`,
      `${ov.id}-fill`,
      `${ov.id}-line`,
      `${ov.id}-line-outer`,
      `${ov.id}-glow-circle`,
      `${ov.id}-circle`,
      `${ov.id}-near-glow-line`,
      `${ov.id}-near-fill`,
      `${ov.id}-near-line`,
    ]) {
      if (!map.getLayer(lid)) continue;
      map.setLayoutProperty(lid, "visibility", show);
    }
    if (polygonTiers) {
      if (map.getLayer(`${ov.id}-fill`)) {
        map.setLayerZoomRange(`${ov.id}-fill`, layerMinZoom, 24);
      }
      if (map.getLayer(`${ov.id}-line`)) {
        map.setLayerZoomRange(`${ov.id}-line`, layerMinZoom, 24);
      }
    }
    if (map.getLayer(`${ov.id}-fill`)) {
      map.setPaintProperty(`${ov.id}-fill`, "fill-color", fill);
      map.setPaintProperty(`${ov.id}-fill`, "fill-opacity", fillOpacity);
    }
    if (map.getLayer(`${ov.id}-line`)) {
      map.setPaintProperty(`${ov.id}-line`, "line-color", line);
      map.setPaintProperty(`${ov.id}-line`, "line-width", lineWidth);
      map.setPaintProperty(`${ov.id}-line`, "line-opacity", lineOpacity);
    }
    if (map.getLayer(`${ov.id}-near-fill`)) {
      map.setPaintProperty(`${ov.id}-near-fill`, "fill-color", fill);
      map.setPaintProperty(`${ov.id}-near-fill`, "fill-opacity", fillOpacity);
    }
    if (map.getLayer(`${ov.id}-near-line`)) {
      map.setPaintProperty(`${ov.id}-near-line`, "line-color", line);
      map.setPaintProperty(`${ov.id}-near-line`, "line-width", lineWidth);
      map.setPaintProperty(`${ov.id}-near-line`, "line-opacity", lineOpacity);
    }
    if (map.getLayer(`${ov.id}-circle`)) {
      map.setPaintProperty(`${ov.id}-circle`, "circle-color", fill);
      map.setPaintProperty(`${ov.id}-circle`, "circle-radius", radiusPaint);
      map.setPaintProperty(`${ov.id}-circle`, "circle-opacity", fillOpacity);
      map.setPaintProperty(`${ov.id}-circle`, "circle-stroke-color", circleStroke);
      map.setPaintProperty(`${ov.id}-circle`, "circle-stroke-width", circleStrokeWidth);
    }
  }
  const glow = glowPaint(
    (ov.style || {
      mode: "simple",
      geometry: mode === "point" ? "circle" : mode === "line" ? "line" : "fill",
      simple: {
        fillColor: fill,
        fillOpacity,
        strokeColor: line,
        strokeWidth: lineWidth,
        strokeOpacity: lineOpacity,
      },
    }) as LayerStyleSpec,
  );
  if (map.getSource(ov.id)) {
    ensureGlowLayers(map, ov.id, ov.id, glow, {
      sourceLayer: "features",
      minzoom: layerMinZoom,
      circle: mode === "point" || mode === "mixed",
    });
  }
  if (parcelFocus) {
    removeSquareSource(map, ov.id);
    const near = map.getSource(`${ov.id}-near`) as
      | (maplibregl.VectorTileSource & { _focusZoom?: number })
      | undefined;
    if (near && near._focusZoom !== focusZoom) {
      removeNearOverlay(map, ov.id);
    }
    addNearOverlay(
      map,
      ov,
      focusTileUrls(tiles),
      0,
      show,
      fill,
      fillOpacity,
      line,
      lineWidth,
      lineOpacity,
    );
    const placed = map.getSource(`${ov.id}-near`) as
      | { _focusZoom?: number }
      | undefined;
    if (placed) placed._focusZoom = focusZoom ?? undefined;
    for (const lid of [`${ov.id}-near-fill`, `${ov.id}-near-line`]) {
      if (map.getLayer(lid)) map.setLayoutProperty(lid, "visibility", show);
    }
    if (map.getLayer(`${ov.id}-near-fill`)) {
      map.setPaintProperty(`${ov.id}-near-fill`, "fill-color", fill);
      map.setPaintProperty(`${ov.id}-near-fill`, "fill-opacity", fillOpacity);
    }
    if (map.getLayer(`${ov.id}-near-line`)) {
      map.setPaintProperty(`${ov.id}-near-line`, "line-color", line);
      map.setPaintProperty(`${ov.id}-near-line`, "line-width", lineWidth);
      map.setPaintProperty(`${ov.id}-near-line`, "line-opacity", lineOpacity);
    }
    if (map.getSource(`${ov.id}-near`)) {
      ensureGlowLayers(map, `${ov.id}-near`, `${ov.id}-near`, glow, {
        sourceLayer: "features",
        circle: false,
      });
    }
  } else if (polygonTiers) {
    removeNearOverlay(map, ov.id);
  }
  for (const lid of [
    `${ov.id}-glow-line`,
    `${ov.id}-glow-circle`,
    `${ov.id}-near-glow-line`,
  ]) {
    if (map.getLayer(lid)) map.setLayoutProperty(lid, "visibility", show);
  }
  for (const lid of [`${ov.id}-extent-fill`, `${ov.id}-extent-line`]) {
    if (map.getLayer(lid)) map.setLayoutProperty(lid, "visibility", "none");
  }
  const rangeFloor = floor != null ? floor : layerMinZoom;
  const rangeCeil = ov.vectorMaxZoom != null ? ov.vectorMaxZoom : 24;
  for (const layer of map.getStyle()?.layers || []) {
    if (layer.id === ov.id || layer.id.startsWith(`${ov.id}-`)) {
      if (!map.getLayer(layer.id)) continue;
      try {
        map.setLayerZoomRange(layer.id, rangeFloor, rangeCeil);
      } catch {
        /* A custom glow layer keeps its own range. */
      }
    }
  }
}

function applyMarkerOverlay(
  map: maplibregl.Map,
  ov: MapOverlay,
  visible: boolean,
  styleSigRef: { current: Map<string, string> },
  dataSigRef: { current: Map<string, string> },
) {
  const style: LayerMarkerStyle = ov.markerStyle || {
    icon: "pin",
    color: ov.color || "#dc2626",
    size: 28,
    outlineColor: "#ffffff",
    outlineWidth: 2,
    labelBubble: true,
    labelBubbleColor: "#ffffff",
    labelHaloWidth: 1.5,
  };
  const iconId = ensureMapMarkerImage(map, style);
  const hasLabel = Boolean(style.labelField);
  const useBubble = hasLabel && style.labelBubble !== false;
  const bubbleColor = style.labelBubbleColor || "#ffffff";
  const haloWidth = style.labelHaloWidth ?? 1.5;
  const textOffset: [number, number] = [
    0,
    style.icon === "pin" ? 0.55 : 1.25,
  ];
  const styleSig = `mk:${iconId}:${style.labelField || ""}:${style.labelColor || ""}:${useBubble}:${bubbleColor}:${haloWidth}`;
  const dataSig = dataIdentity(ov.data);
  const hasSource = Boolean(map.getSource(ov.id));
  const prevStyle = styleSigRef.current.get(ov.id);
  const prevData = dataSigRef.current.get(ov.id);
  const textExpr = hasLabel
    ? (["coalesce", ["get", "__markerLabel"], ""] as maplibregl.ExpressionSpecification)
    : "";

  if (!hasSource) {
    map.addSource(ov.id, {
      type: "geojson",
      data: withFeatureIndex(ov.data),
      promoteId: "__i",
    });
    map.addLayer({
      id: `${ov.id}-symbol`,
      type: "symbol",
      source: ov.id,
      layout: {
        "icon-image": iconId,
        "icon-size": 1,
        "icon-anchor": style.icon === "pin" ? "bottom" : "center",
        "icon-allow-overlap": true,
        "icon-ignore-placement": true,
        // Text lives on the bubble layer when enabled.
        "text-field": useBubble ? "" : textExpr,
        "text-size": 10,
        "text-offset": textOffset,
        "text-anchor": "top",
        "text-optional": true,
        "text-allow-overlap": false,
      },
      paint: {
        "text-color": style.labelColor || "#18181b",
        "text-halo-color": "#ffffff",
        "text-halo-width": haloWidth,
      },
    });
  } else {
    if (prevData !== dataSig) {
      const src = map.getSource(ov.id) as maplibregl.GeoJSONSource;
      src.setData(withFeatureIndex(ov.data));
    }
    if (prevStyle !== styleSig && map.getLayer(`${ov.id}-symbol`)) {
      map.setLayoutProperty(`${ov.id}-symbol`, "icon-image", iconId);
      map.setLayoutProperty(
        `${ov.id}-symbol`,
        "icon-anchor",
        style.icon === "pin" ? "bottom" : "center",
      );
      map.setLayoutProperty(
        `${ov.id}-symbol`,
        "text-field",
        useBubble ? "" : textExpr,
      );
      map.setLayoutProperty(`${ov.id}-symbol`, "text-offset", textOffset);
      map.setPaintProperty(
        `${ov.id}-symbol`,
        "text-color",
        style.labelColor || "#18181b",
      );
      map.setPaintProperty(
        `${ov.id}-symbol`,
        "text-halo-width",
        haloWidth,
      );
    }
  }

  const labelId = `${ov.id}-label`;
  if (useBubble) {
    const bubbleId = ensureMarkerLabelBubbleImage(map, bubbleColor);
    if (!map.getLayer(labelId)) {
      map.addLayer({
        id: labelId,
        type: "symbol",
        source: ov.id,
        layout: {
          "icon-image": bubbleId,
          "icon-text-fit": "both",
          "icon-text-fit-padding": [1, 2, 1, 2],
          "icon-allow-overlap": true,
          "icon-ignore-placement": true,
          "icon-anchor": "top",
          "icon-offset": textOffset,
          "text-field": textExpr,
          "text-size": 10,
          "text-anchor": "top",
          "text-offset": textOffset,
          "text-allow-overlap": true,
          "text-ignore-placement": true,
        },
        paint: {
          "text-color": style.labelColor || "#18181b",
          "text-halo-color": bubbleColor,
          "text-halo-width": 0.5,
        },
      });
    } else if (prevStyle !== styleSig) {
      map.setLayoutProperty(labelId, "icon-image", bubbleId);
      map.setLayoutProperty(labelId, "text-field", textExpr);
      map.setLayoutProperty(labelId, "text-offset", textOffset);
      map.setLayoutProperty(labelId, "icon-offset", textOffset);
      map.setPaintProperty(
        labelId,
        "text-color",
        style.labelColor || "#18181b",
      );
      map.setPaintProperty(labelId, "text-halo-color", bubbleColor);
    }
  } else if (map.getLayer(labelId)) {
    map.removeLayer(labelId);
  }

  styleSigRef.current.set(ov.id, styleSig);
  dataSigRef.current.set(ov.id, dataSig);

  for (const lid of [`${ov.id}-symbol`, labelId]) {
    if (map.getLayer(lid)) {
      map.setLayoutProperty(
        lid,
        "visibility",
        visible && (lid === labelId ? useBubble : true) ? "visible" : "none",
      );
    }
  }
}

function highlightPointRadius(
  style?: LayerStyleSpec | null,
): number | maplibregl.ExpressionSpecification {
  const sized = pointSizeExpression(style);
  if (sized) return sized as maplibregl.ExpressionSpecification;
  const r = style?.simple?.radius;
  return typeof r === "number" && Number.isFinite(r) && r > 0
    ? r
    : SELECTION.pointRadius;
}

function ensureHighlightLayers(
  map: maplibregl.Map,
  ovId: string,
  style?: LayerStyleSpec | null,
) {
  const hlId = `${ovId}-hl`;
  if (!map.getSource(hlId)) return;
  const pointR = highlightPointRadius(style);

  if (!map.getLayer(`${ovId}-hl-fill`)) {
    map.addLayer({
      id: `${ovId}-hl-fill`,
      type: "fill",
      source: hlId,
      filter: ["==", "$type", "Polygon"],
      paint: {
        "fill-color": SELECTION.polygonFill,
        "fill-opacity": SELECTION.polygonFillOpacity,
      },
    });
  }
  if (!map.getLayer(`${ovId}-hl-line-outer`)) {
    map.addLayer({
      id: `${ovId}-hl-line-outer`,
      type: "line",
      source: hlId,
      layout: {
        "line-join": "round",
        "line-cap": "round",
      },
      paint: {
        "line-color": SELECTION.polygonStrokeOuter,
        "line-width": SELECTION.polygonLineOuterWidth,
        "line-opacity": 1,
      },
    });
  }
  if (!map.getLayer(`${ovId}-hl-line`)) {
    map.addLayer({
      id: `${ovId}-hl-line`,
      type: "line",
      source: hlId,
      layout: {
        "line-join": "round",
        "line-cap": "round",
      },
      paint: {
        "line-color": SELECTION.polygonStroke,
        "line-width": SELECTION.polygonLineWidth,
        "line-opacity": 1,
      },
    });
  } else {
    // Keep high-contrast paint even if layer was created with older styles.
    applyPaintProps(map, `${ovId}-hl-line`, {
      "line-color": SELECTION.polygonStroke,
      "line-width": SELECTION.polygonLineWidth,
      "line-opacity": 1,
    });
    applyPaintProps(map, `${ovId}-hl-line-outer`, {
      "line-color": SELECTION.polygonStrokeOuter,
      "line-width": SELECTION.polygonLineOuterWidth,
      "line-opacity": 1,
    });
  }
  if (!map.getLayer(`${ovId}-hl-circle-halo`)) {
    map.addLayer({
      id: `${ovId}-hl-circle-halo`,
      type: "circle",
      source: hlId,
      filter: ["==", "$type", "Point"],
      paint: {
        "circle-radius": pointR,
        "circle-color": SELECTION.pointHalo,
        "circle-opacity": 0,
        "circle-stroke-width": 0,
      },
    });
  } else {
    applyPaintProps(map, `${ovId}-hl-circle-halo`, {
      "circle-radius": pointR,
      "circle-opacity": 0,
    });
  }
  if (!map.getLayer(`${ovId}-hl-circle`)) {
    map.addLayer({
      id: `${ovId}-hl-circle`,
      type: "circle",
      source: hlId,
      filter: ["==", "$type", "Point"],
      paint: {
        "circle-radius": pointR,
        "circle-color": SELECTION.pointFill,
        "circle-stroke-width": SELECTION.pointStrokeWidth,
        "circle-stroke-color": SELECTION.pointStroke,
      },
    });
  } else {
    applyPaintProps(map, `${ovId}-hl-circle`, {
      "circle-radius": pointR,
      "circle-color": SELECTION.pointFill,
      "circle-stroke-width": SELECTION.pointStrokeWidth,
      "circle-stroke-color": SELECTION.pointStroke,
    });
  }
  if (map.getLayer(`${ovId}-hl-fill`)) {
    applyPaintProps(map, `${ovId}-hl-fill`, {
      "fill-color": SELECTION.polygonFill,
      "fill-opacity": SELECTION.polygonFillOpacity,
    });
  }
}

function removeOverlayLayers(map: maplibregl.Map, id: string) {
  for (const lid of overlayLayerIds(id)) {
    if (map.getLayer(lid)) map.removeLayer(lid);
  }
  if (map.getSource(`${id}-hl`)) map.removeSource(`${id}-hl`);
  if (map.getSource(`${id}-extent`)) map.removeSource(`${id}-extent`);
  if (map.getSource(id)) map.removeSource(id);
  rasterSourceSig.delete(id);
  if (map.getSource(`${id}-near`)) map.removeSource(`${id}-near`);
}

function outlineTileCount(
  layers: readonly MapOverlay[],
  box: LngLatBounds | null,
  zoom: number,
): number {
  if (!box) return 0;
  let total = 0;
  for (const ov of layers) {
    if (zoom < polygonFeatureZoom(Boolean(ov.vectorDetail))) continue;
    total += tileCellsForBounds(box, zoom).length;
  }
  return total;
}

function LargeTileSuite({
  locked,
  zoom,
  tileCount,
  progress,
  squaresBusy,
  onLock,
  onExit,
  onStep,
}: {
  locked: { zoom: number } | null;
  zoom: number;
  tileCount: number;
  progress: { done: number; total: number; seconds: number | null } | null;
  squaresBusy: boolean;
  onLock: () => void;
  onExit: () => void;
  onStep: (dir: 1 | -1) => void;
}) {
  const pct = !progress
    ? 0
    : progress.total <= 0
      ? 100
      : Math.min(100, Math.round((100 * progress.done) / progress.total));
  const info =
    "pointer-events-none hidden h-6 min-w-0 shrink items-center gap-1.5 overflow-hidden rounded-full border border-zinc-200/90 bg-white/90 px-2 text-[11px] font-medium text-zinc-800 shadow-md backdrop-blur-sm @[13rem]:inline-flex";
  const actions =
    "pointer-events-auto inline-flex h-6 shrink-0 items-center gap-0.5 rounded-full border border-zinc-200/90 bg-white/90 p-0.5 text-[11px] font-medium text-zinc-700 shadow-md backdrop-blur-sm";
  const stepBtn =
    "inline-flex size-5 items-center justify-center rounded-full hover:bg-zinc-100 disabled:pointer-events-none disabled:opacity-40";
  const outlines = tileCount > 0;
  return (
    <div
      className="flex max-w-full flex-nowrap items-center justify-center gap-1.5"
      data-outline-suite=""
      data-outline-locked={locked ? "" : undefined}
    >
      <div className={info} aria-live="polite">
        <span className="tabular-nums">Zoom {zoom}</span>
        {locked && outlines ? (
          <>
            <span className="hidden tabular-nums @[24rem]:inline">{pct}%</span>
            <span className="hidden h-1 w-10 overflow-hidden rounded-full bg-zinc-200 @[40rem]:inline-block">
              <span
                className="block h-full rounded-full bg-zinc-800"
                style={{ width: `${pct}%` }}
              />
            </span>
          </>
        ) : locked ? (
          <span className="text-zinc-500">Squares</span>
        ) : (
          <span className="hidden text-zinc-500 @[40rem]:inline">
            {squaresBusy ? "Loading" : outlines ? `${tileCount} tiles` : "Squares"}
          </span>
        )}
      </div>
      <div className={actions}>
        {locked ? (
          <>
            <button
              type="button"
              className={stepBtn}
              title="One zoom out, same place"
              aria-label="One zoom out"
              disabled={zoom <= 0}
              onClick={() => onStep(-1)}
            >
              <Minus className="size-3" strokeWidth={1.75} />
            </button>
            <button
              type="button"
              className={stepBtn}
              title="One zoom in, same place"
              aria-label="One zoom in"
              disabled={zoom >= 18}
              onClick={() => onStep(1)}
            >
              <Plus className="size-3" strokeWidth={1.75} />
            </button>
            <button
              type="button"
              className="ml-0.5 inline-flex h-5 items-center rounded-full bg-zinc-800 px-2 text-[11px] font-medium text-white hover:bg-zinc-700"
              title="Leave this view and pan again"
              aria-label="Exit locked view"
              onClick={onExit}
            >
              Exit
            </button>
          </>
        ) : (
          <button
            type="button"
            className="inline-flex h-5 items-center gap-0.5 rounded-full px-1.5 hover:bg-zinc-100"
            title={
              outlines
                ? "Fix this view and draw the outlines for these tiles"
                : "Fix this view"
            }
            aria-label="Lock view"
            onClick={onLock}
          >
            <Lock className="size-3" strokeWidth={1.75} />
            Lock
          </button>
        )}
      </div>
    </div>
  );
}

export const WorkspaceMapView = memo(
  forwardRef<WorkspaceMapHandle, Props>(
  function WorkspaceMapView(
    {
      studyArea,
      suspended = false,
      studyAreaStyle = null,
      camera,
      overlays = [],
      basemap = "positron",
      onCameraChange,
      onFeatureClick,
      fitToken = 0,
      fitMode = "all",
      applyCameraToken = 0,
      showMapLabels = true,
      hideOutsideStudyArea = false,
      showStudyAreaBoundary = true,
      zoomOnFeatureClick = true,
      featureClickZoomNudge = 1.5,
      legendAvailable = false,
      legendVisible = true,
      onToggleLegend,
      basemapId,
      onBasemapChange,
      pointSizePreset = undefined,
      onPointSizeChange,
      cameraPaddingTop = 0,
      detailClearanceRem = 0,
      className = "",
      preferCarto = true,
      projectId,
      onVectorDetailLoading,
      onZoomLevelChange,
      onBackgroundClick,
    },
    ref,
  ) {
    const sizeHighlight = pointSizePreset === undefined ? 2 : pointSizePreset;
    const containerRef = useRef<HTMLDivElement>(null);
    const mapRef = useRef<maplibregl.Map | null>(null);
    const [basemapOpen, setBasemapOpen] = useState(false);
    const [pointSizeOpen, setPointSizeOpen] = useState(false);
    const [basemapPaintGen, setBasemapPaintGen] = useState(0);
    const [chromeMenuPos, setChromeMenuPos] = useState<{
      left: number;
      top?: number;
      bottom?: number;
    } | null>(null);
    const basemapBtnRef = useRef<HTMLButtonElement>(null);
    const pointSizeBtnRef = useRef<HTMLButtonElement>(null);
    const hasPointLayers = useMemo(
      () =>
        overlays.some(
          (ov) => ov.visible !== false && overlayLooksLikePoints(ov),
        ),
      [overlays],
    );
    useEffect(() => {
      if (hasPointLayers) return;
      const id = window.setTimeout(() => setPointSizeOpen(false), 0);
      return () => window.clearTimeout(id);
    }, [hasPointLayers]);
    const googleMapsPoint = useMemo(
      () => singleHighlightedMapPoint(overlays),
      [overlays],
    );
    const cameraPaddingTopRef = useLatestRef(cameraPaddingTop);
    const basemapRef = useLatestRef(basemap);
    const suspendedRef = useLatestRef(suspended);
    const showMapLabelsRef = useLatestRef(showMapLabels);
    const onCamRef = useLatestRef(onCameraChange);
    const onFeatureClickRef = useLatestRef(onFeatureClick);
    const onZoomLevelChangeRef = useLatestRef(onZoomLevelChange);
    const keepZoomSelectionRef = useRef(false);
    const keepZoomTimerRef = useRef(0);
    const onBackgroundClickRef = useLatestRef(onBackgroundClick);
    const overlaysRef = useLatestRef(overlays);
    const detailRefreshRef = useRef<() => void>(() => {});
    const detailSeqRef = useRef(0);
    const detailKey = overlays
      .filter((ov) => ov.sourceDetail && ov.projectLayerId)
      .map((ov) => ov.projectLayerId)
      .join("|");
    useEffect(() => {
      detailRefreshRef.current = () => {
        const map = mapRef.current;
        if (!map || !projectId) return;
        const token = ++detailSeqRef.current;
        const zoom = map.getZoom();
        const jobs: { overlayId: string; layerId: string }[] = [];
        for (const ov of overlaysRef.current) {
          if (!ov.sourceDetail || !ov.projectLayerId || ov.visible === false) continue;
          const src = map.getSource(ov.id) as maplibregl.GeoJSONSource | undefined;
          if (!src) continue;
          if (zoom < 12) {
            const overview = new URLSearchParams({ lod: "overview" });
            void fetch(
              `/api/projects/${projectId}/layers/${ov.projectLayerId}/geojson?${overview}`,
            )
              .then(async (res) => {
                if (!res.ok || token !== detailSeqRef.current) return null;
                return (await res.json()) as FeatureCollection;
              })
              .then((data) => {
                if (!data || data.type !== "FeatureCollection") return;
                if (!data.features?.length || token !== detailSeqRef.current) return;
                const live = mapRef.current?.getSource(ov.id) as
                  | maplibregl.GeoJSONSource
                  | undefined;
                if (live && typeof live.setData === "function") {
                  live.setData(withFeatureIndex(data));
                }
              })
              .catch(() => undefined);
            continue;
          }
          jobs.push({ overlayId: ov.id, layerId: ov.projectLayerId });
        }
        if (!jobs.length) {
          if (token === detailSeqRef.current) setDetailBusy(false);
          return;
        }
        setDetailBusy(true);
        const bounds = map.getBounds();
        let left = jobs.length;
        const finish = () => {
          left -= 1;
          if (left <= 0 && token === detailSeqRef.current) setDetailBusy(false);
        };
        for (const job of jobs) {
          const query = new URLSearchParams({
            lod: "view",
            west: String(bounds.getWest()),
            south: String(bounds.getSouth()),
            east: String(bounds.getEast()),
            north: String(bounds.getNorth()),
          });
          void fetch(
            `/api/projects/${projectId}/layers/${job.layerId}/geojson?${query}`,
          )
            .then(async (res) => {
              if (!res.ok || token !== detailSeqRef.current) return null;
              return (await res.json()) as FeatureCollection;
            })
            .then((data) => {
              if (!data || data.type !== "FeatureCollection") return;
              if (token !== detailSeqRef.current) return;
              const live = mapRef.current?.getSource(job.overlayId) as
                | maplibregl.GeoJSONSource
                | undefined;
              if (live) live.setData(withFeatureIndex(data));
            })
            .catch(() => undefined)
            .finally(finish);
        }
      };
    }, [projectId, overlaysRef]);
    useEffect(() => {
      const timer = window.setTimeout(() => detailRefreshRef.current(), 0);
      return () => window.clearTimeout(timer);
    }, [detailKey, projectId]);
    const zoomOnFeatureClickRef = useLatestRef(zoomOnFeatureClick);
    const featureClickZoomNudgeRef = useLatestRef(featureClickZoomNudge);
    const overlayIdsRef = useRef<Set<string>>(new Set());
    const fitModeRef = useLatestRef(fitMode);
    const studyAreaRef = useLatestRef(studyArea);
    const styleSigRef = useRef<Map<string, string>>(new Map());
    const dataSigRef = useRef<Map<string, string>>(new Map());
    const hlSigRef = useRef<Map<string, string>>(new Map());
    const showStudyAreaBoundaryRef = useLatestRef(showStudyAreaBoundary);
    const fittedOnce = useRef(false);
    const { measurementSystem } = useProjectFormat();
    const measurementRef = useLatestRef(measurementSystem);
    const suppressCam = useRef(false);
    const [creditsOpen, setCreditsOpen] = useState(false);
    const [scaleVisible, setScaleVisible] = useState(false);
    const [scaleLabel, setScaleLabel] = useState("—");
    const [scaleWidth, setScaleWidth] = useState(64);
    const [coverageLoading, setCoverageLoading] = useState(false);
    const [detailBusy, setDetailBusy] = useState(false);
    const outlineSuiteRef = useRef<HTMLDivElement>(null);
    const [outlineSuiteShift, setOutlineSuiteShift] = useState(0);
    const [outlineLock, setOutlineLock] = useState<{
      zoom: number;
      lng: number;
      lat: number;
    } | null>(null);
    const outlineLockRef = useRef(outlineLock);
    const [viewFrame, setViewFrame] = useState<{
      zoom: number;
      box: LngLatBounds | null;
    }>({ zoom: camera?.zoom ?? 5, box: null });
    const [outlineProgress, setOutlineProgress] = useState<{
      done: number;
      total: number;
      seconds: number | null;
    } | null>(null);

    useEffect(() => {
      if (!basemapOpen && !pointSizeOpen) return;
      const onDown = (e: PointerEvent) => {
        const t = e.target;
        if (!(t instanceof Element)) return;
        if (t.closest("[data-map-chrome-menu], [data-map-basemap-panel]")) {
          return;
        }
        if (basemapBtnRef.current?.contains(t)) return;
        if (pointSizeBtnRef.current?.contains(t)) return;
        setBasemapOpen(false);
        setPointSizeOpen(false);
        setChromeMenuPos(null);
      };
      const onKey = (e: KeyboardEvent) => {
        if (e.key !== "Escape") return;
        setBasemapOpen(false);
        setPointSizeOpen(false);
        setChromeMenuPos(null);
      };
      const id = window.setTimeout(() => {
        window.addEventListener("pointerdown", onDown, true);
        window.addEventListener("keydown", onKey);
      }, 0);
      return () => {
        window.clearTimeout(id);
        window.removeEventListener("pointerdown", onDown, true);
        window.removeEventListener("keydown", onKey);
      };
    }, [basemapOpen, pointSizeOpen]);

    const placeMarkRef = useRef<{
      lng: number;
      lat: number;
      zoom: number;
      geometry: { type: string; coordinates?: unknown } | null;
      frame: boolean;
    } | null>(null);
    const pinMarkerRef = useRef<maplibregl.Marker | null>(null);

    function paintPlaceMark(map: maplibregl.Map) {
      const mark = placeMarkRef.current;
      if (!mark || !map.isStyleLoaded()) return;
      const frame = mark.frame;
      mark.frame = false;
      const area =
        mark.geometry &&
        (mark.geometry.type === "Polygon" ||
          mark.geometry.type === "MultiPolygon" ||
          mark.geometry.type === "LineString" ||
          mark.geometry.type === "MultiLineString");
      if (area && mark.geometry) {
        pinMarkerRef.current?.remove();
        pinMarkerRef.current = null;
        const data = {
          type: "FeatureCollection" as const,
          features: [
            {
              type: "Feature" as const,
              properties: {},
              geometry: mark.geometry,
            },
          ],
        };
        const src = map.getSource("map-place-area") as
          | maplibregl.GeoJSONSource
          | undefined;
        if (src) src.setData(data as never);
        else {
          map.addSource("map-place-area", { type: "geojson", data: data as never });
          map.addLayer({
            id: "map-place-area-fill",
            type: "fill",
            source: "map-place-area",
            paint: { "fill-color": "#2563eb", "fill-opacity": 0.05 },
          });
          map.addLayer({
            id: "map-place-area-line",
            type: "line",
            source: "map-place-area",
            paint: {
              "line-color": "#2563eb",
              "line-width": 1.15,
              "line-dasharray": [1, 0.75],
            },
          });
        }
        const pinSrc = map.getSource("map-place-pin") as
          | maplibregl.GeoJSONSource
          | undefined;
        pinSrc?.setData({ type: "FeatureCollection", features: [] });
        const coords: number[][] = [];
        walkCoords(mark.geometry, coords);
        const b = boundsOf(coords);
        if (frame && b) {
          map.fitBounds(b, { padding: 48, duration: 700, maxZoom: 13 });
        }
        return;
      }
      if (map.getLayer("map-place-area-line")) {
        const src = map.getSource("map-place-area") as
          | maplibregl.GeoJSONSource
          | undefined;
        src?.setData({ type: "FeatureCollection", features: [] });
      }
      pinMarkerRef.current?.remove();
      const el = document.createElement("div");
      el.innerHTML =
        '<svg width="28" height="36" viewBox="0 0 28 36" aria-hidden="true"><path fill="#dc2626" stroke="#ffffff" stroke-width="1.5" d="M14 1.2C7.1 1.2 1.6 6.6 1.6 13.4 1.6 22.2 14 34.2 14 34.2S26.4 22.2 26.4 13.4C26.4 6.6 20.9 1.2 14 1.2z"/><circle cx="14" cy="13.2" r="4.2" fill="#ffffff"/></svg>';
      el.style.width = "28px";
      el.style.height = "36px";
      el.style.pointerEvents = "none";
      pinMarkerRef.current = new maplibregl.Marker({
        element: el,
        anchor: "bottom",
      })
        .setLngLat([mark.lng, mark.lat])
        .addTo(map);
      if (frame) {
        map.flyTo({
          center: [mark.lng, mark.lat],
          zoom: mark.zoom,
          essential: true,
        });
      }
    }

    function commitOutlineLock(
      next: { zoom: number; lng: number; lat: number } | null,
    ) {
      outlineLockRef.current = next;
      setOutlineLock(next);
    }

    function stepLockedZoom(dir: 1 | -1) {
      const map = mapRef.current;
      if (!map) return;
      const lock = outlineLockRef.current;
      if (!lock) {
        if (dir > 0) map.zoomIn();
        else map.zoomOut();
        return;
      }
      const zoom = Math.max(0, Math.min(18, lock.zoom + dir));
      if (zoom === lock.zoom) return;
      const center = map.getCenter();
      commitOutlineLock({ zoom, lng: center.lng, lat: center.lat });
      map.easeTo({
        center: [center.lng, center.lat],
        zoom,
        duration: 280,
      });
    }

    useImperativeHandle(ref, () => ({
      zoomIn: () => stepLockedZoom(1),
      zoomOut: () => stepLockedZoom(-1),
      showPlace: (place) => {
        const map = mapRef.current;
        if (!map) return;
        commitOutlineLock(null);
        placeMarkRef.current = {
          lng: place.lng,
          lat: place.lat,
          zoom: place.zoom ?? 14,
          geometry: place.geometry ?? null,
          frame: true,
        };
        if (map.isStyleLoaded()) paintPlaceMark(map);
        else map.once("idle", () => paintPlaceMark(map));
      },
      clearPlace: () => {
        placeMarkRef.current = null;
        pinMarkerRef.current?.remove();
        pinMarkerRef.current = null;
        const map = mapRef.current;
        const src = map?.getSource("map-place-area") as
          | maplibregl.GeoJSONSource
          | undefined;
        src?.setData({ type: "FeatureCollection", features: [] });
      },
      highlightFeature: (geometry) => {
        const map = mapRef.current;
        if (!map) return;
        paintViewportSelection(map, geometry);
      },
      fitBounds: (bounds, opts) => {
        const finish = () => opts?.onFitted?.();
        const map = mapRef.current;
        if (!map) {
          finish();
          return;
        }
        const [west, south, east, north] = bounds;
        if (![west, south, east, north].every(Number.isFinite)) {
          finish();
          return;
        }
        if (east <= west || north <= south) {
          finish();
          return;
        }
        const lock = opts?.lock === true;
        const minZoom = opts?.minZoom ?? 0;
        if (!lock && !opts?.keepHighlight && minZoom <= 0) {
          commitOutlineLock(null);
          suppressCam.current = true;
          map.fitBounds(
            [
              [west, south],
              [east, north],
            ],
            { padding: 56, duration: 650, maxZoom: 17 },
          );
          window.setTimeout(() => {
            suppressCam.current = false;
            refreshScale(map);
            finish();
          }, 700);
          return;
        }
        if (!lock) commitOutlineLock(null);
        const fitted = map.cameraForBounds(
          [
            [west, south],
            [east, north],
          ],
          { padding: { top: 88, right: 56, bottom: 48, left: 48 }, maxZoom: 17 },
        );
        const fittedZoom = fitted?.zoom ?? Math.max(minZoom, map.getZoom());
        const zoom = lock
          ? Math.max(minZoom, Math.min(17, Math.round(fittedZoom)))
          : Math.max(minZoom, Math.min(17, fittedZoom));
        const rawCenter = fitted?.center ?? [ (west + east) / 2, (south + north) / 2 ];
        const center = maplibregl.LngLat.convert(rawCenter);
        if (opts?.keepHighlight) {
          keepZoomSelectionRef.current = true;
          window.clearTimeout(keepZoomTimerRef.current);
          // The locate zoom may already be the current zoom, so zoomend never
          // fires and the flag would swallow the next zoom the user makes.
          keepZoomTimerRef.current = window.setTimeout(() => {
            keepZoomSelectionRef.current = false;
          }, 1800);
        }
        if (lock) {
          commitOutlineLock({
            zoom,
            lng: center.lng,
            lat: center.lat,
          });
        }
        suppressCam.current = true;
        map.easeTo({
          center,
          zoom,
          duration: 650,
        });
        window.setTimeout(() => {
          suppressCam.current = false;
          refreshScale(map);
          finish();
        }, 700);
      },
    }));

    function refreshScale(map: maplibregl.Map) {
      try {
        const container = map.getContainer();
        const w = container.clientWidth;
        const h = container.clientHeight;
        if (w < 8 || h < 8) return;
        const maxW = Math.min(96, Math.max(48, Math.round(w * 0.22)));
        const y = h / 2;
        const x = Math.max(0, (w - maxW) / 2);
        const span = map
          .unproject([x, y])
          .distanceTo(map.unproject([x + maxW, y]));
        if (!Number.isFinite(span) || span <= 0) return;
        const scale = scaleBarForSpan(maxW, span, measurementRef.current);
        setScaleLabel(scale.label);
        setScaleWidth(scale.widthPx);
      } catch {
        /* ignore */
      }
    }

    useEffect(() => {
      const map = mapRef.current;
      if (!map) return;
      refreshScale(map);
    }, [measurementSystem]);

    useEffect(() => {
      if (!containerRef.current || mapRef.current) return;
      const el = containerRef.current;
      const map = new maplibregl.Map({
        container: el,
        style: basemapStyleForMap(basemap, showMapLabels, { preferCarto }),
        center: camera?.center ?? [-119.5, 37.5],
        zoom: camera?.zoom ?? 5.5,
        attributionControl: false,
        dragRotate: false,
        pitchWithRotate: false,
        // Own resize so the canvas never CSS-stretches mid-drag (cartographic).
        trackResize: false,
        canvasContextAttributes: { preserveDrawingBuffer: true },
        transformRequest: mapLibreTransformRequest,
      });
      quietDroppedTileFetches(map);
      map.touchZoomRotate.disableRotation();
      map.on("move", () => refreshScale(map));
      const mapWithPrefetch = map as maplibregl.Map & {
        setPrefetchZoomDelta?: (delta: number) => void;
      };
      if (typeof mapWithPrefetch.setPrefetchZoomDelta === "function") {
        // Only the tiles for this zoom. Parent tiles are a different snap and
        // were showing up next to the current ones.
        mapWithPrefetch.setPrefetchZoomDelta(0);
      }
      const canvas = map.getCanvas();
      let rmbPan: { x: number; y: number } | null = null;
      let rmbMoved = false;
      const onRmbDown = (ev: MouseEvent) => {
        if (outlineLockRef.current) return;
        if (ev.button !== 2) return;
        rmbMoved = false;
        rmbPan = { x: ev.clientX, y: ev.clientY };
      };
      const onRmbMove = (ev: MouseEvent) => {
        if (!rmbPan) return;
        const dx = ev.clientX - rmbPan.x;
        const dy = ev.clientY - rmbPan.y;
        if (!rmbMoved && dx * dx + dy * dy < 16) return;
        rmbMoved = true;
        rmbPan = { x: ev.clientX, y: ev.clientY };
        map.panBy([-dx, -dy], { animate: false });
      };
      const onRmbUp = () => {
        rmbPan = null;
      };
      const onRmbMenu = (ev: MouseEvent) => {
        ev.preventDefault();
      };
      canvas.addEventListener("mousedown", onRmbDown);
      window.addEventListener("mousemove", onRmbMove);
      window.addEventListener("mouseup", onRmbUp);
      canvas.addEventListener("contextmenu", onRmbMenu);
      map.on("contextmenu", (e) => {
        if (rmbMoved) return;
        map.fire("click", e);
      });
      map.on("moveend", () => {
        if (suppressCam.current) return;
        const c = map.getCenter();
        onCamRef.current?.({ center: [c.lng, c.lat], zoom: map.getZoom() });
        detailRefreshRef.current();
      });
      // A zoom from a point click keeps that feature's card. Every other zoom
      // drops the highlight so it does not stay on the squares. The keep
      // window stays up for its whole timer: the split resize and the locate
      // ease each fire zoomend, and the first one must not disarm the rest.
      let zoomKeepsSelection = false;
      let parcelClickAt = 0;
      let zoomBefore = map.getZoom();
      map.on("zoomstart", () => {
        zoomBefore = map.getZoom();
      });
      map.on("zoomend", () => {
        if (Math.abs(map.getZoom() - zoomBefore) < 0.05) return;
        if (
          zoomKeepsSelection ||
          keepZoomSelectionRef.current ||
          Date.now() - parcelClickAt < 1500
        ) {
          return;
        }
        paintViewportSelection(map, null);
        for (const ov of overlaysRef.current) {
          applyOverlayHighlightNow(map, ov.id, ov.data, []);
          hlSigRef.current.set(ov.id, "");
        }
        onZoomLevelChangeRef.current?.();
      });
      map.on("style.load", () => paintPlaceMark(map));
      map.on("load", () => {
        // One resize after layout settles — keep center/zoom (no re-fit)
        suppressCam.current = true;
        map.resize();
        refreshScale(map);
        paintPlaceMark(map);
        window.setTimeout(() => {
          suppressCam.current = false;
        }, 0);
      });
      map.on("click", (e) => {
        parcelClickAt = Date.now();
        const chosen = pickClickedOverlayFeature(
          map,
          e.point,
          overlaysRef.current,
        );
        if (!chosen) {
          const tileLayer = overlaysTopFirst(overlaysRef.current).find(
            (ov) =>
              ov.kind === "vector" &&
              ov.vectorGeometry === "polygon" &&
              ov.visible !== false &&
              ov.projectLayerId &&
              map.getZoom() >= polygonFeatureZoom(Boolean(ov.vectorDetail)),
          );
          if (tileLayer?.projectLayerId) {
            onFeatureClickRef.current?.({
              projectLayerId: tileLayer.projectLayerId,
              properties: {},
              lngLat: [e.lngLat.lng, e.lngLat.lat],
              zoom: map.getZoom(),
            });
            return;
          }
          paintViewportSelection(map, null);
          onBackgroundClickRef.current?.();
          return;
        }

        const lid = chosen.layer.id;
        const ov = overlaysRef.current.find((o) =>
          overlayLayerIds(o.id).includes(lid),
        );
        if (!ov) return;
        // Review radius is decoration only — never steal clicks.
        if (ov.id === "__match_review_radius") return;

        const props = (chosen.properties || {}) as Record<string, unknown>;
        const rawIdx = props.__i;
        const featureIndex =
          typeof rawIdx === "number"
            ? rawIdx
            : typeof rawIdx === "string" && rawIdx !== ""
              ? Number(rawIdx)
              : undefined;
        const idxOk =
          featureIndex !== undefined && Number.isFinite(featureIndex)
            ? (featureIndex as number)
            : undefined;
        const featureId =
          chosen.id != null && chosen.id !== ""
            ? String(chosen.id)
            : props.__feature_id != null
              ? String(props.__feature_id)
              : null;

        const isReviewMarker = ov.id.startsWith("__match_review_");
        if (ov.id === "__clean_ai_row_focus") {
          paintViewportSelection(map, null);
          onBackgroundClickRef.current?.();
          return;
        }
        if (!ov.projectLayerId && !isReviewMarker) return;

        const attributeKeys = Object.keys(props).filter(
          (key) => key !== "__feature_id" && !key.startsWith("__"),
        );
        const coarseSquare =
          !lid.includes("-near") &&
          (lid.endsWith("-fill") || lid.endsWith("-line")) &&
          map.getZoom() >= polygonFeatureZoom(Boolean(ov.vectorDetail)) &&
          attributeKeys.length === 0;
        if (coarseSquare && ov.projectLayerId) {
          onFeatureClickRef.current?.({
            projectLayerId: ov.projectLayerId,
            properties: {},
            lngLat: [e.lngLat.lng, e.lngLat.lat],
            zoom: map.getZoom(),
          });
          return;
        }

        // A large tile layer has no row index. Paint the clicked shape now,
        // even while neighboring tiles are still loading.
        const geomType = chosen.geometry?.type || "";
        const tilePiece =
          chosen.geometry &&
          (geomType === "Polygon" ||
            geomType === "MultiPolygon" ||
            geomType === "LineString" ||
            geomType === "MultiLineString")
            ? {
                type: geomType,
                coordinates: (chosen.geometry as { coordinates?: unknown }).coordinates,
              }
            : null;
        if (tilePiece) paintViewportSelection(map, tilePiece);
        else if (idxOk !== undefined) paintViewportSelection(map, null);

        // Paint highlight immediately (don't wait for React → overlay effect).
        if (idxOk !== undefined) {
          for (const other of overlaysRef.current) {
            if (other.id === ov.id) {
              applyOverlayHighlightNow(map, other.id, other.data, [idxOk]);
              hlSigRef.current.set(other.id, String(idxOk));
            } else {
              applyOverlayHighlightNow(map, other.id, other.data, []);
              hlSigRef.current.set(other.id, "");
            }
          }
        }
        if (
          zoomOnFeatureClickRef.current &&
          !outlineLockRef.current &&
          geometryIsPoint(chosen.geometry?.type)
        ) {
          const rawNudge = featureClickZoomNudgeRef.current;
          const preset =
            rawNudge === 0.5 ||
            rawNudge === 1 ||
            rawNudge === 1.5 ||
            rawNudge === 2.5 ||
            rawNudge === 4
              ? rawNudge
              : 1.5;
          const nextZoom = featureClickTargetZoom(preset);
          const cam = {
            center: [e.lngLat.lng, e.lngLat.lat] as [number, number],
            zoom: nextZoom,
          };
          // Medium-fast ease (Google Maps–like); highlight already painted above.
          zoomKeepsSelection = true;
          window.setTimeout(() => {
            zoomKeepsSelection = false;
          }, 800);
          suppressCam.current = true;
          map.easeTo({
            center: cam.center,
            zoom: cam.zoom,
            duration: 320,
            easing: (t) => 1 - Math.pow(1 - t, 2.5),
          });
          window.setTimeout(() => {
            suppressCam.current = false;
            refreshScale(map);
            onCamRef.current?.(cam);
          }, 340);
        }

        onFeatureClickRef.current?.({
          projectLayerId: ov.projectLayerId || ov.id,
          properties: props,
          lngLat: [e.lngLat.lng, e.lngLat.lat],
          featureIndex: idxOk,
          featureId,
          overlayId: ov.id,
          zoom: map.getZoom(),
          geometry: tilePiece,
        });
      });
      mapRef.current = map;

      /** Camera locked for the duration of a continuous resize (split drag). */
      let lockedDuringResize: {
        center: [number, number];
        zoom: number;
        bearing: number;
        pitch: number;
      } | null = null;
      let resizeRaf = 0;
      let resizeSettle = 0;
      let resizeGen = 0;
      /** Last painted canvas width — keep this while the column is 0% so WebGL is not wiped. */
      let lastGoodW = el.clientWidth;
      /** True while CSS grid-template-columns is interpolating. */
      let splitMotion = false;

      const endResizeVisual = (gen: number) => {
        if (gen !== resizeGen) return;
        lockedDuringResize = null;
        el.dataset.resizing = "0";
        suppressCam.current = false;
      };

      const lockCamera = () => {
        if (lockedDuringResize) return;
        const c = map.getCenter();
        lockedDuringResize = {
          center: [c.lng, c.lat],
          zoom: map.getZoom(),
          bearing: map.getBearing(),
          pitch: map.getPitch(),
        };
      };

      const paintResize = () => {
        if (!mapRef.current) return;
        suppressCam.current = true;
        map.resize();
        if (lockedDuringResize) {
          map.jumpTo({
            center: lockedDuringResize.center,
            zoom: lockedDuringResize.zoom,
            bearing: lockedDuringResize.bearing,
            pitch: lockedDuringResize.pitch,
          });
        }
        refreshScale(map);
      };

      const visibleColumnW = () =>
        el.parentElement?.getBoundingClientRect().width || 0;

      const applyPinWidth = (px: number) => {
        el.style.width = `${Math.max(1, Math.round(px))}px`;
        el.style.right = "auto";
      };

      const clearPinWidth = () => {
        el.style.width = "";
        el.style.right = "";
      };

      /** Destination map-column px from the grid's *target* template (not the interpolated width). */
      const parseSplitTargetPx = (grid: HTMLElement): number => {
        const spec = (grid.style.gridTemplateColumns || "").trim();
        const token = spec.split(/\s+/)[0] || "";
        const gw = grid.clientWidth;
        if (!token || token === "1fr") return gw;
        if (token.endsWith("%")) return (parseFloat(token) / 100) * gw;
        if (token.endsWith("px")) return parseFloat(token);
        return gw;
      };

      /**
       * CSS split: size the canvas to the destination (or last good width if
       * collapsing to 0%) once, then clip-reveal. Per-frame map.resize() and
       * the drag blur both flash a cleared WebGL buffer.
       */
      const pinForSplitMotion = () => {
        if (splitMotion) return;
        splitMotion = true;
        el.dataset.resizing = "0";
        if (resizeSettle) {
          window.clearTimeout(resizeSettle);
          resizeSettle = 0;
        }
        const vis = visibleColumnW();
        if (vis > 8) lastGoodW = vis;
        const grid = el.closest(
          "[data-workspace-split-motion]",
        ) as HTMLElement | null;
        const target = grid ? parseSplitTargetPx(grid) : 0;
        const pinW = target > 8 ? target : lastGoodW;
        if (pinW <= 8) return;
        const prev = el.getBoundingClientRect().width;
        applyPinWidth(pinW);
        if (Math.abs(prev - pinW) > 2) {
          lockCamera();
          paintResize();
        }
      };

      const unpinAfterSplitMotion = () => {
        if (!splitMotion) return;
        splitMotion = false;
        el.dataset.resizing = "0";
        const vis = visibleColumnW();
        if (vis > 8) {
          lastGoodW = vis;
          const pinnedW = el.getBoundingClientRect().width;
          clearPinWidth();
          if (Math.abs(pinnedW - vis) > 2) {
            lockCamera();
            paintResize();
          }
        } else if (lastGoodW > 8) {
          applyPinWidth(lastGoodW);
        } else {
          clearPinWidth();
        }
        const gen = ++resizeGen;
        endResizeVisual(gen);
      };

      /** Split-drag: blur stretched tiles. Not used for the CSS split animation. */
      const applyResizePreserveCamera = () => {
        if (visibleColumnW() < 8) return;
        el.dataset.resizing = "1";
        lockCamera();
        if (resizeRaf) cancelAnimationFrame(resizeRaf);
        resizeRaf = requestAnimationFrame(() => {
          resizeRaf = 0;
          paintResize();
          if (resizeSettle) window.clearTimeout(resizeSettle);
          const gen = ++resizeGen;
          resizeSettle = window.setTimeout(() => {
            resizeSettle = 0;
            map.once("idle", () => endResizeVisual(gen));
            window.setTimeout(() => endResizeVisual(gen), 180);
          }, 90);
        });
      };

      const ro = new ResizeObserver(() => {
        if (el.closest("[data-workspace-split-motion]")) {
          pinForSplitMotion();
          return;
        }
        if (splitMotion) {
          unpinAfterSplitMotion();
          return;
        }
        applyResizePreserveCamera();
      });
      ro.observe(el.parentElement || el);

      const mo = new MutationObserver(() => {
        if (el.closest("[data-workspace-split-motion]")) pinForSplitMotion();
        else unpinAfterSplitMotion();
      });
      mo.observe(document.documentElement, {
        subtree: true,
        attributes: true,
        attributeFilter: ["data-workspace-split-motion"],
      });

      if (visibleColumnW() < 8) {
        const grid = el.closest(".grid") as HTMLElement | null;
        const guess = Math.round(
          (grid?.clientWidth || window.innerWidth) * 0.35,
        );
        if (guess > 8) {
          lastGoodW = guess;
          applyPinWidth(guess);
        }
      }

      return () => {
        canvas.removeEventListener("mousedown", onRmbDown);
        window.removeEventListener("mousemove", onRmbMove);
        window.removeEventListener("mouseup", onRmbUp);
        canvas.removeEventListener("contextmenu", onRmbMenu);
        if (resizeRaf) cancelAnimationFrame(resizeRaf);
        if (resizeSettle) window.clearTimeout(resizeSettle);
        mo.disconnect();
        ro.disconnect();
        map.remove();
        mapRef.current = null;
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps -- mount once
    }, []);

    useEffect(() => {
      const map = mapRef.current;
      if (!map) return;
      if (suspended) {
        map.stop();
        setMapTilesPaused(map, true);
        return;
      }
      setMapTilesPaused(map, false);
      map.resize();
      map.triggerRepaint();
    }, [suspended, basemapPaintGen]);

    useEffect(() => {
      const map = mapRef.current;
      if (!map) return;
      const apply = () =>
        applyBasemap(map, basemap, showMapLabels, () => {
          overlayIdsRef.current = new Set();
          styleSigRef.current.clear();
          dataSigRef.current.clear();
          hlSigRef.current.clear();
          window.setTimeout(() => setBasemapPaintGen((n) => n + 1), 0);
        }, { preferCarto });
      if (map.isStyleLoaded()) apply();
      else map.once("load", apply);
    }, [basemap, showMapLabels, preferCarto]);

    useEffect(() => {
      const map = mapRef.current;
      if (!map) return;
      const apply = () => {
        const srcId = "study-area";
        if (!studyArea) {
          if (map.getLayer("study-area-glow-line")) map.removeLayer("study-area-glow-line");
          if (map.getLayer("study-area-fill")) map.removeLayer("study-area-fill");
          if (map.getLayer("study-area-line")) map.removeLayer("study-area-line");
          if (map.getSource(srcId)) map.removeSource(srcId);
          return;
        }
        const fc = toFeatureCollection(studyArea);
        if (!fc) return;
        const paints = paintForLayerStyle(
          studyAreaStyle || defaultLayerStyle("boundary"),
        );
        const fillPaint = (paints.fill || {
          "fill-color": "#7c6bc7",
          "fill-opacity": 0,
        }) as maplibregl.FillLayerSpecification["paint"];
        const linePaint = (paints.line || {
          "line-color": "#7c6bc7",
          "line-width": 1.5,
          "line-opacity": 0.9,
        }) as maplibregl.LineLayerSpecification["paint"];
        const existing = map.getSource(srcId) as maplibregl.GeoJSONSource | undefined;
        if (existing) {
          existing.setData(fc);
          applyPaintProps(map, "study-area-fill", fillPaint as Record<string, unknown>);
          applyPaintProps(map, "study-area-line", linePaint as Record<string, unknown>);
          ensureGlowLayers(map, "study-area", srcId, paints, { circle: false });
        } else {
          map.addSource(srcId, { type: "geojson", data: fc });
          map.addLayer({
            id: "study-area-fill",
            type: "fill",
            source: srcId,
            paint: fillPaint,
          });
          map.addLayer({
            id: "study-area-line",
            type: "line",
            source: srcId,
            paint: linePaint,
          });
          ensureGlowLayers(map, "study-area", srcId, paints, { circle: false });
        }
        const studyVis = !showStudyAreaBoundaryRef.current ? "none" : "visible";
        for (const lid of ["study-area-glow-line", "study-area-fill", "study-area-line"]) {
          if (map.getLayer(lid)) {
            map.setLayoutProperty(lid, "visibility", studyVis);
          }
        }
        if (!fittedOnce.current) {
          fittedOnce.current = true;
          try {
            const coords: number[][] = [];
            walkCoords(studyArea, coords);
            const b = boundsOf(coords);
            if (b) {
              suppressCam.current = true;
              map.fitBounds(b, { padding: 40, duration: 0, maxZoom: 11 });
              refreshScale(map);
              window.setTimeout(() => {
                suppressCam.current = false;
                const c = map.getCenter();
                onCamRef.current?.({ center: [c.lng, c.lat], zoom: map.getZoom() });
              }, 0);
            }
          } catch {
            /* ignore */
          }
        }
      };
      if (map.isStyleLoaded()) apply();
      else map.once("load", apply);
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [studyArea, studyAreaStyle, basemapPaintGen]);

    const largePolygons = overlays.filter(
      (ov) =>
        ov.visible !== false &&
        ov.kind === "vector" &&
        ov.vectorGeometry === "polygon" &&
        Boolean(ov.vectorTiles?.length),
    );
    const outlinesOn = outlineLock != null;
    const largePolygonsRef = useLatestRef(largePolygons);
    const largePolygonKey = largePolygons
      .map(
        (ov) =>
          `${ov.id}\t${ov.vectorTiles?.[0] || ""}\t${ov.vectorDetail ? 1 : 0}`,
      )
      .join("|");
    const overlayApplyKey = mapOverlayApplyKey(
      overlays,
      outlinesOn,
      outlineLock?.zoom ?? null,
    );
    useEffect(() => {
      const map = mapRef.current;
      if (!map) return;
      const apply = () => {
        if (!map.isStyleLoaded()) return;
        const nextIds = new Set(overlays.map((o) => o.id));
        for (const old of overlayIdsRef.current) {
          if (!nextIds.has(old)) {
            removeOverlayLayers(map, old);
            styleSigRef.current.delete(old);
            dataSigRef.current.delete(old);
            hlSigRef.current.delete(old);
          }
        }

        overlays.forEach((ov, i) => {
          const color = ov.color || OVERLAY_COLORS[i % OVERLAY_COLORS.length];
          const visible = ov.visible !== false;

          if (ov.kind === "markers") {
            applyMarkerOverlay(
              map,
              ov,
              visible,
              styleSigRef,
              dataSigRef,
            );
            return;
          }
          if (ov.kind === "raster") {
            applyRasterOverlay(map, ov, visible);
            return;
          }
          if (ov.kind === "vector") {
            const paintMode = ov.style?.renderMode || ov.style?.mode;
            const classifiedPaint =
              paintMode === "categorical" || paintMode === "graduated";
            applyVectorOverlay(
              map,
              ov,
              visible,
              color,
              outlinesOn,
              outlineLock?.zoom ?? (classifiedPaint ? map.getZoom() : null),
            );
            return;
          }

          const paints = ov.style
            ? (() => {
                const mode = ov.style.renderMode || ov.style.mode;
                const g = ov.style.graduated;
                if (
                  mode === "bivariate" &&
                  g?.field &&
                  g.field2 &&
                  ov.data?.features
                ) {
                  const sampleX: number[] = [];
                  const sampleY: number[] = [];
                  for (const f of ov.data.features) {
                    const px = Number(
                      (f.properties as Record<string, unknown> | null)?.[
                        g.field
                      ],
                    );
                    const py = Number(
                      (f.properties as Record<string, unknown> | null)?.[
                        g.field2
                      ],
                    );
                    if (Number.isFinite(px)) sampleX.push(px);
                    if (Number.isFinite(py)) sampleY.push(py);
                  }
                  return paintForLayerStyle(
                    ov.style,
                    sampleX,
                    sampleY,
                    ov.data.features,
                  );
                }
                if (g?.field && ov.data?.features) {
                  const sample: number[] = [];
                  for (const f of ov.data.features) {
                    const n = Number(
                      (f.properties as Record<string, unknown> | null)?.[
                        g.field
                      ],
                    );
                    if (Number.isFinite(n)) sample.push(n);
                  }
                  return paintForLayerStyle(
                    ov.style,
                    filterExcludedValues(sample, g.excludeValues),
                    undefined,
                    ov.data.features,
                  );
                }
                return paintForLayerStyle(
                  ov.style,
                  undefined,
                  undefined,
                  ov.data?.features,
                );
              })()
            : fallbackPaint(color);
          const styleSig = ov.style
            ? JSON.stringify(ov.style)
            : `color:${color}`;
          const dataSig = dataIdentity(ov.data);
          const hlSig = (ov.highlightIndices || []).join(",");
          const hasSource = Boolean(map.getSource(ov.id));
          const prevStyle = styleSigRef.current.get(ov.id);
          const prevData = dataSigRef.current.get(ov.id);
          const prevHl = hlSigRef.current.get(ov.id);

          if (!hasSource) {
            const indexed = withFeatureIndex(ov.data);
            map.addSource(ov.id, {
              type: "geojson",
              data: indexed,
              promoteId: "__i",
            });
            const zoomSpec = overlayZoomSpec(ov);
            map.addLayer({
              id: `${ov.id}-fill`,
              type: "fill",
              source: ov.id,
              filter: ["==", "$type", "Polygon"],
              ...zoomSpec,
              paint: (paints.fill ||
                {}) as maplibregl.FillLayerSpecification["paint"],
            });
            map.addLayer({
              id: `${ov.id}-line`,
              type: "line",
              source: ov.id,
              ...zoomSpec,
              layout: lineSortLayout(ov.style),
              paint: (paints.line ||
                {}) as maplibregl.LineLayerSpecification["paint"],
            });
            map.addLayer({
              id: `${ov.id}-circle`,
              type: "circle",
              source: ov.id,
              filter: ["==", "$type", "Point"],
              ...zoomSpec,
              layout: pointSortLayout(ov.style),
              paint: (paints.circle ||
                {}) as maplibregl.CircleLayerSpecification["paint"],
            });
            map.addLayer({
              id: `${ov.id}-circle-hit`,
              type: "circle",
              source: ov.id,
              filter: ["==", "$type", "Point"],
              ...zoomSpec,
              paint: {
                "circle-radius": pointHitRadiusPaint(ov.style),
                "circle-color": "#000000",
                "circle-opacity": 0,
                "circle-stroke-width": 0,
              },
            });
            ensureGlowLayers(map, ov.id, ov.id, paints, {
              minzoom: ov.vectorMinZoom,
            });

            const hlId = `${ov.id}-hl`;
            map.addSource(hlId, {
              type: "geojson",
              data: highlightSubset(ov.data, ov.highlightIndices),
              promoteId: "__i",
            });
            ensureHighlightLayers(map, ov.id, ov.style);
            applyOverlayLibraryChrome(map, ov.id, ov.style);
            applyOverlayZoomRange(map, ov);
          } else {
            // Update in place — never remove/re-add (avoids blink on board pan/click)
            if (prevData !== dataSig) {
              const src = map.getSource(ov.id) as maplibregl.GeoJSONSource;
              src.setData(withFeatureIndex(ov.data));
            }
            if (prevStyle !== styleSig || prevData !== dataSig) {
              if (paints.fill) applyPaintProps(map, `${ov.id}-fill`, paints.fill);
              if (paints.line) {
                applyPaintProps(map, `${ov.id}-line`, paints.line);
                map.setLayoutProperty(`${ov.id}-line`, "line-sort-key", lineSortKey(ov.style));
              }
              if (paints.circle) {
                applyPaintProps(map, `${ov.id}-circle`, paints.circle);
                map.setLayoutProperty(
                  `${ov.id}-circle`,
                  "circle-sort-key",
                  pointSortKey(ov.style),
                );
              }
              ensureGlowLayers(map, ov.id, ov.id, paints);
              applyPaintProps(map, `${ov.id}-circle-hit`, {
                "circle-radius": pointHitRadiusPaint(ov.style),
              });
              applyOverlayLibraryChrome(map, ov.id, ov.style);
            }
            ensureHighlightLayers(map, ov.id, ov.style);
            if (prevHl !== hlSig || prevData !== dataSig) {
              const hlSrc = map.getSource(`${ov.id}-hl`) as
                | maplibregl.GeoJSONSource
                | undefined;
              hlSrc?.setData(highlightSubset(ov.data, ov.highlightIndices));
            }
            applyOverlayZoomRange(map, ov);
          }

          styleSigRef.current.set(ov.id, styleSig);
          dataSigRef.current.set(ov.id, dataSig);
          hlSigRef.current.set(ov.id, hlSig);

          const hasHl = (ov.highlightIndices?.length ?? 0) > 0;
          for (const lid of [
            `${ov.id}-glow-line`,
            `${ov.id}-fill`,
            fillPatternLayerId(ov.id),
            `${ov.id}-line`,
            `${ov.id}-glow-circle`,
            `${ov.id}-circle`,
            `${ov.id}-circle-hit`,
            pointIconLayerId(ov.id),
          ]) {
            if (map.getLayer(lid)) {
              map.setLayoutProperty(
                lid,
                "visibility",
                visible ? "visible" : "none",
              );
            }
          }
          // Ensure hit layer exists for overlays created before this was added.
          if (
            visible &&
            map.getLayer(`${ov.id}-circle`) &&
            !map.getLayer(`${ov.id}-circle-hit`)
          ) {
            map.addLayer({
              id: `${ov.id}-circle-hit`,
              type: "circle",
              source: ov.id,
              filter: ["==", "$type", "Point"],
              paint: {
                "circle-radius": pointHitRadiusPaint(ov.style),
                "circle-color": "#000000",
                "circle-opacity": 0,
                "circle-stroke-width": 0,
              },
            });
          }
          for (const lid of [
            `${ov.id}-hl-fill`,
            `${ov.id}-hl-line-outer`,
            `${ov.id}-hl-line`,
            `${ov.id}-hl-circle-halo`,
            `${ov.id}-hl-circle`,
          ]) {
            if (map.getLayer(lid)) {
              map.setLayoutProperty(
                lid,
                "visibility",
                visible && hasHl ? "visible" : "none",
              );
            }
          }
        });
        // Re-add does not reorder existing layers — enforce after every update
        // so Frame→Map remounts and stack drags keep UI top = map top.
        enforceOverlayPaintOrder(map, overlays);
        for (const lid of [
          `${VIEWPORT_CLICK_HL}-fill`,
          `${VIEWPORT_CLICK_HL}-line`,
          `${VIEWPORT_CLICK_HL}-circle`,
        ]) {
          if (map.getLayer(lid)) map.moveLayer(lid);
        }
        overlayIdsRef.current = nextIds;
        if (suspendedRef.current) setMapTilesPaused(map, true);
      };
      if (map.isStyleLoaded()) apply();
      else {
        // `load` may already have fired; `idle` re-runs after style is ready.
        map.once("idle", apply);
        return () => {
          map.off("idle", apply);
        };
      }
    }, [overlayApplyKey, basemapPaintGen]);

    useEffect(() => {
      const map = mapRef.current;
      if (!map) return;
      const read = () => {
        const b = map.getBounds();
        const zoom = map.getZoom();
        const box: LngLatBounds = {
          west: b.getWest(),
          south: b.getSouth(),
          east: b.getEast(),
          north: b.getNorth(),
        };
        setViewFrame((prev) => {
          if (
            prev.box &&
            Math.floor(prev.zoom) === Math.floor(zoom) &&
            Math.abs(prev.zoom - zoom) < 0.25
          ) {
            return prev;
          }
          return { zoom, box };
        });
      };
      const onMoveEnd = () => {
        const b = map.getBounds();
        setViewFrame({
          zoom: map.getZoom(),
          box: {
            west: b.getWest(),
            south: b.getSouth(),
            east: b.getEast(),
            north: b.getNorth(),
          },
        });
      };
      map.on("zoom", read);
      map.on("moveend", onMoveEnd);
      const id = window.setTimeout(onMoveEnd, 0);
      return () => {
        window.clearTimeout(id);
        map.off("zoom", read);
        map.off("moveend", onMoveEnd);
      };
    }, [basemapPaintGen]);

    useEffect(() => {
      const map = mapRef.current;
      if (!map) return;
      if (!outlineLock) {
        map.dragPan.enable();
        map.scrollZoom.enable();
        map.boxZoom.enable();
        map.doubleClickZoom.enable();
        map.keyboard.enable();
        map.touchZoomRotate.enable();
        map.touchZoomRotate.disableRotation();
        // Style stays "unloaded" while any tile is in flight, so the overlay
        // pass would wait forever and keep requesting outlines after Exit.
        for (const ov of largePolygonsRef.current) {
          removeNearOverlay(map, ov.id);
        }
        return;
      }
      map.dragPan.disable();
      map.scrollZoom.disable();
      map.boxZoom.disable();
      map.doubleClickZoom.disable();
      map.keyboard.disable();
      map.touchZoomRotate.disable();
    }, [outlineLock]);

    useEffect(() => {
      const map = mapRef.current;
      if (!map || !outlineLock) {
        const idle = window.setTimeout(() => setOutlineProgress(null), 0);
        return () => window.clearTimeout(idle);
      }
      const loaded = new Set<string>();
      const started = new Map<string, number>();
      const samples: number[] = [];
      const keyOf = (event: maplibregl.MapSourceDataEvent): string | null => {
        if (!event.sourceId?.endsWith("-near")) return null;
        const extra = event as maplibregl.MapSourceDataEvent & {
          coord?: {
            z?: number;
            x?: number;
            y?: number;
            canonical?: { z: number; x: number; y: number };
          };
        };
        const canonical =
          event.tile?.tileID?.canonical ||
          extra.coord?.canonical ||
          (extra.coord?.z != null ? extra.coord : null);
        if (!canonical || canonical.z == null || canonical.x == null || canonical.y == null) {
          return null;
        }
        return `${event.sourceId}/${canonical.z}/${canonical.x}/${canonical.y}`;
      };
      const sync = () => {
        const b = map.getBounds();
        const box: LngLatBounds = {
          west: b.getWest(),
          south: b.getSouth(),
          east: b.getEast(),
          north: b.getNorth(),
        };
        let total = 0;
        let done = 0;
        for (const ov of largePolygonsRef.current) {
          const sourceId = `${ov.id}-near`;
          const cells = tileCellsForBounds(box, outlineLock.zoom);
          total += cells.length;
          for (const cell of cells) {
            if (loaded.has(`${sourceId}/${cell.z}/${cell.x}/${cell.y}`)) done += 1;
          }
        }
        const seconds =
          samples.length >= 2 && done < total
            ? Math.max(
                1,
                Math.ceil(
                  ((total - done) / 2) *
                    (samples.reduce((sum, value) => sum + value, 0) /
                      samples.length /
                      1000),
                ),
              )
            : null;
        setOutlineProgress((prev) => {
          if (
            prev &&
            prev.done === done &&
            prev.total === total &&
            prev.seconds === seconds
          ) {
            return prev;
          }
          return { done, total, seconds };
        });
      };
      const onLoading = (event: maplibregl.MapSourceDataEvent) => {
        const key = keyOf(event);
        if (!key || started.has(key)) return;
        started.set(key, performance.now());
      };
      const onData = (event: maplibregl.MapSourceDataEvent) => {
        const key = keyOf(event);
        if (!key || !key.includes(`/${outlineLock.zoom}/`)) return;
        const raw = event.tile?.latestRawTileData as ArrayBuffer | undefined;
        if (!raw || raw.byteLength < 32) return;
        const began = started.get(key);
        if (began != null && !loaded.has(key)) {
          samples.push(performance.now() - began);
          if (samples.length > 8) samples.shift();
        }
        loaded.add(key);
        sync();
      };
      map.on("sourcedataloading", onLoading);
      map.on("sourcedata", onData);
      map.on("sourcedataabort", onData);
      map.on("idle", sync);
      const id = window.setTimeout(sync, 0);
      return () => {
        window.clearTimeout(id);
        map.off("sourcedataloading", onLoading);
        map.off("sourcedata", onData);
        map.off("sourcedataabort", onData);
        map.off("idle", sync);
      };
    }, [outlineLock, largePolygonKey, largePolygonsRef]);

    useEffect(() => {
      const map = mapRef.current;
      if (!map || !outlineLock || !largePolygonsRef.current.length) return;
      const zoom = outlineLock.zoom;
      const turning = largePolygonsRef.current.some(
        (ov) => zoom >= polygonFeatureZoom(Boolean(ov.vectorDetail)),
      );
      if (!turning) return;
      const controller = new AbortController();
      const b = map.getBounds();
      const box: LngLatBounds = {
        west: b.getWest(),
        south: b.getSouth(),
        east: b.getEast(),
        north: b.getNorth(),
      };
      const urls = largePolygonsRef.current.flatMap((ov) => {
        const template = ov.vectorTiles?.[0];
        if (!template) return [];
        const focus = template.includes("focus=1")
          ? template
          : `${template}${template.includes("?") ? "&" : "?"}focus=1`;
        return tileUrlsForZoom(focus, box, zoom, 24, 0);
      });
      if (urls.length) void warmSimplifiedTiles(urls, controller.signal, 6);
      return () => controller.abort();
    }, [outlineLock, largePolygonKey, largePolygonsRef]);

    useEffect(() => {
      const map = mapRef.current;
      if (!map) return;
      const visibleVectors = overlays.filter(
        (ov) =>
          ov.visible !== false &&
          (ov.kind === "raster" ||
            (ov.kind === "vector" && Boolean(ov.vectorTiles?.length))),
      );
      const sync = () => {
        const z = map.getZoom();
        const busy = visibleVectors.some((ov) => {
          const id = ov.id;
          try {
            const near = `${id}-near`;
            const featureZoom =
              ov.vectorGeometry === "polygon"
                ? polygonFeatureZoom(Boolean(ov.vectorDetail))
                : 13;
            const active =
              map.getSource(near) != null
                ? z >= featureZoom
                  ? near
                  : id
                : id;
            if (!active || !map.getSource(active)) return false;
            return !map.isSourceLoaded(active);
          } catch {
            return false;
          }
        });
        setCoverageLoading(busy);
      };
      if (!visibleVectors.length) {
        const idle = window.setTimeout(() => setCoverageLoading(false), 0);
        return () => window.clearTimeout(idle);
      }
      map.on("sourcedataloading", sync);
      map.on("sourcedata", sync);
      map.on("idle", sync);
      map.on("zoom", sync);
      const id = window.setTimeout(sync, 0);
      return () => {
        window.clearTimeout(id);
        map.off("sourcedataloading", sync);
        map.off("sourcedata", sync);
        map.off("idle", sync);
        map.off("zoom", sync);
      };
    }, [overlays, basemapPaintGen]);

    const warmKey = overlays
      .filter(
        (ov) =>
          ov.visible !== false &&
          ov.kind === "vector" &&
          ov.vectorGeometry !== "point" &&
          ov.vectorGeometry !== "line" &&
          Boolean(ov.vectorTiles?.[0]),
      )
      .map(
        (ov) =>
          `${ov.vectorTiles![0]}\t${polygonFeatureZoom(Boolean(ov.vectorDetail)) - 1}`,
      )
      .join("|");
    useEffect(() => {
      const map = mapRef.current;
      const templates = warmKey
        ? warmKey.split("|").filter(Boolean).map((item) => {
            const [template, maxRaw] = item.split("\t");
            const maxZoom = Number(maxRaw);
            return {
              template: template || "",
              maxZoom: Number.isFinite(maxZoom) ? maxZoom : 12,
            };
          })
        : [];
      if (!map || !templates.length) return;
      let controller = new AbortController();
      const run = () => {
        controller.abort();
        controller = new AbortController();
        const signal = controller.signal;
        const bounds = map.getBounds();
        const box = {
          west: bounds.getWest(),
          south: bounds.getSouth(),
          east: bounds.getEast(),
          north: bounds.getNorth(),
        };
        const perLayer = templates.length > 1 ? 16 : 36;
        const urls = interleaveTileUrls(
          templates.map((item) =>
            simplifiedTilesAhead(
              item.template,
              box,
              map.getZoom(),
              item.maxZoom,
            ).slice(0, perLayer),
          ),
        );
        if (!urls.length || signal.aborted) return;
        void warmSimplifiedTiles(urls, signal, 2);
      };
      if (map.loaded()) {
        window.setTimeout(run, 0);
      } else {
        map.once("load", run);
      }
      map.on("moveend", run);
      return () => {
        controller.abort();
        map.off("moveend", run);
        map.off("load", run);
      };
    }, [warmKey]);

    const onVectorDetailLoadingRef = useRef(onVectorDetailLoading);
    useEffect(() => {
      onVectorDetailLoadingRef.current = onVectorDetailLoading;
    }, [onVectorDetailLoading]);
    const vectorDetailKey = overlays
      .filter(
        (ov) =>
          ov.kind === "vector" &&
          ov.visible !== false &&
          Boolean(ov.vectorTiles?.length) &&
          Boolean(ov.projectLayerId),
      )
      .map((ov) => `${ov.id}\t${ov.projectLayerId}`)
      .join("|");
    useEffect(() => {
      const map = mapRef.current;
      if (!map) return;
      const sources = vectorDetailKey
        ? vectorDetailKey.split("|").map((item) => {
            const [id, projectLayerId] = item.split("\t");
            return { id: id || "", projectLayerId: projectLayerId || "" };
          })
        : [];
      let reported = "";
      const report = (ids: string[]) => {
        const key = ids.join("|");
        if (key === reported) return;
        reported = key;
        onVectorDetailLoadingRef.current?.(ids);
      };
      if (!sources.length) {
        const idle = window.setTimeout(() => report([]), 0);
        return () => window.clearTimeout(idle);
      }
      const sync = () => {
        const loading: string[] = [];
        for (const ov of sources) {
          if (!ov.id || !ov.projectLayerId) continue;
          try {
            if (map.getSource(ov.id) && !map.isSourceLoaded(ov.id)) {
              loading.push(ov.projectLayerId);
            }
          } catch {
            // Source was removed between zoom frames.
          }
        }
        report(loading);
      };
      map.on("sourcedataloading", sync);
      map.on("sourcedata", sync);
      map.on("idle", sync);
      map.on("moveend", sync);
      const id = window.setTimeout(sync, 0);
      return () => {
        window.clearTimeout(id);
        map.off("sourcedataloading", sync);
        map.off("sourcedata", sync);
        map.off("idle", sync);
        map.off("moveend", sync);
      };
    }, [vectorDetailKey, basemapPaintGen]);

    useEffect(() => {
      const map = mapRef.current;
      if (!map) return;
      const visibility =
        showStudyAreaBoundary === false ? "none" : "visible";
      for (const lid of ["study-area-fill", "study-area-line"]) {
        if (map.getLayer(lid)) {
          map.setLayoutProperty(lid, "visibility", visibility);
        }
      }
    }, [showStudyAreaBoundary]);

    useEffect(() => {
      const map = mapRef.current;
      if (!map) return;
      const apply = () => {
        const maskId = "outside-mask";
        const removeMask = () => {
          if (map.getLayer(`${maskId}-fill`)) map.removeLayer(`${maskId}-fill`);
          if (map.getSource(maskId)) map.removeSource(maskId);
        };
        if (!hideOutsideStudyArea || !studyArea) {
          removeMask();
          return;
        }
        const holes = studyAreaMaskHoles(studyArea);
        if (!holes.length) {
          removeMask();
          return;
        }
        const maskFc: FeatureCollection = {
          type: "FeatureCollection",
          features: [
            {
              type: "Feature",
              properties: {},
              geometry: {
                type: "Polygon",
                coordinates: [
                  [
                    [-180, -85],
                    [180, -85],
                    [180, 85],
                    [-180, 85],
                    [-180, -85],
                  ],
                  ...holes,
                ],
              },
            },
          ],
        };
        const existing = map.getSource(maskId) as maplibregl.GeoJSONSource | undefined;
        // A light veil. The study-area hole stays clear so the basemap
        // remains readable while the map's layer is still loading.
        const maskPaint = {
          "fill-color": "#eef0f3",
          "fill-opacity": 0.38,
        } as const;
        if (existing) {
          existing.setData(maskFc);
          if (map.getLayer(`${maskId}-fill`)) {
            map.setPaintProperty(`${maskId}-fill`, "fill-color", maskPaint["fill-color"]);
            map.setPaintProperty(`${maskId}-fill`, "fill-opacity", maskPaint["fill-opacity"]);
          }
        } else {
          map.addSource(maskId, { type: "geojson", data: maskFc });
          // Insert above basemap, below overlays
          const beforeId =
            map.getLayer("study-area-fill")?.id || firstDataLayerId(map);
          map.addLayer(
            {
              id: `${maskId}-fill`,
              type: "fill",
              source: maskId,
              paint: maskPaint,
            },
            beforeId,
          );
        }
      };
      if (map.isStyleLoaded()) apply();
      else map.once("load", apply);
    }, [hideOutsideStudyArea, studyArea, basemapPaintGen]);

    useEffect(() => {
      const map = mapRef.current;
      if (!map || fitToken <= 0) return;
      try {
        const mode = fitModeRef.current;
        const sa = studyAreaRef.current;
        const coords: number[][] = [];
        if (mode !== "layers" && sa) walkCoords(sa, coords);
        if (mode !== "study") {
          for (const ov of overlaysRef.current) {
            if (ov.visible === false) continue;
            walkCoords(ov.data, coords);
          }
        }
        const b = boundsOf(coords);
        if (b) {
          suppressCam.current = true;
          map.fitBounds(b, { padding: 48, duration: 500, maxZoom: 12 });
          window.setTimeout(() => {
            suppressCam.current = false;
            refreshScale(map);
          }, 520);
        }
      } catch {
        /* ignore */
      }
      // Only when user/request bumps fitToken — never re-fit on overlay data churn
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [fitToken]);

    useEffect(() => {
      const map = mapRef.current;
      if (!map || applyCameraToken <= 0) return;
      const cam = camera;
      if (!cam) return;
      outlineLockRef.current = null;
      const unlock = window.setTimeout(() => setOutlineLock(null), 0);
      suppressCam.current = true;
      const padTop = cameraPaddingTopRef.current;
      map.jumpTo({
        center: cam.center,
        zoom: cam.zoom,
        ...(padTop > 0
          ? { padding: { top: padTop, bottom: 24, left: 16, right: 16 } }
          : {}),
      });
      // Sheet / table focus often stays at a tight zoom. Reload the current
      // basemap so satellite/terrain tiles fetch for this viewport.
      applyBasemap(map, basemapRef.current, showMapLabelsRef.current, () => {
        overlayIdsRef.current = new Set();
        styleSigRef.current.clear();
        dataSigRef.current.clear();
        hlSigRef.current.clear();
        window.setTimeout(() => setBasemapPaintGen((n) => n + 1), 0);
      }, { preferCarto });
      refreshScale(map);
      window.setTimeout(() => {
        suppressCam.current = false;
      }, 0);
      return () => window.clearTimeout(unlock);
      // Only when explicitly requested — do not re-ease when user pans/zooms
      // (that updates `camera` via onCameraChange and used to fight controls).
      // eslint-disable-next-line react-hooks/exhaustive-deps -- token-only
    }, [applyCameraToken]);

    useLayoutEffect(() => {
      const mapEl = containerRef.current;
      const chip = outlineSuiteRef.current;
      if (!mapEl || !chip) return;
      let timer = 0;
      const measure = () => {
        window.clearTimeout(timer);
        timer = window.setTimeout(() => {
          const panelRight = detailClearanceRem * 16;
          const mapW = mapEl.clientWidth;
          const chipW = chip.offsetWidth;
          if (panelRight <= 0 || mapW <= 0 || chipW <= 0) {
            setOutlineSuiteShift((prev) => (prev === 0 ? prev : 0));
            return;
          }
          const chipLeft = (mapW - chipW) / 2;
          const overlap = panelRight + 8 - chipLeft;
          const maxShift = Math.max(0, mapW - chipW - 8 - chipLeft);
          const next = overlap > 0 ? Math.min(overlap, maxShift) : 0;
          setOutlineSuiteShift((prev) => (prev === next ? prev : next));
        }, 0);
      };
      measure();
      const ro = new ResizeObserver(measure);
      ro.observe(mapEl);
      ro.observe(chip);
      return () => {
        window.clearTimeout(timer);
        ro.disconnect();
      };
    }, [detailClearanceRem, outlineLock, viewFrame.zoom, largePolygons.length]);

    const rasterHold = overlays.find(
      (ov) =>
        ov.kind === "raster" &&
        ov.rasterRender !== "wide" &&
        ov.visible !== false &&
        typeof ov.rasterNativeZoom === "number" &&
        viewFrame.zoom + 0.05 < ov.rasterNativeZoom,
    );

    return (
      <div
        data-workspace-map-export
        className={`@container absolute inset-0 overflow-hidden ${className}`}
      >
        <div
          ref={containerRef}
          data-coverage-loading={coverageLoading || detailBusy ? "1" : undefined}
          className="absolute inset-0 z-0 h-full w-full data-[resizing=1]:pointer-events-none data-[resizing=1]:blur-[2.5px] data-[resizing=1]:brightness-[0.98]"
        />
        {largePolygons.length ? (
          <div
            className="@container pointer-events-none absolute inset-x-0 top-2 z-40 flex justify-center"
            onPointerDown={(event) => event.stopPropagation()}
            onClick={(event) => event.stopPropagation()}
          >
            <div
              ref={outlineSuiteRef}
              style={
                outlineSuiteShift > 0
                  ? { transform: `translateX(${outlineSuiteShift}px)` }
                  : undefined
              }
            >
            <LargeTileSuite
              locked={outlineLock}
              zoom={outlineLock?.zoom ?? Math.round(viewFrame.zoom)}
              tileCount={outlineTileCount(largePolygons, viewFrame.box, Math.round(viewFrame.zoom))}
              progress={outlineProgress}
              squaresBusy={coverageLoading && !outlineLock}
              onLock={() => {
                const map = mapRef.current;
                if (!map) return;
                const zoom = Math.max(0, Math.min(18, Math.round(map.getZoom())));
                const center = map.getCenter();
                map.easeTo({ center, zoom, duration: 160 });
                commitOutlineLock({ zoom, lng: center.lng, lat: center.lat });
              }}
              onExit={() => commitOutlineLock(null)}
              onStep={(dir) => stepLockedZoom(dir)}
            />
            </div>
          </div>
        ) : rasterHold ? (
          <div
            className={`pointer-events-none absolute top-3 z-40 ${
              detailClearanceRem > 0 ? "" : "left-1/2 -translate-x-1/2"
            }`}
            style={
              detailClearanceRem > 0 ? { left: `${detailClearanceRem}rem` } : undefined
            }
          >
            <div className="inline-flex items-center rounded-full border border-zinc-200/90 bg-white/90 px-2.5 py-1 text-[11px] font-medium text-zinc-700 shadow-md backdrop-blur-sm">
              Zoom Closer
            </div>
          </div>
        ) : coverageLoading || detailBusy ? (
          <div
            className={`pointer-events-none absolute top-3 z-40 ${
              detailClearanceRem > 0 ? "" : "left-1/2 -translate-x-1/2"
            }`}
            style={
              detailClearanceRem > 0 ? { left: `${detailClearanceRem}rem` } : undefined
            }
          >
            <div className="inline-flex items-center gap-1.5 rounded-full border border-zinc-200/90 bg-white/90 px-2.5 py-1 text-[11px] font-medium text-zinc-700 shadow-md backdrop-blur-sm">
              <Loader2 className="size-3 animate-spin" strokeWidth={2} />
              Loading Coverage
            </div>
          </div>
        ) : null}

        {/* Bottom-left chrome ribbon: credits · scale · legend */}
        <div className="pointer-events-none absolute bottom-2 left-2 z-50 flex items-end gap-2">
          <div
            className="pointer-events-auto relative z-50 flex items-center gap-0.5 rounded-lg border border-zinc-200/90 bg-white p-0.5 shadow-md"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              title="Credits"
              onClick={(e) => {
                e.stopPropagation();
                setCreditsOpen((v) => !v);
              }}
              className={`flex size-7 items-center justify-center rounded-md text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 ${
                creditsOpen ? "bg-zinc-100 text-zinc-900" : ""
              }`}
            >
              <Info className="size-3.5" strokeWidth={1.75} />
            </button>
            <button
              type="button"
              title={scaleVisible ? "Hide scale" : "Show scale"}
              onClick={(e) => {
                e.stopPropagation();
                setScaleVisible((v) => !v);
              }}
              className={`flex size-7 items-center justify-center rounded-md text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 ${
                scaleVisible ? "bg-zinc-100 text-zinc-900" : ""
              }`}
            >
              <Ruler className="size-3.5" strokeWidth={1.75} />
            </button>
            {legendAvailable && onToggleLegend ? (
              <button
                type="button"
                title={legendVisible ? "Hide legend" : "Show legend"}
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleLegend();
                }}
                className={`flex size-7 items-center justify-center rounded-md text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 ${
                  legendVisible ? "bg-zinc-100 text-zinc-900" : ""
                }`}
              >
                <Layers className="size-3.5" strokeWidth={1.75} />
              </button>
            ) : null}
            {googleMapsPoint ? (
              <button
                type="button"
                title="Open in Google Maps"
                onClick={(e) => {
                  e.stopPropagation();
                  const { lat, lng } = googleMapsPoint;
                  const url = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
                    `${lat},${lng}`,
                  )}`;
                  window.open(url, "_blank", "noopener,noreferrer");
                }}
                className="flex size-7 items-center justify-center rounded-md text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"
              >
                <MapPin className="size-3.5" strokeWidth={1.75} />
              </button>
            ) : null}
            {onBasemapChange ? (
              <div className="relative">
                <button
                  ref={basemapBtnRef}
                  type="button"
                  title="Basemap"
                  onClick={(e) => {
                    e.stopPropagation();
                    const next = !basemapOpen;
                    setPointSizeOpen(false);
                    setBasemapOpen(next);
                    const btn = basemapBtnRef.current;
                    setChromeMenuPos(
                      next && btn
                        ? placeMapChromeMenu(btn.getBoundingClientRect(), 148)
                        : null,
                    );
                  }}
                  className={`flex size-7 items-center justify-center rounded-md text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 ${
                    basemapOpen ? "bg-zinc-100 text-zinc-900" : ""
                  }`}
                >
                  <MapIcon className="size-3.5" strokeWidth={1.75} />
                </button>
              </div>
            ) : null}
            {hasPointLayers && onPointSizeChange ? (
              <div className="relative">
                <button
                  ref={pointSizeBtnRef}
                  type="button"
                  title="Point size"
                  onClick={(e) => {
                    e.stopPropagation();
                    const next = !pointSizeOpen;
                    setBasemapOpen(false);
                    setPointSizeOpen(next);
                    const btn = pointSizeBtnRef.current;
                    setChromeMenuPos(
                      next && btn
                        ? placeMapChromeMenu(btn.getBoundingClientRect(), 88)
                        : null,
                    );
                  }}
                  className={`flex size-7 items-center justify-center rounded-md text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 ${
                    pointSizeOpen ? "bg-zinc-100 text-zinc-900" : ""
                  }`}
                >
                  <PointSizeIcon className="size-3.5" />
                </button>
              </div>
            ) : null}
          </div>
          <div
            className={`overflow-hidden transition-all duration-300 ease-out ${
              creditsOpen ? "max-w-[220px] opacity-100" : "max-w-0 opacity-0"
            }`}
          >
            <p className="pointer-events-none whitespace-nowrap rounded-md border border-zinc-200 bg-white/95 px-2 py-1 text-[9px] leading-tight tracking-wide text-zinc-500 shadow-sm">
              {basemapCredit(basemapId || basemap, { preferCarto })}
            </p>
          </div>
          {scaleVisible ? (
            <div className="pointer-events-none flex flex-col items-center">
              <div
                className="border-b border-l border-r border-zinc-700/80 bg-white/80"
                style={{ width: scaleWidth, height: 6 }}
              />
              <span className="mt-0.5 text-[8px] font-medium tracking-wide text-zinc-700">
                {scaleLabel}
              </span>
            </div>
          ) : null}
        </div>
        {typeof document !== "undefined" &&
        chromeMenuPos &&
        (basemapOpen || pointSizeOpen)
          ? createPortal(
              <ul
                data-map-chrome-menu
                data-map-basemap-panel={basemapOpen ? "" : undefined}
                className="fixed z-[90] rounded-md border border-zinc-200 bg-white py-0.5 shadow-lg"
                style={{
                  left: chromeMenuPos.left,
                  top: chromeMenuPos.top,
                  bottom: chromeMenuPos.bottom,
                  width: pointSizeOpen ? 88 : 148,
                }}
                onPointerDown={(e) => e.stopPropagation()}
              >
                {basemapOpen && onBasemapChange
                  ? BASEMAP_PICKER_OPTIONS.map(([id, label]) => (
                      <li key={id}>
                        <button
                          type="button"
                          className={`w-full px-2 py-1 text-left text-[10px] ${
                            normalizeBasemapId(basemapId || basemap) === id
                              ? "bg-[var(--accent-soft)] font-medium text-[var(--accent)]"
                              : "text-zinc-700 hover:bg-zinc-50"
                          }`}
                          onClick={(e) => {
                            e.stopPropagation();
                            onBasemapChange(id);
                            setBasemapOpen(false);
                            setChromeMenuPos(null);
                          }}
                        >
                          {label}
                        </button>
                      </li>
                    ))
                  : null}
                {pointSizeOpen && onPointSizeChange
                  ? MAP_POINT_SIZE_PRESETS.map((p) => (
                      <li key={p.key}>
                        <button
                          type="button"
                          className={`flex w-full items-center gap-1.5 px-1.5 py-1 text-left text-[10px] ${
                            sizeHighlight === p.key
                              ? "bg-[var(--accent-soft)] font-medium text-[var(--accent)]"
                              : "text-zinc-700 hover:bg-zinc-50"
                          }`}
                          onClick={(e) => {
                            e.stopPropagation();
                            onPointSizeChange(p.key);
                            setPointSizeOpen(false);
                            setChromeMenuPos(null);
                          }}
                        >
                          <span
                            className="shrink-0 rounded-full bg-current"
                            style={{
                              width: 3 + p.key * 2,
                              height: 3 + p.key * 2,
                            }}
                          />
                          {p.label}
                        </button>
                      </li>
                    ))
                  : null}
              </ul>,
              document.body,
            )
          : null}
      </div>
    );
  },
  ),
  (prev, next) => Boolean(prev.suspended && next.suspended),
);

function toFeatureCollection(node: unknown): FeatureCollection | null {
  if (!node || typeof node !== "object") return null;
  const n = node as Record<string, unknown>;
  if (n.type === "FeatureCollection" && Array.isArray(n.features)) {
    return node as FeatureCollection;
  }
  if (n.type === "Feature" && n.geometry) {
    return {
      type: "FeatureCollection",
      features: [node as FeatureCollection["features"][number]],
    };
  }
  if (n.type === "GeometryCollection" && Array.isArray(n.geometries)) {
    const features = (n.geometries as Geometry[])
      .filter((g) => g && (g.type === "Polygon" || g.type === "MultiPolygon"))
      .flatMap((g) => {
        if (g.type === "MultiPolygon") {
          return g.coordinates.map((coords) => ({
            type: "Feature" as const,
            properties: {},
            geometry: { type: "Polygon" as const, coordinates: coords },
          }));
        }
        return [
          {
            type: "Feature" as const,
            properties: {},
            geometry: g,
          },
        ];
      });
    if (!features.length) return null;
    return { type: "FeatureCollection", features };
  }
  if (typeof n.type === "string" && n.coordinates != null) {
    return {
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          properties: {},
          geometry: node as Geometry,
        },
      ],
    };
  }
  return null;
}

function boundsOf(
  coords: number[][],
): [[number, number], [number, number]] | null {
  if (!coords.length) return null;
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  for (const [x, y] of coords) {
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  }
  if (!Number.isFinite(minX)) return null;
  return [
    [minX, minY],
    [maxX, maxY],
  ];
}

function walkCoords(node: unknown, out: number[][]) {
  if (!node || typeof node !== "object") return;
  const n = node as Record<string, unknown>;
  if (Array.isArray(n.coordinates)) {
    flattenPairs(n.coordinates, out);
    return;
  }
  if (Array.isArray(n.geometries)) {
    for (const g of n.geometries) walkCoords(g, out);
  }
  if (Array.isArray(n.features)) {
    for (const f of n.features) walkCoords((f as { geometry?: unknown }).geometry, out);
  }
}

function flattenPairs(c: unknown, out: number[][]) {
  if (!Array.isArray(c)) return;
  if (typeof c[0] === "number" && typeof c[1] === "number") {
    out.push([c[0] as number, c[1] as number]);
    return;
  }
  for (const item of c) flattenPairs(item, out);
}
