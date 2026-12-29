import { platformSimpleColors } from "@/lib/color-system/palettes";
import {
  defaultLayerStyle,
  styleGeometryFromLayerKind,
  type GeometryKind,
  type LayerStyleSpec,
} from "@/lib/symbology-schema";

/** Mirrors apps/api/app/viewport_tiles.py. The API field tile_min_zoom wins for individual features. */
export const VIEWPORT_OVERVIEW_MIN_ZOOM = 0;

/** Mirrors apps/api/app/viewport_tiles.py. The API field tile_min_zoom wins. */
export const VIEWPORT_TILE_MIN_ZOOM: Record<"point" | "line" | "polygon", number> = {
  point: 11,
  line: 12,
  polygon: 13,
};

/**
 * First zoom that draws the simplified squares.
 * Below this, a few huge squares would cover the whole study area.
 */
export const POLYGON_SQUARE_MIN_ZOOM = 7;

/** First zoom that asks for parcel squares. Wider views reuse these. */
export const POLYGON_SQUARE_TILE_ZOOM = 8;

/** Last square zoom. The next zoom draws each feature. Detailed is one zoom sooner. */
export function polygonFeatureZoom(detail: boolean): number {
  return detail ? 13 : 14;
}

/** Light fills. The first slot is purple. Strokes are the same hue, deeper, so the footprint reads on a light basemap. */
export const VIEWPORT_TILE_HUES: readonly { fill: string; stroke: string }[] = [
  { fill: "#E4D4F4", stroke: "#7C3AED" },
  { fill: "#F3D6F0", stroke: "#C026D3" },
  { fill: "#F8D0DC", stroke: "#E11D48" },
  { fill: "#FDE4D0", stroke: "#EA580C" },
  { fill: "#F8EEC4", stroke: "#CA8A04" },
  { fill: "#D4F3E4", stroke: "#059669" },
  { fill: "#D2F3F0", stroke: "#0F766E" },
  { fill: "#E7E0FA", stroke: "#6D28D9" },
];

export type ViewportPaint = "point" | "line" | "polygon" | "mixed";

export function viewportPaint(kind: string | null | undefined): ViewportPaint {
  const k = (kind || "").toLowerCase();
  if (k.includes("mixed")) return "mixed";
  if (k.includes("point")) return "point";
  if (k.includes("line")) return "line";
  return "polygon";
}

export async function fetchViewportIdentify(
  projectId: string,
  layerId: string,
  lng: number,
  lat: number,
  zoom: number,
  featureId?: string | null,
): Promise<{
  featureId: string | null;
  properties: Record<string, unknown>;
  geometry: { type: string; coordinates?: unknown } | null;
} | null> {
  const q = new URLSearchParams({
    lng: String(lng),
    lat: String(lat),
    zoom: String(Number.isFinite(zoom) ? zoom : 16),
  });
  if (featureId) q.set("featureId", featureId);
  const res = await fetch(
    `/api/projects/${projectId}/layers/${layerId}/identify?${q}`,
  );
  if (!res.ok) return null;
  const data = (await res.json().catch(() => ({}))) as {
    featureId?: string | null;
    properties?: Record<string, unknown>;
    geometry?: { type?: string; coordinates?: unknown } | null;
  };
  const properties =
    data.properties && typeof data.properties === "object" ? data.properties : {};
  const geometry =
    data.geometry && typeof data.geometry === "object" && typeof data.geometry.type === "string"
      ? { type: data.geometry.type, coordinates: data.geometry.coordinates }
      : null;
  return {
    featureId: data.featureId ? String(data.featureId) : null,
    properties,
    geometry,
  };
}

/** Simplified fills exist from this zoom through the one before each feature is drawn. */
export const SIMPLIFIED_ZOOM_MIN = 8;
export const SIMPLIFIED_ZOOM_MAX = 12;

export type LngLatBounds = {
  west: number;
  south: number;
  east: number;
  north: number;
};

