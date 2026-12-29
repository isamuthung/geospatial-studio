"use client";

import { useState } from "react";
import { Layers } from "lucide-react";

import { DesignLegendPreview } from "@/components/workspace/design/DesignLegendPreview";
import type { MapOverlay } from "@/components/workspace/WorkspaceMapView";
import type { MapBlock } from "@/lib/workspace-board";

/** Bottom-left legend toggle for Storymap maps (editor, Preview, hosted). */
export function StorymapMapLegendControl({
  mapBlock,
  overlays,
  visibleLayerIds,
}: {
  mapBlock?: MapBlock | null;
  overlays?: MapOverlay[];
  visibleLayerIds?: string[] | null;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div
      className="pointer-events-auto absolute bottom-2 left-2 z-20 flex flex-col items-start gap-1"
      data-storymap-map-legend
      onPointerDown={(e) => e.stopPropagation()}
    >
      {open ? (
        <div className="mb-0.5 max-h-[min(42vh,280px)] max-w-[min(72vw,260px)] overflow-auto">
          <DesignLegendPreview
            mapBlock={mapBlock}
            mapTitle={mapBlock?.title}
            variant="compact"
            options={{
              contentSize: 10,
              cellSize: 12,
              showTitle: false,
              showLayerTitles: true,
            }}
            overlays={overlays}
            visibleLayerIds={visibleLayerIds}
          />
        </div>
      ) : null}
      <button
        type="button"
        title={open ? "Hide legend" : "Show legend"}
        aria-pressed={open}
        onClick={() => setOpen((v) => !v)}
        className={`flex size-7 items-center justify-center rounded-md border border-zinc-200/90 bg-white/95 text-zinc-600 shadow-sm hover:bg-white hover:text-zinc-900 ${
          open ? "bg-zinc-100 text-zinc-900" : ""
        }`}
      >
        <Layers className="size-3.5" strokeWidth={1.75} />
      </button>
    </div>
  );
}
