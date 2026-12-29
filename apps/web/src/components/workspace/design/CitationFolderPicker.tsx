"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Bookmark, Check, ChevronDown, Folder } from "lucide-react";

import type {
  CitationsFolderViewId,
  LibraryFolder,
} from "@/lib/library-folders";
import {
  flattenOrderedLibraryFolders,
  folderLabel,
} from "@/lib/library-folders";

type DestValue = string | null;
type ViewValue = CitationsFolderViewId;

type Props = {
  folders: LibraryFolder[];
  compact?: boolean;
  /** Button label when closed. */
  buttonLabel?: string;
  /** Dest-mode menu heading. */
  destHeader?: string;
  /** Dest-mode: hide Unfiled (sources always file into a folder). */
  allowUnfiled?: boolean;
  icon?: "bookmark" | "folder";
  /** Stretch the trigger across its parent (Research AI left-pane ribbon). */
  fullWidth?: boolean;
  /** Open the menu above the button (bottom ribbons). */
  menuSide?: "down" | "up";
  /** Only list root folders (Research AI parent picker). */
  rootFoldersOnly?: boolean;
} & (
  | {
      mode: "dest";
      value: DestValue;
      onChange: (id: DestValue) => void;
    }
  | {
      mode: "view";
      value: ViewValue;
      onChange: (id: ViewValue) => void;
    }
);


