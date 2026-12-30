/** Deep Blue symbology schema — MapLibre expressions, no GeoJSON refetch. */

import {
  PLATFORM_DEFAULTS,
  liftHex,
  namedHex,
  platformSimpleColors,
  sequentialColors,
} from "@/lib/color-system";
import {
  PLAIN_POINT_ICON_ID,
  iconIdUsesBadge,
  isPlainPointIconId,
} from "@/lib/point-icon-kind";

export { PLAIN_POINT_ICON_ID, iconIdUsesBadge, isPlainPointIconId };

export type SymbologyRenderMode =
  | "simple"
  | "categorical"
  | "graduated"
  | "bivariate";

export type ClassificationMethod =
  | "jenks"
  | "quantile"
  | "equal"
  | "defined"
  | "stddev";

export type GraduatedChannel = "radius" | "color" | "both";

export type GeometryKind = "circle" | "line" | "fill" | "boundary";

export type SimpleStyle = {
  fillColor: string;
  fillOpacity: number;
  strokeColor: string;
  strokeWidth: number;
  strokeOpacity: number;
  /** When false, outlines are fully suppressed (cleaner polygon overlaps). */
  strokeEnabled?: boolean;
  /** Soft halo under the feature. Off until the user turns Glow on. */
  glowEnabled?: boolean;
  /** Halo color. Defaults to the stroke (or fill) when Glow is turned on. */
  glowColor?: string;
  /** 0–1. How far the rim extends outside the boundary. */
  glowIntensity?: number;
  /** 0–1 halo strength. Independent of fill and outline opacity. */
  glowOpacity?: number;
  radius?: number;
  /**
   * Optional MapLibre zoom stops for circle-radius:
   * [zoom, px, zoom, px, ...] — keeps statewide dots tiny, larger when zoomed in.
   */
  radiusByZoom?: number[];
  /** Style library point glyph (`pt-*`). `pt-circle` is treated as no icon. */
  iconId?: string | null;
  /**
   * Circle disc behind a complex glyph, or glyph only.
   * Ignored for the plain point and filled primitives.
   */
  iconBackground?: "circle" | "none";
  /** Glyph ink. When omitted, legacy styles use `fillColor` for the glyph. */
  iconColor?: string | null;
  /** Style library polygon fill (`poly-*`) — pattern overlays the fill color. */
  fillPatternId?: string | null;
};

/** Smallest circle-radius (px) that still keeps a library glyph readable. */
export const MIN_POINT_ICON_RADIUS = 10;

/** Real sprite id, or null for the normal MapLibre circle (`pt-circle` / empty). */
export function effectiveStyleIconId(
  simple: Pick<SimpleStyle, "iconId">,
): string | null {
  const id = simple.iconId;
  if (isPlainPointIconId(id)) return null;
  return id ?? null;
}

export function pointIconBackground(
  simple: Pick<SimpleStyle, "iconId" | "iconBackground">,
): "circle" | "none" {
  if (!iconIdUsesBadge(simple.iconId)) return "none";
  return simple.iconBackground === "none" ? "none" : "circle";
}

/** Fill for a normal (non-sprite) point, including leftover Circle-as-icon styles. */
export function effectivePointFillColor(simple: SimpleStyle): string {
  if (effectiveStyleIconId(simple)) return simple.fillColor;
  if (simple.iconId === PLAIN_POINT_ICON_ID && simple.iconColor) {
    return simple.iconColor;
  }
  return simple.fillColor;
}

/**
 * Split glyph vs disc color. Older styles tinted both with `fillColor`;
 * those become a white disc + the stored fill as the glyph.
 */
export function resolvePointIconColors(simple: SimpleStyle): {
  glyph: string;
  disc: string;
} {
  const fill = simple.fillColor || "#ffffff";
  if (simple.iconColor) {
    return { glyph: simple.iconColor, disc: fill };
  }
  if (effectiveStyleIconId(simple)) {
    return { glyph: fill, disc: "#ffffff" };
  }
  return { glyph: fill, disc: fill };
}

export function effectivePointIconRadius(simple: SimpleStyle): number {
  const r = Number(simple.radius);
  const base = Number.isFinite(r) && r > 0 ? r : 5;
  if (!effectiveStyleIconId(simple)) return base;
  return Math.max(base, MIN_POINT_ICON_RADIUS);
}

