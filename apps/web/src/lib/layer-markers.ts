/**
 * Condition / extreme-based map markers for a stack layer.
 * Stored per map card so Design embeds follow the bound map.
 */

import type { Geometry } from "geojson";

import {
  liftHex,
  namedHex,
  platformAccentHex,
} from "@/lib/color-system";
import {
  applyLayerCondition,
  emptyCondition,
  type FeatureCollection,
  type GeoJsonFeature,
  type LayerCondition,
} from "@/lib/layer-filter";

export type MarkerIconKind = "pin" | "circle" | "star" | "diamond" | "flag";

export type LayerMarkerStyle = {
  icon: MarkerIconKind;
  color: string;
  /** Approximate icon height in screen pixels (MapLibre icon-size scales from base). */
  size: number;
  outlineColor?: string;
  outlineWidth?: number;
  /** Optional property to show as text under the icon. */
  labelField?: string | null;
  labelColor?: string;
  /** Soft pill behind the label so text stays readable on busy maps. Default on. */
  labelBubble?: boolean;
  labelBubbleColor?: string;
  /** Halo width when bubble is off (or extra contrast). */
  labelHaloWidth?: number;
};

export type LayerMarkerExtreme = {
  field: string;
  which: "max" | "min";
  /** How many extremes to mark (default 1). */
  limit: number;
};

export type LayerMarkerRule = {
  id: string;
  title: string;
  enabled: boolean;
  /** Filter features with attribute rules, or pick min/max of a field. */
  mode: "condition" | "extreme";
  condition: LayerCondition;
  extreme: LayerMarkerExtreme;
  style: LayerMarkerStyle;
};

export type LayerMarkersConfig = {
  /** Master visibility for all markers on this layer (stack toggle). */
  visible: boolean;
  rules: LayerMarkerRule[];
};

/** Keyed by projectLayerId on a MapBlock. */
export type LayerMarkersByLayer = Record<string, LayerMarkersConfig>;

export const MARKER_ICON_OPTIONS: { id: MarkerIconKind; label: string }[] = [
  { id: "pin", label: "Pin" },
  { id: "circle", label: "Circle" },
  { id: "star", label: "Star" },
  { id: "diamond", label: "Diamond" },
  { id: "flag", label: "Flag" },
];

export const MARKER_COLOR_PRESETS = [
  liftHex(namedHex("tomato"), 0.22),
  liftHex(namedHex("tangerine"), 0.22),
  liftHex(namedHex("banana"), 0.18),
  liftHex(namedHex("pistachio"), 0.22),
  liftHex(namedHex("peacock"), 0.22),
  liftHex(namedHex("cobalt"), 0.22),
  liftHex(namedHex("wisteria"), 0.18),
  liftHex(namedHex("cherry-blossom"), 0.22),
  liftHex(namedHex("graphite"), 0.28),
];

export function defaultMarkerStyle(): LayerMarkerStyle {
  return {
    icon: "pin",
    color: platformAccentHex(),
    size: 28,
    outlineColor: "#ffffff",
    outlineWidth: 2,
    labelField: null,
    labelColor: "#18181b",
    labelBubble: true,
    labelBubbleColor: "#ffffff",
    labelHaloWidth: 1.5,
  };
}

export function emptyMarkerRule(partial?: Partial<LayerMarkerRule>): LayerMarkerRule {
  return {
    id: `mk-${Math.random().toString(36).slice(2, 9)}`,
    title: "Marker",
    enabled: true,
    mode: "extreme",
    condition: emptyCondition(),
    extreme: { field: "", which: "max", limit: 1 },
    style: defaultMarkerStyle(),
    ...partial,
  };
}

export function emptyMarkersConfig(): LayerMarkersConfig {
  return { visible: true, rules: [] };
}

