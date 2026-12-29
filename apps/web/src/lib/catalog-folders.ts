import type { CatalogSource } from "@/lib/catalog-types";

export type CatalogFolder = {
  id: string;
  name: string;
  parentId: string | null;
  scope: "public" | "private" | "group";
  ownerId: string | null;
  groupId: string | null;
  archivedAt: string | null;
  layerCount: number;
  depth: number;
  createdAt: string;
  updatedAt: string;
};

export const CATALOG_FOLDER_MAX_DEPTH = 1;
export const CATALOG_FOLDER_ASSIGN_CHUNK = 200;

export function catalogFolderChildren(
  folders: CatalogFolder[],
  parentId: string | null,
): CatalogFolder[] {
  return folders.filter((folder) => (folder.parentId || null) === parentId);
}

export function catalogFolderById(
  folders: CatalogFolder[],
  id: string | null,
): CatalogFolder | null {
  if (!id) return null;
  return folders.find((folder) => folder.id === id) || null;
}

export function catalogFolderDescendantIds(
  folders: CatalogFolder[],
  rootId: string,
): Set<string> {
  const children = new Map<string | null, string[]>();
  for (const folder of folders) {
    const key = folder.parentId || null;
    const list = children.get(key) || [];
    list.push(folder.id);
    children.set(key, list);
  }
  const out = new Set<string>([rootId]);
  const stack = [rootId];
  while (stack.length) {
    const current = stack.pop() as string;
    for (const child of children.get(current) || []) {
      if (!out.has(child)) {
        out.add(child);
        stack.push(child);
      }
    }
  }
  return out;
}

export function catalogFolderPathLabel(
  folders: CatalogFolder[],
  folderId: string | null,
): string {
  if (!folderId) return "";
  return catalogFolderAncestors(folders, folderId)
    .map((folder) => folder.name)
    .join(" / ");
}

function folderRequestError(data: unknown, fallback: string): string {
  if (data && typeof data === "object" && "detail" in data) {
    const detail = (data as { detail: unknown }).detail;
    if (typeof detail === "string" && detail.trim()) return detail;
  }
  return fallback;
}

export async function assignCatalogSourcesToFolder(
  foldersUrl: string,
  folderId: string,
  sourceIds: string[],
): Promise<void> {
  for (let i = 0; i < sourceIds.length; i += CATALOG_FOLDER_ASSIGN_CHUNK) {
    const chunk = sourceIds.slice(i, i + CATALOG_FOLDER_ASSIGN_CHUNK);
    const res = await fetch(`${foldersUrl}/${folderId}/assign`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sourceIds: chunk }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(folderRequestError(data, "Could Not Add To Folder"));
    }
  }
}

export async function unassignCatalogSources(
  unassignUrl: string,
  sourceIds: string[],
): Promise<void> {
  for (let i = 0; i < sourceIds.length; i += CATALOG_FOLDER_ASSIGN_CHUNK) {
    const chunk = sourceIds.slice(i, i + CATALOG_FOLDER_ASSIGN_CHUNK);
    const res = await fetch(unassignUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sourceIds: chunk }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(folderRequestError(data, "Could Not Remove From Folder"));
    }
  }
}

export async function assignCatalogSourcesByFolder(
  foldersUrl: string,
  items: { sourceId?: string; id?: string; folderId?: string | null }[],
): Promise<void> {
  const groups = new Map<string, string[]>();
  for (const item of items) {
    const sourceId = item.sourceId || item.id;
    if (!sourceId || !item.folderId) continue;
    const list = groups.get(item.folderId) || [];
    list.push(sourceId);
    groups.set(item.folderId, list);
  }
  for (const [folderId, sourceIds] of groups) {
    await assignCatalogSourcesToFolder(foldersUrl, folderId, sourceIds);
  }
}

export function catalogFolderAncestors(
  folders: CatalogFolder[],
  folderId: string | null,
): CatalogFolder[] {
  const byId = new Map(folders.map((folder) => [folder.id, folder]));
  const trail: CatalogFolder[] = [];
  let current = folderId ? byId.get(folderId) : undefined;
  const seen = new Set<string>();
  while (current && !seen.has(current.id)) {
    seen.add(current.id);
    trail.unshift(current);
    current = current.parentId ? byId.get(current.parentId) : undefined;
  }
  return trail;
}

export function sourceInCatalogFolder(
  source: CatalogSource,
  folderId: string | null,
  folders: CatalogFolder[],
): boolean {
  if (!folderId || folderId === "all") return true;
  const ids = catalogFolderDescendantIds(folders, folderId);
  return Boolean(source.folderId && ids.has(source.folderId));
}

export async function fetchCatalogFolders(
  url: string,
): Promise<CatalogFolder[]> {
  const res = await fetch(url, { cache: "no-store" });
  const data = await res.json().catch(() => []);
  if (!res.ok || !Array.isArray(data)) return [];
  return data as CatalogFolder[];
}