/** MapLibre circle-radius so the disc wraps the glyph. */
export function pointIconCircleRadius(simple: SimpleStyle): number {
  const r = effectivePointIconRadius(simple);
  if (!effectiveStyleIconId(simple) || pointIconBackground(simple) === "none") {
    return r;
  }
  return r * 1.35;
}

/** MapLibre `icon-size` (64px sprite @ pixelRatio 2 → 32px at 1). */
export function pointGlyphIconSize(simple: SimpleStyle): number {
  if (!effectiveStyleIconId(simple)) return 1;
  const r = effectivePointIconRadius(simple);
  return Math.max(0.85, Math.min(3, r / 12));
}

export type GraduatedStyle = {
  field: string;
  /** Second field for bivariate mode */
  field2?: string;
  method: ClassificationMethod;
  classes: number;
  channel: GraduatedChannel;
  palette: string[];
  breaks?: number[];
  /** Per-class [min, max] for graduated UI + defined intervals. */
  classBounds?: { lo: number; hi: number }[];
  /**
   * Text field (for example LRA / FRA / SRA). One class per distinct value.
   * Numeric classification uses `classBounds` instead.
   */
  valueClasses?: string[];
  /** Editable legend / class labels (one per class). */
  labels?: string[];
  /**
   * Polygon only. Per-class texture (`poly-*`). Empty slot = that class is
   * color only. A hatch is tinted with that class’s color.
   */
  classFills?: (string | null)[];
  /** Point size channel — MapLibre circle-radius stop values. */
  radiusMin?: number;
  radiusMax?: number;
  /** Bivariate class counts (defaults 3×3) */
  bivariateClassesX?: number;
  bivariateClassesY?: number;
  paletteId?: string;
  /** Dark end of the ramp sits on the last class instead of the first. */
  reversed?: boolean;
  bivariateColors?: string[];
  bivariateEdgesX?: number[];
  bivariateEdgesY?: number[];
  bivariateBreaksY?: number[];
  /** Display names for the bivariate legend axes. Empty means the field name. */
  bivariateLabelX?: string;
  bivariateLabelY?: string;
  legendTitle?: string;
  /** When true, the on-map legend keeps its swatches and drops the heading. */
  legendTitleHidden?: boolean;
  legendHidden?: boolean;
  defaultColor?: string;
  /**
   * Numeric sentinels / outliers excluded from classification and painted
   * with `defaultColor` (e.g. -999 nodata).
   */
  excludeValues?: number[];
};

/** Per unique-value paint when Distinct Hues is Custom. */
export type CategoricalValueStyle = {
  fillColor?: string;
  fillOpacity?: number;
  strokeColor?: string;
  strokeWidth?: number;
  strokeOpacity?: number;
  strokeEnabled?: boolean;
  radius?: number;
};

export type CategoricalStyle = {
  field: string;
  colors: Record<string, string>;
  defaultColor: string;
  /** Sequential / categorical family used to assign unique-value colors. */
  paletteId?: string;
  /** Dark end of the ramp sits on the last unique value instead of the first. */
  reversed?: boolean;
  /** Legend heading. Empty means the dataset name. */
  legendTitle?: string;
  /** When true, the on-map legend keeps its swatches and drops the heading. */
  legendTitleHidden?: boolean;
  legendHidden?: boolean;
  /** Family auto-shades; Custom maps each unique value’s fill and outline. */
  assignment?: "family" | "custom";
  /**
   * Polygon Distinct Hues. `color` is the family/custom ramp. `texture` assigns
   * one fill per unique value and does not mix with the color family.
   */
  fillKind?: "color" | "texture";
  /** Unique value → polygon fill id when `fillKind` is `texture`. */
  valueFills?: Record<string, string>;
  /** Overrides keyed by unique-value label (Custom). */
  valueStyles?: Record<string, CategoricalValueStyle>;
  /** Unique labels left out of the color classes. They keep the plain fill. */
  excludedValues?: string[];
  /** Legend text for a unique value. Empty means the value itself. */
  legendLabels?: Record<string, string>;
  /** Points only. Number field that sets the dot size, next to the colors. */
  sizeField?: string;
  /** Rising class edges for `sizeField`. */
  sizeBreaks?: number[];
  /** Smallest and largest dot radius in px. */
  sizeMin?: number;
  sizeMax?: number;
  /** Legend heading above the sizes. Empty means the field name. */
  sizeTitle?: string;
};

