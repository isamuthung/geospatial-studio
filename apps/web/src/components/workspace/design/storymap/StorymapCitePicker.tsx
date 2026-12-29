"use client";

import { useEffect, type CSSProperties } from "react";
import { Quote } from "lucide-react";

import type { DesignCitation } from "@/lib/design-document";

/** Pick a library source for a highlighted Storymap sentence. */
export function StorymapCitePicker({
  citations,
  left,
  top,
  onPick,
  onClose,
}: {
  citations: DesignCitation[];
  left: number;
  top: number;
  onPick: (citation: DesignCitation) => void;
  onClose: () => void;
}) {
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    }
    function onPointer(e: PointerEvent) {
      const t = e.target as HTMLElement | null;
      if (t?.closest?.("[data-storymap-cite-picker]")) return;
      if (t?.closest?.("[data-storymap-text-toolbar]")) return;
      onClose();
    }
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("pointerdown", onPointer, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("pointerdown", onPointer, true);
    };
  }, [onClose]);

  const style: CSSProperties = {
    position: "fixed",
    left: Math.max(8, Math.min(left, window.innerWidth - 340)),
    top: Math.min(top + 6, window.innerHeight - 280),
    zIndex: 80,
  };

  return (
    <div
      data-export-hide
      data-design-chrome
      data-storymap-cite-picker
      style={style}
      className="w-[min(22rem,calc(100vw-1rem))] overflow-hidden rounded-lg border border-zinc-200 bg-white shadow-lg"
      onMouseDown={(e) => e.preventDefault()}
    >
      <div className="flex items-center gap-1.5 border-b border-zinc-100 px-2.5 py-1.5 text-[11px] font-semibold text-zinc-600">
        <Quote className="size-3.5" strokeWidth={1.75} />
        Cite sentence
      </div>
      <div className="max-h-56 overflow-y-auto py-1">
        {citations.length ? (
          citations.map((c) => (
            <button
              key={c.id}
              type="button"
              className="block w-full px-2.5 py-1.5 text-left hover:bg-zinc-50"
              onClick={() => onPick(c)}
            >
              <div className="truncate text-[12px] font-medium text-zinc-800">
                {c.title || "Untitled source"}
              </div>
              {c.quote ? (
                <div className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-zinc-500">
                  {c.quote}
                </div>
              ) : null}
            </button>
          ))
        ) : (
          <p className="px-2.5 py-2 text-[12px] text-zinc-500">
            No sources in this folder yet. Cite from Research AI or Sources.
          </p>
        )}
      </div>
    </div>
  );
}
