"use client";

import { Image as ImageIcon, Lock, LockOpen, Map as MapIcon } from "lucide-react";

import { cameraFromStudyArea } from "@/lib/design-map-camera";
import type { DesignMapEmbedBlock } from "@/lib/design-document";
import type { MapBlock, SavedMapView } from "@/lib/workspace-board";

type Props = {
  block: DesignMapEmbedBlock;
  embedMaps: MapBlock[];
  savedMapViews: SavedMapView[];
  studyArea?: Record<string, unknown> | null;
  mapAdjustActive: boolean;
  onMapAdjustId: (id: string | null) => void;
  onApplyCamera: (camera: { center: [number, number]; zoom: number }) => void;
  onToggleLock?: () => void;
  onToggleBackground?: () => void;
};

/** Context ribbon for a selected map embed — sits under the Design ribbon like StyleToolbar. */
export function MapEmbedChromeBar({
  block,
  embedMaps,
  savedMapViews,
  studyArea = null,
  mapAdjustActive,
  onMapAdjustId,
  onApplyCamera,
  onToggleLock,
  onToggleBackground,
}: Props) {
  const mapTitle =
    embedMaps.find((m) => m.id === block.mapBlockId)?.title || "Map";
  const views = savedMapViews.filter((v) => v.mapBlockId === block.mapBlockId);
  const asBackground = Boolean(block.asBackground);

  function applyViewChoice(value: string) {
    if (value === "__study__") {
      const cam = cameraFromStudyArea(
        studyArea,
        {
          width: block.frame.width,
          height: block.frame.height,
        },
        // Extra inset so the boundary isn't flush to the frame edge.
        // Cap above the old zoom-11 floor so a large Frame actually fills.
        { padding: 88, maxZoom: 16 },
      );
      if (cam) onApplyCamera(cam);
      return;
    }
    const view = views.find((v) => v.id === value);
    if (view) onApplyCamera({ center: view.center, zoom: view.zoom });
  }

  return (
    <div
      data-export-hide
      data-design-chrome
      className="flex min-h-[34px] shrink-0 flex-wrap items-center gap-1.5 px-2 py-1 text-[10.5px]"
      onPointerDown={(e) => e.stopPropagation()}
    >
      <MapIcon className="size-3.5 shrink-0 text-zinc-500" strokeWidth={1.75} />
      <span className="min-w-0 truncate font-medium text-zinc-800">{mapTitle}</span>
      {asBackground ? (
        <span className="shrink-0 rounded bg-zinc-100 px-1.5 py-0.5 text-[9px] font-medium text-zinc-500">
          Background
        </span>
      ) : null}
      <span className="shrink-0 text-zinc-400">·</span>
      <button
        type="button"
        className={`shrink-0 cursor-pointer rounded px-1.5 py-0.5 text-[10px] font-medium ${
          mapAdjustActive
            ? "bg-[var(--accent-soft)] text-[var(--accent)]"
            : "text-zinc-500 hover:bg-zinc-100 hover:text-zinc-800"
        }`}
        title={
          mapAdjustActive
            ? "Press Q or Esc to Toggle"
            : "Press Q to Adjust Map"
        }
        onClick={() => onMapAdjustId(mapAdjustActive ? null : block.id)}
      >
        {mapAdjustActive
          ? "Adjusting (Press Q to Toggle)"
          : "Press Q to Adjust Map"}
      </button>
      <select
        className="max-w-[11rem] cursor-pointer rounded border-0 bg-zinc-100 px-1.5 py-0.5 text-[10px] text-zinc-700 outline-none"
        value=""
        title="Map framing"
        onChange={(e) => {
          const v = e.target.value;
          if (v) applyViewChoice(v);
          e.target.value = "";
        }}
      >
        <option value="" disabled>
          Custom
        </option>
        <option value="__study__">Fit to Study Area</option>
        {views.map((v) => (
          <option key={v.id} value={v.id}>
            {v.title}
          </option>
        ))}
      </select>
      {mapAdjustActive ? (
        <button
          type="button"
          className="ml-0.5 shrink-0 cursor-pointer rounded px-1.5 py-0.5 text-[10px] font-medium text-[var(--accent)] hover:bg-[var(--accent-soft)]"
          onClick={() => onMapAdjustId(null)}
        >
          Done
        </button>
      ) : null}
      {onToggleBackground ? (
        <>
          <span className="mx-0.5 h-4 w-px shrink-0 bg-zinc-200" aria-hidden />
          <button
            type="button"
            className={`inline-flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium ${
              asBackground
                ? "bg-[var(--accent-soft)] text-[var(--accent)]"
                : "text-zinc-500 hover:bg-zinc-100 hover:text-zinc-800"
            }`}
            title={
              asBackground
                ? "Remove full-page background — map becomes a movable frame again"
                : "Fill the whole page; text and elements sit on top"
            }
            onClick={onToggleBackground}
          >
            <ImageIcon className="size-3" strokeWidth={1.75} />
            {asBackground ? "Clear Background" : "Set Map as Background"}
          </button>
        </>
      ) : null}
      {onToggleLock && !asBackground ? (
        <>
          <span className="mx-0.5 h-4 w-px shrink-0 bg-zinc-200" aria-hidden />
          <button
            type="button"
            className={`inline-flex size-7 cursor-pointer items-center justify-center rounded ${
              block.locked
                ? "bg-[var(--accent-soft)] text-[var(--accent)]"
                : "text-zinc-500 hover:bg-zinc-100 hover:text-zinc-800"
            }`}
            title={block.locked ? "Unlock position" : "Lock position"}
            onClick={onToggleLock}
          >
            {block.locked ? (
              <Lock className="size-3.5" strokeWidth={1.75} />
            ) : (
              <LockOpen className="size-3.5" strokeWidth={1.75} />
            )}
          </button>
        </>
      ) : null}
    </div>
  );
}
