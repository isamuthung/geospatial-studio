/**
 * Docs text edits on the document model.
 *
 * The Docs page never reads typed text back out of the DOM. Every keystroke,
 * paste, Enter, and Backspace becomes one of these pure edits on the blocks,
 * and the editor repaints from the result. Styling only changes `styleRuns`;
 * it never touches `content`.
 */

import {
  createTextBlock,
  type DesignBlock,
  type DesignFontId,
  type DesignTextBlock,
  type DesignTextStyleRun,
} from "@/lib/design-document";
import {
  applyStyleRunPatch,
  mergeStyleRuns,
  splitStyleRunsAt,
  styleRunAt,
  type StyleRunPatch,
} from "@/lib/design-text-runs";
import {
  normalizeWorkflowContent,
  rematchWorkflowSpans,
} from "@/lib/design-variables";

export type DocsPoint = { blockId: string; offset: number };
export type DocsRange = { from: DocsPoint; to: DocsPoint };
export type DocsEditResult = { blocks: DesignBlock[]; caret: DocsPoint };

function isText(b: DesignBlock | undefined): b is DesignTextBlock {
  return Boolean(b && b.type === "text");
}

function base(block: DesignTextBlock) {
  return normalizeWorkflowContent(block.content || "", block.spans);
}

function shiftRuns(
  runs: DesignTextStyleRun[] | undefined,
  by: number,
): DesignTextStyleRun[] {
  return (runs || []).map((r) => ({ ...r, start: r.start + by, end: r.end + by }));
}

function cleanRuns(runs: DesignTextStyleRun[]): DesignTextStyleRun[] | undefined {
  const out = mergeStyleRuns(runs.filter((r) => r.end > r.start));
  return out.length ? out : undefined;
}

/** Look of the character the caret follows (or the first one at offset 0). Links and citations do not spread. */
function lookAt(block: DesignTextBlock, at: number): StyleRunPatch | null {
  const len = base(block).content.length;
  if (!len) return null;
  const run = styleRunAt(block.styleRuns, Math.min(len - 1, Math.max(0, at - 1)));
  if (!run) return null;
  const look: StyleRunPatch = {};
  if (run.fontFamily) look.fontFamily = run.fontFamily;
  if (run.fontSize != null) look.fontSize = run.fontSize;
  if (run.fontWeight != null) look.fontWeight = run.fontWeight;
  if (run.fontStyle) look.fontStyle = run.fontStyle;
  if (run.underline != null) look.underline = run.underline;
  if (run.color) look.color = run.color;
  if (run.highlight != null) look.highlight = run.highlight;
  return Object.keys(look).length ? look : null;
}

/** Replace [start, end) in one paragraph. Inserted text takes the look at the caret. */
export function replaceInTextBlock(
  block: DesignTextBlock,
  start: number,
  end: number,
  text: string,
  typingFont?: DesignFontId | null,
  typingSize?: number | null,
): DesignTextBlock {
  const prior = base(block);
  const content = prior.content;
  const s = Math.max(0, Math.min(start, content.length));
  const e = Math.max(s, Math.min(end, content.length));
  const look = text ? lookAt(block, s) : null;
  const next = content.slice(0, s) + text + content.slice(e);
  const delta = text.length - (e - s);
  const runs: DesignTextStyleRun[] = [];
  for (const r of block.styleRuns || []) {
    if (r.start < s) runs.push({ ...r, end: Math.min(r.end, s) });
    if (r.end > e) {
      runs.push({ ...r, start: Math.max(r.start, e) + delta, end: r.end + delta });
    }
  }
  let out: DesignTextBlock = {
    ...block,
    content: next,
    pageContinue: undefined,
    spans: rematchWorkflowSpans(next, prior.spans),
    styleRuns: cleanRuns(runs),
  };
  if (text && look) out = applyStyleRunPatch(out, s, s + text.length, look);
  if (text && (typingFont || typingSize != null)) {
    out = applyStyleRunPatch(out, s, s + text.length, {
      ...(typingFont ? { fontFamily: typingFont } : {}),
      ...(typingSize != null ? { fontSize: typingSize } : {}),
    });
  }
  return out;
}

export function textLength(block: DesignBlock | undefined): number {
  return isText(block) ? base(block).content.length : 0;
}

