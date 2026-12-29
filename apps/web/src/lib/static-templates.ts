/**
 * Static Design Templates (Save as Template) — separate from Workflow Templates.
 * Server SSOT via /api/templates; localStorage is cache + one-time migrate.
 */

import type { DesignDocument, DesignFormat } from "@/lib/design-document";

export type StaticTemplateVisibility = "private" | "public";
export type StaticTemplateReviewStatus =
  | "none"
  | "pending"
  | "approved"
  | "rejected";

export type StaticDesignTemplate = {
  id: string;
  name: string;
  description: string;
  format: DesignFormat;
  visibility: StaticTemplateVisibility;
  reviewStatus: StaticTemplateReviewStatus;
  ownerUserId?: string;
  projectId?: string;
  /** Survives project delete — layout skeleton only */
  layout: DesignDocument;
  category?: string;
  tags?: string[];
  thumbnailDataUrl?: string | null;
  notes?: string;
  createdAt: string;
  updatedAt: string;
};

const KEY = "si.static-templates.v1";

let hydratePromise: Promise<void> | null = null;

function readAll(): StaticDesignTemplate[] {
  if (typeof window === "undefined") return [];
  try {
    return JSON.parse(localStorage.getItem(KEY) || "[]") as StaticDesignTemplate[];
  } catch {
    return [];
  }
}

function writeAll(list: StaticDesignTemplate[]) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    /* ignore */
  }
}

function normalize(row: Record<string, unknown>): StaticDesignTemplate {
  return {
    id: String(row.id),
    name: String(row.name || "Untitled Template"),
    description: String(row.description || ""),
    format: (row.format as DesignFormat) || "frame",
    visibility: row.visibility === "public" ? "public" : "private",
    reviewStatus: (row.reviewStatus as StaticTemplateReviewStatus) || "none",
    ownerUserId: row.ownerUserId ? String(row.ownerUserId) : undefined,
    layout: (row.layout as DesignDocument) || ({} as DesignDocument),
    category: row.category ? String(row.category) : undefined,
    tags: Array.isArray(row.tags) ? (row.tags as string[]) : undefined,
    thumbnailDataUrl: (row.thumbnailDataUrl as string | null) ?? null,
    notes: row.notes ? String(row.notes) : undefined,
    createdAt: String(row.createdAt || new Date().toISOString()),
    updatedAt: String(row.updatedAt || new Date().toISOString()),
  };
}

async function migrateLocalToServer(local: StaticDesignTemplate[]) {
  const created: StaticDesignTemplate[] = [];
  for (const t of local) {
    try {
      const res = await fetch("/api/templates", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: t.name,
          description: t.description,
          format: t.format,
          makePublic: t.visibility === "public",
          layout: t.layout,
          category: t.category,
          tags: t.tags,
          notes: t.notes,
          thumbnailDataUrl: t.thumbnailDataUrl,
        }),
      });
      if (!res.ok) continue;
      const row = (await res.json()) as Record<string, unknown>;
      created.push(normalize(row));
    } catch {
      /* keep going */
    }
  }
  if (created.length) writeAll(created);
}

