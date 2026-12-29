import type { DesignTextStyleRun } from "@/lib/design-document";
import {
  fillPlainStyledText,
  setSelectionOffsets,
  shiftStyleRunsForText,
} from "@/lib/design-text-runs";
import { clampWordSelection, wordOffsetsAt } from "@/lib/design-word-select";

/** Bullet prefix stored in the body after `-` / `*` + space. */
export const STORYMAP_BULLET_PREFIX = "• ";

/** Soft line break inside a paragraph (Shift+Enter). */
export const STORYMAP_SOFT_BREAK = "\u2028";

export type StorymapLineKind = "p" | "bullet" | "number";

const STORYMAP_DASH = "[-*•\\u2013\\u2014\\u2212]";

export function storymapLineKind(line: string): StorymapLineKind {
  if (new RegExp(`^${STORYMAP_DASH}\\s`).test(line)) return "bullet";
  if (/^\d+\.\s/.test(line)) return "number";
  return "p";
}

export function storymapListPrefixOf(line: string): {
  kind: StorymapLineKind;
  prefix: string;
} {
  const bullet = line.match(new RegExp(`^(${STORYMAP_DASH}\\s)`));
  if (bullet) return { kind: "bullet", prefix: bullet[1]! };
  const numbered = line.match(/^(\d+\.\s)/);
  if (numbered) return { kind: "number", prefix: numbered[1]! };
  return { kind: "p", prefix: "" };
}

export function storymapLineRange(
  body: string,
  caret: number,
): { start: number; end: number; text: string } {
  const start = body.lastIndexOf("\n", Math.max(0, caret) - 1) + 1;
  const nl = body.indexOf("\n", caret);
  const end = nl === -1 ? body.length : nl;
  return { start, end, text: body.slice(start, end) };
}

/** Enter-separated paragraph(s) covered by a caret or highlight. */
export function storymapParagraphRange(
  body: string,
  start: number,
  end: number,
): { start: number; end: number } {
  const from = Math.max(0, Math.min(start, body.length));
  const to = Math.max(from, Math.min(end, body.length));
  const a = storymapLineRange(body, from);
  const b = storymapLineRange(body, to > from ? to - 1 : to);
  return { start: a.start, end: b.end };
}

export function storymapLineFaceRole(
  runs: DesignTextStyleRun[] | undefined,
): "heading" | "subheading" | "paragraph" {
  if (!runs?.length) return "paragraph";
  for (const r of runs) {
    if (r.citationRole === "mark") continue;
    if (r.csvSourceId) continue;
    if (r.role === "heading" || r.role === "subheading") return r.role;
  }
  return "paragraph";
}

export function storymapLineIsEmptyListItem(line: string): boolean {
  return (
    new RegExp(`^${STORYMAP_DASH}\\s*$`).test(line) || /^\d+\.\s*$/.test(line)
  );
}

/** Prefix to continue on the next paragraph, or null if this line is not a list item. */
export function storymapContinueListPrefix(line: string): string | null {
  if (storymapListPrefixOf(line).kind === "bullet") return STORYMAP_BULLET_PREFIX;
  const m = line.match(/^(\d+)\.\s/);
  if (m) return `${Number(m[1]) + 1}. `;
  return null;
}

export function sliceStyleRuns(
  runs: DesignTextStyleRun[] | undefined,
  start: number,
  end: number,
): DesignTextStyleRun[] | undefined {
  if (!runs?.length || end <= start) return undefined;
  const out: DesignTextStyleRun[] = [];
  for (const r of runs) {
    const a = Math.max(r.start, start);
    const b = Math.min(r.end, end);
    if (b > a) out.push({ ...r, start: a - start, end: b - start });
  }
  return out.length ? out : undefined;
}

export function replaceStorymapRange(
  body: string,
  runs: DesignTextStyleRun[] | undefined,
  start: number,
  end: number,
  insert: string,
): { body: string; styleRuns: DesignTextStyleRun[] | undefined; caret: number } {
  const from = Math.max(0, Math.min(start, end, body.length));
  const to = Math.max(from, Math.min(Math.max(start, end), body.length));
  const next = body.slice(0, from) + insert + body.slice(to);
  const compact = body.slice(0, from) + body.slice(to);
  let nextRuns = shiftStyleRunsForText(runs, from, body, compact, from);
  nextRuns = shiftStyleRunsForText(
    nextRuns,
    from,
    compact,
    next,
    from + insert.length,
  );
  return { body: next, styleRuns: nextRuns, caret: from + insert.length };
}

