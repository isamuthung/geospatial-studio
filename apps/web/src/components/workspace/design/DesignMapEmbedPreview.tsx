"use client";

import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import type { Feature, FeatureCollection, Geometry } from "geojson";
import maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";

import {
  applyRasterOverlay,
  applyVectorOverlay,
  type FeatureClickInfo,
  type MapOverlay,
} from "@/components/workspace/WorkspaceMapView";
import {
  boundsFromGeoJson,
  fitStudyAreaPaddingPx,
  type DesignMapCamera,
} from "@/lib/design-map-camera";
import {
  inspectMaps,
  LARGE_LAYER_EXPORT_MS,
  tileFailureMessage,
  tileProgressLabel,
} from "@/lib/design-export-ready";
import {
  markDesignMapBusy,
  markDesignMapIdle,
} from "@/lib/design-map-idle";
import {
  largestPointRadius,
  pointSortKey,
  pointSortLayout,
} from "@/lib/point-size-by-value";
import { applyBasemap, basemapStyleForMap, firstDataLayerId, mapLibreTransformRequest, raiseBasemapLabels, workspaceUsesCartoBasemap } from "@/lib/map-basemap";
import { quietDroppedTileFetches } from "@/lib/map-tile-errors";
import { mapUsesCarto } from "@/lib/map-block-settings";
import { filterExcludedValues, lineSortKey, paintForLayerStyle } from "@/lib/layer-symbology";
import type { LayerStyleSpec } from "@/lib/symbology-schema";
import { ensureSmoothGlow } from "@/components/map/smooth-glow-layer";
import {
  applyOverlayLibraryChrome,
  fillPatternLayerId,
  pointIconLayerId,
} from "@/lib/map-style-library";
import { ensureMapMarkerImage, ensureMarkerLabelBubbleImage } from "@/lib/layer-markers";
import { studyAreaMaskHoles } from "@/lib/study-area-shapes";
import type { MapBlock } from "@/lib/workspace-board";
import { stackFromMap } from "@/lib/workspace-actions";

/** Backing-store density for print-ready capture (matches EXPORT_SCALE.print). */
const DESIGN_MAP_PIXEL_RATIO = 4;

const OVERLAY_COLORS = ["#2563eb", "#059669", "#d97706", "#db2777", "#0891b2"];
const MASK_SOURCE = "design-study-mask";

type Props = {
  mapBlock?: MapBlock | null;
  camera?: DesignMapCamera | null;
  studyArea?: Record<string, unknown> | null;
  /** Live map overlays (geojson + symbology) for this workspace. */
  overlays?: MapOverlay[];
  /**
   * Storymap insertion overlay. When set (including `[]`), hide/show uses this
   * list instead of the Contents map card stack. Unset keeps card visibility.
   */
  visibleLayerIds?: string[] | null;
  /** Sync from live map UI (labels / crop). */
  showLabels?: boolean;
  hideOutsideStudyArea?: boolean;
  interactive?: boolean;
  className?: string;
  /** Fired when leaving adjust mode so the embed can persist camera. */
  onCameraCommit?: (camera: DesignMapCamera) => void;
  /** Workflow row id — when this changes, refit map to the new study boundary. */
  captureSessionKey?: string | null;
  /** When true, fit map camera to study area on row switch (non-template rows). */
  autoFitStudyArea?: boolean;
  /**
   * When true, subsequent camera prop changes ease/pan instead of jumping.
   * Used by Storymap sidecar / map-tour / timeline slides that share one map.
   */
  animateCamera?: boolean;
  /** Feature click for interactive published / preview maps. */
  onFeatureClick?: (info: FeatureClickInfo) => void;
  /** Empty-map click — close the inspect card. */
  onFeatureMiss?: () => void;
  /** Live camera while interactive (published map scale bar, etc.). */
  onCameraChange?: (camera: DesignMapCamera) => void;
  /**
   * When true, skip MapLibre `resize()` on container size changes (Docs embed
   * drag-resize preview). Cleared on commit so one resize runs.
   */
  suspendLayoutResize?: boolean;
  /**
   * Increment to fit the study-area outline inside this container, then
   * persist the resulting camera.
   */
  fitStudyNonce?: number;
  /**
   * Hosted maps follow the map block (`useCarto !== false`) unless a parent
   * forces OpenFreeMap (static zip / onboarding).
   */
  preferCarto?: boolean;
  /** Public `/m` `/s` charge the publisher; omit in the workspace editor. */
};

export type DesignMapEmbedHandle = {
  zoomIn: () => void;
  zoomOut: () => void;
  fitBounds: (
    bbox: [number, number, number, number],
    opts?: { padding?: number; maxZoom?: number; duration?: number },
  ) => void;
};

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

function paintsForOverlay(ov: MapOverlay, color: string) {
  if (!ov.style) {
    return {
      fill: { "fill-color": color, "fill-opacity": 0.35 },
      line: { "line-color": color, "line-width": 1.5 },
      circle: {
        "circle-radius": 4,
        "circle-color": color,
        "circle-stroke-width": 1,
        "circle-stroke-color": "#fff",
      },
    };
  }
  const mode = ov.style.renderMode || ov.style.mode;
  const g = ov.style.graduated;
  if (mode === "bivariate" && g?.field && g.field2 && ov.data?.features) {
    const sampleX: number[] = [];
    const sampleY: number[] = [];
    for (const f of ov.data.features) {
      const px = Number((f.properties as Record<string, unknown> | null)?.[g.field]);
      const py = Number((f.properties as Record<string, unknown> | null)?.[g.field2]);
      if (Number.isFinite(px)) sampleX.push(px);
      if (Number.isFinite(py)) sampleY.push(py);
    }
    return paintForLayerStyle(ov.style, sampleX, sampleY, ov.data.features);
  }
  if (g?.field && ov.data?.features) {
    const sample: number[] = [];
    for (const f of ov.data.features) {
      const n = Number((f.properties as Record<string, unknown> | null)?.[g.field]);
      if (Number.isFinite(n)) sample.push(n);
    }
    return paintForLayerStyle(
      ov.style,
      filterExcludedValues(sample, g.excludeValues),
      undefined,
      ov.data.features,
    );
  }
  return paintForLayerStyle(ov.style, undefined, undefined, ov.data?.features);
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
        /* ignore */
      }
    }
  }
}

