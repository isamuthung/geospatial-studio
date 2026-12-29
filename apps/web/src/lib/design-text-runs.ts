/** Character-level typography runs for Docs selection styles. */

import type {
  DesignTextBlock,
  DesignTextStyleRun,
} from "@/lib/design-document";
import { designFontSizeCssPx, fontStack } from "@/lib/design-style";

export type { DesignTextStyleRun };

export type StyleRunPatch = Partial<
  Omit<DesignTextStyleRun, "start" | "end" | "href" | "citationId" | "csvSourceId">
> & {
  href?: string | null;
  citationId?: string | null;
  csvSourceId?: string | null;
  citationRole?: DesignTextStyleRun["citationRole"];
  citationPreserve?: boolean;
};

const RUN_KEYS: (keyof StyleRunPatch)[] = [
  "fontFamily",
  "fontSize",
  "fontWeight",
  "fontStyle",
  "underline",
  "color",
  "highlight",
  "href",
];

export function isStyleRunPatch(patch: Partial<DesignTextBlock>): boolean {
  return RUN_KEYS.some((k) => k in patch);
}

/** Split a StyleToolbar patch into selection-run props vs block-level props. */
export function splitTextStylePatch(patch: Partial<DesignTextBlock>): {
  run: StyleRunPatch;
  block: Partial<DesignTextBlock>;
} {
  const run: StyleRunPatch = {};
  const block: Partial<DesignTextBlock> = { ...patch };
  for (const k of RUN_KEYS) {
    if (k in patch) {
      (run as Record<string, unknown>)[k] = patch[k as keyof DesignTextBlock];
      delete (block as Record<string, unknown>)[k];
    }
  }
  // Role is paragraph-level unless the selection is the whole block (handled by caller).
  return { run, block };
}

function clampRange(start: number, end: number, len: number) {
  const s = Math.max(0, Math.min(start, len));
  const e = Math.max(s, Math.min(end, len));
  return { start: s, end: e };
}

/** Keep custom / Connect in-text when the marked characters change. */
function preserveCiteMarkIfTextChanged(
  prev: DesignTextStyleRun,
  next: DesignTextStyleRun,
  oldText?: string,
  newText?: string,
): DesignTextStyleRun {
  if (next.citationRole !== "mark" || next.citationPreserve) return next;
  if (oldText == null || newText == null) return next;
  if (
    oldText.slice(prev.start, prev.end) ===
    newText.slice(next.start, next.end)
  ) {
    return next;
  }
  return { ...next, citationPreserve: true };
}

function sameRunStyle(a: DesignTextStyleRun, b: DesignTextStyleRun) {
  return (
    a.fontFamily === b.fontFamily &&
    a.fontSize === b.fontSize &&
    a.fontWeight === b.fontWeight &&
    a.fontStyle === b.fontStyle &&
    a.underline === b.underline &&
    a.color === b.color &&
    a.highlight === b.highlight &&
    (a.href || null) === (b.href || null) &&
    (a.citationId || null) === (b.citationId || null) &&
    (a.csvSourceId || null) === (b.csvSourceId || null) &&
    (a.citationRole || null) === (b.citationRole || null) &&
    Boolean(a.citationPreserve) === Boolean(b.citationPreserve) &&
    (a.textAlign || null) === (b.textAlign || null) &&
    a.lineHeight === b.lineHeight &&
    (a.role || null) === (b.role || null)
  );
}

export function mergeStyleRuns(
  runs: DesignTextStyleRun[],
): DesignTextStyleRun[] {
  return mergeAdjacent(runs);
}

function mergeAdjacent(runs: DesignTextStyleRun[]): DesignTextStyleRun[] {
  if (!runs.length) return [];
  const sorted = [...runs].sort((a, b) => a.start - b.start || a.end - b.end);
  const out: DesignTextStyleRun[] = [];
  for (const r of sorted) {
    if (r.end <= r.start) continue;
    const prev = out[out.length - 1];
    if (prev && prev.end === r.start && sameRunStyle(prev, r)) {
      prev.end = r.end;
    } else {
      out.push({ ...r });
    }
  }
  return out;
}

/** Paint typography onto [start, end) inside a text block’s styleRuns. */
export function applyStyleRunPatch(
  block: DesignTextBlock,
  start: number,
  end: number,
  patch: StyleRunPatch,
): DesignTextBlock {
  const content = block.content || "";
  const { start: s, end: e } = clampRange(start, end, content.length);
  if (e <= s) return block;

  const existing = block.styleRuns || [];
  const next: DesignTextStyleRun[] = [];

  for (const run of existing) {
    if (run.end <= s || run.start >= e) {
      next.push(run);
      continue;
    }
    if (run.start < s) {
      next.push({ ...run, end: s });
    }
    if (run.end > e) {
      next.push({ ...run, start: e });
    }
  }

  const prior = styleRunAt(existing, s);
  next.push({
    start: s,
    end: e,
    // Keep prior run styles in this range so size/font edits don't wipe siblings.
    ...(prior ? omitRunOffsets(prior) : null),
    ...patch,
    ...(patch.href === null ? { href: undefined } : null),
    ...(patch.citationId === null ? { citationId: undefined } : null),
  });

  // Drop explicit null href so mergeAdjacent doesn't keep a null field.
  const last = next[next.length - 1]!;
  if (last.href == null) delete last.href;
  if (last.citationId == null) delete last.citationId;

  return {
    ...block,
    styleRuns: mergeAdjacent(next),
  };
}

/**
 * A caret font change. Characters already on the page keep the font they
 * show. The block font becomes `fontFamily`, so the next characters use it.
 */
export function adoptCaretFont(
  block: DesignTextBlock,
  caret: number,
  fontFamily: NonNullable<DesignTextBlock["fontFamily"]>,
): DesignTextBlock {
  const content = block.content || "";
  const len = content.length;
  if (!len) return { ...block, fontFamily };
  const at = Math.max(0, Math.min(caret, len));
  const cuts = new Set<number>([0, len]);
  if (at > 0 && at < len) cuts.add(at);
  for (const run of block.styleRuns || []) {
    if (run.start > 0 && run.start < len) cuts.add(run.start);
    if (run.end > 0 && run.end < len) cuts.add(run.end);
  }
  const points = [...cuts].sort((a, b) => a - b);
  let next = block;
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i]!;
    const b = points[i + 1]!;
    if (b <= a) continue;
    const shown =
      styleRunAt(block.styleRuns, a)?.fontFamily || block.fontFamily || "arial";
    next = applyStyleRunPatch(next, a, b, { fontFamily: shown });
  }
  return { ...next, fontFamily };
}

