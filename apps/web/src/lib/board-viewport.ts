/** Board pan/zoom with clamps (workspace canvas, not MapLibre). */

export type BoardViewport = {
  panX: number;
  panY: number;
  zoom: number;
};

/** Finite board world — pan cannot leave this area. */
export const BOARD_WORLD = { width: 2400, height: 1600 };

/** Shared selected-card chrome: 1px accent border (no extra ring). */
export const BOARD_BLOCK_SELECTED = "border-[var(--accent)]";

/**
 * Five absolute scale steps (CSS scale on the board).
 * Blocks get visibly larger each step — denser mid→working zooms, not extreme close-up.
 */
export const BOARD_ZOOM_LEVELS = [0.55, 0.8, 1.05, 1.35, 1.7] as const;

/** @deprecated kept for callers; zoom is absolute, not fit-relative. */
export function fitWorldZoom(viewW: number, viewH: number): number {
  const w = Math.max(1, viewW);
  const h = Math.max(1, viewH);
  return Math.min(w / BOARD_WORLD.width, h / BOARD_WORLD.height);
}

/** Five discrete zoom levels (absolute scale — blocks grow on zoom-in). */
export function zoomLevelsForView(_viewW?: number, _viewH?: number): number[] {
  return [...BOARD_ZOOM_LEVELS];
}

export const DEFAULT_BOARD: BoardViewport = {
  panX: 48,
  panY: 48,
  /** One step out from mid so opening multi-layer boards feel less tight. */
  zoom: BOARD_ZOOM_LEVELS[1],
};

/**
 * Onboarding seeds `{ panX: 0, panY: 0, zoom: 1 }`. That is not a user camera —
 * it shows the empty top-left of the world, with the cards down and to the right.
 * The snapped form of that seed (zoom nearest to 1) counts too.
 */
export function boardIsUnframed(board: BoardViewport): boolean {
  const defaults =
    Math.abs(board.panX - DEFAULT_BOARD.panX) < 0.5 &&
    Math.abs(board.panY - DEFAULT_BOARD.panY) < 0.5 &&
    Math.abs(board.zoom - DEFAULT_BOARD.zoom) < 1e-6;
  if (defaults) return true;
  const atOrigin = Math.abs(board.panX) < 1 && Math.abs(board.panY) < 1;
  if (!atOrigin) return false;
  return (
    Math.abs(board.zoom - 1) < 0.02 ||
    Math.abs(board.zoom - BOARD_ZOOM_LEVELS[2]) < 0.02
  );
}

/** First-open scale: one step out from the mid level. */
export function openingBoardZoom(): number {
  return BOARD_ZOOM_LEVELS[1]!;
}

export function nearestZoomLevel(
  zoom: number,
  _viewW = 1200,
  _viewH = 800,
): number {
  const levels = BOARD_ZOOM_LEVELS;
  let best: number = levels[0]!;
  let bestDist = Math.abs(zoom - best);
  for (const z of levels) {
    const d = Math.abs(zoom - z);
    if (d < bestDist) {
      best = z;
      bestDist = d;
    }
  }
  return best;
}

export function stepZoomLevel(
  current: number,
  direction: 1 | -1,
  _viewW = 1200,
  _viewH = 800,
): number {
  const levels = BOARD_ZOOM_LEVELS;
  let i = 0;
  let bestDist = Infinity;
  for (let k = 0; k < levels.length; k++) {
    const d = Math.abs(levels[k]! - current);
    if (d < bestDist) {
      bestDist = d;
      i = k;
    }
  }
  const next = Math.max(0, Math.min(levels.length - 1, i + direction));
  return levels[next]!;
}

/**
 * Margin past the canvas and the cards, in world pixels.
 * Screen margin is this times zoom, so zooming in leaves more room to pan.
 */
const EDGE_WORLD = 180;

export type BoardExtent = {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
};

/** World rectangle plus every card, so a card above the canvas still has margin. */
export function boardExtentForBlocks(
  blocks: Array<{ x: number; y: number; w?: number; h?: number }>,
): BoardExtent {
  let minX = 0;
  let minY = 0;
  let maxX = BOARD_WORLD.width;
  let maxY = BOARD_WORLD.height;
  for (const block of blocks) {
    const w = block.w || 0;
    const h = block.h || 0;
    if (block.x < minX) minX = block.x;
    if (block.y < minY) minY = block.y;
    if (block.x + w > maxX) maxX = block.x + w;
    if (block.y + h > maxY) maxY = block.y + h;
  }
  return { minX, minY, maxX, maxY };
}

/**
 * Pan range for one axis. `max` is the furthest the content can move down
 * (gap at the start of the axis). That gap is `EDGE_WORLD` world pixels, so
 * it grows on screen as zoom increases and never collapses to the window edge.
 */
