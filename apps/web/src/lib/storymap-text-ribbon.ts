/**
 * Storymap text ribbon is bound to a live field or range — never to
 * "a text-capable block is selected" alone.
 */

export const STORYMAP_TEXT_RIBBON_CHROME_SELECTOR = [
  "[data-storymap-text-toolbar]",
  "[data-design-chrome]",
  "[data-font-menu]",
  "[data-storymap-cite-picker]",
  "[data-storymap-open-citations]",
].join(", ");

export const STORYMAP_TEXT_FIELD_SELECTOR = [
  "input",
  "textarea",
  "[contenteditable='true']",
  "[data-storymap-heading]",
  "[data-storymap-cover-meta]",
  "[data-storymap-cover-title]",
  "[data-storymap-cover-subtitle]",
].join(", ");

export type StorymapTextRibbonHit =
  | { kind: "chrome" }
  | { kind: "heading"; blockId: string }
  | { kind: "cover-meta"; blockId: string; role: "author" | "date" }
  | { kind: "body"; blockId: string };

function blockIdFromSmElement(el: Element | null): string | null {
  const host = el?.closest("[id^='sm-']");
  const id = host?.id;
  if (!id?.startsWith("sm-")) return null;
  return id.slice(3) || null;
}

function hitFromElement(el: Element | null): StorymapTextRibbonHit | null {
  if (!el) return null;
  if (el.closest(STORYMAP_TEXT_RIBBON_CHROME_SELECTOR)) {
    return { kind: "chrome" };
  }

  const meta = el.closest("[data-storymap-cover-meta]");
  const role = meta?.getAttribute("data-storymap-cover-meta");
  if (role === "author" || role === "date") {
    const blockId = blockIdFromSmElement(meta);
    if (blockId) return { kind: "cover-meta", blockId, role };
  }

  const heading = el.closest(
    "[data-storymap-heading], [data-storymap-cover-title]",
  );
  if (heading) {
    const blockId =
      heading.getAttribute("data-storymap-heading") ||
      blockIdFromSmElement(heading);
    if (blockId) return { kind: "heading", blockId };
  }

  const subtitle = el.closest("[data-storymap-cover-subtitle]");
  if (subtitle) {
    const blockId = blockIdFromSmElement(subtitle);
    if (blockId) return { kind: "body", blockId };
  }

  const textRoot = el.closest("[data-storymap-text]");
  const textId = textRoot?.getAttribute("data-storymap-text");
  if (textId) return { kind: "body", blockId: textId };

  return null;
}

/** Resolve the Storymap text the ribbon may edit from focus / selection. */
export function resolveStorymapTextRibbonTarget(
  active: Element | null,
  selection?: Selection | null,
): StorymapTextRibbonHit | null {
  const fromActive = hitFromElement(active);
  if (fromActive) return fromActive;
  const node = selection?.anchorNode;
  const fromSel =
    node instanceof Element ? node : (node?.parentElement ?? null);
  return hitFromElement(fromSel);
}
