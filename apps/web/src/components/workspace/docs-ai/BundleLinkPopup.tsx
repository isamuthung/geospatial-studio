"use client";

import { useEffect, useLayoutEffect, useState } from "react";
import { BookOpen, ExternalLink, Layers } from "lucide-react";

import type { CiteSelectionAnchor } from "@/components/workspace/CiteSelectionPopup";

export type BundleLinkWebpageAction = "open-bundle" | "add-bundle";

type Props = {
  open: boolean;
  url: string;
  anchor: CiteSelectionAnchor | null;
  busy?: boolean;
  kindLabel?: "webpage" | "pdf" | "document";
  /** Off-site relative to the current Bundle page. */
  external?: boolean;
  /** Webpage only: open existing ready Bundle vs add a new one (mutually exclusive). */
  webpageAction?: BundleLinkWebpageAction | null;
  /** Override Add As Bundle label (Research AI: "Add as Source"). */
  addAsLabel?: string;
  /** Also show the add action for PDF / document links. */
  addForPdf?: boolean;
  /** Show Add even when the webpage action is Open Bundle (or none). */
  showAdd?: boolean;
  onOpenBrowserTab: () => void;
  onOpenBundle?: () => void;
  onAddAsBundle: () => void;
  onDismiss?: () => void;
};

/**
 * Floating actions for in-content Bundle hyperlinks (not browser default).
 */
export function BundleLinkPopup({
  open,
  url,
  anchor,
  busy,
  kindLabel = "webpage",
  external = false,
  webpageAction = null,
  addAsLabel,
  addForPdf = false,
  showAdd = false,
  onOpenBrowserTab,
  onOpenBundle,
  onAddAsBundle,
  onDismiss,
}: Props) {
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const isPdf = kindLabel === "pdf" || kindLabel === "document";
  const addLabel = addAsLabel || "Add As Bundle";
  const addRow =
    (isPdf && addForPdf) ||
    webpageAction === "add-bundle" ||
    (showAdd && !isPdf);

  useLayoutEffect(() => {
    if (!open || !anchor) {
      const id = window.setTimeout(() => setPos(null), 0);
      return () => window.clearTimeout(id);
    }
    const pad = 8;
    const menuW = 220;
    const menuH = 88;
    const preferBelow = anchor.bottom + 8;
    const preferAbove = anchor.top - menuH - 8;
    const spaceBelow = window.innerHeight - preferBelow;
    let top =
      spaceBelow < menuH + pad && preferAbove > pad ? preferAbove : preferBelow;
    top = Math.max(pad, Math.min(top, window.innerHeight - menuH - pad));
    let left = anchor.left;
    left = Math.max(
      pad + menuW / 2,
      Math.min(left, window.innerWidth - pad - menuW / 2),
    );
    const id = window.setTimeout(() => setPos({ left, top }), 0);
    return () => window.clearTimeout(id);
  }, [open, anchor, isPdf]);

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
      className="fixed z-[80] w-[13.75rem] -translate-x-1/2 rounded-md border border-zinc-200 bg-white p-1 shadow-lg"
      style={{ left: pos.left, top: pos.top }}
      onMouseDown={(e) => e.preventDefault()}
    >
      <p
        className="mb-1 truncate px-1.5 pt-0.5 text-[9px] text-zinc-400"
        title={url}
      >
        {url}
      </p>
      <button
        type="button"
        disabled={busy}
        className={`flex w-full items-center gap-1.5 rounded px-1.5 py-1 text-left text-[11px] disabled:opacity-50 ${
          external && !isPdf
            ? "font-semibold text-[var(--accent)] hover:bg-[var(--accent-soft)]"
            : "font-medium text-zinc-700 hover:bg-zinc-50"
        }`}
        onClick={onOpenBrowserTab}
      >
        <ExternalLink className="size-3.5 shrink-0" strokeWidth={1.75} />
        Open in Browser Tab
      </button>
      {webpageAction === "open-bundle" || isPdf ? (
        <button
          type="button"
          disabled={busy}
          className="flex w-full items-center gap-1.5 rounded px-1.5 py-1 text-left text-[11px] font-semibold text-zinc-900 hover:bg-zinc-50 disabled:opacity-50"
          onClick={() => onOpenBundle?.()}
        >
          <BookOpen className="size-3.5 shrink-0 text-teal-500" strokeWidth={1.75} />
          Open Bundle
        </button>
      ) : null}
      {isPdf && addRow ? (
        <button
          type="button"
          disabled={busy}
          className="flex w-full items-center gap-1.5 rounded px-1.5 py-1 text-left text-[11px] font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-50"
          onClick={onAddAsBundle}
        >
          <Layers className="size-3.5 shrink-0" strokeWidth={1.75} />
          {busy ? "Bundling…" : addLabel}
        </button>
      ) : null}
      {!isPdf && addRow && webpageAction !== "add-bundle" ? (
        <button
          type="button"
          disabled={busy}
          className="flex w-full items-center gap-1.5 rounded px-1.5 py-1 text-left text-[11px] font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-50"
          onClick={onAddAsBundle}
        >
          <Layers className="size-3.5 shrink-0" strokeWidth={1.75} />
          {busy ? "Bundling…" : addLabel}
        </button>
      ) : !isPdf && webpageAction === "add-bundle" ? (
        <button
          type="button"
          disabled={busy}
          className="flex w-full items-center gap-1.5 rounded px-1.5 py-1 text-left text-[11px] font-semibold text-[var(--accent)] hover:bg-[var(--accent-soft)] disabled:opacity-50"
          onClick={onAddAsBundle}
        >
          <Layers className="size-3.5 shrink-0" strokeWidth={1.75} />
          {busy ? "Bundling…" : addLabel}
        </button>
      ) : null}
    </div>
  );
}
