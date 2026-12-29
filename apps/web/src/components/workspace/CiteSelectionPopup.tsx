"use client";

import { useEffect, useLayoutEffect, useState } from "react";

export type CiteSelectionAnchor = {
  left: number;
  top: number;
  bottom: number;
};

type Props = {
  open: boolean;
  label?: string;
  /** Viewport coordinates from getBoundingClientRect() */
  anchor: CiteSelectionAnchor | null;
  onCite: () => void;
  onDismiss?: () => void;
};

/**
 * Floating Cite control shared by PDF viewer + Docs AI Bundle reader.
 * Follows the selection, flips above when near the viewport bottom, clamps to edges.
 */
export function CiteSelectionPopup({
  open,
  label = "Cite",
  anchor,
  onCite,
  onDismiss,
}: Props) {
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);

  useLayoutEffect(() => {
    if (!open || !anchor) {
      const id = window.setTimeout(() => setPos(null), 0);
      return () => window.clearTimeout(id);
    }
    const pad = 8;
    const btnW = Math.max(88, Math.round(label.length * 7.2 + 28));
    const btnH = 32;
    const preferBelow = anchor.bottom + 8;
    const preferAbove = anchor.top - btnH - 8;
    const spaceBelow = window.innerHeight - preferBelow;
    let top =
      spaceBelow < btnH + pad && preferAbove > pad ? preferAbove : preferBelow;
    top = Math.max(pad, Math.min(top, window.innerHeight - btnH - pad));
    let left = anchor.left;
    left = Math.max(pad + btnW / 2, Math.min(left, window.innerWidth - pad - btnW / 2));
    const id = window.setTimeout(() => setPos({ left, top }), 0);
    return () => window.clearTimeout(id);
  }, [open, anchor, label]);

  useEffect(() => {
    if (!open) return;
    function onScroll() {
      onDismiss?.();
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onDismiss?.();
    }
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [open, onDismiss]);

  if (!open || !pos) return null;

  return (
    <div
      className="fixed z-[80] -translate-x-1/2 rounded-md border border-[var(--accent)]/35 bg-white p-0.5 shadow-lg"
      style={{ left: pos.left, top: pos.top }}
      onMouseDown={(e) => e.preventDefault()}
    >
      <button
        type="button"
        className="rounded px-2.5 py-1 text-[11px] font-semibold text-[var(--accent)] hover:bg-[var(--accent-soft)]"
        onClick={onCite}
      >
        {label}
      </button>
    </div>
  );
}

/** Build a viewport anchor from the current selection range (if any). */
export function selectionAnchorFromWindow(): CiteSelectionAnchor | null {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return null;
  const text = (sel.toString() || "").replace(/\s+/g, " ").trim();
  if (text.length < 2) return null;
  const range = sel.getRangeAt(0);
  const rect = range.getBoundingClientRect();
  if (!rect.width && !rect.height) return null;
  return {
    left: rect.left + rect.width / 2,
    top: rect.top,
    bottom: rect.bottom,
  };
}