function coverageZoomMax(kind: string | null | undefined): number {
  const paint = viewportPaint(kind);
  if (paint === "point") return 10;
  if (paint === "line") return 11;
  return SIMPLIFIED_ZOOM_MAX;
}

function tileX(lng: number, z: number): number {
  const n = 2 ** z;
  return Math.min(n - 1, Math.max(0, Math.floor(((lng + 180) / 360) * n)));
}

function tileY(lat: number, z: number): number {
  const n = 2 ** z;
  const clamped = Math.max(-85.05112878, Math.min(85.05112878, lat));
  const rad = (clamped * Math.PI) / 180;
  const y =
    ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * n;
  return Math.min(n - 1, Math.max(0, Math.floor(y)));
}

/**
 * Tile URLs for the next simplified zooms over this view.
 * The center of the view comes first. The packed-edge zoom is not included.
 */
function cellsInBounds(
  bounds: LngLatBounds,
  zoom: number,
): { x: number; y: number; d: number }[] {
  const midLng = (bounds.west + bounds.east) / 2;
  const midLat = (bounds.south + bounds.north) / 2;
  const x0 = tileX(Math.min(bounds.west, bounds.east), zoom);
  const x1 = tileX(Math.max(bounds.west, bounds.east), zoom);
  const yNorth = tileY(Math.max(bounds.north, bounds.south), zoom);
  const ySouth = tileY(Math.min(bounds.north, bounds.south), zoom);
  const y0 = Math.min(yNorth, ySouth);
  const y1 = Math.max(yNorth, ySouth);
  const cx = tileX(midLng, zoom);
  const cy = tileY(midLat, zoom);
  const cells: { x: number; y: number; d: number }[] = [];
  for (let x = x0; x <= x1; x++) {
    for (let y = y0; y <= y1; y++) {
      cells.push({ x, y, d: (x - cx) ** 2 + (y - cy) ** 2 });
    }
  }
  cells.sort((a, b) => a.d - b.d);
  return cells;
}

/** Tiles covering this view at one zoom, center first. `pad` adds a ring past the screen. */
export function tileCellsForBounds(
  bounds: LngLatBounds,
  zoom: number,
  pad = 0,
): { z: number; x: number; y: number }[] {
  const z = Math.max(0, Math.floor(zoom));
  const cells = cellsInBounds(bounds, z);
  if (!cells.length) return [];
  let x0 = cells[0]!.x;
  let x1 = cells[0]!.x;
  let y0 = cells[0]!.y;
  let y1 = cells[0]!.y;
  for (const cell of cells) {
    if (cell.x < x0) x0 = cell.x;
    if (cell.x > x1) x1 = cell.x;
    if (cell.y < y0) y0 = cell.y;
    if (cell.y > y1) y1 = cell.y;
  }
  const n = 2 ** z;
  const extra = Math.max(0, Math.floor(pad));
  x0 = Math.max(0, x0 - extra);
  y0 = Math.max(0, y0 - extra);
  x1 = Math.min(n - 1, x1 + extra);
  y1 = Math.min(n - 1, y1 + extra);
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  const covered: { z: number; x: number; y: number; d: number }[] = [];
  for (let x = x0; x <= x1; x++) {
    for (let y = y0; y <= y1; y++) {
      covered.push({ z, x, y, d: (x - cx) ** 2 + (y - cy) ** 2 });
    }
  }
  covered.sort((a, b) => a.d - b.d);
  return covered.map((cell) => ({ z: cell.z, x: cell.x, y: cell.y }));
}

/** The view one zoom step in (tighter) or out (wider), same center. */
export function boundsAtZoomStep(
  bounds: LngLatBounds,
  step: 1 | -1,
): LngLatBounds {
  const scale = step > 0 ? 0.5 : 2;
  const cx = (bounds.west + bounds.east) / 2;
  const cy = (bounds.south + bounds.north) / 2;
  const halfW = ((bounds.east - bounds.west) / 2) * scale;
  const halfH = ((bounds.north - bounds.south) / 2) * scale;
  return {
    west: cx - halfW,
    east: cx + halfW,
    south: cy - halfH,
    north: cy + halfH,
  };
}