export type LayerStyleSpec = {
  mode: SymbologyRenderMode;
  /** Alias persisted for bivariate docs compatibility */
  renderMode?: SymbologyRenderMode;
  geometry: GeometryKind;
  simple: SimpleStyle;
  graduated?: GraduatedStyle;
  categorical?: CategoricalStyle;
  opacityMultiplier?: number;
};

export const DEFAULT_MAP_THEME = "deep-blue" as const;

/** Prefer sequentialColors() / PLATFORM_DEFAULTS — alias kept for callers. */
export const BLUE_SEQUENTIAL = sequentialColors(
  PLATFORM_DEFAULTS.sequential,
  5,
) as readonly string[];

export function defaultSimpleForGeometry(g: GeometryKind): SimpleStyle {
  const { fill, stroke } = platformSimpleColors();
  switch (g) {
    case "circle":
      return {
        fillColor: fill,
        fillOpacity: 0.72,
        strokeColor: "#ffffff",
        strokeWidth: 0.8,
        strokeOpacity: 1,
        strokeEnabled: false,
        radius: 5,
      };
    case "line":
      return {
        fillColor: fill,
        fillOpacity: 0,
        strokeColor: fill,
        strokeWidth: 1.75,
        strokeOpacity: 0.95,
        strokeEnabled: true,
      };
    case "boundary":
      return {
        fillColor: fill,
        fillOpacity: 0,
        strokeColor: fill,
        strokeWidth: 1.75,
        strokeOpacity: 0.95,
        strokeEnabled: true,
      };
    case "fill":
    default:
      return {
        fillColor: fill,
        fillOpacity: 0.5,
        strokeColor: stroke,
        strokeWidth: 0.75,
        strokeOpacity: 0.8,
        strokeEnabled: true,
      };
  }
}

export function defaultLayerStyle(geometry: GeometryKind = "fill"): LayerStyleSpec {
  return {
    mode: "simple",
    geometry,
    simple: defaultSimpleForGeometry(geometry),
    graduated: {
      field: "",
      method: "equal",
      classes: 5,
      channel: geometry === "circle" ? "radius" : "color",
      palette: sequentialColors(PLATFORM_DEFAULTS.sequential, 5),
      paletteId: PLATFORM_DEFAULTS.sequential,
    },
    opacityMultiplier: 1,
  };
}

/** Display / sync opacity for a layer style (fill or stroke, depending on geometry). */
export function opacityFromStyle(style: LayerStyleSpec): number {
  const g = style.geometry;
  if (g === "line" || g === "boundary") {
    return clamp01(style.simple.strokeOpacity ?? 1);
  }
  return clamp01(style.simple.fillOpacity ?? 1);
}

/**
 * Write opacity into the style fields the renderer uses.
 * Keeps opacityMultiplier at 1 so it never double-dims with fillOpacity.
 */
export function applyOpacityToStyle(
  style: LayerStyleSpec,
  opacity: number,
): LayerStyleSpec {
  const o = clamp01(opacity);
  const g = style.geometry;
  if (g === "line" || g === "boundary") {
    return {
      ...style,
      opacityMultiplier: 1,
      simple: { ...style.simple, strokeOpacity: o },
    };
  }
  return {
    ...style,
    opacityMultiplier: 1,
    simple: { ...style.simple, fillOpacity: o },
  };
}

function clamp01(n: number): number {
  if (!Number.isFinite(n)) return 1;
  return Math.min(1, Math.max(0, n));
}

/** MapLibre / GeoJSON type → style geometry. */
export function inferGeometryKind(
  geomType: string | null | undefined,
): GeometryKind {
  const t = (geomType || "").toLowerCase();
  if (t.includes("point")) return "circle";
  if (t.includes("line")) return "line";
  if (t.includes("polygon")) return "fill";
  return "fill";
}

/** Layer chip / tools kind (`point`|`line`|`polygon`|`boundary`) → style geometry. */
export function styleGeometryFromLayerKind(
  kind: string | null | undefined,
): GeometryKind {
  const k = (kind || "").toLowerCase();
  if (k.includes("point") || k === "circle") return "circle";
  if (k.includes("line") && !k.includes("boundary")) return "line";
  if (k.includes("boundary")) return "boundary";
  if (k.includes("poly") || k === "fill") return "fill";
  return "fill";
}

