"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";

import type { MapOverlay } from "@/components/workspace/WorkspaceMapView";
import {
  StorymapCanvas,
  type StorymapRenderContext,
} from "@/components/workspace/design/storymap/StorymapCanvas";
import {
  readStorymapDraftPreview,
  type StorymapDraftPreviewPayload,
} from "@/lib/storymap-draft-preview";
import {
  normalizeStorymap,
  type StorymapPublishedBoard,
} from "@/lib/storymap-document";
import type { DynamicTextContext } from "@/lib/design-variables";
import { fetchLayerGeojson, stackFromMap } from "@/lib/workspace-actions";

function ctxFromPublishedBoard(
  board: StorymapPublishedBoard | null | undefined,
  dynamicCtx: DynamicTextContext,
  projectId?: string | null,
): StorymapRenderContext {
  if (!board) {
    return {
      embedMaps: [],
      embedAssets: [],
      dynamicCtx,
      projectId: projectId || undefined,
    };
  }
  const overlays: MapOverlay[] = (board.overlays || []).map((ov) => ({
    id: ov.id,
    data: ov.data as MapOverlay["data"],
    color: ov.color,
    visible: ov.visible,
    projectLayerId: ov.projectLayerId,
    mapBlockId: ov.mapBlockId,
    style: ov.style,
    kind: ov.kind,
  }));
  return {
    embedMaps: board.maps || [],
    embedAssets: board.assets || [],
    mapOverlays: overlays,
    geojsonByLayer: board.geojsonByLayer || {},
    previewAssetRows: board.previewAssetRows || {},
    csvColumnsByLayer: board.csvColumnsByLayer,
    studyArea: board.studyArea ?? null,
    showMapLabels: board.showMapLabels,
    hideOutsideStudyArea: board.hideOutsideStudyArea,
    dynamicCtx,
    projectId: projectId || undefined,
  };
}

function overlayHasFeatures(ov: {
  data?: { features?: unknown[] } | null;
}): boolean {
  return Boolean(ov.data?.features && ov.data.features.length > 0);
}

/**
 * Local Preview — full-screen read-only lookalike of the Storymap.
 * Not the published link. Only available in the browser that opened it
 * from the editor (IndexedDB / sessionStorage).
 */