export function CitationFolderPicker(props: Props) {
  const {
    folders,
    compact = false,
    buttonLabel = "Citations",
    destHeader = "New citations go to",
    allowUnfiled = true,
    icon = "bookmark",
    fullWidth = false,
    menuSide = "down",
    rootFoldersOnly = false,
  } = props;
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [menuPos, setMenuPos] = useState<{
    top?: number;
    bottom?: number;
    left?: number;
    right?: number;
    width?: number;
  } | null>(null);

  useEffect(() => {
    if (!open) {
      const t = window.setTimeout(() => setMenuPos(null), 0);
      return () => window.clearTimeout(t);
    }
    const id = window.setTimeout(() => {
      const btn = rootRef.current;
      if (!btn) return;
      const r = btn.getBoundingClientRect();
      if (menuSide === "up") {
        setMenuPos({
          bottom: window.innerHeight - r.top + 4,
          left: r.left,
          width: r.width,
        });
      } else if (fullWidth) {
        setMenuPos({
          top: r.bottom + 4,
          left: r.left,
          width: r.width,
        });
      } else {
        setMenuPos({
          top: r.bottom + 4,
          right: window.innerWidth - r.right,
        });
      }
    }, 0);
    const onDoc = (e: MouseEvent) => {
      const t = e.target as Node;
      if (rootRef.current?.contains(t) || menuRef.current?.contains(t)) return;
      setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => {
      window.clearTimeout(id);
      document.removeEventListener("mousedown", onDoc);
    };
  }, [open, menuSide, fullWidth]);

  const options = useMemo(() => {
    const all = flattenOrderedLibraryFolders(folders);
    if (!rootFoldersOnly) return all;
    return all
      .filter(({ folder }) => !folder.parentId)
      .map((row) => ({ ...row, depth: 0 }));
  }, [folders, rootFoldersOnly]);

  const currentLabel = (() => {
    if (props.mode === "view" && props.value === "all") return "All Citations";
    if (
      (props.mode === "view" && props.value === "unfiled") ||
      (props.mode === "dest" && props.value == null && allowUnfiled)
    ) {
      return "Unfiled";
    }
    const id = props.value;
    const hit = folders.find((f) => f.id === id);
    if (hit) return folderLabel(hit);
    return allowUnfiled ? "Unfiled" : "Choose folder";
  })();

  function pick(id: DestValue | ViewValue) {
    if (props.mode === "dest") {
      props.onChange(id === "all" || id === "unfiled" ? null : id);
    } else {
      props.onChange(id === null ? "unfiled" : id);
    }
    setOpen(false);
  }

  const isCurrent = (id: DestValue | ViewValue) => {
    if (props.mode === "dest") {
      if (id === "unfiled" || id == null) return props.value == null;
      return props.value === id;
    }
    if (id == null) return props.value === "unfiled";
    return props.value === id;
  };

  const rowCls = (on: boolean) =>
    `flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-[11px] ${
      on
        ? "bg-zinc-100 font-semibold text-zinc-900"
        : "text-zinc-800 hover:bg-zinc-50"
    }`;

  const menu =
    open && menuPos
      ? createPortal(
          <div
            ref={menuRef}
            style={{
              top: menuPos.top,
              bottom: menuPos.bottom,
              left: menuPos.left,
              right: menuPos.right,
              width: menuPos.width,
            }}
            className={`no-scrollbar fixed z-[80] max-h-80 overflow-y-auto rounded-lg border border-zinc-200 bg-white py-1 shadow-lg ${
              menuPos.width
                ? "max-w-none"
                : "w-72 max-w-[min(18rem,calc(100vw-2rem))]"
            }`}
          >
            {props.mode === "dest" ? (
              <div className="px-2.5 py-1 text-[9px] font-semibold tracking-wide text-zinc-400 uppercase">
                {destHeader}
              </div>
            ) : null}
            {props.mode === "view" ? (
              <button
                type="button"
                className={rowCls(isCurrent("all"))}
                onClick={() => pick("all")}
              >
                <span className="min-w-0 flex-1 truncate">All Citations</span>
                {isCurrent("all") ? (
                  <Check className="size-3 shrink-0" strokeWidth={2} />
                ) : null}
              </button>
            ) : null}
            {allowUnfiled ? (
              <button
                type="button"
                className={rowCls(isCurrent("unfiled"))}
                onClick={() => pick("unfiled")}
              >
                <span className="min-w-0 flex-1 truncate">Unfiled</span>
                {isCurrent("unfiled") ? (
                  <Check className="size-3 shrink-0" strokeWidth={2} />
                ) : null}
              </button>
            ) : null}
            {options.length ? (
              <div className="my-1 border-t border-zinc-100" />
            ) : null}
            {options.map(({ folder: f, depth }) => (
              <button
                key={f.id}
                type="button"
                className={rowCls(isCurrent(f.id))}
                style={{ paddingLeft: 10 + depth * 12 }}
                onClick={() => pick(f.id)}
              >
                <span className="min-w-0 flex-1 truncate" title={folderLabel(f)}>
                  {folderLabel(f)}
                </span>
                {isCurrent(f.id) ? (
                  <Check className="size-3 shrink-0" strokeWidth={2} />
                ) : null}
              </button>
            ))}
          </div>,
          document.body,
        )
      : null;

  return (
    <div ref={rootRef} className={`relative shrink-0 ${fullWidth ? "w-full" : ""}`}>
      <button
        type="button"
        title={`${buttonLabel}: ${currentLabel}`}
        onClick={() => setOpen((v) => !v)}
        className={`inline-flex h-7 items-center gap-0.5 rounded-md px-2 text-[11px] font-semibold ${
          fullWidth ? "w-full max-w-none justify-between" : "max-w-[14rem]"
        } ${
          open
            ? "bg-zinc-100 text-zinc-900"
            : "text-zinc-700 hover:bg-zinc-100 hover:text-zinc-950"
        }`}
      >
        <span className="flex min-w-0 items-center gap-0.5">
          {icon === "folder" ? (
            <Folder className="size-3.5 shrink-0" strokeWidth={2} />
          ) : (
            <Bookmark className="size-3.5 shrink-0" strokeWidth={2} />
          )}
          <span className="truncate">
            {compact ? buttonLabel : currentLabel}
          </span>
        </span>
        <ChevronDown className="size-3 shrink-0 opacity-60" strokeWidth={2} />
      </button>
      {menu}
    </div>
  );
}