function panRange(
  view: number,
  minEdge: number,
  maxEdge: number,
  zoom: number,
): { min: number; max: number } {
  const slack = EDGE_WORLD * zoom;
  const minPan = view - maxEdge * zoom - slack;
  const maxPan = slack - minEdge * zoom;
  if (minPan <= maxPan) return { min: minPan, max: maxPan };
  // The padded canvas fits. Keep the top margin instead of centering, so the
  // next zoom-in does not pull that margin shut.
  return { min: maxPan, max: maxPan };
}

/** Clamp pan/zoom so the viewport stays within the board world and its cards. */
export function clampBoard(
  v: BoardViewport,
  viewW = 1200,
  viewH = 800,
  extent?: BoardExtent,
): BoardViewport {
  const w = Math.max(1, viewW);
  const h = Math.max(1, viewH);
  const zoom = nearestZoomLevel(v.zoom, w, h);
  const ext = extent ?? {
    minX: 0,
    minY: 0,
    maxX: BOARD_WORLD.width,
    maxY: BOARD_WORLD.height,
  };
  const x = panRange(w, ext.minX, ext.maxX, zoom);
  const y = panRange(h, ext.minY, ext.maxY, zoom);
  return {
    zoom,
    panX: Math.max(x.min, Math.min(x.max, v.panX)),
    panY: Math.max(y.min, Math.min(y.max, v.panY)),
  };
}

/** Discrete zoom about a point (trackpad pinch / ctrl+wheel). */
export function zoomAtPoint(
  board: BoardViewport,
  nextZoom: number,
  clientX: number,
  clientY: number,
  rect: Pick<DOMRect, "left" | "top" | "width" | "height">,
  extent?: BoardExtent,
): BoardViewport {
  const viewW = rect.width;
  const viewH = rect.height;
  const z0 = board.zoom;
  const z1 = nearestZoomLevel(nextZoom, viewW, viewH);
  if (Math.abs(z0 - z1) < 1e-9) return clampBoard(board, viewW, viewH, extent);
  const lx = (clientX - rect.left - board.panX) / z0;
  const ly = (clientY - rect.top - board.panY) / z0;
  return clampBoard(
    {
      zoom: z1,
      panX: clientX - rect.left - lx * z1,
      panY: clientY - rect.top - ly * z1,
    },
    viewW,
    viewH,
    extent,
  );
}

export function boardTransform(board: BoardViewport): string {
  return `translate(${board.panX}px, ${board.panY}px) scale(${board.zoom})`;
}

/** Mid zoom level (comfortable default — blocks near natural size). */
export function defaultBoardZoom(_viewW?: number, _viewH?: number): number {
  return BOARD_ZOOM_LEVELS[2]!;
}

/**
 * Pan and pick a zoom step so a card sits in the middle of the viewport,
 * large enough to see, with room around it.
 */
export function frameBoardOnBlock(
  block: { x: number; y: number; w?: number; h?: number },
  viewW: number,
  viewH: number,
  extent?: BoardExtent,
): BoardViewport {
  const bw = Math.max(1, block.w || 360);
  const bh = Math.max(1, block.h || 160);
  const fit = Math.min((Math.max(1, viewW) * 0.62) / bw, (Math.max(1, viewH) * 0.62) / bh);
  return centerBoardOnWorldPoint(
    block.x + bw / 2,
    block.y + bh / 2,
    viewW,
    viewH,
    nearestZoomLevel(fit, viewW, viewH),
    extent,
  );
}

/** Pan/zoom so a world-space point sits in the viewport center. */
export function centerBoardOnWorldPoint(
  worldX: number,
  worldY: number,
  viewW: number,
  viewH: number,
  zoom?: number,
  extent?: BoardExtent,
): BoardViewport {
  const z = zoom ?? defaultBoardZoom(viewW, viewH);
  return clampBoard(
    {
      zoom: z,
      panX: viewW / 2 - worldX * z,
      panY: viewH / 2 - worldY * z,
    },
    viewW,
    viewH,
    extent,
  );
}

/** Matches collapsed `LayerBlockCard` paint width (not the older 280 stored size). */
const LAYER_W = 340;
/** Collapsed layer card — header row only; details expand in the DOM. */
const LAYER_H = 52;
/** Horizontal gap between layer cards (multi-col) and beside-map slots. */
const LAYER_GAP = 8;
/** Vertical pitch for stacked layer cards (card height + tight gap). */
const LAYER_ROW_H = LAYER_H + LAYER_GAP;
/** Space between map bottom edge and first layer card. */
const GAP_BELOW_MAP = 10;
/** Staged layers pack in two columns under Map 1 (5 cards → 3 + 2). */
const LAYER_COLS = 2;

const MAP_HEADER_H = 36;
const MAP_STACK_ROW_H = 36;
const MAP_FOOTER_H = 34;

export type MapLike = {
  x: number;
  y: number;
  w?: number;
  h?: number;
  stack?: unknown[] | null;
};

/**
 * Map cards are content-sized; stored `h` is often 320 and leaves a hole.
 * Use the painted height so layer cards sit just under Map 1.
 */