export function normalizeMarkersConfig(
  raw: unknown,
): LayerMarkersConfig | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const rulesRaw = Array.isArray(r.rules) ? r.rules : [];
  const rules: LayerMarkerRule[] = [];
  for (const item of rulesRaw) {
    if (!item || typeof item !== "object") continue;
    const m = item as Record<string, unknown>;
    const styleRaw =
      m.style && typeof m.style === "object"
        ? (m.style as Record<string, unknown>)
        : {};
    const extremeRaw =
      m.extreme && typeof m.extreme === "object"
        ? (m.extreme as Record<string, unknown>)
        : {};
    const condition =
      m.condition && typeof m.condition === "object"
        ? (m.condition as LayerCondition)
        : emptyCondition();
    const icon = String(styleRaw.icon || "pin") as MarkerIconKind;
    rules.push({
      id: String(m.id || `mk-${Math.random().toString(36).slice(2, 9)}`),
      title: String(m.title || "Marker"),
      enabled: m.enabled !== false,
      mode: m.mode === "condition" ? "condition" : "extreme",
      condition,
      extreme: {
        field: String(extremeRaw.field || ""),
        which: extremeRaw.which === "min" ? "min" : "max",
        limit: Math.max(1, Math.min(50, Number(extremeRaw.limit) || 1)),
      },
      style: {
        icon: MARKER_ICON_OPTIONS.some((o) => o.id === icon) ? icon : "pin",
        color: String(styleRaw.color || "#dc2626"),
        size: Math.max(12, Math.min(64, Number(styleRaw.size) || 28)),
        outlineColor: String(styleRaw.outlineColor || "#ffffff"),
        outlineWidth: Math.max(0, Math.min(6, Number(styleRaw.outlineWidth) || 2)),
        labelField: styleRaw.labelField
          ? String(styleRaw.labelField)
          : null,
        labelColor: String(styleRaw.labelColor || "#18181b"),
        labelBubble: styleRaw.labelBubble !== false,
        labelBubbleColor: String(styleRaw.labelBubbleColor || "#ffffff"),
        labelHaloWidth: Math.max(
          0,
          Math.min(8, Number(styleRaw.labelHaloWidth) || 1.5),
        ),
      },
    });
  }
  return { visible: r.visible !== false, rules };
}

export function normalizeLayerMarkersByLayer(
  raw: unknown,
): LayerMarkersByLayer | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const out: LayerMarkersByLayer = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const cfg = normalizeMarkersConfig(v);
    if (cfg) out[k] = cfg;
  }
  return out;
}

function numProp(props: Record<string, unknown> | null | undefined, field: string): number | null {
  if (!field || !props) return null;
  const n = Number(props[field]);
  return Number.isFinite(n) ? n : null;
}

/** Pick features matching a marker rule. */
export function featuresForMarkerRule(
  fc: FeatureCollection | null | undefined,
  rule: LayerMarkerRule,
): GeoJsonFeature[] {
  if (!fc?.features?.length || !rule.enabled) return [];
  if (rule.mode === "condition") {
    return applyLayerCondition(fc, rule.condition).features;
  }
  const field = rule.extreme.field.trim();
  if (!field) return [];
  const scored = fc.features
    .map((f, i) => ({
      f,
      i,
      n: numProp(f.properties as Record<string, unknown> | null, field),
    }))
    .filter((x) => x.n != null) as {
    f: GeoJsonFeature;
    i: number;
    n: number;
  }[];
  if (!scored.length) return [];
  scored.sort((a, b) =>
    rule.extreme.which === "min" ? a.n - b.n : b.n - a.n,
  );
  const limit = Math.max(1, rule.extreme.limit || 1);
  return scored.slice(0, limit).map((x) => x.f);
}

function ringCentroid(ring: number[][]): [number, number] | null {
  if (!ring?.length) return null;
  let a = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [x1, y1] = ring[j]!;
    const [x2, y2] = ring[i]!;
    const f = x1 * y2 - x2 * y1;
    a += f;
    cx += (x1 + x2) * f;
    cy += (y1 + y2) * f;
  }
  a *= 0.5;
  if (Math.abs(a) < 1e-12) {
    const xs = ring.map((p) => p[0]!);
    const ys = ring.map((p) => p[1]!);
    return [
      (Math.min(...xs) + Math.max(...xs)) / 2,
      (Math.min(...ys) + Math.max(...ys)) / 2,
    ];
  }
  return [cx / (6 * a), cy / (6 * a)];
}