/** Pull server templates into local cache; push local-only once if server empty. */
export function hydrateStaticTemplatesFromServer(): Promise<void> {
  if (typeof window === "undefined") return Promise.resolve();
  if (hydratePromise) return hydratePromise;
  hydratePromise = (async () => {
    try {
      const res = await fetch("/api/templates", { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as unknown;
      if (!Array.isArray(data)) return;
      const remote = data.map((row) => normalize(row as Record<string, unknown>));
      const local = readAll();
      if (remote.length > 0) {
        writeAll(remote);
        return;
      }
      if (local.length > 0) {
        await migrateLocalToServer(local);
      }
    } catch {
      /* keep cache */
    } finally {
      hydratePromise = null;
    }
  })();
  return hydratePromise;
}

export function listStaticTemplates(opts?: {
  ownerUserId?: string;
  visibility?: StaticTemplateVisibility;
  reviewStatus?: StaticTemplateReviewStatus;
}): StaticDesignTemplate[] {
  return readAll().filter((t) => {
    if (opts?.visibility && t.visibility !== opts.visibility) return false;
    if (opts?.reviewStatus && t.reviewStatus !== opts.reviewStatus) return false;
    if (opts?.ownerUserId && t.visibility === "private") {
      return t.ownerUserId === opts.ownerUserId;
    }
    return true;
  });
}

export function listPendingPublicTemplates(): StaticDesignTemplate[] {
  return listStaticTemplates({
    visibility: "public",
    reviewStatus: "pending",
  });
}

export function listApprovedPublicTemplates(): StaticDesignTemplate[] {
  return listStaticTemplates({
    visibility: "public",
    reviewStatus: "approved",
  });
}

export async function saveStaticTemplate(input: {
  name: string;
  description: string;
  format: DesignFormat;
  layout: DesignDocument;
  ownerUserId?: string;
  projectId?: string;
}): Promise<StaticDesignTemplate> {
  const optimistic: StaticDesignTemplate = {
    id: `st-pending-${Date.now().toString(36)}`,
    name: input.name.trim() || "Untitled Template",
    description: input.description.trim(),
    format: input.format,
    visibility: "private",
    reviewStatus: "none",
    ownerUserId: input.ownerUserId,
    projectId: input.projectId,
    layout: structuredClone(input.layout),
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  try {
    const res = await fetch("/api/templates", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: optimistic.name,
        description: optimistic.description,
        format: optimistic.format,
        makePublic: false,
        layout: optimistic.layout,
        thumbnailDataUrl: null,
      }),
    });
    if (res.ok) {
      const row = normalize((await res.json()) as Record<string, unknown>);
      const all = readAll().filter((t) => t.id !== optimistic.id);
      all.unshift(row);
      writeAll(all);
      return row;
    }
  } catch {
    /* fall through to local */
  }

  const all = readAll();
  all.unshift(optimistic);
  writeAll(all);
  return optimistic;
}

export async function reviewStaticTemplate(
  id: string,
  decision: "approved" | "rejected",
  meta?: { category?: string; tags?: string[]; notes?: string },
): Promise<StaticDesignTemplate | null> {
  try {
    const res = await fetch(`/api/templates/${id}/review`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ decision, ...meta }),
    });
    if (res.ok) {
      const row = normalize((await res.json()) as Record<string, unknown>);
      const all = readAll();
      const idx = all.findIndex((t) => t.id === id);
      if (idx >= 0) all[idx] = row;
      else all.unshift(row);
      writeAll(all);
      return row;
    }
  } catch {
    /* local fallback below */
  }

  const all = readAll();
  const idx = all.findIndex((t) => t.id === id);
  if (idx < 0) return null;
  const next: StaticDesignTemplate = {
    ...all[idx]!,
    reviewStatus: decision,
    category: meta?.category ?? all[idx]!.category,
    tags: meta?.tags ?? all[idx]!.tags,
    notes: meta?.notes ?? all[idx]!.notes,
    updatedAt: new Date().toISOString(),
  };
  all[idx] = next;
  writeAll(all);
  return next;
}

/** Admin queue: prefer server pending list, then cache. */
export async function fetchPendingPublicTemplates(): Promise<StaticDesignTemplate[]> {
  try {
    const res = await fetch(
      "/api/templates?visibility=public&reviewStatus=pending",
      { cache: "no-store" },
    );
    if (res.ok) {
      const data = (await res.json()) as unknown;
      if (Array.isArray(data)) {
        const rows = data.map((row) => normalize(row as Record<string, unknown>));
        // Merge pending into cache without wiping private
        const others = readAll().filter(
          (t) => !(t.visibility === "public" && t.reviewStatus === "pending"),
        );
        writeAll([...rows, ...others]);
        return rows;
      }
    }
  } catch {
    /* cache */
  }
  return listPendingPublicTemplates();
}