export function mapCardObstacleHeight(map: MapLike): number {
  const n = Array.isArray(map.stack) ? map.stack.length : 0;
  return MAP_HEADER_H + Math.max(n, 1) * MAP_STACK_ROW_H + MAP_FOOTER_H;
}

function layerGridWidth(): number {
  return LAYER_COLS * LAYER_W + (LAYER_COLS - 1) * LAYER_GAP;
}

function layerGridOrigin(map: MapLike): { x0: number; y0: number } {
  const mapW = map.w || 420;
  const gridW = layerGridWidth();
  const x0 = Math.round(map.x + (mapW - gridW) / 2);
  const y0 = map.y + mapCardObstacleHeight(map) + GAP_BELOW_MAP;
  return {
    x0: Math.max(24, Math.min(x0, BOARD_WORLD.width - gridW - 24)),
    y0,
  };
}

function layerSlotUnderMap(
  map: MapLike,
  index: number,
): { x: number; y: number; w: number } {
  const { x0, y0 } = layerGridOrigin(map);
  const col = ((index % LAYER_COLS) + LAYER_COLS) % LAYER_COLS;
  const row = Math.floor(Math.max(0, index) / LAYER_COLS);
  return {
    x: x0 + col * (LAYER_W + LAYER_GAP),
    y: y0 + row * LAYER_ROW_H,
    w: LAYER_W,
  };
}

function rectsOverlap(
  a: { x: number; y: number; w: number; h: number },
  b: { x: number; y: number; w: number; h: number },
  pad = 12,
): boolean {
  return !(
    a.x + a.w + pad <= b.x ||
    b.x + b.w + pad <= a.x ||
    a.y + a.h + pad <= b.y ||
    b.y + b.h + pad <= a.y
  );
}

/**
 * Map centered; layer blocks pack in a 2-column grid underneath.
 * Map sits higher so more of the board fits in the first viewport.
 */
export function boardContentOrigin(): {
  mapX: number;
  mapY: number;
  layerX: number;
  layerY: number;
  mapW: number;
  mapH: number;
  layerW: number;
  layerGap: number;
  layerRowH: number;
  cols: number;
} {
  const mapW = 360;
  const mapH = mapCardObstacleHeight({ x: 0, y: 0, stack: [] });
  const layerW = LAYER_W;
  const layerGap = LAYER_GAP;
  const layerRowH = LAYER_ROW_H;
  const cols = LAYER_COLS;
  /** Sit the map higher so map + packed layers fit in the first viewport. */
  const mapX = Math.round((BOARD_WORLD.width - mapW) / 2);
  const mapY = Math.round(BOARD_WORLD.height * 0.28);
  const layerX = Math.round(mapX + (mapW - layerGridWidth()) / 2);
  const layerY = mapY + mapH + GAP_BELOW_MAP;
  return {
    mapX,
    mapY,
    layerX,
    layerY,
    mapW,
    mapH,
    layerW,
    layerGap,
    layerRowH,
    cols,
  };
}

type BlockRect = { x: number; y: number; w?: number; h?: number };

/**
 * World position for staged layer index i under a specific map block.
 * Use this whenever the map may have been moved from the default origin.
 */
export function layerBlockPositionUnderMap(
  map: MapLike,
  index: number,
): {
  x: number;
  y: number;
  w: number;
} {
  return layerSlotUnderMap(map, index);
}

/** World position for staged layer index i (under the default map origin). */
export function layerBlockPosition(index: number): {
  x: number;
  y: number;
  w: number;
} {
  const o = boardContentOrigin();
  return layerBlockPositionUnderMap(
    { x: o.mapX, y: o.mapY, w: o.mapW, h: o.mapH },
    index,
  );
}

/**
 * First free slot in the 2-column grid under a map, skipping overlap with
 * the map and existing blocks. Prefer this when adding a new layer card.
 */
export function placeUnderMap(
  map: MapLike,
  existing: BlockRect[],
): { x: number; y: number; w: number } {
  const mapW = map.w || 420;
  const mapH = mapCardObstacleHeight(map);
  const w = LAYER_W;
  const h = LAYER_H;
  const { x0, y0 } = layerGridOrigin(map);

  const obstacles: { x: number; y: number; w: number; h: number }[] = [
    { x: map.x, y: map.y, w: mapW, h: mapH },
    ...existing.map((b) => ({
      x: b.x,
      y: b.y,
      w: b.w || LAYER_W,
      h: b.h || LAYER_H,
    })),
  ];

  for (let row = 0; row < 40; row++) {
    for (let col = 0; col < LAYER_COLS; col++) {
      const candidate = {
        x: x0 + col * (LAYER_W + LAYER_GAP),
        y: y0 + row * LAYER_ROW_H,
        w,
        h,
      };
      if (!obstacles.some((o) => rectsOverlap(candidate, o, 8))) {
        return { x: candidate.x, y: candidate.y, w };
      }
    }
  }
  return layerSlotUnderMap(map, existing.length);
}

