/**
 * Frame Workflow → Published Maps + Collection.
 * Snapshots each ready row's map embed(s) from prepared instances (clipped overlays),
 * publishes them, and bundles into one Collection (Home → Exports).
 */

import type { MapBlock } from "@/lib/workspace-board";
import {
  buildPublishedMapDocument,
  type PublishedMapDocument,
  type PublishedShare,
} from "@/lib/published-map";
import type { WorkflowPreviewSession } from "@/lib/workflow-prepare";
import type { WorkflowRowInstance } from "@/lib/workflow-instance";
import { buildWorkflowSummaryCsvBlob } from "@/lib/workflow-chart-summary";

export type WorkflowPublishableMap = {
  rowId: string;
  countyName: string;
  studyAreaKey: string;
  mapBlock: MapBlock;
  /** Stable key for UI / dedupe. */
  key: string;
};

export type WorkflowPublishCollectionResult = {
  collectionSlug: string;
  collectionPath: string;
  mapCount: number;
  itemCount: number;
  title: string;
};

/** Map embeds bound on the Frame recipe — empty ⇒ Publish Collection is not offered. */
export function listWorkflowPublishableMaps(
  session: WorkflowPreviewSession,
): WorkflowPublishableMap[] {
  const embeds = session.recipe.mapEmbedBindings || [];
  if (!embeds.length) return [];

  const out: WorkflowPublishableMap[] = [];
  const rowOrder = Object.keys(session.instances);
  for (const rowId of rowOrder) {
    const inst = session.instances[rowId];
    if (!inst || inst.status !== "ready") continue;
    for (const emb of embeds) {
      const mapBlock =
        inst.mapTabSnapshot.mapBlocks.find((m) => m.id === emb.mapBlockId) ||
        session.recipe.mapTab.mapBlocks.find((m) => m.id === emb.mapBlockId);
      if (!mapBlock) continue;
      out.push({
        rowId: inst.rowId,
        countyName: inst.countyName,
        studyAreaKey: inst.studyAreaKey,
        mapBlock,
        key: `${inst.rowId}:${mapBlock.id}`,
      });
    }
  }
  return out;
}

function cameraForMap(
  inst: WorkflowRowInstance,
  mapBlockId: string,
): { center: [number, number]; zoom: number } | null {
  const doc = inst.userPatches?.layoutDoc || inst.layoutDoc;
  const blocks =
    doc.format === "presentation"
      ? (doc.slides || []).flatMap((s) => s.blocks || [])
      : doc.blocks || [];
  for (const block of blocks) {
    if (
      block.type === "map-embed" &&
      block.mapBlockId === mapBlockId &&
      block.camera?.center &&
      typeof block.camera.zoom === "number"
    ) {
      return {
        center: block.camera.center as [number, number],
        zoom: block.camera.zoom,
      };
    }
  }
  return null;
}

export function buildPublishedMapDocumentForWorkflowRow(opts: {
  instance: WorkflowRowInstance;
  mapBlock: MapBlock;
  title: string;
  description?: string;
  share: PublishedShare;
  showMapLabels?: boolean;
  hideOutsideStudyArea?: boolean;
}): PublishedMapDocument {
  const { instance, mapBlock } = opts;
  return buildPublishedMapDocument({
    title: opts.title,
    description: opts.description,
    mapBlock,
    overlays: instance.overlays,
    studyArea: instance.studyAreaGeoJSON,
    showMapLabels: opts.showMapLabels,
    hideOutsideStudyArea: opts.hideOutsideStudyArea,
    keepLive: false,
    share: opts.share,
    camera: cameraForMap(instance, mapBlock.id),
  });
}