/**
 * Enter: new paragraph with list continuation, or unwrap an empty list item.
 * Selection is replaced first (same as typing).
 */
export function applyStorymapEnter(
  body: string,
  runs: DesignTextStyleRun[] | undefined,
  start: number,
  end: number,
): { body: string; styleRuns: DesignTextStyleRun[] | undefined; caret: number } {
  const from = Math.max(0, Math.min(start, end, body.length));
  const to = Math.max(from, Math.min(Math.max(start, end), body.length));
  const compact = body.slice(0, from) + body.slice(to);
  const compactRuns = replaceStorymapRange(body, runs, from, to, "").styleRuns;
  const line = storymapLineRange(compact, from);
  if (
    storymapLineIsEmptyListItem(line.text) &&
    from === line.start + line.text.length
  ) {
    const marker = line.text.match(/^([-*•]\s?|\d+\.\s*)/)?.[0] ?? line.text;
    return replaceStorymapRange(
      compact,
      compactRuns,
      line.start,
      line.start + marker.length,
      "",
    );
  }
  const prefix = storymapContinueListPrefix(line.text) ?? "";
  return replaceStorymapRange(compact, compactRuns, from, from, `\n${prefix}`);
}

/** Shift+Enter — wrap inside the current paragraph, no list prefix. */
export function applyStorymapSoftBreak(
  body: string,
  runs: DesignTextStyleRun[] | undefined,
  start: number,
  end: number,
): { body: string; styleRuns: DesignTextStyleRun[] | undefined; caret: number } {
  return replaceStorymapRange(body, runs, start, end, STORYMAP_SOFT_BREAK);
}

/**
 * Space after `-` / `*` / `1.` at the start of the line → list item.
 * Returns null when Space should type normally.
 */
export function applyStorymapListSpace(
  body: string,
  runs: DesignTextStyleRun[] | undefined,
  caret: number,
): {
  body: string;
  styleRuns: DesignTextStyleRun[] | undefined;
  caret: number;
} | null {
  const line = storymapLineRange(body, caret);
  const before = line.text.slice(0, Math.max(0, caret - line.start));
  if (new RegExp(`^\\s*${STORYMAP_DASH}$`).test(before)) {
    return replaceStorymapRange(
      body,
      runs,
      line.start,
      caret,
      STORYMAP_BULLET_PREFIX,
    );
  }
  if (/^\s*\d+\.$/.test(before)) {
    const n = before.match(/(\d+)\.$/)?.[1] ?? "1";
    return replaceStorymapRange(body, runs, line.start, caret, `${n}. `);
  }
  return null;
}

function listTogglePrefix(
  kind: "none" | "bullet" | "number",
  index: number,
): string {
  if (kind === "none") return "";
  if (kind === "bullet") return STORYMAP_BULLET_PREFIX;
  return `${index}. `;
}

/**
 * Ribbon: turn the caret’s paragraph(s) into bullets / numbers, or unwrap.
 */
export function applyStorymapListToggle(
  body: string,
  runs: DesignTextStyleRun[] | undefined,
  start: number,
  end: number,
  kind: "none" | "bullet" | "number",
): {
  body: string;
  styleRuns: DesignTextStyleRun[] | undefined;
  caret: number;
} {
  const range = storymapParagraphRange(body, start, end);
  const slice = body.slice(range.start, range.end);
  const lines = slice.split("\n");
  const edits: { at: number; oldLen: number; next: string }[] = [];
  let pos = range.start;
  let n = 1;
  for (const line of lines) {
    const cur = storymapListPrefixOf(line);
    edits.push({
      at: pos,
      oldLen: cur.prefix.length,
      next: listTogglePrefix(kind, n),
    });
    if (kind === "number") n += 1;
    pos += line.length + 1;
  }
  let nextBody = body;
  let nextRuns = runs;
  for (let i = edits.length - 1; i >= 0; i--) {
    const e = edits[i]!;
    const replaced = replaceStorymapRange(
      nextBody,
      nextRuns,
      e.at,
      e.at + e.oldLen,
      e.next,
    );
    nextBody = replaced.body;
    nextRuns = replaced.styleRuns;
  }
  const first = edits[0];
  const delta = first ? first.next.length - first.oldLen : 0;
  return {
    body: nextBody,
    styleRuns: nextRuns,
    caret: Math.max(0, start + delta),
  };
}

