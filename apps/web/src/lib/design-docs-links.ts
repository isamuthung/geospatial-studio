/** Docs hyperlinks — styleRun.href + Ctrl+K helpers. */

import type {
  CitationStyleId,
  CitationUseMode,
  DesignCitation,
  DesignTextBlock,
  DesignTextStyleRun,
} from "@/lib/design-document";
import { formatInTextCitation } from "@/lib/design-citations";
import { applyStyleRunPatch, styleRunAt } from "@/lib/design-text-runs";

export const DOCS_LINK_COLOR = "#1a73e8";

/**
 * Glue around an in-text mark: a leading space when the previous character is
 * a word, and a trailing space only when the following character is more
 * prose — never before `.!?` / commas, so the rest of the sentence can shift
 * down unchanged (`poor (Garcia 12). More`).
 */
export function citationInsertGlue(
  prev: string,
  nextCh: string,
): { spacer: string; trail: string } {
  const spacer = prev && !/\s|\(/.test(prev) ? " " : "";
  const trail =
    nextCh && !/\s/.test(nextCh) && !/^[.!?,;:)\]'"”’]$/.test(nextCh)
      ? " "
      : "";
  return { spacer, trail };
}

/** Normalize user input into an absolute http(s)/mailto URL, or null if invalid. */
export function normalizeDocsHref(raw: string): string | null {
  const t = raw.trim();
  if (!t) return null;
  if (/^mailto:/i.test(t)) return t;
  let url = t;
  if (!/^[a-z][a-z0-9+.-]*:/i.test(url)) {
    url = `https://${url}`;
  }
  try {
    const u = new URL(url);
    if (
      u.protocol !== "http:" &&
      u.protocol !== "https:" &&
      u.protocol !== "mailto:"
    ) {
      return null;
    }
    return u.toString();
  } catch {
    return null;
  }
}

export function shortenDocsHref(href: string, max = 36): string {
  try {
    const u = new URL(href);
    const hostPath = `${u.host}${u.pathname}${u.search}`;
    if (hostPath.length <= max) return hostPath;
    return `${hostPath.slice(0, max - 1)}…`;
  } catch {
    return href.length <= max ? href : `${href.slice(0, max - 1)}…`;
  }
}

/** Expand caret/selection to the full contiguous href run when inside a link. */
export function expandDocsLinkRange(
  block: DesignTextBlock,
  start: number,
  end: number,
): { start: number; end: number; href: string } | null {
  const runs = block.styleRuns || [];
  const probe =
    end > start
      ? start
      : Math.max(0, Math.min(start, Math.max(0, (block.content || "").length - 1)));
  const run = styleRunAt(runs, probe);
  if (!run?.href) return null;
  return { start: run.start, end: run.end, href: run.href };
}

/** Replace [start, end) (optional new display text) and paint a link run. */
export function applyDocsLink(
  block: DesignTextBlock,
  start: number,
  end: number,
  href: string,
  displayText?: string,
): DesignTextBlock {
  const content = block.content || "";
  const s = Math.max(0, Math.min(start, content.length));
  const e = Math.max(s, Math.min(end, content.length));
  const text = displayText != null ? displayText : content.slice(s, e);
  const nextContent =
    displayText != null
      ? content.slice(0, s) + text + content.slice(e)
      : content;
  const delta = text.length - (e - s);

  const runs: DesignTextStyleRun[] = [];
  for (const r of block.styleRuns || []) {
    if (r.end <= s) {
      runs.push(r);
      continue;
    }
    if (r.start >= e) {
      runs.push({ ...r, start: r.start + delta, end: r.end + delta });
      continue;
    }
    if (r.start < s) runs.push({ ...r, end: s });
    if (r.end > e) {
      runs.push({ ...r, start: e + delta, end: r.end + delta });
    }
  }

  const base = styleRunAt(block.styleRuns, s);
  const withText: DesignTextBlock = {
    ...block,
    content: nextContent,
    styleRuns: runs.filter((r) => r.end > r.start),
  };
  const linkEnd = s + text.length;
  if (linkEnd <= s) return withText;
  return applyStyleRunPatch(withText, s, linkEnd, {
    fontFamily: base?.fontFamily,
    fontSize: base?.fontSize,
    fontWeight: base?.fontWeight,
    fontStyle: base?.fontStyle,
    highlight: base?.highlight,
    href,
    color: base?.color || DOCS_LINK_COLOR,
    underline: true,
  });
}

/**
 * Insert (or replace) in-text citation display and mark the range with
 * `citationId` + optional href (source URL or in-page `#sm-cite-…` hook).
 */
