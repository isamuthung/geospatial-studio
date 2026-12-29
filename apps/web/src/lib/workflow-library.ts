/**
 * Durable Home Workflows index + run history.
 * Library index SSOT: workflow_definitions (enabled=false = tombstone).
 * Run history remains localStorage for this Phase 2 slice.
 */

import type { DesignFormat } from "@/lib/design-document";
import type { WorkflowRun, WorkflowStatus } from "@/lib/workflow";

const LIBRARY_KEY = "si.workflow.library.v1";
const RUNS_KEY = "si.workflow.runs.v1";
const TOMBSTONE_KEY = "si.workflow.library.tombstones.v1";

export type WorkflowLibraryEntry = {
  workflowId: string;
  projectId: string;
  projectName: string;
  name: string;
  format: DesignFormat;
  status: WorkflowStatus;
  lastRunStatus?: string;
  lastRunAt?: string;
  updatedAt: string;
  /** @deprecated migrated to hard-delete + tombstones */
  removedFromLibrary?: boolean;
};

let hydratePromise: Promise<void> | null = null;

function readJson<T>(key: string, fallback: T): T {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, value: unknown) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* quota */
  }
}

function readTombstones(): Set<string> {
  return new Set(readJson<string[]>(TOMBSTONE_KEY, []));
}

function writeTombstones(ids: Set<string>) {
  writeJson(TOMBSTONE_KEY, [...ids]);
}

function normalize(row: Record<string, unknown>): WorkflowLibraryEntry {
  return {
    workflowId: String(row.workflowId),
    projectId: String(row.projectId || ""),
    projectName: String(row.projectName || ""),
    name: String(row.name || "Untitled Workflow"),
    format: (row.format as DesignFormat) || "frame",
    status: (row.status as WorkflowStatus) || "draft",
    lastRunStatus: row.lastRunStatus ? String(row.lastRunStatus) : undefined,
    lastRunAt: row.lastRunAt ? String(row.lastRunAt) : undefined,
    updatedAt: String(row.updatedAt || new Date().toISOString()),
  };
}