/**
 * Backspace at the marker or on an empty item unwraps the list (same line).
 */
export function applyStorymapListBackspace(
  body: string,
  runs: DesignTextStyleRun[] | undefined,
  caret: number,
): {
  body: string;
  styleRuns: DesignTextStyleRun[] | undefined;
  caret: number;
} | null {
  const line = storymapLineRange(body, caret);
  const cur = storymapListPrefixOf(line.text);
  if (cur.kind === "p" || !cur.prefix) return null;
  const prefixEnd = line.start + cur.prefix.length;
  const empty = storymapLineIsEmptyListItem(line.text);
  if (empty && caret >= line.start && caret <= prefixEnd) {
    return replaceStorymapRange(body, runs, line.start, prefixEnd, "");
  }
  if (caret <= prefixEnd) {
    return replaceStorymapRange(body, runs, line.start, prefixEnd, "");
  }
  return null;
}

/** Live-paint a list toggle while the field stays focused. */
export function paintStorymapEditorBody(
  root: HTMLElement,
  content: string,
  runs: DesignTextStyleRun[] | undefined,
  caret: number,
) {
  const body = root.querySelector(":scope > [data-storymap-body]");
  const host = body instanceof HTMLElement ? body : root;
  if (!content) {
    host.replaceChildren();
    host.appendChild(document.createElement("br"));
    if (body instanceof HTMLElement) host.setAttribute("data-empty", "1");
    storymapFocusBodyStart(root);
    return;
  }
  host.removeAttribute("data-empty");
  fillStorymapFlowText(host, content, runs);
  const len = content.length;
  const at = Math.max(0, Math.min(caret, len));
  storymapSetSelection(root, at, at);
}

/** Join this paragraph with the previous one (Backspace at column 0). */
export function applyStorymapJoinPrev(
  body: string,
  runs: DesignTextStyleRun[] | undefined,
  caret: number,
): {
  body: string;
  styleRuns: DesignTextStyleRun[] | undefined;
  caret: number;
} | null {
  if (caret <= 0 || body[caret - 1] !== "\n") return null;
  return replaceStorymapRange(body, runs, caret - 1, caret, "");
}

/** Join with the next paragraph (Delete at end of line). */
export function applyStorymapJoinNext(
  body: string,
  runs: DesignTextStyleRun[] | undefined,
  caret: number,
): {
  body: string;
  styleRuns: DesignTextStyleRun[] | undefined;
  caret: number;
} | null {
  if (caret < 0 || caret >= body.length || body[caret] !== "\n") return null;
  return replaceStorymapRange(body, runs, caret, caret + 1, "");
}

export function normalizeStorymapListPaste(raw: string): string {
  return raw
    .replace(/^\uFEFF/, "")
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .replace(/^\n+/, "")
    .replace(/\n+$/g, "")
    .split("\n")
    .map((line) =>
      /^[-*]\s/.test(line) ? `${STORYMAP_BULLET_PREFIX}${line.slice(2)}` : line,
    )
    .join("\n");
}

/** CSS ::before ghosts can leak into innerText; never treat them as content. */
function hostPlainText(host: HTMLElement): string {
  let t = (host.textContent ?? "")
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .replace(/\u00a0/g, " ");
  if (t === "\n") t = "";
  const ph = host.getAttribute("data-placeholder") || "";
  if (host.getAttribute("data-empty") === "1" && ph && t === ph) return "";
  return t;
}