export async function publishWorkflowMapsAsCollection(opts: {
  session: WorkflowPreviewSession;
  workflowName: string;
  projectId: string;
  projectName: string;
  /** Collection title; defaults to "{workflow} — Maps". */
  collectionTitle?: string;
  visibility?: PublishedShare["visibility"];
  onProgress?: (message: string) => void;
}): Promise<WorkflowPublishCollectionResult> {
  const maps = listWorkflowPublishableMaps(opts.session);
  if (!maps.length) {
    throw new Error(
      "No map embeds in this Frame recipe — add a map to the Design, then Prepare again.",
    );
  }

  const visibility = opts.visibility || "unlisted";
  const share: PublishedShare = {
    visibility,
    requireSiSignIn: false,
    showInSearch: visibility === "public",
  };
  const showMapLabels = Boolean(opts.session.recipe.mapUi?.showMapLabels);
  const hideOutsideStudyArea = Boolean(
    opts.session.recipe.mapUi?.hideOutsideStudyArea,
  );
  const collectionTitle =
    opts.collectionTitle?.trim() ||
    `${opts.workflowName.trim() || "Workflow"} — Maps`;

  opts.onProgress?.(`Publishing ${maps.length} map(s)…`);

  const multiMap = (opts.session.recipe.mapEmbedBindings?.length || 0) > 1;
  const preparedItems = maps.map((entry) => {
    const inst = opts.session.instances[entry.rowId]!;
    const mapTitle = multiMap
      ? `${entry.countyName} — ${entry.mapBlock.title || "Map"}`
      : entry.countyName;
    const document = buildPublishedMapDocumentForWorkflowRow({
      instance: inst,
      mapBlock: entry.mapBlock,
      title: mapTitle,
      description: `${opts.workflowName} · ${entry.countyName}`,
      share,
      showMapLabels,
      hideOutsideStudyArea,
    });
    const mapSlug = `map-${crypto.randomUUID().slice(0, 8)}`;
    return {
      document,
      slug: mapSlug,
      title: mapTitle,
      metadata: {
        projectId: opts.projectId,
        projectName: opts.projectName,
        workflowRowId: entry.rowId,
        studyAreaKey: entry.studyAreaKey,
      },
    };
  });

  const collectionSlug = `collection-${crypto.randomUUID().slice(0, 8)}`;
  opts.onProgress?.("Creating collection…");

  const response = await fetch(
    `/api/exports/collections/${collectionSlug}/publish`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        document: {
          version: 1,
          title: collectionTitle,
          description: `Maps from Frame Workflow “${opts.workflowName}”.`,
          items: preparedItems.map((item) => ({
            mapSlug: item.slug,
            title: item.title,
          })),
          share,
          capturedAt: new Date().toISOString(),
        },
        items: preparedItems,
        metadata: {
          projectId: opts.projectId,
          projectName: opts.projectName,
          workflowId: opts.session.workflowId,
        },
      }),
    },
  );

  const data = (await response.json().catch(() => ({}))) as {
    detail?: string;
    slug?: string;
    itemCount?: number;
  };
  if (!response.ok) {
    throw new Error(
      typeof data.detail === "string"
        ? data.detail
        : `Collection publish failed (HTTP ${response.status})`,
    );
  }

  const slug = String(data.slug || collectionSlug);
  return {
    collectionSlug: slug,
    collectionPath: `/c/${slug}`,
    mapCount: maps.length,
    itemCount: Number(data.itemCount) || maps.length,
    title: collectionTitle,
  };
}

/** Cache last Frame prepare packaging so Home → Workflows can offer CSV / Publish. */
const PACKAGE_CACHE_KEY = "si.workflow.framePackage.v1";

export type WorkflowFramePackageCache = {
  workflowId: string;
  projectId: string;
  projectName: string;
  workflowName: string;
  preparedAt: string;
  mapCount: number;
  summaryCsv: string | null;
  /** Full documents — may be large; write best-effort. */
  mapItems: Array<{
    title: string;
    document: PublishedMapDocument;
  }> | null;
};

