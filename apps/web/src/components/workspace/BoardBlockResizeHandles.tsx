"use client";

import { useRef, type PointerEvent as ReactPointerEvent } from "react";

export type BoardResizeHandle = "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw";

export type BoardBlockRect = {
  x: number;
  y: number;
  w: number;
  h: number;
};

const HANDLES: { id: BoardResizeHandle; className: string }[] = [
  {
    id: "nw",
    className:
      "left-0 top-0 -translate-x-1/2 -translate-y-1/2 cursor-nwse-resize",
  },
  {
    id: "n",
    className:
      "left-1/2 top-0 -translate-x-1/2 -translate-y-1/2 cursor-ns-resize",
  },
  {
    id: "ne",
    className:
      "right-0 top-0 translate-x-1/2 -translate-y-1/2 cursor-nesw-resize",
  },
  {
    id: "e",
    className:
      "right-0 top-1/2 translate-x-1/2 -translate-y-1/2 cursor-ew-resize",
  },
  {
    id: "se",
    className:
      "right-0 bottom-0 translate-x-1/2 translate-y-1/2 cursor-nwse-resize",
  },
  {
    id: "s",
    className:
      "left-1/2 bottom-0 -translate-x-1/2 translate-y-1/2 cursor-ns-resize",
  },
  {
    id: "sw",
    className:
      "left-0 bottom-0 -translate-x-1/2 translate-y-1/2 cursor-nesw-resize",
  },
  {
    id: "w",
    className:
      "left-0 top-1/2 -translate-x-1/2 -translate-y-1/2 cursor-ew-resize",
  },
];

function computeRect(
  handle: BoardResizeHandle,
  start: BoardBlockRect,
  dxBoard: number,
  dyBoard: number,
  minW: number,
  minH: number,
): BoardBlockRect {
  let { x, y, w, h } = start;
  if (handle.includes("e")) w = start.w + dxBoard;
  if (handle.includes("s")) h = start.h + dyBoard;
  if (handle.includes("w")) {
    w = start.w - dxBoard;
    x = start.x + dxBoard;
  }
  if (handle.includes("n")) {
    h = start.h - dyBoard;
    y = start.y + dyBoard;
  }

  // Clamp size; keep the opposite edge fixed when min-size binds.
  if (w < minW) {
    if (handle.includes("w")) x = start.x + start.w - minW;
    w = minW;
  }
  if (h < minH) {
    if (handle.includes("n")) y = start.y + start.h - minH;
    h = minH;
  }

  return {
    x: Math.round(x),
    y: Math.round(y),
    w: Math.round(w),
    h: Math.round(h),
  };
}

/**
 * Edge/corner resize grips for map-board cards (chart/table).
 * Screen deltas are converted to board units via `zoom` (same as block drag).
 */
export function BoardBlockResizeHandles({
  rect,
  zoom,
  minW,
  minH,
  onResizePreview,
  onResizeCommit,
}: {
  rect: BoardBlockRect;
  zoom: number;
  minW: number;
  minH: number;
  onResizePreview?: (next: BoardBlockRect) => void;
  onResizeCommit: (next: BoardBlockRect) => void;
}) {
  const drag = useRef<{
    handle: BoardResizeHandle;
    startClientX: number;
    startClientY: number;
    start: BoardBlockRect;
    last: BoardBlockRect;
  } | null>(null);

  function onDown(handle: BoardResizeHandle, e: ReactPointerEvent) {
    e.preventDefault();
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const start = { ...rect };
    drag.current = {
      handle,
      startClientX: e.clientX,
      startClientY: e.clientY,
      start,
      last: start,
    };
  }

  function onMove(e: ReactPointerEvent) {
    const d = drag.current;
    if (!d) return;
    const z = Math.max(0.01, zoom || 1);
    const next = computeRect(
      d.handle,
      d.start,
      (e.clientX - d.startClientX) / z,
      (e.clientY - d.startClientY) / z,
      minW,
      minH,
    );
    d.last = next;
    onResizePreview?.(next);
  }

  function onUp() {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    onResizeCommit(d.last);
  }

  return (
    <>
      {HANDLES.map((h) => (
        <div
          key={h.id}
          data-interactive
          data-board-resize
          className={`pointer-events-auto absolute z-[20] size-2.5 rounded-sm border border-[var(--accent)] bg-white shadow-sm ${h.className}`}
          onPointerDown={(e) => onDown(h.id, e)}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onUp}
        />
      ))}
    </>
  );
}
