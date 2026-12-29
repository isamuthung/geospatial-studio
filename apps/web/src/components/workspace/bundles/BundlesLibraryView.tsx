"use client";

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type MouseEvent as ReactMouseEvent,
  type DragEvent as ReactDragEvent,
  type ReactNode,
} from "react";
import {
  BookOpen,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  FileText,
  FileUp,
  Folder,
  LayoutGrid,
  List,
  PanelLeft,
  PanelLeftClose,
  Pencil,
  Plus,
  Search,
  Star,
  Trash2,
  Loader2,
} from "lucide-react";

import type { DocsAiBundle, DocsAiLibraryEntry, DocsAiSession, DocsAiSource } from "@/lib/docs-ai";
import {
  docsAiLibraryEntryIsUsable,
  findDocsAiLibraryEntry,
  mergeDocsAiLibrary,
  normalizeUrlKey,
  copyLibraryEntriesToFolder,
  moveLibraryEntriesToFolder,
} from "@/lib/docs-ai";
import {
  createLibraryFolder,
  collectDescendantFolderIds,
  canNestLibraryChild,
  preferActiveLibraryRoots,
  resolveFolderInPreferredTree,
  renameLibraryFolder,
  rootSelectedFolderIds,
  toggleStarLibraryFolder,
  parseLibraryIdList,
  LIBRARY_BUNDLE_IDS_MIME,
  LIBRARY_FOLDER_IDS_MIME,
  folderIsDesignTabRoot,
  moveLibraryFolders,
  UNTITLED_LIBRARY_FOLDER_NAME,
  type LibraryFolder,
} from "@/lib/library-folders";
import {
  createPastedTextLibraryEntry,
  inferBundleMediaKind,
  bundleMediaIconClass,
  type BundleMediaKind,
} from "@/lib/research-ai";
import { RenameLayerDialog } from "@/components/workspace/RenameLayerDialog";
import {
  DesignConfirmDialog,
  DeleteSelectionNotes,
} from "@/components/workspace/design/DesignConfirmDialog";
import {
  applyTreeClickSelection,
  clickModifiers,
} from "@/lib/tree-multi-select";
import {
  SourcesModeToggle,
  contentPaneToSourcesMode,
  sourcesModeToContentPane,
  type SourcesRightMode,
} from "@/components/workspace/bundles/SourcesModeToggle";
type ContentPane = "list" | "hunt" | "read";
type TypeFilter = "all" | "folders" | "bundles" | "starred";
type ModifiedFilter = "any" | "today" | "7d" | "30d";

/** Session Selected for the focused Collect folder (shows under the tree). */
export type LiveCollectSnapshot = {
  folderId: string | null;
  selected: DocsAiSource[];
  bundlesBySourceId: Record<string, DocsAiBundle>;
};

type TreeBundleRow = {
  key: string;
  entryId: string | null;
  sourceId: string | null;
  title: string;
  pageUrl: string | null;
  status?: string;
  mediaKind?: BundleMediaKind;
};

type Props = {
  folders: LibraryFolder[];
  library: DocsAiLibraryEntry[];
  focusFolderId?: string | null;
  /** @deprecated unused — AI is a Collect action, not a mode */
  collectUiMode?: "manual" | "ai";
  contentPane?: ContentPane;
  /** @deprecated unused */
  onCollectUiModeChange?: (mode: "manual" | "ai") => void;
  onContentPaneChange?: (pane: ContentPane) => void;
  onFoldersChange: (next: LibraryFolder[]) => void;
  onLibraryChange: (next: DocsAiLibraryEntry[]) => void;
  onFocusFolder?: (folderId: string | null) => void;
  /** Open Bundle in the right pane (Drive chrome stays). */
  onOpenBundle: (entryId: string) => void;
  /** Open a Collect session source that is not yet (or also) a library entry. */
  onOpenLiveSource?: (sourceId: string) => void;
  /** Library entry currently open in the right reader (highlight in tree). */
  activeBundleEntryId?: string | null;
  /** Active reader source id (session) for highlight when not lib-*. */
  activeSourceId?: string | null;
  /**
   * Hunt Selected for the focused folder — nested under that folder so Collect
   * adds appear in the tree (same set the old Bundles sidebar showed).
   */
  liveCollect?: LiveCollectSnapshot | null;
  onToast?: (msg: string) => void;
  /** Same Upload dialog as + → Upload; files into the focused folder. */
  onRequestFolderUpload?: () => void;
  /** Drop PDF / CSV / Excel / image files onto a folder or the folder view. */
  onDropFilesIntoFolder?: (folderId: string, files: File[]) => void;
  /** Embedded Collect / Bundle reader (DocsAiWorkspaceTab). */
  huntPane?: ReactNode;
  /** Research AI chats — folder delete confirms and removes a linked chat. */
  researchChats?: { title: string; chatFolderId: string | null }[];
  onDeleteFolderTree?: (folderId: string | string[]) => void;
  /** Empty-folder CTA — open Research AI bound to this folder. */
  onOpenResearchAi?: (folderId?: string) => void;
};

const EMPTY_TREE_ROWS: TreeBundleRow[] = [];

function hasOsFiles(e: ReactDragEvent) {
  return Array.from(e.dataTransfer.types).includes("Files");
}

function dragDistancePx(
  e: { clientX: number; clientY: number },
  origin: { x: number; y: number } | null,
): number {
  if (!origin) return Infinity;
  return Math.hypot(e.clientX - origin.x, e.clientY - origin.y);
}

/** Native HTML5 drag swallows click; treat a short gesture as a click. */
const DRAG_CLICK_SLOP_PX = 12;
const MARQUEE_SLOP_PX = 4;

function marqueeHits(
  box: { left: number; top: number; right: number; bottom: number },
  r: DOMRect,
) {
  return (
    box.left < r.right &&
    box.right > r.left &&
    box.top < r.bottom &&
    box.bottom > r.top
  );
}

function libraryCardClass(selected: boolean, dropOver = false) {
  if (dropOver) {
    return "border-[var(--accent)] bg-[var(--accent-soft)] ring-1 ring-[var(--accent)]";
  }
  return selected
    ? "border-[var(--accent)] bg-zinc-50 ring-1 ring-[var(--accent)]"
    : "border-zinc-200/80 bg-zinc-50/70 hover:border-zinc-300 hover:bg-zinc-50";
}

function SolidFolder({ className }: { className?: string }) {
  return (
    <Folder
      className={className}
      fill="currentColor"
      strokeWidth={0}
      aria-hidden
    />
  );
}

function withinModified(iso: string | null | undefined, filter: ModifiedFilter): boolean {
  if (filter === "any") return true;
  if (!iso) return true; // legacy rows without a timestamp stay visible
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return true;
  const age = Date.now() - t;
  if (filter === "today") return age <= 24 * 60 * 60 * 1000;
  if (filter === "7d") return age <= 7 * 24 * 60 * 60 * 1000;
  if (filter === "30d") return age <= 30 * 24 * 60 * 60 * 1000;
  return true;
}

function bundleCount(
  library: DocsAiLibraryEntry[],
  folderId: string,
): number {
  return library.filter((e) => e.folderId === folderId).length;
}

function rowMediaKind(
  row: Pick<TreeBundleRow, "pageUrl" | "title" | "mediaKind">,
  lib?: DocsAiLibraryEntry,
): BundleMediaKind {
  return inferBundleMediaKind({
    pageUrl: row.pageUrl || lib?.pageUrl,
    title: row.title || lib?.title,
    mediaKind: row.mediaKind || lib?.mediaKind,
  });
}

function BundleRowIcon({
  kind,
  className,
}: {
  kind: BundleMediaKind;
  className?: string;
}) {
  const size = className || "size-3.5 shrink-0";
  if (kind === "pdf") {
    return (
      <FileText
        className={`${size} ${bundleMediaIconClass("pdf")}`}
        strokeWidth={1.75}
      />
    );
  }
  if (kind === "document" || kind === "text") {
    return <FileText className={`${size} text-zinc-600`} strokeWidth={1.75} />;
  }
  return (
    <BookOpen
      className={`${size} ${bundleMediaIconClass("webpage")}`}
      strokeWidth={1.75}
    />
  );
}

function rowTypeLabel(kind: BundleMediaKind): string {
  if (kind === "pdf") return "PDF";
  if (kind === "document") return "Document";
  if (kind === "text") return "Note";
  return "Bundle";
}

function folderPathIds(folders: LibraryFolder[], folderId: string): string[] {
  const byId = new Map(folders.map((f) => [f.id, f]));
  const ids: string[] = [];
  let cur: string | null = folderId;
  while (cur) {
    ids.push(cur);
    cur = byId.get(cur)?.parentId || null;
  }
  return ids;
}

/** Keep already-open folders; add this folder and its ancestors. */
function withFolderPathExpanded(
  prev: Set<string>,
  folders: LibraryFolder[],
  folderId: string,
): Set<string> {
  const next = new Set(prev);
  for (const id of folderPathIds(folders, folderId)) next.add(id);
  return next;
}

function readingFolderId(
  library: DocsAiLibraryEntry[],
  live: LiveCollectSnapshot | null,
  activeBundleEntryId: string | null,
  activeSourceId: string | null,
): string | null {
  if (activeBundleEntryId) {
    const hit = library.find((e) => e.id === activeBundleEntryId);
    if (hit?.folderId) return hit.folderId;
  }
  if (activeSourceId?.startsWith("lib-")) {
    const hit = library.find((e) => e.id === activeSourceId.slice(4));
    if (hit?.folderId) return hit.folderId;
  }
  if (
    activeSourceId &&
    live?.folderId &&
    live.selected.some((s) => s.id === activeSourceId)
  ) {
    return live.folderId;
  }
  return null;
}

function treeRowIsUsable(row: TreeBundleRow): boolean {
  if (!row.status || row.status === "ready" || row.status === "pending") {
    return true;
  }
  if (row.status === "skipped" && row.mediaKind === "pdf") return true;
  return false;
}

function libEntryToRow(e: DocsAiLibraryEntry): TreeBundleRow {
  return {
    key: `lib-${e.id}`,
    entryId: e.id,
    sourceId: null,
    title: e.title || "Bundle",
    pageUrl: e.pageUrl,
    status: e.bundle?.status || "ready",
    mediaKind: inferBundleMediaKind({
      pageUrl: e.pageUrl,
      title: e.title,
      mediaKind: e.mediaKind,
    }),
  };
}

