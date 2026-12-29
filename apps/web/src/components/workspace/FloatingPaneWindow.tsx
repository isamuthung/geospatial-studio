"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { PanelTop, X } from "lucide-react";
import { useLatestRef } from "@/lib/use-latest-ref";

import type { FloatingPaneGeometry } from "@/lib/workspace-board";

export type { FloatingPaneGeometry };

type Props = {
  title: ReactNode;
  open: boolean;
  geometry: FloatingPaneGeometry;
  onGeometryChange: (g: FloatingPaneGeometry) => void;
  /** Fires during drag/resize (for snap cues) without committing. */
  onGeometryLive?: (g: FloatingPaneGeometry) => void;
  onClose: () => void;
  onDock?: () => void;
  onUndock?: () => void;
  docked?: boolean;
  children: ReactNode;
  className?: string;
  paneId?: string;
  /** Soft minimums for edge-resize (defaults suit tablet panes). */
  minW?: number;
  minH?: number;
  /** Replaces default dock/undock/close cluster (e.g. custom placement + close). */
  headerEnd?: ReactNode;
  /** When set with onDock, releasing near that screen edge docks the pane. */
  snapDockEdge?: "right";
};

const FloatingPaneHostContext = createContext(true);

/**
 * Floating panes portal to the document, so a parked Sheets tab would
 * otherwise keep them on top of Docs or Slides. `visible` false unmounts
 * the window only; the pane's own state stays mounted above this provider.
 */
export function FloatingPaneHost({
  visible,
  children,
}: {
  visible: boolean;
  children: ReactNode;
}) {
  return (
    <FloatingPaneHostContext.Provider value={visible}>
      {children}
    </FloatingPaneHostContext.Provider>
  );
}

type ResizeEdge = "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw";

const EDGE_CURSORS: Record<ResizeEdge, string> = {
  n: "ns-resize",
  s: "ns-resize",
  e: "ew-resize",
  w: "ew-resize",
  ne: "nesw-resize",
  nw: "nwse-resize",
  se: "nwse-resize",
  sw: "nesw-resize",
};

