"use client";

import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Search, X } from "lucide-react";

import {
  StyleFolderBar,
  type StyleFolderOption,
} from "@/components/home/style/StyleFolderBar";
import { styleTitleCase } from "@/lib/style-title-case";

export function StyleMoreDialog({
  title,
  onClose,
  search,
  onSearch,
  folders,
  folder,
  onFolder,
  children,
  headerEnd,
}: {
  title: string;
  onClose: () => void;
  search: string;
  onSearch: (q: string) => void;
  folders?: StyleFolderOption[];
  folder?: string;
  onFolder?: (id: string) => void;
  children: ReactNode;
  headerEnd?: ReactNode;
}) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    const id = window.setTimeout(() => setMounted(true), 0);
    return () => window.clearTimeout(id);
  }, []);
  if (!mounted) return null;
  return createPortal(
    <div
      className="fixed inset-0 z-[400] flex items-center justify-center bg-zinc-900/25 p-4 backdrop-blur-[3px]"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-label={title}
        className="flex h-[min(520px,82vh)] w-[min(760px,94vw)] flex-col overflow-hidden rounded-lg border border-zinc-200 bg-white shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="flex items-center justify-between gap-2 border-b border-zinc-100 px-3 py-2">
          <p className="text-[12px] font-semibold text-zinc-900">{title}</p>
          <div className="flex items-center gap-1">
            {headerEnd}
            <button
              type="button"
              className="rounded p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
              onClick={onClose}
              aria-label="Close"
            >
              <X className="size-3.5" />
            </button>
          </div>
        </header>
        <div className="space-y-2 border-b border-zinc-100 px-3 py-2">
          <label className="flex items-center gap-1.5 rounded-md border border-zinc-200 bg-white px-2 py-1">
            <Search className="size-3 shrink-0 text-zinc-400" />
            <input
              value={search}
              onChange={(e) => onSearch(e.target.value)}
              placeholder={styleTitleCase("Search")}
              className="w-full bg-transparent text-[12px] text-zinc-800 outline-none placeholder:text-zinc-400"
            />
          </label>
          {folders && onFolder && folder != null ? (
            <StyleFolderBar
              folders={folders}
              value={folder}
              onChange={onFolder}
              compact
            />
          ) : null}
        </div>
        <div className="no-scrollbar min-h-0 flex-1 overflow-y-auto p-3 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {children}
        </div>
        <div className="border-t border-zinc-100 px-3 py-1.5">
          <a
            href="/home/style"
            className="text-[10px] font-medium text-zinc-600 hover:text-zinc-900"
          >
            {styleTitleCase("Open Style Library")}
          </a>
        </div>
      </div>
    </div>,
    document.body,
  );
}