/** True when floating layer cards are still in the old single column under the map. */
export function layerColumnLooksUnpacked(
  map: MapLike,
  layers: { x: number; y: number }[],
): boolean {
  if (layers.length < 2) return false;
  const xs = layers.map((b) => b.x);
  if (Math.max(...xs) - Math.min(...xs) > 24) return false;
  return layers.every((b) => b.y >= map.y - 8);
}

/**
 * Pack floating cards that sit under the map into the 2-column grid.
 * Cards beside the map (eject / derive) stay put and remain obstacles.
 */
export function packUnderMapLayerBlocks<
  T extends { x: number; y: number; w?: number; h?: number },
>(map: MapLike, layers: T[], extras: BlockRect[] = []): T[] {
  if (!layers.length) return layers;
  const foot = map.y + mapCardObstacleHeight(map);
  const movable = layers.map((b, i) => {
    const below = b.y >= foot - 24;
    const oldColumn = Math.abs(b.x - map.x) < 24 && b.y > map.y;
    return { b, i, move: below || oldColumn };
  });
  const kept = movable.filter((m) => !m.move).map((m) => m.b);
  const toPack = movable
    .filter((m) => m.move)
    .sort((a, c) => a.b.y - c.b.y || a.b.x - c.b.x || a.i - c.i);
  let obstacles: BlockRect[] = [...extras, ...kept];
  const next = layers.slice();
  for (const item of toPack) {
    const pos = placeUnderMap(map, obstacles);
    const moved = { ...item.b, x: pos.x, y: pos.y, w: pos.w, h: LAYER_H };
    next[item.i] = moved;
    obstacles = [...obstacles, moved];
  }
  return next;
}

/**
 * Place a new map card directly beneath an anchor map (or the bottom-most
 * existing map), stepping further down until it clears other board blocks.
 * Pass map cards only (not layer stacks under the map) so the new map stays close.
 */
export function placeMapBlockBelow(
  size: { w: number; h: number },
  existing: BlockRect[],
  opts?: { near?: BlockRect | null; gap?: number },
): { x: number; y: number } {
  const gap = opts?.gap ?? 16;
  const w = Math.max(80, size.w);
  const h = Math.max(64, size.h);
  const o = boardContentOrigin();

  let anchor = opts?.near || null;
  if (!anchor && existing.length) {
    anchor = existing[0]!;
    for (const b of existing) {
      const aBottom = anchor.y + (anchor.h || o.mapH);
      const bBottom = b.y + (b.h || o.mapH);
      if (bBottom > aBottom) anchor = b;
    }
  }
  if (!anchor) {
    return { x: o.mapX, y: o.mapY };
  }

  const startX = anchor.x;
  const startY = anchor.y + (anchor.h || o.mapH) + gap;
  const obstacles = existing.map((b) => ({
    x: b.x,
    y: b.y,
    w: Math.max(40, b.w || o.mapW),
    h: Math.max(40, b.h || o.mapH),
  }));

  for (let row = 0; row < 40; row++) {
    const candidate = {
      x: startX,
      y: startY + row * (gap + 8),
      w,
      h,
    };
    if (
      candidate.y + h <= BOARD_WORLD.height - 8 &&
      !obstacles.some((obs) => rectsOverlap(candidate, obs, 12))
    ) {
      return { x: candidate.x, y: candidate.y };
    }
  }

  // Prefer right of the anchor when below is packed.
  const rightX = anchor.x + (anchor.w || o.mapW) + gap;
  const rightCandidate = { x: rightX, y: anchor.y, w, h };
  if (!obstacles.some((obs) => rectsOverlap(rightCandidate, obs, 12))) {
    return { x: rightCandidate.x, y: rightCandidate.y };
  }

  return placeNearBlocks(size, existing, { near: anchor, gap });
}

/**
 * Place a layer immediately left of the map (or next free slot downward),
 * avoiding overlap with the map and existing blocks.
 */
export function placeLeftOfMap(
  map: { x: number; y: number; w?: number; h?: number },
  existing: BlockRect[],
): { x: number; y: number; w: number } {
  const mapW = map.w || 420;
  const mapH = Math.max(map.h || 220, 280);
  const gap = LAYER_GAP;
  const w = LAYER_W;
  const h = LAYER_H;
  const startX = map.x - w - gap;
  const startY = map.y;

  const obstacles: { x: number; y: number; w: number; h: number }[] = [
    { x: map.x, y: map.y, w: mapW, h: mapH },
    ...existing.map((b) => ({
      x: b.x,
      y: b.y,
      w: b.w || LAYER_W,
      h: b.h || LAYER_H,
    })),
  ];

  for (let row = 0; row < 24; row++) {
    for (let col = 0; col < 3; col++) {
      const candidate = {
        x: startX - col * (w + gap),
        y: startY + row * (h + gap),
        w,
        h,
      };
      if (
        candidate.x >= 8 &&
        !obstacles.some((o) => rectsOverlap(candidate, o))
      ) {
        return { x: candidate.x, y: candidate.y, w };
      }
    }
  }
  return {
    x: Math.max(8, startX),
    y: startY + existing.length * (h + gap),
    w,
  };
}

