"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { Expand, X } from "lucide-react";

import {
  CiteSelectionPopup,
  selectionAnchorFromWindow,
  type CiteSelectionAnchor,
} from "@/components/workspace/CiteSelectionPopup";
import { BundleLinkPopup } from "@/components/workspace/docs-ai/BundleLinkPopup";
import type { BundleLinkWebpageAction } from "@/components/workspace/docs-ai/BundleLinkPopup";
import type {
  DocsAiBundle,
  DocsAiBundleBlock,
  DocsAiTextSegment,
} from "@/lib/docs-ai";
import { docsAiSameSite } from "@/lib/docs-ai";
import { splitNumberHighlights } from "@/lib/docs-ai-number-highlight";

export type DocsAiCitePayload = {
  quote: string;
  title: string;
  url?: string | null;
  bundleId: string;
  sourceId: string;
  page?: number;
  folderId?: string | null;
  blockIndex?: number;
  kind?: "quote" | "media";
  mediaUrl?: string | null;
  mediaCaption?: string | null;
  /** Skip the global toast (host ribbon shows its own cue). */
  quiet?: boolean;
};

type Props = {
  bundle: DocsAiBundle;
  onCite?: (payload: DocsAiCitePayload) => void;
  /**
   * `popup` (default) — floating Cite near the highlight.
   * `host` — no popup; parent ribbon cites via `onSelectionChange`.
   */
  citeUi?: "popup" | "host";
  onSelectionChange?: (sel: { quote: string } | null) => void;
  onAddLinkAsBundle?: (url: string) => void | Promise<void>;
  /** Resolve whether a webpage link should Open Bundle or Add as Bundle. */
  resolveWebpageLinkAction?: (url: string) => BundleLinkWebpageAction;
  linkBundleBusy?: boolean;
  /** Override Add As Bundle label (e.g. Research AI: "Add as Source"). */
  addAsLabel?: string;
  /** Show add action for PDF links too. */
  addForPdf?: boolean;
  /** Research AI: Add is available without being the only webpage action. */
  showAdd?: boolean;
  /** Open a hyperlink in the preview without filing it as a source. */
  onOpenLinkPreview?: (url: string) => void;
  /** When true, figure blocks are omitted (text-only reading). */
  hideMedia?: boolean;
  /** Yellow-highlight numeric and written numbers in prose. */
  highlightNumbers?: boolean;
  /**
   * Stage 2 Find — reveal the Nth DOM match of `query` in this Bundle.
   * Bump `token` after switching Bundles so the effect re-runs.
   * Optional `queries` tries fallbacks when the full quote doesn't match.
   */
  findReveal?: {
    query: string;
    /** Optional fallback needles (tried in order after `query`). */
    queries?: string[];
    occurrence: number;
    token: number;
    /** Temporary amber mark around the matched range. */
    highlight?: boolean;
  } | null;
  /**
   * `page` = Bundles reader with grey gutters + paper card (default).
   * `fill` = Research AI preview — edge-to-edge, no grey margins.
   */
  layout?: "page" | "fill";
};

const linkClassName = "docs-ai-bundle-link cursor-pointer";

const externalLinkClassName =
  "docs-ai-bundle-link docs-ai-bundle-link-external cursor-pointer";

const numberMarkClassName =
  "docs-ai-number-mark bg-amber-200 text-inherit";

/** Survive Source AI remount when switching platform tabs (cleared when Source AI tab closes). */
const bundleReaderScrollByKey = new Map<string, number>();

export function clearDocsAiBundleReaderScroll() {
  bundleReaderScrollByKey.clear();
}

function bundleReaderScrollKey(bundle: DocsAiBundle): string {
  return `${bundle.sourceId || "src"}:${bundle.id || bundle.pageUrl || "bundle"}`;
}

function anchorFromElement(el: HTMLElement): CiteSelectionAnchor {
  const rect = el.getBoundingClientRect();
  return {
    left: rect.left + rect.width / 2,
    top: rect.top,
    bottom: rect.bottom,
  };
}