/** Draggable + edge-resizable floating tool window. */
export function FloatingPaneWindow({
  title,
  open,
  geometry,
  onGeometryChange,
  onGeometryLive,
  onClose,
  onDock,
  onUndock,
  docked,
  children,
  className = "",
  paneId,
  minW = 280,
  minH = 240,
  headerEnd,
  snapDockEdge,
}: Props) {
  const dragRef = useRef<{
    ox: number;
    oy: number;
    gx: number;
    gy: number;
  } | null>(null);
  const resizeRef = useRef<{
    edge: ResizeEdge;
    ox: number;
    oy: number;
    orig: FloatingPaneGeometry;
  } | null>(null);
  const [local, setLocal] = useState(geometry);
  const hostVisible = useContext(FloatingPaneHostContext);
  const localRef = useLatestRef(local);

  const clamp = useCallback(
    (g: FloatingPaneGeometry): FloatingPaneGeometry => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const w = Math.min(Math.max(minW, g.w), vw - 16);
      const h = Math.min(Math.max(minH, g.h), vh - 16);
      const x = Math.min(Math.max(8, g.x), vw - w - 8);
      const y = Math.min(Math.max(56, g.y), vh - h - 8);
      return { x, y, w, h };
    },
    [minW, minH],
  );

  useEffect(() => {
    if (!open) return;
    const id = window.setTimeout(() => setLocal(clamp(geometry)), 0);
    return () => window.clearTimeout(id);
  }, [open, geometry.x, geometry.y, geometry.w, geometry.h, clamp]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  function onHeaderDown(e: ReactPointerEvent) {
    if ((e.target as HTMLElement).closest("button")) return;
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    dragRef.current = {
      ox: e.clientX,
      oy: e.clientY,
      gx: local.x,
      gy: local.y,
    };
  }

  function onHeaderMove(e: ReactPointerEvent) {
    const d = dragRef.current;
    if (!d) return;
    const next = clamp({
      ...localRef.current,
      x: d.gx + (e.clientX - d.ox),
      y: d.gy + (e.clientY - d.oy),
    });
    setLocal(next);
    onGeometryLive?.(next);
  }

  function onHeaderUp(e: ReactPointerEvent) {
    if (!dragRef.current) return;
    dragRef.current = null;
    const el = document.elementFromPoint(e.clientX, e.clientY);
    if (onDock && el?.closest("[data-tab-strip]")) {
      onDock();
      return;
    }
    if (
      snapDockEdge === "right" &&
      onDock &&
      typeof window !== "undefined" &&
      localRef.current.x + localRef.current.w > window.innerWidth - 56
    ) {
      onDock();
      return;
    }
    onGeometryChange(localRef.current);
  }

  function onResizeDown(edge: ResizeEdge, e: ReactPointerEvent) {
    e.preventDefault();
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    resizeRef.current = {
      edge,
      ox: e.clientX,
      oy: e.clientY,
      orig: { ...local },
    };
  }

  function onResizeMove(e: ReactPointerEvent) {
    const r = resizeRef.current;
    if (!r) return;
    const dx = e.clientX - r.ox;
    const dy = e.clientY - r.oy;
    let { x, y, w, h } = r.orig;
    const edge = r.edge;

    if (edge.includes("e")) w = r.orig.w + dx;
    if (edge.includes("s")) h = r.orig.h + dy;
    if (edge.includes("w")) {
      w = r.orig.w - dx;
      x = r.orig.x + dx;
    }
    if (edge.includes("n")) {
      h = r.orig.h - dy;
      y = r.orig.y + dy;
    }

    // Keep opposite edge fixed when hitting min size
    if (w < minW) {
      if (edge.includes("w")) x = r.orig.x + r.orig.w - minW;
      w = minW;
    }
    if (h < minH) {
      if (edge.includes("n")) y = r.orig.y + r.orig.h - minH;
      h = minH;
    }

    setLocal(clamp({ x, y, w, h }));
  }

  function onResizeUp() {
    if (!resizeRef.current) return;
    resizeRef.current = null;
    onGeometryChange(localRef.current);
  }

  if (!open || !hostVisible) return null;

  const handles: { edge: ResizeEdge; className: string }[] = [
    { edge: "n", className: "left-3 right-3 top-0 h-2 cursor-ns-resize" },
    { edge: "s", className: "left-3 right-3 bottom-0 h-2 cursor-ns-resize" },
    { edge: "e", className: "top-3 bottom-3 right-0 w-2 cursor-ew-resize" },
    { edge: "w", className: "top-3 bottom-3 left-0 w-2 cursor-ew-resize" },
    { edge: "ne", className: "right-0 top-0 size-3.5 cursor-nesw-resize" },
    { edge: "nw", className: "left-0 top-0 size-3.5 cursor-nwse-resize" },
    { edge: "se", className: "right-0 bottom-0 size-3.5 cursor-nwse-resize" },
    { edge: "sw", className: "left-0 bottom-0 size-3.5 cursor-nesw-resize" },
  ];

  return createPortal(
    <div
      data-floating-pane={paneId || title}
      className={`pointer-events-auto fixed z-[220] flex flex-col overflow-hidden rounded-lg border border-zinc-200/80 bg-white shadow-xl ${className}`}
      style={{
        left: local.x,
        top: local.y,
        width: local.w,
        height: local.h,
      }}
    >
      {handles.map(({ edge, className: cls }) => (
        <div
          key={edge}
          role="separator"
          aria-orientation={
            edge === "n" || edge === "s"
              ? "horizontal"
              : edge === "e" || edge === "w"
                ? "vertical"
                : undefined
          }
          title="Drag to resize"
          className={`absolute z-20 ${cls}`}
          style={{ cursor: EDGE_CURSORS[edge] }}
          onPointerDown={(e) => onResizeDown(edge, e)}
          onPointerMove={onResizeMove}
          onPointerUp={onResizeUp}
          onPointerCancel={onResizeUp}
        />
      ))}

      <div
        className="flex shrink-0 cursor-grab items-center gap-1.5 bg-white px-2 py-1 active:cursor-grabbing"
        style={{
          borderBottom:
            "1px solid color-mix(in srgb, var(--accent) 12%, transparent)",
        }}
        onPointerDown={onHeaderDown}
        onPointerMove={onHeaderMove}
        onPointerUp={onHeaderUp}
        onPointerCancel={onHeaderUp}
      >
        <div className="min-w-0 flex-1 truncate text-[12px] font-semibold text-zinc-800">
          {title}
        </div>
        <div className="flex items-center gap-0.5">
          {headerEnd != null ? (
            headerEnd
          ) : (
            <>
              {docked && onUndock ? (
                <button
                  type="button"
                  onClick={onUndock}
                  className="inline-flex size-6 cursor-pointer items-center justify-center rounded text-zinc-500 hover:bg-[var(--accent-soft)] hover:text-[var(--accent)]"
                  title="Pop out"
                  aria-label="Pop out"
                >
                  <PanelTop className="size-3.5" strokeWidth={1.75} />
                </button>
              ) : null}
              {onDock && !docked ? (
                <button
                  type="button"
                  onClick={onDock}
                  className="inline-flex size-6 cursor-pointer items-center justify-center rounded text-zinc-500 hover:bg-[var(--accent-soft)] hover:text-[var(--accent)]"
                  title="Dock as tab"
                  aria-label="Dock as tab"
                >
                  <svg viewBox="0 0 16 16" className="size-3.5" fill="none" aria-hidden>
                    <rect
                      x="2.5"
                      y="3.5"
                      width="7"
                      height="9"
                      rx="1"
                      stroke="currentColor"
                      strokeWidth="1.2"
                    />
                    <rect
                      x="6.5"
                      y="5.5"
                      width="7"
                      height="7"
                      rx="1"
                      stroke="currentColor"
                      strokeWidth="1.2"
                    />
                  </svg>
                </button>
              ) : null}
              <button
                type="button"
                onPointerDown={(e) => {
                  e.stopPropagation();
                  e.preventDefault();
                  onClose();
                }}
                onClick={(e) => {
                  e.stopPropagation();
                  onClose();
                }}
                className="relative z-10 inline-flex size-6 cursor-pointer items-center justify-center rounded text-zinc-400 hover:bg-zinc-100 hover:text-zinc-800"
                title="Close"
                aria-label="Close"
              >
                <X className="size-3.5" strokeWidth={1.75} />
              </button>
            </>
          )}
        </div>
      </div>
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-white">
        {children}
      </div>
    </div>,
    document.body,
  );
}

/** Right-edge fallback. Open paths use `defaultSpatialToolsGeometry()`. */
export const DEFAULT_SPATIAL_TOOLS_GEOM: FloatingPaneGeometry = {
  x: 10000,
  y: 72,
  w: 380,
  h: 460,
};

export const DEFAULT_SYMBOLOGY_GEOM: FloatingPaneGeometry = {
  x: 48,
  y: 72,
  w: 380,
  h: 400,
};