/** True when a layer kind is polygon/fill (unknown kinds are not polygons). */
export function isPolygonLayerKind(kind: string | null | undefined): boolean {
  const k = (kind || "").toLowerCase();
  if (!k) return false;
  if (k.includes("point") || k === "circle") return false;
  if (k.includes("line") && !k.includes("boundary")) return false;
  return k.includes("poly") || k === "fill" || k.includes("boundary");
}

/** True when a layer is point/circle (mixed / unknown are not points). */
export function isPointLayerKind(kind: string | null | undefined): boolean {
  const k = (kind || "").toLowerCase();
  if (!k) return false;
  return k.includes("point") || k === "circle";
}

export function geometryKindLabel(g: GeometryKind): string {
  switch (g) {
    case "circle":
      return "Point";
    case "line":
      return "Line";
    case "boundary":
      return "Boundary";
    case "fill":
    default:
      return "Polygon";
  }
}

/** Compact uppercase chip for symbology ribbon (POINTS / LINE / POLYGON). */
export function geometryKindChip(g: GeometryKind): string {
  switch (g) {
    case "circle":
      return "POINTS";
    case "line":
      return "LINE";
    case "boundary":
      return "BOUNDARY";
    case "fill":
    default:
      return "POLYGON";
  }
}

export function geometryKindHint(g: GeometryKind): string {
  switch (g) {
    case "circle":
      return "Markers — fill and size (outline off by default)";
    case "line":
      return "Paths — stroke color and width";
    case "boundary":
      return "Outline — stroke color and width (no fill by default)";
    case "fill":
    default:
      return "Areas — fill color with a thin outline so neighbors stay distinct";
  }
}

/**
 * One-shot upgrade for styles still on the prior light/small defaults so
 * existing maps pick up darker blue + larger points without a symbology reset.
 */
export function migrateLegacyDefaultLayerStyle(
  style: LayerStyleSpec,
): LayerStyleSpec {
  const simple = { ...style.simple };
  let changed = false;
  if (simple.radius === 3.5 || simple.radius === 4) {
    simple.radius = 5;
    changed = true;
  }
  const oldLifted = liftHex(
    namedHex(PLATFORM_DEFAULTS.accent),
    0.18,
  ).toLowerCase();
  const oldRaw = namedHex(PLATFORM_DEFAULTS.accent).toLowerCase();
  const { fill, stroke } = platformSimpleColors();
  const fc = (simple.fillColor || "").toLowerCase();
  const sc = (simple.strokeColor || "").toLowerCase();
  if (fc === oldLifted || fc === oldRaw) {
    simple.fillColor = fill;
    changed = true;
  }
  if (sc === oldLifted || sc === oldRaw) {
    simple.strokeColor =
      style.geometry === "line" || style.geometry === "boundary" ? fill : stroke;
    changed = true;
  }
  if (style.geometry === "circle" && simple.fillOpacity === 0.55) {
    simple.fillOpacity = 0.72;
    changed = true;
  }
  if (style.geometry === "fill" && simple.fillOpacity === 0.42) {
    simple.fillOpacity = 0.5;
    changed = true;
  }
  // Prior fill default hid outlines (strokeEnabled false, 0.5px / 0.55 opacity).
  // Turn those factory styles on so adjacent polygons stay readable.
  if (
    style.geometry === "fill" &&
    simple.strokeEnabled === false &&
    simple.strokeWidth === 0.5 &&
    simple.strokeOpacity === 0.55
  ) {
    simple.strokeEnabled = true;
    simple.strokeWidth = 0.75;
    simple.strokeOpacity = 0.8;
    changed = true;
  }
  // Prior circle default painted a white 0.8px ring. Turn that factory
  // outline off; keep width so Symbology → Outline can restore it.
  if (
    style.geometry === "circle" &&
    simple.strokeEnabled !== false &&
    (simple.strokeColor || "").toLowerCase() === "#ffffff" &&
    (simple.strokeWidth === 0.8 || simple.strokeWidth === 0.6) &&
    (simple.strokeOpacity === 1 || simple.strokeOpacity === undefined)
  ) {
    simple.strokeEnabled = false;
    changed = true;
  }
  // Circle-as-icon left a white disc + gold sprite. Treat as a normal point.
  if (simple.iconId === PLAIN_POINT_ICON_ID) {
    if (simple.iconColor) simple.fillColor = simple.iconColor;
    simple.iconId = null;
    simple.iconColor = null;
    simple.iconBackground = undefined;
    changed = true;
  }
  return changed ? { ...style, simple } : style;
}
