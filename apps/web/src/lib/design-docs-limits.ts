/**
 * Hard caps for Design Docs so a huge paste / runaway typing cannot freeze
 * the browser (pagination + contentEditable + per-block measure).
 *
 * ~150k characters ≈ 25k words — well under a “paste a book” crash case,
 * and still enough for long reports within the page cap.
 */

import type { DesignBlock } from "@/lib/design-document";

/** Soft pagination ceiling; overflow content is refused or truncated. */
export const MAX_DOCS_PAGES = 100;

/** Total body text characters across all text blocks (not counting embeds). */
export const MAX_DOCS_CHARACTERS = 150_000;

/** Cap on a single paste payload (also bounded by remaining character room). */
export const MAX_DOCS_PASTE_CHARACTERS = 75_000;

/** Cap on text paragraph blocks (empty lines still cost DOM + measure). */
export const MAX_DOCS_TEXT_BLOCKS = 1_500;

export function countDocsBodyCharacters(blocks: DesignBlock[]): number {
  let n = 0;
  for (const b of blocks) {
    if (b.type === "text") n += (b.content || "").length;
  }
  return n;
}

export function countDocsTextBlocks(blocks: DesignBlock[]): number {
  let n = 0;
  for (const b of blocks) {
    if (b.type === "text") n += 1;
  }
  return n;
}

export type DocsInsertBudget = {
  /** Text that may be inserted (possibly truncated). */
  allowed: string;
  truncated: boolean;
  /** Nothing may be inserted — document already at the limit. */
  blocked: boolean;
  /** Which cap truncated or blocked the insert (when relevant). */
  limit: "chars" | "paste" | null;
};

/**
 * How much of `incoming` can be inserted given current totals and the
 * selection length being replaced.
 */
export function budgetDocsInsert(opts: {
  currentChars: number;
  /** Characters removed by the edit (selection / replaced range). */
  replaceChars: number;
  incoming: string;
  isPaste?: boolean;
  maxChars?: number;
  maxPasteChars?: number;
}): DocsInsertBudget {
  const maxChars = opts.maxChars ?? MAX_DOCS_CHARACTERS;
  const maxPaste = opts.maxPasteChars ?? MAX_DOCS_PASTE_CHARACTERS;
  const kept = Math.max(0, opts.currentChars - Math.max(0, opts.replaceChars));
  const roomChars = Math.max(0, maxChars - kept);
  const room = opts.isPaste ? Math.min(roomChars, maxPaste) : roomChars;

  if (!opts.incoming) {
    return { allowed: "", truncated: false, blocked: false, limit: null };
  }
  if (room <= 0) {
    return { allowed: "", truncated: false, blocked: true, limit: "chars" };
  }
  if (opts.incoming.length <= room) {
    return { allowed: opts.incoming, truncated: false, blocked: false, limit: null };
  }
  const hitPasteCap =
    Boolean(opts.isPaste) && room < roomChars && room <= maxPaste;
  return {
    allowed: opts.incoming.slice(0, room),
    truncated: true,
    blocked: false,
    limit: hitPasteCap ? "paste" : "chars",
  };
}

/**
 * Trim a multi-line paste so the resulting text-block count stays under the cap.
 * `lines` is the full paste split on `\n` (already normalized).
 */
export function clampDocsPasteLines(
  lines: string[],
  currentTextBlocks: number,
  maxTextBlocks = MAX_DOCS_TEXT_BLOCKS,
): { lines: string[]; truncated: boolean } {
  // Paste replaces one block with `lines.length` paragraphs.
  const roomBlocks = Math.max(1, maxTextBlocks - (currentTextBlocks - 1));
  if (lines.length <= roomBlocks) {
    return { lines, truncated: false };
  }
  return { lines: lines.slice(0, roomBlocks), truncated: true };
}

export function docsLimitToast(kind: "chars" | "paste" | "blocks" | "pages"): string {
  switch (kind) {
    case "pages":
      return `Docs Are Limited To ${MAX_DOCS_PAGES} Pages`;
    case "blocks":
      return `Docs Are Limited To ${MAX_DOCS_TEXT_BLOCKS.toLocaleString()} Paragraphs`;
    case "paste":
      return `Paste Limited To ${MAX_DOCS_PASTE_CHARACTERS.toLocaleString()} Characters`;
    case "chars":
    default:
      return `Docs Are Limited To ${MAX_DOCS_CHARACTERS.toLocaleString()} Characters`;
  }
}