function renderHighlightedText(text: string, highlight: boolean): ReactNode {
  if (!highlight || !text) return text;
  return splitNumberHighlights(text).map((part, i) =>
    part.type === "mark" ? (
      <mark key={i} className={numberMarkClassName}>
        {part.value}
      </mark>
    ) : (
      <span key={i}>{part.value}</span>
    ),
  );
}

function renderSegments(
  segments: DocsAiTextSegment[] | undefined,
  fallback: string | undefined,
  onLinkClick: (url: string, e: MouseEvent<HTMLAnchorElement>) => void,
  highlightNumbers: boolean,
  pageUrl?: string | null,
) {
  if (!segments?.length) {
    return typeof fallback === "string"
      ? renderHighlightedText(fallback, highlightNumbers)
      : fallback;
  }
  return segments.map((seg, i) => {
    if (!seg.href) {
      return (
        <span key={i}>
          {renderHighlightedText(seg.text, highlightNumbers)}
        </span>
      );
    }
    const external = Boolean(pageUrl) && !docsAiSameSite(pageUrl!, seg.href);
    // Footnote citation: plain digit marker rendered as <sup>, links to source URL.
    const isCite = /^\d{1,2}$/.test((seg.text || "").trim());
    const body = isCite ? (
      <sup className="ml-0.5 align-super text-[0.7em] font-semibold leading-none text-[var(--accent)] no-underline">
        {seg.text}
      </sup>
    ) : (
      renderHighlightedText(seg.text, highlightNumbers)
    );
    return (
      <a
        key={i}
        href={seg.href}
        data-bundle-link="1"
        data-cite={isCite ? "1" : undefined}
        data-external={external ? "1" : undefined}
        className={
          isCite
            ? "cursor-pointer text-[var(--accent)] no-underline hover:underline"
            : external
              ? externalLinkClassName
              : linkClassName
        }
        title={
          isCite
            ? "Open source"
            : external
              ? "External link"
              : undefined
        }
        onClick={(e) => onLinkClick(seg.href!, e)}
        onContextMenu={(e) => onLinkClick(seg.href!, e)}
      >
        {body}
      </a>
    );
  });
}

