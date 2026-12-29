/**
 * Optional browser blob cache for downloadable exports.
 * Server export_files is the canonical account-wide index.
 */

const META_KEY = "si.exports.library.v1";
const DB_NAME = "si-exports-v1";
const STORE = "blobs";
const MAX_ENTRIES = 40;

export type ExportLibraryEntry = {
  id: string;
  kind: "workflow-zip" | "workflow-file" | "design";
  filename: string;
  mimeType: string;
  byteSize: number;
  createdAt: string;
  projectId: string;
  projectName: string;
  workflowId?: string;
  workflowName?: string;
  runId?: string;
  format?: string;
  rowCount?: number;
};

function readMeta(): ExportLibraryEntry[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(META_KEY);
    if (!raw) return [];
    return JSON.parse(raw) as ExportLibraryEntry[];
  } catch {
    return [];
  }
}

function writeMeta(entries: ExportLibraryEntry[]) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(META_KEY, JSON.stringify(entries.slice(0, MAX_ENTRIES)));
  } catch {
    /* quota */
  }
}

async function pruneBlobs(keepIds: Set<string>, previous: ExportLibraryEntry[]) {
  for (const old of previous) {
    if (!keepIds.has(old.id)) {
      try {
        await deleteBlob(old.id);
      } catch {
        /* ignore */
      }
    }
  }
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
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

async function putBlob(id: string, blob: Blob): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).put(blob, id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error("IndexedDB put failed"));
  });
  db.close();
}

async function getBlob(id: string): Promise<Blob | null> {
  const db = await openDb();
  const blob = await new Promise<Blob | null>((resolve, reject) => {
    const tx = db.transaction(STORE, "readonly");
    const req = tx.objectStore(STORE).get(id);
    req.onsuccess = () => resolve((req.result as Blob) || null);
    req.onerror = () => reject(req.error || new Error("IndexedDB get failed"));
  });
  db.close();
  return blob;
}

async function deleteBlob(id: string): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error("IndexedDB delete failed"));
  });
  db.close();
}

function newExportId(): string {
  return `ex-${Math.random().toString(16).slice(2, 10)}`;
}

export function listExportLibrary(): ExportLibraryEntry[] {
  return readMeta();
}

export async function saveExportArtifact(opts: {
  blob: Blob;
  filename: string;
  kind?: ExportLibraryEntry["kind"];
  projectId: string;
  projectName: string;
  workflowId?: string;
  workflowName?: string;
  runId?: string;
  format?: string;
  rowCount?: number;
}): Promise<ExportLibraryEntry> {
  const id = newExportId();
  const entry: ExportLibraryEntry = {
    id,
    kind: opts.kind || "workflow-zip",
    filename: opts.filename,
    mimeType: opts.blob.type || "application/octet-stream",
    byteSize: opts.blob.size,
    createdAt: new Date().toISOString(),
    projectId: opts.projectId,
    projectName: opts.projectName,
    workflowId: opts.workflowId,
    workflowName: opts.workflowName,
    runId: opts.runId,
    format: opts.format,
    rowCount: opts.rowCount,
  };

  await putBlob(id, opts.blob);
  const previous = readMeta();
  const next = [entry, ...previous.filter((e) => e.id !== id)].slice(
    0,
    MAX_ENTRIES,
  );
  const keep = new Set(next.map((e) => e.id));
  writeMeta(next);
  void pruneBlobs(keep, previous);
  return entry;
}

export async function registerServerExportArtifact(opts: {
  blob: Blob;
  filename: string;
  projectId: string;
  sourceAssetId?: string;
  workflowId?: string;
  workflowName?: string;
  kind?: string;
  runId?: string;
}): Promise<{ id: string; filename: string }> {
  const form = new FormData();
  form.set("artifact", opts.blob, opts.filename);
  form.set("projectId", opts.projectId);
  if (opts.sourceAssetId) form.set("sourceAssetId", opts.sourceAssetId);
  if (opts.workflowId) form.set("workflowId", opts.workflowId);
  if (opts.workflowName) form.set("workflowName", opts.workflowName);
  if (opts.kind) form.set("kind", opts.kind);
  if (opts.runId) form.set("runId", opts.runId);
  const response = await fetch("/api/exports/files", {
    method: "POST",
    body: form,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.detail || "Could not register export file");
  }
  return data as { id: string; filename: string };
}

export async function downloadExportArtifact(id: string): Promise<boolean> {
  const meta = readMeta().find((e) => e.id === id);
  if (!meta) return false;
  const blob = await getBlob(id);
  if (!blob) return false;
  triggerBrowserDownload(blob, meta.filename);
  return true;
}

export async function removeExportArtifact(id: string): Promise<void> {
  writeMeta(readMeta().filter((e) => e.id !== id));
  await deleteBlob(id);
}

/** Remove all export meta + blobs for a permanently deleted project. */
export async function removeExportsForProject(projectId: string): Promise<void> {
  const previous = readMeta();
  const kept = previous.filter((e) => e.projectId !== projectId);
  const removed = previous.filter((e) => e.projectId === projectId);
  writeMeta(kept);
  await Promise.all(
    removed.map(async (e) => {
      try {
        await deleteBlob(e.id);
      } catch {
        /* ignore */
      }
    }),
  );
}

/** Drop export rows whose project no longer exists. */
export async function pruneExportLibraryOrphans(
  existingProjectIds: ReadonlySet<string>,
): Promise<ExportLibraryEntry[]> {
  const previous = readMeta();
  const kept = previous.filter((e) => existingProjectIds.has(e.projectId));
  if (kept.length === previous.length) return kept;
  writeMeta(kept);
  await Promise.all(
    previous
      .filter((e) => !existingProjectIds.has(e.projectId))
      .map(async (e) => {
        try {
          await deleteBlob(e.id);
        } catch {
          /* ignore */
        }
      }),
  );
  return kept;
}

export function triggerBrowserDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.rel = "noopener";
  a.style.display = "none";
  document.body.appendChild(a);
  a.click();
  window.setTimeout(() => {
    a.remove();
    URL.revokeObjectURL(url);
  }, 1500);
}

export function formatByteSize(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}
