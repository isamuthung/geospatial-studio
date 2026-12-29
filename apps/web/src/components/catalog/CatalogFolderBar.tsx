"use client";

import {
  Check,
  FolderInput,
  FolderPlus,
  Loader2,
  MoreVertical,
  Plus,
  Search,
  X,
} from "lucide-react";
import { createPortal } from "react-dom";
import { useEffect, useRef, useState, type ReactNode } from "react";

import {
  CATALOG_FOLDER_MAX_DEPTH,
  catalogFolderAncestors,
  catalogFolderChildren,
  type CatalogFolder,
} from "@/lib/catalog-folders";

export const FOLDER_ICON_BTN =
  "inline-flex size-7 shrink-0 items-center justify-center rounded-md border border-zinc-300 bg-white text-zinc-600 hover:bg-zinc-50 disabled:opacity-40";
export const FOLDER_LABEL_BTN =
  "inline-flex h-7 shrink-0 items-center gap-1 rounded-md border border-zinc-300 bg-white px-2 text-[11px] font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-40";

function placeAnchoredMenu(
  anchor: DOMRect,
  width: number,
): { top: number; left: number; maxHeight: number } {
  const pad = 8;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  let left = anchor.left;
  if (left + width > vw - pad) left = anchor.right - width;
  if (left < pad) left = pad;
  if (left + width > vw - pad) left = Math.max(pad, vw - width - pad);
  const spaceBelow = vh - anchor.bottom - pad;
  const spaceAbove = anchor.top - pad;
  const openUp = spaceBelow < 160 && spaceAbove > spaceBelow;
  const maxHeight = Math.max(
    96,
    Math.min(288, (openUp ? spaceAbove : spaceBelow) - 4),
  );
  const top = openUp
    ? Math.max(pad, anchor.top - 4 - maxHeight)
    : anchor.bottom + 4;
  return { top, left, maxHeight };
}
export const FOLDER_ICON_BTN_DANGER =
  "inline-flex size-7 shrink-0 items-center justify-center rounded-md border border-red-600 bg-red-600 text-white hover:bg-red-700 disabled:opacity-40";

