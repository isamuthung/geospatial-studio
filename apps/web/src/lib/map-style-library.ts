import type { Map as MapLibreMap } from "maplibre-gl";
import {
  assignDistinctColors,
  breaksFromClassBounds,
  categoricalColorExpression,
  graduatedColorExpression,
} from "@/lib/layer-symbology";
import type { LayerStyleSpec, SimpleStyle } from "@/lib/symbology-schema";
import {
  effectivePointFillColor,
  effectiveStyleIconId,
  pointGlyphIconSize,
  pointIconBackground,
  resolvePointIconColors,
} from "@/lib/symbology-schema";
import { ensureStylePointImage } from "@/lib/point-icons/map-icon";
import { resolvePointIcon } from "@/lib/point-icons/user-point-icons";
import {
  drawPolygonPatternImage,
  fillPatternImageId,
  patternNeedsImage,
  patternPixelRatio,
  patternZoomBand,
  type PatternZoomBand,
} from "@/lib/polygon-fills/map-pattern";
import { resolvePolygonFill } from "@/lib/polygon-fills/user-polygon-fills";

type MapLike = MapLibreMap;

export function fillPatternLayerId(ovId: string) {
  return `${ovId}-fill-pattern`;
}

export function pointIconLayerId(ovId: string) {
  return `${ovId}-pticon`;
}

type PatternBinding = {
  opacity: number;
  /** Image id, or a data-driven fill-pattern expression. Null removes the layer. */
  paint: (band: PatternZoomBand) => string | unknown[] | null;
};

const NONE_PATTERN = "polyfill:none";

const patternBindings = new WeakMap<MapLike, Map<string, PatternBinding>>();
const patternZoomHooked = new WeakSet<MapLike>();

function ensurePatternImage(
  map: MapLike,
  fillId: string,
  color: string,
  band: PatternZoomBand,
): string | null {
  const fill = resolvePolygonFill(fillId);
  if (!fill || !patternNeedsImage(fill.pattern)) return null;
  const imageId = fillPatternImageId(fill, color, band);
  if (!map.hasImage(imageId)) {
    const img = drawPolygonPatternImage(fill.pattern, color);
    if (!img) return null;
    map.addImage(imageId, img, { pixelRatio: patternPixelRatio(band) });
  }
  return imageId;
}

function hookPatternZoom(map: MapLike) {
  if (patternZoomHooked.has(map)) return;
  patternZoomHooked.add(map);
  map.on("zoom", () => {
    const bindings = patternBindings.get(map);
    if (!bindings || bindings.size === 0) return;
    const band = patternZoomBand(map.getZoom());
    for (const [ovId, binding] of bindings) {
      const layerId = fillPatternLayerId(ovId);
      if (!map.getLayer(layerId)) continue;
      const next = binding.paint(band);
      if (next == null) continue;
      try {
        map.setPaintProperty(layerId, "fill-pattern", next as never);
      } catch {
        /* ignore */
      }
    }
  });
}

function ensureNonePattern(map: MapLike): string {
  if (!map.hasImage(NONE_PATTERN)) {
    map.addImage(NONE_PATTERN, {
      width: 1,
      height: 1,
      data: new Uint8Array([0, 0, 0, 0]),
    });
  }
  return NONE_PATTERN;
}

function patternImageFor(
  map: MapLike,
  fillId: string | null | undefined,
  color: string,
  band: PatternZoomBand,
): string {
  const none = ensureNonePattern(map);
  if (!fillId) return none;
  return ensurePatternImage(map, fillId, color, band) || none;
}

function clearFillPattern(map: MapLike, ovId: string) {
  const bindings = patternBindings.get(map);
  bindings?.delete(ovId);
  const layerId = fillPatternLayerId(ovId);
  if (map.getLayer(layerId)) {
    try {
      map.removeLayer(layerId);
    } catch {
      /* ignore */
    }
  }
}

function paintPatternLayer(
  map: MapLike,
  ovId: string,
  opacity: number,
  paint: (band: PatternZoomBand) => string | unknown[] | null,
) {
  const layerId = fillPatternLayerId(ovId);
  const band = patternZoomBand(map.getZoom());
  const value = paint(band);
  const bindings = patternBindings.get(map) ?? new Map<string, PatternBinding>();
  patternBindings.set(map, bindings);
  if (value == null) {
    clearFillPattern(map, ovId);
    return;
  }
  bindings.set(ovId, { opacity, paint });
  hookPatternZoom(map);
  if (!map.getLayer(layerId)) {
    if (!map.getLayer(`${ovId}-fill`)) return;
    map.addLayer({
      id: layerId,
      type: "fill",
      source: ovId,
      filter: ["==", "$type", "Polygon"],
      paint: {
        "fill-pattern": value as never,
        "fill-opacity": opacity,
        "fill-antialias": true,
      },
    });
    return;
  }
  try {
    map.setPaintProperty(layerId, "fill-pattern", value as never);
    map.setPaintProperty(layerId, "fill-opacity", opacity);
  } catch {
    /* ignore */
  }
}

