/** Word / character counts for Design Docs (Google Docs–style). */

import type { DesignBlock, DesignDocument } from "@/lib/design-document";
import { activeDesignBlocks } from "@/lib/design-document";

export type DesignWordCount = {
  words: number;
  characters: number;
  charactersNoSpaces: number;
  pages: number;
};

function countText(text: string): Omit<DesignWordCount, "pages"> {
  const trimmed = text.replace(/\s+/g, " ").trim();
  const words = trimmed ? trimmed.split(" ").filter(Boolean).length : 0;
  const characters = text.length;
  const charactersNoSpaces = text.replace(/\s/g, "").length;
  return { words, characters, charactersNoSpaces };
}

export function countBlocksText(blocks: DesignBlock[]): Omit<DesignWordCount, "pages"> {
  const parts: string[] = [];
  for (const b of blocks) {
    if (b.type === "text" && b.content) parts.push(b.content);
    if (b.type === "asset-embed") {
      if (b.variableLabel) parts.push(b.variableLabel);
      if (b.variableValue) parts.push(b.variableValue);
      if (b.title) parts.push(b.title);
    }
  }
  return countText(parts.join("\n"));
}

export function countDesignDocument(
  doc: DesignDocument,
  pageCount = 1,
): DesignWordCount {
  const base = countBlocksText(activeDesignBlocks(doc));
  return { ...base, pages: Math.max(1, pageCount) };
}