/**
 * Typography showing at a caret. Uses the character just before the caret,
 * then the block's own font, size, and weight.
 */
export function styleForCaret(
  block: DesignTextBlock,
  caret: number,
): StyleRunPatch {
  const len = (block.content || "").length;
  const index = len === 0 ? -1 : caret <= 0 ? 0 : Math.min(caret - 1, len - 1);
  const run = index >= 0 ? styleRunAt(block.styleRuns, index) : null;
  const style: StyleRunPatch = {};
  const fontFamily = run?.fontFamily || block.fontFamily;
  if (fontFamily) style.fontFamily = fontFamily;
  const fontSize = run?.fontSize ?? block.fontSize;
  if (fontSize != null) style.fontSize = fontSize;
  const fontWeight = run?.fontWeight ?? block.fontWeight;
  if (fontWeight != null) style.fontWeight = fontWeight;
  const fontStyle = run?.fontStyle || block.fontStyle;
  if (fontStyle) style.fontStyle = fontStyle;
  if (run?.underline || block.underline) style.underline = true;
  const color = run?.color || block.color;
  if (color) style.color = color;
  const highlight = run?.highlight || block.highlight;
  if (highlight) style.highlight = highlight;
  return style;
}

/** Font size the ribbon should show for a caret or a range. Null when the range mixes sizes. */
export function docsFontSizeAt(
  block: DesignTextBlock,
  start: number,
  end: number,
): number | null {
  const len = (block.content || "").length;
  const fallback = block.fontSize ?? 11;
  const s = Math.max(0, Math.min(start, len));
  const e = Math.max(s, Math.min(end, len));
  if (e <= s) return styleForCaret(block, s).fontSize ?? fallback;
  let size: number | null = null;
  for (let i = s; i < e; i++) {
    const n = styleRunAt(block.styleRuns, i)?.fontSize ?? fallback;
    if (size == null) size = n;
    else if (size !== n) return null;
  }
  return size ?? fallback;
}

/**
 * Pasted characters are plain. They take `style` and nothing else (no link
 * or citation). Characters outside [start, end) are unchanged.
 */
export function stampPlainStyle(
  block: DesignTextBlock,
  start: number,
  end: number,
  style: StyleRunPatch,
): DesignTextBlock {
  const content = block.content || "";
  const { start: s, end: e } = clampRange(start, end, content.length);
  if (e <= s) return block;
  const next: DesignTextStyleRun[] = [];
  for (const run of block.styleRuns || []) {
    if (run.end <= s || run.start >= e) {
      next.push(run);
      continue;
    }
    if (run.start < s) next.push({ ...run, end: s });
    if (run.end > e) next.push({ ...run, start: e });
  }
  const stamped: DesignTextStyleRun = { start: s, end: e };
  if (style.fontFamily) stamped.fontFamily = style.fontFamily;
  if (style.fontSize != null) stamped.fontSize = style.fontSize;
  if (style.fontWeight != null) stamped.fontWeight = style.fontWeight;
  if (style.fontStyle) stamped.fontStyle = style.fontStyle;
  if (style.underline) stamped.underline = true;
  if (style.color) stamped.color = style.color;
  if (style.highlight) stamped.highlight = style.highlight;
  if (
    stamped.fontFamily ||
    stamped.fontSize != null ||
    stamped.fontWeight != null ||
    stamped.fontStyle ||
    stamped.underline ||
    stamped.color ||
    stamped.highlight
  ) {
    next.push(stamped);
  }
  const merged = mergeAdjacent(next);
  return { ...block, styleRuns: merged.length ? merged : undefined };
}

/**
 * An insert that landed inside an older font run. Those new characters take
 * the block's current font; the surrounding characters stay as they were.
 */
export function paintInsertedFont(
  block: DesignTextBlock,
  insertStart: number,
  insertEnd: number,
): DesignTextBlock {
  if (insertEnd <= insertStart) return block;
  const font = block.fontFamily;
  if (!font) return block;
  const cover = styleRunAt(block.styleRuns, insertStart);
  if (!cover?.fontFamily || cover.fontFamily === font) return block;
  if (cover.start >= insertEnd) return block;
  return applyStyleRunPatch(block, insertStart, insertEnd, { fontFamily: font });
}

function isLockedCiteFace(run: DesignTextStyleRun): boolean {
  const role = run.citationRole;
  if (role === "mark") return true;
  if (role === "quote" || role === "paraphrase" || role === "entry") {
    return false;
  }
  return Boolean(run.citationId);
}

/**
 * Stamp typography onto [start, end) without flattening mixed citation runs.
 * Header / Subheader on a paragraph must keep `(Quote n)` marks intact.
 */
export function overlayStyleRunPatch(
  block: DesignTextBlock,
  start: number,
  end: number,
  patch: StyleRunPatch,
): DesignTextBlock {
  const content = block.content || "";
  const { start: s, end: e } = clampRange(start, end, content.length);
  if (e <= s) return block;

  const existing = block.styleRuns || [];
  const kept: DesignTextStyleRun[] = [];
  const interior: DesignTextStyleRun[] = [];

  for (const run of existing) {
    if (run.end <= s || run.start >= e) {
      kept.push(run);
      continue;
    }
    if (run.start < s) kept.push({ ...run, end: s });
    if (run.end > e) kept.push({ ...run, start: e });
    const a = Math.max(run.start, s);
    const b = Math.min(run.end, e);
    if (b <= a) continue;
    if (isLockedCiteFace(run)) {
      interior.push({ ...run, start: a, end: b });
    } else {
      interior.push({
        ...run,
        start: a,
        end: b,
        ...patch,
        ...(patch.href === null ? { href: undefined } : null),
        ...(patch.citationId === null ? { citationId: undefined } : null),
      });
    }
  }

  interior.sort((a, b) => a.start - b.start || a.end - b.end);
  let pos = s;
  for (const seg of interior) {
    if (seg.start > pos) {
      kept.push({ start: pos, end: seg.start, ...patch });
    }
    kept.push(seg);
    pos = Math.max(pos, seg.end);
  }
  if (pos < e) kept.push({ start: pos, end: e, ...patch });

  const cleaned = kept.map((run) => {
    const next = { ...run };
    if (next.href == null) delete next.href;
    if (next.citationId == null) delete next.citationId;
    return next;
  });

  return {
    ...block,
    styleRuns: mergeAdjacent(cleaned),
  };
}

