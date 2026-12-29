"use client";

import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from "react";
import { ArrowUp, BookOpen } from "lucide-react";

import type {
  ResearchCandidate,
  ResearchChatCitation,
  ResearchChatMessage,
  ResearchPreviewing,
} from "@/lib/research-ai";
import { RESEARCH_BUNDLE_DRAG } from "@/lib/research-ai";
import { ResearchAiAnswerBody } from "@/components/workspace/research-ai/ResearchAiAnswerBody";
import { ResearchAiFacetProgress } from "@/components/workspace/research-ai/ResearchAiFacetProgress";
import {
  ResearchAiPickDeck,
} from "@/components/workspace/research-ai/ResearchAiPickDeck";
import { ResearchAiSourcePacks, ResearchComposerSourceChip } from "@/components/workspace/research-ai/ResearchAiSourcePacks";
import type { ResearchFacetProgress } from "@/lib/research-ai/web-collect";

/** Canned deck intros — hide so the pick cards stand on their own. */
function isResearchDeckHint(text: string): boolean {
  const t = text.trim().toLowerCase();
  if (!t) return false;
  return (
    t.startsWith("here's what we found") ||
    t.startsWith("here's what that page links to") ||
    t.includes("check a page to add") ||
    t.includes("check pages to add them to sources")
  );
}

/** Chat list scrollTop — survives leaving Map / Storymap and coming back. */
const researchAiChatScrollByKey = new Map<string, number>();

type Props = {
  messages: ResearchChatMessage[];
  busy: boolean;
  /** Shown while busy (e.g. Searching the web… / Bundling… / Thinking…). */
  statusLabel?: string;
  draft: string;
  onDraftChange: (v: string) => void;
  onSend: (text?: string) => void;
  preferGov: boolean;
  preferPdfs: boolean;
  researchEffort: "quick" | "standard" | "deep";
  onFiltersChange: (next: {
    preferGov?: boolean;
    preferPdfs?: boolean;
    researchEffort?: "quick" | "standard" | "deep";
  }) => void;
  sourcesLabel: string;
  onCiteClick?: (c: ResearchChatCitation) => void;
  empty?: boolean;
  /** Drop / paste a URL into the composer → Bundle into Sources. */
  onAddUrlAsSource?: (url: string) => void;
  /** Message id to typewriter-animate (newest assistant answer). */
  animateMessageId?: string | null;
  /** User bubble to play the enter animation (this send only — not on tab return). */
  enterUserId?: string | null;
  /** Persist/restore chat scroll across workspace tab switches. */
  scrollKey?: string;
  /** Live research facet checklist during Web Search. */
  facets?: ResearchFacetProgress[];
  onOpenSource?: (bundleId: string) => void;
  /** Drop a Sources-pane Bundle (or URL) onto the composer. */
  onDropBundle?: (bundleId: string) => void;
  sourceTitle?: (bundleId: string) => string;
  focusedSource?: {
    id: string;
    title: string;
    url?: string;
    mediaKind?: string;
  } | null;
  onClearFocus?: () => void;
  onBundleDeck?: (messageId: string, candidateIds: string[]) => void;
  onPreviewCandidate?: (card: ResearchCandidate) => void;
  onTraverseCandidate?: (messageId: string, card: ResearchCandidate) => void;
  onDismissCandidate?: (messageId: string, card: ResearchCandidate) => void;
  onDeleteSelected?: (messageId: string, candidateIds: string[]) => void;
  cardBusy?: Record<string, "bundle" | "traverse">;
  /** The Bundle / page open in the side preview — matching chat cards get a purple ring. */
  previewing?: ResearchPreviewing | null;
};

/**
 * Cursor-style chat: full-width column, user prompts in bubbles,
 * assistant answers as bare text on the surface (no bubble).
 * Discover filters sit below the composer (Prefer .gov | Prefer PDFs).
 */