export default function StorymapDraftPreviewPage() {
  const [payload, setPayload] = useState<
    StorymapDraftPreviewPayload | null | undefined
  >(undefined);
  const [hydratedBoard, setHydratedBoard] =
    useState<StorymapPublishedBoard | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const next = await readStorymapDraftPreview();
      if (!cancelled) setPayload(next);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!payload?.document) {
      const idle = window.setTimeout(() => setHydratedBoard(null), 0);
      return () => window.clearTimeout(idle);
    }
    const doc = normalizeStorymap(payload.document);
    const board = doc.publishedBoard || payload.publishedBoard || null;
    if (!board) {
      const idle = window.setTimeout(() => setHydratedBoard(null), 0);
      return () => window.clearTimeout(idle);
    }

    let cancelled = false;
    void (async () => {
      const projectId = payload.projectId;
      const geojsonByLayer = { ...(board.geojsonByLayer || {}) };
      const overlays = [...(board.overlays || [])];

      // Rebuild missing overlay feature collections from geojsonByLayer first.
      for (let i = 0; i < overlays.length; i++) {
        const ov = overlays[i]!;
        if (overlayHasFeatures(ov)) continue;
        const layerId = ov.projectLayerId;
        if (layerId && geojsonByLayer[layerId]) {
          overlays[i] = { ...ov, data: geojsonByLayer[layerId]! };
        }
      }

      const needsFetch =
        Boolean(projectId) &&
        (overlays.length === 0 ||
          overlays.some((ov) => !overlayHasFeatures(ov)) ||
          (board.maps || []).some((map) =>
            stackFromMap(map).some(
              (entry) =>
                entry.visible !== false && !geojsonByLayer[entry.projectLayerId],
            ),
          ));

      if (needsFetch && projectId) {
        const layerIds = new Set<string>();
        for (const map of board.maps || []) {
          for (const entry of stackFromMap(map)) {
            if (entry.visible === false) continue;
            layerIds.add(entry.projectLayerId);
          }
        }
        for (const ov of overlays) {
          if (ov.projectLayerId) layerIds.add(ov.projectLayerId);
        }

        await Promise.all(
          Array.from(layerIds).map(async (layerId) => {
            if (geojsonByLayer[layerId]?.features?.length) return;
            try {
              const fc = await fetchLayerGeojson(projectId, layerId);
              if (fc?.type === "FeatureCollection") {
                geojsonByLayer[layerId] = fc;
              }
            } catch {
              /* keep empty */
            }
          }),
        );

        if (overlays.length === 0) {
          for (const map of board.maps || []) {
            for (const entry of stackFromMap(map)) {
              const data = geojsonByLayer[entry.projectLayerId];
              if (!data?.features?.length) continue;
              overlays.push({
                id: `ov-${map.id}-${entry.projectLayerId}`,
                mapBlockId: map.id,
                projectLayerId: entry.projectLayerId,
                data,
                visible: entry.visible !== false,
                style: map.layerStyles?.[entry.projectLayerId],
              });
            }
          }
        } else {
          for (let i = 0; i < overlays.length; i++) {
            const ov = overlays[i]!;
            if (overlayHasFeatures(ov)) continue;
            const data =
              (ov.projectLayerId && geojsonByLayer[ov.projectLayerId]) ||
              undefined;
            if (data) overlays[i] = { ...ov, data };
          }
        }
      }

      if (!cancelled) {
        setHydratedBoard({
          ...board,
          overlays,
          geojsonByLayer,
        });
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [payload]);

  const doc = useMemo(
    () => (payload?.document ? normalizeStorymap(payload.document) : null),
    [payload],
  );

  if (payload === undefined) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-white text-sm text-zinc-500">
        Loading Preview…
      </main>
    );
  }

  if (!payload?.document || !doc) {
    return (
      <main className="mx-auto flex min-h-screen max-w-lg flex-col justify-center px-6">
        <h1 className="text-xl font-semibold text-zinc-900">No Preview</h1>
        <p className="mt-2 text-sm text-zinc-600">
          Open Preview from the Storymap editor first. Preview is temporary to
          this browser and is not a shareable published link.
        </p>
        <Link
          href="/home/exports?tab=storymap"
          className="mt-6 text-sm text-[var(--accent)] underline"
        >
          Back to Storymaps
        </Link>
      </main>
    );
  }

  const dynamicCtx: DynamicTextContext = {
    projectName: payload.projectName || doc.title,
  };
  const board =
    hydratedBoard || doc.publishedBoard || payload.publishedBoard || null;
  const ctx = ctxFromPublishedBoard(board, dynamicCtx, payload.projectId);
  const canEdit = Boolean(payload.projectId);

  return (
    <main className="no-scrollbar fixed inset-0 overflow-y-auto bg-white">
      <div className="sticky top-0 z-30 flex items-center justify-between gap-3 border-b border-zinc-200/80 bg-white/95 px-4 py-2 backdrop-blur">
        <div className="min-w-0">
          <p className="truncate text-[12px] font-semibold text-zinc-900">
            Preview · {doc.title}
          </p>
          <p className="truncate text-[10px] text-zinc-500">
            Draft Preview · {new Date(payload.savedAt).toLocaleString()}
          </p>
        </div>
        {canEdit ? (
          <Link
            href={`/project/${payload.projectId}`}
            className="shrink-0 rounded-md bg-zinc-900 px-3 py-1.5 text-[11px] font-medium text-white hover:bg-zinc-800"
          >
            Back to Editor
          </Link>
        ) : null}
      </div>
      <StorymapCanvas doc={doc} ctx={ctx} editing={false} />
    </main>
  );
}