export function CatalogFolderBar({
  folders,
  totalCount,
  activeId,
  canManage = false,
  busyId = null,
  selectionActions,
  /** Slightly darker chip fill so they read on a grey page. */
  onGrey = false,
  onSelect,
  onCreate,
  onRename,
  onDissolve,
  onArchive,
}: {
  folders: CatalogFolder[];
  totalCount: number;
  activeId: string;
  canManage?: boolean;
  busyId?: string | null;
  selectionActions?: ReactNode;
  onGrey?: boolean;
  onSelect: (id: string) => void;
  onCreate?: (name: string, parentId: string | null) => Promise<void> | void;
  onRename?: (id: string, name: string) => Promise<void> | void;
  onDissolve?: (id: string) => Promise<void> | void;
  onArchive?: (id: string) => Promise<void> | void;
}) {
  const oneLayer = CATALOG_FOLDER_MAX_DEPTH <= 1;
  const current = folders.find((folder) => folder.id === activeId) || null;
  const parentId = oneLayer ? null : current ? current.id : null;
  const crumbs = oneLayer
    ? []
    : catalogFolderAncestors(folders, current?.id || null);
  const chips = catalogFolderChildren(folders, parentId);
  const atMaxDepth = oneLayer
    ? Boolean(current)
    : (current?.depth || 0) >= CATALOG_FOLDER_MAX_DEPTH;
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState("");
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [menuId, setMenuId] = useState<string | null>(null);
  const [folderQuery, setFolderQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const newInputRef = useRef<HTMLInputElement>(null);
  const renameInputRef = useRef<HTMLInputElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const folderQueryTrim = folderQuery.trim().toLowerCase();
  const folderHits = folderQueryTrim
    ? folders.filter(
        (folder) =>
          !folder.archivedAt &&
          folder.name.toLowerCase().includes(folderQueryTrim),
      )
    : null;
  const shownChips = folderHits ?? chips;
  const searchExpanded = searchOpen || Boolean(folderQueryTrim);

  useEffect(() => {
    if (!creating) return;
    const id = window.setTimeout(() => newInputRef.current?.focus(), 0);
    return () => window.clearTimeout(id);
  }, [creating]);

  useEffect(() => {
    if (!renamingId) return;
    const id = window.setTimeout(() => renameInputRef.current?.focus(), 0);
    return () => window.clearTimeout(id);
  }, [renamingId]);

  useEffect(() => {
    if (!searchExpanded) return;
    const id = window.setTimeout(() => searchInputRef.current?.focus(), 0);
    return () => window.clearTimeout(id);
  }, [searchExpanded]);

  async function submitCreate() {
    const name = newName.trim();
    if (!name || !onCreate) return;
    await onCreate(name, oneLayer ? null : parentId);
    setNewName("");
    setCreating(false);
  }

  return (
    <div className="mb-2 space-y-1.5">
      {crumbs.length > 0 ? (
        <nav className="flex flex-wrap items-center gap-1 text-[11px] text-zinc-500">
          <button
            type="button"
            onClick={() => onSelect("all")}
            className="hover:text-zinc-800"
          >
            All
          </button>
          {crumbs.map((folder) => (
            <span key={folder.id} className="inline-flex items-center gap-1">
              <span className="text-zinc-300">/</span>
              <button
                type="button"
                onClick={() => onSelect(folder.id)}
                className={
                  folder.id === activeId
                    ? "font-medium text-zinc-800"
                    : "hover:text-zinc-800"
                }
              >
                {folder.name}
              </button>
            </span>
          ))}
        </nav>
      ) : null}
      <div className="flex min-w-0 items-center gap-1.5">
        {folders.length > 0 ? (
          searchExpanded ? (
            <label className="relative w-[min(42vw,11rem)] shrink-0">
              <Search className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-zinc-400" />
              <input
                ref={searchInputRef}
                value={folderQuery}
                onChange={(e) => setFolderQuery(e.target.value)}
                onBlur={() => {
                  if (!folderQuery.trim()) setSearchOpen(false);
                }}
                placeholder="Find Folder"
                aria-label="Find Folder"
                className="h-7 w-full rounded-full border border-zinc-200 bg-white pl-7 pr-2 text-[11px] text-zinc-800 outline-none placeholder:text-zinc-400 focus:border-[var(--accent)]"
              />
            </label>
          ) : (
            <button
              type="button"
              title="Find Folder"
              aria-label="Find Folder"
              onClick={() => setSearchOpen(true)}
              className={`inline-flex size-7 shrink-0 items-center justify-center rounded-full text-zinc-500 hover:text-zinc-800 ${
                onGrey
                  ? "bg-zinc-200 hover:bg-zinc-300/80"
                  : "bg-zinc-100/80 hover:bg-zinc-200/80"
              }`}
            >
              <Search className="size-3.5" strokeWidth={2} />
            </button>
          )
        ) : null}
        <div className="flex min-w-0 flex-1 flex-nowrap items-center gap-1.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <FolderChip
          active={activeId === "all"}
          onGrey={onGrey}
          onClick={() => onSelect("all")}
          label="All"
          count={totalCount}
        />
        {shownChips.map((folder) =>
          renamingId === folder.id ? (
            <form
              key={folder.id}
              className="inline-flex h-7 items-center gap-1 rounded-full bg-[var(--accent-soft)] px-2"
              onSubmit={(e) => {
                e.preventDefault();
                const name = renameValue.trim();
                if (!name || !onRename) return;
                void onRename(folder.id, name);
                setRenamingId(null);
                setRenameValue("");
              }}
            >
              <input
                ref={renameInputRef}
                value={renameValue}
                onChange={(e) => setRenameValue(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    setRenamingId(null);
                    setRenameValue("");
                  }
                }}
                className="w-28 bg-transparent px-1 text-[11px] font-medium text-[var(--accent)] outline-none"
              />
              <button
                type="submit"
                disabled={
                  busyId === folder.id ||
                  !renameValue.trim() ||
                  renameValue.trim() === folder.name
                }
                className="inline-flex size-5 items-center justify-center rounded-full text-[var(--accent)] hover:bg-white disabled:opacity-40"
                title="Save Name"
              >
                {busyId === folder.id ? (
                  <Loader2 className="size-3 animate-spin" />
                ) : (
                  <Check className="size-3.5" strokeWidth={2} />
                )}
              </button>
              <button
                type="button"
                title="Cancel"
                onClick={() => {
                  setRenamingId(null);
                  setRenameValue("");
                }}
                className="inline-flex size-5 items-center justify-center rounded-full text-zinc-400 hover:bg-white hover:text-zinc-700"
              >
                <X className="size-3" strokeWidth={2} />
              </button>
            </form>
          ) : (
            <FolderChip
              key={folder.id}
              active={activeId === folder.id}
              onGrey={onGrey}
              onClick={() => {
                onSelect(folder.id);
                if (folderHits) setFolderQuery("");
              }}
              label={folder.name}
              count={folder.layerCount}
              busy={busyId === folder.id}
              menuOpen={menuId === folder.id}
              onMenuOpenChange={
                canManage
                  ? (open) => setMenuId(open ? folder.id : null)
                  : undefined
              }
              onRename={
                canManage && onRename
                  ? () => {
                      setMenuId(null);
                      setRenamingId(folder.id);
                      setRenameValue(folder.name);
                    }
                  : undefined
              }
              onUngroup={
                canManage && onDissolve
                  ? () => {
                      setMenuId(null);
                      void onDissolve(folder.id);
                    }
                  : undefined
              }
              onArchive={
                canManage && onArchive
                  ? () => {
                      setMenuId(null);
                      void onArchive(folder.id);
                    }
                  : undefined
              }
            />
          ),
        )}
        {folderHits && folderHits.length === 0 ? (
          <span className="text-[11px] text-zinc-400">No Folders Match</span>
        ) : null}
        {canManage && onCreate && !atMaxDepth && !folderHits ? (
          creating ? (
            <form
              className="inline-flex h-7 items-center gap-1 rounded-full bg-zinc-100/90 px-2"
              onSubmit={(e) => {
                e.preventDefault();
                void submitCreate();
              }}
            >
              <input
                ref={newInputRef}
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    setCreating(false);
                    setNewName("");
                  }
                }}
                placeholder="Folder Name"
                className="w-28 bg-transparent px-1 text-[11px] text-zinc-800 outline-none placeholder:text-zinc-400"
              />
              <button
                type="submit"
                disabled={busyId === "create" || !newName.trim()}
                className="inline-flex size-5 items-center justify-center rounded-full text-[var(--accent)] hover:bg-white disabled:opacity-40"
                title="Create Folder"
              >
                {busyId === "create" ? (
                  <Loader2 className="size-3 animate-spin" />
                ) : (
                  <Plus className="size-3.5" strokeWidth={2} />
                )}
              </button>
              <button
                type="button"
                title="Cancel"
                onClick={() => {
                  setCreating(false);
                  setNewName("");
                }}
                className="inline-flex size-5 items-center justify-center rounded-full text-zinc-400 hover:bg-white hover:text-zinc-700"
              >
                <X className="size-3" strokeWidth={2} />
              </button>
            </form>
          ) : (
            <button
              type="button"
              title="Start A Folder"
              onClick={() => setCreating(true)}
              className="inline-flex h-7 items-center gap-1 rounded-full bg-zinc-100/80 px-2.5 text-[11px] font-medium text-zinc-600 transition hover:bg-zinc-200/80 hover:text-zinc-900"
            >
              <Plus className="size-3.5" strokeWidth={2} />
              Folder
            </button>
          )
        ) : null}
        </div>
        {selectionActions ? (
          <div className="flex shrink-0 items-center gap-1">{selectionActions}</div>
        ) : null}
      </div>
    </div>
  );
}

