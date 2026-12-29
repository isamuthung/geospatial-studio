/**
 * Shared library folders for Bundles + Citations (workspace snapshot).
 *
 * One project tree (`snapshot.libraryFolders`):
 * - Each Design tab (Docs / Frame / Slides / Storymap) owns one **root**
 *   folder (`designTabId`, `parentId: null`), named `{Format} · {tab title}`.
 * - Subfolders nest with `parentId` and inherit `designTabId` so they stay
 *   under that tab in Sources, Citations, and cite pickers.
 * - Research AI chats bind to a folder the user picks (a Design tab such as
 *   Storymap, a nested subfolder, or **Untitled Folder** on a new project).
 *   Older chats may still own a root with `origin: "research-ai"`.
 * - **Unsorted** is a root for stray workspace uploads (`+ → Upload`) that are
 *   not already in a Research chat or Design-tab folder. Citations from those
 *   files use the same folder.
 * - Spatial layers stay on the project catalog (`project.layers`), not here.
 * - Sheets / Search / Map are workspace tabs; they do not get a Design folder.
 */

export const LIBRARY_BUNDLE_IDS_MIME = "application/x-si-bundle-ids";
export const LIBRARY_FOLDER_IDS_MIME = "application/x-si-folder-ids";
export const LIBRARY_CITATION_IDS_MIME = "application/x-si-citation-ids";
/** Root Design-tab folder → one child layer. Nested grandchildren are not allowed. */
export const LIBRARY_MAX_CHILD_DEPTH = 1;

/** 0 = root, 1 = child. */
export function libraryFolderChildDepth(
  folders: LibraryFolder[],
  folderId: string,
): number {
  const byId = new Map(folders.map((f) => [f.id, f]));
  let depth = 0;
  let cur = byId.get(folderId);
  const seen = new Set<string>();
  while (cur?.parentId && !seen.has(cur.id)) {
    seen.add(cur.id);
    depth += 1;
    cur = byId.get(cur.parentId);
  }
  return depth;
}

export function libraryFolderRootId(
  folders: LibraryFolder[],
  folderId: string,
): string {
  const byId = new Map(folders.map((f) => [f.id, f]));
  let cur = byId.get(folderId);
  if (!cur) return folderId;
  const seen = new Set<string>();
  while (cur.parentId && !seen.has(cur.id)) {
    seen.add(cur.id);
    const parent = byId.get(cur.parentId);
    if (!parent) break;
    cur = parent;
  }
  return cur.id;
}

/** True when a new child of `parentId` would stay within the depth cap. */
export function canNestLibraryChild(
  folders: LibraryFolder[],
  parentId: string | null,
): boolean {
  if (!parentId) return true;
  if (!folders.some((f) => f.id === parentId)) return true;
  return libraryFolderChildDepth(folders, parentId) < LIBRARY_MAX_CHILD_DEPTH;
}

export type LibraryFolder = {
  id: string;
  name: string;
  /** Optional filter hint; null = used by both libraries. */
  kind?: "bundle" | "citation" | null;
  /**
   * Nesting for Drive-like Bundles trees (corpus parent → entry folders).
   * Null / omitted = root.
   */
  parentId?: string | null;
  /**
   * Stable link to a Dataset AI / corpus entry. Survives folder rename.
   */
  entryId?: string | null;
  /** Parent corpus id when this folder belongs to a Collect Bundles tree. */
  corpusId?: string | null;
  /** Starred for quick filter (Drive-like). */
  starred?: boolean;
  /** Last rename / touch — used by Modified filter. */
  updatedAt?: string | null;
  /** Who created this folder — Research AI chat Sources. */
  origin?: "research-ai" | null;
  /** Short identifying terms from the Research AI query. */
  keywords?: string[];
  /**
   * Design tab this root folder belongs to (Sources + Citations).
   * Closing the tab (strip X) keeps the folder; Contents delete removes it.
   */
  designTabId?: string | null;
};