export function cacheWorkflowFramePackage(opts: {
  session: WorkflowPreviewSession;
  workflowName: string;
  projectId: string;
  projectName: string;
}): void {
  if (typeof window === "undefined") return;
  const maps = listWorkflowPublishableMaps(opts.session);
  const csvBuilt = buildWorkflowSummaryCsvBlob(opts.session);
  const share: PublishedShare = {
    visibility: "unlisted",
    requireSiSignIn: false,
    showInSearch: false,
  };
  const showMapLabels = Boolean(opts.session.recipe.mapUi?.showMapLabels);
  const hideOutsideStudyArea = Boolean(
    opts.session.recipe.mapUi?.hideOutsideStudyArea,
  );
  const multiMap = (opts.session.recipe.mapEmbedBindings?.length || 0) > 1;

  const mapItems = maps.map((entry) => {
    const inst = opts.session.instances[entry.rowId]!;
    const title = multiMap
      ? `${entry.countyName} — ${entry.mapBlock.title || "Map"}`
      : entry.countyName;
    return {
      title,
      document: buildPublishedMapDocumentForWorkflowRow({
        instance: inst,
        mapBlock: entry.mapBlock,
        title,
        description: `${opts.workflowName} · ${entry.countyName}`,
        share,
        showMapLabels,
        hideOutsideStudyArea,
      }),
    };
  });

  void (async () => {
    const summaryCsv = csvBuilt ? await csvBuilt.blob.text() : null;
    const payload: WorkflowFramePackageCache = {
      workflowId: opts.session.workflowId,
      projectId: opts.projectId,
      projectName: opts.projectName,
      workflowName: opts.workflowName,
      preparedAt: new Date().toISOString(),
      mapCount: maps.length,
      summaryCsv,
      mapItems: mapItems.length ? mapItems : null,
    };
    try {
      const all = readPackageCacheAll();
      all[opts.session.workflowId] = payload;
      localStorage.setItem(PACKAGE_CACHE_KEY, JSON.stringify(all));
    } catch {
      try {
        const all = readPackageCacheAll();
        all[opts.session.workflowId] = {
          ...payload,
          mapItems: null,
          summaryCsv:
            summaryCsv && summaryCsv.length < 200_000 ? summaryCsv : null,
        };
        localStorage.setItem(PACKAGE_CACHE_KEY, JSON.stringify(all));
      } catch {
        /* ignore quota */
      }
    }
  })();
}

function readPackageCacheAll(): Record<string, WorkflowFramePackageCache> {
  if (typeof window === "undefined") return {};
  try {
    const raw = localStorage.getItem(PACKAGE_CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, WorkflowFramePackageCache>;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

export function getWorkflowFramePackageCache(
  workflowId: string,
): WorkflowFramePackageCache | null {
  return readPackageCacheAll()[workflowId] || null;
}

export async function publishCachedWorkflowMapsAsCollection(
  cache: WorkflowFramePackageCache,
  opts?: { collectionTitle?: string; visibility?: PublishedShare["visibility"] },
): Promise<WorkflowPublishCollectionResult> {
  if (!cache.mapItems?.length) {
    throw new Error(
      "No cached maps for this Workflow — open the project, Prepare & Preview, then try again.",
    );
  }
  const visibility = opts?.visibility || "unlisted";
  const share: PublishedShare = {
    visibility,
    requireSiSignIn: false,
    showInSearch: visibility === "public",
  };
  const collectionTitle =
    opts?.collectionTitle?.trim() ||
    `${cache.workflowName.trim() || "Workflow"} — Maps`;

  const preparedItems = cache.mapItems.map((item) => {
    const mapSlug = `map-${crypto.randomUUID().slice(0, 8)}`;
    return {
      document: { ...item.document, share },
      slug: mapSlug,
      title: item.title,
      metadata: {
        projectId: cache.projectId,
        projectName: cache.projectName,
      },
    };
  });

  const collectionSlug = `collection-${crypto.randomUUID().slice(0, 8)}`;
  const response = await fetch(
    `/api/exports/collections/${collectionSlug}/publish`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        document: {
          version: 1,
          title: collectionTitle,
          description: `Maps from Frame Workflow “${cache.workflowName}”.`,
          items: preparedItems.map((item) => ({
            mapSlug: item.slug,
            title: item.title,
          })),
          share,
          capturedAt: new Date().toISOString(),
        },
        items: preparedItems,
        metadata: {
          projectId: cache.projectId,
          projectName: cache.projectName,
          workflowId: cache.workflowId,
        },
      }),
    },
  );
  const data = (await response.json().catch(() => ({}))) as {
    detail?: string;
    slug?: string;
    itemCount?: number;
  };
  if (!response.ok) {
    throw new Error(
      typeof data.detail === "string"
        ? data.detail
        : `Collection publish failed (HTTP ${response.status})`,
    );
  }
  const slug = String(data.slug || collectionSlug);
  return {
    collectionSlug: slug,
    collectionPath: `/c/${slug}`,
    mapCount: preparedItems.length,
    itemCount: Number(data.itemCount) || preparedItems.length,
    title: collectionTitle,
  };
}

export function downloadCachedSummaryCsv(
  cache: WorkflowFramePackageCache,
  filename?: string,
): boolean {
  if (!cache.summaryCsv) return false;
  const name = (
    filename ||
    `workflow-summary-${cache.workflowName || "export"}.csv`
  ).replace(/[^\w.\-]+/g, "_");
  const blob = new Blob([cache.summaryCsv], {
    type: "text/csv;charset=utf-8",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
  return true;
}