export function applyCitationMark(
  block: DesignTextBlock,
  start: number,
  end: number,
  displayText: string,
  citationId: string,
  href?: string | null,
  opts?: { underline?: boolean },
): DesignTextBlock {
  const content = block.content || "";
  const s = Math.max(0, Math.min(start, content.length));
  const e = Math.max(s, Math.min(end, content.length));
  const text = displayText;
  const nextContent = content.slice(0, s) + text + content.slice(e);
  const delta = text.length - (e - s);

  const runs: DesignTextStyleRun[] = [];
  for (const r of block.styleRuns || []) {
    if (r.end <= s) {
      runs.push(r);
      continue;
    }
    if (r.start >= e) {
      runs.push({ ...r, start: r.start + delta, end: r.end + delta });
      continue;
    }
    if (r.start < s) runs.push({ ...r, end: s });
    if (r.end > e) {
      runs.push({ ...r, start: e + delta, end: r.end + delta });
    }
  }

  const base = styleRunAt(block.styleRuns, s);
  const withText: DesignTextBlock = {
    ...block,
    content: nextContent,
    styleRuns: runs.filter((r) => r.end > r.start),
  };
  const markEnd = s + text.length;
  if (markEnd <= s) return withText;
  const linked = applyStyleRunPatch(withText, s, markEnd, {
    fontFamily: undefined,
    fontSize: undefined,
    fontWeight: base?.fontWeight,
    fontStyle: "normal",
    highlight: base?.highlight,
    href: href || undefined,
    citationId,
    citationRole: "mark",
    underline: opts?.underline !== false,
  });
  return {
    ...linked,
    styleRuns: (linked.styleRuns || []).map((r) => {
      if (r.citationRole !== "mark" || r.end <= s || r.start >= markEnd) {
        return r;
      }
      const next = { ...r };
      delete next.color;
      return next;
    }),
  };
}

/** Remove href from overlapping runs (keeps other typography). */
export function removeDocsLink(
  block: DesignTextBlock,
  start: number,
  end: number,
): DesignTextBlock {
  const content = block.content || "";
  const s = Math.max(0, Math.min(start, content.length));
  const e = Math.max(s, Math.min(end, content.length));
  if (e <= s || !block.styleRuns?.length) return block;

  const next: DesignTextStyleRun[] = [];
  for (const run of block.styleRuns) {
    if (run.end <= s || run.start >= e) {
      next.push(run);
      continue;
    }
    if (run.start < s) next.push({ ...run, end: s });
    const midStart = Math.max(run.start, s);
    const midEnd = Math.min(run.end, e);
    if (midEnd > midStart) {
      const { href: _drop, ...rest } = run;
      next.push({ ...rest, start: midStart, end: midEnd });
    }
    if (run.end > e) next.push({ ...run, start: e });
  }
  return {
    ...block,
    styleRuns: next.filter((r) => r.end > r.start),
  };
}

/**
 * Stamp a Docs / Frame text range as a citation use (cite / quote / paraphrase).
 * Does not rewrite the library `quote`. Works Cited membership is the caller’s job.
 */
