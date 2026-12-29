import { cssPxToPt } from "@/lib/design-style";

/** Floor so a long cover title stays readable inside the default card. */
export const STORYMAP_COVER_TITLE_MIN_PT = 16;

/** Ceiling so a one-word title does not swallow the card. */
export const STORYMAP_COVER_TITLE_MAX_PT = 72;

function coverTitleLeftoverPx(
  titleEl: HTMLElement,
  cardEl: HTMLElement,
): number {
  const cs = window.getComputedStyle(cardEl);
  const padY =
    (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0);
  const minH = parseFloat(cs.minHeight) || cardEl.clientHeight;
  let others = padY;
  for (const child of Array.from(cardEl.children)) {
    if (!(child instanceof HTMLElement)) continue;
    if (child === titleEl || child.contains(titleEl) || titleEl.contains(child)) {
      continue;
    }
    const childCs = window.getComputedStyle(child);
    others +=
      child.offsetHeight +
      (parseFloat(childCs.marginTop) || 0) +
      (parseFloat(childCs.marginBottom) || 0);
  }
  return Math.max(0, minH - others);
}

/**
 * Grow or shrink the cover title so it fills the leftover height in the
 * default title card (padding + subtitle / name / date keep their space).
 */
export function fitCoverTitleToCard(
  titleEl: HTMLElement,
  cardEl: HTMLElement | null,
): number | null {
  if (typeof document === "undefined" || !cardEl) return null;
  const width = titleEl.clientWidth;
  if (width <= 0) return null;

  const text =
    titleEl instanceof HTMLTextAreaElement || titleEl instanceof HTMLInputElement
      ? titleEl.value
      : titleEl.textContent || "";

  const leftover = coverTitleLeftoverPx(titleEl, cardEl);
  if (leftover <= 0) return null;

  const probe = document.createElement(
    titleEl instanceof HTMLTextAreaElement ? "textarea" : "div",
  );
  const live = window.getComputedStyle(titleEl);
  probe.setAttribute("aria-hidden", "true");
  if (probe instanceof HTMLTextAreaElement) {
    probe.value = text;
    probe.rows = 1;
    probe.readOnly = true;
  } else {
    probe.textContent = text;
  }
  const lineHeight =
    live.lineHeight === "normal" || !live.lineHeight ? "1.12" : live.lineHeight;
  probe.style.cssText = [
    "position:absolute",
    "left:-9999px",
    "top:0",
    "visibility:hidden",
    "pointer-events:none",
    "height:auto",
    "min-height:0",
    "max-height:none",
    `width:${width}px`,
    "white-space:pre-wrap",
    "overflow-wrap:break-word",
    "word-break:break-word",
    `font-family:${live.fontFamily}`,
    `font-weight:${live.fontWeight}`,
    `font-style:${live.fontStyle}`,
    `letter-spacing:${live.letterSpacing}`,
    `line-height:${lineHeight}`,
    "padding:0",
    "border:0",
    "margin:0",
  ].join(";");
  document.body.appendChild(probe);

  try {
    const livePx = parseFloat(live.fontSize) || 48;
    const lineRatio =
      live.lineHeight === "normal" || parseFloat(live.lineHeight) < 4
        ? 1.12
        : parseFloat(live.lineHeight) / livePx;
    const maxPx = leftover / (lineRatio || 1.12);
    const maxPt = Math.max(
      STORYMAP_COVER_TITLE_MIN_PT,
      Math.min(STORYMAP_COVER_TITLE_MAX_PT, cssPxToPt(maxPx) || 48),
    );
    const maxTitleH = leftover;

    if (!text.trim()) return maxPt;

    let lo = STORYMAP_COVER_TITLE_MIN_PT;
    let hi = maxPt;
    let best = STORYMAP_COVER_TITLE_MIN_PT;
    for (let i = 0; i < 16 && lo <= hi; i++) {
      const mid = Math.round(((lo + hi) / 2) * 10) / 10;
      probe.style.fontSize = `${mid}pt`;
      if (probe.scrollHeight <= maxTitleH + 1) {
        best = mid;
        lo = mid + 0.1;
      } else {
        hi = mid - 0.1;
      }
    }
    return Math.max(STORYMAP_COVER_TITLE_MIN_PT, Math.min(maxPt, best));
  } finally {
    probe.remove();
  }
}
