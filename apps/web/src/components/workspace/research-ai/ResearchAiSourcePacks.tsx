"use client";

import {
  BookOpen,
  ExternalLink,
  FileText,
  GripVertical,
  X,
} from "lucide-react";
import type { DragEvent as ReactDragEvent } from "react";

import {
  RESEARCH_BUNDLE_DRAG,
  isResearchCardPreviewing,
  stripMarkdownBold,
  bundleMediaIconClass,
  type ResearchPreviewing,
  type ResearchQuestionPack,
  type ResearchSourceCard,
} from "@/lib/research-ai";
import { titleCaseHeading } from "@/lib/title-case";

export type ResearchDragPayload = {
  bundleId: string;
  title: string;
  url?: string;
  mediaKind?: string;
};

function MediaGlyph({
  kind,
  className,
}: {
  kind?: string;
  className?: string;
}) {
  const size = (className || "size-3.5 shrink-0")
    .replace(/\btext-\S+/g, "")
    .trim();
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

function hostOf(url?: string): string {
  if (!url) return "";
  return url.replace(/^https?:\/\//i, "").replace(/\/$/, "");
}

/** Compact drag ghost so the whole source card is not the preview. */
export function startResearchSourceDrag(
  e: ReactDragEvent,
  payload: ResearchDragPayload,
) {
  const dt = e.dataTransfer;
  dt.setData(RESEARCH_BUNDLE_DRAG, payload.bundleId);
  dt.setData("text/plain", payload.url || payload.title);
  if (payload.url) dt.setData("text/uri-list", payload.url);
  dt.effectAllowed = "copy";

  const ghost = document.createElement("div");
  ghost.setAttribute("aria-hidden", "true");
  ghost.style.cssText = [
    "position:absolute",
    "top:-1200px",
    "left:0",
    "display:flex",
    "align-items:center",
    "gap:8px",
    "max-width:260px",
    "padding:8px 10px",
    "border-radius:12px",
    "border:1px solid #e4e4e7",
    "background:#fff",
    "box-shadow:0 10px 28px rgba(0,0,0,.14)",
    "font:600 12px/1.25 ui-sans-serif, system-ui, sans-serif",
    "color:#18181b",
    "pointer-events:none",
    "z-index:9999",
  ].join(";");

  const bar = document.createElement("span");
  bar.style.cssText =
    "width:3px;height:26px;border-radius:2px;background:#7c6bc7;flex-shrink:0";
  ghost.appendChild(bar);

  const col = document.createElement("div");
  col.style.cssText = "min-width:0;overflow:hidden";
  const title = document.createElement("div");
  title.style.cssText = "white-space:nowrap;overflow:hidden;text-overflow:ellipsis";
  title.textContent = payload.title || "Source";
  col.appendChild(title);
  const host = hostOf(payload.url);
  if (host) {
    const sub = document.createElement("div");
    sub.style.cssText =
      "margin-top:1px;font:500 10px/1.2 ui-sans-serif, system-ui, sans-serif;color:#a1a1aa;white-space:nowrap;overflow:hidden;text-overflow:ellipsis";
    sub.textContent = host;
    col.appendChild(sub);
  }
  ghost.appendChild(col);
  document.body.appendChild(ghost);
  dt.setDragImage(ghost, 16, 16);
  const cleanup = () => ghost.remove();
  e.currentTarget.addEventListener("dragend", cleanup, { once: true });
  window.setTimeout(cleanup, 2500);
}

/** Compact chip shown in the composer when a source is focused. */
export function ResearchComposerSourceChip({
  title,
  url,
  mediaKind,
  onClear,
}: {
  title: string;
  url?: string;
  mediaKind?: string;
  onClear?: () => void;
}) {
  const host = hostOf(url);
  return (
    <div className="mb-1.5 flex w-1/2 min-w-0 items-center gap-2 rounded-xl border border-[var(--accent)]/30 bg-[var(--accent-soft)] px-2 py-1.5">
      <MediaGlyph kind={mediaKind} className="size-3.5 shrink-0 text-[var(--accent)]" />
      <div className="min-w-0 flex-1">
        <div className="truncate text-[12px] font-semibold leading-4 text-zinc-900">
          {title}
        </div>
        {host ? (
          <div className="truncate text-[10px] leading-3 text-zinc-500">{host}</div>
        ) : null}
      </div>
      {onClear ? (
        <button
          type="button"
          title="Stop asking this source"
          onClick={onClear}
          className="inline-flex size-5 shrink-0 items-center justify-center rounded-md text-zinc-500 hover:bg-white hover:text-zinc-800"
        >
          <X className="size-3" strokeWidth={2} />
        </button>
      ) : null}
    </div>
  );
}

/**
 * First-pass answer: 5–7 source cards per asked question.
 */
export function ResearchAiSourcePacks({
  packs,
  onOpenSource,
  focusedBundleId,
  previewing,
  animate = false,
}: {
  packs: ResearchQuestionPack[];
  onOpenSource?: (bundleId: string) => void;
  focusedBundleId?: string | null;
  previewing?: ResearchPreviewing | null;
  animate?: boolean;
}) {
  const shown = packs.filter((p) => p.sources.length);
  if (!shown.length) return null;
  const multi = shown.length > 1;
  return (
    <div className="flex flex-col gap-8">
      {shown.map((pack, pi) => (
        <section
          key={`${pack.query}-${pi}`}
          className={animate ? "research-ai-block-enter" : undefined}
          style={
            animate ? { animationDelay: `${Math.min(pi, 6) * 120}ms` } : undefined
          }
        >
          {multi ? (
            <h2 className="mb-2 text-[14px] font-semibold tracking-tight text-zinc-900">
              {titleCaseHeading(pack.query)}
            </h2>
          ) : null}
          <ul className="flex flex-col gap-3">
            {pack.sources.map((card) => {
              const viewing = isResearchCardPreviewing(card, previewing);
              const inChat = !viewing && focusedBundleId === card.bundleId;
              return (
                <li key={card.bundleId}>
                  <article
                    draggable
                    aria-current={viewing ? "true" : undefined}
                    onDragStart={(e) => startResearchSourceDrag(e, card)}
                    className={`cursor-grab rounded-xl border px-3 py-2 active:cursor-grabbing ${
                      viewing
                        ? "border-[var(--accent)] bg-[var(--accent-soft)] accent-ring"
                        : inChat
                          ? "border-[var(--accent)]/40 bg-zinc-50/70 ring-1 ring-[var(--accent)]/20"
                          : "border-zinc-200 bg-zinc-50/70"
                    }`}
                  >
                    <div className="grid grid-cols-[14px_14px_minmax(0,1fr)_auto] items-start gap-x-2">
                      <GripVertical
                        className="col-start-1 row-start-1 mt-0.5 size-3.5 text-zinc-300"
                        strokeWidth={2}
                        aria-hidden
                      />
                      <span className="col-start-2 row-start-1 flex h-5 items-center justify-center">
                        <MediaGlyph kind={card.mediaKind} />
                      </span>
                      <div className="col-start-3 row-start-1 min-w-0">
                        <button
                          type="button"
                          onClick={() => onOpenSource?.(card.bundleId)}
                          className="block w-full truncate text-left text-[13px] font-semibold leading-5 text-zinc-900 hover:underline"
                        >
                          {titleCaseHeading(card.title)}
                        </button>
                        {card.url ? (
                          <div className="truncate text-[10px] leading-3 text-zinc-400">
                            {hostOf(card.url)}
                          </div>
                        ) : null}
                      </div>
                      <div className="col-start-4 row-start-1 flex h-5 items-center">
                        {card.url ? (
                          <a
                            href={card.url}
                            target="_blank"
                            rel="noreferrer"
                            title="Open in new tab"
                            onClick={(e) => e.stopPropagation()}
                            className="inline-flex size-5 shrink-0 items-center justify-center rounded text-zinc-400 hover:bg-white hover:text-zinc-700"
                          >
                            <ExternalLink className="size-3.5" strokeWidth={2} />
                          </a>
                        ) : null}
                      </div>
                      <p className="col-start-3 row-start-2 mt-1.5 text-[13px] leading-[1.5] text-zinc-800">
                        {stripMarkdownBold(card.summary)}
                      </p>
                    </div>
                  </article>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