/** Root folder for a living Design tab — only deleting that tab removes it. */
export function folderIsDesignTabRoot(folder: LibraryFolder): boolean {
  return Boolean(folder.designTabId && !folder.parentId);
}

/** Design-tab root folder, or undefined if that tab has none yet. */
export function designTabRootFolder(
  folders: LibraryFolder[] | null | undefined,
  designTabId: string,
): LibraryFolder | undefined {
  const id = String(designTabId || "").trim();
  if (!id) return undefined;
  return (folders || []).find((f) => f.designTabId === id && !f.parentId);
}

/** Walk parents until a `designTabId` is found. */
export function folderOwningDesignTabId(
  folders: LibraryFolder[],
  folderId: string | null | undefined,
): string | null {
  let id = String(folderId || "").trim() || null;
  const seen = new Set<string>();
  while (id && !seen.has(id)) {
    seen.add(id);
    const folder = folders.find((f) => f.id === id);
    if (!folder) return null;
    if (folder.designTabId) return folder.designTabId;
    id = folder.parentId || null;
  }
  return null;
}

/** Open Citations list filter. `"all"` / `"unfiled"` or a folder id. */
export type CitationsFolderViewId = string | "all" | "unfiled";

export type DesignTabFolderRef = {
  id: string;
  title: string;
  format: string;
};

export function emptyLibraryFolders(): LibraryFolder[] {
  return [];
}

export function normalizeLibraryFolders(raw: unknown): LibraryFolder[] {
  if (!Array.isArray(raw)) return [];
  const out: LibraryFolder[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const r = item as Partial<LibraryFolder>;
    const id = typeof r.id === "string" && r.id ? r.id : "";
    const name = typeof r.name === "string" ? r.name.trim() : "";
    if (!id || !name || seen.has(id)) continue;
    seen.add(id);
    const kind =
      r.kind === "bundle" || r.kind === "citation" ? r.kind : null;
    const parentId =
      typeof r.parentId === "string" && r.parentId ? r.parentId : null;
    const entryId =
      typeof r.entryId === "string" && r.entryId ? r.entryId : null;
    const corpusId =
      typeof r.corpusId === "string" && r.corpusId ? r.corpusId : null;
    const starred = r.starred === true;
    const updatedAt =
      typeof r.updatedAt === "string" && r.updatedAt ? r.updatedAt : null;
    const origin = r.origin === "research-ai" ? "research-ai" : null;
    const keywords = Array.isArray(r.keywords)
      ? r.keywords
          .map((k) => (typeof k === "string" ? k.trim() : ""))
          .filter(Boolean)
          .slice(0, 6)
      : [];
    const designTabId =
      typeof r.designTabId === "string" && r.designTabId
        ? r.designTabId
        : null;
    out.push({
      id,
      name,
      kind,
      parentId,
      entryId,
      corpusId,
      starred,
      updatedAt,
      origin,
      keywords,
      designTabId,
    });
  }
  return out;
}

export function newLibraryFolderId(): string {
  return `lf-${Math.random().toString(16).slice(2, 10)}`;
}

export function createLibraryFolder(
  folders: LibraryFolder[],
  opts: {
    name: string;
    parentId?: string | null;
    kind?: LibraryFolder["kind"];
    entryId?: string | null;
    corpusId?: string | null;
    origin?: LibraryFolder["origin"];
    keywords?: string[];
    designTabId?: string | null;
  },
): LibraryFolder[] {
  const name = opts.name.trim() || "Untitled folder";
  const parentId = opts.parentId || null;
  if (parentId && !canNestLibraryChild(folders, parentId)) {
    return folders;
  }
  return [
    ...folders,
    {
      id: newLibraryFolderId(),
      name: name.slice(0, 120),
      kind: opts.kind === undefined ? "bundle" : opts.kind,
      parentId,
      entryId: opts.entryId || null,
      corpusId: opts.corpusId || null,
      starred: false,
      updatedAt: new Date().toISOString(),
      origin: opts.origin === "research-ai" ? "research-ai" : null,
      keywords: (opts.keywords || [])
        .map((k) => k.trim())
        .filter(Boolean)
        .slice(0, 6),
      designTabId:
        opts.designTabId || folderOwningDesignTabId(folders, parentId),
    },
  ];
}