export function ResearchAiChatColumn({
  messages,
  busy,
  statusLabel,
  draft,
  onDraftChange,
  onSend,
  preferGov,
  preferPdfs,
  researchEffort,
  onFiltersChange,
  sourcesLabel,
  onCiteClick,
  empty,
  onAddUrlAsSource,
  animateMessageId,
  enterUserId,
  scrollKey,
  facets,
  onOpenSource,
  onDropBundle,
  sourceTitle,
  focusedSource,
  onClearFocus,
  onBundleDeck,
  onPreviewCandidate,
  onTraverseCandidate,
  onDismissCandidate,
  onDeleteSelected,
  cardBusy,
  previewing,
}: Props) {
  const lastUserRef = useRef<HTMLDivElement>(null);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const restoredKeyRef = useRef<string | null>(null);
  const lastUserSeenRef = useRef<string | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [deckSel, setDeckSel] = useState<{
    messageId: string;
    ids: string[];
  }>({ messageId: "", ids: [] });
  const hasChat = messages.length > 0;
  const lastUserId = (() => {
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      if (messages[i]?.role === "user") return messages[i]!.id;
    }
    return null;
  })();

  useEffect(() => {
    const t = window.setTimeout(() => {
      textareaRef.current?.focus();
    }, 0);
    return () => window.clearTimeout(t);
  }, [hasChat]);

  useLayoutEffect(() => {
    const key = scrollKey || "";
    const el = scrollerRef.current;
    if (!el || restoredKeyRef.current === key) return;
    restoredKeyRef.current = key;
    const saved = key ? researchAiChatScrollByKey.get(key) : undefined;
    if (typeof saved === "number") {
      el.scrollTop = saved;
      lastUserSeenRef.current = lastUserId;
      return;
    }
    lastUserRef.current?.scrollIntoView({ behavior: "auto", block: "start" });
    lastUserSeenRef.current = lastUserId;
  }, [scrollKey, lastUserId, hasChat]);

  useEffect(() => {
    const el = scrollerRef.current;
    const key = scrollKey || "";
    if (!el || !key) return;
    const onScroll = () => {
      researchAiChatScrollByKey.set(key, el.scrollTop);
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      researchAiChatScrollByKey.set(key, el.scrollTop);
      el.removeEventListener("scroll", onScroll);
    };
  }, [scrollKey, hasChat]);

  useEffect(() => {
    if (!lastUserId) return;
    const prev = lastUserSeenRef.current;
    if (prev === lastUserId) return;
    lastUserSeenRef.current = lastUserId;
    if (prev == null) return;
    const t = window.setTimeout(() => {
      lastUserRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
    }, 50);
    return () => window.clearTimeout(t);
  }, [lastUserId]);

  const filterChips = (
    <div className="flex items-center gap-1">
      <button
        type="button"
        title="Uprank .gov, .edu, and agency hosts"
        aria-pressed={preferGov}
        onClick={() => onFiltersChange({ preferGov: !preferGov })}
        className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
          preferGov
            ? "bg-[var(--accent-soft)] text-zinc-800"
            : "text-zinc-500 hover:text-zinc-800"
        }`}
      >
        Prefer .gov
      </button>
      <button
        type="button"
        title="Uprank PDFs and document URLs"
        aria-pressed={preferPdfs}
        onClick={() => onFiltersChange({ preferPdfs: !preferPdfs })}
        className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
          preferPdfs
            ? "bg-[var(--accent-soft)] text-zinc-800"
            : "text-zinc-500 hover:text-zinc-800"
        }`}
      >
        Prefer PDFs
      </button>
      {(["quick", "standard", "deep"] as const).map((id) => (
        <button
          key={id}
          type="button"
          title="Override Discover effort for this chat"
          aria-pressed={researchEffort === id}
          onClick={() => onFiltersChange({ researchEffort: id })}
          className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
            researchEffort === id
              ? "bg-[var(--accent-soft)] text-zinc-800"
              : "text-zinc-500 hover:text-zinc-800"
          }`}
        >
          {id === "quick" ? "Quick" : id === "deep" ? "Deep" : "Standard"}
        </button>
      ))}
    </div>
  );

  const composer = (
    <div className="w-full">
      <div
        className="w-full rounded-2xl border border-zinc-200 bg-white px-3 pt-2 pb-2 shadow-[0_8px_28px_rgba(0,0,0,0.08)]"
        onDragOver={(e) => {
          if (!onAddUrlAsSource && !onDropBundle) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = "copy";
        }}
        onDrop={(e) => {
          e.preventDefault();
          const bundleId = e.dataTransfer.getData(RESEARCH_BUNDLE_DRAG).trim();
          if (bundleId && onDropBundle) {
            onDropBundle(bundleId);
            return;
          }
          if (!onAddUrlAsSource) return;
          const raw =
            e.dataTransfer.getData("text/uri-list") ||
            e.dataTransfer.getData("text/plain") ||
            "";
          const url = extractHttpUrl(raw);
          if (url) onAddUrlAsSource(url);
        }}
      >
        {focusedSource ? (
          <ResearchComposerSourceChip
            title={focusedSource.title}
            url={focusedSource.url}
            mediaKind={focusedSource.mediaKind}
            onClear={onClearFocus}
          />
        ) : null}
        <textarea
          ref={textareaRef}
          value={draft}
          onChange={(e) => onDraftChange(e.target.value)}
          onPaste={(e) => {
            if (!onAddUrlAsSource) return;
            const text = e.clipboardData.getData("text/plain").trim();
            // Only auto-add when the paste is a bare URL (not mixed with a question).
            if (/^https?:\/\/\S+$/i.test(text)) {
              e.preventDefault();
              onAddUrlAsSource(text);
            }
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if ((e.key === "Enter" || e.key === "NumpadEnter") && !e.shiftKey) {
              e.preventDefault();
              e.stopPropagation();
              if (!busy) onSend(e.currentTarget.value);
            }
          }}
          rows={hasChat ? 2 : 3}
          placeholder={
            focusedSource
              ? "Ask About This Source..."
              : "What Do You Want To Research..."
          }
          className="no-scrollbar w-full resize-none border-0 bg-transparent text-[13px] leading-relaxed text-zinc-900 outline-none placeholder:text-zinc-400"
        />
        <div className="mt-0.5 flex items-center justify-end gap-2">
          <span className="text-[11px] tabular-nums text-zinc-500">
            {sourcesLabel}
          </span>
          <button
            type="button"
            disabled={!draft.trim() || busy}
            title="Send"
            onClick={() => onSend(textareaRef.current?.value)}
            className="inline-flex size-7 items-center justify-center rounded-full bg-zinc-900 text-white hover:bg-zinc-800 disabled:opacity-30"
          >
            <ArrowUp className="size-3.5" strokeWidth={2.25} />
          </button>
        </div>
      </div>
      <div className="mt-1.5 flex items-center px-0.5">
        {filterChips}
      </div>
    </div>
  );

  return (
    <section className="relative flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-white">
      {empty || !hasChat ? (
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center px-5 pb-6">
          <div className="w-full max-w-2xl">{composer}</div>
        </div>
      ) : (
        <>
          <div
            ref={scrollerRef}
            className="no-scrollbar min-h-0 flex-1 overflow-y-auto px-5 pt-3 pb-36"
          >
            <div className="mx-auto flex w-full max-w-3xl flex-col gap-5 pb-8">
              {messages.map((m) => (
                <MessageRow
                  key={m.id}
                  message={m}
                  onCiteClick={onCiteClick}
                  animate={m.role === "assistant" && m.id === animateMessageId}
                  enter={m.role === "user" && m.id === enterUserId}
                  onOpenSource={onOpenSource}
                  focusedBundleId={focusedSource?.id}
                  focusedTitle={
                    m.role === "user" && m.focusedBundleId
                      ? sourceTitle?.(m.focusedBundleId) || "this source"
                      : undefined
                  }
                  userAnchorRef={m.id === lastUserId ? lastUserRef : undefined}
                  onBundleDeck={onBundleDeck}
                  onPreviewCandidate={onPreviewCandidate}
                  onTraverseCandidate={onTraverseCandidate}
                  onDismissCandidate={onDismissCandidate}
                  previewing={previewing}
                  selectedIds={
                    deckSel.messageId === m.id ? deckSel.ids : []
                  }
                  onToggleSelect={(card) => {
                    setDeckSel((prev) => {
                      if (prev.messageId !== m.id) {
                        return { messageId: m.id, ids: [card.id] };
                      }
                      const has = prev.ids.includes(card.id);
                      return {
                        messageId: m.id,
                        ids: has
                          ? prev.ids.filter((id) => id !== card.id)
                          : [...prev.ids, card.id],
                      };
                    });
                  }}
                  cardBusy={cardBusy}
                />
              ))}
              {busy ? (
                <div className="flex flex-col gap-3">
                  {facets && facets.length >= 2 ? (
                    <ResearchAiFacetProgress
                      facets={facets}
                      statusLabel={statusLabel}
                    />
                  ) : (
                    <div className="research-ai-assistant-enter flex items-center gap-2 text-[12px] text-zinc-500">
                      <span
                        className="inline-block size-1 rounded-full bg-[var(--accent)]"
                        aria-hidden
                      />
                      {statusLabel || "Finding sources…"}
                    </div>
                  )}
                </div>
              ) : null}
              <div className="h-[45vh] w-full shrink-0" aria-hidden />
            </div>
          </div>
          <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 bg-gradient-to-t from-white via-white/95 to-transparent px-5 pb-3 pt-16">
            <div className="pointer-events-auto mx-auto w-full max-w-3xl">
              {deckSel.ids.length >= 2 ? (
                <div className="mb-2 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      onBundleDeck?.(deckSel.messageId, deckSel.ids);
                      setDeckSel({ messageId: "", ids: [] });
                    }}
                    className="rounded-full bg-zinc-900 px-3 py-1 text-[11px] font-semibold text-white hover:bg-zinc-800"
                  >
                    Add Selected to Sources
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onDeleteSelected?.(deckSel.messageId, deckSel.ids);
                      setDeckSel({ messageId: "", ids: [] });
                    }}
                    className="rounded-full px-3 py-1 text-[11px] font-semibold text-zinc-700 hover:bg-zinc-100"
                  >
                    Delete Selected Sources
                  </button>
                </div>
              ) : null}
              {composer}
            </div>
          </div>
        </>
      )}
    </section>
  );
}

function extractHttpUrl(raw: string): string | null {
  const t = (raw || "").trim();
  if (!t) return null;
  const line = t.split(/\r?\n/).map((s) => s.trim()).find(Boolean) || t;
  const m = line.match(/https?:\/\/[^\s<>"']+/i);
  return m ? m[0].replace(/[),.;]+$/, "") : null;
}

function MessageRow({
  message: m,
  onCiteClick,
  animate,
  enter,
  onOpenSource,
  focusedBundleId,
  focusedTitle,
  userAnchorRef,
  onBundleDeck,
  onPreviewCandidate,
  onTraverseCandidate,
  onDismissCandidate,
  selectedIds,
  onToggleSelect,
  cardBusy,
  previewing,
}: {
  message: ResearchChatMessage;
  onCiteClick?: (c: ResearchChatCitation) => void;
  animate?: boolean;
  enter?: boolean;
  onOpenSource?: (bundleId: string) => void;
  focusedBundleId?: string;
  focusedTitle?: string;
  userAnchorRef?: RefObject<HTMLDivElement | null>;
  onBundleDeck?: (messageId: string, candidateIds: string[]) => void;
  onPreviewCandidate?: (card: ResearchCandidate) => void;
  onTraverseCandidate?: (messageId: string, card: ResearchCandidate) => void;
  onDismissCandidate?: (messageId: string, card: ResearchCandidate) => void;
  selectedIds?: string[];
  onToggleSelect?: (card: ResearchCandidate) => void;
  cardBusy?: Record<string, "bundle" | "traverse">;
  previewing?: ResearchPreviewing | null;
}) {
  if (m.role === "user") {
    return (
      <div
        ref={userAnchorRef}
        className={`${enter ? "research-ai-msg-enter " : ""}flex w-full scroll-mt-3 flex-col items-end gap-1`}
      >
        {focusedTitle ? (
          <div className="flex max-w-full items-center gap-1 rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-[10px] font-semibold text-zinc-700">
            <BookOpen className="size-2.5 text-[var(--accent)]" strokeWidth={2} />
            <span className="truncate">Asked about {focusedTitle}</span>
          </div>
        ) : null}
        <div className="w-full max-w-full rounded-2xl bg-zinc-100 px-3.5 py-2.5 text-[13px] leading-[1.5] text-zinc-900">
          {m.content}
        </div>
      </div>
    );
  }

  if (m.packs?.length || m.deck) {
    return (
      <div className={`${animate ? "research-ai-assistant-enter " : ""}w-full`}>
        {m.content.trim() && !isResearchDeckHint(m.content) ? (
          <p className="mb-3 text-[13px] leading-[1.55] text-zinc-800">
            {m.content.trim()}
          </p>
        ) : null}
        {m.packs?.length ? (
          <ResearchAiSourcePacks
            packs={m.packs}
            onOpenSource={onOpenSource}
            focusedBundleId={focusedBundleId}
            previewing={previewing}
            animate={animate}
          />
        ) : null}
        {m.deck ? (
          <ResearchAiPickDeck
            deck={m.deck}
            cardBusy={cardBusy}
            selectedIds={selectedIds}
            previewing={previewing}
            onToggleSelect={onToggleSelect}
            onBundle={(ids) => onBundleDeck?.(m.id, ids)}
            onPreview={onPreviewCandidate}
            onTraverse={(card) => onTraverseCandidate?.(m.id, card)}
            onDismiss={(card) => onDismissCandidate?.(m.id, card)}
          />
        ) : null}
      </div>
    );
  }

  const text = (m.content || "").trim() || "(Empty response)";
  return (
    <div className={`${animate ? "research-ai-assistant-enter " : ""}w-full`}>
      <ResearchAiAnswerBody
        content={text}
        citations={m.citations}
        onCiteClick={onCiteClick}
        animate={animate}
      />
    </div>
  );
}
