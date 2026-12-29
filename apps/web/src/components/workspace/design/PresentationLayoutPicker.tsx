"use client";

import { useEffect } from "react";
import { createPortal } from "react-dom";

import {
  PRESENTATION_LAYOUTS,
  type PresentationLayoutId,
} from "@/lib/design-presentation-layouts";

type Props = {
  mode: "apply" | "new";
  groups: string[];
  onPick: (id: PresentationLayoutId) => void;
  onClose: () => void;
};

const KIND_COLOR: Record<string, string> = {
  title: "bg-zinc-300",
  body: "bg-zinc-200",
  map: "bg-sky-100 border border-sky-300",
  chart: "bg-violet-100 border border-violet-300",
  stat: "bg-amber-100 border border-amber-300",
  image: "bg-amber-50 border border-amber-200",
};

export function PresentationLayoutPicker({
  mode,
  groups,
  onPick,
  onClose,
}: Props) {
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return createPortal(
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center bg-black/30 p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="flex max-h-[min(560px,90vh)] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-2xl"
        role="dialog"
        aria-modal
        aria-label="Choose Layout"
      >
        <div className="flex items-start justify-between gap-3 border-b border-zinc-100 px-4 py-3">
          <div>
            <h2 className="text-sm font-semibold text-zinc-900">
              {mode === "new" ? "New Slide" : "Apply Layout"}
            </h2>
            <p className="mt-0.5 text-[11px] text-zinc-500">
              {mode === "new"
                ? "Pick a layout — placeholders appear on the new slide."
                : "Replaces the current slide’s content with placeholders."}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md px-1.5 py-0.5 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
            aria-label="Close"
          >
            ✕
          </button>
        </div>
        <div className="no-scrollbar min-h-0 flex-1 overflow-y-auto px-4 py-3">
          {groups.map((group) => {
            const layouts = PRESENTATION_LAYOUTS.filter((l) => l.group === group);
            if (!layouts.length) return null;
            return (
              <div key={group} className="mb-4">
                <p className="mb-2 text-[10px] font-semibold tracking-wide text-zinc-400 uppercase">
                  {group}
                </p>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4">
                  {layouts.map((layout) => (
                    <button
                      key={layout.id}
                      type="button"
                      onClick={() => onPick(layout.id)}
                      className="group flex flex-col rounded-lg border border-zinc-200 bg-white p-2 text-left hover:border-[var(--accent)] hover:bg-[var(--accent-soft)]/40"
                      title={layout.description}
                    >
                      <div className="relative mb-1.5 aspect-video w-full overflow-hidden rounded border border-zinc-100 bg-zinc-50">
                        {layout.preview.length === 0 ? (
                          <span className="absolute inset-0 flex items-center justify-center text-[9px] text-zinc-300">
                            Blank
                          </span>
                        ) : (
                          layout.preview.map((r, i) => (
                            <div
                              key={i}
                              className={`absolute rounded-[1px] ${KIND_COLOR[r.kind] || "bg-zinc-200"}`}
                              style={{
                                left: `${r.x}%`,
                                top: `${r.y}%`,
                                width: `${r.w}%`,
                                height: `${r.h}%`,
                              }}
                            />
                          ))
                        )}
                      </div>
                      <span className="text-[11px] font-medium text-zinc-800 group-hover:text-[var(--accent)]">
                        {layout.label}
                      </span>
                      <span className="text-[9px] text-zinc-400">
                        {layout.description}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>,
    document.body,
  );
}
