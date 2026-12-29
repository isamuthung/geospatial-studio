/** Snap helpers + guide computation for Design freeform. */

import type { DesignFrame } from "@/lib/design-document";
import { MIN_BLOCK } from "@/lib/design-document";

export type SnapGuide = {
  orientation: "v" | "h";
  pos: number;
  kind: "grid" | "margin" | "center" | "peer";
};

export type SnapResult = {
  frame: DesignFrame;
  guides: SnapGuide[];
};

const DEFAULT_GRID = 8;
/** Pull distance for alignment (margin / center / nearby peer). */
const ALIGN_THRESHOLD = 5;
/**
 * Only consider peer edges when the moving box is within this range
 * (expanded AABB). Far peers never generate targets or guides.
 */
const PEER_RANGE = 96;
/**
 * Re-evaluate peer proximity only after the frame moves this far —
 * avoids rebuilding target lists on every pointer tick.
 */
export const SNAP_PEER_REFRESH_PX = 24;

export function snapValue(n: number, grid = DEFAULT_GRID, enabled = true): number {
  if (!enabled) return n;
  return Math.round(n / grid) * grid;
}

export function clampFrameToInset(
  frame: DesignFrame,
  pageW: number,
  pageH: number,
  inset: number,
): DesignFrame {
  const minX = inset;
  const minY = inset;
  const maxW = Math.max(MIN_BLOCK.w, pageW - inset * 2);
  const maxH = Math.max(MIN_BLOCK.h, pageH - inset * 2);
  const width = Math.min(Math.max(MIN_BLOCK.w, frame.width), maxW);
  const height = Math.min(Math.max(MIN_BLOCK.h, frame.height), maxH);
  const x = Math.min(Math.max(minX, frame.x), pageW - inset - width);
  const y = Math.min(Math.max(minY, frame.y), pageH - inset - height);
  return { x, y, width, height };
}

/** Peers whose bounds fall inside `frame` expanded by `range`. */
export function nearbyPeers(
  frame: DesignFrame,
  peers: DesignFrame[],
  range = PEER_RANGE,
): DesignFrame[] {
  const ax1 = frame.x - range;
  const ay1 = frame.y - range;
  const ax2 = frame.x + frame.width + range;
  const ay2 = frame.y + frame.height + range;
  return peers.filter((p) => {
    const bx2 = p.x + p.width;
    const by2 = p.y + p.height;
    return ax1 <= bx2 && ax2 >= p.x && ay1 <= by2 && ay2 >= p.y;
  });
}

function bestAlign(
  values: number[],
  targets: { pos: number; kind: SnapGuide["kind"] }[],
  threshold: number,
  orientation: "v" | "h",
): { delta: number; guide: SnapGuide | null } {
  let best = { delta: 0, guide: null as SnapGuide | null, dist: threshold + 1 };
  for (const v of values) {
    for (const t of targets) {
      const dist = Math.abs(v - t.pos);
      if (dist <= threshold && dist < best.dist) {
        best = {
          delta: t.pos - v,
          guide: { orientation, pos: t.pos, kind: t.kind },
          dist,
        };
      }
    }
  }
  return { delta: best.delta, guide: best.guide };
}

function pageTargets(
  pageW: number,
  pageH: number,
  inset: number,
): {
  x: { pos: number; kind: SnapGuide["kind"] }[];
  y: { pos: number; kind: SnapGuide["kind"] }[];
} {
  return {
    x: [
      { pos: inset, kind: "margin" },
      { pos: pageW - inset, kind: "margin" },
      { pos: pageW / 2, kind: "center" },
    ],
    y: [
      { pos: inset, kind: "margin" },
      { pos: pageH - inset, kind: "margin" },
      { pos: pageH / 2, kind: "center" },
    ],
  };
}