export function renameLibraryFolder(
  folders: LibraryFolder[],
  folderId: string,
  name: string,
): LibraryFolder[] {
  const next = name.trim().slice(0, 120);
  if (!next) return folders;
  return patchLibraryFolder(folders, folderId, { name: next });
}

export function patchLibraryFolder(
  folders: LibraryFolder[],
  folderId: string,
  patch: Partial<Pick<LibraryFolder, "name" | "keywords" | "origin">>,
): LibraryFolder[] {
  return folders.map((f) => {
    if (f.id !== folderId) return f;
    const next = { ...f, updatedAt: new Date().toISOString() };
    if (typeof patch.name === "string") {
      const name = patch.name.trim().slice(0, 120);
      if (name) next.name = name;
    }
    if (patch.keywords) {
      next.keywords = patch.keywords
        .map((k) => k.trim())
        .filter(Boolean)
        .slice(0, 6);
    }
    if (patch.origin !== undefined) next.origin = patch.origin;
    return next;
  });
}

export function toggleStarLibraryFolder(
  folders: LibraryFolder[],
  folderId: string,
): LibraryFolder[] {
  return folders.map((f) =>
    f.id === folderId
      ? {
          ...f,
          starred: !f.starred,
          updatedAt: new Date().toISOString(),
        }
      : f,
  );
}

/**
 * Relocate selected folders under `destFolderId` (Drive-style move).
 * Skips Design-tab roots, drops onto self/descendants, and no-ops already there.
 */
export function moveLibraryFolders(
  folders: LibraryFolder[],
  ids: string[],
  destFolderId: string,
): { folders: LibraryFolder[]; moved: number; skipped: number } {
  const dest = folders.find((f) => f.id === destFolderId);
  if (!dest) return { folders, moved: 0, skipped: 0 };
  const unique = [...new Set(ids)].filter((id) =>
    folders.some((f) => f.id === id),
  );
  if (!unique.length) return { folders, moved: 0, skipped: 0 };

  const destDesign =
    folderOwningDesignTabId(folders, destFolderId) || dest.designTabId || null;
  const blocked = new Set<string>();
  let skipped = 0;
  for (const id of unique) {
    const folder = folders.find((f) => f.id === id);
    if (!folder || folderIsDesignTabRoot(folder) || id === destFolderId) {
      skipped += 1;
      blocked.add(id);
      continue;
    }
    if ((folder.parentId || null) === destFolderId) {
      skipped += 1;
      blocked.add(id);
      continue;
    }
    if (collectDescendantFolderIds(folders, id).has(destFolderId)) {
      skipped += 1;
      blocked.add(id);
      continue;
    }
    const destDepth = libraryFolderChildDepth(folders, destFolderId);
    let subtreeH = 0;
    const byId = new Map(folders.map((f) => [f.id, f]));
    for (const desc of collectDescendantFolderIds(folders, id)) {
      let d = 0;
      let cur = byId.get(desc);
      const seen = new Set<string>();
      while (cur && cur.id !== id && !seen.has(cur.id)) {
        seen.add(cur.id);
        d += 1;
        cur = cur.parentId ? byId.get(cur.parentId) : undefined;
      }
      if (d > subtreeH) subtreeH = d;
    }
    if (destDepth + 1 + subtreeH > LIBRARY_MAX_CHILD_DEPTH) {
      skipped += 1;
      blocked.add(id);
    }
  }
  const toMove = unique.filter((id) => !blocked.has(id));
  if (!toMove.length) return { folders, moved: 0, skipped };

  const nested = new Set<string>();
  for (const id of toMove) {
    for (const child of collectDescendantFolderIds(folders, id)) {
      if (child !== id) nested.add(child);
    }
  }
  const moving = new Set(toMove);
  const touched = new Date().toISOString();
  let moved = 0;
  const next = folders.map((f) => {
    if (moving.has(f.id)) {
      moved += 1;
      return {
        ...f,
        parentId: destFolderId,
        designTabId: destDesign || f.designTabId,
        updatedAt: touched,
      };
    }
    if (nested.has(f.id) && destDesign) {
      return { ...f, designTabId: destDesign, updatedAt: touched };
    }
    return f;
  });
  return { folders: next, moved, skipped };
}