function liveTreeRows(
  folderId: string,
  live: LiveCollectSnapshot,
  libraryById: Map<string, DocsAiLibraryEntry>,
  libByFolder: Map<string, DocsAiLibraryEntry[]>,
): TreeBundleRow[] {
  const folderLib = libByFolder.get(folderId) || [];
  const allLib = [...libraryById.values()];
  return live.selected.flatMap((s) => {
    const bun = live.bundlesBySourceId[s.id];
    const url = s.finalUrl || s.pageUrl || bun?.pageUrl || null;
    const uk = normalizeUrlKey(url || "");
    let libHit: DocsAiLibraryEntry | undefined;
    if (s.id.startsWith("lib-")) {
      libHit = libraryById.get(s.id.slice(4));
    }
    if (!libHit && bun?.id) {
      libHit = findDocsAiLibraryEntry(allLib, bun.id);
    }
    if (!libHit && uk) {
      libHit =
        folderLib.find((e) => normalizeUrlKey(e.pageUrl || "") === uk) ||
        allLib.find((e) => normalizeUrlKey(e.pageUrl || "") === uk);
    }
    if (libHit && (libHit.folderId || null) !== folderId) {
      return [];
    }
    const row: TreeBundleRow = {
      key: `live-${s.id}`,
      entryId: libHit?.id || (bun?.status === "ready" ? bun.id : null),
      sourceId: s.id,
      title: libHit?.title || bun?.title || s.title || "Bundle",
      pageUrl: libHit?.pageUrl || url,
      status: bun?.status || libHit?.bundle?.status || "ready",
      mediaKind: inferBundleMediaKind({
        pageUrl: libHit?.pageUrl || url,
        title: libHit?.title || bun?.title || s.title,
        mediaKind: libHit?.mediaKind || (s.kind === "pdf" ? "pdf" : undefined),
      }),
    };
    return treeRowIsUsable(row) ? [row] : [];
  });
}

function highlightText(text: string, query: string): ReactNode {
  const q = query.trim();
  if (!q) return text;
  const lower = text.toLowerCase();
  const qi = lower.indexOf(q.toLowerCase());
  if (qi < 0) return text;
  return (
    <>
      {text.slice(0, qi)}
      <mark className="rounded-sm bg-amber-200/90 px-0.5 text-inherit">
        {text.slice(qi, qi + q.length)}
      </mark>
      {text.slice(qi + q.length)}
    </>
  );
}

function RowIconButton({
  title,
  disabled,
  onClick,
  children,
}: {
  title: string;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      title={title}
      disabled={disabled}
      className="inline-flex size-5 shrink-0 items-center justify-center rounded-sm text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 disabled:pointer-events-none disabled:text-zinc-300"
      onClick={(ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        onClick();
      }}
    >
      {children}
    </button>
  );
}

function StarRowButton({
  starred,
  disabled,
  onClick,
}: {
  starred: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <RowIconButton
      title={starred ? "Unstar" : "Star"}
      disabled={disabled}
      onClick={onClick}
    >
      <Star
        className={`size-3 ${
          starred ? "fill-amber-400 text-amber-400" : ""
        }`}
        strokeWidth={starred ? 0 : 2}
      />
    </RowIconButton>
  );
}

/** Open · Delete · Rename · Star — four reserved slots so folders and files align. */
function TreeRowActions({
  open,
  canRename,
  onRename,
  canDelete,
  onDelete,
  starred,
  canStar,
  onStar,
}: {
  open?: { enabled: boolean; onClick: () => void };
  canRename: boolean;
  onRename: () => void;
  canDelete: boolean;
  onDelete: () => void;
  starred: boolean;
  canStar: boolean;
  onStar: () => void;
}) {
  return (
    <div
      className="ml-auto grid w-20 shrink-0 grid-cols-4 items-center justify-items-center"
      data-no-library-drag
    >
      {open ? (
        <RowIconButton
          title="Open in new tab"
          disabled={!open.enabled}
          onClick={open.onClick}
        >
          <ExternalLink className="size-3" strokeWidth={2} />
        </RowIconButton>
      ) : (
        <span className="inline-flex size-5 shrink-0" aria-hidden />
      )}
      {canDelete ? (
        <RowIconButton title="Delete" onClick={onDelete}>
          <Trash2 className="size-3" strokeWidth={2} />
        </RowIconButton>
      ) : (
        <span className="inline-flex size-5 shrink-0" aria-hidden />
      )}
      <RowIconButton title="Rename" disabled={!canRename} onClick={onRename}>
        <Pencil className="size-3" strokeWidth={2} />
      </RowIconButton>
      <StarRowButton starred={starred} disabled={!canStar} onClick={onStar} />
    </div>
  );
}