export function CatalogAddToFolderMenu({
  folders,
  selectedCount,
  disabled = false,
  onAssign,
  onUnassign,
  onCreateAndAssign,
}: {
  folders: Array<Pick<CatalogFolder, "id" | "name"> & { depth?: number }>;
  selectedCount: number;
  disabled?: boolean;
  onAssign: (folderId: string) => Promise<void> | void;
  onUnassign?: () => Promise<void> | void;
  onCreateAndAssign?: (name: string) => Promise<void> | void;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);
  const [menuPos, setMenuPos] = useState<{
    top: number;
    left: number;
    maxHeight: number;
  } | null>(null);

  useEffect(() => {
    if (!open) {
      const id = window.setTimeout(() => setMenuPos(null), 0);
      return () => window.clearTimeout(id);
    }
    function place() {
      const btn = btnRef.current;
      if (!btn) return;
      setMenuPos(placeAnchoredMenu(btn.getBoundingClientRect(), 224));
    }
    const id = window.setTimeout(place, 0);
    function onDown(e: PointerEvent) {
      const t = e.target as Node;
      if (rootRef.current?.contains(t) || menuRef.current?.contains(t)) return;
      setOpen(false);
    }
    document.addEventListener("pointerdown", onDown);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.clearTimeout(id);
      document.removeEventListener("pointerdown", onDown);
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [open]);

  useEffect(() => {
    if (!creating) return;
    const id = window.setTimeout(() => inputRef.current?.focus(), 0);
    return () => window.clearTimeout(id);
  }, [creating]);

  const menu =
    open && menuPos
      ? createPortal(
          <div
            ref={menuRef}
            style={{
              top: menuPos.top,
              left: menuPos.left,
              maxHeight: menuPos.maxHeight,
            }}
            className="fixed z-[80] w-56 overflow-y-auto rounded-lg bg-white py-1 text-[11px] shadow-lg ring-1 ring-zinc-200/80"
          >
            <p className="px-3 py-1.5 text-[10px] font-medium tracking-wide text-zinc-400 uppercase">
              Add To Folder
            </p>
            {folders.map((folder) => (
              <button
                key={folder.id}
                type="button"
                className="block w-full px-3 py-1.5 text-left text-zinc-700 hover:bg-zinc-50"
                style={{
                  paddingLeft: `${12 + Math.max(0, (folder.depth || 1) - 1) * 10}px`,
                }}
                onClick={() => {
                  void onAssign(folder.id);
                  setOpen(false);
                }}
              >
                {folder.name}
              </button>
            ))}
            {onCreateAndAssign ? (
              creating ? (
                <form
                  className="mx-2 mt-1 mb-1 flex items-center gap-1 rounded-md bg-zinc-50 px-2 py-1.5"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!name.trim() || saving) return;
                    setSaving(true);
                    void Promise.resolve(onCreateAndAssign(name.trim())).finally(
                      () => {
                        setSaving(false);
                        setCreating(false);
                        setName("");
                        setOpen(false);
                      },
                    );
                  }}
                >
                  <input
                    ref={inputRef}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Folder Name"
                    className="min-w-0 flex-1 bg-transparent text-[11px] text-zinc-800 outline-none placeholder:text-zinc-400"
                  />
                  <button
                    type="submit"
                    disabled={saving || !name.trim()}
                    className="text-[var(--accent)] disabled:opacity-40"
                    title="Create And Add"
                  >
                    {saving ? (
                      <Loader2 className="size-3.5 animate-spin" />
                    ) : (
                      <FolderPlus className="size-3.5" strokeWidth={1.75} />
                    )}
                  </button>
                </form>
              ) : (
                <button
                  type="button"
                  className="flex w-full items-center gap-1.5 px-3 py-1.5 text-left text-zinc-700 hover:bg-zinc-50"
                  onClick={() => setCreating(true)}
                >
                  <Plus className="size-3" strokeWidth={2} />
                  New Folder…
                </button>
              )
            ) : null}
            {onUnassign ? (
              <>
                <div className="my-1 h-px bg-zinc-100" />
                <button
                  type="button"
                  className="block w-full px-3 py-1.5 text-left text-zinc-700 hover:bg-zinc-50"
                  onClick={() => {
                    void onUnassign();
                    setOpen(false);
                  }}
                >
                  Remove From Folder
                </button>
              </>
            ) : null}
          </div>,
          document.body,
        )
      : null;

  return (
    <div ref={rootRef} className="relative">
      <button
        ref={btnRef}
        type="button"
        title="Add To Folder"
        aria-label="Add To Folder"
        disabled={disabled || selectedCount === 0}
        onClick={() => setOpen((v) => !v)}
        className={FOLDER_LABEL_BTN}
      >
        <FolderInput className="size-3.5 shrink-0" strokeWidth={1.75} />
        Add To Folder
      </button>
      {menu}
    </div>
  );
}