export function storymapFlowPlainText(el: HTMLElement): string {
  const heading = el.querySelector(":scope > [data-storymap-heading]");
  const body = el.querySelector(":scope > [data-storymap-body]");
  // Heading-only: do not treat the heading node as body text.
  if (heading && !(body instanceof HTMLElement)) return "";
  const paras = flowParas(el);
  if (paras.length === 0) {
    return hostPlainText(flowRoot(el));
  }
  return paras.map((p) => (p.textContent ?? "").replace(/\u00a0/g, " ")).join("\n");
}

function flowRoot(root: HTMLElement): HTMLElement {
  const body = root.querySelector(":scope > [data-storymap-body]");
  return body instanceof HTMLElement ? body : root;
}

export function storymapHeadingEl(root: HTMLElement): HTMLElement | null {
  const heading = root.querySelector(":scope > [data-storymap-heading]");
  return heading instanceof HTMLElement ? heading : null;
}

export function storymapHeadingText(root: HTMLElement): string {
  const heading = storymapHeadingEl(root);
  if (!heading) return "";
  return hostPlainText(heading).replace(/\n/g, "");
}

/** Which painted field holds the caret in a heading+body editor. */
export function storymapCaretField(
  root: HTMLElement,
): "heading" | "body" | null {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return null;
  const node = sel.getRangeAt(0).commonAncestorContainer;
  if (node !== root && !root.contains(node)) return null;
  const heading = storymapHeadingEl(root);
  if (heading && (heading === node || heading.contains(node))) return "heading";
  const body = root.querySelector(":scope > [data-storymap-body]");
  if (body instanceof HTMLElement && (body === node || body.contains(node))) {
    return "body";
  }
  return null;
}

/** Heading vs body from a click — anything above the body row is the heading. */
export function storymapFieldAtPoint(
  root: HTMLElement,
  clientY: number,
): "heading" | "body" | null {
  const heading = storymapHeadingEl(root);
  const body = root.querySelector(":scope > [data-storymap-body]");
  if (heading) {
    const bodyTop =
      body instanceof HTMLElement
        ? body.getBoundingClientRect().top
        : Number.POSITIVE_INFINITY;
    if (clientY < bodyTop) return "heading";
  }
  if (body instanceof HTMLElement) return "body";
  return heading ? "heading" : null;
}

function flowParas(root: HTMLElement): HTMLElement[] {
  const host = flowRoot(root);
  return Array.from(host.children).filter(
    (c): c is HTMLElement =>
      c instanceof HTMLElement &&
      c.tagName === "DIV" &&
      !c.hasAttribute("data-storymap-heading") &&
      !c.hasAttribute("data-storymap-body"),
  );
}

function nodeOffsetIn(el: HTMLElement, node: Node, nodeOffset: number): number | null {
  if (el !== node && !el.contains(node)) return null;
  const pre = document.createRange();
  pre.selectNodeContents(el);
  try {
    pre.setEnd(node, nodeOffset);
  } catch {
    return 0;
  }
  return pre.toString().length;
}

/** Heading and/or body ranges for a text block that paints both in one editor. */
export type StorymapFieldSel = {
  heading: { start: number; end: number } | null;
  body: { start: number; end: number } | null;
};

export function storymapBlockSelection(
  root: HTMLElement,
): StorymapFieldSel | null {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return null;
  const range = sel.getRangeAt(0);
  if (!root.contains(range.commonAncestorContainer)) return null;
  const heading = storymapHeadingEl(root);
  const headLen = heading ? storymapHeadingText(root).length : 0;
  const bodyLen = storymapFlowPlainText(root).length;

  const hs = heading
    ? nodeOffsetIn(heading, range.startContainer, range.startOffset)
    : null;
  const he = heading
    ? nodeOffsetIn(heading, range.endContainer, range.endOffset)
    : null;
  const startInBody =
    flowRoot(root).contains(range.startContainer) ||
    flowRoot(root) === range.startContainer;
  const endInBody =
    flowRoot(root).contains(range.endContainer) ||
    flowRoot(root) === range.endContainer;
  const bs = startInBody
    ? flowParas(root).length
      ? absOffsetInFlow(root, range.startContainer, range.startOffset)
      : 0
    : null;
  const be = endInBody
    ? flowParas(root).length
      ? absOffsetInFlow(root, range.endContainer, range.endOffset)
      : 0
    : null;

  let headingRange: { start: number; end: number } | null = null;
  let bodyRange: { start: number; end: number } | null = null;

  if (hs != null && he != null) {
    headingRange = {
      start: Math.min(hs, he),
      end: Math.max(hs, he),
    };
  } else if (hs != null && be != null) {
    headingRange = { start: hs, end: headLen };
    bodyRange = { start: 0, end: be };
  } else if (bs != null && he != null) {
    headingRange = { start: he, end: headLen };
    bodyRange = { start: 0, end: bs };
  } else if (bs != null && be != null) {
    bodyRange = {
      start: Math.min(bs, be),
      end: Math.max(bs, be),
    };
  }

  if (headingRange) {
    headingRange = {
      start: Math.max(0, Math.min(headingRange.start, headLen)),
      end: Math.max(0, Math.min(headingRange.end, headLen)),
    };
  }
  if (bodyRange) {
    bodyRange = {
      start: Math.max(0, Math.min(bodyRange.start, bodyLen)),
      end: Math.max(0, Math.min(bodyRange.end, bodyLen)),
    };
  }
  if (!headingRange && !bodyRange) return null;
  return { heading: headingRange, body: bodyRange };
}