export function tileUrlsForZoom(
  template: string,
  bounds: LngLatBounds,
  zoom: number,
  limit = 80,
  pad = 0,
): string[] {
  if (!template.includes("{z}")) return [];
  return tileCellsForBounds(bounds, zoom, pad)
    .slice(0, Math.max(1, limit))
    .map((cell) => fillTileTemplate(template, cell.z, cell.x, cell.y));
}

function fillTileTemplate(template: string, z: number, x: number, y: number): string {
  return template
    .replace(/\{z\}/g, String(z))
    .replace(/\{x\}/g, String(x))
    .replace(/\{y\}/g, String(y));
}

/**
 * A center-first slice of the square tiles over this extent.
 * Large layers are warmed with this before anyone turns them on.
 */
export function sampleCoverageTiles(
  template: string,
  bounds: LngLatBounds,
  kind: string | null | undefined,
  fraction = 0.2,
): string[] {
  if (!template.includes("{z}")) return [];
  const end = coverageZoomMax(kind);
  const share = Math.min(1, Math.max(0.05, fraction));
  const urls: string[] = [];
  for (let z = SIMPLIFIED_ZOOM_MIN; z <= end; z++) {
    const cells = cellsInBounds(bounds, z);
    const keep = Math.max(1, Math.ceil(cells.length * share));
    for (const cell of cells.slice(0, keep)) {
      urls.push(fillTileTemplate(template, z, cell.x, cell.y));
    }
  }
  return urls;
}

export function boundsFromExtents(
  extents: readonly (readonly number[] | null | undefined)[],
): LngLatBounds | null {
  let west = Infinity;
  let south = Infinity;
  let east = -Infinity;
  let north = -Infinity;
  for (const extent of extents) {
    if (!extent || extent.length !== 4) continue;
    const [minX, minY, maxX, maxY] = extent;
    if (![minX, minY, maxX, maxY].every((value) => Number.isFinite(value))) continue;
    if (minX < west) west = minX;
    if (minY < south) south = minY;
    if (maxX > east) east = maxX;
    if (maxY > north) north = maxY;
  }
  if (!Number.isFinite(west) || west >= east || south >= north) return null;
  return { west, south, east, north };
}

export function simplifiedTilesAhead(
  template: string,
  bounds: { west: number; south: number; east: number; north: number },
  zoom: number,
  maxZoom = SIMPLIFIED_ZOOM_MAX,
): string[] {
  const here = Math.floor(zoom);
  const start = Math.max(SIMPLIFIED_ZOOM_MIN, here + 1);
  const end = Math.min(maxZoom, here + 3);
  if (start > end || !template.includes("{z}")) return [];
  const midLng = (bounds.west + bounds.east) / 2;
  const midLat = (bounds.south + bounds.north) / 2;
  const urls: string[] = [];
  for (let z = start; z <= end; z++) {
    const x0 = tileX(Math.min(bounds.west, bounds.east), z);
    const x1 = tileX(Math.max(bounds.west, bounds.east), z);
    const yNorth = tileY(Math.max(bounds.north, bounds.south), z);
    const ySouth = tileY(Math.min(bounds.north, bounds.south), z);
    const y0 = Math.min(yNorth, ySouth);
    const y1 = Math.max(yNorth, ySouth);
    const cx = tileX(midLng, z);
    const cy = tileY(midLat, z);
    const cells: { x: number; y: number; d: number }[] = [];
    for (let x = x0; x <= x1; x++) {
      for (let y = y0; y <= y1; y++) {
        cells.push({ x, y, d: (x - cx) ** 2 + (y - cy) ** 2 });
      }
    }
    cells.sort((a, b) => a.d - b.d);
    for (const cell of cells.slice(0, 36)) {
      urls.push(fillTileTemplate(template, z, cell.x, cell.y));
    }
  }
  return urls;
}