/** Collect folder id + all descendant folder ids. */
export function collectDescendantFolderIds(
  folders: LibraryFolder[],
  rootId: string,
): Set<string> {
  const ids = new Set<string>([rootId]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const f of folders) {
      if (f.parentId && ids.has(f.parentId) && !ids.has(f.id)) {
        ids.add(f.id);
        changed = true;
      }
    }
  }
  return ids;
}

/** Selected folder ids that are not nested under another selected folder. */
export function rootSelectedFolderIds(
  folders: LibraryFolder[],
  selectedIds: Iterable<string>,
): string[] {
  const selected = new Set(selectedIds);
  const byId = new Map(folders.map((f) => [f.id, f]));
  const out: string[] = [];
  for (const id of selected) {
    if (!byId.has(id)) continue;
    let p = byId.get(id)?.parentId || null;
    let nested = false;
    while (p) {
      if (selected.has(p)) {
        nested = true;
        break;
      }
      p = byId.get(p)?.parentId || null;
    }
    if (!nested) out.push(id);
  }
  return out;
}

/** Count library entries under a folder (including descendants). */
export function countLibraryUnderFolder(
  folders: LibraryFolder[],
  library: { folderId?: string | null }[],
  folderId: string,
): number {
  const ids = collectDescendantFolderIds(folders, folderId);
  let n = 0;
  for (const e of library) {
    if (e.folderId && ids.has(e.folderId)) n += 1;
  }
  return n;
}

function folderNamePath(
  folders: LibraryFolder[],
  folderId: string,
): string[] {
  const byId = new Map(folders.map((f) => [f.id, f]));
  const path: string[] = [];
  let cur: LibraryFolder | undefined = byId.get(folderId);
  const guard = new Set<string>();
  while (cur && !guard.has(cur.id)) {
    guard.add(cur.id);
    path.unshift(cur.name.trim().toLowerCase());
    cur = cur.parentId ? byId.get(cur.parentId) : undefined;
  }
  return path;
}

/**
 * Dataset / Collect can leave duplicate root trees (same name). Prefer the
 * tree that actually holds Bundles — shared by Bundles Drive + Research AI.
 */
export function preferActiveLibraryRoots(
  folders: LibraryFolder[],
  library: { folderId?: string | null }[],
): LibraryFolder[] {
  const roots = folders.filter((f) => !f.parentId);
  if (roots.length <= 1) return roots;
  const scored = roots
    .map((r) => ({
      r,
      n: countLibraryUnderFolder(folders, library, r.id),
    }))
    .sort((a, b) => b.n - a.n || a.r.name.localeCompare(b.r.name));
  const byName = new Map<string, LibraryFolder>();
  for (const { r } of scored) {
    const key = r.name.trim().toLowerCase();
    if (!byName.has(key)) byName.set(key, r);
  }
  return Array.from(byName.values());
}

/**
 * Map a folder id onto the preferred (active Bundles) tree by name path so
 * Research AI scope tracks the same directory Bundles Drive is using.
 */
export function resolveFolderInPreferredTree(
  folders: LibraryFolder[],
  preferredRoots: LibraryFolder[],
  folderId: string,
): string {
  if (!preferredRoots.length) return folderId;
  for (const root of preferredRoots) {
    if (collectDescendantFolderIds(folders, root.id).has(folderId)) {
      return folderId;
    }
  }
  const path = folderNamePath(folders, folderId);
  if (!path.length) return folderId;
  for (const root of preferredRoots) {
    if (root.name.trim().toLowerCase() !== path[0]) continue;
    let curId: string | null = root.id;
    for (let i = 1; i < path.length; i++) {
      const kids = folders.filter((f) => f.parentId === curId);
      const hit = kids.find(
        (k) => k.name.trim().toLowerCase() === path[i],
      );
      if (!hit) {
        curId = null;
        break;
      }
      curId = hit.id;
    }
    if (curId) return curId;
  }
  return folderId;
}