/** Representative lng/lat for a feature (point, or centroid of line/polygon). */
export function featureAnchor(geom: Geometry | null | undefined): [number, number] | null {
  if (!geom) return null;
  switch (geom.type) {
    case "Point":
      return geom.coordinates as [number, number];
    case "MultiPoint":
      return (geom.coordinates[0] as [number, number]) || null;
    case "LineString": {
      const c = geom.coordinates;
      if (!c.length) return null;
      const mid = c[Math.floor(c.length / 2)]!;
      return [mid[0]!, mid[1]!];
    }
    case "MultiLineString": {
      const line = geom.coordinates[0];
      if (!line?.length) return null;
      const mid = line[Math.floor(line.length / 2)]!;
      return [mid[0]!, mid[1]!];
    }
    case "Polygon":
      return ringCentroid(geom.coordinates[0] || []);
    case "MultiPolygon": {
      const poly = geom.coordinates[0];
      return poly ? ringCentroid(poly[0] || []) : null;
    }
    default:
      return null;
  }
}

/** Point FeatureCollection for a single marker rule (one point per matched feature). */
export function markerPointsForRule(
  fc: FeatureCollection | null | undefined,
  rule: LayerMarkerRule,
): FeatureCollection {
  const feats = featuresForMarkerRule(fc, rule);
  const features: GeoJsonFeature[] = [];
  for (const f of feats) {
    const anchor = featureAnchor(f.geometry);
    if (!anchor) continue;
    const props = { ...(f.properties || {}) };
    if (rule.style.labelField && props[rule.style.labelField] != null) {
      props.__markerLabel = String(props[rule.style.labelField]);
    }
    features.push({
      type: "Feature",
      geometry: { type: "Point", coordinates: anchor },
      properties: props,
    });
  }
  return { type: "FeatureCollection", features };
}

export function markerIconImageId(style: LayerMarkerStyle): string {
  const c = style.color.replace(/[^a-zA-Z0-9]/g, "");
  const o = (style.outlineColor || "fff").replace(/[^a-zA-Z0-9]/g, "");
  return `si-mk-${style.icon}-${c}-${o}-${Math.round(style.size)}-${Math.round(style.outlineWidth || 0)}`;
}

/** Sync canvas → ImageData for MapLibre `addImage` (canvas-drawn → exports cleanly). */
export function renderMarkerIconImageData(style: LayerMarkerStyle): {
  width: number;
  height: number;
  data: Uint8Array;
} {
  const scale = 2;
  const base = Math.max(16, style.size);
  const w = Math.round(base * scale);
  const h =
    style.icon === "pin" || style.icon === "flag"
      ? Math.round(base * 1.35 * scale)
      : w;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    return { width: 1, height: 1, data: new Uint8Array([0, 0, 0, 0]) };
  }
  const color = style.color || "#dc2626";
  const outline = style.outlineColor || "#ffffff";
  const ow = Math.max(0, (style.outlineWidth ?? 2) * scale);

  ctx.clearRect(0, 0, w, h);
  ctx.lineJoin = "round";
  ctx.lineCap = "round";

  if (style.icon === "pin") {
    const cx = w / 2;
    const cy = h * 0.38;
    const r = w * 0.28;
    ctx.beginPath();
    ctx.moveTo(cx, h * 0.92);
    ctx.quadraticCurveTo(cx + r * 1.15, cy + r * 0.55, cx + r, cy);
    ctx.arc(cx, cy, r, 0.15 * Math.PI, 0.85 * Math.PI, true);
    ctx.quadraticCurveTo(cx - r * 1.15, cy + r * 0.55, cx, h * 0.92);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    if (ow > 0) {
      ctx.strokeStyle = outline;
      ctx.lineWidth = ow;
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.38, 0, Math.PI * 2);
    ctx.fillStyle = outline;
    ctx.fill();
  } else if (style.icon === "circle") {
    const cx = w / 2;
    const cy = h / 2;
    const r = w * 0.36;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    if (ow > 0) {
      ctx.strokeStyle = outline;
      ctx.lineWidth = ow;
      ctx.stroke();
    }
  } else if (style.icon === "diamond") {
    const cx = w / 2;
    const cy = h / 2;
    const r = w * 0.38;
    ctx.beginPath();
    ctx.moveTo(cx, cy - r);
    ctx.lineTo(cx + r, cy);
    ctx.lineTo(cx, cy + r);
    ctx.lineTo(cx - r, cy);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    if (ow > 0) {
      ctx.strokeStyle = outline;
      ctx.lineWidth = ow;
      ctx.stroke();
    }
  } else if (style.icon === "star") {
    const cx = w / 2;
    const cy = h / 2;
    const spikes = 5;
    const outer = w * 0.4;
    const inner = outer * 0.42;
    ctx.beginPath();
    for (let i = 0; i < spikes * 2; i++) {
      const rad = (Math.PI / spikes) * i - Math.PI / 2;
      const r = i % 2 === 0 ? outer : inner;
      const x = cx + Math.cos(rad) * r;
      const y = cy + Math.sin(rad) * r;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    if (ow > 0) {
      ctx.strokeStyle = outline;
      ctx.lineWidth = ow;
      ctx.stroke();
    }
  } else {
    // flag
    const poleX = w * 0.28;
    ctx.fillStyle = outline;
    ctx.fillRect(poleX - scale, h * 0.12, scale * 2, h * 0.78);
    ctx.beginPath();
    ctx.moveTo(poleX, h * 0.14);
    ctx.lineTo(w * 0.82, h * 0.28);
    ctx.lineTo(poleX, h * 0.44);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    if (ow > 0) {
      ctx.strokeStyle = outline;
      ctx.lineWidth = ow;
      ctx.stroke();
    }
  }

  const imageData = ctx.getImageData(0, 0, w, h);
  return {
    width: w,
    height: h,
    data: new Uint8Array(imageData.data.buffer.slice(0)),
  };
}