/** Round-robin so every layer on the map gets its center tiles before any layer's edge. */
export function interleaveTileUrls(groups: readonly (readonly string[])[]): string[] {
  const lists = groups.map((group) => group.filter(Boolean));
  const longest = lists.reduce((max, group) => Math.max(max, group.length), 0);
  const urls: string[] = [];
  for (let index = 0; index < longest; index += 1) {
    for (const group of lists) {
      const url = group[index];
      if (url) urls.push(url);
    }
  }
  return urls;
}

export async function warmSimplifiedTiles(
  urls: string[],
  signal: AbortSignal,
  workers = 2,
): Promise<void> {
  let cursor = 0;
  const take = async () => {
    while (!signal.aborted && cursor < urls.length) {
      const url = urls[cursor];
      cursor += 1;
      try {
        await fetch(url, { signal, credentials: "same-origin" });
      } catch {
        if (signal.aborted) return;
      }
    }
  };
  const count = Math.max(1, Math.min(workers, urls.length || 1));
  await Promise.all(Array.from({ length: count }, () => take()));
}

/** Class field the tile must carry so a categorical or graduated style can match. */
export function tileAttributeQuery(
  style: LayerStyleSpec | null | undefined,
): string {
  const field = style?.categorical?.field || style?.graduated?.field || "";
  if (!/^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(field)) return "";
  return `&attr=${encodeURIComponent(field)}`;
}

export function viewportTileMinZoom(kind: string | null | undefined): number {
  const paint = viewportPaint(kind);
  if (paint === "point") return VIEWPORT_TILE_MIN_ZOOM.point;
  if (paint === "line") return VIEWPORT_TILE_MIN_ZOOM.line;
  return VIEWPORT_TILE_MIN_ZOOM.polygon;
}

/** True when the layer still has the ordinary map default, so a large layer can take a light hue. */
export function isFactoryLayerFill(style: LayerStyleSpec | null | undefined): boolean {
  const mode = style?.renderMode || style?.mode;
  if (
    (mode === "categorical" && Boolean(style?.categorical?.field)) ||
    (mode === "graduated" && Boolean(style?.graduated?.field)) ||
    mode === "bivariate"
  ) {
    return false;
  }
  if (!style?.simple?.fillColor) return true;
  return style.simple.fillColor.toLowerCase() === platformSimpleColors().fill.toLowerCase();
}

export type FootprintPaint = { fill: string; stroke: string };

/** Layer-card wash: the footprint hue, mostly white. */
export function softenFootprintFill(fill: string): string {
  const hex = fill.trim().replace("#", "");
  if (hex.length !== 6) return fill;
  const channel = (start: number) => parseInt(hex.slice(start, start + 2), 16);
  const mix = (value: number) => Math.round(value + (255 - value) * 0.84);
  const parts = [mix(channel(0)), mix(channel(2)), mix(channel(4))];
  return `#${parts.map((value) => value.toString(16).padStart(2, "0")).join("")}`;
}

function paintForSlot(
  slot: number,
  saved: LayerStyleSpec | null | undefined,
): FootprintPaint {
  const hue = VIEWPORT_TILE_HUES[Math.abs(slot) % VIEWPORT_TILE_HUES.length]!;
  if (saved?.simple?.fillColor && !isFactoryLayerFill(saved)) {
    return {
      fill: saved.simple.fillColor,
      stroke: saved.simple.strokeColor || hue.stroke,
    };
  }
  return { fill: hue.fill, stroke: hue.stroke };
}

