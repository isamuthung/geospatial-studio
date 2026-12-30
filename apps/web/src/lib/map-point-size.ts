import { sizesPointsByValue } from "@/lib/point-size-by-value";
import {
  defaultLayerStyle,
  type LayerStyleSpec,
} from "@/lib/symbology-schema";

/** Five map-chrome sizes. Index 2 (Medium) is the default. */
export const MAP_POINT_SIZE_PRESETS = [
  { key: 0, label: "Tiny", radius: 2 },
  { key: 1, label: "Small", radius: 3 },
  { key: 2, label: "Medium", radius: 4.5 },
  { key: 3, label: "Large", radius: 6 },
  { key: 4, label: "Huge", radius: 8.5 },
] as const;

export type MapPointSizePreset = (typeof MAP_POINT_SIZE_PRESETS)[number]["key"];

export const DEFAULT_MAP_POINT_SIZE_PRESET: MapPointSizePreset = 2;

export function normalizeMapPointSizePreset(
  raw: unknown,
): MapPointSizePreset {
  const n = Number(raw);
  if (n === 0 || n === 1 || n === 2 || n === 3 || n === 4) return n;
  return DEFAULT_MAP_POINT_SIZE_PRESET;
}

export function mapPointRadius(preset: MapPointSizePreset): number {
  return MAP_POINT_SIZE_PRESETS[preset].radius;
}

export function mapPointSizePresetFromRadius(
  radius: number | undefined,
): MapPointSizePreset | null {
  if (radius == null || !Number.isFinite(radius)) return null;
  const hit = MAP_POINT_SIZE_PRESETS.find((p) => p.radius === radius);
  return hit ? hit.key : null;
}

/** Factory defaults from older maps (and the current schema default of 5). */
export function isFactoryPointRadius(radius: number | undefined): boolean {
  if (radius == null || !Number.isFinite(radius)) return true;
  return radius === 3.5 || radius === 4 || radius === 5;
}

export function styleUsesAttributeRadius(style: LayerStyleSpec): boolean {
  if (sizesPointsByValue(style)) return true;
  const mode = style.renderMode || style.mode;
  const channel = style.graduated?.channel;
  return (
    (mode === "graduated" || mode === "bivariate") &&
    (channel === "radius" || channel === "both")
  );
}

export function layerCollectionLooksLikePoints(data: {
  features?: Array<{ geometry?: { type?: string } | null } | null>;
} | null | undefined): boolean {
  const feats = data?.features;
  if (!feats?.length) return false;
  let sawPoint = false;
  for (const f of feats) {
    const t = f?.geometry?.type;
    if (!t) continue;
    if (t === "Point" || t === "MultiPoint") {
      sawPoint = true;
      continue;
    }
    if (
      t === "LineString" ||
      t === "MultiLineString" ||
      t === "Polygon" ||
      t === "MultiPolygon"
    ) {
      return false;
    }
  }
  return sawPoint;
}

/**
 * Flatten displayed circle size to the map chrome preset.
 * Leaves attribute-sized graduated radius alone.
 * `forcePoints` retags mis-inferred fill styles (Sheets maps) as circles.
 */
export function applyMapPointSizeToStyle(
  style: LayerStyleSpec,
  radius: number,
  opts?: { forcePoints?: boolean },
): LayerStyleSpec {
  if (style.geometry === "line" || style.geometry === "boundary") {
    return style;
  }
  if (style.geometry === "fill" && !opts?.forcePoints) {
    return style;
  }
  if (styleUsesAttributeRadius(style)) {
    return style;
  }
  if (
    style.geometry &&
    style.geometry !== "circle" &&
    !opts?.forcePoints
  ) {
    return style;
  }
  const nextSimple = {
    ...style.simple,
    radius,
    radiusByZoom: undefined,
  };
  let categorical = style.categorical;
  if (categorical?.valueStyles) {
    const valueStyles: typeof categorical.valueStyles = {};
    for (const [key, st] of Object.entries(categorical.valueStyles)) {
      valueStyles[key] = { ...st, radius };
    }
    categorical = { ...categorical, valueStyles };
  }
  return {
    ...style,
    geometry: "circle",
    simple: nextSimple,
    ...(categorical ? { categorical } : {}),
  };
}

/** True when the map chrome Point size control may write this style. */
export function isSimplePointStyle(style: LayerStyleSpec): boolean {
  if (style.geometry === "fill" || style.geometry === "line" || style.geometry === "boundary") {
    return false;
  }
  if (styleUsesAttributeRadius(style)) return false;
  return !style.geometry || style.geometry === "circle";
}

/** Highlight Tiny–Huge from actual radii; null = mixed or custom. */
export function mapPointSizePresetFromStyles(
  styles: Record<string, LayerStyleSpec> | undefined,
  fallback: MapPointSizePreset,
): MapPointSizePreset | null {
  const radii: number[] = [];
  for (const st of Object.values(styles || {})) {
    if (!isSimplePointStyle(st)) continue;
    // Malformed / foreign style blobs (e.g. MapLibre paint-only) must not crash the workspace.
    radii.push(st.simple?.radius ?? 5);
  }
  if (!radii.length) return fallback;
  const first = radii[0];
  if (radii.some((r) => r !== first)) return null;
  return mapPointSizePresetFromRadius(first);
}

/** Circle symbology at a Tiny–Huge preset (Sheets → Add as Map). */
export function circleStyleForPointSize(
  preset: MapPointSizePreset,
  base?: LayerStyleSpec,
): LayerStyleSpec {
  const radius = mapPointRadius(normalizeMapPointSizePreset(preset));
  return applyMapPointSizeToStyle(base || defaultLayerStyle("circle"), radius, {
    forcePoints: true,
  });
}

/** Retag fill/unknown styles when the GeoJSON is points so chrome size can paint. */
export function coerceStyleForPointFeatures(
  style: LayerStyleSpec,
  inferredGeometry: string,
): LayerStyleSpec {
  if (inferredGeometry !== "circle") return style;
  if (style.geometry === "circle") return style;
  if (style.geometry === "line" || style.geometry === "boundary") return style;
  return {
    ...style,
    geometry: "circle",
    simple: {
      ...style.simple,
      radius: style.simple.radius ?? 5,
    },
  };
}

export function overlayLooksLikePoints(ov: {
  kind?: string;
  id?: string;
  projectLayerId?: string;
  style?: { geometry?: string };
  data?: {
    features?: Array<{ geometry?: { type?: string } | null } | null>;
  };
}): boolean {
  if (ov.kind === "markers") return false;
  if (ov.id?.startsWith("__")) return false;
  if (ov.style?.geometry === "circle") return true;
  if (ov.style?.geometry === "line" || ov.style?.geometry === "boundary") {
    return false;
  }
  return layerCollectionLooksLikePoints(ov.data);
}