/**
 * Place a layer immediately to the right of the map (then down that column),
 * avoiding overlap with the map and existing blocks.
 */
export function placeBesideMap(
  map: { x: number; y: number; w?: number; h?: number },
  existing: BlockRect[],
): { x: number; y: number; w: number } {
  const mapW = Math.max(80, map.w || 420);
  const mapH = Math.max(map.h || 220, 280);
  const gap = LAYER_GAP;
  const w = LAYER_W;
  const h = LAYER_H;
  let startX = map.x + mapW + gap;
  let startY = map.y;
  if (startX + w > BOARD_WORLD.width - 24) {
    startX = map.x;
    startY = map.y + mapH + gap;
  }

  const obstacles: { x: number; y: number; w: number; h: number }[] = [
    { x: map.x, y: map.y, w: mapW, h: mapH },
    ...existing.map((b) => ({
      x: b.x,
      y: b.y,
      w: b.w || LAYER_W,
      h: b.h || LAYER_H,
    })),
  ];

  const fits = (c: { x: number; y: number; w: number; h: number }) =>
    c.x >= 8 &&
    c.y >= 8 &&
    c.x + c.w <= BOARD_WORLD.width - 8 &&
    c.y + c.h <= BOARD_WORLD.height - 8 &&
    !obstacles.some((o) => rectsOverlap(c, o));

  for (let col = 0; col < 3; col++) {
    for (let row = 0; row < 48; row++) {
      const candidate = {
        x: startX + col * (w + gap),
        y: startY + row * (h + gap),
        w,
        h,
      };
      if (fits(candidate)) {
        return { x: candidate.x, y: candidate.y, w };
      }
    }
  }
  return {
    x: Math.max(8, Math.min(BOARD_WORLD.width - w - 24, startX)),
    y: Math.max(8, Math.min(BOARD_WORLD.height - h - 24, startY)),
    w,
  };
}

/**
 * Place any board block near the existing cluster without overlapping.
 * Prefers: right of anchor/cluster → below → left → spiral from centroid.
 * Pass `near` (usually the source map block) to bias toward that map.
 */
export function placeNearBlocks(
  size: { w: number; h: number },
  existing: BlockRect[],
  opts?: { gap?: number; pad?: number; near?: BlockRect | null },
): { x: number; y: number } {
  const gap = opts?.gap ?? 20;
  const pad = opts?.pad ?? 12;
  const w = Math.max(80, size.w);
  const h = Math.max(64, size.h);
  const near = opts?.near;

  const obstacles = existing.map((b) => ({
    x: b.x,
    y: b.y,
    w: Math.max(40, b.w || LAYER_W),
    h: Math.max(40, b.h || LAYER_H),
  }));

  const clampPos = (x: number, y: number) => ({
    x: Math.max(24, Math.min(BOARD_WORLD.width - w - 24, Math.round(x))),
    y: Math.max(24, Math.min(BOARD_WORLD.height - h - 24, Math.round(y))),
  });

  const fits = (x: number, y: number) => {
    const c = { x, y, w, h };
    if (x < 8 || y < 8 || x + w > BOARD_WORLD.width - 8 || y + h > BOARD_WORLD.height - 8) {
      return false;
    }
    return !obstacles.some((o) => rectsOverlap(c, o, pad));
  };

  if (!obstacles.length) {
    const o = boardContentOrigin();
    const anchor = near || {
      x: o.mapX,
      y: o.mapY,
      w: o.mapW,
      h: o.mapH,
    };
    const aw = anchor.w || o.mapW;
    return clampPos(anchor.x + aw + gap, anchor.y);
  }

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const o of obstacles) {
    minX = Math.min(minX, o.x);
    minY = Math.min(minY, o.y);
    maxX = Math.max(maxX, o.x + o.w);
    maxY = Math.max(maxY, o.y + o.h);
  }

  // Bias toward the source map when provided; else use the full cluster bbox.
  let preferred: { x: number; y: number }[];
  let cx: number;
  let cy: number;
  if (near) {
    const nw = near.w || 420;
    const nh = near.h || 320;
    const nMaxX = near.x + nw;
    const nMaxY = near.y + nh;
    cx = near.x + nw / 2;
    cy = near.y + nh / 2;
    preferred = [
      { x: nMaxX + gap, y: near.y },
      { x: nMaxX + gap, y: cy - h / 2 },
      { x: near.x, y: nMaxY + gap },
      { x: cx - w / 2, y: nMaxY + gap },
      { x: nMaxX + gap, y: nMaxY - h },
      { x: near.x - w - gap, y: near.y },
      { x: maxX + gap, y: minY },
      { x: minX, y: maxY + gap },
    ];
  } else {
    cx = (minX + maxX) / 2;
    cy = (minY + maxY) / 2;
    preferred = [
      { x: maxX + gap, y: minY },
      { x: maxX + gap, y: cy - h / 2 },
      { x: minX, y: maxY + gap },
      { x: cx - w / 2, y: maxY + gap },
      { x: maxX + gap, y: maxY - h },
      { x: minX - w - gap, y: minY },
    ];
  }

  for (const p of preferred) {
    const c = clampPos(p.x, p.y);
    if (fits(c.x, c.y)) return c;
  }

  // Grid scan expanding from anchor / cluster center
  const stepX = Math.max(40, Math.round(w / 2) + gap);
  const stepY = Math.max(36, Math.round(h / 2) + gap);
  for (let ring = 0; ring < 20; ring++) {
    for (let dy = -ring; dy <= ring; dy++) {
      for (let dx = -ring; dx <= ring; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== ring) continue;
        const c = clampPos(cx - w / 2 + dx * stepX, cy - h / 2 + dy * stepY);
        if (fits(c.x, c.y)) return c;
      }
    }
  }

  return clampPos(maxX + gap, maxY + gap);
}