function peerTargets(peers: DesignFrame[]): {
  x: { pos: number; kind: SnapGuide["kind"] }[];
  y: { pos: number; kind: SnapGuide["kind"] }[];
} {
  const x: { pos: number; kind: SnapGuide["kind"] }[] = [];
  const y: { pos: number; kind: SnapGuide["kind"] }[] = [];
  for (const p of peers) {
    x.push(
      { pos: p.x, kind: "peer" },
      { pos: p.x + p.width, kind: "peer" },
      { pos: p.x + p.width / 2, kind: "peer" },
    );
    y.push(
      { pos: p.y, kind: "peer" },
      { pos: p.y + p.height, kind: "peer" },
      { pos: p.y + p.height / 2, kind: "peer" },
    );
  }
  return { x, y };
}

/**
 * Snap on move/resize: page margins, page center, nearby peers only.
 * Grid is applied quietly (no guide spam). Peer list should already be
 * filtered / cached by the caller when possible.
 */
export function snapFrameWithGuides(
  frame: DesignFrame,
  opts: {
    enabled: boolean;
    gridSize?: number;
    pageW: number;
    pageH: number;
    inset: number;
    peers: DesignFrame[];
    threshold?: number;
    /** When false, skip grid quantization (caller may apply on release). */
    applyGrid?: boolean;
    /** Pre-filtered peers — skip nearbyPeers if true. */
    peersAreNearby?: boolean;
  },
): SnapResult {
  const threshold = opts.threshold ?? ALIGN_THRESHOLD;
  let { x, y } = frame;
  const { width, height } = frame;
  const guides: SnapGuide[] = [];
  if (!opts.enabled) {
    return {
      frame: clampFrameToInset(
        { x, y, width, height },
        opts.pageW,
        opts.pageH,
        opts.inset,
      ),
      guides,
    };
  }

  const peers = opts.peersAreNearby
    ? opts.peers
    : nearbyPeers({ x, y, width, height }, opts.peers);

  const page = pageTargets(opts.pageW, opts.pageH, opts.inset);
  const peer = peerTargets(peers);
  const targetsX = [...page.x, ...peer.x];
  const targetsY = [...page.y, ...peer.y];

  const sx = bestAlign(
    [x, x + width, x + width / 2],
    targetsX,
    threshold,
    "v",
  );
  if (sx.guide) {
    x += sx.delta;
    guides.push(sx.guide);
  }

  const sy = bestAlign(
    [y, y + height, y + height / 2],
    targetsY,
    threshold,
    "h",
  );
  if (sy.guide) {
    y += sy.delta;
    guides.push(sy.guide);
  }

  // Soft grid only when not already locked to an align guide — no grid guides.
  if (opts.applyGrid !== false) {
    const grid = opts.gridSize ?? DEFAULT_GRID;
    if (!sx.guide) x = snapValue(x, grid, true);
    if (!sy.guide) y = snapValue(y, grid, true);
  }

  return {
    frame: clampFrameToInset(
      { x, y, width, height },
      opts.pageW,
      opts.pageH,
      opts.inset,
    ),
    guides,
  };
}

export function snapFrame(
  frame: DesignFrame,
  opts?: { grid?: number; enabled?: boolean },
): DesignFrame {
  const grid = opts?.grid ?? DEFAULT_GRID;
  const enabled = opts?.enabled ?? true;
  return {
    x: snapValue(frame.x, grid, enabled),
    y: snapValue(frame.y, grid, enabled),
    width: Math.max(grid, snapValue(frame.width, grid, enabled)),
    height: Math.max(grid, snapValue(frame.height, grid, enabled)),
  };
}

export function snapToPeers(
  frame: DesignFrame,
  peers: DesignFrame[],
  threshold = ALIGN_THRESHOLD,
): DesignFrame {
  return snapFrameWithGuides(frame, {
    enabled: true,
    pageW: 10000,
    pageH: 10000,
    inset: 0,
    peers,
    threshold,
    applyGrid: false,
  }).frame;
}