/** Color of the footprint on this map. Null when the layer is not a large tile layer here. */
export function footprintOnStack(
  stack: readonly { projectLayerId: string }[],
  layerId: string,
  tileLayerIds: ReadonlySet<string>,
  saved: LayerStyleSpec | null | undefined,
): FootprintPaint | null {
  if (!tileLayerIds.has(layerId)) return null;
  let slot = 0;
  let seen = false;
  for (const entry of stack) {
    if (!tileLayerIds.has(entry.projectLayerId)) continue;
    if (entry.projectLayerId === layerId) {
      seen = true;
      break;
    }
    slot += 1;
  }
  if (!seen) return null;
  return paintForSlot(slot, saved);
}

/**
 * Same hue the map uses for this layer's footprint.
 * A layer that is not over the large-dataset limit returns null, even if it
 * was derived from one that is. A large result from smaller inputs returns a hue.
 */
export function footprintForLayer(
  layer: { id: string; display_mode?: string | null } | null | undefined,
  maps: readonly {
    id: string;
    stack?: readonly { projectLayerId: string }[] | null;
    overlayLayerIds?: readonly string[] | null;
    layerStyles?: Record<string, LayerStyleSpec> | null;
  }[],
  tileLayerIds: ReadonlySet<string>,
  activeMapId?: string | null,
): FootprintPaint | null {
  if (!layer || !tileLayerIds.has(layer.id)) return null;
  const stackIds = (map: (typeof maps)[number]) =>
    map.stack?.length
      ? map.stack.map((entry) => entry.projectLayerId)
      : [...(map.overlayLayerIds || [])];
  const hosting = maps.filter((map) => stackIds(map).includes(layer.id));
  const map =
    hosting.find((item) => item.id === activeMapId) ||
    hosting[0] ||
    maps.find((item) => item.id === activeMapId) ||
    maps[0];
  if (!map) return paintForSlot(0, null);
  const ids = stackIds(map).map((id) => ({ projectLayerId: id }));
  const onMap = ids.some((entry) => entry.projectLayerId === layer.id);
  if (!onMap) {
    const used = ids.filter((entry) => tileLayerIds.has(entry.projectLayerId)).length;
    return paintForSlot(used, null);
  }
  return footprintOnStack(
    ids,
    layer.id,
    tileLayerIds,
    map.layerStyles?.[layer.id],
  );
}

export function viewportTileStyleForPaint(
  kind: string | null | undefined,
  hue: FootprintPaint,
): LayerStyleSpec {
  const paint = viewportPaint(kind);
  const geometry: GeometryKind =
    paint === "point"
      ? "circle"
      : paint === "line"
        ? "line"
        : styleGeometryFromLayerKind(kind === "mixed" ? "polygon" : kind);
  const base = defaultLayerStyle(geometry === "circle" || geometry === "line" || geometry === "fill" ? geometry : "fill");
  const area = paint === "polygon" || paint === "mixed";
  return {
    ...base,
    geometry: paint === "point" ? "circle" : paint === "line" ? "line" : "fill",
    simple: {
      ...base.simple,
      fillColor: hue.fill,
      strokeColor: hue.stroke,
      fillOpacity: area ? 0.45 : 0.92,
      strokeOpacity: 0.95,
      strokeWidth: paint === "line" ? 1.6 : 1.25,
      strokeEnabled: true,
      radius: paint === "point" ? 4.5 : base.simple.radius,
    },
  };
}

export function viewportTileStyle(
  kind: string | null | undefined,
  slot: number,
): LayerStyleSpec {
  const hue = VIEWPORT_TILE_HUES[Math.abs(slot) % VIEWPORT_TILE_HUES.length]!;
  return viewportTileStyleForPaint(kind, hue);
}

/** A new large analysis result picks one of the light hues at random. */
export function randomViewportTileStyle(
  kind: string | null | undefined,
): LayerStyleSpec {
  const slot = Math.floor(Math.random() * VIEWPORT_TILE_HUES.length);
  return viewportTileStyle(kind, slot);
}