function omitRunOffsets(run: DesignTextStyleRun): StyleRunPatch {
  const { start: _s, end: _e, ...rest } = run;
  return rest;
}

/** Map a DOM Range inside `root` to plain-text offsets (textContent order). */
export function selectionOffsetsInElement(
  root: HTMLElement,
): { start: number; end: number } | null {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return null;
  const range = sel.getRangeAt(0);
  if (!root.contains(range.commonAncestorContainer)) return null;

  function offsetAt(node: Node, offset: number): number {
    const pre = document.createRange();
    pre.selectNodeContents(root);
    pre.setEnd(node, offset);
    return pre.toString().length;
  }

  try {
    const start = offsetAt(range.startContainer, range.startOffset);
    const end = offsetAt(range.endContainer, range.endOffset);
    if (end < start) return { start: end, end: start };
    return { start, end };
  } catch {
    return null;
  }
}

/** Character ranges the current selection covers, one entry per Docs paragraph. */
export function textBlockRangesInSelection(
  root: HTMLElement,
): { id: string; start: number; end: number }[] {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return [];
  const range = sel.getRangeAt(0);
  const out: { id: string; start: number; end: number }[] = [];
  for (const el of root.querySelectorAll<HTMLElement>(
    "[data-docs-text][data-block-id]",
  )) {
    let hit = false;
    try {
      hit = range.intersectsNode(el);
    } catch {
      hit = false;
    }
    if (!hit) continue;
    const id = el.getAttribute("data-block-id");
    if (!id) continue;
    const len = (el.textContent || "").length;
    let start = 0;
    let end = len;
    try {
      if (el.contains(range.startContainer)) {
        const pre = document.createRange();
        pre.selectNodeContents(el);
        pre.setEnd(range.startContainer, range.startOffset);
        start = pre.toString().length;
      }
      if (el.contains(range.endContainer)) {
        const pre = document.createRange();
        pre.selectNodeContents(el);
        pre.setEnd(range.endContainer, range.endOffset);
        end = pre.toString().length;
      }
    } catch {
      continue;
    }
    if (end < start) {
      const swap = start;
      start = end;
      end = swap;
    }
    if (end > start) out.push({ id, start, end });
  }
  return out;
}

export function setSelectionOffsets(
  root: HTMLElement,
  start: number,
  end: number,
) {
  const sel = window.getSelection();
  if (!sel) return;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let pos = 0;
  let startNode: Text | null = null;
  let startOff = 0;
  let endNode: Text | null = null;
  let endOff = 0;
  let node = walker.nextNode() as Text | null;
  while (node) {
    const len = node.data.length;
    if (!startNode && pos + len >= start) {
      startNode = node;
      startOff = start - pos;
    }
    if (!endNode && pos + len >= end) {
      endNode = node;
      endOff = end - pos;
      break;
    }
    pos += len;
    node = walker.nextNode() as Text | null;
  }
  if (!startNode) return;
  if (!endNode) {
    endNode = startNode;
    endOff = startOff;
  }
  const range = document.createRange();
  try {
    range.setStart(startNode, Math.min(startOff, startNode.length));
    range.setEnd(endNode, Math.min(endOff, endNode.length));
    sel.removeAllRanges();
    sel.addRange(range);
  } catch {
    /* ignore */
  }
}

/** Run `fn` without letting the browser jump scroll to keep a selection in view. */
export function withPreservedScroll(
  fn: () => void,
  from?: Element | null,
) {
  const scrollers: { el: Element; top: number; left: number }[] = [];
  const seen = new Set<Element>();
  function collect(start: Element | null | undefined) {
    let cur: Element | null = start || null;
    while (cur) {
      if (!seen.has(cur)) {
        seen.add(cur);
        if (
          cur.scrollHeight > cur.clientHeight + 1 ||
          cur.scrollWidth > cur.clientWidth + 1
        ) {
          scrollers.push({
            el: cur,
            top: cur.scrollTop,
            left: cur.scrollLeft,
          });
        }
      }
      cur = cur.parentElement;
    }
  }
  collect(from || null);
  if (typeof document !== "undefined") {
    const active = document.activeElement;
    if (active instanceof Element) collect(active);
  }
  const winX = window.scrollX;
  const winY = window.scrollY;
  fn();
  for (const s of scrollers) {
    s.el.scrollTop = s.top;
    s.el.scrollLeft = s.left;
  }
  window.scrollTo(winX, winY);
}

/** Split style runs when Enter breaks a paragraph into two blocks at `at`. */
export function splitStyleRunsAt(
  runs: DesignTextStyleRun[] | undefined,
  at: number,
): [DesignTextStyleRun[] | undefined, DesignTextStyleRun[] | undefined] {
  if (!runs?.length) return [undefined, undefined];
  const left: DesignTextStyleRun[] = [];
  const right: DesignTextStyleRun[] = [];
  for (const r of runs) {
    if (r.end <= at) {
      left.push(r);
      continue;
    }
    if (r.start >= at) {
      right.push({ ...r, start: r.start - at, end: r.end - at });
      continue;
    }
    if (r.start < at) left.push({ ...r, end: at });
    if (r.end > at) {
      right.push({ ...r, start: 0, end: r.end - at });
    }
  }
  const leftOut = left.filter((r) => r.end > r.start);
  const rightOut = right.filter((r) => r.end > r.start);
  return [
    leftOut.length ? leftOut : undefined,
    rightOut.length ? rightOut : undefined,
  ];
}

