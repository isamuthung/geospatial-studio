/** Camera helpers for Design map embeds (study area / bounds). */

export type DesignMapCamera = {
  center: [number, number];
  zoom: number;
};

function walkCoords(node: unknown, out: number[][]) {
  if (!node || typeof node !== "object") return;
  const n = node as Record<string, unknown>;
  if (Array.isArray(n.coordinates)) {
    const walk = (c: unknown) => {
      if (!Array.isArray(c)) return;
      if (typeof c[0] === "number" && typeof c[1] === "number") {
        out.push([c[0] as number, c[1] as number]);
        return;
      }
      for (const x of c) walk(x);
    };
    walk(n.coordinates);
    return;
  }
  if (Array.isArray(n.geometry)) {
    for (const g of n.geometry) walkCoords(g, out);
  }
  if (n.geometry) walkCoords(n.geometry, out);
  if (Array.isArray(n.features)) {
    for (const f of n.features) walkCoords(f, out);
  }
}

export function boundsFromGeoJson(
  geom: unknown,
): [number, number, number, number] | null {
  const coords: number[][] = [];
  walkCoords(geom, coords);
  if (!coords.length) return null;
  let west = Infinity;
  let south = Infinity;
  let east = -Infinity;
  let north = -Infinity;
  for (const [lng, lat] of coords) {
    if (!Number.isFinite(lng) || !Number.isFinite(lat)) continue;
    west = Math.min(west, lng);
    east = Math.max(east, lng);
    south = Math.min(south, lat);
    north = Math.max(north, lat);
  }
  if (!Number.isFinite(west) || west === Infinity) return null;
  return [west, south, east, north];
}

/**
 * Approximate MapLibre camera for a geographic bbox in a pixel frame.
 * Default padding leaves generous margin around the study boundary in the frame.
 */
export function cameraFromBounds(
  bounds: [number, number, number, number],
  size: { width: number; height: number } = { width: 400, height: 280 },
  opts?: { padding?: number; maxZoom?: number },
): DesignMapCamera {
  const [west, south, east, north] = bounds;
  const padding = opts?.padding ?? 72;
  const maxZoom = opts?.maxZoom ?? 11;
  const center: [number, number] = [(west + east) / 2, (south + north) / 2];
  const lngSpan = Math.max(1e-6, east - west);
  const latSpan = Math.max(1e-6, north - south);
  const usableW = Math.max(64, size.width - padding * 2);
  const usableH = Math.max(64, size.height - padding * 2);
  // Web Mercator-ish zoom from span vs tile size 256
  const zoomX = Math.log2((360 * usableW) / (256 * lngSpan));
  const midLat = (south + north) / 2;
  const latRad = (midLat * Math.PI) / 180;
  const mercSpan =
    Math.log(Math.tan(Math.PI / 4 + ((north * Math.PI) / 180) / 2)) -
    Math.log(Math.tan(Math.PI / 4 + ((south * Math.PI) / 180) / 2));
  const zoomY =
    Math.log2((2 * Math.PI * usableH) / (256 * Math.max(1e-6, mercSpan))) -
    Math.log2(1 / Math.max(0.2, Math.cos(latRad))) * 0; // keep simple
  void latSpan;
  const zoom = Math.min(maxZoom, Math.max(1, Math.min(zoomX, zoomY) - 0.35));
  return { center, zoom: Number.isFinite(zoom) ? zoom : 7 };
}

export function cameraFromStudyArea(
  studyArea: unknown,
  size?: { width: number; height: number },
  opts?: { padding?: number; maxZoom?: number },
): DesignMapCamera | null {
  const b = boundsFromGeoJson(studyArea);
  if (!b) return null;
  return cameraFromBounds(b, size, opts);
}

/**
 * Padding for fitting a study-area outline into a map viewport.
 * Uses a share of the shorter side so Full Width / stacked / custom aspect
 * all leave the boundary inside the frame (stroke + chrome).
 */
export function fitStudyAreaPaddingPx(size: {
  width: number;
  height: number;
}): number {
  const minSide = Math.min(
    Math.max(1, size.width),
    Math.max(1, size.height),
  );
  const pad = Math.round(minSide * 0.14);
  const maxPad = Math.max(8, Math.floor(minSide / 2) - 16);
  return Math.min(Math.max(32, pad), maxPad);
}

/** Pixel size of a Storymap map insertion, matching editor stage + inset. */
export function storymapMapInsertionSize(opts: {
  fullWidth?: boolean;
  stacked?: boolean;
  aspect?: number;
}): { width: number; height: number } {
  const stage = 1280;
  const aspect =
    opts.aspect && opts.aspect > 0 ? opts.aspect : 16 / 9;
  if (opts.fullWidth) {
    return { width: stage, height: Math.round(stage / aspect) };
  }
  const inset = 64;
  const width = opts.stacked ? (stage - inset) / 2 : stage - inset;
  return { width, height: Math.round(width / aspect) };
}