function ensureEmbedGlow(
  map: maplibregl.Map,
  id: string,
  paints: {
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
) {
  const lineId = `${id}-glow-line`;
  const circleId = `${id}-glow-circle`;
  if (!paints.silhouette) return;
  if (map.getLayer(circleId)) map.removeLayer(circleId);
  const before = map.getLayer(`${id}-fill`)
    ? `${id}-fill`
    : map.getLayer(`${id}-circle`)
      ? `${id}-circle`
      : undefined;
  ensureSmoothGlow(map, lineId, id, paints.silhouette, { beforeId: before });
}

function removeOverlayLayers(map: maplibregl.Map, id: string) {
  for (const lid of [
    `${id}-raster`,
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
  ]) {
    if (map.getLayer(lid)) map.removeLayer(lid);
  }
  if (map.getSource(`${id}-near`)) map.removeSource(`${id}-near`);
  if (map.getSource(id)) map.removeSource(id);
}

/** County footprint drawn until tiles arrive. It is not the layer. */
function isExtentPlaceholder(ov: MapOverlay): boolean {
  const features = ov.data?.features || [];
  if (features.length !== 1) return false;
  const props = (features[0]?.properties || {}) as Record<string, unknown>;
  return Object.keys(props).every((key) => key === "__i");
}

const STUDY_OUTLINE_LAYER = "study-area-outline";
const studyOutlineSig = new WeakMap<maplibregl.Map, string>();

/** Thin study-area line, same job as the workspace boundary, without a fill. */
function studyOutlineCollection(studyArea: unknown): FeatureCollection | null {
  if (!studyArea || typeof studyArea !== "object") return null;
  const value = studyArea as { type?: string; geometry?: Geometry | null };
  if (value.type === "FeatureCollection") return studyArea as FeatureCollection;
  if (value.type === "Feature") {
    return { type: "FeatureCollection", features: [studyArea as Feature] };
  }
  if (value.type === "Polygon" || value.type === "MultiPolygon") {
    return {
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          properties: {},
          geometry: studyArea as Geometry,
        },
      ],
    };
  }
  return null;
}

function syncStudyOutline(map: maplibregl.Map, studyArea: unknown) {
  for (const id of ["study-fill", "study-line"]) {
    if (map.getLayer(id)) map.removeLayer(id);
  }
  if (map.getSource("study")) map.removeSource("study");
  const data = studyOutlineCollection(studyArea);
  if (!data) {
    studyOutlineSig.delete(map);
    if (map.getLayer(STUDY_OUTLINE_LAYER)) map.removeLayer(STUDY_OUTLINE_LAYER);
    if (map.getSource(STUDY_OUTLINE_LAYER)) map.removeSource(STUDY_OUTLINE_LAYER);
    return;
  }
  // A fresh object with the same shape still reloads every tile. Parent
  // refreshes pass that object often, and the reload never settles.
  const sig = JSON.stringify(data);
  const existing = map.getSource(STUDY_OUTLINE_LAYER) as maplibregl.GeoJSONSource | undefined;
  if (existing) {
    if (studyOutlineSig.get(map) === sig) return;
    studyOutlineSig.set(map, sig);
    existing.setData(data);
  } else {
    studyOutlineSig.set(map, sig);
    map.addSource(STUDY_OUTLINE_LAYER, { type: "geojson", data });
    map.addLayer({
      id: STUDY_OUTLINE_LAYER,
      type: "line",
      source: STUDY_OUTLINE_LAYER,
      paint: {
        "line-color": "#3f3f46",
        "line-width": 1.25,
        "line-opacity": 0.95,
      },
    });
  }
  if (map.getLayer(STUDY_OUTLINE_LAYER)) {
    try {
      map.moveLayer(STUDY_OUTLINE_LAYER);
    } catch {
      /* style not ready */
    }
  }
}


function designTilesSettled(map: maplibregl.Map): boolean {
  try {
    return Boolean(map.isStyleLoaded() && map.loaded() && map.areTilesLoaded());
  } catch {
    return false;
  }
}

/** Raise overlay layers so list order is bottom→top; labels above every fill. */
function enforceOverlayPaintOrder(
  map: maplibregl.Map,
  overlays: { id: string; kind?: string }[],
) {
  const data = overlays.filter((o) => o.kind !== "markers");
  const markers = overlays.filter((o) => o.kind === "markers");
  const bands = [
    (id: string) => [`${id}-glow-line`, `${id}-fill`, fillPatternLayerId(id)],
    (id: string) => [`${id}-line`],
    (id: string) => [`${id}-glow-circle`, `${id}-circle`, pointIconLayerId(id)],
    (id: string) => [`${id}-symbol`, `${id}-label`],
  ];
  const raiseIds = (ids: string[]) => {
    for (const lid of ids) {
      if (!map.getLayer(lid)) continue;
      try {
        map.moveLayer(lid);
      } catch {
        /* ignore */
      }
    }
  };
  for (const band of bands) {
    for (const ov of data) raiseIds(band(ov.id));
  }
  for (const ov of markers) {
    raiseIds([
      `${ov.id}-fill`,
      fillPatternLayerId(ov.id),
      `${ov.id}-line`,
      `${ov.id}-circle`,
      pointIconLayerId(ov.id),
      `${ov.id}-symbol`,
      `${ov.id}-label`,
    ]);
  }
  raiseBasemapLabels(map);
  if (map.getLayer(STUDY_OUTLINE_LAYER)) {
    try {
      map.moveLayer(STUDY_OUTLINE_LAYER);
    } catch {
      /* style not ready */
    }
  }
}

function embedZoomSpec(ov: MapOverlay): { minzoom?: number; maxzoom?: number } {
  const spec: { minzoom?: number; maxzoom?: number } = {};
  if (ov.vectorMinZoom != null) spec.minzoom = ov.vectorMinZoom;
  if (ov.vectorMaxZoom != null) spec.maxzoom = ov.vectorMaxZoom;
  return spec;
}