/** Delete a range that may cross paragraphs. Embeds between them stay. */
export function deleteDocsRange(
  blocks: DesignBlock[],
  range: DocsRange,
): DocsEditResult | null {
  const i = blocks.findIndex((b) => b.id === range.from.blockId);
  const j = blocks.findIndex((b) => b.id === range.to.blockId);
  const first = blocks[i];
  const last = blocks[j];
  if (i < 0 || j < 0 || !isText(first) || !isText(last)) return null;
  if (i === j) {
    const next = replaceInTextBlock(first, range.from.offset, range.to.offset, "");
    return {
      blocks: blocks.map((b) => (b.id === first.id ? next : b)),
      caret: { blockId: first.id, offset: Math.min(range.from.offset, range.to.offset) },
    };
  }
  const a = base(first);
  const b = base(last);
  const head = a.content.slice(0, range.from.offset);
  const tail = b.content.slice(range.to.offset);
  const [headRuns] = splitStyleRunsAt(first.styleRuns, head.length);
  const [, tailRuns] = splitStyleRunsAt(last.styleRuns, range.to.offset);
  const content = head + tail;
  const merged: DesignTextBlock = {
    ...first,
    content,
    pageContinue: undefined,
    spans: rematchWorkflowSpans(content, a.spans),
    styleRuns: cleanRuns([
      ...(headRuns || []),
      ...shiftRuns(tailRuns, head.length),
    ]),
  };
  const kept = blocks.slice(i + 1, j).filter((x) => x.type !== "text");
  return {
    blocks: [...blocks.slice(0, i), merged, ...kept, ...blocks.slice(j + 1)],
    caret: { blockId: merged.id, offset: head.length },
  };
}

/** Enter — the text after the caret becomes a new paragraph with the same paragraph look. */
export function splitDocsBlock(
  blocks: DesignBlock[],
  at: DocsPoint,
): DocsEditResult | null {
  const i = blocks.findIndex((b) => b.id === at.blockId);
  const block = blocks[i];
  if (!isText(block)) return null;
  const prior = base(block);
  const off = Math.max(0, Math.min(at.offset, prior.content.length));
  const before = prior.content.slice(0, off);
  const after = prior.content.slice(off);
  const [leftRuns, rightRuns] = splitStyleRunsAt(block.styleRuns, off);
  const isList = Boolean(block.listStyle && block.listStyle !== "none");
  const tail: DesignTextBlock = {
    ...createTextBlock({
      role: block.role,
      content: after,
      fontFamily: block.fontFamily,
      fontSize: block.fontSize,
      fontWeight: block.fontWeight,
      fontStyle: block.fontStyle,
      underline: block.underline,
      color: block.color,
      highlight: block.highlight,
      align: block.align,
      lineHeight: block.lineHeight,
      indent: isList ? block.indent : 0,
      listStyle: block.listStyle,
      listVariant: block.listVariant,
      listChecked: false,
      background: block.background,
      border: block.border,
      frame: { ...block.frame },
    }),
    pageContinue: undefined,
    styleRuns: rightRuns,
    spans: rematchWorkflowSpans(after, prior.spans),
  };
  const head: DesignTextBlock = {
    ...block,
    content: before,
    pageContinue: undefined,
    styleRuns: leftRuns,
    spans: rematchWorkflowSpans(before, prior.spans),
  };
  return {
    blocks: [...blocks.slice(0, i), head, tail, ...blocks.slice(i + 1)],
    caret: { blockId: tail.id, offset: 0 },
  };
}

/** Join paragraph `blockId` onto the text paragraph right before it. */
export function joinWithPrevious(
  blocks: DesignBlock[],
  blockId: string,
): DocsEditResult | null {
  const i = blocks.findIndex((b) => b.id === blockId);
  const prev = blocks[i - 1];
  const cur = blocks[i];
  if (i <= 0 || !isText(prev) || !isText(cur)) return null;
  return deleteDocsRange(blocks, {
    from: { blockId: prev.id, offset: textLength(prev) },
    to: { blockId: cur.id, offset: 0 },
  });
}

/** Join the next text paragraph onto `blockId` (Delete at the end). */
export function joinWithNext(
  blocks: DesignBlock[],
  blockId: string,
): DocsEditResult | null {
  const i = blocks.findIndex((b) => b.id === blockId);
  const cur = blocks[i];
  const next = blocks[i + 1];
  if (i < 0 || !isText(cur) || !isText(next)) return null;
  return deleteDocsRange(blocks, {
    from: { blockId: cur.id, offset: textLength(cur) },
    to: { blockId: next.id, offset: 0 },
  });
}

export function sameDocsPoint(a: DocsPoint, b: DocsPoint): boolean {
  return a.blockId === b.blockId && a.offset === b.offset;
}
