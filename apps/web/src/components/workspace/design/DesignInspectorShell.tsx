"use client";

import {
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { ArrowLeft, PanelRight, PictureInPicture2, X } from "lucide-react";

export type DesignInspectorMode = "docked" | "floating";

/** Docked inspector width — keep in sync with default docked shell width. */
export const DESIGN_INSPECTOR_DOCK_W = 300;

/** Docs Citations push column — room for Citations / Style / Page. */
export const DESIGN_INSPECTOR_CITATIONS_DOCK_W = 340;

/** Wider dock for Source AI / upload Citations overlays. */
export const DESIGN_INSPECTOR_OVERLAY_DOCK_W = 380;

type Props = {
  title: string;
  mode: DesignInspectorMode;
  onModeChange: (mode: DesignInspectorMode) => void;
  onClose: () => void;
  children: ReactNode;
  /** Hide the header back arrow (e.g. when a ribbon toggle already closes the pane). */
  hideBack?: boolean;
  /** Extra controls in the header (before float/close), e.g. open Design tab. */
  titleActions?: ReactNode;
  /**
   * Replaces the title text in the header (e.g. inline section tabs).
   * When set, `title` is used for accessibility only.
   */
  titleContent?: ReactNode;
  /** Fixed content under the header (e.g. section tabs) — does not scroll. */
  stickyBelowHeader?: ReactNode;
  /** Docked panel width in px (default {@link DESIGN_INSPECTOR_DOCK_W}). */
  dockWidthPx?: number;
  /** When false, hide pop-out and always show docked layout. */
  allowFloating?: boolean;
  /**
   * overlay — absolute right dock (default).
   * push — relative full-height column for flex layouts that shift the canvas.
   */
  layout?: "overlay" | "push";
};

/**
 * Design inspector chrome — pinned to the right (default) or free-floating.
 * Both modes overlay the canvas so selecting never resizes the page/frame
 * unless `layout="push"`.
 */
export function DesignInspectorShell({
  title,
  mode,
  onModeChange,
  onClose,
  children,
  hideBack = false,
  titleActions,
  titleContent,
  stickyBelowHeader,
  dockWidthPx = DESIGN_INSPECTOR_DOCK_W,
  allowFloating = true,
  layout = "overlay",
}: Props) {
  /** null = pin to top-right so the panel does not cover the selection. */
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const dragRef = useRef<{
    ox: number;
    oy: number;
    px: number;
    py: number;
  } | null>(null);

  const effectiveMode: DesignInspectorMode =
    allowFloating === false ? "docked" : mode;

  useEffect(() => {
    if (effectiveMode === "docked") {
      const id = window.setTimeout(() => setPos(null), 0);
      return () => window.clearTimeout(id);
    }
  }, [effectiveMode]);

  function onHeaderDown(e: ReactPointerEvent) {
    if (effectiveMode !== "floating") return;
    if ((e.target as HTMLElement).closest("button")) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const el = e.currentTarget.parentElement;
    const parent = el?.offsetParent as HTMLElement | null;
    const rect = el?.getBoundingClientRect();
    const parentRect = parent?.getBoundingClientRect();
    const startX =
      pos?.x ??
      (rect && parentRect
        ? Math.max(8, rect.left - parentRect.left)
        : 12);
    const startY = pos?.y ?? (rect && parentRect ? rect.top - parentRect.top : 52);
    dragRef.current = { ox: e.clientX, oy: e.clientY, px: startX, py: startY };
  }
  function onHeaderMove(e: ReactPointerEvent) {
    if (effectiveMode !== "floating") return;
    const d = dragRef.current;
    if (!d) return;
    setPos({
      x: Math.max(8, d.px + (e.clientX - d.ox)),
      y: Math.max(8, d.py + (e.clientY - d.oy)),
    });
  }
  function onHeaderUp() {
    dragRef.current = null;
  }

  const header = (
    <div
      className={`flex shrink-0 items-center border-b border-zinc-100 bg-white ${
        titleContent ? "h-7 gap-0 p-0" : "gap-1.5 px-3 py-2"
      } ${
        effectiveMode === "floating" ? "cursor-grab active:cursor-grabbing" : ""
      }`}
      onPointerDown={onHeaderDown}
      onPointerMove={onHeaderMove}
      onPointerUp={onHeaderUp}
      onPointerCancel={onHeaderUp}
    >
      {hideBack ? null : (
        <button
          type="button"
          onClick={onClose}
          className="inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded text-zinc-400 hover:bg-zinc-100 hover:text-zinc-800"
          aria-label="Back"
          title="Back"
        >
          <ArrowLeft className="size-3.5" strokeWidth={1.75} />
        </button>
      )}
      {titleContent ? (
        <div
          className="flex h-full min-w-0 flex-1 items-stretch"
          aria-label={title}
        >
          {titleContent}
        </div>
      ) : (
        <p className="min-w-0 flex-1 truncate text-[12px] font-semibold text-zinc-800">
          {title}
        </p>
      )}
      <div
        className={`flex shrink-0 items-center gap-0.5 ${
          titleContent ? "pr-1" : ""
        }`}
      >
      {titleActions}
      {allowFloating ? (
        <button
          type="button"
          title={effectiveMode === "docked" ? "Pop out" : "Pin to right"}
          onClick={() =>
            onModeChange(effectiveMode === "docked" ? "floating" : "docked")
          }
          className="inline-flex size-6 cursor-pointer items-center justify-center rounded text-zinc-400 hover:bg-zinc-100 hover:text-zinc-800"
        >
          {effectiveMode === "docked" ? (
            <PictureInPicture2 className="size-3.5" strokeWidth={1.75} />
          ) : (
            <PanelRight className="size-3.5" strokeWidth={1.75} />
          )}
        </button>
      ) : null}
      <button
        type="button"
        onClick={onClose}
        className="inline-flex size-6 cursor-pointer items-center justify-center rounded text-zinc-400 hover:bg-zinc-100 hover:text-zinc-800"
        aria-label="Close"
      >
        <X className="size-3.5" strokeWidth={1.75} />
      </button>
      </div>
    </div>
  );

  if (effectiveMode === "docked") {
    if (layout === "push") {
      return (
        <div
          data-export-hide
          data-design-chrome
          className="pointer-events-auto flex h-full w-full flex-col border-l border-zinc-200/80 bg-white"
        >
          {header}
          {stickyBelowHeader}
          <div className="no-scrollbar min-h-0 flex-1 overflow-y-auto overscroll-contain px-3.5 py-3 text-[11px]">
            {children}
          </div>
        </div>
      );
    }
    return (
      <div
        data-export-hide
        data-design-chrome
        className="pointer-events-auto absolute top-0 right-0 z-10 flex h-full flex-col border-l border-zinc-200/80 bg-white shadow-xl"
        style={{ width: dockWidthPx }}
      >
        {header}
        {stickyBelowHeader}
        <div className="no-scrollbar min-h-0 flex-1 overflow-y-auto overscroll-contain px-3.5 py-3 text-[11px]">
          {children}
        </div>
      </div>
    );
  }

  return (
    <div
      data-export-hide
      data-design-chrome
      className="pointer-events-auto absolute z-10 flex w-72 flex-col overflow-hidden rounded-lg border border-zinc-200/80 bg-white shadow-xl"
      style={
        pos
          ? { left: pos.x, top: pos.y }
          : { right: 12, top: 52 }
      }
    >
      {header}
      {stickyBelowHeader}
      <div className="no-scrollbar max-h-[60vh] space-y-3 overflow-y-auto overscroll-contain px-3.5 py-3 text-[11px]">
        {children}
      </div>
    </div>
  );
}