function clampRunToLen(
  r: DesignTextStyleRun,
  newLen: number,
): DesignTextStyleRun {
  const start = Math.max(0, Math.min(r.start, newLen));
  const end = Math.max(start, Math.min(r.end, newLen));
  return { ...r, start, end };
}

function findNearestUnusedIndex(
  haystack: string,
  needle: string,
  hint: number,
  used: { start: number; end: number }[],
  windowStart = 0,
  windowEnd = haystack.length,
): number {
  if (!needle) return -1;
  const lo = Math.max(0, windowStart);
  const hi = Math.max(lo, Math.min(haystack.length, windowEnd));
  let best = -1;
  let bestDist = Infinity;
  let from = lo;
  while (from <= hi - needle.length) {
    const i = haystack.indexOf(needle, from);
    if (i < 0 || i > hi - needle.length) break;
    const j = i + needle.length;
    if (j > hi) {
      from = i + 1;
      continue;
    }
    const overlap = used.some((u) => i < u.end && j > u.start);
    if (!overlap) {
      const d = Math.abs(i - hint);
      if (d < bestDist) {
        best = i;
        bestDist = d;
      }
    }
    from = i + 1;
  }
  return best;
}

/** Longest slice of `newBody[winStart, winEnd)` that is still part of `orig`. */
function longestOrigLeftover(
  orig: string,
  newBody: string,
  winStart: number,
  winEnd: number,
): { start: number; end: number } | null {
  const lo = Math.max(0, Math.min(winStart, newBody.length));
  const hi = Math.max(lo, Math.min(winEnd, newBody.length));
  let best: { start: number; end: number } | null = null;
  let bestLen = 0;
  for (let i = lo; i < hi; i++) {
    if (hi - i <= bestLen) break;
    for (let j = hi; j > i; j--) {
      const n = j - i;
      if (n <= bestLen) break;
      const piece = newBody.slice(i, j);
      if (!piece.trim()) continue;
      if (orig.includes(piece)) {
        best = { start: i, end: j };
        bestLen = n;
        break;
      }
    }
  }
  return best;
}

/** Pair old href spans to shifted spans by URL + nearest start (not array index). */
function pairHyperlinkRuns(
  oldLinks: DesignTextStyleRun[],
  shiftedLinks: DesignTextStyleRun[],
): { oldIndex: number; shiftedIndex: number }[] {
  const pairs: { oldIndex: number; shiftedIndex: number; d: number }[] = [];
  for (let i = 0; i < oldLinks.length; i++) {
    for (let j = 0; j < shiftedLinks.length; j++) {
      if ((oldLinks[i]!.href || "") !== (shiftedLinks[j]!.href || "")) continue;
      pairs.push({
        oldIndex: i,
        shiftedIndex: j,
        d: Math.abs(shiftedLinks[j]!.start - oldLinks[i]!.start),
      });
    }
  }
  pairs.sort((a, b) => a.d - b.d || a.oldIndex - b.oldIndex);
  const usedOld = new Set<number>();
  const usedSh = new Set<number>();
  const out: { oldIndex: number; shiftedIndex: number }[] = [];
  for (const p of pairs) {
    if (usedOld.has(p.oldIndex) || usedSh.has(p.shiftedIndex)) continue;
    usedOld.add(p.oldIndex);
    usedSh.add(p.shiftedIndex);
    out.push({ oldIndex: p.oldIndex, shiftedIndex: p.shiftedIndex });
  }
  return out;
}

function inferReplaceRange(
  oldText: string,
  newText: string,
): { from: number; to: number; insertLen: number } {
  let prefix = 0;
  const min = Math.min(oldText.length, newText.length);
  while (prefix < min && oldText[prefix] === newText[prefix]) prefix++;
  let oldEnd = oldText.length;
  let newEnd = newText.length;
  while (
    oldEnd > prefix &&
    newEnd > prefix &&
    oldText[oldEnd - 1] === newText[newEnd - 1]
  ) {
    oldEnd--;
    newEnd--;
  }
  return { from: prefix, to: oldEnd, insertLen: newEnd - prefix };
}

function alignDeletion(
  oldText: string,
  newText: string,
  delLen: number,
  caretBefore: number,
  caretAfter?: number,
): { from: number; to: number } {
  const matches = (from: number) =>
    from >= 0 &&
    from + delLen <= oldText.length &&
    oldText.slice(0, from) + oldText.slice(from + delLen) === newText;

  const marked = Math.max(0, Math.min(caretBefore, oldText.length));
  const backspaceFrom = marked - delLen;
  if (matches(backspaceFrom)) {
    return { from: backspaceFrom, to: backspaceFrom + delLen };
  }
  if (caretAfter != null && matches(caretAfter)) {
    return { from: caretAfter, to: caretAfter + delLen };
  }
  if (matches(marked)) return { from: marked, to: marked + delLen };

  const inf = inferReplaceRange(oldText, newText);
  if (inf.insertLen === 0 && inf.to - inf.from === delLen) {
    return { from: inf.from, to: inf.to };
  }
  for (let from = 0; from <= oldText.length - delLen; from++) {
    if (matches(from)) return { from, to: from + delLen };
  }
  return { from: inf.from, to: inf.from + delLen };
}

function stripHyperlinkPaint(
  r: DesignTextStyleRun,
): DesignTextStyleRun | null {
  const next: DesignTextStyleRun = { ...r, href: undefined };
  delete next.href;
  if (next.color === "#1a73e8") delete next.color;
  if (next.underline) delete next.underline;
  const hasPaint =
    next.fontFamily != null ||
    next.fontSize != null ||
    next.fontWeight != null ||
    next.fontStyle != null ||
    next.underline ||
    next.color != null ||
    next.highlight != null ||
    next.citationId != null ||
    next.citationRole != null ||
    next.csvSourceId != null ||
    next.textAlign != null ||
    next.lineHeight != null ||
    next.role != null;
  return hasPaint ? next : null;
}