/**
 * Drop inactive duplicate root trees (same name) after remapping any Bundle
 * `folderId`s onto the preferred tree. Keeps Bundles Drive and Research AI
 * on one directory after Dataset AI / Collect re-imports.
 */
export function pruneDuplicateLibraryRootTrees<
  T extends { folderId?: string | null },
>(
  folders: LibraryFolder[],
  library: T[],
): { folders: LibraryFolder[]; library: T[] } {
  const preferred = preferActiveLibraryRoots(folders, library);
  if (preferred.length === 0) return { folders, library };
  const preferredIds = new Set(preferred.map((r) => r.id));
  const roots = folders.filter((f) => !f.parentId);
  const dropRoots = roots.filter(
    (r) => !preferredIds.has(r.id) && !r.designTabId,
  );
  if (!dropRoots.length) return { folders, library };

  const dropIds = new Set<string>();
  for (const r of dropRoots) {
    for (const id of collectDescendantFolderIds(folders, r.id)) {
      dropIds.add(id);
    }
  }

  const nextLibrary = library.map((e) => {
    if (!e.folderId || !dropIds.has(e.folderId)) return e;
    const mapped = resolveFolderInPreferredTree(
      folders,
      preferred,
      e.folderId,
    );
    if (mapped !== e.folderId && !dropIds.has(mapped)) {
      return { ...e, folderId: mapped };
    }
    return { ...e, folderId: null };
  });

  return {
    folders: folders.filter((f) => !dropIds.has(f.id)),
    library: nextLibrary,
  };
}

/**
 * Delete a folder and its descendants. Bundles in those folders become
 * unfiled (`folderId: null`) unless `purgeBundles` is true.
 */
export function deleteLibraryFolders<T extends { folderId?: string | null }>(
  folders: LibraryFolder[],
  library: T[],
  folderId: string,
  opts?: { purgeBundles?: boolean },
): { folders: LibraryFolder[]; library: T[] } {
  const remove = collectDescendantFolderIds(folders, folderId);
  const nextFolders = folders.filter((f) => !remove.has(f.id));
  const nextLibrary = opts?.purgeBundles
    ? library.filter((e) => !e.folderId || !remove.has(e.folderId))
    : unfileEntriesFromFolders(library, remove);
  return { folders: nextFolders, library: nextLibrary };
}

/** Clear `folderId` when it points at a removed folder (keep the entry). */
export function unfileEntriesFromFolders<T extends { folderId?: string | null }>(
  library: T[],
  folderIds: Set<string>,
): T[] {
  if (!folderIds.size) return library;
  let changed = false;
  const next = library.map((e) => {
    if (!e.folderId || !folderIds.has(e.folderId)) return e;
    changed = true;
    return { ...e, folderId: null };
  });
  return changed ? next : library;
}

/**
 * Drop Design-tab root folders whose tab is gone (Contents delete), plus
 * duplicate roots for the same living tab. Descendants go with the root.
 */
export function pruneOrphanDesignTabFolders(
  folders: LibraryFolder[],
  livingTabIds: Iterable<string>,
): { folders: LibraryFolder[]; removedIds: Set<string> } {
  const living = livingTabIds instanceof Set ? livingTabIds : new Set(livingTabIds);
  const seenTab = new Set<string>();
  const orphanRoots: LibraryFolder[] = [];
  for (const f of folders) {
    if (!f.designTabId || f.parentId) continue;
    if (!living.has(f.designTabId) || seenTab.has(f.designTabId)) {
      orphanRoots.push(f);
      continue;
    }
    seenTab.add(f.designTabId);
  }
  if (!orphanRoots.length) return { folders, removedIds: new Set() };
  const removedIds = new Set<string>();
  for (const root of orphanRoots) {
    for (const id of collectDescendantFolderIds(folders, root.id)) {
      removedIds.add(id);
    }
  }
  return {
    folders: folders.filter((f) => !removedIds.has(f.id)),
    removedIds,
  };
}