export function ensureMapMarkerImage(
  map: {
    hasImage: (id: string) => boolean;
    addImage: (
      id: string,
      image: { width: number; height: number; data: Uint8Array },
      opts?: {
        pixelRatio?: number;
        content?: [number, number, number, number];
        stretchX?: [number, number][];
        stretchY?: [number, number][];
      },
    ) => void;
  },
  style: LayerMarkerStyle,
): string {
  const id = markerIconImageId(style);
  if (map.hasImage(id)) return id;
  const img = renderMarkerIconImageData(style);
  map.addImage(id, img, { pixelRatio: 2 });
  return id;
}

export function markerLabelBubbleImageId(color: string): string {
  const c = (color || "ffffff").replace(/[^a-zA-Z0-9]/g, "");
  return `si-mk-lbl-bubble-${c}`;
}

/** Stretchable rounded pill for MapLibre icon-text-fit label backgrounds. */
export function ensureMarkerLabelBubbleImage(
  map: {
    hasImage: (id: string) => boolean;
    addImage: (
      id: string,
      image: { width: number; height: number; data: Uint8Array },
      opts?: {
        pixelRatio?: number;
        content?: [number, number, number, number];
        stretchX?: [number, number][];
        stretchY?: [number, number][];
      },
    ) => void;
  },
  color = "#ffffff",
): string {
  // Version bump forces a fresh image when padding/geometry changes.
  const id = `${markerLabelBubbleImageId(color)}-v2`;
  if (map.hasImage(id)) return id;
  const scale = 2;
  // Compact base — icon-text-fit stretches the middle; keep corners tight.
  const w = 24 * scale;
  const h = 14 * scale;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    map.addImage(id, { width: 1, height: 1, data: new Uint8Array([0, 0, 0, 0]) });
    return id;
  }
  const r = 4 * scale;
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = color || "#ffffff";
  ctx.beginPath();
  ctx.moveTo(r, 0);
  ctx.lineTo(w - r, 0);
  ctx.quadraticCurveTo(w, 0, w, r);
  ctx.lineTo(w, h - r);
  ctx.quadraticCurveTo(w, h, w - r, h);
  ctx.lineTo(r, h);
  ctx.quadraticCurveTo(0, h, 0, h - r);
  ctx.lineTo(0, r);
  ctx.quadraticCurveTo(0, 0, r, 0);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = "rgba(24,24,27,0.14)";
  ctx.lineWidth = Math.max(1, scale * 0.75);
  ctx.stroke();
  const imageData = ctx.getImageData(0, 0, w, h);
  // Content inset ≈ 2–3px logical so the pill hugs the glyphs.
  const insetX = 3 * scale;
  const insetY = 2 * scale;
  map.addImage(
    id,
    {
      width: w,
      height: h,
      data: new Uint8Array(imageData.data.buffer.slice(0)),
    },
    {
      pixelRatio: 2,
      content: [insetX, insetY, w - insetX, h - insetY],
      stretchX: [[insetX, w - insetX]],
      stretchY: [[insetY, h - insetY]],
    },
  );
  return id;
}
