"use client";

import {
  useMemo,
  useRef,
  useState,
  type MouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import {
  BookOpen,
  ChevronRight,
  Folder,
  ImageIcon,
  Layers,
  PanelLeft,
  PanelLeftClose,
  FileText,
  Trash2,
} from "lucide-react";

import {
  CitationStylePicker,
  DocsCitationsPane,
  type CitationsControlsSection,
  type CitationsPaneSurface,
} from "@/components/workspace/design/DocsCitationsPane";
import type {
  CitationStyleId,
  DesignCitation,
} from "@/lib/design-document";
import {
  canNestLibraryChild,
  collectDescendantFolderIds,
  createLibraryFolder,
  LIBRARY_CITATION_IDS_MIME,
  renameLibraryFolder,
  rootSelectedFolderIds,
  folderIsDesignTabRoot,
  type LibraryFolder,
} from "@/lib/library-folders";
import type { DocsAiLibraryEntry } from "@/lib/docs-ai";
import {
  DesignConfirmDialog,
  DeleteSelectionNotes,
} from "@/components/workspace/design/DesignConfirmDialog";
import { RenameLayerDialog } from "@/components/workspace/RenameLayerDialog";
import { bundleMediaIconClass } from "@/lib/research-ai";
import { citationHasMedia } from "@/lib/design-citations";
import {
  applyTreeClickSelection,
  clickModifiers,
} from "@/lib/tree-multi-select";

type NavKey = string;

type Props = {
  citations: DesignCitation[];
  citationStyle: CitationStyleId;
  surface: CitationsPaneSurface;
  onChangeCitations: (next: DesignCitation[]) => void;
  onChangeStyle: (style: CitationStyleId) => void;
  spatialLayers?: Array<{
    id: string;
    title: string;
    citation?: string | null;
    citation_publisher?: string | null;
    citation_url?: string | null;
    citation_year?: string | null;
  }>;
  activeDocsTabId?: string | null;
  controlsSection?: CitationsControlsSection;
  onControlsSectionChange?: (section: CitationsControlsSection) => void;
  onToast: (msg: string) => void;
  onOpenCitationSource?: (citation: DesignCitation) => void;
  highlightInserted?: boolean;
  onToggleHighlightInserted?: () => void;
  libraryFolders?: LibraryFolder[];
  docsAiLibrary?: DocsAiLibraryEntry[];
  onFoldersChange?: (next: LibraryFolder[]) => void;
  onDeleteFolderTree?: (folderId: string | string[]) => void;
  linkedChatTitles?: (folderId: string) => string[];
};

function citationFolderId(
  c: DesignCitation,
  library: DocsAiLibraryEntry[],
): string | null {
  if (c.folderId) return c.folderId;
  if (c.bundleId) {
    return library.find((e) => e.id === c.bundleId)?.folderId || null;
  }
  return null;
}

function citationTreeLabel(c: DesignCitation): string {
  const quote = (c.quote || c.mediaCaption || "")
    .replace(/^[“”"']+|[“”"']+$/g, "")
    .trim();
  if (quote) return quote.length > 52 ? `${quote.slice(0, 51)}…` : quote;
  return c.title || "Citation";
}

function citationIsPdf(c: DesignCitation): boolean {
  const url = (c.url || "").toLowerCase();
  const file = (c.sourceFilename || "").toLowerCase();
  return /\.pdf(\?|#|$)/.test(url) || file.endsWith(".pdf");
}

const TREE_ON =
  "bg-zinc-100 text-zinc-900";
const TREE_OFF = "text-zinc-800 hover:bg-zinc-50";
const RAIL =
  "border-l-2 border-zinc-900/40 bg-zinc-50";

/** Full-page Citations workspace tab — Bundles-style left tree + right library. */
export function CitationsWorkspaceTab({
  citations,
  citationStyle,
  surface,
  onChangeCitations,
  onChangeStyle,
  spatialLayers = [],
  activeDocsTabId,
  controlsSection,
  onControlsSectionChange,
  onToast,
  onOpenCitationSource,
  highlightInserted,
  onToggleHighlightInserted,
  libraryFolders = [],
  docsAiLibrary = [],
  onFoldersChange,
  onDeleteFolderTree,
  linkedChatTitles,
}: Props) {
  const [navKey, setNavKey] = useState<NavKey>("all");
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(() => new Set());
  const [anchorKey, setAnchorKey] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [sidebarWidth, setSidebarWidth] = useState(345);
  const dragRef = useRef<{ startX: number; startW: number } | null>(null);
  const [renameTarget, setRenameTarget] = useState<{
    id: string;
    name: string;
  } | null>(null);
  const [focusCitationId, setFocusCitationId] = useState<string | null>(null);
  const [focusCitationNonce, setFocusCitationNonce] = useState(0);
  const [pendingDelete, setPendingDelete] = useState<{
    title: string;
    message?: string;
    blocked: string[];
    willDelete: string[];
    folderIds: string[];
    citationIds: string[];
  } | null>(null);
  const stylePaneOpen = controlsSection === "style";
  const [localStyle, setLocalStyle] = useState<CitationStyleId>(citationStyle);
  const style = activeDocsTabId ? citationStyle : localStyle;

  const roots = useMemo(
    () => libraryFolders.filter((f) => !f.parentId),
    [libraryFolders],
  );

  const childrenOf = useMemo(() => {
    const m = new Map<string, LibraryFolder[]>();
    for (const f of libraryFolders) {
      const p = f.parentId || "";
      if (!p) continue;
      const list = m.get(p) || [];
      list.push(f);
      m.set(p, list);
    }
    return m;
  }, [libraryFolders]);

  const resolved = useMemo(
    () =>
      citations.map((c) => ({
        c,
        folderId: citationFolderId(c, docsAiLibrary),
      })),
    [citations, docsAiLibrary],
  );

  const searched = resolved;

  const countInFolder = (folderId: string) => {
    const ids = new Set<string>([folderId]);
    const walk = (id: string) => {
      for (const child of childrenOf.get(id) || []) {
        ids.add(child.id);
        walk(child.id);
      }
    };
    walk(folderId);
    return searched.filter((r) => r.folderId && ids.has(r.folderId)).length;
  };

  const citationsInFolder = (folderId: string) =>
    searched.filter((r) => r.folderId === folderId).map((r) => r.c);

  const visibleCitations = useMemo(() => {
    if (navKey === "all" || navKey === "spatial" || navKey === "unfiled") {
      return searched.map((r) => r.c);
    }
    if (navKey.startsWith("folder:")) {
      const id = navKey.slice(7);
      return searched.filter((r) => r.folderId === id).map((r) => r.c);
    }
    if (navKey.startsWith("citation:")) {
      const id = navKey.slice(9);
      const hit = searched.find((r) => r.c.id === id);
      if (!hit?.folderId) return hit ? [hit.c] : [];
      return searched.filter((r) => r.folderId === hit.folderId).map((r) => r.c);
    }
    return searched.map((r) => r.c);
  }, [navKey, searched]);

  function expandFolder(id: string) {
    setExpanded((prev) => {
      if (prev.has(id)) return prev;
      const next = new Set(prev);
      next.add(id);
      return next;
    });
  }

  function selectNav(key: NavKey) {
    setNavKey(key);
    if (key === "all" || key === "spatial") {
      setSelectedKeys(new Set());
      setAnchorKey(null);
    } else {
      setSelectedKeys(new Set([key]));
      setAnchorKey(key);
    }
    if (key.startsWith("folder:")) expandFolder(key.slice(7));
  }

  function visibleSelectableKeys(): string[] {
    const keys: string[] = [];
    const walk = (folder: LibraryFolder) => {
      keys.push(`folder:${folder.id}`);
      if (!expanded.has(folder.id)) return;
      for (const child of childrenOf.get(folder.id) || []) walk(child);
      for (const c of citationsInFolder(folder.id)) {
        keys.push(`citation:${c.id}`);
      }
    };
    for (const r of roots) walk(r);
    return keys;
  }

  function onSelectableClick(
    key: NavKey,
    e: MouseEvent,
    opts?: { folderId?: string; citation?: DesignCitation },
  ) {
    const { additive, range } = clickModifiers(e);
    if (additive || range) {
      e.preventDefault();
      const next = applyTreeClickSelection(
        visibleSelectableKeys(),
        selectedKeys,
        key,
        { additive, range, anchor: anchorKey },
      );
      setSelectedKeys(next.ids);
      setAnchorKey(next.anchor);
      setNavKey(key);
      if (opts?.folderId) expandFolder(opts.folderId);
      if (opts?.citation) {
        setFocusCitationId(opts.citation.id);
        setFocusCitationNonce((n) => n + 1);
      }
      return;
    }
    if (opts?.citation) {
      const folderId = citationFolderId(opts.citation, docsAiLibrary);
      setNavKey(folderId ? `folder:${folderId}` : "all");
      setSelectedKeys(new Set([key]));
      setAnchorKey(key);
      if (folderId) expandFolder(folderId);
      setFocusCitationId(opts.citation.id);
      setFocusCitationNonce((n) => n + 1);
      return;
    }
    selectNav(key);
  }

  function toggleOpen(id: string) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function currentFolderId(): string | null {
    if (navKey.startsWith("folder:")) return navKey.slice(7);
    if (navKey.startsWith("citation:")) {
      const id = navKey.slice(9);
      return searched.find((r) => r.c.id === id)?.folderId || null;
    }
    return null;
  }

  function handleAddFolder() {
    if (!onFoldersChange) {
      onToast("Folders are not available on this tab");
      return;
    }
    const parentId = currentFolderId();
    if (parentId && !canNestLibraryChild(libraryFolders, parentId)) {
      onToast("Folders nest at most two levels");
      return;
    }
    const parent = parentId
      ? libraryFolders.find((f) => f.id === parentId)
      : null;
    const next = createLibraryFolder(libraryFolders, {
      name: "Untitled folder",
      parentId,
      kind: null,
      corpusId: parent?.corpusId || null,
      designTabId: parent?.designTabId || null,
    });
    onFoldersChange(next);
    const created = next[next.length - 1];
    if (!created) return;
    if (parentId) expandFolder(parentId);
    selectNav(`folder:${created.id}`);
    setRenameTarget({ id: created.id, name: created.name });
  }

  function fileDroppedCitations(folderId: string | null, ids: string[]) {
    if (!ids.length) return;
    const set = new Set(ids);
    onChangeCitations(
      citations.map((c) =>
        set.has(c.id) ? { ...c, folderId } : c,
      ),
    );
  }

  function setLeftTab(tab: "folders" | "style") {
    if (tab === "style") {
      onControlsSectionChange?.("style");
      return;
    }
    onControlsSectionChange?.("add");
  }

  const deleteKeys = selectedKeys.size
    ? selectedKeys
    : navKey === "all" || navKey === "spatial"
      ? new Set<string>()
      : new Set([navKey]);
  const canDeleteNav = [...deleteKeys].some((k) => {
    if (k.startsWith("citation:") || k.startsWith("bundle:")) return true;
    if (!k.startsWith("folder:")) return false;
    const folder = libraryFolders.find((f) => f.id === k.slice(7));
    return Boolean(folder && !folderIsDesignTabRoot(folder));
  });

  function requestDeleteSelection() {
    const keys = deleteKeys;
    const selectedFolderIds = [...keys]
      .filter((k) => k.startsWith("folder:"))
      .map((k) => k.slice(7));
    const rooted = rootSelectedFolderIds(libraryFolders, selectedFolderIds);
    const blocked: string[] = [];
    const folderIds: string[] = [];
    const willDelete: string[] = [];
    const coveredFolders = new Set<string>();
    for (const id of rooted) {
      const folder = libraryFolders.find((f) => f.id === id);
      const chats = linkedChatTitles?.(id) || [];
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
      const n = countInFolder(id);
      willDelete.push(
        `Folder “${name}”${n ? ` (${n} citation${n === 1 ? "" : "s"})` : ""}`,
      );
      const walk = (fid: string) => {
        coveredFolders.add(fid);
        for (const child of childrenOf.get(fid) || []) walk(child.id);
      };
      walk(id);
    }

    const citationIds: string[] = [];
    for (const key of keys) {
      if (!key.startsWith("citation:")) continue;
      const id = key.slice(9);
      const row = searched.find((r) => r.c.id === id);
      if (!row) continue;
      if (row.folderId && coveredFolders.has(row.folderId)) continue;
      citationIds.push(id);
      willDelete.push(`Citation “${citationTreeLabel(row.c)}”`);
    }

    if (!blocked.length && !folderIds.length && !citationIds.length) return;

    const deletable = folderIds.length + citationIds.length;
    const designBlocked = blocked.some((line) =>
      line.includes("delete the Design tab first"),
    );
    const chatBlocked = blocked.some((line) => line.includes("— chat "));
    setPendingDelete({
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
          ? "This folder belongs to a Design tab. Delete that tab from Contents — that also removes its Citations folder."
          : chatBlocked && !designBlocked
            ? "This folder belongs to a Research AI chat. Delete the chat first — that also removes its Sources folder and citations."
            : "Design-tab and Research AI folders stay until you delete the tab or chat."
        : blocked.length
          ? "Protected folders stay until you delete the Design tab or chat. Everything else in this selection will be removed."
          : undefined,
      blocked,
      willDelete,
      folderIds,
      citationIds: [...new Set(citationIds)],
    });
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

  const leftTab: "folders" | "style" = stylePaneOpen ? "style" : "folders";

  const iconBtn =
    "inline-flex h-8 shrink-0 items-center gap-1 rounded-md px-2 text-[11px] font-semibold text-zinc-700 hover:bg-zinc-100 hover:text-zinc-950";

  const childFoldersForView = navKey.startsWith("folder:")
    ? childrenOf.get(navKey.slice(7)) || []
    : [];

  function renderFolder(folder: LibraryFolder, depth: number) {
    const kids = childrenOf.get(folder.id) || [];
    const items = citationsInFolder(folder.id);
    const n = countInFolder(folder.id);
    const hasKids = kids.length > 0 || items.length > 0;
    const isOpen = expanded.has(folder.id);
    const key = `folder:${folder.id}`;
    const active =
      selectedKeys.has(key) || (selectedKeys.size === 0 && navKey === key);
    return (
      <div key={folder.id} className="min-w-0">
        <button
          type="button"
          onMouseDown={(e) => {
            if (e.shiftKey) e.preventDefault();
          }}
          onClick={(e) => onSelectableClick(key, e, { folderId: folder.id })}
          onDragOver={(e) => {
            e.preventDefault();
            e.dataTransfer.dropEffect = "move";
          }}
          onDrop={(e) => {
            e.preventDefault();
            const raw =
              e.dataTransfer.getData(LIBRARY_CITATION_IDS_MIME) || "";
            const ids = raw.split(",").filter(Boolean);
            fileDroppedCitations(folder.id, ids);
          }}
          className={`flex w-full min-w-0 overflow-hidden items-center gap-1 rounded px-1.5 py-1.5 text-left text-[13px] ${
            active ? TREE_ON : TREE_OFF
          }`}
          style={{ paddingLeft: 6 + depth * 12 }}
        >
          {hasKids ? (
            <ChevronRight
              className={`size-4 shrink-0 text-zinc-600 transition-transform ${
                isOpen ? "rotate-90" : ""
              }`}
              strokeWidth={2}
              onClick={(e) => {
                e.stopPropagation();
                toggleOpen(folder.id);
              }}
            />
          ) : (
            <span className="size-4 shrink-0" />
          )}
          <Folder
            className="size-4 shrink-0 text-zinc-600"
            fill="currentColor"
            strokeWidth={0}
          />
          <span className="min-w-0 flex-1 truncate font-medium">
            {folder.origin === "research-ai"
              ? `Research AI · ${folder.name}`
              : folder.name}
          </span>
          <span className="shrink-0 text-[11px] tabular-nums text-zinc-400">
            {n}
          </span>
        </button>
        {isOpen
          ? items.map((c) => {
              const cKey = `citation:${c.id}`;
              const cActive =
                selectedKeys.has(cKey) ||
                (selectedKeys.size === 0 && navKey === cKey);
              const isMedia = citationHasMedia(c);
              return (
                <button
                  key={c.id}
                  type="button"
                  draggable
                  onDragStart={(e) => {
                    const ids =
                      selectedKeys.has(cKey) && selectedKeys.size > 1
                        ? [...selectedKeys]
                            .filter((k) => k.startsWith("citation:"))
                            .map((k) => k.slice(9))
                        : [c.id];
                    e.dataTransfer.setData(
                      LIBRARY_CITATION_IDS_MIME,
                      ids.join(","),
                    );
                    e.dataTransfer.effectAllowed = "move";
                  }}
                  onMouseDown={(e) => {
                    if (e.shiftKey) e.preventDefault();
                  }}
                  onClick={(e) =>
                    onSelectableClick(cKey, e, { citation: c })
                  }
                  className={`flex w-full min-w-0 overflow-hidden items-center gap-1.5 rounded px-1 py-1 text-left text-[13px] ${
                    cActive ? TREE_ON : "text-zinc-700 hover:bg-zinc-50"
                  }`}
                  style={{ paddingLeft: 6 + (depth + 1) * 12 }}
                  title={citationTreeLabel(c)}
                >
                  <span className="size-4 shrink-0" aria-hidden />
                  {isMedia ? (
                    <ImageIcon className="size-4 shrink-0 text-zinc-600" strokeWidth={2} />
                  ) : citationIsPdf(c) ? (
                    <FileText
                      className={`size-4 shrink-0 ${bundleMediaIconClass("pdf")}`}
                      strokeWidth={2}
                    />
                  ) : (
                    <BookOpen
                      className={`size-4 shrink-0 ${bundleMediaIconClass("webpage")}`}
                      strokeWidth={2}
                    />
                  )}
                  <span className="min-w-0 flex-1 truncate font-medium">
                    {citationTreeLabel(c)}
                  </span>
                </button>
              );
            })
          : null}
        {isOpen ? kids.map((c) => renderFolder(c, depth + 1)) : null}
      </div>
    );
  }

  const navRow = (
    key: NavKey,
    label: string,
    count: number,
    icon: ReactNode,
  ) => {
    const exclusive = key === "all" || key === "spatial";
    const active = exclusive
      ? navKey === key && selectedKeys.size === 0
      : selectedKeys.has(key) || (selectedKeys.size === 0 && navKey === key);
    return (
      <button
        type="button"
        onMouseDown={(e) => {
          if (e.shiftKey) e.preventDefault();
        }}
        onClick={(e) => {
          if (exclusive) {
            selectNav(key);
            return;
          }
          onSelectableClick(key, e);
        }}
        onDragOver={
          key === "all"
            ? (e) => {
                e.preventDefault();
                e.dataTransfer.dropEffect = "move";
              }
            : undefined
        }
        onDrop={
          key === "all"
            ? (e) => {
                e.preventDefault();
                const raw =
                  e.dataTransfer.getData(LIBRARY_CITATION_IDS_MIME) ||
                  "";
                fileDroppedCitations(
                  null,
                  raw.split(",").filter(Boolean),
                );
              }
            : undefined
        }
        className={`flex w-full min-w-0 overflow-hidden items-center gap-1.5 rounded px-1.5 py-1.5 text-left text-[13px] ${
          active ? TREE_ON : TREE_OFF
        }`}
      >
        {icon}
        <span className="min-w-0 flex-1 truncate font-medium">{label}</span>
        <span className="shrink-0 text-[11px] tabular-nums text-zinc-400">
          {count}
        </span>
      </button>
    );
  };

  return (
    <div data-citations-library-tab className="flex h-full min-h-0 min-w-0 overflow-hidden bg-white">
      {sidebarCollapsed ? (
        <div className={`flex w-11 shrink-0 flex-col items-center gap-1 border-r border-zinc-200 py-2 ${RAIL}`}>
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
        className={`flex min-w-0 shrink-0 flex-col overflow-hidden ${RAIL}`}
        style={{ width: sidebarWidth }}
      >
        <div className="flex shrink-0 items-stretch border-b border-zinc-200">
          <div
            role="tablist"
            aria-label="Citation folders"
            className="grid min-w-0 flex-1 grid-cols-2"
          >
            {(
              [
                ["folders", "Folders"],
                ["style", "Style"],
              ] as const
            ).map(([id, label]) => {
              const active = leftTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setLeftTab(id)}
                  className={`cursor-pointer border-b-2 px-1 py-2.5 text-center text-[12px] font-semibold transition-colors ${
                    active
                      ? "border-zinc-900 bg-zinc-100 text-zinc-900"
                      : "border-transparent text-zinc-500 hover:bg-zinc-50 hover:text-zinc-800"
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
          {canDeleteNav && leftTab === "folders" ? (
            <button
              type="button"
              title={
                navKey.startsWith("folder:")
                  ? "Delete folder"
                  : "Delete citations"
              }
              onClick={requestDeleteSelection}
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
        {leftTab === "style" ? (
          <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
            <div className="no-scrollbar min-h-0 flex-1 overflow-y-auto px-2 py-2">
              <CitationStylePicker
                citationStyle={style}
                onChangeStyle={(s) => {
                  if (activeDocsTabId) onChangeStyle(s);
                  else setLocalStyle(s);
                }}
              />
            </div>
          </div>
        ) : (
        <div className="no-scrollbar min-h-0 min-w-0 w-full flex-1 overflow-x-hidden overflow-y-auto p-1 select-none">
          {navRow(
            "all",
            "All Citations",
            searched.length,
            <BookOpen className="size-4 shrink-0 text-zinc-600" strokeWidth={2} />,
          )}
          {navRow(
            "spatial",
            "Spatial Layers",
            spatialLayers.length,
            <Layers className="size-4 shrink-0 text-zinc-600" strokeWidth={1.75} />,
          )}
          {roots.length === 0 ? (
            <p className="px-2 py-2 text-[12px] text-zinc-400">
              Folders from Bundles / Research AI appear here.
            </p>
          ) : (
            roots.map((r) => renderFolder(r, 0))
          )}
        </div>
        )}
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
      <main className="min-h-0 min-w-0 flex-1">
        <DocsCitationsPane
          variant="standalone"
          citations={navKey === "spatial" ? citations : visibleCitations}
          citationStyle={style}
          surface={surface}
          spatialLayers={spatialLayers}
          hideKindToggle
          libraryKind={navKey === "spatial" ? "spatial" : "quotes"}
          standalonePanel="library"
          onChangeCitations={(next) => {
            if (navKey === "all" || navKey === "spatial") {
              onChangeCitations(next);
              return;
            }
            const visibleIds = new Set(visibleCitations.map((c) => c.id));
            const kept = citations.filter((c) => !visibleIds.has(c.id));
            onChangeCitations([...kept, ...next]);
          }}
          onChangeStyle={(s) => {
            if (activeDocsTabId) onChangeStyle(s);
            else setLocalStyle(s);
          }}
          onToast={onToast}
          onOpenCitationSource={onOpenCitationSource}
          highlightInserted={highlightInserted}
          onToggleHighlightInserted={onToggleHighlightInserted}
          onClose={() => {}}
          mode="docked"
          onModeChange={() => {}}
          allowFloating={false}
          onAddFolder={
            navKey === "spatial" || !onFoldersChange
              ? undefined
              : handleAddFolder
          }
          childFolders={childFoldersForView.map((f) => ({
            id: f.id,
            name: f.name,
            count: countInFolder(f.id),
          }))}
          onOpenChildFolder={(id) => selectNav(`folder:${id}`)}
          onChildFolderDrop={(folderId, ids) =>
            fileDroppedCitations(folderId, ids)
          }
          focusCitationId={focusCitationId}
          focusCitationNonce={focusCitationNonce}
        />
      </main>
      <RenameLayerDialog
        open={Boolean(renameTarget)}
        heading="Rename folder"
        initialTitle={renameTarget?.name || ""}
        onConfirm={(name) => {
          const id = renameTarget?.id;
          setRenameTarget(null);
          if (!id || !onFoldersChange) return;
          onFoldersChange(renameLibraryFolder(libraryFolders, id, name));
        }}
        onCancel={() => setRenameTarget(null)}
      />
      <DesignConfirmDialog
        open={Boolean(pendingDelete)}
        title={pendingDelete?.title || "Delete?"}
        message={pendingDelete?.message}
        body={
          pendingDelete ? (
            <DeleteSelectionNotes
              blocked={pendingDelete.blocked}
              willDelete={pendingDelete.willDelete}
            />
          ) : null
        }
        confirmLabel={
          pendingDelete?.blocked.length &&
          (pendingDelete.folderIds.length > 0 ||
            pendingDelete.citationIds.length > 0)
            ? "Delete the rest"
            : "Delete"
        }
        confirmDisabled={
          !pendingDelete ||
          (pendingDelete.folderIds.length === 0 &&
            pendingDelete.citationIds.length === 0)
        }
        danger
        onCancel={() => setPendingDelete(null)}
        onConfirm={() => {
          const pending = pendingDelete;
          setPendingDelete(null);
          if (!pending) return;
          if (pending.citationIds.length) {
            const drop = new Set(pending.citationIds);
            const goneFolders = new Set<string>();
            for (const id of pending.folderIds) {
              for (const fid of collectDescendantFolderIds(
                libraryFolders,
                id,
              )) {
                goneFolders.add(fid);
              }
            }
            onChangeCitations(
              citations.filter((c) => {
                if (drop.has(c.id)) return false;
                if (c.folderId && goneFolders.has(c.folderId)) return false;
                return true;
              }),
            );
          }
          if (pending.folderIds.length) {
            onDeleteFolderTree?.(
              pending.folderIds.length === 1
                ? pending.folderIds[0]!
                : pending.folderIds,
            );
          }
          setNavKey("all");
          setSelectedKeys(new Set());
          setAnchorKey(null);
        }}
      />
    </div>
  );
}