function applyFillPattern(
  map: MapLike,
  ovId: string,
  style: LayerStyleSpec | null | undefined,
) {
  const simple = style?.simple;
  const mode = style?.renderMode || style?.mode || "simple";
  const opacity = Math.max(
    0,
    Math.min(1, (simple?.fillOpacity ?? 0.7) * 0.92),
  );

  if (style?.geometry && style.geometry !== "fill") {
    clearFillPattern(map, ovId);
    return;
  }

  if (mode === "categorical" && style?.categorical?.field) {
    const cat = style.categorical;
    const fills = cat.valueFills || {};
    const named = Object.entries(fills).filter((entry) => Boolean(entry[1]));
    if (!named.length) {
      clearFillPattern(map, ovId);
      return;
    }
    paintPatternLayer(map, ovId, opacity, (band) => {
      const none = ensureNonePattern(map);
      const mapping: Record<string, string> = {};
      const sampled = assignDistinctColors(
        named.map(([name]) => name),
        cat.paletteId,
      );
      for (const [name, fillId] of named) {
        const fill = resolvePolygonFill(fillId);
        const tint =
          cat.colors?.[name] ||
          sampled[name] ||
          cat.defaultColor ||
          simple?.fillColor ||
          "#737373";
        mapping[name] = fill ? patternImageFor(map, fillId, tint, band) : none;
      }
      if (Object.values(mapping).every((id) => id === none)) return null;
      const expr = categoricalColorExpression(cat.field, mapping, none);
      return expr === none ? null : expr;
    });
    return;
  }

  if (mode === "graduated" && style?.graduated?.field) {
    const g = style.graduated;
    const slots = g.classFills || [];
    if (!slots.some(Boolean)) {
      clearFillPattern(map, ovId);
      return;
    }
    const breaks = g.classBounds?.length
      ? breaksFromClassBounds(
          g.classBounds,
          g.method === "equal" ? "exclusive" : "shared",
        )
      : g.breaks || [];
    if (!breaks.length) {
      clearFillPattern(map, ovId);
      return;
    }
    paintPatternLayer(map, ovId, opacity, (band) => {
      const none = ensureNonePattern(map);
      const images = (g.palette || []).map((color, i) =>
        patternImageFor(map, slots[i], color, band),
      );
      if (!images.some((id) => id !== none)) return null;
      return graduatedColorExpression(
        g.field,
        breaks,
        images.length ? images : [none],
        none,
        g.excludeValues,
      );
    });
    return;
  }

  if (mode !== "simple" && !(mode === "graduated" && !style?.graduated?.field)) {
    clearFillPattern(map, ovId);
    return;
  }

  const fillId = simple?.fillPatternId || null;
  const color = simple?.fillColor || "#525252";
  paintPatternLayer(map, ovId, opacity, (band) => {
    if (!fillId) return null;
    return ensurePatternImage(map, fillId, color, band);
  });
}

function applyPointIcon(map: MapLike, ovId: string, simple?: SimpleStyle) {
  const layerId = pointIconLayerId(ovId);
  const icon = resolvePointIcon(simple ? effectiveStyleIconId(simple) : null);
  if (!icon || !simple) {
    if (map.getLayer(layerId)) {
      try {
        map.removeLayer(layerId);
      } catch {
        /* ignore */
      }
    }
    return;
  }
  const { glyph } = resolvePointIconColors(simple);
  const iconSize = pointGlyphIconSize(simple);
  void ensureStylePointImage(map, icon, glyph).then((imageId) => {
    if (!map.getLayer(layerId)) {
      try {
        map.addLayer({
          id: layerId,
          type: "symbol",
          source: ovId,
          filter: ["==", "$type", "Point"],
          layout: {
            "icon-image": imageId,
            "icon-size": iconSize,
            "icon-allow-overlap": true,
            "icon-ignore-placement": true,
            "icon-anchor": "center",
          },
        });
      } catch {
        /* source may be gone */
      }
      return;
    }
    try {
      map.setLayoutProperty(layerId, "icon-image", imageId);
      map.setLayoutProperty(layerId, "icon-size", iconSize);
    } catch {
      /* ignore */
    }
  });
}

function hideCircleIfTransparentIcon(
  map: MapLike,
  ovId: string,
  simple?: SimpleStyle,
) {
  const circleId = `${ovId}-circle`;
  if (!map.getLayer(circleId) || !simple) return;
  const glyphId = effectiveStyleIconId(simple);
  const hide = Boolean(glyphId) && pointIconBackground(simple) === "none";
  const fillO = Math.max(0, Math.min(1, simple.fillOpacity ?? 0.72));
  const strokeO =
    simple.strokeEnabled === false || (simple.strokeWidth ?? 0) <= 0
      ? 0
      : Math.max(0, Math.min(1, simple.strokeOpacity ?? 1));
  try {
    map.setPaintProperty(circleId, "circle-opacity", hide ? 0 : fillO);
    map.setPaintProperty(circleId, "circle-stroke-opacity", hide ? 0 : strokeO);
    if (glyphId && !hide) {
      const { disc } = resolvePointIconColors(simple);
      map.setPaintProperty(circleId, "circle-color", disc);
    } else if (!glyphId) {
      map.setPaintProperty(
        circleId,
        "circle-color",
        effectivePointFillColor(simple),
      );
    }
  } catch {
    /* ignore */
  }
}

/** Live-map only: pattern + point glyph layers. Export bake stays color-only. */
export function applyOverlayLibraryChrome(
  map: MapLike,
  ovId: string,
  style: LayerStyleSpec | null | undefined,
) {
  const simple = style?.simple;
  applyFillPattern(map, ovId, style);
  applyPointIcon(map, ovId, simple);
  const mode = style?.renderMode || style?.mode;
  // Classified points keep the category color. The simple fill is only the fallback.
  if (mode === "categorical" || mode === "graduated" || mode === "bivariate") return;
  hideCircleIfTransparentIcon(map, ovId, simple);
}