export function insertCitationUseInTextBlock(
  block: DesignTextBlock,
  citation: DesignCitation,
  style: CitationStyleId,
  index1Based: number,
  opts: {
    caret: number;
    selectionEnd?: number;
    mode: CitationUseMode;
  },
): DesignTextBlock {
  const selStart = Math.min(opts.caret, opts.selectionEnd ?? opts.caret);
  const selEnd = Math.max(opts.caret, opts.selectionEnd ?? opts.caret);
  const citeText = formatInTextCitation(citation, style, index1Based);
  const href = normalizeDocsHref(citation.url || "") || undefined;
  const markOpts = { underline: style !== "footnote" };
  let next = block;
  let at = Math.max(0, Math.min(selEnd, (block.content || "").length));

  if (opts.mode === "paraphrase" && selEnd > selStart) {
    const content = next.content || "";
    let tagEnd = selEnd;
    while (tagEnd > selStart && /\s/.test(content[tagEnd - 1]!)) {
      tagEnd -= 1;
    }
    next = applyStyleRunPatch(next, selStart, tagEnd, {
      citationId: citation.id,
      citationRole: "paraphrase",
      fontStyle: "normal",
      href: null,
      underline: false,
      color: undefined,
    });
    at = selEnd;
  } else if (opts.mode === "quote") {
    const excerpt = (citation.quote || "").trim();
    if (excerpt) {
      const wrapped = `“${excerpt}”`;
      const prev = at > 0 ? (next.content || "")[at - 1] : "";
      const lead = prev && !/\s/.test(prev) ? " " : "";
      next = applyCitationMark(
        next,
        at,
        at,
        lead + wrapped,
        citation.id,
        href,
        { underline: false },
      );
      const quoteStart = at + lead.length;
      next = applyStyleRunPatch(
        next,
        quoteStart,
        quoteStart + wrapped.length,
        {
          citationId: citation.id,
          citationRole: "quote",
          fontStyle: "normal",
          href: null,
          underline: false,
          color: undefined,
          fontSize: undefined,
          fontFamily: undefined,
        },
      );
      at = quoteStart + wrapped.length;
    }
  }

  const prev = at > 0 ? (next.content || "")[at - 1] : "";
  const after = (next.content || "")[at] || "";
  const { spacer: lead, trail } = citationInsertGlue(prev || "", after);
  const marked = applyCitationMark(
    next,
    at,
    at,
    lead + citeText,
    citation.id,
    href,
    markOpts,
  );
  if (!trail) return marked;
  const markEnd = at + lead.length + citeText.length;
  const content = marked.content || "";
  const shifted = content.slice(0, markEnd) + trail + content.slice(markEnd);
  const runs = (marked.styleRuns || []).map((r) =>
    r.start >= markEnd
      ? { ...r, start: r.start + 1, end: r.end + 1 }
      : r.end > markEnd
        ? { ...r, end: r.end + 1 }
        : r,
  );
  return { ...marked, content: shifted, styleRuns: runs };
}

function cssEscapeAttr(value: string): string {
  if (typeof CSS !== "undefined" && typeof CSS.escape === "function") {
    return CSS.escape(value);
  }
  return value.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

/** Last visual line of a (possibly wrapped) href span, in viewport coords. */
export function lastLineClientRect(el: HTMLElement): DOMRect | null {
  const rects = el.getClientRects();
  if (rects.length > 0) {
    return rects.item(rects.length - 1);
  }
  const box = el.getBoundingClientRect();
  if (!box.width && !box.height) return null;
  return box;
}

/** Href span inside a painted text root whose run starts near `start`. */
export function findDocsHrefSpan(
  root: HTMLElement | null,
  href: string,
  start?: number,
): HTMLElement | null {
  if (!root || !href) return null;
  const links = Array.from(
    root.querySelectorAll<HTMLElement>("[data-docs-href]"),
  ).filter((el) => (el.getAttribute("data-docs-href") || "") === href);
  if (!links.length) return null;
  if (start == null || links.length === 1) return links[0]!;
  let best: HTMLElement | null = null;
  let bestDist = Infinity;
  for (const el of links) {
    try {
      const pre = document.createRange();
      pre.selectNodeContents(root);
      pre.setEndBefore(el);
      const off = pre.toString().length;
      const len = Math.max(1, (el.textContent || "").length);
      if (start >= off && start < off + len) return el;
      const dist = Math.abs(off - start);
      if (dist < bestDist) {
        bestDist = dist;
        best = el;
      }
    } catch {
      /* ignore */
    }
  }
  return best || links[0]!;
}

/** Live href node for the open link chip (Storymap, Docs, or Clean AI cell). */
export function findDocsLinkAnchorEl(args: {
  blockId: string;
  href: string;
  start: number;
}): HTMLElement | null {
  if (typeof document === "undefined") return null;
  const { blockId, href, start } = args;
  const id = cssEscapeAttr(blockId);
  const storyRoot = document.querySelector(`[data-storymap-text="${id}"]`);
  if (storyRoot instanceof HTMLElement) {
    return findDocsHrefSpan(storyRoot, href, start);
  }
  const docsRoot = document.querySelector(
    `[data-docs-text][data-block-id="${id}"]`,
  );
  if (docsRoot instanceof HTMLElement) {
    return findDocsHrefSpan(docsRoot, href, start);
  }
  const nl = blockId.indexOf("\n");
  if (nl >= 0) {
    const rowId = cssEscapeAttr(blockId.slice(0, nl));
    const fieldId = cssEscapeAttr(blockId.slice(nl + 1));
    const cell =
      document.querySelector(
        `[data-sheet-row="${rowId}"][data-sheet-field="${fieldId}"] [data-docs-href]`,
      ) ||
      document.querySelector(
        `[data-sheet-row="${rowId}"][data-sheet-field="${fieldId}"]`,
      );
    if (cell instanceof HTMLElement) return cell;
  }
  return null;
}