function applyEmbedLayerZoom(map: maplibregl.Map, ov: MapOverlay) {
  const min = ov.vectorMinZoom ?? 0;
  const max = ov.vectorMaxZoom ?? 24;
  for (const lid of [
    `${ov.id}-fill`,
    `${ov.id}-line`,
    `${ov.id}-circle`,
    `${ov.id}-glow-line`,
    `${ov.id}-glow-circle`,
  ]) {
    if (map.getLayer(lid)) map.setLayerZoomRange(lid, min, max);
  }
}

function syncOneOverlay(
  map: maplibregl.Map,
  ov: MapOverlay,
  color: string,
  focusZoom?: number | null,
) {
  if (ov.rasterTiles?.some((item) => item.trim())) {
    applyRasterOverlay(map, ov, ov.visible !== false);
    return;
  }
  // Tile layers also carry a one-feature extent so the board can frame them.
  // That rectangle is not the layer. Design draws the same overview tiles the
  // workspace uses, including below a min zoom meant for a published map.
  const tileServed =
    Boolean(ov.vectorTiles?.some((item) => item.trim())) &&
    (!(ov.data?.features?.length) || isExtentPlaceholder(ov));
  if (tileServed) {
    const { vectorMinZoom: _minZoom, ...rest } = ov;
    const styleMode = ov.style?.renderMode || ov.style?.mode;
    const classified = styleMode === "categorical" || styleMode === "graduated";
    applyVectorOverlay(
      map,
      {
        ...rest,
        vectorAttributes: true,
        vectorDetail: classified || rest.vectorDetail,
      },
      ov.visible !== false,
      color,
      true,
      focusZoom ?? map.getZoom(),
    );
    return;
  }
  if (ov.kind === "markers") {
    const style = ov.markerStyle || {
      icon: "pin" as const,
      color,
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
    const textExpr = hasLabel
      ? (["coalesce", ["get", "__markerLabel"], ""] as maplibregl.ExpressionSpecification)
      : "";
    if (!map.getSource(ov.id)) {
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
          "text-field": useBubble ? "" : textExpr,
          "text-size": 10,
          "text-offset": textOffset,
          "text-anchor": "top",
          "text-optional": true,
        },
        paint: {
          "text-color": style.labelColor || "#18181b",
          "text-halo-color": "#ffffff",
          "text-halo-width": haloWidth,
        },
      });
    } else {
      const src = map.getSource(ov.id) as maplibregl.GeoJSONSource;
      src.setData(withFeatureIndex(ov.data));
      if (map.getLayer(`${ov.id}-symbol`)) {
        map.setLayoutProperty(`${ov.id}-symbol`, "icon-image", iconId);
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
      } else {
        map.setLayoutProperty(labelId, "icon-image", bubbleId);
        map.setLayoutProperty(labelId, "text-field", textExpr);
        map.setLayoutProperty(labelId, "text-offset", textOffset);
        map.setLayoutProperty(labelId, "icon-offset", textOffset);
        map.setPaintProperty(
          labelId,
          "text-color",
          style.labelColor || "#18181b",
        );
      }
    } else if (map.getLayer(labelId)) {
      map.removeLayer(labelId);
    }
    const vis = ov.visible !== false ? "visible" : "none";
    for (const lid of [`${ov.id}-symbol`, labelId]) {
      if (map.getLayer(lid)) {
        map.setLayoutProperty(
          lid,
          "visibility",
          vis === "visible" && (lid !== labelId || useBubble)
            ? "visible"
            : "none",
        );
      }
    }
    return;
  }

  const paints = paintsForOverlay(ov, color);
  if (!map.getSource(ov.id)) {
    map.addSource(ov.id, {
      type: "geojson",
      data: withFeatureIndex(ov.data),
      promoteId: "__i",
    });
    const zoom = embedZoomSpec(ov);
    map.addLayer({
      id: `${ov.id}-fill`,
      type: "fill",
      source: ov.id,
      filter: ["==", "$type", "Polygon"],
      ...zoom,
      paint: (paints.fill || {}) as maplibregl.FillLayerSpecification["paint"],
    });
    map.addLayer({
      id: `${ov.id}-line`,
      type: "line",
      source: ov.id,
      ...zoom,
      layout: lineSortLayout(ov.style),
      paint: (paints.line || {}) as maplibregl.LineLayerSpecification["paint"],
    });
    map.addLayer({
      id: `${ov.id}-circle`,
      type: "circle",
      source: ov.id,
      filter: ["==", "$type", "Point"],
      ...zoom,
      layout: pointSortLayout(ov.style),
      paint: (paints.circle ||
        {}) as maplibregl.CircleLayerSpecification["paint"],
    });
    ensureEmbedGlow(map, ov.id, paints);
  } else {
    const src = map.getSource(ov.id) as maplibregl.GeoJSONSource;
    src.setData(withFeatureIndex(ov.data));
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
    ensureEmbedGlow(map, ov.id, paints);
  }
  applyOverlayLibraryChrome(map, ov.id, ov.style);
  const vis = ov.visible !== false ? "visible" : "none";
  for (const lid of [
    `${ov.id}-glow-line`,
    `${ov.id}-fill`,
    fillPatternLayerId(ov.id),
    `${ov.id}-line`,
    `${ov.id}-glow-circle`,
    `${ov.id}-circle`,
    pointIconLayerId(ov.id),
  ]) {
    if (map.getLayer(lid)) map.setLayoutProperty(lid, "visibility", vis);
  }
  applyEmbedLayerZoom(map, ov);
}

function removeMask(map: maplibregl.Map) {
  if (map.getLayer(`${MASK_SOURCE}-fill`)) map.removeLayer(`${MASK_SOURCE}-fill`);
  if (map.getSource(MASK_SOURCE)) map.removeSource(MASK_SOURCE);
}

