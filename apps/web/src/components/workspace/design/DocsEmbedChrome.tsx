"use client";

import {
  useRef,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from "react";

import type { DesignTextWrap } from "@/lib/design-document";
import {
  inferDocsEmbedFlow,
  normalizeDocsEmbedFlow,
  type DocsEmbedFlow,
} from "@/lib/design-document";

export type DocsWrapMode = DocsEmbedFlow;

/**
 * Docs embed layout in the text flow.
 * - Wrap: float left/right from `offsetX`; text flows beside with a gutter.
 * - Break: clear both (text above/below only); horizontal position from `offsetX` (not centered).
 * Embeds may bleed into page margins (`offsetX` / width past the text column); body text stays inset.
 */
export function docsEmbedLayoutStyle(opts: {
  wrap: DesignTextWrap | undefined;
  widthPx: number;
  /** Text column width (page − 2×inset). */
  pageInnerW: number;
  /** Page margin inset (px). */
  inset: number;
  /** Left offset from the text column’s left edge (may be negative to enter the margin). */
  offsetX?: number;
}): CSSProperties {
  const mode = normalizeDocsEmbedFlow(opts.wrap);
  const inset = Math.max(0, opts.inset);
  const innerW = Math.max(120, opts.pageInnerW);
  const maxW = innerW + inset * 2;
  const w = Math.max(48, Math.min(opts.widthPx, maxW));
  const minX = -inset;
  const maxX = innerW - w + inset;
  const x = Math.max(minX, Math.min(maxX, opts.offsetX ?? 0));

  if (mode === "wrap") {
    const center = x + w / 2;
    if (center >= innerW / 2) {
      const rightGap = innerW - (x + w);
      return {
        float: "right",
        clear: "none",
        width: w,
        marginTop: 4,
        marginBottom: 12,
        marginRight: Math.max(0, rightGap),
        marginLeft: 16,
        position: "relative",
        zIndex: 2,
      };
    }
    return {
      float: "left",
      clear: "none",
      width: w,
      marginTop: 4,
      marginBottom: 12,
      marginLeft: x,
      marginRight: 16,
      position: "relative",
      zIndex: 2,
    };
  }

  // break — own band; text does not sit beside it
  return {
    display: "block",
    clear: "both",
    float: "none",
    width: w,
    maxWidth: maxW,
    marginTop: 6,
    marginBottom: 8,
    marginLeft: x,
    marginRight: 0,
    position: "relative",
    zIndex: 2,
  };
}

/** Clamp Docs embed horizontal offset (content-left origin; margin bleed allowed). */
export function clampDocsEmbedOffsetX(
  offsetX: number,
  widthPx: number,
  pageInnerW: number,
  inset: number,
): number {
  const innerW = Math.max(120, pageInnerW);
  const maxW = innerW + inset * 2;
  const w = Math.max(48, Math.min(widthPx, maxW));
  const minX = -inset;
  const maxX = innerW - w + inset;
  return Math.max(minX, Math.min(maxX, offsetX));
}

export { inferDocsEmbedFlow };

type ResizeHandle = "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw";

const HANDLES: { id: ResizeHandle; className: string }[] = [
  { id: "nw", className: "left-0 top-0 -translate-x-1/2 -translate-y-1/2 cursor-nwse-resize" },
  { id: "n", className: "left-1/2 top-0 -translate-x-1/2 -translate-y-1/2 cursor-ns-resize" },
  { id: "ne", className: "right-0 top-0 translate-x-1/2 -translate-y-1/2 cursor-nesw-resize" },
  { id: "e", className: "right-0 top-1/2 translate-x-1/2 -translate-y-1/2 cursor-ew-resize" },
  { id: "se", className: "right-0 bottom-0 translate-x-1/2 translate-y-1/2 cursor-nwse-resize" },
  { id: "s", className: "left-1/2 bottom-0 -translate-x-1/2 translate-y-1/2 cursor-ns-resize" },
  { id: "sw", className: "left-0 bottom-0 -translate-x-1/2 translate-y-1/2 cursor-nesw-resize" },
  { id: "w", className: "left-0 top-1/2 -translate-x-1/2 -translate-y-1/2 cursor-ew-resize" },
];

export type DocsEmbedResizeResult = {
  width: number;
  height: number;
  /** Delta applied to frame.x when resizing from the west edge. */
  deltaX: number;
};

/**
 * Corner/edge resize grips. Commits on pointerup (live preview via onResizePreview)
 * so chart/map embeds are not re-laid out on every mouse tick.
 */
export function DocsEmbedResizeHandles({
  width,
  height,
  maxWidth,
  locked,
  lockAspect = false,
  onResizePreview,
  onResizeCommit,
  onResizeActiveChange,
}: {
  width: number;
  height: number;
  maxWidth: number;
  locked?: boolean;
  /** Map legends scale uniformly — the box always hugs the painted legend. */
  lockAspect?: boolean;
  onResizePreview?: (next: DocsEmbedResizeResult) => void;
  onResizeCommit: (next: DocsEmbedResizeResult) => void;
  /** True while a resize drag is in progress (for scroll anchoring). */
  onResizeActiveChange?: (active: boolean) => void;
}) {
  const drag = useRef<{
    handle: ResizeHandle;
    startX: number;
    startY: number;
    startW: number;
    startH: number;
    last: DocsEmbedResizeResult;
  } | null>(null);

  if (locked) return null;

  function compute(
    handle: ResizeHandle,
    startW: number,
    startH: number,
    dx: number,
    dy: number,
  ): DocsEmbedResizeResult {
    let nextW = startW;
    let nextH = startH;
    let deltaX = 0;
    if (handle.includes("e")) nextW = startW + dx;
    if (handle.includes("w")) {
      nextW = startW - dx;
      const clampedW = Math.max(80, Math.min(maxWidth, Math.round(nextW)));
      deltaX = startW - clampedW;
      nextW = clampedW;
    } else {
      nextW = Math.max(80, Math.min(maxWidth, Math.round(nextW)));
    }
    if (handle.includes("s")) nextH = startH + dy;
    if (handle.includes("n")) nextH = startH - dy;
    nextH = Math.max(60, Math.round(nextH));
    if (!Number.isFinite(nextW)) nextW = startW;
    if (!Number.isFinite(nextH)) nextH = startH;
    if (!Number.isFinite(deltaX)) deltaX = 0;
    if (lockAspect) {
      const aspect = startW / Math.max(1, startH);
      const scale =
        handle === "e" || handle === "w"
          ? nextW / startW
          : handle === "n" || handle === "s"
            ? nextH / startH
            : Math.abs(nextW / startW - 1) > Math.abs(nextH / startH - 1)
              ? nextW / startW
              : nextH / startH;
      nextW = Math.max(80, Math.min(maxWidth, Math.round(startW * scale)));
      nextH = Math.max(60, Math.round(nextW / aspect));
      if (handle.includes("w")) deltaX = startW - nextW;
    }
    return { width: nextW, height: nextH, deltaX };
  }

  function onDown(handle: ResizeHandle, e: ReactPointerEvent) {
    e.preventDefault();
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const last = { width, height, deltaX: 0 };
    drag.current = {
      handle,
      startX: e.clientX,
      startY: e.clientY,
      startW: width,
      startH: height,
      last,
    };
    onResizeActiveChange?.(true);
  }

  function onMove(e: ReactPointerEvent) {
    const d = drag.current;
    if (!d) return;
    const next = compute(
      d.handle,
      d.startW,
      d.startH,
      e.clientX - d.startX,
      e.clientY - d.startY,
    );
    d.last = next;
    onResizePreview?.(next);
  }

  function onUp() {
    const d = drag.current;
    drag.current = null;
    onResizeActiveChange?.(false);
    if (!d) return;
    onResizeCommit(d.last);
  }

  return (
    <>
      {HANDLES.map((h) => (
        <div
          key={h.id}
          data-export-hide
          data-docs-resize
          className={`pointer-events-auto absolute z-[40] size-3 rounded-sm border border-zinc-400 bg-white shadow-sm ${h.className}`}
          onPointerDown={(e) => onDown(h.id, e)}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onUp}
        />
      ))}
    </>
  );
}