export function BundlesLibraryView({
  folders,
  library,
  focusFolderId = null,
  contentPane = "list",
  onContentPaneChange,
  onFoldersChange,
  onLibraryChange,
  onFocusFolder,
  onOpenBundle,
  onOpenLiveSource,
  activeBundleEntryId = null,
  activeSourceId = null,
  liveCollect = null,
  onToast,
  onRequestFolderUpload,
  onDropFilesIntoFolder,
  huntPane,
  researchChats = [],
  onDeleteFolderTree,
  onOpenResearchAi,
}: Props) {
  const [findQuery, setFindQuery] = useState("");
  const findInputRef = useRef<HTMLInputElement>(null);
  const [addOpen, setAddOpen] = useState(false);
  const addRef = useRef<HTMLDivElement>(null);
  const [typeOpen, setTypeOpen] = useState(false);
  const [modifiedOpen, setModifiedOpen] = useState(false);
  const typeRef = useRef<HTMLDivElement>(null);
  const modifiedRef = useRef<HTMLDivElement>(null);
  const [typeFilter, setTypeFilter] = useState<TypeFilter>("all");
  const [modifiedFilter, setModifiedFilter] = useState<ModifiedFilter>("any");
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [sidebarWidth, setSidebarWidth] = useState(345);
  const dragRef = useRef<{ startX: number; startW: number } | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const listKeysRef = useRef<string[]>([]);
  /** Folder contents: Grid by default (Drive-like), List for metadata. */
  const [folderView, setFolderView] = useState<"grid" | "list">("grid");

  const [expanded, setExpanded] = useState<Set<string>>(() => {
    const next = new Set<string>();
    if (focusFolderId) {
      for (const id of folderPathIds(folders, focusFolderId)) next.add(id);
    } else {
      for (const f of folders) {
        if (!f.parentId) next.add(f.id);
      }
    }
    return next;
  });
  const [selectedId, setSelectedId] = useState<string | null>(focusFolderId);
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(
    () => (focusFolderId ? new Set([`f:${focusFolderId}`]) : new Set()),
  );
  const [anchorKey, setAnchorKey] = useState<string | null>(
    focusFolderId ? `f:${focusFolderId}` : null,
  );
  const [renameTarget, setRenameTarget] = useState<
    | { kind: "folder"; id: string; name: string }
    | { kind: "bundle"; id: string; name: string }
    | null
  >(null);
  const [folderDelete, setFolderDelete] = useState<{
    title: string;
    message?: string;
    blocked: string[];
    willDelete: string[];
    folderIds: string[];
    entryIds: string[];
  } | null>(null);
  const [fileDropOver, setFileDropOver] = useState(false);
  const [marqueeBox, setMarqueeBox] = useState<{
    left: number;
    top: number;
    width: number;
    height: number;
  } | null>(null);
  const listPaneRef = useRef<HTMLDivElement | null>(null);
  const marqueeRef = useRef<{
    pointerId: number;
    x0: number;
    y0: number;
    additive: boolean;
    originKeys: Set<string>;
    moved: boolean;
  } | null>(null);
  const [openingSource, setOpeningSource] = useState<{
    key: string;
    entryId: string | null;
    sourceId: string | null;
  } | null>(null);
  const bundleDragOriginRef = useRef<{ x: number; y: number } | null>(null);
  const bundleDropConsumedRef = useRef(false);
  const libraryDragActiveRef = useRef(false);
  const libraryDragPayloadRef = useRef<{
    entryIds: string[];
    folderIds: string[];
  } | null>(null);
  const [dropOverFolderId, setDropOverFolderId] = useState<string | null>(
    null,
  );

  const onContentPaneChangeRef = useRef(onContentPaneChange);
  onContentPaneChangeRef.current = onContentPaneChange;
  const contentPaneRef = useRef(contentPane);
  contentPaneRef.current = contentPane;
  const foldersRef = useRef(folders);
  foldersRef.current = folders;
  const libraryRef = useRef(library);
  libraryRef.current = library;

  useEffect(() => {
    if (!focusFolderId) return;
    const rawFocus = focusFolderId;
    const t = window.setTimeout(() => {
      const folderList = foldersRef.current;
      const preferred = preferActiveLibraryRoots(
        folderList,
        libraryRef.current,
      );
      const folderId = resolveFolderInPreferredTree(
        folderList,
        preferred,
        rawFocus,
      );
      if (folderId !== rawFocus) {
        onFocusFolder?.(folderId);
        return;
      }
      setSelectedId(folderId);
      setExpanded((prev) => withFolderPathExpanded(prev, folderList, folderId));
      // Do not override intentional Collect (hunt) or reader (read).
      // Empty folders stay on list — Collect is a ribbon action only.
      const pane = contentPaneRef.current;
      if (pane === "read" || pane === "hunt") return;
      if (pane !== "list") {
        onContentPaneChangeRef.current?.("list");
      }
    }, 0);
    return () => window.clearTimeout(t);
    // Only re-run on folder focus — contentPane must not fight Collect.
  }, [focusFolderId, onFocusFolder]);

  useEffect(() => {
    if (contentPane !== "hunt") return;
    const t = window.setTimeout(() => onContentPaneChange?.("list"), 0);
    return () => window.clearTimeout(t);
  }, [contentPane, onContentPaneChange]);

  useEffect(() => {
    if (contentPane !== "read") return;
    const t = window.setTimeout(() => revealReadingInTree(), 0);
    return () => window.clearTimeout(t);
    // Reveal when View is selected or the open source changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contentPane, activeBundleEntryId, activeSourceId]);

  useEffect(() => {
    if (!openingSource) return;
    const opened =
      (openingSource.entryId &&
        (activeBundleEntryId === openingSource.entryId ||
          activeSourceId === `lib-${openingSource.entryId}`)) ||
      (openingSource.sourceId && activeSourceId === openingSource.sourceId);
    const delay = opened ? 0 : 8000;
    const t = window.setTimeout(() => setOpeningSource(null), delay);
    return () => window.clearTimeout(t);
  }, [openingSource, activeBundleEntryId, activeSourceId]);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== "f") return;
      if (contentPaneRef.current === "read") return;
      const target = e.target;
      if (target instanceof HTMLElement) {
        const tag = target.tagName;
        if (
          (tag === "INPUT" ||
            tag === "TEXTAREA" ||
            tag === "SELECT" ||
            target.isContentEditable) &&
          !target.closest("[data-bundles-find]")
        ) {
          return;
        }
      }
      e.preventDefault();
      setSidebarCollapsed(false);
      window.setTimeout(() => {
        findInputRef.current?.focus();
        findInputRef.current?.select();
      }, 0);
    }
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, []);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== "a") return;
      if (contentPaneRef.current !== "list") return;
      const target = e.target;
      if (target instanceof HTMLElement) {
        const tag = target.tagName;
        if (
          tag === "INPUT" ||
          tag === "TEXTAREA" ||
          tag === "SELECT" ||
          target.isContentEditable
        ) {
          return;
        }
      }
      const root = rootRef.current;
      if (!root) return;
      const node = target instanceof Node ? target : null;
      if (
        !(node && root.contains(node)) &&
        !(
          document.activeElement instanceof Node &&
          root.contains(document.activeElement)
        )
      ) {
        return;
      }
      const keys = listKeysRef.current;
      if (!keys.length) return;
      e.preventDefault();
      setSelectedKeys(new Set(keys));
      setAnchorKey(keys[0] || null);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    if (!addOpen && !typeOpen && !modifiedOpen) return;
    function onDoc(e: MouseEvent) {
      if (!addRef.current?.contains(e.target as Node)) setAddOpen(false);
      if (!typeRef.current?.contains(e.target as Node)) setTypeOpen(false);
      if (!modifiedRef.current?.contains(e.target as Node)) setModifiedOpen(false);
    }
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [addOpen, typeOpen, modifiedOpen]);

  const roots = useMemo(() => {
    const preferred = preferActiveLibraryRoots(folders, library);
    const seen = new Set(preferred.map((f) => f.id));
    const byId = new Map(folders.map((f) => [f.id, f]));
    const extra: LibraryFolder[] = [];
    for (const f of folders) {
      if (seen.has(f.id)) continue;
      const parentId = f.parentId;
      if (!parentId || parentId === f.id || !byId.has(parentId)) {
        extra.push(f);
        seen.add(f.id);
      }
    }
    extra.sort((a, b) => a.name.localeCompare(b.name));
    return extra.length ? [...preferred, ...extra] : preferred;
  }, [folders, library]);

  const childrenOf = useMemo(() => {
    const map = new Map<string, LibraryFolder[]>();
    const byId = new Map(folders.map((f) => [f.id, f]));
    const seen = new Set<string>();
    for (const f of folders) {
      if (seen.has(f.id)) continue;
      seen.add(f.id);
      const parentId = f.parentId;
      if (!parentId || parentId === f.id || !byId.has(parentId)) continue;
      const list = map.get(parentId);
      if (list) list.push(f);
      else map.set(parentId, [f]);
    }
    for (const list of map.values()) {
      list.sort((a, b) => a.name.localeCompare(b.name));
    }
    return map;
  }, [folders]);

  const libraryById = useMemo(() => {
    const map = new Map<string, DocsAiLibraryEntry>();
    for (const e of library) map.set(e.id, e);
    return map;
  }, [library]);

  useEffect(() => {
    const usable = library.filter(docsAiLibraryEntryIsUsable);
    if (usable.length === library.length) return;
    const t = window.setTimeout(() => {
      onLibraryChange(usable);
      if (
        activeBundleEntryId &&
        !usable.some((e) => e.id === activeBundleEntryId)
      ) {
        const folder =
          library.find((e) => e.id === activeBundleEntryId)?.folderId ||
          focusFolderId;
        const next = usable.find((e) => e.folderId === folder) || usable[0];
        if (next) onOpenBundle(next.id);
      }
    }, 0);
    return () => window.clearTimeout(t);
  }, [
    library,
    onLibraryChange,
    activeBundleEntryId,
    focusFolderId,
    onOpenBundle,
  ]);

  const libByFolder = useMemo(() => {
    const map = new Map<string, DocsAiLibraryEntry[]>();
    for (const e of library) {
      if (!docsAiLibraryEntryIsUsable(e)) continue;
      if (!e.folderId) continue;
      const list = map.get(e.folderId);
      if (list) list.push(e);
      else map.set(e.folderId, [e]);
    }
    return map;
  }, [library]);

  const libRowsByFolder = useMemo(() => {
    const map = new Map<string, TreeBundleRow[]>();
    for (const [folderId, entries] of libByFolder) {
      map.set(folderId, entries.map(libEntryToRow));
    }
    return map;
  }, [libByFolder]);

  const liveFolderId = liveCollect?.folderId ?? null;
  const liveSelectedSig =
    liveCollect?.selected
      ?.map((s) => {
        const b = liveCollect.bundlesBySourceId?.[s.id];
        return `${s.id}:${b?.status || ""}`;
      })
      .join("|") || "";

  const focusLiveRows = useMemo(() => {
    if (!liveCollect || !liveFolderId || !liveCollect.selected?.length) {
      return null;
    }
    return liveTreeRows(
      liveFolderId,
      liveCollect,
      libraryById,
      libByFolder,
    );
    // liveSelectedSig stands in for selected/bundle status identity
    // eslint-disable-next-line react-hooks/exhaustive-deps -- avoid new-object liveCollect churn
  }, [liveFolderId, liveSelectedSig, libraryById, libByFolder]);

  const selected = selectedId
    ? folders.find((f) => f.id === selectedId) || null
    : null;
  const childFolders = selected
    ? childrenOf.get(selected.id) || []
    : [];

  function rowsForFolder(folderId: string): TreeBundleRow[] {
    const libRows = libRowsByFolder.get(folderId) || EMPTY_TREE_ROWS;
    // Drive list is library SSOT — Hunt live rows must not follow folder
    // focus or they look like files migrated into a new child folder.
    let rows = libRows;
    if (
      contentPane !== "list" &&
      liveFolderId === folderId &&
      focusLiveRows?.length
    ) {
      const libEntryIds = new Set(
        libRows.map((r) => r.entryId).filter((id): id is string => Boolean(id)),
      );
      const liveOnly = focusLiveRows.filter((r) => {
        if (r.entryId && libEntryIds.has(r.entryId)) return false;
        if (r.entryId) {
          const lib = libraryById.get(r.entryId);
          if (lib && (lib.folderId || null) !== folderId) return false;
        }
        if (
          r.sourceId?.startsWith("lib-") &&
          libEntryIds.has(r.sourceId.slice(4))
        ) {
          return false;
        }
        return true;
      });
      if (liveOnly.length) rows = [...libRows, ...liveOnly];
    }
    const seen = new Set<string>();
    const out: TreeBundleRow[] = [];
    for (const r of rows) {
      const id = r.entryId || r.key;
      if (seen.has(id) || seen.has(r.key)) continue;
      seen.add(r.key);
      if (r.entryId) seen.add(r.entryId);
      out.push(r);
    }
    return out;
  }

  function countForFolder(folderId: string, _hasKids: boolean): number {
    return rowsForFolder(folderId).length;
  }

  const selectedBundles = selected ? rowsForFolder(selected.id) : EMPTY_TREE_ROWS;

  const q = findQuery.trim().toLowerCase();
  const filteredBundles = q
    ? selectedBundles.filter(
        (e) =>
          (e.title || "").toLowerCase().includes(q) ||
          (e.pageUrl || "").toLowerCase().includes(q),
      )
    : selectedBundles;

  const displayFolders = childFolders.filter((c) => {
    if (q && !c.name.toLowerCase().includes(q)) return false;
    if (typeFilter === "bundles") return false;
    if (typeFilter === "starred" && !c.starred) return false;
    if (!withinModified(c.updatedAt, modifiedFilter)) return false;
    return true;
  });

  const displayBundles = filteredBundles.filter((e) => {
    if (typeFilter === "folders") return false;
    const lib = e.entryId ? libraryById.get(e.entryId) : undefined;
    if (typeFilter === "starred" && !lib?.starred) return false;
    if (!withinModified(lib?.createdAt, modifiedFilter)) return false;
    return true;
  });

  function visibleListKeys(): string[] {
    return [
      ...displayFolders.map((f) => `f:${f.id}`),
      ...displayBundles.map((e) => `b:${e.key}`),
    ];
  }

  function onListItemClick(key: string, e: ReactMouseEvent) {
    const { additive, range } = clickModifiers(e);
    if (additive || range) {
      e.preventDefault();
      e.stopPropagation();
      const next = applyTreeClickSelection(
        visibleListKeys(),
        selectedKeys,
        key,
        { additive, range, anchor: anchorKey },
      );
      setSelectedKeys(next.ids);
      setAnchorKey(next.anchor);
      return;
    }
    setSelectedKeys(new Set([key]));
    setAnchorKey(key);
    if (key.startsWith("f:")) revealFolderInTree(key.slice(2));
  }

  function onListItemDoubleClick(e: ReactMouseEvent, open: () => void) {
    e.preventDefault();
    e.stopPropagation();
    open();
  }

  function onListPanePointerDown(e: ReactPointerEvent<HTMLDivElement>) {
    if (e.button !== 0) return;
    const t = e.target as HTMLElement;
    if (t.closest("[data-library-key]")) return;
    if (t.closest("button, a, input, select, textarea")) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const additive = e.ctrlKey || e.metaKey || e.shiftKey;
    marqueeRef.current = {
      pointerId: e.pointerId,
      x0: e.clientX,
      y0: e.clientY,
      additive,
      originKeys: additive ? new Set(selectedKeys) : new Set(),
      moved: false,
    };
  }

  function onListPanePointerMove(e: ReactPointerEvent<HTMLDivElement>) {
    const m = marqueeRef.current;
    if (!m || m.pointerId !== e.pointerId) return;
    const dist = Math.hypot(e.clientX - m.x0, e.clientY - m.y0);
    if (!m.moved && dist < MARQUEE_SLOP_PX) return;
    m.moved = true;
    e.preventDefault();
    const pane = listPaneRef.current;
    if (!pane) return;
    const clip = pane.getBoundingClientRect();
    const x1 = Math.min(Math.max(e.clientX, clip.left), clip.right);
    const y1 = Math.min(Math.max(e.clientY, clip.top), clip.bottom);
    const left = Math.min(m.x0, x1);
    const top = Math.min(m.y0, y1);
    const right = Math.max(m.x0, x1);
    const bottom = Math.max(m.y0, y1);
    setMarqueeBox({ left, top, width: right - left, height: bottom - top });
    const box = { left, top, right, bottom };
    const hit = new Set(m.originKeys);
    pane.querySelectorAll("[data-library-key]").forEach((el) => {
      const key = el.getAttribute("data-library-key");
      if (!key) return;
      if (marqueeHits(box, el.getBoundingClientRect())) hit.add(key);
    });
    setSelectedKeys(hit);
  }

  function onListPanePointerUp(e: ReactPointerEvent<HTMLDivElement>) {
    const m = marqueeRef.current;
    if (!m || m.pointerId !== e.pointerId) return;
    marqueeRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setMarqueeBox(null);
    if (!m.moved && !m.additive) {
      setSelectedKeys(new Set());
      setAnchorKey(null);
    }
  }

  listKeysRef.current = visibleListKeys();

  function selectFolder(id: string) {
    if (selectedId !== id) {
      setSelectedId(id);
      onFocusFolder?.(id);
    }
    setSelectedKeys(new Set([`f:${id}`]));
    setAnchorKey(`f:${id}`);
    setExpanded((prev) => withFolderPathExpanded(prev, folders, id));
    onContentPaneChange?.("list");
  }

  function revealFolderInTree(folderId: string) {
    const path = folderPathIds(folders, folderId);
    setExpanded((prev) => {
      const next = new Set(prev);
      for (const id of path) next.add(id);
      return next;
    });
    window.setTimeout(() => {
      const el = document.querySelector(
        `[data-sources-tree-folder="${CSS.escape(folderId)}"]`,
      );
      if (el instanceof HTMLElement) {
        el.scrollIntoView({ block: "nearest", behavior: "smooth" });
      }
    }, 0);
  }

  function visibleTreeKeys(): string[] {
    const keys: string[] = [];
    const walk = (folder: LibraryFolder) => {
      keys.push(`f:${folder.id}`);
      if (!expanded.has(folder.id)) return;
      for (const child of childrenOf.get(folder.id) || []) walk(child);
      for (const row of rowsForFolder(folder.id)) {
        const hay = `${row.title || ""} ${row.pageUrl || ""}`.toLowerCase();
        if (q && !hay.includes(q)) continue;
        keys.push(`b:${row.key}`);
      }
    };
    for (const r of roots) walk(r);
    return keys;
  }

  function onTreeClick(
    key: string,
    e: ReactMouseEvent,
    opts?: {
      folderId?: string;
      openBundle?: () => void;
    },
  ) {
    const { additive, range } = clickModifiers(e);
    if (additive || range) {
      e.preventDefault();
      e.stopPropagation();
      const next = applyTreeClickSelection(
        visibleTreeKeys(),
        selectedKeys,
        key,
        { additive, range, anchor: anchorKey },
      );
      setSelectedKeys(next.ids);
      setAnchorKey(next.anchor);
      if (opts?.folderId) {
        setSelectedId(opts.folderId);
        onFocusFolder?.(opts.folderId);
      }
      return;
    }
    if (opts?.openBundle) {
      setSelectedKeys(new Set([key]));
      setAnchorKey(key);
      if (opts.folderId && selectedId !== opts.folderId) {
        setSelectedId(opts.folderId);
        onFocusFolder?.(opts.folderId);
      }
      opts.openBundle();
      return;
    }
    if (opts?.folderId) selectFolder(opts.folderId);
  }

  function toggleFolderOpen(folderId: string) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(folderId)) next.delete(folderId);
      else next.add(folderId);
      return next;
    });
  }

  function revealReadingInTree() {
    const folderId =
      readingFolderId(
        libraryRef.current,
        liveCollect,
        activeBundleEntryId,
        activeSourceId,
      ) ||
      focusFolderId ||
      selectedId;
    if (!folderId) return;
    const path = folderPathIds(foldersRef.current, folderId);
    setExpanded((prev) => {
      const next = new Set(prev);
      for (const id of path) next.add(id);
      return next;
    });
    setSelectedId(folderId);
    onFocusFolder?.(folderId);
    const entryId = activeBundleEntryId;
    const sourceId = activeSourceId;
    const rowKey = entryId
      ? `lib-${entryId}`
      : sourceId?.startsWith("lib-")
        ? `lib-${sourceId.slice(4)}`
        : sourceId
          ? `live-${sourceId}`
          : null;
    if (!rowKey) return;
    window.setTimeout(() => {
      const el = document.querySelector(
        `[data-sources-tree-row="${CSS.escape(rowKey)}"]`,
      );
      if (el instanceof HTMLElement) {
        el.scrollIntoView({ block: "nearest", behavior: "smooth" });
      }
    }, 50);
  }

  function requestSourcesMode(mode: SourcesRightMode) {
    if (mode === "view") {
      revealReadingInTree();
    }
    onContentPaneChange?.(sourcesModeToContentPane(mode));
  }

  function handleNewFolder(parentId: string | null) {
    if (parentId && !canNestLibraryChild(folders, parentId)) {
      onToast?.("Folders nest at most two levels");
      return;
    }
    const next = createLibraryFolder(folders, {
      name: UNTITLED_LIBRARY_FOLDER_NAME,
      parentId,
      kind: "bundle",
      corpusId: parentId
        ? folders.find((f) => f.id === parentId)?.corpusId || null
        : null,
    });
    onFoldersChange(next);
    const created = next[next.length - 1];
    if (created) {
      // Stay in the parent so the new folder appears as a Drive-style card.
      if (parentId) {
        setExpanded((prev) => {
          const ids = new Set(prev);
          ids.add(parentId);
          return ids;
        });
        setSelectedKeys(new Set([`f:${created.id}`]));
        setAnchorKey(`f:${created.id}`);
      } else {
        selectFolder(created.id);
      }
      setRenameTarget({ kind: "folder", id: created.id, name: created.name });
    }
  }

  function handlePasteNote() {
    if (!selectedId) {
      onToast?.("Select a folder first");
      return;
    }
    const title = window.prompt("Note title", "Pasted note");
    if (!title?.trim()) return;
    const body = window.prompt("Paste note text");
    if (!body?.trim()) return;
    const entry = createPastedTextLibraryEntry({
      title: title.trim(),
      body: body.trim(),
      folderId: selectedId,
    });
    onLibraryChange(mergeDocsAiLibrary(library, [entry]));
    onContentPaneChange?.("list");
    onToast?.(`Added note “${entry.title}”`);
  }

  function handleRename(folder: LibraryFolder) {
    setRenameTarget({ kind: "folder", id: folder.id, name: folder.name });
  }

  function requestDeleteKeys(keys: Set<string>) {
    if (!onDeleteFolderTree || keys.size === 0) return;
    const selectedFolderIds = [...keys]
      .filter((k) => k.startsWith("f:"))
      .map((k) => k.slice(2));
    const rooted = rootSelectedFolderIds(folders, selectedFolderIds);
    const blocked: string[] = [];
    const folderIds: string[] = [];
    const willDelete: string[] = [];
    const covered = new Set<string>();
    for (const id of rooted) {
      const folder = folders.find((f) => f.id === id);
      const ids = collectDescendantFolderIds(folders, id);
      const chats = researchChats
        .filter((c) => c.chatFolderId && ids.has(c.chatFolderId))
        .map((c) => c.title.trim() || "Untitled chat");
      const name = folder?.name || "folder";
      if (folder && folderIsDesignTabRoot(folder)) {
        blocked.push(`“${name}” — delete the Design tab first`);
        continue;
      }
      if (chats.length) {
        blocked.push(
          `“${name}” — chat ${chats.map((t) => `“${t}”`).join(", ")}`,
        );
        continue;
      }
      folderIds.push(id);
      const sourceCount = library.filter(
        (e) => e.folderId && ids.has(e.folderId),
      ).length;
      willDelete.push(
        `Folder “${name}”${sourceCount ? ` (${sourceCount} source${sourceCount === 1 ? "" : "s"})` : ""}`,
      );
      for (const fid of ids) covered.add(fid);
    }

    const entryIds: string[] = [];
    for (const key of keys) {
      if (!key.startsWith("b:")) continue;
      const rowKey = key.slice(2);
      let found: TreeBundleRow | undefined;
      for (const folder of folders) {
        found = rowsForFolder(folder.id).find((r) => r.key === rowKey);
        if (found) break;
      }
      if (!found?.entryId) continue;
      const entry = libraryById.get(found.entryId);
      if (entry?.folderId && covered.has(entry.folderId)) continue;
      entryIds.push(found.entryId);
      willDelete.push(`File “${found.title || "Bundle"}”`);
    }

    if (!blocked.length && !folderIds.length && !entryIds.length) return;
    const deletable = folderIds.length + entryIds.length;
    const designBlocked = blocked.some((line) =>
      line.includes("delete the Design tab first"),
    );
    const chatBlocked = blocked.some((line) => line.includes("— chat "));
    setFolderDelete({
      title: !deletable
        ? designBlocked && !chatBlocked
          ? "Delete the Design tab first"
          : chatBlocked && !designBlocked
            ? "Delete the chat first"
            : "These folders stay"
        : blocked.length
          ? "Delete what you can?"
          : "Delete selection?",
      message: !deletable
        ? designBlocked && !chatBlocked
          ? "This folder belongs to a Design tab. Delete that tab from Contents — that also removes its Sources folder."
          : chatBlocked && !designBlocked
            ? "This folder belongs to a Research AI chat. Delete the chat first — that also removes its Sources folder and citations."
            : "Design-tab and Research AI folders stay until you delete the tab or chat."
        : blocked.length
          ? "Protected folders stay until you delete the Design tab or chat. Everything else in this selection will be removed."
          : undefined,
      blocked,
      willDelete,
      folderIds,
      entryIds: [...new Set(entryIds)],
    });
  }

  function requestDeleteFolder(folderId: string) {
    requestDeleteKeys(new Set([`f:${folderId}`]));
  }

  function requestDeleteBundleRow(rowKey: string) {
    requestDeleteKeys(new Set([`b:${rowKey}`]));
  }

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key !== "Delete") return;
      const target = e.target;
      if (target instanceof HTMLElement) {
        const tag = target.tagName;
        if (
          tag === "INPUT" ||
          tag === "TEXTAREA" ||
          tag === "SELECT" ||
          target.isContentEditable
        ) {
          return;
        }
      }
      const root = rootRef.current;
      if (!root) return;
      const node = target instanceof Node ? target : null;
      if (
        !(node && root.contains(node)) &&
        !(
          document.activeElement instanceof Node &&
          root.contains(document.activeElement)
        )
      ) {
        return;
      }
      if (!selectedKeys.size || !onDeleteFolderTree) return;
      e.preventDefault();
      requestDeleteKeys(selectedKeys);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selectedKeys, onDeleteFolderTree, folders, library, researchChats]);

  function toggleStarFolder(folderId: string) {
    onFoldersChange(toggleStarLibraryFolder(folders, folderId));
  }

  function toggleStarBundle(entryId: string) {
    onLibraryChange(
      library.map((e) =>
        e.id === entryId ? { ...e, starred: !e.starred } : e,
      ),
    );
  }

  function onResizePointerDown(e: ReactPointerEvent) {
    e.preventDefault();
    dragRef.current = { startX: e.clientX, startW: sidebarWidth };
    const onMove = (ev: PointerEvent) => {
      if (!dragRef.current) return;
      const dx = ev.clientX - dragRef.current.startX;
      const next = Math.min(480, Math.max(210, dragRef.current.startW + dx));
      setSidebarWidth(next);
    };
    const onUp = () => {
      dragRef.current = null;
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  }

  function handleRenameBundle(entryId: string, currentTitle: string) {
    setRenameTarget({
      kind: "bundle",
      id: entryId,
      name: currentTitle || "Bundle",
    });
  }

  function commitRename(nextName: string) {
    const target = renameTarget;
    setRenameTarget(null);
    if (!target) return;
    const name = nextName.trim();
    if (!name || name === target.name) return;
    if (target.kind === "folder") {
      const folder = folders.find((f) => f.id === target.id);
      onFoldersChange(renameLibraryFolder(folders, target.id, name));
      onToast?.(
        folder?.entryId
          ? "Folder renamed (still linked to dataset entry)"
          : "Folder renamed",
      );
      return;
    }
    onLibraryChange(
      library.map((e) =>
        e.id === target.id
          ? {
              ...e,
              title: name,
              bundle: { ...e.bundle, title: name },
            }
          : e,
      ),
    );
    onToast?.("Bundle renamed");
  }

  function openTreeBundle(row: TreeBundleRow) {
    if (!treeRowIsUsable(row)) return;
    const already =
      treeRowIsReading(row) && contentPaneRef.current === "read";
    if (!already) {
      setOpeningSource({
        key: row.key,
        entryId: row.entryId,
        sourceId: row.sourceId,
      });
    }
    const resolved =
      findDocsAiLibraryEntry(libraryRef.current, row.entryId) ||
      (row.sourceId?.startsWith("lib-")
        ? findDocsAiLibraryEntry(libraryRef.current, row.sourceId.slice(4))
        : undefined);
    if (resolved) {
      onOpenBundle(resolved.id);
      return;
    }
    if (row.sourceId && onOpenLiveSource) {
      onOpenLiveSource(row.sourceId);
      return;
    }
    setOpeningSource(null);
    onToast?.("Could not open this source");
  }

  function treeRowIsReading(row: TreeBundleRow): boolean {
    if (row.entryId && activeBundleEntryId === row.entryId) return true;
    if (row.sourceId && activeSourceId === row.sourceId) return true;
    if (row.entryId && activeSourceId === `lib-${row.entryId}`) return true;
    return false;
  }

  function commitLibraryDrop(
    folderId: string | null,
    e: ReactDragEvent,
  ) {
    if (!folderId) return;
    const dest = folders.find((f) => f.id === folderId);
    if (!dest) return;
    const fromRef = libraryDragPayloadRef.current;
    const entryIds = [
      ...new Set(
        fromRef?.entryIds.length
          ? fromRef.entryIds
          : parseLibraryIdList(e.dataTransfer, LIBRARY_BUNDLE_IDS_MIME),
      ),
    ].filter((id) => libraryById.has(id) && id);
    const folderIds = [
      ...new Set(
        fromRef?.folderIds.length
          ? fromRef.folderIds
          : parseLibraryIdList(e.dataTransfer, LIBRARY_FOLDER_IDS_MIME, {
              fallbackPlain: false,
            }),
      ),
    ].filter((id) => id && id !== folderId);
    if (!entryIds.length && !folderIds.length) return;

    const copyFiles = Boolean(e.altKey) && entryIds.length > 0;
    let nextFolders = folders;
    let foldersMoved = 0;
    let foldersSkipped = 0;
    if (folderIds.length) {
      const result = moveLibraryFolders(folders, folderIds, folderId);
      nextFolders = result.folders;
      foldersMoved = result.moved;
      foldersSkipped = result.skipped;
    }

    let nextLib = library;
    let filesCopied = 0;
    let filesMoved = 0;
    let filesSkipped = 0;
    if (entryIds.length) {
      if (copyFiles) {
        const result = copyLibraryEntriesToFolder(library, entryIds, folderId);
        nextLib = result.library;
        filesCopied = result.copied;
        filesSkipped = result.skipped;
      } else {
        const result = moveLibraryEntriesToFolder(library, entryIds, folderId);
        nextLib = result.library;
        filesMoved = result.moved;
        filesSkipped = result.skipped;
      }
    }

    if (foldersMoved) onFoldersChange(nextFolders);
    if (filesCopied || filesMoved) onLibraryChange(nextLib);

    const moved = foldersMoved + filesMoved;
    if (moved || filesCopied) {
      setExpanded((prev) => {
        const next = new Set(prev);
        next.add(folderId);
        return next;
      });
      setSelectedKeys((prev) => {
        const next = new Set(prev);
        for (const id of entryIds) {
          next.delete(`b:lib-${id}`);
          next.delete(`b:${id}`);
        }
        for (const id of folderIds) next.delete(`f:${id}`);
        return next;
      });
    }

    if (filesCopied && !moved) {
      onToast?.(
        filesCopied === 1
          ? `Copied to ${dest.name}`
          : `Copied ${filesCopied} sources to ${dest.name}`,
      );
      return;
    }
    if (moved) {
      const n = moved + filesCopied;
      onToast?.(
        n === 1
          ? `Moved to ${dest.name}`
          : `Moved ${n} item${n === 1 ? "" : "s"} to ${dest.name}`,
      );
      return;
    }
    if (foldersSkipped || filesSkipped) {
      onToast?.("Already in this folder");
    }
  }

  function acceptsLibraryDrop(e: ReactDragEvent) {
    if (libraryDragActiveRef.current) return true;
    const types = Array.from(e.dataTransfer.types);
    return (
      types.includes(LIBRARY_BUNDLE_IDS_MIME) ||
      types.includes(LIBRARY_FOLDER_IDS_MIME)
    );
  }

  function onFolderDragOver(e: ReactDragEvent, folderId: string) {
    if (acceptsLibraryDrop(e)) {
      e.preventDefault();
      e.stopPropagation();
      e.dataTransfer.dropEffect = e.altKey ? "copy" : "move";
      setDropOverFolderId(folderId);
      return;
    }
    if (!hasOsFiles(e)) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = "copy";
    setDropOverFolderId(folderId);
  }

  function onFolderDragLeave(e: ReactDragEvent, folderId: string) {
    const next = e.relatedTarget;
    if (next instanceof Node && e.currentTarget.contains(next)) return;
    setDropOverFolderId((cur) => (cur === folderId ? null : cur));
  }

  function onFolderDrop(e: ReactDragEvent, folderId: string | null) {
    setDropOverFolderId(null);
    if (hasOsFiles(e) && e.dataTransfer.files.length && !libraryDragActiveRef.current) {
      e.preventDefault();
      e.stopPropagation();
      setFileDropOver(false);
      const dest = folderId || selectedId;
      if (!dest) {
        onToast?.("Choose a folder first");
        return;
      }
      onDropFilesIntoFolder?.(dest, Array.from(e.dataTransfer.files));
      return;
    }
    if (!acceptsLibraryDrop(e) && !libraryDragPayloadRef.current) return;
    e.preventDefault();
    e.stopPropagation();
    bundleDropConsumedRef.current = true;
    commitLibraryDrop(folderId, e);
  }

  function folderDropProps(folderId: string) {
    return {
      onDragOver: (e: ReactDragEvent) => onFolderDragOver(e, folderId),
      onDragLeave: (e: ReactDragEvent) => onFolderDragLeave(e, folderId),
      onDrop: (e: ReactDragEvent) => onFolderDrop(e, folderId),
    };
  }

  function entryIdForRowKey(rowKey: string): string | null {
    if (rowKey.startsWith("lib-")) {
      const id = rowKey.slice(4);
      return libraryById.has(id) ? id : null;
    }
    if (focusLiveRows) {
      const hit = focusLiveRows.find((r) => r.key === rowKey);
      if (hit?.entryId) return hit.entryId;
    }
    for (const rows of libRowsByFolder.values()) {
      const hit = rows.find((r) => r.key === rowKey);
      if (hit?.entryId) return hit.entryId;
    }
    return null;
  }

  function selectionPayload(start: {
    entryId?: string | null;
    folderId?: string | null;
  }): { entryIds: string[]; folderIds: string[] } {
    const selectedFolders: string[] = [];
    const selectedEntries: string[] = [];
    for (const key of selectedKeys) {
      if (key.startsWith("f:")) selectedFolders.push(key.slice(2));
      else if (key.startsWith("b:")) {
        const id = entryIdForRowKey(key.slice(2));
        if (id) selectedEntries.push(id);
      }
    }
    const startFolder = start.folderId || null;
    const startEntry = start.entryId || null;
    const startInSelection =
      (startFolder && selectedFolders.includes(startFolder)) ||
      (startEntry && selectedEntries.includes(startEntry));
    if (startInSelection) {
      return {
        folderIds: [...new Set(selectedFolders)],
        entryIds: [...new Set(selectedEntries)],
      };
    }
    return {
      folderIds: startFolder ? [startFolder] : [],
      entryIds: startEntry ? [startEntry] : [],
    };
  }

  function onLibraryDragStart(
    e: ReactDragEvent,
    start: { entryId?: string | null; folderId?: string | null },
  ) {
    const t = e.target as HTMLElement;
    if (t.closest("[data-no-library-drag]")) {
      e.preventDefault();
      return;
    }
    const { entryIds, folderIds } = selectionPayload(start);
    if (!entryIds.length && !folderIds.length) {
      e.preventDefault();
      return;
    }
    bundleDropConsumedRef.current = false;
    bundleDragOriginRef.current = { x: e.clientX, y: e.clientY };
    libraryDragActiveRef.current = true;
    libraryDragPayloadRef.current = { entryIds, folderIds };
    if (entryIds.length) {
      e.dataTransfer.setData(LIBRARY_BUNDLE_IDS_MIME, entryIds.join(","));
    }
    if (folderIds.length) {
      e.dataTransfer.setData(LIBRARY_FOLDER_IDS_MIME, folderIds.join(","));
    }
    e.dataTransfer.setData(
      "text/plain",
      entryIds.length ? entryIds.join(",") : folderIds.join(","),
    );
    e.dataTransfer.effectAllowed = "copyMove";
  }

  function onLibraryDragEnd(
    e: ReactDragEvent,
    opts?: { selectKey?: string; openRow?: TreeBundleRow },
  ) {
    libraryDragActiveRef.current = false;
    libraryDragPayloadRef.current = null;
    setDropOverFolderId(null);
    const origin = bundleDragOriginRef.current;
    bundleDragOriginRef.current = null;
    const consumed = bundleDropConsumedRef.current;
    bundleDropConsumedRef.current = false;
    if (consumed) return;
    if (dragDistancePx(e, origin) > DRAG_CLICK_SLOP_PX) return;
    if (opts?.openRow) {
      openTreeBundle(opts.openRow);
      return;
    }
    if (opts?.selectKey) {
      setSelectedKeys(new Set([opts.selectKey]));
      setAnchorKey(opts.selectKey);
    }
  }

  function renderFolderRow(folder: LibraryFolder, depth: number) {
    const kids = childrenOf.get(folder.id) || [];
    const hasKids = kids.length > 0;
    const isOpen = expanded.has(folder.id);
    const count = countForFolder(folder.id, hasKids);
    const folderKey = `f:${folder.id}`;
    const selected = selectedKeys.has(folderKey);
    const active = selectedId === folder.id;
    // While a Bundle is open, only that Bundle row is accented — not the folder.
    const readingBundle = Boolean(activeBundleEntryId || activeSourceId);
    const showBundles = isOpen;
    const folderBundles = showBundles ? rowsForFolder(folder.id) : EMPTY_TREE_ROWS;
    return (
      <div key={folder.id} className="min-w-0">
        <div
          data-sources-tree-folder={folder.id}
          {...folderDropProps(folder.id)}
          className={`flex w-full min-w-0 overflow-hidden items-center gap-1 rounded py-1.5 pr-1.5 text-[13px] ${
            dropOverFolderId === folder.id
              ? "bg-[var(--accent-soft)] ring-1 ring-[var(--accent)] text-zinc-900"
              : selectedKeys.size > 0
              ? selected
                ? "bg-zinc-100 text-zinc-900"
                : "text-zinc-800 hover:bg-zinc-50"
              : active && !readingBundle
                ? "bg-zinc-100 text-zinc-900"
                : "text-zinc-800 hover:bg-zinc-50"
          }`}
          style={{ paddingLeft: 6 + depth * 12 }}
        >
          {hasKids || count > 0 ? (
            <button
              type="button"
              data-no-library-drag
              title={isOpen ? "Collapse folder" : "Expand folder"}
              aria-expanded={isOpen}
              onPointerDown={(e) => {
                e.stopPropagation();
              }}
              onClick={(e) => {
                e.stopPropagation();
                toggleFolderOpen(folder.id);
              }}
              className="relative z-10 inline-flex size-6 shrink-0 items-center justify-center rounded text-zinc-700 hover:bg-zinc-200/70"
            >
              <ChevronRight
                className={`size-4 transition-transform ${
                  isOpen ? "rotate-90" : ""
                }`}
                strokeWidth={2}
              />
            </button>
          ) : (
            <span className="size-6 shrink-0" />
          )}
          <button
            type="button"
            onMouseDown={(e) => {
              if (e.shiftKey) e.preventDefault();
            }}
            onClick={(e) =>
              onTreeClick(folderKey, e, { folderId: folder.id })
            }
            className="flex min-w-0 flex-1 items-center gap-1 text-left"
          >
            <SolidFolder className="size-4 shrink-0 text-zinc-600" />
            <span className="min-w-0 flex-1 truncate font-medium">
              {folder.name}
            </span>
          </button>
          <TreeRowActions
            canRename
            onRename={() => handleRename(folder)}
            canDelete={
              Boolean(onDeleteFolderTree) && !folderIsDesignTabRoot(folder)
            }
            onDelete={() => requestDeleteFolder(folder.id)}
            starred={Boolean(folder.starred)}
            canStar
            onStar={() => toggleStarFolder(folder.id)}
          />
        </div>
        {hasKids && isOpen
          ? kids.map((c) => renderFolderRow(c, depth + 1))
          : null}
        {showBundles
          ? folderBundles
              .filter(
                (e) =>
                  !q ||
                  (e.title || "").toLowerCase().includes(q) ||
                  (e.pageUrl || "").toLowerCase().includes(q),
              )
              .map((e) => {
                // One row only: exact session source, else library entry
                // (never both entryId OR sourceId — that double-lit twins).
                const bKey = `b:${e.key}`;
                const rowSelected = selectedKeys.has(bKey);
                const reading = treeRowIsReading(e);
                const pending =
                  e.status === "pending" || openingSource?.key === e.key;
                return (
                  <div
                    key={e.key}
                    draggable={Boolean(e.entryId)}
                    onDragStart={(ev) =>
                      onLibraryDragStart(ev, { entryId: e.entryId })
                    }
                    onDragEnd={(ev) =>
                      onLibraryDragEnd(ev, { openRow: e })
                    }
                    data-sources-tree-row={e.key}
                    className={`group/bun flex w-full min-w-0 overflow-hidden items-center gap-0.5 rounded py-1 pr-1.5 text-[13px] ${
                      selectedKeys.size > 0
                        ? rowSelected
                          ? "bg-zinc-100 text-zinc-900"
                          : pending
                            ? "text-zinc-600"
                            : "text-zinc-700 hover:bg-zinc-50"
                        : reading
                          ? "bg-zinc-100 text-zinc-900"
                          : pending
                            ? "text-zinc-600"
                            : "text-zinc-700 hover:bg-zinc-50"
                    }`}
                    style={{ paddingLeft: 6 + (depth + 1) * 12 }}
                  >
                    <span className="size-6 shrink-0" aria-hidden />
                    <button
                      type="button"
                      onMouseDown={(ev) => {
                        if (ev.shiftKey) ev.preventDefault();
                      }}
                      onClick={(ev) =>
                        onTreeClick(bKey, ev, {
                          folderId: folder.id,
                          openBundle: () => openTreeBundle(e),
                        })
                      }
                      className="flex min-w-0 flex-1 items-center gap-1.5 py-0.5 text-left"
                      title="Open Bundle"
                    >
                      <BundleRowIcon
                        kind={rowMediaKind(e)}
                        className={`size-4 shrink-0 ${
                          pending ? "animate-pulse" : ""
                        }`}
                      />
                      {openingSource?.key === e.key ? (
                        <Loader2
                          className="size-3.5 shrink-0 animate-spin text-zinc-500"
                          strokeWidth={2}
                        />
                      ) : null}
                      <span className="min-w-0 flex-1 truncate font-medium">
                        {highlightText(e.title || "Bundle", findQuery)}
                      </span>
                    </button>
                    <TreeRowActions
                      open={{
                        enabled: Boolean(e.pageUrl),
                        onClick: () => {
                          if (e.pageUrl)
                            window.open(
                              e.pageUrl,
                              "_blank",
                              "noopener,noreferrer",
                            );
                        },
                      }}
                      canRename={Boolean(e.entryId)}
                      onRename={() => {
                        if (e.entryId) handleRenameBundle(e.entryId, e.title);
                      }}
                      canDelete={Boolean(onDeleteFolderTree && e.entryId)}
                      onDelete={() => requestDeleteBundleRow(e.key)}
                      starred={Boolean(
                        e.entryId && libraryById.get(e.entryId)?.starred,
                      )}
                      canStar={Boolean(e.entryId)}
                      onStar={() => {
                        if (e.entryId) toggleStarBundle(e.entryId);
                      }}
                    />
                  </div>
                );
              })
          : null}
      </div>
    );
  }

  const iconBtn =
    "inline-flex h-8 shrink-0 items-center gap-1 rounded-md px-2 text-[11px] font-semibold text-zinc-700 hover:bg-zinc-100 hover:text-zinc-950";
  const iconBtnOn =
    "inline-flex h-8 shrink-0 items-center gap-1 rounded-md bg-zinc-100 px-2 text-[11px] font-semibold text-zinc-900";

  const typeLabel =
    typeFilter === "all"
      ? "Type"
      : typeFilter === "folders"
        ? "Folders"
        : typeFilter === "bundles"
          ? "Files"
          : "Starred";
  const modifiedLabel =
    modifiedFilter === "any"
      ? "Modified"
      : modifiedFilter === "today"
        ? "Today"
        : modifiedFilter === "7d"
          ? "Last 7 days"
          : "Last 30 days";

  let canDeleteSelection = false;
  if (onDeleteFolderTree && selectedKeys.size) {
    for (const key of selectedKeys) {
      if (key.startsWith("b:")) {
        canDeleteSelection = true;
        break;
      }
      if (!key.startsWith("f:")) continue;
      const folder = folders.find((f) => f.id === key.slice(2));
      if (folder && !folderIsDesignTabRoot(folder)) {
        canDeleteSelection = true;
        break;
      }
    }
  }

  return (
    <div ref={rootRef} className="flex h-full min-h-0 flex-col bg-white">
      <div className="flex min-h-0 min-w-0 flex-1 overflow-hidden">
        {sidebarCollapsed ? (
          <div className="flex w-11 shrink-0 flex-col items-center gap-1 border-l-2 border-zinc-900/40 border-r border-zinc-200 bg-zinc-50 py-2">
            <button
              type="button"
              title="Show folders"
              onClick={() => setSidebarCollapsed(false)}
              className="inline-flex h-8 w-8 items-center justify-center rounded-md text-zinc-700 hover:bg-zinc-100 hover:text-zinc-950"
            >
              <PanelLeft className="size-4" strokeWidth={2} />
            </button>
          </div>
        ) : (
          <aside
            className="flex min-w-0 shrink-0 flex-col overflow-hidden border-l-2 border-zinc-900/40 bg-zinc-50"
            style={{ width: sidebarWidth }}
          >
            {/* Folders ribbon — New, search, collapse */}
            <div className="flex h-11 w-full min-w-0 shrink-0 items-center gap-1 overflow-hidden border-b border-zinc-200 px-1.5">
              <div className="relative" ref={addRef}>
                <button
                  type="button"
                  title="New"
                  onClick={() => setAddOpen((v) => !v)}
                  className={addOpen ? iconBtnOn : iconBtn}
                >
                  <Plus className="size-4" strokeWidth={2.25} />
                  New
                </button>
                {addOpen ? (
                  <div className="absolute top-full left-0 z-40 mt-0.5 min-w-[10rem] overflow-hidden rounded-md border border-zinc-200 bg-white py-1 shadow-lg">
                    <button
                      type="button"
                      className="block w-full px-2.5 py-1.5 text-left text-[12px] font-semibold text-zinc-700 hover:bg-zinc-50"
                      onClick={() => {
                        setAddOpen(false);
                        handleNewFolder(selectedId);
                      }}
                    >
                      Folder
                    </button>
                    <button
                      type="button"
                      className="block w-full px-2.5 py-1.5 text-left text-[12px] font-semibold text-zinc-700 hover:bg-zinc-50"
                      onClick={() => {
                        setAddOpen(false);
                        handleNewFolder(null);
                      }}
                    >
                      Root folder
                    </button>
                    <button
                      type="button"
                      className="block w-full px-2.5 py-1.5 text-left text-[12px] font-semibold text-zinc-700 hover:bg-zinc-50"
                      onClick={() => {
                        setAddOpen(false);
                        handlePasteNote();
                      }}
                    >
                      Paste note
                    </button>
                  </div>
                ) : null}
              </div>
              <label
                data-bundles-find
                className="flex h-8 min-w-0 flex-1 items-center gap-1.5 rounded-md border border-zinc-200 bg-white px-2"
              >
                <Search
                  className="size-4 shrink-0 text-zinc-400"
                  strokeWidth={1.75}
                />
                <input
                  ref={findInputRef}
                  value={findQuery}
                  onChange={(e) => setFindQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") {
                      setFindQuery("");
                      e.currentTarget.blur();
                    }
                  }}
                  placeholder="Search"
                  aria-label="Search folders and sources"
                  className="min-w-0 flex-1 border-0 bg-transparent py-0.5 text-[13px] outline-none"
                />
              </label>
              {canDeleteSelection ? (
                <button
                  type="button"
                  title="Delete selection"
                  onClick={() => requestDeleteKeys(selectedKeys)}
                  className={iconBtn}
                >
                  <Trash2 className="size-4" strokeWidth={2} />
                </button>
              ) : null}
              <button
                type="button"
                title="Collapse folders"
                onClick={() => setSidebarCollapsed(true)}
                className={iconBtn}
              >
                <PanelLeftClose className="size-4" strokeWidth={2} />
              </button>
            </div>
            <div className="min-h-0 min-w-0 w-full flex-1 overflow-x-hidden overflow-y-auto p-1 select-none [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {roots.length === 0 ? (
                <p className="px-2 py-3 text-[11px] text-zinc-500">
                  No folders yet. Add a folder or use Dataset AI → Open
                  Sources.
                </p>
              ) : (
                roots.map((r) => renderFolderRow(r, 0))
              )}
            </div>
          </aside>
        )}
        {!sidebarCollapsed ? (
          <div className="flex w-1.5 shrink-0 flex-col border-l border-zinc-200">
            <div className="h-11 shrink-0 border-b border-zinc-200 bg-white" />
            <div
              role="separator"
              aria-orientation="vertical"
              onPointerDown={onResizePointerDown}
              className="min-h-0 flex-1 cursor-col-resize hover:bg-zinc-100"
              title="Drag to resize"
            />
          </div>
        ) : null}

        <main className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          {contentPane === "read" && selected ? (
            <div className="relative min-h-0 flex-1 overflow-hidden">
              {huntPane}
              {contentPane === "read" && openingSource ? (
                <div className="pointer-events-none absolute inset-x-0 top-11 bottom-0 z-20 flex items-center justify-center bg-white/80">
                  <div className="flex items-center gap-2 rounded-full border border-zinc-200 bg-white px-3 py-1.5 text-[12px] font-medium text-zinc-700 shadow-sm">
                    <Loader2
                      className="size-4 animate-spin text-zinc-500"
                      strokeWidth={2}
                    />
                    Opening…
                  </div>
                </div>
              ) : null}
            </div>
          ) : (
            <div className="flex min-h-0 w-full flex-1 flex-col overflow-hidden">
              {!selected ? (
                <>
                  <div className="flex h-11 w-full shrink-0 items-center gap-1.5 border-b border-zinc-200 bg-white px-2">
                    <SourcesModeToggle
                      value={contentPaneToSourcesMode(contentPane)}
                      onChange={requestSourcesMode}
                    />
                  </div>
                  <p className="px-2 py-6 text-center text-[11px] text-zinc-500">
                    Choose A Folder, Or Add Sources From Research.
                  </p>
                </>
              ) : (
                <div
                  className={`flex min-h-0 w-full flex-1 flex-col overflow-hidden ${
                    fileDropOver ? "bg-[var(--accent-soft)]/50" : ""
                  }`}
                  onDragOver={(e) => {
                    if (acceptsLibraryDrop(e) || !hasOsFiles(e)) return;
                    e.preventDefault();
                    e.dataTransfer.dropEffect = "copy";
                    setFileDropOver(true);
                  }}
                  onDragLeave={(e) => {
                    const next = e.relatedTarget;
                    if (
                      next instanceof Node &&
                      e.currentTarget.contains(next)
                    ) {
                      return;
                    }
                    setFileDropOver(false);
                  }}
                  onDrop={(e) => {
                    if (hasOsFiles(e) && e.dataTransfer.files.length) {
                      onFolderDrop(e, selectedId);
                    }
                  }}
                >
                  <div className="flex h-11 w-full shrink-0 items-center gap-1.5 border-b border-zinc-200 bg-white px-2">
                      <SourcesModeToggle
                        value={contentPaneToSourcesMode(contentPane)}
                        onChange={requestSourcesMode}
                      />
                      <button
                        type="button"
                        title="Add a subfolder in this folder"
                        onClick={() => handleNewFolder(selectedId)}
                        className={iconBtn}
                      >
                        <Folder className="size-4" strokeWidth={2} />
                        Add Folder
                      </button>
                      <button
                        type="button"
                        title="Upload into this folder"
                        onClick={() => {
                          if (!selectedId) {
                            onToast?.("Choose a folder first");
                            return;
                          }
                          onRequestFolderUpload?.();
                        }}
                        className={iconBtn}
                      >
                        <FileUp className="size-4" strokeWidth={2} />
                        Upload
                      </button>
                      <div className="relative shrink-0" ref={typeRef}>
                        <button
                          type="button"
                          onClick={() => {
                            setTypeOpen((v) => !v);
                            setModifiedOpen(false);
                          }}
                          className={`inline-flex h-7 items-center gap-0.5 rounded-full border px-2.5 text-[11px] font-semibold ${
                            typeFilter === "all"
                              ? "border-zinc-200 text-zinc-600 hover:bg-zinc-50"
                              : "border-zinc-900 bg-zinc-100 text-zinc-900"
                          }`}
                        >
                          {typeLabel}
                          <ChevronDown className="size-3 opacity-60" strokeWidth={2} />
                        </button>
                        {typeOpen ? (
                          <div className="absolute top-full right-0 z-30 mt-1 min-w-[8rem] overflow-hidden rounded-lg border border-zinc-200 bg-white py-1 shadow-lg">
                            {(
                              [
                                ["all", "All"],
                                ["folders", "Folders"],
                                ["bundles", "Files"],
                                ["starred", "Starred"],
                              ] as const
                            ).map(([id, label]) => (
                              <button
                                key={id}
                                type="button"
                                className="block w-full px-3 py-1.5 text-left text-[11px] font-medium text-zinc-700 hover:bg-zinc-50"
                                onClick={() => {
                                  setTypeFilter(id);
                                  setTypeOpen(false);
                                }}
                              >
                                {label}
                              </button>
                            ))}
                          </div>
                        ) : null}
                      </div>
                      <div className="relative shrink-0" ref={modifiedRef}>
                        <button
                          type="button"
                          onClick={() => {
                            setModifiedOpen((v) => !v);
                            setTypeOpen(false);
                          }}
                          className={`inline-flex h-7 items-center gap-0.5 rounded-full border px-2.5 text-[11px] font-semibold ${
                            modifiedFilter === "any"
                              ? "border-zinc-200 text-zinc-600 hover:bg-zinc-50"
                              : "border-zinc-900 bg-zinc-100 text-zinc-900"
                          }`}
                        >
                          {modifiedLabel}
                          <ChevronDown className="size-3 opacity-60" strokeWidth={2} />
                        </button>
                        {modifiedOpen ? (
                          <div className="absolute top-full right-0 z-30 mt-1 min-w-[9rem] overflow-hidden rounded-lg border border-zinc-200 bg-white py-1 shadow-lg">
                            {(
                              [
                                ["any", "Any time"],
                                ["today", "Today"],
                                ["7d", "Last 7 days"],
                                ["30d", "Last 30 days"],
                              ] as const
                            ).map(([id, label]) => (
                              <button
                                key={id}
                                type="button"
                                className="block w-full px-3 py-1.5 text-left text-[11px] font-medium text-zinc-700 hover:bg-zinc-50"
                                onClick={() => {
                                  setModifiedFilter(id);
                                  setModifiedOpen(false);
                                }}
                              >
                                {label}
                              </button>
                            ))}
                          </div>
                        ) : null}
                      </div>
                      <div className="min-w-0 flex-1" />
                      <div className="inline-flex shrink-0 items-center rounded-md border border-zinc-200 p-0.5">
                        <button
                          type="button"
                          title="List view"
                          onClick={() => setFolderView("list")}
                          className={`inline-flex size-7 items-center justify-center rounded ${
                            folderView === "list"
                              ? "bg-zinc-100 text-zinc-900"
                              : "text-zinc-500 hover:text-zinc-800"
                          }`}
                        >
                          <List className="size-4" strokeWidth={2} />
                        </button>
                        <button
                          type="button"
                          title="Grid view"
                          onClick={() => setFolderView("grid")}
                          className={`inline-flex size-7 items-center justify-center rounded ${
                            folderView === "grid"
                              ? "bg-zinc-100 text-zinc-900"
                              : "text-zinc-500 hover:text-zinc-800"
                          }`}
                        >
                          <LayoutGrid className="size-4" strokeWidth={2} />
                        </button>
                      </div>
                  </div>

                  <div
                    ref={listPaneRef}
                    className="relative min-h-0 w-full flex-1 overflow-y-auto px-3 pt-4 pb-3 select-none [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
                    onPointerDown={onListPanePointerDown}
                    onPointerMove={onListPanePointerMove}
                    onPointerUp={onListPanePointerUp}
                    onPointerCancel={onListPanePointerUp}
                  >
                    {displayFolders.length === 0 &&
                    displayBundles.length === 0 ? (
                      <div className="flex flex-col items-center px-2 py-10 text-center text-[11px] text-zinc-500">
                        <SolidFolder className="mb-3 size-14 text-zinc-300" />
                        <p className="max-w-sm text-[12px] font-medium text-zinc-600">
                          {childFolders.length === 0 &&
                          selectedBundles.length === 0
                            ? "This Folder Is Empty"
                            : "Nothing Matches These Filters."}
                        </p>
                        {childFolders.length === 0 &&
                        selectedBundles.length === 0 ? (
                          <p className="mt-1 max-w-sm">
                            Drop A PDF, Spreadsheet, Or Image Here, Or Use
                            Upload.
                          </p>
                        ) : null}
                        {childFolders.length === 0 &&
                        selectedBundles.length === 0 &&
                        onOpenResearchAi ? (
                          <button
                            type="button"
                            onClick={() =>
                              onOpenResearchAi?.(
                                selectedId || focusFolderId || undefined,
                              )
                            }
                            className="mt-3 inline-flex items-center gap-1 text-[11px] font-semibold text-zinc-900 hover:underline"
                          >
                            Research
                          </button>
                        ) : null}
                      </div>
                    ) : folderView === "grid" ? (
                      <ul className="grid grid-cols-[repeat(auto-fill,minmax(14.5rem,1fr))] gap-2">
                        {displayFolders.map((c) => (
                          <li
                            key={c.id}
                            data-library-key={`f:${c.id}`}
                            draggable={!folderIsDesignTabRoot(c)}
                            onDragStart={(ev) =>
                              onLibraryDragStart(ev, { folderId: c.id })
                            }
                            onDragEnd={(ev) =>
                              onLibraryDragEnd(ev, { selectKey: `f:${c.id}` })
                            }
                            className={`group flex rounded-lg border ${libraryCardClass(
                              selectedKeys.has(`f:${c.id}`),
                              dropOverFolderId === c.id,
                            )}`}
                            {...folderDropProps(c.id)}
                          >
                            <div
                              role="button"
                              tabIndex={0}
                              draggable={false}
                              onMouseDown={(e) => {
                                if (e.shiftKey) e.preventDefault();
                              }}
                              onClick={(e) => onListItemClick(`f:${c.id}`, e)}
                              onDoubleClick={(e) =>
                                onListItemDoubleClick(e, () =>
                                  selectFolder(c.id),
                                )
                              }
                              onKeyDown={(e) => {
                                if (e.key === "Enter" || e.key === " ") {
                                  e.preventDefault();
                                  setSelectedKeys(new Set([`f:${c.id}`]));
                                  setAnchorKey(`f:${c.id}`);
                                }
                              }}
                              className="flex min-h-[3.25rem] w-full cursor-pointer items-center gap-3 px-3 py-2 text-left"
                            >
                              <SolidFolder className="size-8 shrink-0 text-zinc-500" />
                              <span className="min-w-0 flex-1 text-[12px] font-semibold leading-snug text-zinc-800 line-clamp-2">
                                {highlightText(c.name, findQuery)}
                              </span>
                            </div>
                          </li>
                        ))}
                        {displayBundles.map((e) => {
                          const lib = e.entryId
                            ? libraryById.get(e.entryId)
                            : undefined;
                          return (
                            <li
                              key={e.key}
                              data-library-key={`b:${e.key}`}
                              draggable={Boolean(e.entryId)}
                              onDragStart={(ev) =>
                                onLibraryDragStart(ev, { entryId: e.entryId })
                              }
                              onDragEnd={(ev) =>
                                onLibraryDragEnd(ev, { selectKey: `b:${e.key}` })
                              }
                              className={`group flex rounded-lg border ${libraryCardClass(
                                selectedKeys.has(`b:${e.key}`),
                              )}`}
                            >
                              <div
                                role="button"
                                tabIndex={0}
                                draggable={false}
                                onMouseDown={(ev) => {
                                  if (ev.shiftKey) ev.preventDefault();
                                }}
                                onClick={(ev) =>
                                  onListItemClick(`b:${e.key}`, ev)
                                }
                                onDoubleClick={(ev) =>
                                  onListItemDoubleClick(ev, () =>
                                    openTreeBundle(e),
                                  )
                                }
                                onKeyDown={(ev) => {
                                  if (ev.key === "Enter" || ev.key === " ") {
                                    ev.preventDefault();
                                    setSelectedKeys(new Set([`b:${e.key}`]));
                                    setAnchorKey(`b:${e.key}`);
                                  }
                                }}
                                className="flex min-h-[3.25rem] w-full cursor-pointer items-center gap-3 px-3 py-2 text-left"
                              >
                                <BundleRowIcon
                                  kind={rowMediaKind(e, lib)}
                                  className="size-8 shrink-0"
                                />
                                <span className="min-w-0 flex-1 text-[12px] font-semibold leading-snug text-zinc-800 line-clamp-2">
                                  {highlightText(e.title || "Bundle", findQuery)}
                                </span>
                              </div>
                            </li>
                          );
                        })}
                      </ul>
                    ) : (
                      <div className="w-full overflow-hidden rounded-lg border border-zinc-200">
                        <div className="grid grid-cols-[minmax(0,1fr)_5rem_minmax(0,1fr)] gap-2 border-b border-zinc-200 bg-zinc-50/80 px-3 py-1.5 text-[9px] font-semibold tracking-wide text-zinc-500 uppercase">
                          <span>Name</span>
                          <span>Type</span>
                          <span>Details</span>
                        </div>
                        <ul>
                          {displayFolders.map((c) => {
                            const kids = childrenOf.get(c.id)?.length || 0;
                            const bun = bundleCount(library, c.id);
                            const detail =
                              kids > 0
                                ? `${kids} folder${kids === 1 ? "" : "s"}${
                                    bun
                                      ? ` · ${bun} Bundle${bun === 1 ? "" : "s"}`
                                      : ""
                                  }`
                                : `${bun} Bundle${bun === 1 ? "" : "s"}`;
                            return (
                              <li
                                key={c.id}
                                data-library-key={`f:${c.id}`}
                                draggable={!folderIsDesignTabRoot(c)}
                                onDragStart={(ev) =>
                                  onLibraryDragStart(ev, { folderId: c.id })
                                }
                                onDragEnd={(ev) =>
                                  onLibraryDragEnd(ev, { selectKey: `f:${c.id}` })
                                }
                                className={`group grid grid-cols-[minmax(0,1fr)_5rem_minmax(0,1fr)] gap-2 border-b border-zinc-100 hover:bg-zinc-50 ${
                                  dropOverFolderId === c.id
                                    ? "bg-[var(--accent-soft)] ring-1 ring-inset ring-[var(--accent)]"
                                    : selectedKeys.has(`f:${c.id}`)
                                      ? "bg-zinc-50 ring-1 ring-inset ring-[var(--accent)]"
                                      : ""
                                }`}
                                {...folderDropProps(c.id)}
                              >
                                <div
                                  role="button"
                                  tabIndex={0}
                                  draggable={false}
                                  onMouseDown={(e) => {
                                    if (e.shiftKey) e.preventDefault();
                                  }}
                                  onClick={(e) =>
                                    onListItemClick(`f:${c.id}`, e)
                                  }
                                  onDoubleClick={(e) =>
                                    onListItemDoubleClick(e, () =>
                                      selectFolder(c.id),
                                    )
                                  }
                                  className="col-span-3 grid cursor-pointer grid-cols-subgrid px-3 py-1.5 text-left"
                                >
                                  <span className="flex min-w-0 items-center gap-2">
                                    <SolidFolder className="size-3.5 shrink-0 text-zinc-600" />
                                    <span className="truncate text-[11px] font-medium text-zinc-800">
                                      {highlightText(c.name, findQuery)}
                                    </span>
                                  </span>
                                  <span className="self-center text-[10px] text-zinc-500">
                                    Folder
                                  </span>
                                  <span className="self-center truncate text-[10px] text-zinc-500">
                                    {detail}
                                  </span>
                                </div>
                              </li>
                            );
                          })}
                          {displayBundles.map((e) => {
                            const lib = e.entryId
                              ? libraryById.get(e.entryId)
                              : undefined;
                            const when = lib?.createdAt
                              ? new Date(lib.createdAt).toLocaleDateString()
                              : "—";
                            return (
                              <li
                                key={e.key}
                                data-library-key={`b:${e.key}`}
                                draggable={Boolean(e.entryId)}
                                onDragStart={(ev) =>
                                  onLibraryDragStart(ev, { entryId: e.entryId })
                                }
                                onDragEnd={(ev) =>
                                  onLibraryDragEnd(ev, { selectKey: `b:${e.key}` })
                                }
                                className={`group grid cursor-pointer grid-cols-[minmax(0,1fr)_5rem_minmax(0,1fr)] gap-2 border-b border-zinc-100 hover:bg-zinc-50 ${
                                  selectedKeys.has(`b:${e.key}`)
                                    ? "bg-zinc-50 ring-1 ring-inset ring-[var(--accent)]"
                                    : ""
                                }`}
                              >
                                <div
                                  role="button"
                                  tabIndex={0}
                                  draggable={false}
                                  onMouseDown={(ev) => {
                                    if (ev.shiftKey) ev.preventDefault();
                                  }}
                                  onClick={(ev) =>
                                    onListItemClick(`b:${e.key}`, ev)
                                  }
                                  onDoubleClick={(ev) =>
                                    onListItemDoubleClick(ev, () =>
                                      openTreeBundle(e),
                                    )
                                  }
                                  className="col-span-3 grid grid-cols-subgrid px-3 py-1.5 text-left"
                                >
                                  <span className="flex min-w-0 items-center gap-2">
                                    <BundleRowIcon
                                      kind={rowMediaKind(e, lib)}
                                      className="size-3.5 shrink-0"
                                    />
                                    <span className="truncate text-[11px] font-medium text-zinc-800">
                                      {highlightText(
                                        e.title || "Bundle",
                                        findQuery,
                                      )}
                                    </span>
                                  </span>
                                  <span className="self-center text-[10px] text-zinc-500">
                                    {rowTypeLabel(rowMediaKind(e, lib))}
                                  </span>
                                  <span
                                    className="self-center truncate text-[10px] text-zinc-500"
                                    title={e.pageUrl || when}
                                  >
                                    {e.pageUrl || when}
                                  </span>
                                </div>
                              </li>
                            );
                          })}
                        </ul>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </main>
      </div>
      <RenameLayerDialog
        open={Boolean(renameTarget)}
        heading={
          renameTarget?.kind === "bundle" ? "Rename Bundle" : "Rename folder"
        }
        initialTitle={renameTarget?.name || ""}
        onConfirm={commitRename}
        onCancel={() => setRenameTarget(null)}
      />
      <DesignConfirmDialog
        open={Boolean(folderDelete)}
        title={folderDelete?.title || "Delete?"}
        message={folderDelete?.message}
        body={
          folderDelete ? (
            <DeleteSelectionNotes
              blocked={folderDelete.blocked}
              willDelete={folderDelete.willDelete}
            />
          ) : null
        }
        confirmLabel={
          folderDelete?.blocked.length &&
          (folderDelete.folderIds.length > 0 ||
            folderDelete.entryIds.length > 0)
            ? "Delete the rest"
            : "Delete"
        }
        confirmDisabled={
          !folderDelete ||
          (folderDelete.folderIds.length === 0 &&
            folderDelete.entryIds.length === 0)
        }
        danger
        onCancel={() => setFolderDelete(null)}
        onConfirm={() => {
          const pending = folderDelete;
          setFolderDelete(null);
          if (!pending) return;
          if (pending.entryIds.length) {
            const drop = new Set(pending.entryIds);
            const gone = new Set<string>();
            for (const id of pending.folderIds) {
              for (const fid of collectDescendantFolderIds(folders, id)) {
                gone.add(fid);
              }
            }
            onLibraryChange(
              library.filter((e) => {
                if (drop.has(e.id)) return false;
                if (e.folderId && gone.has(e.folderId)) return false;
                return true;
              }),
            );
            if (!pending.folderIds.length) {
              onToast?.(
                pending.entryIds.length === 1
                  ? "Source deleted"
                  : `${pending.entryIds.length} sources deleted`,
              );
            }
          }
          if (pending.folderIds.length) {
            onDeleteFolderTree?.(
              pending.folderIds.length === 1
                ? pending.folderIds[0]!
                : pending.folderIds,
            );
          }
          setSelectedKeys(new Set());
          setAnchorKey(null);
        }}
      />
      {marqueeBox ? (
        <div
          className="pointer-events-none fixed z-[200] border border-blue-500 bg-blue-500/15"
          style={{
            left: marqueeBox.left,
            top: marqueeBox.top,
            width: marqueeBox.width,
            height: marqueeBox.height,
          }}
        />
      ) : null}
    </div>
  );
}

/** Drive chrome stays on stage library; contentPane drives Traverse vs View. */
export function huntSessionOverlay(session: DocsAiSession): DocsAiSession {
  if (session.contentPane === "read") {
    return { ...session, stage: "read" };
  }
  if (session.stage === "bundling") return session;
  return { ...session, stage: "hunt" };
}