/** Collect map + layer + other block rects for placement. */
export function collectOccupiedRects(tab: {
  mapBlocks?: MapLike[];
  layerBlocks?: BlockRect[];
  otherBlocks?: BlockRect[];
}): BlockRect[] {
  return [
    ...(tab.mapBlocks || []).map((m) => ({
      x: m.x,
      y: m.y,
      w: m.w || 360,
      h: Math.max(m.h || 0, mapCardObstacleHeight(m)),
    })),
    ...(tab.layerBlocks || []).map((b) => ({
      x: b.x,
      y: b.y,
      w: b.w || LAYER_W,
      h: Math.max(b.h || 0, LAYER_H),
    })),
    ...(tab.otherBlocks || []).map((b) => ({
      x: b.x,
      y: b.y,
      w: b.w || 220,
      h: Math.max(b.h || 0, 120),
    })),
  ];
}

/**
 * First open spot to the right of a map, then directly under it.
 * Uses the map's painted size so the card does not land on a neighbor.
 */
export function placeEjectedLayer(
  anchor: { x: number; y: number; w: number; h: number },
  size: { w: number; h: number },
  obstacles: { x: number; y: number; w: number; h: number }[],
): { x: number; y: number; w: number } {
  const gap = 12;
  const w = size.w;
  const h = size.h;
  const blocked = [
    anchor,
    ...obstacles.map((o) => ({
      x: o.x,
      y: o.y,
      w: Math.max(40, o.w),
      h: Math.max(40, o.h),
    })),
  ];
  const fits = (x: number, y: number) => {
    if (x < 8 || y < 8) return false;
    if (x + w > BOARD_WORLD.width - 8 || y + h > BOARD_WORLD.height - 8) {
      return false;
    }
    return !blocked.some((o) => rectsOverlap({ x, y, w, h }, o, 6));
  };
  const spots: { x: number; y: number }[] = [];
  for (let i = 0; i < 10; i++) {
    spots.push({
      x: anchor.x + anchor.w + gap,
      y: anchor.y + i * (h + gap),
    });
  }
  for (let i = 0; i < 8; i++) {
    spots.push({
      x: anchor.x + i * (w + gap),
      y: anchor.y + anchor.h + gap,
    });
  }
  for (const spot of spots) {
    if (fits(spot.x, spot.y)) {
      return { x: Math.round(spot.x), y: Math.round(spot.y), w };
    }
  }
  return {
    x: Math.round(anchor.x + anchor.w + gap),
    y: Math.round(anchor.y),
    w,
  };
}

/** Nearby open spot for a new card. Does not cover maps, layers, or references. */
export function placeFreshBlock(
  size: { w: number; h: number },
  tab: {
    mapBlocks?: MapLike[];
    layerBlocks?: BlockRect[];
    otherBlocks?: BlockRect[];
  },
  near?: BlockRect | null,
): { x: number; y: number; w: number } {
  const pos = placeNearBlocks(size, collectOccupiedRects(tab), {
    near,
    gap: 16,
  });
  return { ...pos, w: size.w };
}

/** Collect map + layer + other block rects for placement. */
export function collectTabBlockRects(tab: {
  mapBlocks?: BlockRect[];
  layerBlocks?: BlockRect[];
  otherBlocks?: BlockRect[];
}): BlockRect[] {
  return [
    ...(tab.mapBlocks || []).map((b) => ({
      x: b.x,
      y: b.y,
      w: b.w || 420,
      h: b.h || 280,
    })),
    ...(tab.layerBlocks || []).map((b) => ({
      x: b.x,
      y: b.y,
      w: b.w || LAYER_W,
      h: b.h || LAYER_H,
    })),
    ...(tab.otherBlocks || []).map((b) => ({
      x: b.x,
      y: b.y,
      w: b.w || 220,
      h: b.h || 160,
    })),
  ];
}

