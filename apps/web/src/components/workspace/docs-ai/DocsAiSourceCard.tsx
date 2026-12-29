"use client";

import { FileText, Globe, Loader2 } from "lucide-react";

import {
  isDocumentKind,
  sourceOpenUrl,
  type DocsAiSource,
} from "@/lib/docs-ai";

type Props = {
  source: DocsAiSource;
  column: "candidates" | "selected";
  onSelect?: () => void;
  onOpenExternal: () => void;
  /** Open the ready Bundle reader for this Selected source. */
  onOpenBundle?: () => void;
  draggable?: boolean;
  onDragStart?: () => void;
  onDragEnd?: () => void;
  onDrop?: () => void;
  checked?: boolean;
  onCheckedChange?: (checked: boolean) => void;
  /** Outline when this source already has a ready Bundle. */
  bundled?: boolean;
  /** Visual cue while auto-bundling. */
  bundling?: boolean;
};

export function DocsAiSourceCard({
  source,
  column,
  onSelect,
  onOpenExternal,
  onOpenBundle,
  draggable,
  onDragStart,
  onDragEnd,
  onDrop,
  checked = false,
  onCheckedChange,
  bundled = false,
  bundling = false,
}: Props) {
  const doc = isDocumentKind(source.kind);
  const canOpen = Boolean(sourceOpenUrl(source));
  const sub =
    source.uploadFilename || source.finalUrl || source.pageUrl || "";
  const titleLooksLikeUrl =
    Boolean(sub) &&
    (source.title === sub ||
      source.title.startsWith("http://") ||
      source.title.startsWith("https://"));

  function onTitleClick() {
    if (column === "candidates" && onSelect) {
      onSelect();
      return;
    }
    if (onOpenBundle) {
      onOpenBundle();
      return;
    }
    if (canOpen) onOpenExternal();
  }

  return (
    <div
      draggable={draggable && !bundling}
      onDragStart={(e) => {
        e.dataTransfer.setData("text/docs-ai-source", source.id);
        e.dataTransfer.setData("text/docs-ai-from", column);
        onDragStart?.();
      }}
      onDragEnd={() => onDragEnd?.()}
      onDragOver={(e) => {
        e.preventDefault();
      }}
      onDrop={(e) => {
        e.preventDefault();
        onDrop?.();
      }}
      className={`group flex items-start gap-2 rounded-md border px-2 py-1.5 text-left shadow-sm transition-colors ${
        bundling
          ? "border-[var(--accent)]/50 bg-[var(--accent-soft)]/50 ring-1 ring-[var(--accent)]/20"
          : bundled
            ? "border-[var(--accent)]/45 bg-zinc-50 ring-1 ring-[var(--accent)]/15"
            : doc
              ? "border-amber-200/90 bg-amber-50/70"
              : "border-zinc-200/90 bg-zinc-50"
      }`}
    >
      {onCheckedChange ? (
        <label className="flex h-4 shrink-0 cursor-pointer items-center">
          <input
            type="checkbox"
            checked={checked}
            onChange={(e) => onCheckedChange(e.target.checked)}
            className="size-3.5 rounded-[3px] border-zinc-200 bg-zinc-50 text-zinc-300 accent-zinc-300"
            onClick={(e) => e.stopPropagation()}
          />
        </label>
      ) : null}
      <span className="flex h-4 w-4 shrink-0 items-center justify-center">
        {bundling ? (
          <Loader2
            className="size-4 text-[var(--accent)]"
            strokeWidth={1.75}
          />
        ) : doc ? (
          <FileText className="size-4 text-amber-700" strokeWidth={1.75} />
        ) : (
          <Globe className="size-4 text-teal-500" strokeWidth={1.75} />
        )}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 items-center gap-1.5">
          <button
            type="button"
            className="min-w-0 flex-1 truncate text-left text-[11px] font-medium leading-snug text-zinc-900 hover:underline"
            title={
              column === "candidates"
                ? "Add to Selected"
                : onOpenBundle
                  ? "Open Bundle"
                  : canOpen
                    ? "Open"
                    : source.title
            }
            onClick={onTitleClick}
          >
            {source.title}
          </button>
          {bundling ? (
            <span className="inline-flex h-4 shrink-0 items-center rounded px-1 text-[9px] font-semibold uppercase tracking-wide bg-[var(--accent-soft)] text-[var(--accent)]">
              Bundling…
            </span>
          ) : bundled ? (
            <span className="inline-flex h-4 shrink-0 items-center rounded px-1 text-[9px] font-semibold uppercase tracking-wide bg-[var(--accent-soft)] text-[var(--accent)]">
              Bundled
            </span>
          ) : null}
        </div>
        {sub && !titleLooksLikeUrl ? (
          <button
            type="button"
            className="mt-0.5 block w-full truncate text-left text-[10px] text-sky-700 hover:underline"
            title={canOpen ? "Open in new browser tab" : sub}
            disabled={!canOpen}
            onClick={(e) => {
              e.stopPropagation();
              if (canOpen) onOpenExternal();
            }}
          >
            {sub}
          </button>
        ) : null}
      </div>
    </div>
  );
}
