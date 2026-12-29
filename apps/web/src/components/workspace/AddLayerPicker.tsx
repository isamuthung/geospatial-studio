"use client";

import { X } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { CatalogLayerBrowser } from "@/components/catalog/CatalogLayerBrowser";
import {
  linkedPublicCatalogSourceId,
  type CatalogSource,
} from "@/lib/catalog-types";
import type { FloatingPaneGeometry } from "@/lib/workspace-board";

export type AddLayerPick = {
  sourceId: string;
  title: string;
  layerId: string;
  dimension: string | null;
  /** Catalog extent `[west, south, east, north]`, used to frame the map on add. */
  bbox?: number[] | null;
};

/** Kept for callers that still pass geometry; Add Layer is a centered modal. */
export const DEFAULT_ADD_LAYER_GEOM: FloatingPaneGeometry = {
  x: 0,
  y: 0,
  w: 720,
  h: 640,
};

type Props = {
  open: boolean;
  onClose: () => void;
  /** Add one or more already-ingested catalog source IDs to the project. */
  onAdd: (sourceIds: string[], picks?: AddLayerPick[]) => Promise<void>;
  layersCap?: number | null;
  geometry?: FloatingPaneGeometry;
  onGeometryChange?: (g: FloatingPaneGeometry) => void;
};

/** Workspace Add Layer — already-ingested catalog layers only. */
export function AddLayerPicker({
  open,
  onClose,
  onAdd,
  layersCap = null,
}: Props) {
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const pickedRef = useRef<CatalogSource[]>([]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  useEffect(() => {
    if (open) {
      const id = window.setTimeout(() => {
        setSelectedIds(new Set());
      }, 0);
      return () => window.clearTimeout(id);
    }
  }, [open]);

  function toggle(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else if (layersCap == null || next.size < layersCap) next.add(id);
      return next;
    });
  }

  function handleClose() {
    setSelectedIds(new Set());
    onClose();
  }

  function addSelected() {
    const ids = Array.from(selectedIds);
    if (!ids.length) return;
    const picks = ids.map((id) => {
      const source = pickedRef.current.find(
        (row) => row.id === id || linkedPublicCatalogSourceId(row) === id,
      );
      return {
        sourceId: id,
        title: source?.displayTitle || "Layer",
        layerId: source?.layerId || id,
        dimension: source?.dimension ?? null,
        bbox: source?.bbox ?? null,
      };
    });
    setSelectedIds(new Set());
    onClose();
    void onAdd(ids, picks);
  }

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[400] flex items-center justify-center p-4 sm:p-6">
      <button
        type="button"
        className="absolute inset-0 bg-zinc-900/45 backdrop-blur-[1px]"
        aria-label="Close add layer"
        onClick={handleClose}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Add Layer"
        aria-busy={false}
        className="relative flex h-[min(88vh,720px)] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-2xl"
      >
        <header className="flex shrink-0 items-center justify-between border-b border-zinc-100 px-4 py-2.5">
          <h2 className="text-sm font-semibold text-zinc-950">Add Layer</h2>
          <button
            type="button"
            onClick={handleClose}
            className="inline-flex size-7 items-center justify-center rounded-md text-zinc-500 hover:bg-zinc-100 hover:text-zinc-800 disabled:opacity-40"
            aria-label="Close"
          >
            <X className="size-4" strokeWidth={1.75} />
          </button>
        </header>

        <div
          className="min-h-0 flex-1 overflow-hidden"
        >
          <CatalogLayerBrowser
            selectedIds={selectedIds}
            onToggle={toggle}
            onSelectedSources={(rows) => {
              pickedRef.current = rows;
            }}
            layersCap={layersCap}
            variant="pane"
            clickSelect
            requireReady
            showHeader={false}
            showCapBadge={layersCap != null}
          />
        </div>

        <footer className="flex shrink-0 items-center justify-between gap-2 border-t border-zinc-100 px-4 py-2.5">
          <p className="text-[11px] text-zinc-500">
            {selectedIds.size === 0
              ? "Select layers to add"
              : `${selectedIds.size} selected`}
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleClose}
              className="rounded-md border border-zinc-200 px-3 py-1.5 text-[11px] text-zinc-600 hover:bg-zinc-50"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={selectedIds.size === 0}
              onClick={addSelected}
              className="inline-flex items-center gap-1.5 rounded-md bg-zinc-900 px-3 py-1.5 text-[11px] font-medium text-white hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {selectedIds.size > 0
                ? `Add ${selectedIds.size} to Project`
                : "Add to Project"}
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}