export type SolidBoardRect = {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
};

/** Map + non-layer board cards — solids that must not overlap each other. */
export function collectSolidTabBlockRects(tab: {
  mapBlocks?: Array<BlockRect & { id?: string }>;
  otherBlocks?: Array<BlockRect & { id?: string; type?: string }>;
}): SolidBoardRect[] {
  const out: SolidBoardRect[] = [];
  for (const b of tab.mapBlocks || []) {
    if (!b.id) continue;
    out.push({
      id: b.id,
      x: b.x,
      y: b.y,
      w: b.w || 420,
      h: b.h || 280,
    });
  }
  for (const b of tab.otherBlocks || []) {
    if (!b.id) continue;
    out.push({
      id: b.id,
      x: b.x,
      y: b.y,
      w: b.w || 220,
      h: b.h || 160,
    });
  }
  return out;
}

/**
 * Solid-card drag: mouse may travel freely, but the card stops at obstacles
 * (edges may touch). Slides along walls from the last free position.
 * Pass real DOM sizes — stored block.h is often wrong for growing map cards.
 *
 * Important: only obstacles that overlap the motion slab on the perpendicular
 * axis may clamp a slide. Clamping against every obstacle’s wall (even ones
 * above/below with no Y overlap) created an “invisible block” — straight
 * approaches stopped early, while arcing around could get closer.
 *
 * If last frame already overlaps (size mismatch), unstick by the smallest
 * axis penetration. Do not teleport to the far side of a neighbor.
 */
export function resolveSolidDragPosition(
  desired: { x: number; y: number; w: number; h: number },
  from: { x: number; y: number },
  obstacles: Array<{ x: number; y: number; w: number; h: number }>,
): { x: number; y: number } {
  const { w, h } = desired;
  // Half a pixel of slack so subpixel sizes don't invent a wall in a visible gap.
  const slack = 0.5;
  const hits = (x: number, y: number) =>
    obstacles.some(
      (o) =>
        !(
          x + w <= o.x + slack ||
          o.x + o.w <= x + slack ||
          y + h <= o.y + slack ||
          o.y + o.h <= y + slack
        ),
    );

  /** Largest step from `a` toward `b` that stays free under `blocked`. */
  const moveUntilBlocked = (
    a: number,
    b: number,
    blocked: (v: number) => boolean,
  ): number => {
    if (a === b) return a;
    if (!blocked(b)) return b;
    let lo = a;
    let hi = b;
    for (let i = 0; i < 28; i++) {
      const mid = (lo + hi) / 2;
      if (blocked(mid)) hi = mid;
      else lo = mid;
    }
    return lo;
  };

  // Stay where the drag started. A side hit stops that axis; it does not
  // jump the card above or below the neighbor.
  const ox = from.x;
  const oy = from.y;

  if (!hits(desired.x, desired.y)) {
    return { x: desired.x, y: desired.y };
  }

  // Stop on the axis that hits. Then slide along the wall with the other
  // axis, so a short card can move into the open space beside a taller one.
  // Never swap axes between frames — that jumped the card up and down.
  const x = moveUntilBlocked(ox, desired.x, (nx) => hits(nx, oy));
  const y = moveUntilBlocked(oy, desired.y, (ny) => hits(x, ny));
  return { x, y };
}

/** Keep a card inside the board so its collision box cannot hang off-screen. */
export function clampCardToBoard(
  x: number,
  y: number,
  w: number,
  h: number,
): { x: number; y: number } {
  const maxX = Math.max(0, BOARD_WORLD.width - Math.max(40, w));
  const maxY = Math.max(0, BOARD_WORLD.height - Math.max(40, h));
  return {
    x: Math.max(0, Math.min(maxX, x)),
    y: Math.max(0, Math.min(maxY, y)),
  };
}

/** The part of a card that is actually inside the board. */
export function clipRectToBoard(rect: {
  x: number;
  y: number;
  w: number;
  h: number;
}): { x: number; y: number; w: number; h: number } | null {
  const x1 = Math.max(0, rect.x);
  const y1 = Math.max(0, rect.y);
  const x2 = Math.min(BOARD_WORLD.width, rect.x + rect.w);
  const y2 = Math.min(BOARD_WORLD.height, rect.y + rect.h);
  if (x2 - x1 < 8 || y2 - y1 < 8) return null;
  return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
}

/** Axis-aligned union of two board rects (for map + attached results). */
export function unionBoardRects(
  a: { x: number; y: number; w: number; h: number },
  b: { x: number; y: number; w: number; h: number },
): { x: number; y: number; w: number; h: number } {
  const x1 = Math.min(a.x, b.x);
  const y1 = Math.min(a.y, b.y);
  const x2 = Math.max(a.x + a.w, b.x + b.w);
  const y2 = Math.max(a.y + a.h, b.y + b.h);
  return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
}