export function storymapSetHeadingCaret(root: HTMLElement, offset: number) {
  const heading = storymapHeadingEl(root);
  if (!heading) return;
  const len = storymapHeadingText(root).length;
  const at = Math.max(0, Math.min(offset, len));
  const pt = caretPointIn(heading, at);
  const sel = window.getSelection();
  if (!sel) return;
  try {
    const range = document.createRange();
    if (pt) {
      range.setStart(pt.node, pt.off);
      range.collapse(true);
    } else {
      range.selectNodeContents(heading);
      range.collapse(true);
    }
    sel.removeAllRanges();
    sel.addRange(range);
    root.focus({ preventScroll: true });
  } catch {
    /* ignore */
  }
}

export function storymapFocusBodyStart(root: HTMLElement) {
  const paras = flowParas(root);
  if (paras.length) {
    storymapSetSelection(root, 0, 0);
    return;
  }
  const body = flowRoot(root);
  if (!body.firstChild) body.appendChild(document.createElement("br"));
  try {
    const range = document.createRange();
    range.setStart(body, 0);
    range.collapse(true);
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(range);
    root.focus({ preventScroll: true });
  } catch {
    /* ignore */
  }
}

function absOffsetInFlow(
  root: HTMLElement,
  node: Node,
  nodeOffset: number,
): number {
  const paras = flowParas(root);
  let pos = 0;
  for (let i = 0; i < paras.length; i++) {
    const p = paras[i]!;
    if (p === node || p.contains(node)) {
      const pre = document.createRange();
      pre.selectNodeContents(p);
      try {
        pre.setEnd(node, nodeOffset);
      } catch {
        return pos;
      }
      return pos + pre.toString().length;
    }
    pos += (p.textContent ?? "").length + 1;
  }
  const pre = document.createRange();
  pre.selectNodeContents(flowRoot(root));
  try {
    pre.setEnd(node, nodeOffset);
  } catch {
    return pos;
  }
  return pre.toString().length;
}

export function storymapSelectionOffsets(
  root: HTMLElement,
): { start: number; end: number } | null {
  const heading = storymapHeadingEl(root);
  const selEarly = window.getSelection();
  if (heading && selEarly?.rangeCount) {
    const probe = selEarly.getRangeAt(0);
    if (
      heading.contains(probe.commonAncestorContainer) ||
      heading === probe.commonAncestorContainer
    ) {
      return null;
    }
  }
  if (flowParas(root).length === 0) {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return null;
    const range = sel.getRangeAt(0);
    if (!flowRoot(root).contains(range.commonAncestorContainer) &&
      flowRoot(root) !== range.commonAncestorContainer) {
      return null;
    }
    if (!root.contains(range.commonAncestorContainer)) return null;
    try {
      const pre = document.createRange();
      pre.selectNodeContents(flowRoot(root));
      pre.setEnd(range.startContainer, range.startOffset);
      const start = pre.toString().length;
      pre.setEnd(range.endContainer, range.endOffset);
      const end = pre.toString().length;
      return end < start ? { start: end, end: start } : { start, end };
    } catch {
      return null;
    }
  }
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return null;
  const range = sel.getRangeAt(0);
  if (!root.contains(range.commonAncestorContainer)) return null;
  try {
    const start = absOffsetInFlow(
      root,
      range.startContainer,
      range.startOffset,
    );
    const end = absOffsetInFlow(root, range.endContainer, range.endOffset);
    return end < start ? { start: end, end: start } : { start, end };
  } catch {
    return null;
  }
}