export function designTabFolderName(tab: DesignTabFolderRef): string {
  const fmt =
    tab.format === "storymap"
      ? "Storymap"
      : tab.format === "docs"
        ? "Docs"
        : tab.format === "presentation"
          ? "Slides"
          : tab.format === "frame"
            ? "Frame"
            : "Design";
  const title = tab.title.trim() || fmt;
  return `${fmt} · ${title}`.slice(0, 120);
}

export function folderLabel(folder: LibraryFolder): string {
  if (folder.origin === "research-ai") return `Research AI · ${folder.name}`;
  return folder.name;
}

/** Direct children, preserving `folders` order. */
export function libraryFolderChildren(
  folders: LibraryFolder[],
  parentId: string | null,
): LibraryFolder[] {
  return folders.filter((f) => (f.parentId || null) === parentId);
}

/** Design-tab roots, then Research AI, then the rest. */
export function orderedLibraryFolderRoots(
  folders: LibraryFolder[],
): LibraryFolder[] {
  const roots = folders.filter((f) => !f.parentId);
  const design = roots.filter((f) => f.designTabId);
  const research = roots.filter(
    (f) => !f.designTabId && f.origin === "research-ai",
  );
  const rest = roots.filter((f) => !f.designTabId && f.origin !== "research-ai");
  return [...design, ...research, ...rest];
}

function walkLibraryFolderTree(
  folders: LibraryFolder[],
  parentId: string,
  depth: number,
): Array<{ folder: LibraryFolder; depth: number }> {
  const out: Array<{ folder: LibraryFolder; depth: number }> = [];
  for (const folder of libraryFolderChildren(folders, parentId)) {
    out.push({ folder, depth });
    out.push(...walkLibraryFolderTree(folders, folder.id, depth + 1));
  }
  return out;
}

/** Depth-first folder rows for Drive-like pickers (roots + nested). */
export function flattenOrderedLibraryFolders(
  folders: LibraryFolder[],
): Array<{ folder: LibraryFolder; depth: number }> {
  const out: Array<{ folder: LibraryFolder; depth: number }> = [];
  for (const root of orderedLibraryFolderRoots(folders)) {
    out.push({ folder: root, depth: 0 });
    out.push(...walkLibraryFolderTree(folders, root.id, 1));
  }
  return out;
}

/** First folder in picker order (Design roots, then Research AI, then the rest). */
export function firstAvailableLibraryFolderId(
  folders: LibraryFolder[],
): string | null {
  return flattenOrderedLibraryFolders(folders)[0]?.folder.id ?? null;
}

export const UNTITLED_LIBRARY_FOLDER_NAME = "Untitled Folder";
export const UNSORTED_LIBRARY_FOLDER_NAME = "Unsorted";

/**
 * Root folder for stray `+ → Upload` files (and their citations). Not tied to
 * a Design tab. Created on first stray upload.
 */
export function ensureUnsortedLibraryFolder(
  folders: LibraryFolder[],
): { folders: LibraryFolder[]; folderId: string } {
  const existing = folders.find(
    (f) =>
      !f.parentId &&
      !f.designTabId &&
      f.name === UNSORTED_LIBRARY_FOLDER_NAME,
  );
  if (existing) return { folders, folderId: existing.id };
  const next = createLibraryFolder(folders, {
    name: UNSORTED_LIBRARY_FOLDER_NAME,
    kind: null,
  });
  const created = next[next.length - 1];
  if (!created) return { folders, folderId: "" };
  return { folders: next, folderId: created.id };
}

/**
 * Pick an existing library folder, or create **Untitled Folder** when the
 * project has none yet (new Research AI chats need a place for Add).
 */