function FolderChip({
  active,
  onGrey = false,
  onClick,
  label,
  count,
  busy,
  menuOpen,
  onMenuOpenChange,
  onRename,
  onUngroup,
  onArchive,
}: {
  active: boolean;
  onGrey?: boolean;
  onClick: () => void;
  label: string;
  count: number;
  busy?: boolean;
  menuOpen?: boolean;
  onMenuOpenChange?: (open: boolean) => void;
  onRename?: () => void;
  onUngroup?: () => void;
  onArchive?: () => void;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [menuPos, setMenuPos] = useState<{
    top: number;
    left: number;
    maxHeight: number;
  } | null>(null);
  const hasActions = Boolean(onRename || onUngroup || onArchive);

  useEffect(() => {
    if (!menuOpen || !onMenuOpenChange) {
      const id = window.setTimeout(() => setMenuPos(null), 0);
      return () => window.clearTimeout(id);
    }
    function place() {
      const btn = btnRef.current;
      if (!btn) return;
      setMenuPos(placeAnchoredMenu(btn.getBoundingClientRect(), 152));
    }
    const id = window.setTimeout(place, 0);
    function onDown(e: PointerEvent) {
      const t = e.target as Node;
      if (rootRef.current?.contains(t) || menuRef.current?.contains(t)) return;
      onMenuOpenChange?.(false);
    }
    document.addEventListener("pointerdown", onDown);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.clearTimeout(id);
      document.removeEventListener("pointerdown", onDown);
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [menuOpen, onMenuOpenChange]);

  const menu =
    menuOpen && menuPos && hasActions
      ? createPortal(
          <div
            ref={menuRef}
            style={{
              top: menuPos.top,
              left: menuPos.left,
              maxHeight: menuPos.maxHeight,
            }}
            className="fixed z-[80] min-w-[9.5rem] overflow-y-auto rounded-lg bg-white py-1 text-[11px] shadow-lg ring-1 ring-zinc-200/80"
          >
            {onRename ? (
              <button
                type="button"
                className="block w-full px-3 py-1.5 text-left text-zinc-700 hover:bg-zinc-50"
                onClick={onRename}
              >
                Rename
              </button>
            ) : null}
            {onUngroup ? (
              <button
                type="button"
                className={`block w-full px-3 py-1.5 text-left hover:bg-zinc-50 ${
                  count === 0
                    ? "text-red-600 hover:bg-red-50"
                    : "text-zinc-700"
                }`}
                onClick={onUngroup}
              >
                {count === 0 ? "Delete Folder" : "Remove Folder"}
              </button>
            ) : null}
            {count > 0 && onArchive ? (
              <>
                <div className="my-1 h-px bg-zinc-100" />
                <button
                  type="button"
                  className="block w-full px-3 py-1.5 text-left text-zinc-700 hover:bg-zinc-50"
                  onClick={onArchive}
                >
                  Archive
                </button>
              </>
            ) : null}
          </div>,
          document.body,
        )
      : null;

  return (
    <div
      ref={rootRef}
      className={`group/bubble inline-flex h-7 shrink-0 items-center gap-0.5 rounded-full pl-2.5 pr-1 text-[11px] transition ${
        active
          ? "bg-[var(--accent-soft)] font-medium text-[var(--accent)]"
          : onGrey
            ? "bg-zinc-200 text-zinc-700 hover:bg-zinc-300/80 hover:text-zinc-900"
            : "bg-zinc-100/80 text-zinc-600 hover:bg-zinc-200/70 hover:text-zinc-900"
      }`}
    >
      <button
        type="button"
        onClick={onClick}
        className="inline-flex items-center gap-1.5 py-0.5 pr-1"
      >
        <span>{label}</span>
        <span
          className={active ? "text-[var(--accent-muted)]" : "text-zinc-400"}
        >
          {count}
        </span>
      </button>
      {hasActions ? (
        <button
          ref={btnRef}
          type="button"
          disabled={busy}
          title="Folder actions"
          aria-label="Folder actions"
          onClick={(e) => {
            e.stopPropagation();
            onMenuOpenChange?.(!menuOpen);
          }}
          className={`inline-flex size-5 items-center justify-center rounded-full transition disabled:opacity-50 ${
            menuOpen || active
              ? "text-[var(--accent-muted)] hover:bg-white/80 hover:text-[var(--accent)]"
              : "text-zinc-400 hover:bg-white/80 hover:text-zinc-700"
          }`}
        >
          {busy ? (
            <Loader2 className="size-2.5 animate-spin" />
          ) : (
            <MoreVertical className="size-3" strokeWidth={2} />
          )}
        </button>
      ) : null}
      {menu}
    </div>
  );
}