/** True when `slice` is `orig` with extra characters typed strictly inside (not at either end). */
function isInfixExpansion(orig: string, slice: string): boolean {
  if (slice.length <= orig.length || !orig) return false;
  const extra = slice.length - orig.length;
  for (let i = 1; i < orig.length; i++) {
    if (
      slice.slice(0, i) === orig.slice(0, i) &&
      slice.slice(i + extra) === orig.slice(i)
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Keep href / citation-mark spans on the original wording, not a sticky index
 * window. Typing at either end stays outside; infix characters may join.
 * Never jump a link onto a duplicate phrase elsewhere in the paragraph.
 */
export function snapHyperlinkRunsToText(
  oldBody: string,
  oldRuns: DesignTextStyleRun[] | undefined,
  newBody: string,
  shifted: DesignTextStyleRun[] | undefined,
  opts?: { avoid?: { start: number; end: number }[] },
): DesignTextStyleRun[] | undefined {
  const oldLinks = (oldRuns || []).filter(isEdgeLockedStyleRun);
  if (!oldLinks.length) return shifted;
  const shiftedLinks = (shifted || []).filter(isEdgeLockedStyleRun);
  const rest: DesignTextStyleRun[] = [];
  for (const r of shifted || []) {
    if (!isEdgeLockedStyleRun(r)) rest.push(r);
  }
  const placed: DesignTextStyleRun[] = [];
  const used: { start: number; end: number }[] = [];
  const claimedShifted = new Set<number>();
  const assignments = pairHyperlinkRuns(oldLinks, shiftedLinks);
  const avoid = opts?.avoid || [];
  const overlapsAvoid = (start: number, end: number) =>
    avoid.some((a) => start < a.end && end > a.start);

  const tryPlace = (
    old: DesignTextStyleRun,
    start: number,
    end: number,
    shiftedIdx?: number,
  ): boolean => {
    if (end <= start) return false;
    if (!newBody.slice(start, end).trim()) return false;
    if (overlapsAvoid(start, end)) return false;
    if (used.some((u) => start < u.end && end > u.start)) return false;
    placed.push({ ...old, start, end });
    used.push({ start, end });
    if (shiftedIdx != null) claimedShifted.add(shiftedIdx);
    return true;
  };

  for (let i = 0; i < oldLinks.length; i++) {
    const old = oldLinks[i]!;
    const orig = oldBody.slice(old.start, old.end);
    if (!orig.trim()) continue;
    const shiftedIdx = assignments.find((a) => a.oldIndex === i)?.shiftedIndex;
    const shiftedLink =
      shiftedIdx != null ? shiftedLinks[shiftedIdx] : undefined;
    const hint = shiftedLink?.start ?? old.start;
    const winStart = shiftedLink
      ? Math.min(shiftedLink.start, hint)
      : hint;
    const winEnd = shiftedLink
      ? Math.max(shiftedLink.end, hint + orig.length)
      : Math.min(newBody.length, hint + orig.length);

    if (shiftedLink && shiftedIdx != null) {
      const slice = newBody.slice(shiftedLink.start, shiftedLink.end);
      if (
        slice &&
        (orig.includes(slice) || isInfixExpansion(orig, slice)) &&
        tryPlace(old, shiftedLink.start, shiftedLink.end, shiftedIdx)
      ) {
        continue;
      }
    }

    const exact = findNearestUnusedIndex(
      newBody,
      orig,
      hint,
      used,
      winStart,
      winEnd,
    );
    if (exact >= 0 && tryPlace(old, exact, exact + orig.length, shiftedIdx)) {
      continue;
    }
    if (!shiftedLink || shiftedIdx == null) continue;
    const slice = newBody.slice(shiftedLink.start, shiftedLink.end);
    const inner = slice.indexOf(orig);
    if (inner >= 0) {
      const s = shiftedLink.start + inner;
      if (tryPlace(old, s, s + orig.length, shiftedIdx)) continue;
    }
    const leftover = longestOrigLeftover(
      orig,
      newBody,
      shiftedLink.start,
      shiftedLink.end,
    );
    if (leftover) tryPlace(old, leftover.start, leftover.end, shiftedIdx);
  }

  for (let i = 0; i < shiftedLinks.length; i++) {
    if (claimedShifted.has(i)) continue;
    const sh = shiftedLinks[i]!;
    const slice = newBody.slice(sh.start, sh.end);
    const keepHref =
      Boolean(slice.trim()) &&
      !overlapsAvoid(sh.start, sh.end) &&
      oldLinks.some(
        (old) =>
          (old.href || "") === (sh.href || "") &&
          oldBody.slice(old.start, old.end).includes(slice),
      );
    if (keepHref) {
      placed.push({ ...sh });
      continue;
    }
    const leftover = stripHyperlinkPaint(sh);
    if (leftover) rest.push(leftover);
  }

  const out = mergeAdjacent(
    [...rest, ...placed].filter((r) => r.end > r.start),
  );
  return out.length ? out : undefined;
}

/**
 * Shift style runs after an edit at `caretBefore` with length delta.
 * Inserts at a hyperlink’s start/end stay *outside* the link (GDocs-like).
 * Deletions map through the removed range so the last/first letter of a
 * link is not left on a neighbor, and Backspace before a link does not
 * grow the underline backward.
 *
 * `caretAfter` (optional) distinguishes Backspace (caret moved left) from
 * Delete / selection-replace (caret stayed). Omit = treat negative delta
 * as Backspace (deleted text ends at `caretBefore`).
 *
 * Pass `oldText` / `newText` so href runs stay glued to the highlighted
 * phrase instead of to character offsets.
 */
export function shiftStyleRunsAfterEdit(
  runs: DesignTextStyleRun[] | undefined,
  caretBefore: number,
  oldLen: number,
  newLen: number,
  caretAfter?: number,
  oldText?: string,
  newText?: string,
): DesignTextStyleRun[] | undefined {
  if (!runs?.length) return runs;
  const delta = newLen - oldLen;
  const finish = (next: DesignTextStyleRun[] | undefined) => {
    const merged = next?.length ? mergeAdjacent(next) : undefined;
    if (
      oldText != null &&
      newText != null &&
      oldText.length === oldLen &&
      newText.length === newLen
    ) {
      return snapHyperlinkRunsToText(oldText, runs, newText, merged);
    }
    return merged;
  };

  if (delta === 0) {
    const next = runs
      .map((r) =>
        preserveCiteMarkIfTextChanged(
          r,
          clampRunToLen(r, newLen),
          oldText,
          newText,
        ),
      )
      .filter((r) => r.end > r.start);
    return finish(next);
  }

  if (delta > 0) {
    const at = Math.max(0, Math.min(caretBefore, oldLen));
    const next = runs
      .map((r) => {
        const shifted =
          r.end <= at
            ? r
            : r.start >= at
              ? { ...r, start: r.start + delta, end: r.end + delta }
              : { ...r, end: r.end + delta };
        return preserveCiteMarkIfTextChanged(
          r,
          clampRunToLen(shifted, newLen),
          oldText,
          newText,
        );
      })
      .filter((r) => r.end > r.start);
    return finish(next);
  }

  const marked = Math.max(0, Math.min(caretBefore, oldLen));
  const movedLeft = caretAfter == null || caretAfter < marked;
  const delEnd = movedLeft ? marked : marked - delta;
  const delStart = delEnd + delta;
  let from = Math.max(0, Math.min(delStart, oldLen));
  let to = Math.max(from, Math.min(delEnd, oldLen));
  if (
    oldText != null &&
    newText != null &&
    oldText.length === oldLen &&
    newText.length === newLen
  ) {
    const inf = inferReplaceRange(oldText, newText);
    if (inf.insertLen === 0 && inf.to - inf.from === -delta) {
      const aligned = alignDeletion(
        oldText,
        newText,
        -delta,
        marked,
        caretAfter,
      );
      from = aligned.from;
      to = aligned.to;
    }
  }
  const map = (i: number) => {
    if (i <= from) return i;
    if (i >= to) return i + delta;
    return from;
  };
  const next = runs
    .map((r) => {
      let start = map(r.start);
      let end = map(r.end);
      // Hyperlinks must not absorb characters that were outside the span.
      // A delete entirely before the link only shifts it; it never grows left.
      if (isEdgeLockedStyleRun(r) && to <= r.start) {
        start = r.start + delta;
        end = r.end + delta;
      }
      return preserveCiteMarkIfTextChanged(
        r,
        clampRunToLen({ ...r, start, end }, newLen),
        oldText,
        newText,
      );
    })
    .filter((r) => r.end > r.start);
  return finish(next);
}

/** Shift runs using the actual before/after strings so hyperlinks stay on wording. */
export function shiftStyleRunsForText(
  runs: DesignTextStyleRun[] | undefined,
  caretBefore: number,
  oldText: string,
  newText: string,
  caretAfter?: number,
): DesignTextStyleRun[] | undefined {
  return shiftStyleRunsAfterEdit(
    runs,
    caretBefore,
    oldText.length,
    newText.length,
    caretAfter,
    oldText,
    newText,
  );
}

/**
 * Insert clipboard / plain text without growing hyperlinks or citation marks.
 * A caret inside a link splits it; the inserted characters stay unlinked.
 */
export function shiftStyleRunsForPlainInsert(
  runs: DesignTextStyleRun[] | undefined,
  at: number,
  insertLen: number,
  oldText: string,
  newText: string,
): DesignTextStyleRun[] | undefined {
  if (insertLen <= 0) {
    return shiftStyleRunsForText(runs, at, oldText, newText, at);
  }
  const caret = Math.max(0, Math.min(at, oldText.length));
  const next = (runs || []).flatMap((r) => {
    if (r.end <= caret) return [r];
    if (r.start >= caret) {
      return [
        {
          ...r,
          start: r.start + insertLen,
          end: r.end + insertLen,
        },
      ];
    }
    const left = { ...r, end: caret };
    const right = {
      ...r,
      start: caret + insertLen,
      end: r.end + insertLen,
    };
    return [left, right].filter((x) => x.end > x.start);
  });
  const clamped = next
    .map((r) => clampRunToLen(r, newText.length))
    .filter((r) => r.end > r.start);
  const merged = clamped.length ? mergeAdjacent(clamped) : undefined;
  return snapHyperlinkRunsToText(oldText, runs, newText, merged, {
    avoid: [{ start: caret, end: caret + insertLen }],
  });
}

export function isCsvChipStyleRun(r: DesignTextStyleRun): boolean {
  return Boolean(r.csvSourceId);
}

/** Blue underlined URL span — not a citation quote / mark / CSV chip. */
export function isHyperlinkStyleRun(r: DesignTextStyleRun): boolean {
  return Boolean(
    r.href &&
      !r.csvSourceId &&
      r.citationRole !== "quote" &&
      r.citationRole !== "paraphrase" &&
      r.citationRole !== "mark",
  );
}

/** In-text citation unit — Credits jump target; surrounding prose stays plain. */
export function isCitationMarkStyleRun(r: DesignTextStyleRun): boolean {
  return r.citationRole === "mark";
}

/**
 * Spans that must not absorb characters typed at either edge (GDocs-like).
 * Hyperlinks and in-text citation marks both stay glued to their original text.
 */
export function isEdgeLockedStyleRun(r: DesignTextStyleRun): boolean {
  return (
    isHyperlinkStyleRun(r) ||
    isCitationMarkStyleRun(r) ||
    isCsvChipStyleRun(r)
  );
}

/** Link whose leading edge is at `caret`, or (when treatAsStart) its first glyph. */
export function hyperlinkRunAtLeadingEdge(
  runs: DesignTextStyleRun[] | undefined,
  caret: number,
  treatAsStart = false,
): DesignTextStyleRun | undefined {
  if (!runs?.length) return undefined;
  const exact = runs.find(
    (r) => isEdgeLockedStyleRun(r) && r.start === caret && r.end > r.start,
  );
  if (exact) return exact;
  if (!treatAsStart) return undefined;
  return runs.find(
    (r) =>
      isEdgeLockedStyleRun(r) &&
      r.end > r.start &&
      caret >= r.start &&
      caret <= r.start + 1,
  );
}

/**
 * Backspace at the start of a hyperlink: delete the first linked character
 * and shrink the span. Preceding text stays plain.
 */
export function deleteFirstHyperlinkChar(
  body: string,
  runs: DesignTextStyleRun[] | undefined,
  run: DesignTextStyleRun,
): { body: string; styleRuns: DesignTextStyleRun[] | undefined; caret: number } {
  const from = Math.max(0, Math.min(run.start, body.length));
  const to = Math.min(from + 1, body.length);
  const next = body.slice(0, from) + body.slice(to);
  return {
    body: next,
    styleRuns: shiftStyleRunsForText(runs, from, body, next, from),
    caret: from,
  };
}

/**
 * Backspace inside or at the end of a hyperlink (or a highlight that overlaps
 * one): remove only those characters. Leftover original letters stay linked.
 */
export function deleteHyperlinkBackspace(
  body: string,
  runs: DesignTextStyleRun[] | undefined,
  caretStart: number,
  caretEnd: number,
): { body: string; styleRuns: DesignTextStyleRun[] | undefined; caret: number } | null {
  const start = Math.max(0, Math.min(caretStart, caretEnd, body.length));
  const end = Math.max(
    start,
    Math.min(Math.max(caretStart, caretEnd), body.length),
  );
  if (start === end) {
    if (start <= 0) return null;
    const inside = (runs || []).some(
      (r) => isEdgeLockedStyleRun(r) && start > r.start && start <= r.end,
    );
    if (!inside) return null;
    const from = start - 1;
    const next = body.slice(0, from) + body.slice(start);
    return {
      body: next,
      styleRuns: shiftStyleRunsForText(runs, start, body, next, from),
      caret: from,
    };
  }
  const overlaps = (runs || []).some(
    (r) => isEdgeLockedStyleRun(r) && r.start < end && r.end > start,
  );
  if (!overlaps) return null;
  const next = body.slice(0, start) + body.slice(end);
  return {
    body: next,
    styleRuns: shiftStyleRunsForText(runs, end, body, next, start),
    caret: start,
  };
}

export function styleRunToCss(
  run: StyleRunPatch,
  screenScale = 1,
): Record<string, string | number | undefined> {
  return {
    fontFamily: run.fontFamily ? fontStack(run.fontFamily) : undefined,
    fontSize:
      run.fontSize != null
        ? `${designFontSizeCssPx(run.fontSize, run.fontSize, screenScale)}px`
        : undefined,
    fontWeight: run.fontWeight != null ? run.fontWeight : undefined,
    fontStyle: run.fontStyle,
    textDecoration:
      run.underline ||
      (run.href &&
        !run.csvSourceId &&
        run.citationRole !== "quote" &&
        run.citationRole !== "paraphrase" &&
        run.citationRole !== "entry")
        ? "underline"
        : undefined,
    color:
      run.citationRole === "mark" ||
      run.citationRole === "quote" ||
      run.citationRole === "paraphrase" ||
      run.csvSourceId
        ? undefined
        : run.color ||
          (run.href && run.citationRole !== "entry" ? "#1a73e8" : undefined),
    background:
      run.highlight && run.highlight !== "#ffffff" ? run.highlight : undefined,
  };
}

export function styleRunAt(
  runs: DesignTextStyleRun[] | undefined,
  index: number,
): DesignTextStyleRun | null {
  if (!runs?.length) return null;
  for (const r of runs) {
    if (index >= r.start && index < r.end) return r;
  }
  return null;
}

export type DocsTextFace = "bold" | "italic" | "underline";

/** Bold, italic, or underline as that character is shown. */
export function textFaceAt(
  block: DesignTextBlock,
  index: number,
  face: DocsTextFace,
): boolean {
  const run = styleRunAt(block.styleRuns, index);
  if (face === "bold") {
    return (run?.fontWeight ?? block.fontWeight ?? 400) >= 600;
  }
  if (face === "italic") {
    return (run?.fontStyle ?? block.fontStyle) === "italic";
  }
  return Boolean(run?.underline ?? block.underline);
}

/** True when every character in [start, end) already has the face. */
export function rangeFaceIsOn(
  block: DesignTextBlock,
  start: number,
  end: number,
  face: DocsTextFace,
): boolean {
  const len = (block.content || "").length;
  const s = Math.max(0, Math.min(start, len));
  const e = Math.max(s, Math.min(end, len));
  if (e <= s) return true;
  for (let i = s; i < e; i++) {
    if (!textFaceAt(block, i, face)) return false;
  }
  return true;
}

/**
 * Turn a face on or off for [start, end).
 * A range that covers the whole paragraph also sets that paragraph’s default,
 * so the next characters typed at the end keep the same face.
 */
export function applyFaceToggle(
  block: DesignTextBlock,
  start: number,
  end: number,
  face: DocsTextFace,
  on: boolean,
): DesignTextBlock {
  const patch: StyleRunPatch =
    face === "bold"
      ? { fontWeight: on ? 700 : 400 }
      : face === "italic"
        ? { fontStyle: on ? "italic" : "normal" }
        : { underline: on };
  const next = applyStyleRunPatch(block, start, end, patch);
  const len = (block.content || "").length;
  // The whole paragraph, including an empty one, also sets the paragraph default.
  if (start <= 0 && end >= len) {
    return { ...next, ...patch };
  }
  return next;
}

/** True when [start, end) has the face. An empty range uses the paragraph default. */
export function docsFaceIsOn(
  block: DesignTextBlock,
  start: number,
  end: number,
  face: DocsTextFace,
): boolean {
  const len = (block.content || "").length;
  const s = Math.max(0, Math.min(start, len));
  const e = Math.max(s, Math.min(end, len));
  if (e <= s) return textFaceAt(block, 0, face);
  return rangeFaceIsOn(block, s, e, face);
}

/** Paint plain content + styleRuns into a contentEditable (no workflow chrome). */
export function fillPlainStyledText(
  el: HTMLElement,
  content: string,
  runs: DesignTextStyleRun[] | undefined,
  styleScale = 1,
  /** Storymap narrative uses pt to match block `textStyle`; Docs uses scaled px. */
  sizeUnit: "px" | "pt" = "px",
  /**
   * When true, href runs become real `<a target="_blank">` (preview / published).
   * Editors keep spans with `data-docs-href` so contentEditable stays stable.
   */
  linkAsAnchor = false,
  /** Credits: stamp `id="sm-cite-{citationId}"` so in-text hashes can jump here. */
  citationAnchors = false,
  /** Storymap Highlight — amber wash on connected in-text marks. */
  highlightCitations = false,
) {
  el.replaceChildren();
  if (!content) {
    el.appendChild(document.createTextNode(""));
    return;
  }
  if (!runs?.length) {
    el.appendChild(document.createTextNode(content));
    return;
  }
  const anchoredIds = new Set<string>();
  const pts = new Set<number>([0, content.length]);
  for (const r of runs) {
    if (r.start > 0 && r.start < content.length) pts.add(r.start);
    if (r.end > 0 && r.end < content.length) pts.add(r.end);
  }
  const sorted = Array.from(pts).sort((a, b) => a - b);
  for (let i = 0; i < sorted.length - 1; i++) {
    const a = sorted[i]!;
    const b = sorted[i + 1]!;
    if (b <= a) continue;
    const runAt = styleRunAt(runs, a);
    const citeRole = runAt?.citationRole;
    const isCiteQuote = citeRole === "quote";
    const isCiteParaphrase = citeRole === "paraphrase";
    const isCsvChip = Boolean(runAt?.csvSourceId);
    const hrefIsCiteLink =
      Boolean(runAt?.href) &&
      !isCsvChip &&
      !isCiteQuote &&
      !isCiteParaphrase &&
      citeRole !== "entry";
    const hrefIsEntryUrl =
      citeRole === "entry" &&
      Boolean(runAt?.href) &&
      !String(runAt?.href || "").startsWith("#");
    const hrefIsNavigable = hrefIsCiteLink || hrefIsEntryUrl;
    const csvHref = isCsvChip && runAt?.href ? String(runAt.href) : "";
    const node = document.createElement(
      (hrefIsNavigable && linkAsAnchor) || (isCsvChip && linkAsAnchor && csvHref)
        ? "a"
        : "span",
    );
    if (runAt) {
      const isCiteEntry =
        citeRole === "entry" ||
        (citationAnchors &&
          Boolean(runAt.citationId) &&
          citeRole !== "quote" &&
          citeRole !== "mark" &&
          citeRole !== "paraphrase");
      const isCiteMark =
        Boolean(runAt.citationId) &&
        !isCiteQuote &&
        !isCiteParaphrase &&
        !isCiteEntry;
      const slice = content.slice(a, b);
      const isFootnoteMark = isCiteMark && /^\d+$/.test(slice);
      if (runAt.fontFamily) node.style.fontFamily = fontStack(runAt.fontFamily);
      if (runAt.fontSize != null) {
        node.style.fontSize =
          sizeUnit === "pt"
            ? `${runAt.fontSize}pt`
            : `${designFontSizeCssPx(runAt.fontSize, runAt.fontSize, styleScale)}px`;
      }
      if (runAt.fontWeight != null)
        node.style.fontWeight = String(runAt.fontWeight);
      if (isCiteQuote || isCiteParaphrase) {
        node.style.fontStyle = "normal";
        node.style.color = "inherit";
        node.style.textDecoration = "none";
      } else if (runAt.fontStyle) node.style.fontStyle = runAt.fontStyle;
      if (isCsvChip) {
        node.classList.add("sm-csv-chip");
        node.setAttribute("data-csv-source-id", String(runAt.csvSourceId));
        node.style.textDecoration = "none";
        node.style.color = "inherit";
        node.style.background = "transparent";
        node.style.cursor = linkAsAnchor ? "pointer" : "text";
        if (csvHref && node instanceof HTMLAnchorElement) {
          node.href = csvHref;
          node.setAttribute("download", "");
        }
      }
      if (
        !isCsvChip &&
        !isFootnoteMark &&
        !isCiteQuote &&
        !isCiteParaphrase &&
        (runAt.underline ||
          hrefIsNavigable ||
          (isCiteMark && (runAt.href || runAt.citationId)))
      ) {
        node.style.textDecorationLine = "underline";
        if (hrefIsNavigable) {
          node.style.textDecorationSkipInk = "none";
          node.style.textUnderlineOffset = "2px";
        }
      }
      if (isFootnoteMark) {
        node.style.verticalAlign = "super";
        node.style.fontSize = "0.75em";
        node.style.lineHeight = "1";
        node.style.textDecoration = "none";
      }
      if (isCiteQuote || isCiteParaphrase || isCiteMark) {
        node.style.color = "inherit";
      } else if (!isCsvChip && runAt.color) {
        node.style.color = runAt.color;
      }
      if (runAt.highlight && runAt.highlight !== "#ffffff") {
        node.style.background = runAt.highlight;
      } else if (highlightCitations && isCiteMark) {
        node.style.background = "rgba(251, 191, 36, 0.35)";
      }
      if (runAt.lineHeight != null)
        node.style.lineHeight = String(runAt.lineHeight);
      if (runAt.citationId) {
        node.setAttribute("data-citation-id", runAt.citationId);
        if (citeRole) node.setAttribute("data-citation-role", citeRole);
        if (
          citationAnchors &&
          !anchoredIds.has(runAt.citationId)
        ) {
          node.id = `sm-cite-${runAt.citationId}`;
          anchoredIds.add(runAt.citationId);
        }
      }
      if (hrefIsNavigable && runAt.href) {
        node.style.textDecorationSkipInk = "none";
        node.style.textUnderlineOffset = "2px";
        const inPage = runAt.href.startsWith("#");
        if (linkAsAnchor && node instanceof HTMLAnchorElement) {
          node.href = runAt.href;
          if (!inPage) {
            node.target = "_blank";
            node.rel = "noopener noreferrer";
          }
        } else {
          node.setAttribute("data-docs-href", runAt.href);
          node.style.cursor = "text";
        }
      } else if (isCiteMark) {
        node.style.cursor = "pointer";
      }
    }
    const slice = content.slice(a, b);
    node.textContent = slice;
    el.appendChild(node);
  }
}

export type DocsTextSelection = {
  blockId: string;
  start: number;
  end: number;
};

/** Apply the same typography run across every text block (Ctrl+A). */
export function applyStyleRunToAllTextBlocks(
  blocks: DesignTextBlock[],
  patch: StyleRunPatch,
): DesignTextBlock[] {
  return blocks.map((b) => {
    const len = (b.content || "").length;
    if (len <= 0) return b;
    return applyStyleRunPatch(b, 0, len, patch);
  });
}