function locateFlowPoint(
  paras: HTMLElement[],
  abs: number,
): { para: HTMLElement; local: number } {
  let pos = 0;
  for (let i = 0; i < paras.length; i++) {
    const p = paras[i]!;
    const len = p.textContent?.length ?? 0;
    if (abs <= pos + len) {
      return { para: p, local: Math.max(0, abs - pos) };
    }
    pos += len + 1;
  }
  const last = paras[paras.length - 1]!;
  return { para: last, local: last.textContent?.length ?? 0 };
}

function placeCaretOnPara(para: HTMLElement, start: number, end: number) {
  const sel = window.getSelection();
  if (!sel) return;
  const startPt = caretPointIn(para, start);
  const endPt = caretPointIn(para, end);
  if (startPt && endPt) {
    try {
      const range = document.createRange();
      range.setStart(startPt.node, startPt.off);
      range.setEnd(endPt.node, endPt.off);
      sel.removeAllRanges();
      sel.addRange(range);
      return;
    } catch {
      /* fall through */
    }
  }
  try {
    const range = document.createRange();
    range.setStart(para, 0);
    range.collapse(true);
    sel.removeAllRanges();
    sel.addRange(range);
  } catch {
    /* ignore */
  }
}

export function storymapSetSelection(
  root: HTMLElement,
  start: number,
  end: number,
) {
  const paras = flowParas(root);
  if (!paras.length) {
    setSelectionOffsets(root, start, end);
    return;
  }
  const a = locateFlowPoint(paras, start);
  const b = locateFlowPoint(paras, end);
  if (a.para === b.para) {
    placeCaretOnPara(a.para, a.local, b.local);
    return;
  }
  const sel = window.getSelection();
  if (!sel) return;
  const startPt = caretPointIn(a.para, a.local);
  const endPt = caretPointIn(b.para, b.local);
  if (!startPt || !endPt) {
    placeCaretOnPara(a.para, a.local, a.local);
    return;
  }
  try {
    const range = document.createRange();
    range.setStart(startPt.node, startPt.off);
    range.setEnd(endPt.node, endPt.off);
    sel.removeAllRanges();
    sel.addRange(range);
  } catch {
    placeCaretOnPara(a.para, a.local, a.local);
  }
}

/** Click offset in the heading, or null when the point is in the body. */
export function storymapHeadingOffsetAtPoint(
  root: HTMLElement,
  clientX: number,
  clientY: number,
): number | null {
  if (storymapFieldAtPoint(root, clientY) !== "heading") return null;
  const heading = storymapHeadingEl(root);
  if (!heading) return null;
  const range = caretRangeAt(root, clientX, clientY);
  if (
    range &&
    (heading === range.startContainer || heading.contains(range.startContainer))
  ) {
    return (
      nodeOffsetIn(heading, range.startContainer, range.startOffset) ?? 0
    );
  }
  const rect = heading.getBoundingClientRect();
  if (clientX <= rect.left + 6) return 0;
  return storymapHeadingText(root).length;
}

function caretRangeAt(
  root: HTMLElement,
  clientX: number,
  clientY: number,
): Range | null {
  const doc = root.ownerDocument;
  const anyDoc = doc as Document & {
    caretPositionFromPoint?: (
      x: number,
      y: number,
    ) => { offsetNode: Node; offset: number } | null;
    caretRangeFromPoint?: (x: number, y: number) => Range | null;
  };
  let range: Range | null = null;
  if (typeof anyDoc.caretRangeFromPoint === "function") {
    range = anyDoc.caretRangeFromPoint(clientX, clientY);
  } else if (typeof anyDoc.caretPositionFromPoint === "function") {
    const pos = anyDoc.caretPositionFromPoint(clientX, clientY);
    if (pos) {
      range = doc.createRange();
      range.setStart(pos.offsetNode, pos.offset);
      range.collapse(true);
    }
  }
  if (!range || !root.contains(range.startContainer)) return null;
  return range;
}

