/** Client-only draft preview bridge for unpublished Storymaps. */

import type {
  StorymapDocument,
  StorymapPublishedBoard,
} from "@/lib/storymap-document";

const FLAG_KEY = "si-storymap-draft-preview";
const DB_NAME = "si-storymap-draft-preview";
const DB_VERSION = 1;
const STORE = "payloads";
const RECORD_ID = "current";

export type StorymapDraftPreviewPayload = {
  document: StorymapDocument;
  projectId?: string | null;
  projectName?: string | null;
  /** Prefer document.publishedBoard; kept for older stashes. */
  publishedBoard?: StorymapPublishedBoard | null;
  savedAt: string;
};

type DraftFlag = {
  savedAt: string;
  projectId?: string | null;
  projectName?: string | null;
};

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error("IndexedDB open failed"));
  });
}

async function idbPut(payload: StorymapDraftPreviewPayload): Promise<void> {
  const db = await openDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error("IndexedDB write failed"));
      tx.objectStore(STORE).put(payload, RECORD_ID);
    });
  } finally {
    db.close();
  }
}

async function idbGet(): Promise<StorymapDraftPreviewPayload | null> {
  const db = await openDb();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, "readonly");
      const req = tx.objectStore(STORE).get(RECORD_ID);
      req.onsuccess = () =>
        resolve((req.result as StorymapDraftPreviewPayload | undefined) || null);
      req.onerror = () =>
        reject(req.error || new Error("IndexedDB read failed"));
    });
  } finally {
    db.close();
  }
}

function writeFlag(payload: StorymapDraftPreviewPayload) {
  const flag: DraftFlag = {
    savedAt: payload.savedAt,
    projectId: payload.projectId,
    projectName: payload.projectName,
  };
  sessionStorage.setItem(FLAG_KEY, JSON.stringify(flag));
}

/**
 * Persist the full published-board snapshot for draft Preview.
 * IndexedDB holds the heavy overlays/geojson; sessionStorage only keeps a flag.
 */
export async function stashStorymapDraftPreview(
  payload: Omit<StorymapDraftPreviewPayload, "savedAt">,
): Promise<void> {
  if (typeof window === "undefined") return;
  const body: StorymapDraftPreviewPayload = {
    ...payload,
    savedAt: new Date().toISOString(),
  };
  try {
    await idbPut(body);
    writeFlag(body);
    return;
  } catch {
    // Fall back to a lean sessionStorage payload if IndexedDB is unavailable.
  }

  try {
    const leanBoard = payload.publishedBoard
      ? {
          ...payload.publishedBoard,
          // Keep overlay metadata/styles; drop bulky feature collections.
          overlays: (payload.publishedBoard.overlays || []).map((ov) => ({
            ...ov,
            data: {
              type: "FeatureCollection" as const,
              features: [],
            },
          })),
          geojsonByLayer: {},
          previewAssetRows: {},
        }
      : null;
    const leanBody: StorymapDraftPreviewPayload = {
      ...payload,
      document: payload.document
        ? { ...payload.document, publishedBoard: leanBoard }
        : payload.document,
      publishedBoard: leanBoard,
      savedAt: new Date().toISOString(),
    };
    sessionStorage.setItem(FLAG_KEY, JSON.stringify(leanBody));
  } catch {
    /* ignore */
  }
}

/** Sync flag check used by older callers; prefer readStorymapDraftPreview(). */
export function hasStorymapDraftPreviewFlag(): boolean {
  if (typeof window === "undefined") return false;
  return Boolean(sessionStorage.getItem(FLAG_KEY));
}

export async function readStorymapDraftPreview(): Promise<StorymapDraftPreviewPayload | null> {
  if (typeof window === "undefined") return null;
  try {
    const fromIdb = await idbGet();
    if (fromIdb?.document) return fromIdb;
  } catch {
    /* fall through to sessionStorage */
  }

  try {
    const raw = sessionStorage.getItem(FLAG_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StorymapDraftPreviewPayload | DraftFlag;
    if ("document" in parsed && parsed.document) {
      return parsed as StorymapDraftPreviewPayload;
    }
    return null;
  } catch {
    return null;
  }
}