/** Center of default map + stacked layer cluster (initial board focus). */
export function boardContentCenter(): { x: number; y: number } {
  const o = boardContentOrigin();
  const clusterBottom = o.layerY + 3 * o.layerRowH;
  return {
    x: o.mapX + o.mapW / 2,
    /** Bias slightly downward so map + layers sit in the upper half of the viewport. */
    y: (o.mapY + clusterBottom) / 2 + 40,
  };
}

export type OffscreenBlockCue = {
  /** Viewport-relative screen position for the arrow */
  x: number;
  y: number;
  /** CSS rotate degrees — 0 points right, 90 down */
  angle: number;
  /** World point to center on when activated */
  worldX: number;
  worldY: number;
  count: number;
};

function blockOnScreen(
  b: BlockRect,
  board: BoardViewport,
  viewW: number,
  viewH: number,
  margin = 12,
): boolean {
  const z = board.zoom;
  const sx = b.x * z + board.panX;
  const sy = b.y * z + board.panY;
  const sw = (b.w || 200) * z;
  const sh = (b.h || 120) * z;
  return !(
    sx + sw < margin ||
    sy + sh < margin ||
    sx > viewW - margin ||
    sy > viewH - margin
  );
}

/** 8-way compass bucket from viewport-center → target (0 = E, then clockwise). */
function octantIndex(dx: number, dy: number): number {
  const deg = ((Math.atan2(dy, dx) * 180) / Math.PI + 360) % 360;
  return Math.round(deg / 45) % 8;
}

/** Clamp a ray from viewport center through (sx,sy) onto the padded viewport edge. */
function clampToViewportEdge(
  sx: number,
  sy: number,
  viewW: number,
  viewH: number,
  pad: { top: number; right: number; bottom: number; left: number },
): { x: number; y: number } {
  const cx = viewW / 2;
  const cy = viewH / 2;
  const dx = sx - cx;
  const dy = sy - cy;
  if (Math.abs(dx) < 1e-6 && Math.abs(dy) < 1e-6) {
    return { x: cx, y: pad.top };
  }
  const left = pad.left;
  const right = viewW - pad.right;
  const top = pad.top;
  const bottom = viewH - pad.bottom;
  const tx = dx > 0 ? (right - cx) / dx : dx < 0 ? (left - cx) / dx : Infinity;
  const ty = dy > 0 ? (bottom - cy) / dy : dy < 0 ? (top - cy) / dy : Infinity;
  const t = Math.min(tx, ty);
  return { x: cx + dx * t, y: cy + dy * t };
}

/**
 * Edge arrow toward blocks that are all outside the viewport.
 * If any block is still visible, no arrow is shown.
 */
export function offscreenBlockCues(
  board: BoardViewport,
  viewW: number,
  viewH: number,
  blocks: BlockRect[],
  edgePad?: Partial<{ top: number; right: number; bottom: number; left: number }>,
): OffscreenBlockCue[] {
  if (!blocks.length || viewW <= 0 || viewH <= 0) return [];
  if (blocks.some((b) => blockOnScreen(b, board, viewW, viewH, 0))) return [];

  const offscreen = blocks.filter(
    (b) => !blockOnScreen(b, board, viewW, viewH),
  );
  if (!offscreen.length) return [];

  const z = board.zoom;
  const vx = viewW / 2;
  const vy = viewH / 2;
  type Bucket = {
    worldX: number;
    worldY: number;
    count: number;
    sx: number;
    sy: number;
    dist: number;
  };
  const buckets = new Map<number, Bucket>();

  for (const b of offscreen) {
    const w = b.w || 200;
    const h = b.h || 120;
    const worldX = b.x + w / 2;
    const worldY = b.y + h / 2;
    const sx = worldX * z + board.panX;
    const sy = worldY * z + board.panY;
    const dx = sx - vx;
    const dy = sy - vy;
    const dist = dx * dx + dy * dy;
    const key = octantIndex(dx, dy);
    const prev = buckets.get(key);
    if (!prev || dist < prev.dist) {
      buckets.set(key, {
        worldX,
        worldY,
        count: (prev?.count || 0) + 1,
        sx,
        sy,
        dist,
      });
    } else {
      buckets.set(key, { ...prev, count: prev.count + 1 });
    }
  }

  const pad = {
    top: edgePad?.top ?? 20,
    right: edgePad?.right ?? 20,
    bottom: edgePad?.bottom ?? 56,
    left: edgePad?.left ?? 20,
  };

  const cues: OffscreenBlockCue[] = [];
  for (const b of buckets.values()) {
    const pos = clampToViewportEdge(b.sx, b.sy, viewW, viewH, pad);
    cues.push({
      x: pos.x,
      y: pos.y,
      angle: (Math.atan2(b.sy - vy, b.sx - vx) * 180) / Math.PI,
      worldX: b.worldX,
      worldY: b.worldY,
      count: b.count,
    });
  }
  return cues;
}