export function DocsAiBundleReader({
  bundle,
  onCite,
  citeUi = "popup",
  onSelectionChange,
  onAddLinkAsBundle,
  resolveWebpageLinkAction,
  linkBundleBusy,
  addAsLabel,
  addForPdf = false,
  showAdd = false,
  onOpenLinkPreview,
  hideMedia = false,
  highlightNumbers = false,
  findReveal = null,
  layout = "page",
}: Props) {
  const [selection, setSelection] = useState("");
  const [anchor, setAnchor] = useState<CiteSelectionAnchor | null>(null);
  const [linkMenu, setLinkMenu] = useState<{
    url: string;
    anchor: CiteSelectionAnchor;
  } | null>(null);
  const [lightbox, setLightbox] = useState<{
    src: string;
    alt: string;
    caption: string;
    blockIndex: number;
  } | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const scrollKey = bundleReaderScrollKey(bundle);

  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const saved = bundleReaderScrollByKey.get(scrollKey);
    if (saved == null) return;
    const apply = () => {
      if (scrollRef.current) scrollRef.current.scrollTop = saved;
    };
    apply();
    const raf = window.requestAnimationFrame(apply);
    const timers = [80, 280, 600].map((ms) => window.setTimeout(apply, ms));
    return () => {
      window.cancelAnimationFrame(raf);
      for (const t of timers) window.clearTimeout(t);
    };
  }, [scrollKey]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const onScroll = () => {
      bundleReaderScrollByKey.set(scrollKey, el.scrollTop);
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      bundleReaderScrollByKey.set(scrollKey, el.scrollTop);
      el.removeEventListener("scroll", onScroll);
    };
  }, [scrollKey]);

  // Stage 2 Find: scroll + yellow sentence highlight (no native blue selection).
  useLayoutEffect(() => {
    if (!findReveal) return;
    const root = scrollRef.current;
    if (!root) return;

    const needles = [
      findReveal.query,
      ...(findReveal.queries || []),
    ]
      .map((q) => q.trim().toLocaleLowerCase())
      .filter((q) => q.length >= 4);
    if (!needles.length) return;

    const marks: HTMLElement[] = [];
    let cancelled = false;

    const collectTextNodes = (scope: HTMLElement) => {
      const nodes: Text[] = [];
      const walker = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT);
      let node = walker.nextNode();
      while (node) {
        if (node.nodeType === Node.TEXT_NODE && (node.textContent || "").length) {
          nodes.push(node as Text);
        }
        node = walker.nextNode();
      }
      return nodes;
    };

    /** Expand a match index range to the full sentence in `haystack`. */
    const expandToSentence = (
      haystack: string,
      matchStart: number,
      matchEnd: number,
    ): { start: number; end: number } => {
      let start = 0;
      for (let i = matchStart - 1; i >= 0; i--) {
        const ch = haystack[i]!;
        if (ch === "." || ch === "!" || ch === "?") {
          start = i + 1;
          while (start < matchStart && /\s/.test(haystack[start]!)) start++;
          break;
        }
        if (ch === "\n") {
          start = i + 1;
          break;
        }
      }
      let end = haystack.length;
      for (let i = Math.max(matchEnd - 1, matchStart); i < haystack.length; i++) {
        const ch = haystack[i]!;
        if (ch === "." || ch === "!" || ch === "?") {
          end = i + 1;
          break;
        }
        if (ch === "\n") {
          end = i;
          break;
        }
      }
      // Prefer a bit more context if we only got a tiny fragment.
      if (end - start < Math.min(24, matchEnd - matchStart)) {
        return { start: matchStart, end: matchEnd };
      }
      return { start, end };
    };

    const rangeFromOffsets = (
      nodes: Text[],
      absStart: number,
      absEnd: number,
    ): Range | null => {
      let offset = 0;
      let startNode: Text | null = null;
      let startOff = 0;
      let endNode: Text | null = null;
      let endOff = 0;
      for (const tn of nodes) {
        const len = (tn.textContent || "").length;
        if (!startNode && offset + len > absStart) {
          startNode = tn;
          startOff = absStart - offset;
        }
        if (!endNode && offset + len >= absEnd) {
          endNode = tn;
          endOff = absEnd - offset;
          break;
        }
        offset += len;
      }
      if (!startNode || !endNode) return null;
      const range = document.createRange();
      try {
        range.setStart(startNode, Math.max(0, Math.min(startOff, startNode.length)));
        range.setEnd(endNode, Math.max(0, Math.min(endOff, endNode.length)));
        return range;
      } catch {
        return null;
      }
    };

    const wrapRangeYellow = (range: Range) => {
      // Prefer surrounding a single text node; otherwise wrap each text piece.
      if (
        range.startContainer === range.endContainer &&
        range.startContainer.nodeType === Node.TEXT_NODE
      ) {
        try {
          const mark = document.createElement("mark");
          mark.className = "research-ai-cite-mark";
          range.surroundContents(mark);
          marks.push(mark);
          return;
        } catch {
          /* fall through */
        }
      }
      const textNodes: Text[] = [];
      if (
        range.startContainer.nodeType === Node.TEXT_NODE &&
        range.endContainer.nodeType === Node.TEXT_NODE &&
        range.startContainer === range.endContainer
      ) {
        textNodes.push(range.startContainer as Text);
      } else {
        const walker = document.createTreeWalker(
          range.commonAncestorContainer,
          NodeFilter.SHOW_TEXT,
        );
        let n = walker.nextNode();
        while (n) {
          if (range.intersectsNode(n)) textNodes.push(n as Text);
          n = walker.nextNode();
        }
      }
      for (const tn of textNodes) {
        const full = tn.textContent || "";
        if (!full.trim()) continue;
        let from = 0;
        let to = full.length;
        if (tn === range.startContainer) from = range.startOffset;
        if (tn === range.endContainer) to = range.endOffset;
        if (to <= from) continue;
        try {
          const piece = document.createRange();
          piece.setStart(tn, from);
          piece.setEnd(tn, to);
          const mark = document.createElement("mark");
          mark.className = "research-ai-cite-mark";
          piece.surroundContents(mark);
          marks.push(mark);
        } catch {
          /* skip stubborn nodes */
        }
      }
    };

    const run = () => {
      if (cancelled || marks.length) return;
      const prose = root.querySelector("[data-docs-ai-find-root]");
      const scope = prose instanceof HTMLElement ? prose : root;
      const nodes = collectTextNodes(scope);
      const haystack = nodes.map((n) => n.textContent || "").join("").toLocaleLowerCase();

      let matchStart = -1;
      let matchLen = 0;
      for (const needle of needles) {
        const at = haystack.indexOf(needle);
        if (at >= 0) {
          matchStart = at;
          matchLen = needle.length;
          break;
        }
      }
      if (matchStart < 0) return;

      const sentence = expandToSentence(
        haystack,
        matchStart,
        matchStart + matchLen,
      );
      const range = rangeFromOffsets(nodes, sentence.start, sentence.end);
      if (!range) return;

      // Never leave a native blue selection — yellow mark only.
      window.getSelection()?.removeAllRanges();

      if (findReveal.highlight) {
        wrapRangeYellow(range);
      }

      const scrollTarget =
        marks[0] ||
        (range.startContainer.parentElement as HTMLElement | null);
      scrollTarget?.scrollIntoView({
        behavior: "smooth",
        block: "center",
        inline: "nearest",
      });
    };

    const t0 = window.setTimeout(run, 0);
    const t1 = window.setTimeout(run, 120);
    return () => {
      cancelled = true;
      window.clearTimeout(t0);
      window.clearTimeout(t1);
      window.getSelection()?.removeAllRanges();
      for (const markEl of marks) {
        if (!markEl.parentNode) continue;
        const parent = markEl.parentNode;
        while (markEl.firstChild) {
          parent.insertBefore(markEl.firstChild, markEl);
        }
        parent.removeChild(markEl);
        parent.normalize();
      }
      marks.length = 0;
    };
  }, [findReveal]);

  const onLinkClick = useCallback(
    (url: string, e: MouseEvent<HTMLAnchorElement>) => {
      e.preventDefault();
      e.stopPropagation();
      // Footnotes / citation markers: open the original web page directly.
      const isCite = e.currentTarget.getAttribute("data-cite") === "1";
      if (isCite) {
        window.open(url, "_blank", "noopener,noreferrer");
        return;
      }
      setLinkMenu({
        url,
        anchor: anchorFromElement(e.currentTarget),
      });
    },
    [],
  );

  const renderInline = useCallback(
    (block: DocsAiBundleBlock, itemIndex?: number) => {
      if (itemIndex != null) {
        const text = block.items?.[itemIndex];
        const segments = block.itemSegments?.[itemIndex];
        return renderSegments(
          segments,
          text,
          onLinkClick,
          highlightNumbers,
          bundle.pageUrl,
        );
      }
      return renderSegments(
        block.segments,
        block.text,
        onLinkClick,
        highlightNumbers,
        bundle.pageUrl,
      );
    },
    [onLinkClick, highlightNumbers, bundle.pageUrl],
  );

  const refreshSelection = useCallback(() => {
    const t = (window.getSelection()?.toString() || "")
      .replace(/\s+/g, " ")
      .trim();
    setSelection(t);
    setAnchor(t.length >= 2 ? selectionAnchorFromWindow() : null);
    onSelectionChange?.(t.length >= 2 ? { quote: t } : null);
  }, [onSelectionChange]);

  const citeSelection = useCallback(() => {
    const quote = selection.trim();
    if (!quote || !onCite) return;
    onCite({
      quote,
      title: bundle.title,
      url: bundle.pageUrl,
      bundleId: bundle.id,
      sourceId: bundle.sourceId,
      kind: "quote",
    });
    setSelection("");
    setAnchor(null);
    onSelectionChange?.(null);
    window.getSelection()?.removeAllRanges();
  }, [selection, onCite, bundle, onSelectionChange]);

  const citeMedia = useCallback(
    (opts: {
      src: string;
      alt?: string;
      caption?: string;
      blockIndex?: number;
    }) => {
      if (!onCite) return;
      const caption = (opts.caption || opts.alt || "").trim();
      onCite({
        quote: caption || "Figure",
        title: bundle.title,
        url: bundle.pageUrl,
        bundleId: bundle.id,
        sourceId: bundle.sourceId,
        blockIndex: opts.blockIndex,
        kind: "media",
        mediaUrl: opts.src,
        mediaCaption: caption || null,
      });
    },
    [onCite, bundle],
  );

  const body = useMemo(() => {
    if (bundle.status !== "ready") {
      return (
        <div className="rounded border border-zinc-200 bg-zinc-50 px-3 py-4 text-[12px] text-zinc-600">
          {bundle.error ||
            (bundle.status === "skipped"
              ? "This source was skipped during Bundling."
              : bundle.status === "error"
                ? "Bundling failed for this source."
                : "Bundle not ready.")}
        </div>
      );
    }

    function renderFigure(b: DocsAiBundleBlock, i: number, key: string) {
      if (hideMedia) return null;
      const src = b.src || "";
      if (!src) return null;
      const caption = (b.caption || b.alt || "").trim();
      return (
        <figure
          key={key}
          className="group/fig my-4 overflow-hidden rounded-lg border border-zinc-200 bg-white"
        >
          <div className="relative bg-zinc-50">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={src}
              alt={b.alt || caption || ""}
              className="mx-auto max-h-72 w-full object-contain"
            />
            <div className="absolute top-2 right-2 flex gap-1 opacity-0 transition-opacity group-hover/fig:opacity-100">
              <button
                type="button"
                title="Enlarge"
                className="rounded-md border border-zinc-200 bg-white/95 p-1.5 text-zinc-600 shadow-sm hover:text-zinc-900"
                onClick={() =>
                  setLightbox({
                    src,
                    alt: b.alt || "",
                    caption,
                    blockIndex: i,
                  })
                }
              >
                <Expand className="size-3.5" strokeWidth={1.75} />
              </button>
              {onCite ? (
                <button
                  type="button"
                  title="Cite media"
                  className="rounded-md border border-[var(--accent)]/40 bg-[var(--accent-soft)] px-2 py-1 text-[10px] font-semibold text-[var(--accent)]"
                  onClick={() =>
                    citeMedia({
                      src,
                      alt: b.alt,
                      caption,
                      blockIndex: i,
                    })
                  }
                >
                  Cite Media
                </button>
              ) : null}
            </div>
          </div>
          {caption ? (
            <figcaption className="border-t border-zinc-100 px-3 py-2 text-[11px] leading-snug text-zinc-600">
              {renderHighlightedText(caption, highlightNumbers)}
            </figcaption>
          ) : null}
        </figure>
      );
    }

    function renderBlock(b: DocsAiBundleBlock, i: number, keyPrefix: string): ReactNode {
      const key = `${keyPrefix}-${i}`;
      if (b.type === "figure") {
        return renderFigure(b, i, key);
      }
      if (b.type === "box") {
        return (
          <aside
            key={key}
            className="my-4 rounded-md border border-zinc-200 bg-zinc-50 px-4 py-3"
          >
            {b.title ? (
              <div className="mb-2 text-[13px] font-semibold text-zinc-900">
                {renderHighlightedText(b.title, highlightNumbers)}
              </div>
            ) : null}
            <div className="space-y-2">
              {(b.blocks || []).map((child, j) =>
                renderBlock(child, j, `${key}-c`),
              )}
            </div>
          </aside>
        );
      }
      if (b.type === "table") {
        const rows = b.rows || [];
        if (!rows.length) return null;
        return (
          <div key={key} className="my-4 overflow-x-auto">
            <table className="w-full border-collapse text-left text-[12.5px]">
              <tbody>
                {rows.map((row, ri) => (
                  <tr key={ri} className="border-b border-zinc-200">
                    {row.map((cell, ci) => {
                      const Tag = cell.header ? "th" : "td";
                      return (
                        <Tag
                          key={ci}
                          className={`px-2 py-1.5 align-top ${
                            cell.header
                              ? "font-semibold text-zinc-800"
                              : "text-zinc-800"
                          }`}
                        >
                          {renderSegments(
                            cell.segments,
                            cell.text,
                            onLinkClick,
                            highlightNumbers,
                            bundle.pageUrl,
                          )}
                        </Tag>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      }
      if (b.type === "heading") {
        const Tag = (
          b.level === 1 ? "h1" : b.level === 2 ? "h2" : "h3"
        ) as "h1" | "h2" | "h3";
        const cls =
          b.level === 1
            ? "mb-3 mt-6 text-[22px] font-semibold tracking-tight"
            : b.level === 2
              ? "mb-2 mt-5 text-[17px] font-semibold"
              : "mb-2 mt-4 text-[15px] font-semibold";
        return (
          <Tag key={key} className={cls}>
            {renderHighlightedText(b.text || "", highlightNumbers)}
          </Tag>
        );
      }
      if (b.type === "quote") {
        return (
          <blockquote
            key={key}
            className="my-3 border-l-2 border-zinc-400 pl-3 text-zinc-700 italic"
          >
            {renderInline(b)}
          </blockquote>
        );
      }
      if (b.type === "list") {
        return (
          <ul key={key} className="my-2 list-disc space-y-1 pl-5">
            {(b.items || []).map((item, j) => {
              const segs = b.itemSegments?.[j];
              const onlyLink =
                segs?.length === 1 && segs[0]?.href && segs[0].text;
              if (onlyLink) {
                const href = segs[0].href!;
                const external =
                  Boolean(bundle.pageUrl) &&
                  !docsAiSameSite(bundle.pageUrl!, href);
                return (
                  <li key={j}>
                    <a
                      href={href}
                      data-bundle-link="1"
                      data-external={external ? "1" : undefined}
                      className={external ? externalLinkClassName : linkClassName}
                      title={external ? "External link" : undefined}
                      onClick={(e) => onLinkClick(href, e)}
                      onContextMenu={(e) => onLinkClick(href, e)}
                    >
                      {renderHighlightedText(segs[0].text, highlightNumbers)}
                    </a>
                  </li>
                );
              }
              return <li key={j}>{renderInline(b, j) ?? item}</li>;
            })}
          </ul>
        );
      }
      return (
        <p key={key} className="mb-3">
          {renderInline(b)}
        </p>
      );
    }

    return (
      <div
        data-docs-ai-find-root
        className="docs-ai-bundle-prose mx-auto max-w-[48rem] text-[13.5px] leading-relaxed text-zinc-900"
        onMouseUp={refreshSelection}
      >
        {bundle.blocks.map((b, i) => renderBlock(b, i, "b"))}
        {bundle.references && bundle.references.length > 0 ? (
          <section className="mt-8 border-t border-zinc-200 pt-4">
            <h3 className="mb-2 text-[12px] font-semibold uppercase tracking-wide text-zinc-500">
              Sources
            </h3>
            <ol className="min-w-0 list-decimal space-y-2 pl-5 text-[12px] text-zinc-700">
              {bundle.references.map((r, i) => (
                <li
                  key={r.id || i}
                  id={r.id ? `bundle-ref-${r.id}` : `bundle-ref-${i + 1}`}
                  className="min-w-0"
                >
                  <div className="font-medium text-zinc-800">
                    {(r.label || "").replace(/^\[\d+\]\s*/, "") || "Source"}
                  </div>
                  <a
                    href={r.url}
                    className={`${linkClassName} block break-all`}
                    data-bundle-link="1"
                    onClick={(e) => onLinkClick(r.url, e)}
                    onContextMenu={(e) => onLinkClick(r.url, e)}
                  >
                    {r.url}
                  </a>
                </li>
              ))}
            </ol>
          </section>
        ) : null}
        {bundle.updatedLabel ? (
          <p className="mt-8 border-t border-zinc-200 pt-3 text-[11px] text-zinc-500">
            {bundle.updatedLabel}
          </p>
        ) : null}
      </div>
    );
  }, [
    bundle,
    onCite,
    citeMedia,
    refreshSelection,
    renderInline,
    onLinkClick,
    hideMedia,
    highlightNumbers,
  ]);

  return (
    <div
      className={`relative flex h-full min-h-0 flex-col ${
        layout === "fill" ? "bg-white" : "bg-[#e4e6ea]"
      }`}
    >
      <div
        ref={scrollRef}
        className={
          layout === "fill"
            ? "docs-ai-scroll min-h-0 flex-1 overflow-auto px-3 py-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            : "docs-ai-scroll min-h-0 flex-1 overflow-auto px-4 py-6 sm:px-8"
        }
      >
        {layout === "fill" ? (
          <article className="docs-ai-bundle-page min-h-full w-full bg-white">
            <div className="px-3 py-2">{body}</div>
          </article>
        ) : (
          <article className="docs-ai-bundle-page mx-auto min-h-full w-full max-w-[54rem] border border-zinc-300/90 bg-[#fbfbf8] shadow-[0_1px_3px_rgba(0,0,0,0.06)]">
            <div className="px-10 py-7">{body}</div>
          </article>
        )}
      </div>

      <CiteSelectionPopup
        open={Boolean(citeUi === "popup" && onCite && selection.trim() && anchor)}
        label="Cite"
        anchor={anchor}
        onCite={citeSelection}
        onDismiss={() => {
          setSelection("");
          setAnchor(null);
          onSelectionChange?.(null);
        }}
      />

      <BundleLinkPopup
        open={Boolean(linkMenu)}
        url={linkMenu?.url || ""}
        anchor={linkMenu?.anchor ?? null}
        busy={linkBundleBusy}
        addAsLabel={addAsLabel}
        addForPdf={addForPdf}
        showAdd={showAdd}
        kindLabel={
          linkMenu?.url && /\.pdf(\?|#|$)/i.test(linkMenu.url)
            ? "pdf"
            : "webpage"
        }
        external={
          Boolean(
            linkMenu?.url &&
              bundle.pageUrl &&
              !/\.pdf(\?|#|$)/i.test(linkMenu.url) &&
              !docsAiSameSite(bundle.pageUrl, linkMenu.url),
          )
        }
        webpageAction={
          linkMenu?.url && !/\.pdf(\?|#|$)/i.test(linkMenu.url)
            ? resolveWebpageLinkAction?.(linkMenu.url) ?? "add-bundle"
            : null
        }
        onDismiss={() => setLinkMenu(null)}
        onOpenBrowserTab={() => {
          if (!linkMenu?.url) return;
          window.open(linkMenu.url, "_blank", "noopener,noreferrer");
          setLinkMenu(null);
        }}
        onOpenBundle={() => {
          if (!linkMenu?.url) return;
          const url = linkMenu.url;
          setLinkMenu(null);
          if (onOpenLinkPreview) {
            onOpenLinkPreview(url);
            return;
          }
          if (onAddLinkAsBundle) void onAddLinkAsBundle(url);
        }}
        onAddAsBundle={() => {
          if (!linkMenu?.url || !onAddLinkAsBundle) return;
          void onAddLinkAsBundle(linkMenu.url);
          setLinkMenu(null);
        }}
      />

      {lightbox ? (
        <div
          className="fixed inset-0 z-[90] flex items-center justify-center bg-black/55 p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setLightbox(null)}
        >
          <div
            className="relative max-h-[90vh] w-full max-w-3xl overflow-auto rounded-lg bg-white shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2 border-b border-zinc-200 px-3 py-2">
              <div className="truncate text-[12px] font-medium text-zinc-800">
                {lightbox.caption || lightbox.alt || "Media"}
              </div>
              <div className="flex shrink-0 items-center gap-1">
                {onCite ? (
                  <button
                    type="button"
                    className="rounded-md border border-[var(--accent)]/40 bg-[var(--accent-soft)] px-2 py-1 text-[10px] font-semibold text-[var(--accent)]"
                    onClick={() => {
                      citeMedia({
                        src: lightbox.src,
                        alt: lightbox.alt,
                        caption: lightbox.caption,
                        blockIndex: lightbox.blockIndex,
                      });
                      setLightbox(null);
                    }}
                  >
                    Cite Media
                  </button>
                ) : null}
                <button
                  type="button"
                  className="rounded p-1 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-800"
                  onClick={() => setLightbox(null)}
                >
                  <X className="size-4" strokeWidth={1.75} />
                </button>
              </div>
            </div>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={lightbox.src}
              alt={lightbox.alt || lightbox.caption || ""}
              className="mx-auto max-h-[75vh] w-full object-contain bg-zinc-50"
            />
          </div>
        </div>
      ) : null}
    </div>
  );
}