function overlaysForMapBlock(
  mapBlock: MapBlock | null | undefined,
  overlays: MapOverlay[],
  visibleLayerIds?: string[] | null,
): MapOverlay[] {
  if (!mapBlock) {
    return overlays.filter((o) => o.visible !== false);
  }
  const stack = stackFromMap(mapBlock);
  const visIds = new Set(
    (visibleLayerIds != null
      ? visibleLayerIds
      : stack
          .filter((entry) => entry.visible !== false)
          .map((entry) => entry.projectLayerId)
    ).filter(Boolean),
  );
  const stackIds = stack.map((entry) => entry.projectLayerId).filter(Boolean);
  const ids = new Set(stackIds);
  const applyStackVis = (list: MapOverlay[]) =>
    list.map((overlay) => ({
      ...overlay,
      visible:
        overlay.visible !== false &&
        (!overlay.projectLayerId || visIds.has(overlay.projectLayerId)),
    }));
  const tagged = overlays.filter(
    (overlay) =>
      overlay.mapBlockId === mapBlock.id &&
      Boolean(overlay.projectLayerId && ids.has(overlay.projectLayerId)),
  );
  const sortByStack = (list: MapOverlay[]) => {
    const rank = new Map(stackIds.map((id, i) => [id, i]));
    return [...list].sort((a, b) => {
      if (a.kind === "markers" && b.kind !== "markers") return 1;
      if (b.kind === "markers" && a.kind !== "markers") return -1;
      const ra = rank.get(a.projectLayerId || "") ?? 0;
      const rb = rank.get(b.projectLayerId || "") ?? 0;
      return rb - ra;
    });
  };
  if (tagged.length) return sortByStack(applyStackVis(tagged));
  const anyTagged = overlays.some((o) => o.mapBlockId);
  if (!ids.size) return anyTagged ? [] : applyStackVis(overlays);
  const untagged = overlays.filter(
    (o) =>
      !o.mapBlockId && o.projectLayerId && ids.has(o.projectLayerId),
  );
  if (untagged.length) return sortByStack(applyStackVis(untagged));
  if (anyTagged) return [];
  const filtered = overlays.filter(
    (o) => o.projectLayerId && ids.has(o.projectLayerId),
  );
  return filtered.length
    ? sortByStack(applyStackVis(filtered))
    : applyStackVis(overlays.filter((o) => o.visible !== false));
}

const POINT_HIT_RADIUS_PX = 4;

function pointHitRadiusPx(ov: MapOverlay): number {
  const r = ov.style?.simple?.radius;
  const n = typeof r === "number" && Number.isFinite(r) && r > 0 ? r : 5;
  return Math.max(POINT_HIT_RADIUS_PX, n + 1);
}

/** Layout with the sort key left out when there is none: MapLibre rejects an undefined one. */
function lineSortLayout(
  style?: LayerStyleSpec | null,
): { "line-sort-key"?: maplibregl.ExpressionSpecification } {
  const key = lineSortKey(style);
  return key ? { "line-sort-key": key as maplibregl.ExpressionSpecification } : {};
}

function overlayInspectEligible(ov: MapOverlay): boolean {
  if (ov.visible === false) return false;
  if (ov.kind === "markers") return false;
  return true;
}

function overlayIsPointHit(ov: MapOverlay): boolean {
  if (ov.kind === "markers") return true;
  const g = ov.style?.geometry;
  if (g === "circle") return true;
  if (g === "fill" || g === "line" || g === "boundary") return false;
  const t = ov.data?.features?.find((f) => f.geometry)?.geometry?.type;
  return t === "Point" || t === "MultiPoint";
}

