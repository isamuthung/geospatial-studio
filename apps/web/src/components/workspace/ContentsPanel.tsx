"use client";

import { useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from "react";
import {
  BarChart3,
  ChevronDown,
  ChevronRight,
  FileImage,
  FileSpreadsheet,
  FileText,
  Frame,
  GitBranch,
  Layers,
  Map as MapIcon,
  PencilRuler,
  Presentation,
  Sigma,
  Sparkles,
  Lock,
  BookMarked,
  MessagesSquare,
  Search,
  Sheet,
  StickyNote,
  Table2,
  Trash2,
  Upload,
} from "lucide-react";

import type { WorkspaceSnapshot, WorkspaceTab } from "@/lib/workspace-board";
import { isBoardBlockVisible } from "@/lib/workspace-board";
import { isSheetPlaceholderTitle } from "@/lib/sheet-document";
import { stackFromMap } from "@/lib/workspace-actions";
import { DesignConfirmDialog } from "@/components/workspace/design/DesignConfirmDialog";
import { NavIcon } from "@/components/home/NavIcon";

export type LayerRunMeta = {
  runId: string;
  runLabel: string;
};

type Props = {
  open: boolean;
  snapshot: WorkspaceSnapshot;
  onClose: () => void;
  /** Open/activate a tab (restores from library when needed). */
  onSelectTab: (tabId: string) => void;
  /** Open a Sheets workbook on a specific subsheet. */
  onSelectSheet?: (tabId: string, sheetId: string) => void;
  /** Focus a board block; restores to canvas if it was Removed. */
  onSelectBlock: (tabId: string, blockId: string) => void;
  /** Permanent delete — Contents only. */
  onDeleteTab: (tabId: string) => void;
  onDeleteBlock: (tabId: string, blockId: string) => void;
  /** Commit a tab rename from Contents (double-click). */
  onRenameTab?: (tabId: string, title: string) => boolean | void;
  /** Remove a layer from a map’s stack (subelement). */
  onDeleteMapStackLayer: (
    tabId: string,
    mapId: string,
    projectLayerId: string,
  ) => void;
  /** Plug-in result layers keyed by project layer id — groups Contents under the run label. */
  layerRunById?: Record<string, LayerRunMeta>;
  /** Group tab ids that only some people can edit. */
  light?: boolean;
};

type CatalogEntry = {
  tab: WorkspaceTab;
  inLibrary: boolean;
};

type PendingDelete =
  | {
      kind: "tab";
      tabId: string;
      title: string;
      childCount: number;
    }
  | {
      kind: "block";
      tabId: string;
      blockId: string;
      title: string;
      childCount: number;
    }
  | {
      kind: "stack";
      tabId: string;
      mapId: string;
      projectLayerId: string;
      title: string;
    };

type ContentKind =
  | "map"
  | "layer"
  | "table"
  | "chart"
  | "figure"
  | "note"
  | "analysis-results"
  | "docs"
  | "presentation"
  | "storymap"
  | "frame"
  | "editor"
  | "csv"
  | "image"
  | "pdf"
  | "upload"
  | "docs-ai"
  | "citations"
  | "search-ai"
  | "research-ai"
  | "clean-ai"
  | "tab";

type SelectableItem = {
  key: string;
  pending: PendingDelete;
  canDelete: boolean;
};

function tabKind(t: WorkspaceTab): ContentKind {
  if (t.type === "design" && t.design) {
    if (t.design.format === "docs") return "docs";
    if (t.design.format === "presentation") return "presentation";
    if (t.design.format === "storymap") return "storymap";
    if (t.design.format === "editor") return "editor";
    return "frame";
  }
  if (t.type === "upload") {
    if (t.uploadKind === "csv") return "csv";
    if (t.uploadKind === "image") return "image";
    if (t.uploadKind === "pdf") return "pdf";
    return "upload";
  }
  if (t.type === "docs-ai") return "docs-ai";
  if (t.type === "citations") return "citations";
  if (t.type === "search-ai") return "search-ai";
  if (t.type === "research-ai") return "research-ai";
  if (t.type === "clean-ai") return "clean-ai";
  if (t.type === "map") return "map";
  return "tab";
}

function kindLabel(kind: ContentKind): string {
  switch (kind) {
    case "map":
      return "Map";
    case "layer":
      return "Layer";
    case "table":
      return "Table";
    case "chart":
      return "Chart";
    case "figure":
      return "Figure";
    case "analysis-results":
      return "Analysis";
    case "note":
      return "Note";
    case "docs":
      return "Docs";
    case "presentation":
      return "Presentation";
    case "storymap":
      return "Storymap";
    case "frame":
      return "Frame";
    case "editor":
      return "Canvas";
    case "csv":
      return "CSV";
    case "image":
      return "Image";
    case "pdf":
      return "PDF";
    case "upload":
      return "Upload";
    case "docs-ai":
      return "Sources";
    case "citations":
      return "Citations";
    case "search-ai":
      return "Locate";
    case "research-ai":
      return "Research";
    case "clean-ai":
      return "Sheets";
    default:
      return "Tab";
  }
}

function KindIcon({
  kind,
  light,
}: {
  kind: ContentKind;
  light?: boolean;
}) {
  const cls = `size-3 shrink-0 ${light ? "text-zinc-400" : "text-zinc-500"}`;
  const stroke = 1.75;
  let icon: ReactNode;
  switch (kind) {
    case "map":
      icon = <MapIcon className={cls} strokeWidth={stroke} />;
      break;
    case "layer":
      icon = <Layers className={cls} strokeWidth={stroke} />;
      break;
    case "table":
      icon = <Table2 className={cls} strokeWidth={stroke} />;
      break;
    case "chart":
      icon = <BarChart3 className={cls} strokeWidth={stroke} />;
      break;
    case "figure":
      icon = <Sigma className={cls} strokeWidth={stroke} />;
      break;
    case "analysis-results":
      icon = <GitBranch className={cls} strokeWidth={stroke} />;
      break;
    case "note":
      icon = <StickyNote className={cls} strokeWidth={stroke} />;
      break;
    case "docs":
      icon = <FileText className={cls} strokeWidth={stroke} />;
      break;
    case "presentation":
      icon = <Presentation className={cls} strokeWidth={stroke} />;
      break;
    case "storymap":
      icon = <NavIcon name="storymaps" className={cls} />;
      break;
    case "frame":
      icon = <Frame className={cls} strokeWidth={stroke} />;
      break;
    case "editor":
      icon = <PencilRuler className={cls} strokeWidth={stroke} />;
      break;
    case "csv":
      icon = <FileSpreadsheet className={cls} strokeWidth={stroke} />;
      break;
    case "image":
      icon = <FileImage className={cls} strokeWidth={stroke} />;
      break;
    case "pdf":
      icon = <FileText className={cls} strokeWidth={stroke} />;
      break;
    case "upload":
      icon = <Upload className={cls} strokeWidth={stroke} />;
      break;
    case "docs-ai":
      icon = <Sparkles className={cls} strokeWidth={stroke} />;
      break;
    case "citations":
      icon = <BookMarked className={cls} strokeWidth={stroke} />;
      break;
    case "search-ai":
      icon = <Search className={cls} strokeWidth={stroke} />;
      break;
    case "research-ai":
      icon = <MessagesSquare className={cls} strokeWidth={stroke} />;
      break;
    case "clean-ai":
      icon = <Sheet className={cls} strokeWidth={stroke} />;
      break;
    default:
      icon = <FileText className={cls} strokeWidth={stroke} />;
  }
  return (
    <span
      className="inline-flex size-5 shrink-0 items-center justify-center"
      title={kindLabel(kind)}
      aria-label={kindLabel(kind)}
    >
      {icon}
    </span>
  );
}

/** Drop a leading "Chart · " / "Map - " style type prefix from titles. */
function displayTitle(raw: string, kind: ContentKind): string {
  const label = kindLabel(kind);
  const stripped = raw
    .replace(new RegExp(`^${label}\\s*[·•\\-–—:]\\s*`, "i"), "")
    .trim();
  return stripped || raw;
}

function searchHaystack(kind: ContentKind, title: string): string {
  return `${kindLabel(kind)} ${title}`;
}

function stackedProjectLayerIds(tab: WorkspaceTab): Set<string> {
  const ids = new Set<string>();
  for (const m of tab.mapBlocks) {
    for (const s of stackFromMap(m)) {
      if (s.projectLayerId) ids.add(s.projectLayerId);
    }
  }
  return ids;
}

/** Layer cards still on the board — skip ones already clipped onto a map stack. */
function orphanLayerBlocks(tab: WorkspaceTab) {
  const stacked = stackedProjectLayerIds(tab);
  return tab.layerBlocks.filter(
    (b) => !b.projectLayerId || !stacked.has(b.projectLayerId),
  );
}

function sheetList(tab: WorkspaceTab): { id: string; name: string }[] {
  if (tab.type !== "clean-ai") return [];
  return (tab.cleanAi?.sheets || [])
    .filter((sh) => sh && typeof sh.id === "string")
    .map((sh) => ({
      id: sh.id,
      name: String(sh.name || "").trim() || "Sheet",
    }));
}

function sheetTabTitle(tab: WorkspaceTab): string {
  const sheets = sheetList(tab);
  const raw = (tab.title || tab.cleanAi?.title || "").trim();
  if (sheets.length === 1 && isSheetPlaceholderTitle(raw)) {
    return sheets[0]!.name;
  }
  return raw || "Sheets";
}

const CONTENTS_KIND_RANK: ContentKind[] = [
  "map",
  "clean-ai",
  "storymap",
  "docs",
  "presentation",
  "frame",
  "editor",
  "docs-ai",
  "citations",
  "research-ai",
  "search-ai",
  "csv",
  "image",
  "pdf",
  "upload",
  "table",
  "chart",
  "figure",
  "note",
  "analysis-results",
  "layer",
  "tab",
];

function kindRank(kind: ContentKind): number {
  const i = CONTENTS_KIND_RANK.indexOf(kind);
  return i < 0 ? CONTENTS_KIND_RANK.length : i;
}

function tabChildCount(tab: WorkspaceTab): number {
  if (tab.type === "clean-ai") return sheetList(tab).length;
  let n =
    tab.mapBlocks.length +
    orphanLayerBlocks(tab).length +
    tab.otherBlocks.length;
  for (const m of tab.mapBlocks) {
    n += stackFromMap(m).length;
  }
  return n;
}

function blockKindFromType(type: string): ContentKind {
  if (type === "map") return "map";
  if (type === "layer") return "layer";
  if (type === "table") return "table";
  if (type === "chart") return "chart";
  if (type === "figure") return "figure";
  if (type === "analysis-results") return "analysis-results";
  if (type === "note") return "note";
  return "tab";
}

function tabKey(tabId: string) {
  return `tab:${tabId}`;
}
function blockKey(tabId: string, blockId: string) {
  return `block:${tabId}:${blockId}`;
}
function stackKey(tabId: string, mapId: string, projectLayerId: string) {
  return `stack:${tabId}:${mapId}:${projectLayerId}`;
}

/** Drop children covered by a selected parent tab/map so we don't double-delete. */
function pruneDeletes(items: PendingDelete[]): PendingDelete[] {
  const tabIds = new Set(
    items.filter((i) => i.kind === "tab").map((i) => i.tabId),
  );
  const mapBlockIds = new Set(
    items
      .filter((i) => i.kind === "block")
      .map((i) => `${i.tabId}:${i.blockId}`),
  );
  return items.filter((i) => {
    if (i.kind === "tab") return true;
    if (tabIds.has(i.tabId)) return false;
    if (i.kind === "stack" && mapBlockIds.has(`${i.tabId}:${i.mapId}`)) {
      return false;
    }
    return true;
  });
}

function showTabBoardTree(tab: WorkspaceTab): boolean {
  if (tab.type === "clean-ai") return sheetList(tab).length > 0;
  return true;
}

function sheetKey(tabId: string, sheetId: string) {
  return `sheet:${tabId}:${sheetId}`;
}

/** Full-height contents tree that slides in under the workspace ribbons. */
function groupStackByRun<T extends { projectLayerId: string }>(
  stack: T[],
  layerRunById: Record<string, LayerRunMeta> | undefined,
): Array<{ key: string; label: string | null; entries: T[] }> {
  if (!layerRunById || !Object.keys(layerRunById).length) {
    return [{ key: "all", label: null, entries: stack }];
  }
  const groups: Array<{ key: string; label: string | null; entries: T[] }> = [];
  for (const entry of stack) {
    const meta = layerRunById[entry.projectLayerId];
    const key = meta?.runId || `__solo:${entry.projectLayerId}`;
    const label = meta?.runLabel || null;
    const last = groups[groups.length - 1];
    if (last && last.key === key) {
      last.entries.push(entry);
      continue;
    }
    groups.push({ key, label, entries: [entry] });
  }
  return groups;
}

export function ContentsPanel({
  open,
  snapshot,
  onClose,
  onSelectTab,
  onSelectSheet,
  onSelectBlock,
  onDeleteTab,
  onDeleteBlock,
  onRenameTab,
  onDeleteMapStackLayer,
  layerRunById,
  light,
}: Props) {
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(() => new Set());
  const [anchorKey, setAnchorKey] = useState<string | null>(null);
  const [pending, setPending] = useState<PendingDelete[] | null>(null);
  const [renamingTabId, setRenamingTabId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const renameInputRef = useRef<HTMLInputElement>(null);

  const catalog = useMemo<CatalogEntry[]>(() => {
    const seen = new Set<string>();
    const next: CatalogEntry[] = [];
    for (const tab of snapshot.tabs) {
      if (seen.has(tab.id)) continue;
      seen.add(tab.id);
      next.push({ tab, inLibrary: false });
    }
    for (const tab of snapshot.libraryTabs || []) {
      if (seen.has(tab.id)) continue;
      seen.add(tab.id);
      next.push({ tab, inLibrary: true });
    }
    next.sort((a, b) => {
      const ka = kindRank(tabKind(a.tab));
      const kb = kindRank(tabKind(b.tab));
      if (ka !== kb) return ka - kb;
      const ta =
        a.tab.type === "clean-ai"
          ? sheetTabTitle(a.tab)
          : displayTitle(a.tab.title, tabKind(a.tab));
      const tb =
        b.tab.type === "clean-ai"
          ? sheetTabTitle(b.tab)
          : displayTitle(b.tab.title, tabKind(b.tab));
      return ta.localeCompare(tb, undefined, { sensitivity: "base" });
    });
    return next;
  }, [snapshot.tabs, snapshot.libraryTabs]);

  // Closing Contents drops expand state so the next open is fully collapsed.
  useEffect(() => {
    if (open) return;
    const id = window.setTimeout(() => {
      setExpanded({});
      setRenamingTabId(null);
    }, 0);
    return () => window.clearTimeout(id);
  }, [open]);

  const q = query.trim().toLowerCase();
  function matches(hay: string) {
    if (!q) return true;
    return hay.toLowerCase().includes(q);
  }

  function canDeleteTab(entry: CatalogEntry): boolean {
    const t = entry.tab;
    if (t.type === "map") {
      const mapsLeft =
        snapshot.tabs.filter((x) => x.type === "map" && x.id !== t.id).length +
        (snapshot.libraryTabs || []).filter(
          (x) => x.type === "map" && x.id !== t.id,
        ).length;
      return mapsLeft >= 1;
    }
    return t.type === "design" || entry.inLibrary || t.closable;
  }

  const selectablesByKey = useMemo(() => {
    const map = new Map<string, SelectableItem>();
    for (const entry of catalog) {
      const { tab } = entry;
      const kind = tabKind(tab);
      const sheets = sheetList(tab);
      const childHay = [
        ...tab.mapBlocks.map((m) => searchHaystack("map", m.title)),
        ...orphanLayerBlocks(tab).map((b) => searchHaystack("layer", b.title)),
        ...tab.otherBlocks.map((b) => {
          const t = "title" in b ? String(b.title || b.type) : b.type;
          return searchHaystack(blockKindFromType(b.type), t);
        }),
        ...sheets.map((sh) => searchHaystack("clean-ai", sh.name)),
      ];
      const tabLabel =
        tab.type === "clean-ai" ? sheetTabTitle(tab) : tab.title;
      const tabMatches =
        matches(searchHaystack(kind, tabLabel)) ||
        childHay.some((c) => matches(c));
      if (!tabMatches) continue;

      const tk = tabKey(tab.id);
      map.set(tk, {
        key: tk,
        canDelete: canDeleteTab(entry),
        pending: {
          kind: "tab",
          tabId: tab.id,
          title: tab.title,
          childCount: tabChildCount(tab),
        },
      });

      const tabOpen = expanded[tab.id] === true;
      if (!tabOpen || !showTabBoardTree(tab)) continue;

      for (const sh of sheets) {
        if (q && !matches(searchHaystack("clean-ai", sh.name))) continue;
        const sk = sheetKey(tab.id, sh.id);
        map.set(sk, {
          key: sk,
          canDelete: false,
          pending: {
            kind: "tab",
            tabId: tab.id,
            title: sh.name,
            childCount: 0,
          },
        });
      }

      for (const m of tab.mapBlocks) {
        if (!isBoardBlockVisible(snapshot, m.id)) continue;
        if (q && !matches(searchHaystack("map", m.title))) continue;
        const bk = blockKey(tab.id, m.id);
        const stack = stackFromMap(m);
        map.set(bk, {
          key: bk,
          canDelete: true,
          pending: {
            kind: "block",
            tabId: tab.id,
            blockId: m.id,
            title: m.title,
            childCount: stack.length,
          },
        });
        const mapKey = `map-${m.id}`;
        if (expanded[mapKey] === true) {
          for (const s of stack) {
            const sk = stackKey(tab.id, m.id, s.projectLayerId);
            map.set(sk, {
              key: sk,
              canDelete: true,
              pending: {
                kind: "stack",
                tabId: tab.id,
                mapId: m.id,
                projectLayerId: s.projectLayerId,
                title: s.title || s.projectLayerId,
              },
            });
          }
        }
      }
      for (const b of orphanLayerBlocks(tab)) {
        if (!isBoardBlockVisible(snapshot, b.id)) continue;
        if (q && !matches(searchHaystack("layer", b.title))) continue;
        const bk = blockKey(tab.id, b.id);
        map.set(bk, {
          key: bk,
          canDelete: true,
          pending: {
            kind: "block",
            tabId: tab.id,
            blockId: b.id,
            title: b.title,
            childCount: 0,
          },
        });
      }
      for (const b of tab.otherBlocks) {
        if (!isBoardBlockVisible(snapshot, b.id)) continue;
        const rawTitle = "title" in b ? String(b.title || b.type) : b.type;
        const itemKind = blockKindFromType(b.type);
        if (q && !matches(searchHaystack(itemKind, rawTitle))) continue;
        const bk = blockKey(tab.id, b.id);
        map.set(bk, {
          key: bk,
          canDelete: true,
          pending: {
            kind: "block",
            tabId: tab.id,
            blockId: b.id,
            title: rawTitle,
            childCount: 0,
          },
        });
      }
    }
    return map;
    // matches/canDeleteTab close over q + snapshot; rebuild when those change
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [catalog, expanded, q, snapshot, snapshot.tabs, snapshot.libraryTabs]);

  const visibleKeys = useMemo(
    () => Array.from(selectablesByKey.keys()),
    [selectablesByKey],
  );

  function toggle(id: string) {
    setExpanded((prev) => ({ ...prev, [id]: !(prev[id] === true) }));
  }

  function beginRename(tabId: string, currentTitle: string) {
    if (!onRenameTab) return;
    setRenamingTabId(tabId);
    setRenameDraft(currentTitle);
    queueMicrotask(() => {
      renameInputRef.current?.focus();
      renameInputRef.current?.select();
    });
  }

  function commitRename() {
    if (!renamingTabId || !onRenameTab) {
      setRenamingTabId(null);
      return;
    }
    const title = renameDraft.trim();
    if (!title) {
      setRenamingTabId(null);
      return;
    }
    const ok = onRenameTab(renamingTabId, title);
    if (ok === false) return;
    setRenamingTabId(null);
  }

  function cancelRename() {
    setRenamingTabId(null);
  }

  function applySelection(
    key: string,
    e: MouseEvent,
    activate: () => void,
  ) {
    const multi = e.metaKey || e.ctrlKey;
    const range = e.shiftKey && Boolean(anchorKey);

    if (range && anchorKey) {
      e.preventDefault();
      const a = visibleKeys.indexOf(anchorKey);
      const b = visibleKeys.indexOf(key);
      if (a >= 0 && b >= 0) {
        const [lo, hi] = a < b ? [a, b] : [b, a];
        const next = multi ? new Set(selectedKeys) : new Set<string>();
        for (let i = lo; i <= hi; i++) next.add(visibleKeys[i]!);
        setSelectedKeys(next);
      } else {
        setSelectedKeys(new Set([key]));
        setAnchorKey(key);
      }
      return;
    }

    if (multi) {
      e.preventDefault();
      setSelectedKeys((prev) => {
        const next = new Set(prev);
        if (next.has(key)) next.delete(key);
        else next.add(key);
        return next;
      });
      setAnchorKey(key);
      return;
    }

    setSelectedKeys(new Set([key]));
    setAnchorKey(key);
    activate();
  }

  function isSelected(key: string) {
    return selectedKeys.has(key);
  }

  function rowSelectedClass(key: string) {
    if (!isSelected(key)) return "";
    return light
      ? "bg-sky-50 ring-1 ring-inset ring-sky-200"
      : "bg-zinc-800 ring-1 ring-inset ring-sky-700/50";
  }

  function deletesForKeys(keys: Iterable<string>): PendingDelete[] {
    const items: PendingDelete[] = [];
    for (const key of keys) {
      const item = selectablesByKey.get(key);
      if (!item || !item.canDelete) continue;
      items.push(item.pending);
    }
    return pruneDeletes(items);
  }

  function requestDelete(items: PendingDelete[]) {
    if (items.length === 0) return;
    setPending(items);
  }

  function chevronBtn(id: string, isOpen: boolean, hasChildren: boolean) {
    return (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          if (hasChildren) toggle(id);
        }}
        disabled={!hasChildren}
        className={`inline-flex size-4 shrink-0 items-center justify-center rounded ${
          hasChildren
            ? light
              ? "text-zinc-400 hover:bg-zinc-100 hover:text-zinc-500"
              : "text-zinc-500 hover:bg-zinc-800 hover:text-zinc-300"
            : light
              ? "text-zinc-300"
              : "text-zinc-700"
        }`}
        aria-label={isOpen ? "Collapse" : "Expand"}
      >
        {hasChildren ? (
          isOpen ? (
            <ChevronDown className="size-3" strokeWidth={1.75} />
          ) : (
            <ChevronRight className="size-3" strokeWidth={1.75} />
          )
        ) : (
          <span className="size-1.5 rounded-full bg-current opacity-40" />
        )}
      </button>
    );
  }

  function confirmPending() {
    if (!pending || pending.length === 0) return;
    const items = pending;
    setPending(null);
    setSelectedKeys(new Set());
    setAnchorKey(null);
    for (const p of items) {
      if (p.kind === "tab") onDeleteTab(p.tabId);
      else if (p.kind === "block") onDeleteBlock(p.tabId, p.blockId);
      else onDeleteMapStackLayer(p.tabId, p.mapId, p.projectLayerId);
    }
  }

  const pendingCount = pending?.length ?? 0;
  const confirmTitle =
    pendingCount > 1
      ? "Delete Items"
      : pending?.[0]?.kind === "tab"
        ? "Delete Tab"
        : pending?.[0]?.kind === "stack"
          ? "Delete Layer"
          : "Delete Element";

  const confirmMessage = (() => {
    if (!pending || pending.length === 0) return undefined;
    if (pending.length === 1) {
      const p = pending[0]!;
      if (p.kind === "tab") {
        const tab =
          snapshot.tabs.find((t) => t.id === p.tabId) ||
          (snapshot.libraryTabs || []).find((t) => t.id === p.tabId);
        const dropsLibraryFolder =
          tab?.type === "design" &&
          tab.design &&
          tab.design.format !== "editor";
        const folderNote = dropsLibraryFolder
          ? " Its Sources / Citations folder is removed too."
          : "";
        if (p.childCount > 0) {
          return `“${p.title}” and ${p.childCount} nested item${
            p.childCount === 1 ? "" : "s"
          } will be permanently deleted.${folderNote} This cannot be undone.`;
        }
        return `“${p.title}” will be permanently deleted.${folderNote} This cannot be undone.`;
      }
      if (p.kind === "block") {
        if (p.childCount > 0) {
          return `“${p.title}” and its ${p.childCount} layer${
            p.childCount === 1 ? "" : "s"
          } will be permanently deleted. This cannot be undone.`;
        }
        return `“${p.title}” will be permanently deleted. This cannot be undone.`;
      }
      return `“${p.title}” will be deleted from the project and every map it’s on, and its attribute table closes. This cannot be undone.`;
    }
    const titles = pending.slice(0, 3).map((p) => `“${p.title}”`);
    const more =
      pending.length > 3 ? ` and ${pending.length - 3} more` : "";
    return `${pending.length} items (${titles.join(", ")}${more}) will be permanently deleted. This cannot be undone.`;
  })();

  const selectedDeletable = deletesForKeys(selectedKeys);
  const selectedCount = selectedKeys.size;

  return (
    <aside
      data-contents-panel
      className={`absolute top-0 right-0 z-[200] flex w-[340px] flex-col border-l shadow-lg transition-transform duration-300 ease-out ${
        light
          ? "border-zinc-200 bg-white"
          : "border-zinc-700 bg-[#1e1f24]"
      } ${open ? "translate-x-0" : "pointer-events-none translate-x-full"}`}
      style={{ bottom: 0 }}
      aria-hidden={open ? undefined : true}
    >
      <div
        className={`flex h-9 shrink-0 items-center justify-between border-b px-3 ${
          light ? "border-zinc-100" : "border-zinc-800"
        }`}
      >
        <p
          className={`text-[11px] font-semibold tracking-wide uppercase ${
            light ? "text-zinc-500" : "text-zinc-300"
          }`}
        >
          Contents
        </p>
        <button
          type="button"
          onClick={onClose}
          className={`rounded p-1 text-xs ${
            light
              ? "text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
              : "text-zinc-500 hover:bg-zinc-800"
          }`}
          title="Close"
        >
          ✕
        </button>
      </div>

      <div className="px-2 pt-2">
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search Across Your Project"
          className={`h-8 w-full rounded-md border px-2 text-[11px] outline-none ${
            light
              ? "border-zinc-200 bg-zinc-50 text-zinc-800 placeholder:text-zinc-400 focus:border-zinc-300"
              : "border-zinc-700 bg-zinc-900 text-zinc-200 placeholder:text-zinc-600"
          }`}
        />
      </div>

      <div className="no-scrollbar min-h-0 flex-1 overflow-y-auto px-2 py-2 text-xs">
        {catalog.length === 0 ? (
          <p className="px-1.5 py-2 text-[10px] text-zinc-400">No contents yet</p>
        ) : null}

        {catalog.map(({ tab, inLibrary }) => {
          const kind = tabKind(tab);
          const sheets = sheetList(tab);
          const title =
            tab.type === "clean-ai"
              ? sheetTabTitle(tab)
              : displayTitle(tab.title, kind);
          const childHay = [
            ...tab.mapBlocks.map((m) => searchHaystack("map", m.title)),
            ...orphanLayerBlocks(tab).map((b) =>
              searchHaystack("layer", b.title),
            ),
            ...tab.otherBlocks.map((b) => {
              const t = "title" in b ? String(b.title || b.type) : b.type;
              return searchHaystack(blockKindFromType(b.type), t);
            }),
            ...sheets.map((sh) => searchHaystack("clean-ai", sh.name)),
          ];
          const tabMatches =
            matches(searchHaystack(kind, title)) ||
            childHay.some((c) => matches(c));
          if (!tabMatches) return null;

          const tabOpen = expanded[tab.id] === true;
          const orphans = orphanLayerBlocks(tab);
          const showTree = showTabBoardTree(tab);
          const children = showTree
            ? tab.mapBlocks.length +
              orphans.length +
              tab.otherBlocks.length +
              sheets.length
            : 0;
          const tk = tabKey(tab.id);
          const renaming = renamingTabId === tab.id;

          return (
            <div
              key={`${inLibrary ? "lib" : "open"}-${tab.id}`}
              className="mb-1"
            >
              <div
                className={`group flex items-center gap-0.5 rounded ${rowSelectedClass(tk)}`}
              >
                {chevronBtn(
                  tab.id,
                  tabOpen,
                  showTree && (children > 0 || tab.type === "design"),
                )}
                {renaming ? (
                  <input
                    ref={renameInputRef}
                    value={renameDraft}
                    onChange={(e) => setRenameDraft(e.target.value)}
                    onClick={(e) => e.stopPropagation()}
                    onBlur={() => commitRename()}
                    onKeyDown={(e) => {
                      e.stopPropagation();
                      if (e.key === "Enter") {
                        e.preventDefault();
                        commitRename();
                      } else if (e.key === "Escape") {
                        e.preventDefault();
                        cancelRename();
                      }
                    }}
                    className={`min-w-0 flex-1 truncate rounded border border-[var(--accent)] bg-white px-1.5 py-1 text-[11px] font-medium text-zinc-900 outline-none ${
                      light ? "" : "bg-zinc-900 text-zinc-100"
                    }`}
                    aria-label="Rename tab"
                  />
                ) : (
                  <button
                    type="button"
                    onClick={(e) =>
                      applySelection(tk, e, () => onSelectTab(tab.id))
                    }
                    onDoubleClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      beginRename(
                        tab.id,
                        tab.type === "clean-ai"
                          ? sheetTabTitle(tab)
                          : tab.title,
                      );
                    }}
                    className={`min-w-0 flex-1 truncate rounded px-1.5 py-1 text-left text-[11px] font-medium ${
                      light
                        ? "text-zinc-600 hover:bg-zinc-50"
                        : "text-zinc-400 hover:bg-zinc-900"
                    }`}
                    title={
                      inLibrary
                        ? "Closed — click to reopen"
                        : "Click to open · double-click to rename"
                    }
                  >
                    {title}
                    {inLibrary ? (
                      <span
                        className={`ml-1 text-[9px] font-normal ${
                          light ? "text-zinc-400" : "text-zinc-600"
                        }`}
                      >
                        closed
                      </span>
                    ) : null}
                  </button>
                )}
                <KindIcon kind={kind} light={light} />
              </div>

              {tabOpen && showTree ? (
                <ul
                  className={`ml-2 space-y-0.5 border-l pl-1.5 ${
                    light ? "border-zinc-100" : "border-zinc-800"
                  }`}
                >
                  {sheets.map((sh) => {
                    if (q && !matches(searchHaystack("clean-ai", sh.name))) {
                      return null;
                    }
                    const sk = sheetKey(tab.id, sh.id);
                    return (
                      <li
                        key={sh.id}
                        className={`group/row flex items-center gap-0.5 rounded ${rowSelectedClass(sk)}`}
                      >
                        <span className="inline-flex size-6 shrink-0" />
                        <button
                          type="button"
                          onClick={(e) =>
                            applySelection(sk, e, () =>
                              onSelectSheet
                                ? onSelectSheet(tab.id, sh.id)
                                : onSelectTab(tab.id),
                            )
                          }
                          className={`min-w-0 flex-1 truncate rounded px-1.5 py-0.5 text-left text-[11px] ${
                            light
                              ? "text-zinc-500 hover:bg-zinc-50 hover:text-zinc-800"
                              : "text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200"
                          }`}
                        >
                          {sh.name}
                        </button>
                        <KindIcon kind="clean-ai" light={light} />
                      </li>
                    );
                  })}
                  {tab.mapBlocks.map((m) => {
                    if (!isBoardBlockVisible(snapshot, m.id)) return null;
                    if (q && !matches(searchHaystack("map", m.title)))
                      return null;
                    const mapKey = `map-${m.id}`;
                    const mapOpen = expanded[mapKey] === true;
                    const stack = stackFromMap(m);
                    const onBoard = isBoardBlockVisible(snapshot, m.id);
                    const mapTitle = displayTitle(m.title, "map");
                    const bk = blockKey(tab.id, m.id);
                    return (
                      <li key={m.id} className="group/row">
                        <div
                          className={`flex items-center gap-0.5 rounded ${rowSelectedClass(bk)}`}
                        >
                          {chevronBtn(mapKey, mapOpen, stack.length > 0)}
                          <button
                            type="button"
                            onClick={(e) =>
                              applySelection(bk, e, () =>
                                onSelectBlock(tab.id, m.id),
                              )
                            }
                            className={`min-w-0 flex-1 truncate rounded px-1.5 py-0.5 text-left text-[11px] ${
                              light
                                ? "text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900"
                                : "text-zinc-400 hover:text-zinc-200"
                            }`}
                          >
                            {mapTitle}
                            {!onBoard ? (
                              <span className="ml-1 text-[9px] text-zinc-400">
                                off board
                              </span>
                            ) : null}
                          </button>
                          <KindIcon kind="map" light={light} />
                        </div>
                        {mapOpen && stack.length > 0 ? (
                          <ul
                            className={`ml-3 space-y-0.5 border-l pl-1 ${
                              light ? "border-zinc-100" : "border-zinc-800"
                            }`}
                          >
                            {groupStackByRun(stack, layerRunById).map((group) => {
                              const rows = group.entries.map((s) => {
                                const meta = layerRunById?.[s.projectLayerId];
                                const rawTitle = s.title || s.projectLayerId;
                                const layerTitle =
                                  meta?.runLabel &&
                                  rawTitle.startsWith(`${meta.runLabel} · `)
                                    ? rawTitle.slice(meta.runLabel.length + 3)
                                    : rawTitle;
                                const sk = stackKey(
                                  tab.id,
                                  m.id,
                                  s.projectLayerId,
                                );
                                return (
                                  <li
                                    key={s.projectLayerId}
                                    className={`group/row flex items-center gap-0.5 rounded ${rowSelectedClass(sk)}`}
                                  >
                                    <span className="inline-flex size-6 shrink-0 items-center justify-center">
                                      <span className="size-1 rounded-full bg-zinc-300" />
                                    </span>
                                    <button
                                      type="button"
                                      onClick={(e) =>
                                        applySelection(sk, e, () => undefined)
                                      }
                                      className={`min-w-0 flex-1 truncate rounded px-1.5 py-0.5 text-left text-[10px] ${
                                        light
                                          ? "text-zinc-500 hover:bg-zinc-50"
                                          : "text-zinc-500 hover:bg-zinc-900"
                                      }`}
                                    >
                                      {layerTitle}
                                    </button>
                                    <KindIcon kind="layer" light={light} />
                                  </li>
                                );
                              });
                              if (!group.label) {
                                return rows;
                              }
                              return (
                                <li key={group.key} className="space-y-0.5">
                                  <div
                                    className={`truncate px-1.5 py-0.5 text-[9px] font-medium uppercase tracking-wide ${
                                      light ? "text-zinc-400" : "text-zinc-500"
                                    }`}
                                  >
                                    {group.label}
                                  </div>
                                  <ul className="space-y-0.5">{rows}</ul>
                                </li>
                              );
                            })}
                          </ul>
                        ) : null}
                      </li>
                    );
                  })}
                  {orphans.map((b) => {
                    if (!isBoardBlockVisible(snapshot, b.id)) return null;
                    if (q && !matches(searchHaystack("layer", b.title)))
                      return null;
                    const onBoard = isBoardBlockVisible(snapshot, b.id);
                    const layerTitle = displayTitle(b.title, "layer");
                    const bk = blockKey(tab.id, b.id);
                    return (
                      <li
                        key={b.id}
                        className={`group/row flex items-center gap-0.5 rounded ${rowSelectedClass(bk)}`}
                      >
                        <span className="inline-flex size-6 shrink-0" />
                        <button
                          type="button"
                          onClick={(e) =>
                            applySelection(bk, e, () =>
                              onSelectBlock(tab.id, b.id),
                            )
                          }
                          className={`min-w-0 flex-1 truncate rounded px-1.5 py-0.5 text-left text-[11px] ${
                            light
                              ? "text-zinc-500 hover:bg-zinc-50 hover:text-zinc-800"
                              : "text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200"
                          }`}
                        >
                          {layerTitle}
                          {!onBoard ? (
                            <span className="ml-1 text-[9px] text-zinc-400">
                              off board
                            </span>
                          ) : null}
                        </button>
                        <KindIcon kind="layer" light={light} />
                      </li>
                    );
                  })}
                  {tab.otherBlocks.map((b) => {
                    if (!isBoardBlockVisible(snapshot, b.id)) return null;
                    const rawTitle =
                      "title" in b ? String(b.title || b.type) : b.type;
                    const itemKind = blockKindFromType(b.type);
                    if (q && !matches(searchHaystack(itemKind, rawTitle)))
                      return null;
                    const onBoard = isBoardBlockVisible(snapshot, b.id);
                    const itemTitle = displayTitle(rawTitle, itemKind);
                    const bk = blockKey(tab.id, b.id);
                    return (
                      <li
                        key={b.id}
                        className={`group/row flex items-center gap-0.5 rounded ${rowSelectedClass(bk)}`}
                      >
                        <span className="inline-flex size-6 shrink-0" />
                        <button
                          type="button"
                          onClick={(e) =>
                            applySelection(bk, e, () =>
                              onSelectBlock(tab.id, b.id),
                            )
                          }
                          className={`min-w-0 flex-1 truncate rounded px-1.5 py-0.5 text-left text-[11px] ${
                            light
                              ? "text-zinc-500 hover:bg-zinc-50 hover:text-zinc-800"
                              : "text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200"
                          }`}
                        >
                          {itemTitle}
                          {!onBoard ? (
                            <span className="ml-1 text-[9px] text-zinc-400">
                              off board
                            </span>
                          ) : null}
                        </button>
                        <KindIcon kind={itemKind} light={light} />
                      </li>
                    );
                  })}
                  {tab.type === "design" &&
                  tab.mapBlocks.length === 0 &&
                  orphans.length === 0 &&
                  tab.otherBlocks.length === 0 ? (
                    <li className="px-1.5 py-0.5 pl-7 text-[10px] text-zinc-400">
                      Design canvas
                    </li>
                  ) : null}
                  {tab.type === "map" &&
                  orphans.length === 0 &&
                  tab.mapBlocks.length === 0 &&
                  tab.otherBlocks.length === 0 ? (
                    <li className="px-1.5 py-0.5 pl-7 text-[10px] text-zinc-400">
                      Empty
                    </li>
                  ) : null}
                </ul>
              ) : null}
            </div>
          );
        })}
      </div>

      {selectedCount > 0 ? (
        <div
          className={`flex shrink-0 items-center gap-2 border-t px-2 py-2 ${
            light ? "border-zinc-100 bg-zinc-50" : "border-zinc-800 bg-zinc-900"
          }`}
        >
          <span
            className={`min-w-0 flex-1 truncate text-[10px] ${
              light ? "text-zinc-600" : "text-zinc-400"
            }`}
          >
            {selectedCount} selected
            {selectedDeletable.length < selectedCount
              ? ` · ${selectedDeletable.length} deletable`
              : ""}
          </span>
          <button
            type="button"
            onClick={() => {
              setSelectedKeys(new Set());
              setAnchorKey(null);
            }}
            className={`rounded px-1.5 py-1 text-[10px] ${
              light
                ? "text-zinc-500 hover:bg-zinc-200 hover:text-zinc-800"
                : "text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200"
            }`}
          >
            Clear
          </button>
          <button
            type="button"
            disabled={selectedDeletable.length === 0}
            onClick={() => requestDelete(selectedDeletable)}
            className={`inline-flex items-center gap-1 rounded px-2 py-1 text-[10px] font-medium disabled:opacity-40 ${
              light
                ? "bg-red-600 text-white hover:bg-red-700"
                : "bg-red-600 text-white hover:bg-red-500"
            }`}
          >
            <Trash2 className="size-3" strokeWidth={2} />
            Delete
          </button>
        </div>
      ) : null}

      <DesignConfirmDialog
        open={Boolean(pending && pending.length > 0)}
        title={confirmTitle}
        message={confirmMessage}
        confirmLabel="Delete"
        onConfirm={confirmPending}
        onCancel={() => setPending(null)}
      />
    </aside>
  );
}
