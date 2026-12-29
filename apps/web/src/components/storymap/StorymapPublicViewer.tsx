"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";

import {
  StorymapCanvas,
  type StorymapRenderContext,
} from "@/components/workspace/design/storymap/StorymapCanvas";
import {
  normalizeStorymap,
  type StorymapPublishedBoard,
} from "@/lib/storymap-document";
import type { DynamicTextContext } from "@/lib/design-variables";
import type { MapOverlay } from "@/components/workspace/WorkspaceMapView";

type Pub = {
  slug: string;
  title: string;
  visibility: string;
  projectId?: string | null;
  isOwner?: boolean;
  document: unknown;
  detail?: string;
};

function ctxFromPublishedBoard(
  board: StorymapPublishedBoard | null | undefined,
  dynamicCtx: DynamicTextContext,
  opts: {
    projectId?: string | null;
    slug?: string;
    title?: string;
  },
): StorymapRenderContext {
  if (!board) {
    return {
      embedMaps: [],
      embedAssets: [],
      dynamicCtx,
      projectId: opts.projectId || undefined,
      preferCarto: true,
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
    rasterTiles: ov.rasterTiles,
    imageServiceUrl: ov.imageServiceUrl,
    rasterResampling: ov.kind === "image" ? "linear" : undefined,
    cardTemplate: ov.cardTemplate,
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
    projectId: opts.projectId || undefined,
    preferCarto: true,
  };
}

export function StorymapPublicViewer({ slug }: { slug: string }) {
  const [pub, setPub] = useState<Pub | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        const res = await fetch(`/api/storymaps/${slug}`);
        const data = await res.json();
        if (!res.ok) {
          if (!cancelled) {
            setError(
              typeof data?.detail === "string"
                ? data.detail
                : "Unable to load Storymap",
            );
            setPub(null);
          }
          return;
        }
        if (!cancelled) {
          setPub(data);
          setError(null);
        }
      } catch {
        if (!cancelled) setError("Unable to load Storymap");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [slug]);

  const doc = useMemo(
    () => (pub?.document ? normalizeStorymap(pub.document) : null),
    [pub],
  );

  const dynamicCtx: DynamicTextContext = useMemo(
    () => ({
      projectName: pub?.title || "",
    }),
    [pub?.title],
  );

  const ctx: StorymapRenderContext = useMemo(
    () =>
      ctxFromPublishedBoard(doc?.publishedBoard, dynamicCtx, {
        projectId: pub?.projectId,
        slug,
        title: pub?.title,
      }),
    [doc?.publishedBoard, dynamicCtx, pub?.projectId, pub?.title, slug],
  );

  if (loading) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-zinc-50 text-sm text-zinc-500">
        Loading Storymap…
      </main>
    );
  }

  if (error || !doc) {
    return (
      <main className="mx-auto flex min-h-screen max-w-lg flex-col justify-center px-6">
        <h1 className="text-xl font-semibold text-zinc-900">Unavailable</h1>
        <p className="mt-2 text-sm text-zinc-600">{error || "Not found"}</p>
        <Link
          href="/home/exports?tab=storymap"
          className="mt-6 text-sm text-[var(--accent)] underline"
        >
          Back to Storymaps
        </Link>
      </main>
    );
  }

  return (
    <main className="no-scrollbar fixed inset-0 overflow-y-auto bg-white">
      {pub?.isOwner && pub.projectId ? (
        <div className="sticky top-0 z-30 flex items-center justify-between gap-3 border-b border-zinc-200/80 bg-white/95 px-4 py-2 backdrop-blur">
          <div className="min-w-0">
            <p className="truncate text-[12px] font-semibold text-zinc-900">
              Published · {doc.title}
            </p>
            <p className="truncate text-[10px] text-zinc-500">
              Live shareable link · /s/{slug} · only you see this editor bar
            </p>
          </div>
          <Link
            href={`/project/${pub.projectId}`}
            className="shrink-0 rounded-md bg-zinc-900 px-3 py-1.5 text-[11px] font-medium text-white hover:bg-zinc-800"
          >
            Edit
          </Link>
        </div>
      ) : null}
      <StorymapCanvas doc={doc} ctx={ctx} editing={false} />
    </main>
  );
}
