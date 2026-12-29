"use client";

import {
  BookOpen,
  Check,
  ExternalLink,
  FileText,
  GitBranch,
  Loader2,
  PanelRight,
  X,
} from "lucide-react";

import type {
  ResearchCandidate,
  ResearchCandidateDeck,
  ResearchPreviewing,
} from "@/lib/research-ai";
import {
  cleanCandidateSnippet,
  isResearchCardPreviewing,
  bundleMediaIconClass,
} from "@/lib/research-ai";
import { titleCaseHeading } from "@/lib/title-case";

export type DeckBusy = "bundle" | "findMore" | "traverse" | "summarize" | null;
export type CardBusyKind = "bundle" | "traverse";

function hostOf(url?: string): string {
  if (!url) return "";
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url.replace(/^https?:\/\//i, "").replace(/\/$/, "").split("/")[0] || "";
  }
}

function formatPublished(raw?: string): string | undefined {
  const t = (raw || "").trim();
  if (!t) return undefined;
  const ms = Date.parse(t);
  if (Number.isFinite(ms)) {
    return new Date(ms).toLocaleDateString(undefined, {
      year: "numeric",
      month: "short",
      day: "numeric",
    });
  }
  return t.slice(0, 32);
}

function MediaGlyph({ kind }: { kind?: string }) {
  const color = bundleMediaIconClass(
    kind === "pdf" ? "pdf" : "webpage",
  );
  if (kind === "pdf" || kind === "document" || kind === "text") {
    return (
      <FileText
        className={`size-3.5 shrink-0 ${kind === "pdf" ? bundleMediaIconClass("pdf") : "text-zinc-600"}`}
        strokeWidth={1.75}
      />
    );
  }
  return (
    <BookOpen
      className={`size-3.5 shrink-0 ${color}`}
      strokeWidth={1.75}
    />
  );
}

function CandidateCard({
  card,
  checked,
  viewing,
  inSources,
  disabled,
  cardBusy,
  nested,
  onToggle,
  onAdd,
  onPreview,
  onTraverse,
  onDismiss,
}: {
  card: ResearchCandidate;
  checked: boolean;
  viewing?: boolean;
  inSources: boolean;
  disabled?: boolean;
  cardBusy?: CardBusyKind | null;
  nested?: boolean;
  onToggle: () => void;
  onAdd: () => void;
  onPreview?: () => void;
  onTraverse?: () => void;
  onDismiss?: () => void;
}) {
  const host = hostOf(card.url);
  const published = formatPublished(card.published);
  const kindLabel = card.kind === "pdf" ? "PDF" : "Web";
  const title = titleCaseHeading(card.title || "Source");
  const snippet = cleanCandidateSnippet(card.snippet);
  const bundling = cardBusy === "bundle";
  const traversing = cardBusy === "traverse";
  return (
    <article
      aria-current={viewing ? "true" : undefined}
      className={`rounded-xl border px-3 py-2 ${
        nested ? "ml-5" : ""
      } ${
        viewing
          ? "border-[var(--accent)] bg-[var(--accent-soft)] accent-ring"
          : checked
            ? "border-[var(--accent)]/40 bg-zinc-50/70 ring-1 ring-[var(--accent)]/20"
            : "border-zinc-200 bg-zinc-50/70"
      } ${!viewing && traversing ? "ring-1 ring-zinc-300" : ""}`}
    >
      <div className="grid grid-cols-[18px_14px_minmax(0,1fr)_auto] items-start gap-x-2">
        <button
          type="button"
          role="checkbox"
          aria-checked={checked}
          aria-label={`Select ${title}`}
          disabled={disabled}
          onClick={(e) => {
            e.stopPropagation();
            onToggle();
          }}
          className="col-start-1 row-start-1 mt-0.5 inline-flex size-3.5 items-center justify-center rounded-[3px] border border-zinc-200 bg-zinc-100 text-zinc-500 hover:bg-zinc-200"
        >
          {checked ? <Check className="size-2.5" strokeWidth={3} /> : null}
        </button>
        <span className="col-start-2 row-start-1 flex h-5 items-center justify-center">
          <MediaGlyph kind={card.kind} />
        </span>
        <div className="col-start-3 row-start-1 min-w-0">
          <div className="truncate text-[13px] font-semibold leading-5 text-zinc-900">
            {title}
          </div>
          <div className="flex min-w-0 items-center gap-1.5 text-[10px] leading-3 text-zinc-400">
            {host ? <span className="truncate">{host}</span> : null}
            <span className="shrink-0 rounded bg-zinc-200/80 px-1 py-px font-medium uppercase tracking-wide text-zinc-500">
              {kindLabel}
            </span>
            {published ? <span className="shrink-0">{published}</span> : null}
          </div>
        </div>
        <div className="col-start-4 row-start-1 flex items-center justify-end gap-0.5">
          {!inSources ? (
            <button
              type="button"
              title="Add to Sources"
              disabled={disabled || bundling}
              onClick={(e) => {
                e.stopPropagation();
                onAdd();
              }}
              className="mr-0.5 inline-flex h-5 shrink-0 items-center rounded-full bg-zinc-900 px-1.5 text-[10px] font-semibold text-white hover:bg-zinc-800 disabled:opacity-40"
            >
              {bundling ? "Adding…" : "Add"}
            </button>
          ) : null}
          <button
            type="button"
            title="Open bundle"
            onClick={(e) => {
              e.stopPropagation();
              onPreview?.();
            }}
            className="inline-flex size-5 shrink-0 items-center justify-center rounded text-zinc-400 hover:bg-white hover:text-zinc-700"
          >
            {bundling ? (
              <Loader2 className="size-3.5 animate-spin" strokeWidth={2} />
            ) : (
              <PanelRight className="size-3.5" strokeWidth={2} />
            )}
          </button>
          {card.url ? (
            <button
              type="button"
              title={card.traverseNote || "Traverse this page"}
              disabled={traversing}
              onClick={(e) => {
                e.stopPropagation();
                onTraverse?.();
              }}
              className="inline-flex size-5 shrink-0 items-center justify-center rounded text-zinc-400 hover:bg-white hover:text-zinc-700 disabled:opacity-30"
            >
              {traversing ? (
                <Loader2 className="size-3.5 animate-spin" strokeWidth={2} />
              ) : (
                <GitBranch className="size-3.5" strokeWidth={2} />
              )}
            </button>
          ) : null}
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
          <button
            type="button"
            title="Remove from this chat"
            onClick={(e) => {
              e.stopPropagation();
              onDismiss?.();
            }}
            className="inline-flex size-5 shrink-0 items-center justify-center rounded text-zinc-400 hover:bg-white hover:text-zinc-700"
          >
            <X className="size-3.5" strokeWidth={2} />
          </button>
        </div>
        {snippet ? (
          <p className="relative col-start-3 row-start-2 mt-1.5 line-clamp-3 text-[13px] leading-[1.5] text-zinc-800">
            {snippet}
            <span
              aria-hidden
              className={`pointer-events-none absolute bottom-0 right-0 h-[1.5em] w-7 bg-gradient-to-r from-transparent ${
                viewing ? "to-[var(--accent-soft)]" : "to-zinc-50"
              }`}
            />
          </p>
        ) : null}
        {card.traverseNote ? (
          <p className="col-start-3 mt-1.5 text-[11px] leading-4 text-zinc-500">
            {card.traverseNote}
          </p>
        ) : null}
      </div>
    </article>
  );
}