function overlaysTopFirst(overlays: MapOverlay[]): MapOverlay[] {
  const data = overlays.filter((o) => o.kind !== "markers");
  const markers = overlays.filter((o) => o.kind === "markers");
  return [...data, ...markers].reverse();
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

/** Workspace-style hit test: points get a padded radius; polygons use the pixel. */
function pickClickedOverlayFeature(
  map: maplibregl.Map,
  point: { x: number; y: number },
  overlays: MapOverlay[],
): { overlay: MapOverlay; hit: maplibregl.MapGeoJSONFeature } | null {
  for (const ov of overlaysTopFirst(overlays)) {
    if (!overlayInspectEligible(ov)) continue;
    if (!overlayIsPointHit(ov)) {
      const layers = [
        `${ov.id}-fill`,
        fillPatternLayerId(ov.id),
        `${ov.id}-line`,
      ].filter((id) => Boolean(map.getLayer(id)));
      if (!layers.length) continue;
      const hits = map.queryRenderedFeatures(
        [point.x, point.y] as maplibregl.PointLike,
        { layers },
      );
      if (hits.length) return { overlay: ov, hit: hits[0]! };
      continue;
    }
    const layers = [
      `${ov.id}-circle`,
      pointIconLayerId(ov.id),
      `${ov.id}-symbol`,
      `${ov.id}-label`,
    ].filter((id) => Boolean(map.getLayer(id)));
    if (!layers.length) continue;
    // Sized dots are tested at their drawn size, so a click beside a small one misses it.
    const largest = largestPointRadius(ov.style);
    const pad = largest ? largest + 3 : pointHitRadiusPx(ov);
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
    if (chosen) return { overlay: ov, hit: chosen };
  }
  return null;
}

/** High-resolution MapLibre preview for Design map embeds (export-ready). */
export const DesignMapEmbedPreview = forwardRef<DesignMapEmbedHandle, Props>(
  function DesignMapEmbedPreview(
    {
      mapBlock,
      camera,
      studyArea,
      overlays = [],
      visibleLayerIds,
      showLabels = true,
      hideOutsideStudyArea = false,
      interactive = false,
      className,
      onCameraCommit,
      captureSessionKey = null,
      autoFitStudyArea = false,
      animateCamera = false,
      onFeatureClick,
      onFeatureMiss,
      onCameraChange,
      suspendLayoutResize = false,
      fitStudyNonce = 0,
      preferCarto: preferCartoProp,
    },
    ref,
  ) {
    const preferCarto = preferCartoProp ?? mapUsesCarto(mapBlock);
    const [tileNote, setTileNote] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const interactiveRef = useRef(interactive);
  const commitRef = useRef(onCameraCommit);
  const studyRef = useRef(studyArea);
  const suspendResizeRef = useRef(suspendLayoutResize);
  suspendResizeRef.current = suspendLayoutResize;
  const resizePreserveRef = useRef<(() => void) | null>(null);
  const overlaysRef = useRef(overlays);
  const visibleLayerIdsRef = useRef(visibleLayerIds);
  const mapBlockRef = useRef(mapBlock);
  const onFeatureClickRef = useRef(onFeatureClick);
  const onFeatureMissRef = useRef(onFeatureMiss);
  const onCameraChangeRef = useRef(onCameraChange);
  const overlayIdsRef = useRef<Set<string>>(new Set());
  const autoFitRef = useRef(autoFitStudyArea);
  const animateCameraRef = useRef(animateCamera);
  /** Skip ease on the first camera apply after mount / map recreate. */
  const cameraApplyCountRef = useRef(0);
  /** Live Fit Map — don't restore the previous camera while fitBounds runs. */
  const fittingStudyRef = useRef(false);
  const fitGenRef = useRef(0);
  interactiveRef.current = interactive;
  commitRef.current = onCameraCommit;
  studyRef.current = studyArea;
  overlaysRef.current = overlays;
  visibleLayerIdsRef.current = visibleLayerIds;
  mapBlockRef.current = mapBlock;
  onFeatureClickRef.current = onFeatureClick;
  onFeatureMissRef.current = onFeatureMiss;
  onCameraChangeRef.current = onCameraChange;
  autoFitRef.current = autoFitStudyArea;
  animateCameraRef.current = animateCamera;

  useImperativeHandle(
    ref,
    () => ({
      zoomIn: () => mapRef.current?.zoomIn({ duration: 200 }),
      zoomOut: () => mapRef.current?.zoomOut({ duration: 200 }),
      fitBounds: (bbox, opts) => {
        const map = mapRef.current;
        if (!map) return;
        map.fitBounds(
          [
            [bbox[0], bbox[1]],
            [bbox[2], bbox[3]],
          ],
          {
            padding: opts?.padding ?? 56,
            duration: opts?.duration ?? 450,
            maxZoom: opts?.maxZoom ?? 16,
          },
        );
      },
    }),
    [],
  );

  const stackVisKey = mapBlock
    ? stackFromMap(mapBlock)
        .map((e) => `${e.projectLayerId}:${e.visible !== false}`)
        .join("|")
    : "";
  const overlayVisKey = [
    visibleLayerIds != null ? `ov:${visibleLayerIds.join("|")}` : "stack",
    overlays
      .map(
        (o) =>
          `${o.id}:${o.visible !== false}:${o.vectorMinZoom ?? ""}:${o.vectorMaxZoom ?? ""}`,
      )
      .join("|"),
  ].join("/");
  const scopedOverlays = useMemo(
    () => overlaysForMapBlock(mapBlock, overlays, visibleLayerIds),
    [mapBlock, overlays, stackVisKey, overlayVisKey],
  );

  /** Locked camera across frame resizes — never re-fit on container size change. */
  const lockedCameraRef = useRef<DesignMapCamera | null>(
    camera
      ? { center: camera.center, zoom: camera.zoom }
      : null,
  );

  useEffect(() => {
    if (!camera) return;
    lockedCameraRef.current = {
      center: [camera.center[0], camera.center[1]],
      zoom: camera.zoom,
    };
  }, [camera?.center?.[0], camera?.center?.[1], camera?.zoom]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const basemapId = mapBlock?.basemap || "positron";
    const initial =
      lockedCameraRef.current ||
      (camera
        ? { center: camera.center, zoom: camera.zoom }
        : { center: [-119.5, 37.5] as [number, number], zoom: 7 });

    const map = new maplibregl.Map({
      container: el,
      style: basemapStyleForMap(basemapId, showLabels, { preferCarto }),
      center: initial.center,
      zoom: initial.zoom,
      interactive: false,
      attributionControl: false,
      trackResize: false, // we own resize so we can preserve camera explicitly
      pixelRatio: DESIGN_MAP_PIXEL_RATIO,
      fadeDuration: 0,
      // Required so workflow/design export can snapshot the WebGL canvas.
      canvasContextAttributes: { preserveDrawingBuffer: true },
      transformRequest: mapLibreTransformRequest,
    });
    quietDroppedTileFetches(map);
    mapRef.current = map;
    cameraApplyCountRef.current = 0;

    const readCamera = (): DesignMapCamera => {
      const c = map.getCenter();
      return { center: [c.lng, c.lat], zoom: map.getZoom() };
    };

    /** Resize WebGL buffer — keep geographic camera; blur while CSS would stretch. */
    let resizeSettle = 0;
    let resizeGen = 0;
    const resizePreserveCamera = () => {
      if (suspendResizeRef.current) {
        el.dataset.resizing = "1";
        return;
      }
      el.dataset.resizing = "1";
      map.resize();
      if (fittingStudyRef.current) {
        el.dataset.resizing = "0";
        return;
      }
      const before = lockedCameraRef.current || readCamera();
      lockedCameraRef.current = before;
      map.jumpTo({ center: before.center, zoom: before.zoom });
      if (resizeSettle) window.clearTimeout(resizeSettle);
      const gen = ++resizeGen;
      resizeSettle = window.setTimeout(() => {
        resizeSettle = 0;
        const clear = () => {
          if (gen !== resizeGen) return;
          el.dataset.resizing = "0";
        };
        map.once("idle", clear);
        window.setTimeout(clear, 160);
      }, 80);
    };
    resizePreserveRef.current = resizePreserveCamera;

    const applyStudy = () => {
      // Study area stays a thin outline. Fit and the outside mask use the same shape.
      syncStudyOutline(map, studyRef.current);
    };

    const applyOverlays = () => {
      const list = overlaysForMapBlock(
        mapBlock,
        overlaysRef.current,
        visibleLayerIdsRef.current,
      );
      const nextIds = new Set(list.map((o) => o.id));
      for (const old of overlayIdsRef.current) {
        if (!nextIds.has(old)) removeOverlayLayers(map, old);
      }
      list.forEach((ov, i) => {
        const color = ov.color || OVERLAY_COLORS[i % OVERLAY_COLORS.length];
        syncOneOverlay(map, ov, color, camera?.zoom ?? map.getZoom());
      });
      enforceOverlayPaintOrder(map, list);
      overlayIdsRef.current = nextIds;
    };

    const fitDefaultOnce = () => {
      const fitTarget = studyRef.current;
      const bounds = boundsFromGeoJson(fitTarget);
      if (bounds && (autoFitRef.current || !camera)) {
        map.fitBounds(
          [
            [bounds[0], bounds[1]],
            [bounds[2], bounds[3]],
          ],
          { padding: 48, duration: 0, maxZoom: 14 },
        );
        const cam = readCamera();
        lockedCameraRef.current = cam;
        commitRef.current?.(cam);
        return;
      }
      if (lockedCameraRef.current || camera) {
        const cam = lockedCameraRef.current || {
          center: camera!.center,
          zoom: camera!.zoom,
        };
        lockedCameraRef.current = cam;
        map.jumpTo({ center: cam.center, zoom: cam.zoom });
        return;
      }
      const b = boundsFromGeoJson(studyRef.current);
      if (b) {
        map.fitBounds(
          [
            [b[0], b[1]],
            [b[2], b[3]],
          ],
          { padding: 48, duration: 0, maxZoom: 14 },
        );
      }
      const cam = readCamera();
      lockedCameraRef.current = cam;
      // Persist initial fit so later resizes / reloads keep this camera.
      commitRef.current?.(cam);
    };

    const attachExportMapRef = () => {
      const mapHost = el.classList.contains("maplibregl-map")
        ? el
        : el.querySelector(".maplibregl-map");
      if (mapHost) {
        (mapHost as HTMLElement & { __siMapLibreMap?: maplibregl.Map }).__siMapLibreMap =
          map;
      }
    };

    const onLoad = () => {
      attachExportMapRef();
      // Study first, then overlays — applyOverlays raises markers last.
      applyStudy();
      applyOverlays();
      fitDefaultOnce();
      resizePreserveCamera();
      if (interactiveRef.current) setMapInteractive(map, true);
      markDesignMapBusy(el);
    };
    if (map.isStyleLoaded()) onLoad();
    else map.once("load", onLoad);

    map.on("idle", () => {
      if (!el.isConnected) return;
      if (!designTilesSettled(map)) {
        markDesignMapBusy(el);
        return;
      }
      el.removeAttribute("data-map-warning");
      markDesignMapIdle(el);
    });

    const onMoveEnd = () => {
      if (!interactiveRef.current) return;
      const cam = readCamera();
      lockedCameraRef.current = cam;
      onCameraChangeRef.current?.(cam);
    };
    map.on("moveend", onMoveEnd);
    // Throttled live updates while dragging/zooming for scale bar.
    let moveRaf = 0;
    const onMove = () => {
      if (!interactiveRef.current || !onCameraChangeRef.current) return;
      if (moveRaf) return;
      moveRaf = window.requestAnimationFrame(() => {
        moveRaf = 0;
        onCameraChangeRef.current?.(readCamera());
      });
    };
    map.on("move", onMove);

    const onMapClick = (e: maplibregl.MapMouseEvent) => {
      if (!onFeatureClickRef.current && !onFeatureMissRef.current) return;
      const scoped = overlaysForMapBlock(
        mapBlockRef.current,
        overlaysRef.current,
        visibleLayerIdsRef.current,
      );
      const picked = pickClickedOverlayFeature(map, e.point, scoped);
      if (!picked) {
        onFeatureMissRef.current?.();
        return;
      }
      const { overlay: ov, hit } = picked;
      const props = (hit.properties || {}) as Record<string, unknown>;
      const rawIdx = props.__i;
      const featureIndex =
        typeof rawIdx === "number"
          ? rawIdx
          : typeof rawIdx === "string" && rawIdx !== ""
            ? Number(rawIdx)
            : undefined;
      onFeatureClickRef.current?.({
        projectLayerId: ov.projectLayerId || ov.id,
        properties: props,
        lngLat: [e.lngLat.lng, e.lngLat.lat],
        featureIndex: Number.isFinite(featureIndex) ? featureIndex : undefined,
        overlayId: ov.id,
      });
    };
    map.on("click", onMapClick);

    let resizeRaf = 0;
    const ro = new ResizeObserver(() => {
      if (suspendResizeRef.current) {
        el.dataset.resizing = "1";
        return;
      }
      // Blur sync on the observer callback so stretch never paints sharp.
      el.dataset.resizing = "1";
      if (resizeRaf) cancelAnimationFrame(resizeRaf);
      resizeRaf = requestAnimationFrame(() => {
        resizeRaf = 0;
        if (!mapRef.current) return;
        resizePreserveCamera();
      });
    });
    ro.observe(el);

    return () => {
      resizePreserveRef.current = null;
      if (resizeRaf) cancelAnimationFrame(resizeRaf);
      if (resizeSettle) window.clearTimeout(resizeSettle);
      ro.disconnect();
      map.off("moveend", onMoveEnd);
      map.off("move", onMove);
      if (moveRaf) window.cancelAnimationFrame(moveRaf);
      map.off("click", onMapClick);
      map.remove();
      mapRef.current = null;
      overlayIdsRef.current = new Set();
    };
    // Recreate only when map identity / basemap family changes — not on every camera tick.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapBlock?.basemap, mapBlock?.id]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const host = el.closest("[data-design-keep-alive]");
    if (!host) return;
    const bump = () => {
      if (host.getAttribute("data-design-keep-alive") !== "front") return 0;
      const map = mapRef.current;
      if (!map) return 0;
      return window.setTimeout(() => {
        try {
          map.resize();
        } catch {
          /* map removed */
        }
      }, 0);
    };
    let pending = bump();
    const obs = new MutationObserver(() => {
      if (pending) window.clearTimeout(pending);
      pending = bump();
    });
    obs.observe(host, {
      attributes: true,
      attributeFilter: ["data-design-keep-alive"],
    });
    return () => {
      obs.disconnect();
      if (pending) window.clearTimeout(pending);
    };
  }, [mapBlock?.basemap, mapBlock?.id]);

  const prevInteractive = useRef(false);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    setMapInteractive(map, interactive);
    if (prevInteractive.current && !interactive) {
      const c = map.getCenter();
      const cam: DesignMapCamera = {
        center: [c.lng, c.lat],
        zoom: map.getZoom(),
      };
      lockedCameraRef.current = cam;
      commitRef.current?.(cam);
    }
    prevInteractive.current = interactive;
  }, [interactive]);

  // After Docs resize preview ends, run one MapLibre resize to match the new box.
  useEffect(() => {
    if (suspendLayoutResize) return;
    resizePreserveRef.current?.();
  }, [suspendLayoutResize]);

  useEffect(() => {
    const map = mapRef.current;
    const el = containerRef.current;
    if (!map || !camera || !el) return;
    if (interactiveRef.current) return;
    // Workflow non-template rows fit to study bounds — don't fight with jumpTo.
    if (autoFitRef.current) return;
    markDesignMapBusy(el);
    lockedCameraRef.current = {
      center: [camera.center[0], camera.center[1]],
      zoom: camera.zoom,
    };
    const shouldEase =
      animateCameraRef.current && cameraApplyCountRef.current > 0;
    cameraApplyCountRef.current += 1;
    if (shouldEase) {
      map.stop();
      map.easeTo({
        center: camera.center,
        zoom: camera.zoom,
        duration: 1400,
        essential: true,
      });
      const onEnd = () => {
        map.off("moveend", onEnd);
      };
      map.once("moveend", onEnd);
      return () => {
        map.off("moveend", onEnd);
      };
    }
    map.jumpTo({ center: camera.center, zoom: camera.zoom });
  }, [camera?.center?.[0], camera?.center?.[1], camera?.zoom]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const apply = () =>
      applyBasemap(map, mapBlock?.basemap || "positron", showLabels, undefined, {
        preferCarto,
      });
    if (map.isStyleLoaded()) apply();
    else map.once("load", apply);
    return () => {
      map.off("load", apply);
    };
  }, [showLabels, mapBlock?.basemap, preferCarto]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const apply = () => syncStudyOutline(map, studyArea);
    if (map.isStyleLoaded()) apply();
    else map.once("load", apply);
    return () => {
      map.off("load", apply);
    };
  }, [studyArea, mapBlock]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const apply = () => {
      if (!hideOutsideStudyArea || !studyArea) {
        removeMask(map);
        return;
      }
      const holes = studyAreaMaskHoles(studyArea);
      if (!holes.length) {
        removeMask(map);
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
      const existing = map.getSource(MASK_SOURCE) as maplibregl.GeoJSONSource | undefined;
      if (existing) existing.setData(maskFc);
      else {
        map.addSource(MASK_SOURCE, { type: "geojson", data: maskFc });
        const beforeId =
          map.getLayer("study-area-fill")?.id ||
          map.getLayer("study-fill")?.id ||
          firstDataLayerId(map);
        map.addLayer(
          {
            id: `${MASK_SOURCE}-fill`,
            type: "fill",
            source: MASK_SOURCE,
            paint: {
              "fill-color": "#eef0f3",
              "fill-opacity": 0.92,
            },
          },
          beforeId,
        );
      }
      // Sit just above the raster basemap, under the study area and overlays.
      // moveLayer(id) with no beforeId jumps to the top and covers the basemap.
      try {
        const maskLayerId = `${MASK_SOURCE}-fill`;
        if (map.getLayer(maskLayerId)) {
          const beforeId = map
            .getStyle()
            ?.layers?.find(
              (layer) =>
                layer.id !== maskLayerId &&
                layer.id !== "basemap" &&
                layer.id !== "basemap-labels",
            )?.id;
          if (beforeId) map.moveLayer(maskLayerId, beforeId);
        }
      } catch {
        /* ignore */
      }
    };
    if (map.isStyleLoaded()) apply();
    else map.once("load", apply);
  }, [hideOutsideStudyArea, studyArea]);

  useEffect(() => {
    const map = mapRef.current;
    const el = containerRef.current;
    if (!map || !el) return;
    markDesignMapBusy(el);
    el.removeAttribute("data-map-warning");
    let loadTimer = 0;
    let clearTimer = 0;
    let release: (() => void) | null = null;
    const apply = () => {
      const list = scopedOverlays;
      const nextIds = new Set(list.map((o) => o.id));
      for (const old of overlayIdsRef.current) {
        if (!nextIds.has(old)) removeOverlayLayers(map, old);
      }
      list.forEach((ov, i) => {
        const color = ov.color || OVERLAY_COLORS[i % OVERLAY_COLORS.length];
        syncOneOverlay(map, ov, color, camera?.zoom ?? map.getZoom());
      });
      enforceOverlayPaintOrder(map, list);
      overlayIdsRef.current = nextIds;

      const fitTarget = studyArea || null;
      const bounds = boundsFromGeoJson(fitTarget);
      // Prefer live fitBounds for workflow non-template rows (reliable framing).
      if (bounds && autoFitStudyArea) {
        map.fitBounds(
          [
            [bounds[0], bounds[1]],
            [bounds[2], bounds[3]],
          ],
          { padding: 48, duration: 0, maxZoom: 12 },
        );
        const c = map.getCenter();
        lockedCameraRef.current = {
          center: [c.lng, c.lat],
          zoom: map.getZoom(),
        };
      } else if (
        camera &&
        !interactiveRef.current &&
        !fittingStudyRef.current
      ) {
        const prev = lockedCameraRef.current;
        const sameCamera =
          prev != null &&
          prev.zoom === camera.zoom &&
          prev.center[0] === camera.center[0] &&
          prev.center[1] === camera.center[1];
        lockedCameraRef.current = {
          center: [camera.center[0], camera.center[1]],
          zoom: camera.zoom,
        };
        // Another layer finishing its GeoJSON must not reload this map's tiles.
        if (!sameCamera) map.jumpTo({ center: camera.center, zoom: camera.zoom });
      }

      const started = performance.now();
      const settle = () => {
        if (!el.isConnected) return;
        if (loadTimer) window.clearInterval(loadTimer);
        loadTimer = 0;
        el.removeAttribute("data-map-warning");
        if (clearTimer) window.clearTimeout(clearTimer);
        clearTimer = window.setTimeout(() => setTileNote(null), 0);
        markDesignMapIdle(el);
      };
      release = () => {
        if (!el.isConnected || !designTilesSettled(map)) return;
        settle();
      };
      map.on("idle", release);
      // MapLibre does not emit idle again when the map is already idle.
      // A parent overlay refresh used to leave the export gate stuck at busy.
      if (designTilesSettled(map)) {
        clearTimer = window.setTimeout(release, 0);
      }
      loadTimer = window.setInterval(() => {
        if (!el.isConnected || el.getAttribute("data-map-idle") === "1") return;
        const snapshot = inspectMaps([map]);
        const tilesDone =
          snapshot.total > 0 && snapshot.pending === 0 && snapshot.failed === 0;
        if (designTilesSettled(map) || tilesDone) {
          settle();
          return;
        }
        const failed =
          snapshot.pending === 0 ? tileFailureMessage(snapshot) : null;
        const elapsed = performance.now() - started;
        if (failed || elapsed >= LARGE_LAYER_EXPORT_MS) {
          if (loadTimer) window.clearInterval(loadTimer);
          loadTimer = 0;
          el.setAttribute("data-map-warning", "1");
          const note = failed || "A layer on this map did not finish loading.";
          window.setTimeout(() => setTileNote(note), 0);
          return;
        }
        const progress = tileProgressLabel(snapshot);
        window.setTimeout(() => setTileNote(progress), 0);
      }, 400);
    };
    if (map.isStyleLoaded()) apply();
    else map.once("load", apply);
    return () => {
      map.off("load", apply);
      if (loadTimer) window.clearInterval(loadTimer);
      if (clearTimer) window.clearTimeout(clearTimer);
      if (release) map.off("idle", release);
    };
  }, [scopedOverlays, mapBlock, studyArea, camera, captureSessionKey, autoFitStudyArea]);

  useEffect(() => {
    if (!fitStudyNonce) return;
    const map = mapRef.current;
    const el = containerRef.current;
    if (!map || !el) return;
    const gen = ++fitGenRef.current;
    fittingStudyRef.current = true;
    markDesignMapBusy(el);

    let idleTimer = 0;
    let raf1 = 0;
    let raf2 = 0;
    let finished = false;
    let sizeRetries = 0;

    const finish = () => {
      if (finished || gen !== fitGenRef.current) return;
      finished = true;
      const c = map.getCenter();
      const cam: DesignMapCamera = {
        center: [c.lng, c.lat],
        zoom: map.getZoom(),
      };
      lockedCameraRef.current = cam;
      fittingStudyRef.current = false;
      commitRef.current?.(cam);
      if (el.isConnected) markDesignMapIdle(el);
    };

    const run = () => {
      if (gen !== fitGenRef.current) return;
      const bounds = boundsFromGeoJson(studyRef.current);
      if (!bounds) {
        fittingStudyRef.current = false;
        if (el.isConnected) markDesignMapIdle(el);
        return;
      }
      try {
        map.resize();
      } catch {
        /* ignore */
      }
      const box = map.getContainer();
      const width = box.clientWidth;
      const height = box.clientHeight;
      if (width < 32 || height < 32) {
        if (sizeRetries < 8) {
          sizeRetries += 1;
          idleTimer = window.setTimeout(run, 50);
        } else {
          fittingStudyRef.current = false;
          if (el.isConnected) markDesignMapIdle(el);
        }
        return;
      }
      const padding = fitStudyAreaPaddingPx({ width, height });
      map.stop();
      map.fitBounds(
        [
          [bounds[0], bounds[1]],
          [bounds[2], bounds[3]],
        ],
        { padding, duration: 0, essential: true },
      );
      map.once("idle", finish);
      idleTimer = window.setTimeout(finish, 500);
    };

    const start = () => {
      raf1 = window.requestAnimationFrame(() => {
        raf2 = window.requestAnimationFrame(run);
      });
    };

    if (map.isStyleLoaded()) start();
    else map.once("load", start);

    return () => {
      map.off("load", start);
      map.off("idle", finish);
      if (idleTimer) window.clearTimeout(idleTimer);
      if (raf1) window.cancelAnimationFrame(raf1);
      if (raf2) window.cancelAnimationFrame(raf2);
      if (gen === fitGenRef.current) fittingStudyRef.current = false;
    };
  }, [fitStudyNonce]);

  return (
    <div
      className={`relative overflow-hidden ${className || "h-full w-full"}`}
      style={{ touchAction: interactive ? "none" : undefined }}
    >
      <div
        ref={containerRef}
        className={`absolute inset-0 h-full w-full data-[resizing=1]:pointer-events-none data-[resizing=1]:blur-[2.5px] data-[resizing=1]:brightness-[0.98] ${
          interactive ? "cursor-grab active:cursor-grabbing" : ""
        }`}
        data-design-map-preview
        data-map-idle="0"
      />
      {tileNote ? (
        <div
          role="status"
          className={`pointer-events-none absolute inset-x-2 bottom-2 z-10 rounded px-2 py-1 text-center text-[11px] font-medium ring-1 ${
            tileNote.startsWith("Loading")
              ? "bg-white/95 text-zinc-700 ring-zinc-200"
              : "bg-amber-50/95 text-amber-950 ring-amber-200"
          }`}
        >
          {tileNote}
        </div>
      ) : null}
    </div>
  );
});

function setMapInteractive(map: maplibregl.Map, on: boolean) {
  const handlers = [
    map.dragPan,
    map.scrollZoom,
    map.boxZoom,
    map.dragRotate,
    map.keyboard,
    map.doubleClickZoom,
    map.touchZoomRotate,
  ];
  for (const h of handlers) {
    if (on) h.enable();
    else h.disable();
  }
}