export function ensureUntitledLibraryFolder(
  folders: LibraryFolder[],
): { folders: LibraryFolder[]; folderId: string } {
  const existing = firstAvailableLibraryFolderId(folders);
  if (existing) return { folders, folderId: existing };
  const untitled = folders.find(
    (f) => !f.parentId && f.name === UNTITLED_LIBRARY_FOLDER_NAME,
  );
  if (untitled) return { folders, folderId: untitled.id };
  const next = createLibraryFolder(folders, {
    name: UNTITLED_LIBRARY_FOLDER_NAME,
    kind: "bundle",
  });
  const created = next[next.length - 1];
  if (!created) return { folders, folderId: "" };
  return { folders: next, folderId: created.id };
}

/**
 * One shared root folder per Design tab (Sources + Citations).
 * Renames with the tab. Orphans are dropped by `pruneOrphanDesignTabFolders`
 * (Contents delete, and leftover folders on the next snapshot load).
 */
export function ensureDesignTabFolders(
  folders: LibraryFolder[],
  tabs: DesignTabFolderRef[],
): LibraryFolder[] {
  let next = folders;
  let changed = false;
  const now = new Date().toISOString();
  for (const tab of tabs) {
    const name = designTabFolderName(tab);
    const existing = next.find(
      (f) => f.designTabId === tab.id && !f.parentId,
    );
    if (existing) {
      if (existing.name !== name) {
        next = next.map((f) =>
          f.id === existing.id ? { ...f, name, updatedAt: now } : f,
        );
        changed = true;
      }
    } else {
      next = [
        ...next,
        {
          id: newLibraryFolderId(),
          name,
          kind: null,
          parentId: null,
          entryId: null,
          corpusId: null,
          starred: false,
          updatedAt: now,
          origin: null,
          keywords: [],
          designTabId: tab.id,
        },
      ];
      changed = true;
    }
  }
  return changed ? next : folders;
}

export function pickDefaultCitationDestFolderId(
  folders: LibraryFolder[],
  tabs: DesignTabFolderRef[],
  activeTabId?: string | null,
): string | null {
  const designFolders = folders.filter((f) => f.designTabId && !f.parentId);
  if (!designFolders.length) return null;
  const active = tabs.find((t) => t.id === activeTabId);
  if (active) {
    const hit = designFolders.find((f) => f.designTabId === active.id);
    if (hit) return hit.id;
  }
  const story = tabs.find((t) => t.format === "storymap");
  if (story) {
    const hit = designFolders.find((f) => f.designTabId === story.id);
    if (hit) return hit.id;
  }
  return designFolders[0]?.id || null;
}

/** Move unfiled + non–Design-tab entries into `destFolderId`. */
export function fileEntriesOutsideDesignFolders<
  T extends { folderId?: string | null },
>(entries: T[], destFolderId: string, folders: LibraryFolder[]): T[] {
  const designIds = new Set(
    folders.filter((f) => f.designTabId).map((f) => f.id),
  );
  let changed = false;
  const next = entries.map((e) => {
    if (e.folderId && designIds.has(e.folderId)) return e;
    changed = true;
    return { ...e, folderId: destFolderId };
  });
  return changed ? next : entries;
}

export function citationMatchesFolderView(
  folderId: string | null | undefined,
  view: CitationsFolderViewId,
  folders: LibraryFolder[],
): boolean {
  if (view === "all") return true;
  if (view === "unfiled") return !folderId;
  if (!folderId) return false;
  return collectDescendantFolderIds(folders, view).has(folderId);
}

export function defaultCitationsViewFolderId(
  folders: LibraryFolder[],
  designTabId: string | undefined,
  stored?: string | null,
): CitationsFolderViewId {
  if (stored === "all" || stored === "unfiled") return stored;
  if (stored && folders.some((f) => f.id === stored)) return stored;
  const bound = folders.find(
    (f) => f.designTabId === designTabId && !f.parentId,
  );
  return bound?.id || "all";
}

export function parseLibraryIdList(
  data: DataTransfer,
  mime: string,
  opts?: { fallbackPlain?: boolean },
): string[] {
  const raw =
    data.getData(mime) ||
    (opts?.fallbackPlain === false ? "" : data.getData("text/plain")) ||
    "";
  return raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}