function TraverseCue() {
  return (
    <div className="ml-5 rounded-xl border border-dashed border-zinc-200 bg-zinc-50/50 px-3 py-2">
      <div className="flex items-center gap-2 text-[11px] text-zinc-500">
        <Loader2 className="size-3.5 animate-spin" strokeWidth={2} />
        Finding pages on this site…
      </div>
      <div className="mt-2 space-y-1.5">
        <div className="h-2.5 w-4/5 animate-pulse rounded bg-zinc-200/80" />
        <div className="h-2.5 w-3/5 animate-pulse rounded bg-zinc-200/70" />
      </div>
    </div>
  );
}

/**
 * Discover deck: select Bundles into Sources; Traverse finds child pages.
 */
export function ResearchAiPickDeck({
  deck,
  disabled = false,
  cardBusy,
  selectedIds,
  previewing,
  onToggleSelect,
  onBundle,
  onPreview,
  onTraverse,
  onDismiss,
}: {
  deck: ResearchCandidateDeck;
  disabled?: boolean;
  cardBusy?: Record<string, CardBusyKind>;
  selectedIds?: string[];
  previewing?: ResearchPreviewing | null;
  onToggleSelect?: (card: ResearchCandidate) => void;
  onBundle?: (ids: string[]) => void;
  onPreview?: (card: ResearchCandidate) => void;
  onTraverse?: (card: ResearchCandidate) => void;
  onDismiss?: (card: ResearchCandidate) => void;
}) {
  const committed = new Set(deck.committedIds || []);
  const checked = new Set(selectedIds || []);

  return (
    <ul className="flex flex-col gap-3">
      {deck.candidates.map((card) => {
        const inSources = committed.has(card.id) || Boolean(card.bundleId);
        const traversing = cardBusy?.[card.id] === "traverse";
        return (
          <li key={card.id} className="flex flex-col gap-2">
            <CandidateCard
              card={card}
              checked={checked.has(card.id)}
              viewing={isResearchCardPreviewing(card, previewing)}
              inSources={inSources}
              nested={Boolean(card.parentUrl)}
              disabled={disabled}
              cardBusy={cardBusy?.[card.id] || null}
              onToggle={() => onToggleSelect?.(card)}
              onAdd={() => {
                if (!inSources) onBundle?.([card.id]);
              }}
              onPreview={() => onPreview?.(card)}
              onTraverse={() => onTraverse?.(card)}
              onDismiss={() => onDismiss?.(card)}
            />
            {traversing ? <TraverseCue /> : null}
          </li>
        );
      })}
    </ul>
  );
}