/** Compact floating chrome on Docs embeds (overlays the asset, not under following text). */
export function DocsEmbedToolbar({
  canMoveUp,
  canMoveDown,
  onMoveUp,
  onMoveDown,
  optionsLabel,
  onOpenOptions,
  onRemove,
}: {
  canMoveUp: boolean;
  canMoveDown: boolean;
  onMoveUp: () => void;
  onMoveDown: () => void;
  optionsLabel: string;
  onOpenOptions: () => void;
  onRemove: () => void;
}) {
  return (
    <div
      data-export-hide
      data-design-chrome
      className="pointer-events-auto absolute top-1.5 right-1.5 z-[30] flex items-center gap-0.5 rounded-md border border-zinc-200/90 bg-white/95 px-0.5 py-0.5 shadow-md backdrop-blur-[2px]"
      onClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <button
        type="button"
        title="Move up"
        aria-label="Move up"
        disabled={!canMoveUp}
        className="inline-flex size-6 items-center justify-center rounded text-zinc-600 hover:bg-zinc-100 disabled:opacity-30"
        onClick={onMoveUp}
      >
        <svg
          viewBox="0 0 16 16"
          className="size-3.5"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.75"
          aria-hidden
        >
          <path d="M8 12V4M4.5 7.5 8 4l3.5 3.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      <button
        type="button"
        title="Move down"
        aria-label="Move down"
        disabled={!canMoveDown}
        className="inline-flex size-6 items-center justify-center rounded text-zinc-600 hover:bg-zinc-100 disabled:opacity-30"
        onClick={onMoveDown}
      >
        <svg
          viewBox="0 0 16 16"
          className="size-3.5"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.75"
          aria-hidden
        >
          <path d="M8 4v8M4.5 8.5 8 12l3.5-3.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      <span className="mx-0.5 h-4 w-px bg-zinc-200" />
      <button
        type="button"
        title={optionsLabel}
        aria-label={optionsLabel}
        className="rounded px-2 py-1 text-[10px] font-medium text-zinc-600 hover:bg-zinc-100 hover:text-zinc-800"
        onClick={onOpenOptions}
      >
        Options
      </button>
      <button
        type="button"
        title="Remove"
        aria-label="Remove"
        className="rounded px-2 py-1 text-[10px] font-medium text-red-600 hover:bg-red-50"
        onClick={onRemove}
      >
        Delete
      </button>
    </div>
  );
}