async function pushEntry(entry: WorkflowLibraryEntry, revive?: boolean) {
  try {
    await fetch(`/api/workflows/library/${encodeURIComponent(entry.workflowId)}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        workflowId: entry.workflowId,
        projectId: entry.projectId,
        projectName: entry.projectName,
        name: entry.name,
        format: entry.format,
        status: entry.status,
        lastRunStatus: entry.lastRunStatus ?? null,
        lastRunAt: entry.lastRunAt ?? null,
        updatedAt: entry.updatedAt,
        revive: Boolean(revive),
      }),
    });
  } catch {
    /* offline */
  }
}

/** Migrate legacy soft-deletes into tombstones and strip them from the index. */
function migrateLibrary(): WorkflowLibraryEntry[] {
  const all = readJson<WorkflowLibraryEntry[]>(LIBRARY_KEY, []);
  const soft = all.filter((e) => e.removedFromLibrary);
  if (!soft.length) {
    return all.filter((e) => !e.removedFromLibrary);
  }
  const stones = readTombstones();
  for (const e of soft) stones.add(e.workflowId);
  writeTombstones(stones);
  const kept = all.filter((e) => !e.removedFromLibrary);
  writeJson(LIBRARY_KEY, kept);
  return kept;
}

export function listWorkflowLibrary(): WorkflowLibraryEntry[] {
  return migrateLibrary();
}

export function hydrateWorkflowLibraryFromServer(): Promise<void> {
  if (typeof window === "undefined") return Promise.resolve();
  if (hydratePromise) return hydratePromise;
  hydratePromise = (async () => {
    try {
      const res = await fetch("/api/workflows/library", { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as unknown;
      if (!Array.isArray(data)) return;
      const remote = data.map((row) => normalize(row as Record<string, unknown>));
      const local = migrateLibrary();
      if (remote.length > 0) {
        writeJson(LIBRARY_KEY, remote);
        return;
      }
      for (const entry of local) {
        await pushEntry(entry, true);
      }
      if (local.length) {
        const again = await fetch("/api/workflows/library", { cache: "no-store" });
        if (again.ok) {
          const next = (await again.json()) as unknown;
          if (Array.isArray(next) && next.length) {
            writeJson(
              LIBRARY_KEY,
              next.map((row) => normalize(row as Record<string, unknown>)),
            );
          }
        }
      }
    } catch {
      /* keep cache */
    } finally {
      hydratePromise = null;
    }
  })();
  return hydratePromise;
}

/**
 * Upsert a library row. Tombstoned workflow IDs are ignored unless `revive` is set
 * (used when the user explicitly Creates a Workflow again).
 */
export function upsertWorkflowLibraryEntry(
  entry: WorkflowLibraryEntry,
  opts?: { revive?: boolean },
): void {
  const stones = readTombstones();
  if (stones.has(entry.workflowId) && !opts?.revive) {
    return;
  }
  if (opts?.revive && stones.has(entry.workflowId)) {
    stones.delete(entry.workflowId);
    writeTombstones(stones);
  }

  const all = migrateLibrary();
  const clean = { ...entry };
  delete clean.removedFromLibrary;
  const idx = all.findIndex((e) => e.workflowId === entry.workflowId);
  if (idx >= 0) all[idx] = { ...all[idx], ...clean };
  else all.unshift(clean);
  writeJson(LIBRARY_KEY, all);
  void pushEntry(clean, opts?.revive);
}

/** Hard-remove from the library and tombstone so upserts cannot revive it. */
export function removeWorkflowFromLibrary(workflowId: string): void {
  const all = migrateLibrary().filter((e) => e.workflowId !== workflowId);
  writeJson(LIBRARY_KEY, all);
  const stones = readTombstones();
  stones.add(workflowId);
  writeTombstones(stones);
  void fetch(`/api/workflows/library/${encodeURIComponent(workflowId)}`, {
    method: "DELETE",
  }).catch(() => undefined);
}

/** Drop library rows + runs for a project (permanent project delete). */
export function purgeWorkflowsForProject(projectId: string): void {
  const all = migrateLibrary();
  const removed = all.filter((e) => e.projectId === projectId);
  const kept = all.filter((e) => e.projectId !== projectId);
  writeJson(LIBRARY_KEY, kept);

  const stones = readTombstones();
  for (const e of removed) stones.add(e.workflowId);
  writeTombstones(stones);

  const runs = readJson<Record<string, WorkflowRun[]>>(RUNS_KEY, {});
  if (runs[projectId]) {
    delete runs[projectId];
    writeJson(RUNS_KEY, runs);
  }

  void fetch(
    `/api/workflows/library/purge-project/${encodeURIComponent(projectId)}`,
    { method: "POST" },
  ).catch(() => undefined);
}

/**
 * Drop Home library rows whose personal project no longer exists.
 * `personalWorkflowIds` is the current `GET /workflows/library` set. Rows outside
 * that set belong to a Group and are removed from this cache only.
 */
export function pruneWorkflowLibraryOrphans(
  existingProjectIds: ReadonlySet<string>,
  personalWorkflowIds?: ReadonlySet<string>,
): WorkflowLibraryEntry[] {
  const all = migrateLibrary();
  const kept: WorkflowLibraryEntry[] = [];
  const stones = readTombstones();
  const orphanProjects = new Set<string>();
  let changed = false;
  for (const e of all) {
    if (existingProjectIds.has(e.projectId)) {
      kept.push(e);
      continue;
    }
    changed = true;
    if (personalWorkflowIds && !personalWorkflowIds.has(e.workflowId)) {
      continue;
    }
    orphanProjects.add(e.projectId);
    stones.add(e.workflowId);
    void fetch(`/api/workflows/library/${encodeURIComponent(e.workflowId)}`, {
      method: "DELETE",
    }).catch(() => undefined);
  }
  if (changed) {
    writeJson(LIBRARY_KEY, kept);
    writeTombstones(stones);
    const runs = readJson<Record<string, WorkflowRun[]>>(RUNS_KEY, {});
    let runsChanged = false;
    for (const pid of orphanProjects) {
      if (runs[pid]) {
        delete runs[pid];
        runsChanged = true;
      }
    }
    if (runsChanged) writeJson(RUNS_KEY, runs);
  }
  return kept;
}

export function appendWorkflowRun(
  projectId: string,
  run: WorkflowRun,
): void {
  const all = readJson<Record<string, WorkflowRun[]>>(RUNS_KEY, {});
  const list = all[projectId] || [];
  all[projectId] = [run, ...list].slice(0, 40);
  writeJson(RUNS_KEY, all);
}

export function listWorkflowRuns(projectId: string): WorkflowRun[] {
  const all = readJson<Record<string, WorkflowRun[]>>(RUNS_KEY, {});
  return all[projectId] || [];
}

export type WorkflowFileVersion = {
  id: string;
  filename: string;
  createdAt?: string;
  workflowId: string;
};

export function workflowIdFromFileMeta(
  metadata?: Record<string, unknown> | null,
): string | null {
  const raw = metadata?.workflowId;
  return typeof raw === "string" && raw.trim() ? raw.trim() : null;
}

export function versionsForWorkflow(
  files: {
    id: string;
    filename: string;
    createdAt?: string;
    metadata?: Record<string, unknown> | null;
  }[],
  workflowId: string,
): WorkflowFileVersion[] {
  return files
    .filter((file) => workflowIdFromFileMeta(file.metadata) === workflowId)
    .map((file) => ({
      id: file.id,
      filename: file.filename,
      createdAt: file.createdAt,
      workflowId,
    }));
}
