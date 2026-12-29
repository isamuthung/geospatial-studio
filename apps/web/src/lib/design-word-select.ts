import { setSelectionOffsets } from "@/lib/design-text-runs";

/** Letters, numbers, underscore, apostrophes — never whitespace. */
function isWordChar(ch: string): boolean {
  return /[\p{L}\p{N}_'’]/u.test(ch);
}

function isSpaceChar(ch: string): boolean {
  return /\s/u.test(ch);
}

/** Drop leading/trailing whitespace so a word highlight never includes the next space. */
export function clampWordSelection(
  text: string,
  start: number,
  end: number,
): { start: number; end: number } {
  let a = Math.max(0, Math.min(start, end, text.length));
  let b = Math.max(a, Math.min(Math.max(start, end), text.length));
  while (b > a && isSpaceChar(text[b - 1] || "")) b -= 1;
  while (a < b && isSpaceChar(text[a] || "")) a += 1;
  return { start: a, end: b };
}

/** Word under `index` (if the index is the space after a word, use that word). */
export function wordOffsetsAt(
  text: string,
  index: number,
): { start: number; end: number } | null {
  if (!text) return null;
  let i = Math.max(0, Math.min(index, text.length));
  if (i < text.length && !isWordChar(text[i] || "") && i > 0 && isWordChar(text[i - 1] || "")) {
    i -= 1;
  }
  if (i >= text.length) i = text.length - 1;
  if (i < 0 || !isWordChar(text[i] || "")) return null;
  let start = i;
  let end = i + 1;
  while (start > 0 && isWordChar(text[start - 1] || "")) start -= 1;
  while (end < text.length && isWordChar(text[end] || "")) end += 1;
  return clampWordSelection(text, start, end);
}

export function caretOffsetFromPoint(
  root: HTMLElement,
  clientX: number,
  clientY: number,
): number | null {
  const doc = root.ownerDocument;
  const anyDoc = doc as Document & {
    caretPositionFromPoint?: (
      x: number,
      y: number,
    ) => { offsetNode: Node; offset: number } | null;
    caretRangeFromPoint?: (x: number, y: number) => Range | null;
  };
  let node: Node | null = null;
  let offset = 0;
  if (typeof anyDoc.caretRangeFromPoint === "function") {
    const range = anyDoc.caretRangeFromPoint(clientX, clientY);
    if (range) {
      node = range.startContainer;
      offset = range.startOffset;
    }
  } else if (typeof anyDoc.caretPositionFromPoint === "function") {
    const pos = anyDoc.caretPositionFromPoint(clientX, clientY);
    if (pos) {
      node = pos.offsetNode;
      offset = pos.offset;
    }
  }
  if (!node || !root.contains(node)) return null;
  try {
    const pre = doc.createRange();
    pre.selectNodeContents(root);
    pre.setEnd(node, offset);
    return pre.toString().length;
  } catch {
    return null;
  }
}

/** Double-click = that word (no trailing space). Triple-click = the whole field. */
export function applyEditableClickSelect(
  root: HTMLElement,
  e: { clientX: number; clientY: number; detail: number },
): boolean {
  if (e.detail < 2) return false;
  const text = root.textContent || "";
  if (e.detail >= 3) {
    setSelectionOffsets(root, 0, text.length);
    return true;
  }
  const at = caretOffsetFromPoint(root, e.clientX, e.clientY);
  const word = wordOffsetsAt(text, at ?? 0);
  if (word) setSelectionOffsets(root, word.start, word.end);
  return true;
}

export function applyInputClickSelect(
  el: HTMLInputElement | HTMLTextAreaElement,
  e: { clientX: number; clientY: number; detail: number },
): boolean {
  if (e.detail < 2) return false;
  if (e.detail >= 3) {
    el.setSelectionRange(0, el.value.length);
    return true;
  }
  const value = el.value;
  const start = el.selectionStart ?? 0;
  const end = el.selectionEnd ?? 0;
  if (end > start) {
    const tight = clampWordSelection(value, start, end);
    el.setSelectionRange(tight.start, tight.end);
    return true;
  }
  const word = wordOffsetsAt(value, inputOffsetFromPoint(el, e.clientX, e.clientY));
  if (word) el.setSelectionRange(word.start, word.end);
  return true;
}

export function inputOffsetFromPoint(
  el: HTMLInputElement | HTMLTextAreaElement,
  clientX: number,
  clientY: number,
): number {
  if (
    el instanceof HTMLTextAreaElement &&
    (el.value.includes("\n") || el.scrollHeight > el.clientHeight + 2)
  ) {
    return textareaOffsetFromPoint(el, clientX, clientY);
  }
  return inputOffsetFromClientX(el, clientX);
}

export function inputOffsetFromClientX(
  el: HTMLInputElement | HTMLTextAreaElement,
  clientX: number,
): number {
  const cs = getComputedStyle(el);
  const pad = parseFloat(cs.paddingLeft) || 0;
  const x = clientX - el.getBoundingClientRect().left - pad + el.scrollLeft;
  const canvas = el.ownerDocument.createElement("canvas");
  const ctx = canvas.getContext("2d");
  const value = el.value;
  if (!ctx || x <= 0) return 0;
  ctx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
  const tracking = parseFloat(cs.letterSpacing) || 0;
  let lo = 0;
  let hi = value.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    const w = ctx.measureText(value.slice(0, mid)).width + tracking * mid;
    if (w <= x) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

function textareaOffsetFromPoint(
  el: HTMLTextAreaElement,
  clientX: number,
  clientY: number,
): number {
  const cs = getComputedStyle(el);
  const rect = el.getBoundingClientRect();
  const padL = parseFloat(cs.paddingLeft) || 0;
  const padT = parseFloat(cs.paddingTop) || 0;
  const x = clientX - rect.left - padL + el.scrollLeft;
  const y = clientY - rect.top - padT + el.scrollTop;
  const value = el.value;
  const doc = el.ownerDocument;
  const mirror = doc.createElement("div");
  const innerW =
    el.clientWidth - padL - (parseFloat(cs.paddingRight) || 0);
  mirror.style.cssText = [
    "position:absolute",
    "left:-9999px",
    "top:0",
    "visibility:hidden",
    "white-space:pre-wrap",
    "overflow-wrap:break-word",
    `width:${Math.max(0, innerW)}px`,
    `font:${cs.font}`,
    `letter-spacing:${cs.letterSpacing}`,
    `word-spacing:${cs.wordSpacing}`,
    `line-height:${cs.lineHeight}`,
    `tab-size:${cs.tabSize}`,
  ].join(";");
  doc.body.appendChild(mirror);
  const lineH = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.2 || 16;
  const measure = (off: number) => {
    mirror.replaceChildren();
    const mark = doc.createElement("span");
    mark.textContent = off < value.length ? value[off]! : "\u200b";
    if (off > 0) mirror.append(value.slice(0, off));
    mirror.append(mark);
    return { left: mark.offsetLeft, top: mark.offsetTop };
  };
  let lo = 0;
  let hi = value.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    const m = measure(mid);
    if (m.top + lineH * 0.55 < y) lo = mid;
    else if (m.left <= x) lo = mid;
    else hi = mid - 1;
  }
  mirror.remove();
  return lo;
}
