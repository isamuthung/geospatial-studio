/** In-flight private ingest fetches, so Cancel Job on a board card can abort the upload. */

import {
  CATALOG_LIST_KEYS,
  loadCatalogList,
  patchCatalogListItem,
  peekCatalogList,
} from "@/lib/catalog-list-cache";
import type { CatalogIngestProgress, CatalogSource } from "@/lib/catalog-types";

const controllers = new Map<string, AbortController>();

const STOPPING_PROGRESS: CatalogIngestProgress = {
  phase: "cancelling",
  message:
    "Stopping Ingest And Clearing This Layer. Large Files Can Take A Minute To Unwind.",
};

export function bindCatalogIngestAbort(
  sourceId: string,
  controller: AbortController,
) {
  const id = sourceId.trim();
  if (!id) return;
  controllers.set(id, controller);
}

export function unbindCatalogIngestAbort(
  sourceId: string,
  controller?: AbortController,
) {
  const id = sourceId.trim();
  if (!id) return;
  if (!controller || controllers.get(id) === controller) controllers.delete(id);
}

export function abortCatalogIngestClient(sourceId: string) {
  const id = sourceId.trim();
  if (!id) return;
  const controller = controllers.get(id);
  if (!controller) return;
  controller.abort();
  controllers.delete(id);
}

export type IngestRefreshResult = {
  alive: boolean;
  responded: boolean;
  waiting?: boolean;
  /** The check itself failed. The job may still be running. */
  failed?: boolean;
  percent: number | null;
  message: string | null;
  workAt: string | null;
  workAgeSeconds: number | null;
};

/** What Refresh should show instead of the heartbeat clock. */
export function ingestRefreshNote(result: IngestRefreshResult): string {
  if (result.failed) return "Could not check";
  if (result.waiting) return "Waiting";
  if (!result.alive || !result.responded) return "No response";
  const age = result.workAgeSeconds;
  if (age == null || age < 20) return "Working";
  if (age < 60) return `No new progress for ${age}s`;
  const min = Math.max(1, Math.floor(age / 60));
  return `No new progress for ${min}m`;
}

export async function requestPrivateIngestRefresh(
  sourceId: string,
): Promise<IngestRefreshResult> {
  const id = sourceId.trim();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8_000);
  try {
    const res = await fetch(`/api/catalog/private/${id}/ingest/refresh`, {
      method: "POST",
      signal: controller.signal,
    });
    const data = (await res.json().catch(() => null)) as
      | Partial<IngestRefreshResult>
      | null;
    if (!res.ok || !data) {
      return {
        alive: false,
        responded: false,
        failed: true,
        percent: null,
        message: null,
        workAt: null,
        workAgeSeconds: null,
      };
    }
    return {
      alive: Boolean(data.alive),
      responded: Boolean(data.responded),
      waiting: Boolean(data.waiting),
      percent: typeof data.percent === "number" ? data.percent : null,
      message: typeof data.message === "string" ? data.message : null,
      workAt: typeof data.workAt === "string" ? data.workAt : null,
      workAgeSeconds:
        typeof data.workAgeSeconds === "number" ? data.workAgeSeconds : null,
    };
  } catch {
    return {
      alive: false,
      responded: false,
      failed: true,
      percent: null,
      message: null,
      workAt: null,
      workAgeSeconds: null,
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function requestPrivateIngestCancel(sourceId: string) {
  const id = sourceId.trim();
  if (!id) return;
  abortCatalogIngestClient(id);
  patchCatalogListItem<CatalogSource>(CATALOG_LIST_KEYS.private, id, {
    ingestProgress: STOPPING_PROGRESS,
  });
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8_000);
  try {
    await fetch(`/api/catalog/private/${id}/ingest/cancel`, {
      method: "POST",
      signal: controller.signal,
    });
  } catch {
    /* Keep Stopping on the strip; poll will catch up. */
  } finally {
    clearTimeout(timer);
  }
  try {
    await loadCatalogList<CatalogSource>(
      CATALOG_LIST_KEYS.private,
      "/api/catalog/private",
      { force: true },
    );
  } catch {
    /* Last list stays on screen. */
  }
}

export async function requestPrivateIngestStopAll() {
  const snapshot = peekCatalogList<CatalogSource>(CATALOG_LIST_KEYS.private);
  for (const row of snapshot.data) {
    if (
      row.ingestStatus === "ingesting" ||
      row.ingestStatus === "queued"
    ) {
      patchCatalogListItem<CatalogSource>(CATALOG_LIST_KEYS.private, row.id, {
        ingestProgress: STOPPING_PROGRESS,
      });
    }
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8_000);
  try {
    await fetch("/api/catalog/private/queue/stop", {
      method: "POST",
      signal: controller.signal,
    });
  } catch {
    /* Keep Stopping on the strip; poll will catch up. */
  } finally {
    clearTimeout(timer);
  }
  try {
    await loadCatalogList<CatalogSource>(
      CATALOG_LIST_KEYS.private,
      "/api/catalog/private",
      { force: true },
    );
  } catch {
    /* Last list stays on screen. */
  }
}