function bodyOffsetAtRange(root: HTMLElement, range: Range | null): number {
  if (!range) return 0;
  if (flowParas(root).length) {
    return absOffsetInFlow(root, range.startContainer, range.startOffset);
  }
  return (
    nodeOffsetIn(flowRoot(root), range.startContainer, range.startOffset) ?? 0
  );
}

function selectStorymapBodyParagraph(
  root: HTMLElement,
  text: string,
  at: number,
) {
  const line = storymapLineRange(text, at);
  storymapSetSelection(root, line.start, line.end);
}

/**
 * Double-click = that word (no trailing space).
 * Triple-click (or a fast click-then-double-click) = that Enter-separated
 * paragraph — never the whole text box. Ctrl/Cmd+A still selects the body.
 */
export function storymapApplyClickSelect(
  root: HTMLElement,
  clientX: number,
  clientY: number,
  detail: number,
): boolean {
  if (detail < 2) return false;
  const heading = storymapHeadingEl(root);
  const range = caretRangeAt(root, clientX, clientY);
  const inHeading = Boolean(
    heading &&
      range &&
      (heading === range.startContainer ||
        heading.contains(range.startContainer)),
  );
  if (inHeading && heading) {
    const text = storymapHeadingText(root);
    if (detail >= 3) {
      setSelectionOffsets(heading, 0, text.length);
      return true;
    }
    if (!range) return true;
    const at =
      nodeOffsetIn(heading, range.startContainer, range.startOffset) ?? 0;
    const word = wordOffsetsAt(text, at);
    if (word) {
      const tight = clampWordSelection(text, word.start, word.end);
      setSelectionOffsets(heading, tight.start, tight.end);
    }
    return true;
  }
  const text = storymapFlowPlainText(root);
  const at = bodyOffsetAtRange(root, range);
  if (detail >= 3) {
    selectStorymapBodyParagraph(root, text, at);
    return true;
  }
  const word = wordOffsetsAt(text, at);
  if (word) {
    const tight = clampWordSelection(text, word.start, word.end);
    storymapSetSelection(root, tight.start, tight.end);
  } else {
    selectStorymapBodyParagraph(root, text, at);
  }
  return true;
}

function caretPointIn(
  para: HTMLElement,
  local: number,
): { node: Text; off: number } | null {
  const walker = document.createTreeWalker(para, NodeFilter.SHOW_TEXT);
  let pos = 0;
  let node = walker.nextNode() as Text | null;
  let last: Text | null = null;
  while (node) {
    const len = node.data.length;
    if (pos + len >= local) {
      return { node, off: Math.min(local - pos, node.length) };
    }
    pos += len;
    last = node;
    node = walker.nextNode() as Text | null;
  }
  if (last) return { node: last, off: last.length };
  return null;
}

export function fillStorymapFlowText(
  el: HTMLElement,
  content: string,
  runs: DesignTextStyleRun[] | undefined,
  linkAsAnchor = false,
  citationAnchors = false,
  highlightCitations = false,
) {
  el.replaceChildren();
  if (!content) return;
  const lines = content.split("\n");
  let offset = 0;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const div = document.createElement("div");
    const kind = storymapLineKind(line);
    const lineRuns = sliceStyleRuns(runs, offset, offset + line.length);
    const face = storymapLineFaceRole(lineRuns);
    div.className =
      kind === "p" ? "sm-rt-p" : `sm-rt-p sm-rt-li sm-rt-${kind}`;
    if (face === "heading") div.className += " sm-rt-h";
    else if (face === "subheading") div.className += " sm-rt-sh";
    if (!line) {
      div.appendChild(document.createElement("br"));
    } else {
      fillPlainStyledText(
        div,
        line,
        lineRuns,
        1,
        "pt",
        linkAsAnchor,
        citationAnchors,
        highlightCitations,
      );
    }
    el.appendChild(div);
    offset += line.length + 1;
  }
}
