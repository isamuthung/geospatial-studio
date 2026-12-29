import type { DesignBlock, DesignDocument, DesignSlide } from "@/lib/design-document";
import type { StorymapDocument } from "@/lib/storymap-document";

const MAP_DATA_KEYS = new Set([
  "embedSnapshot",
  "publishedBoard",
  "geojsonByLayer",
  "previewAssetRows",
  "studyAreaGeoJSON",
  "geoByLayerId",
  "assetRowsByBlockId",
]);

const DESIGN_CHROME_KEYS = new Set([
  "storymapCitationsOpen",
  "storymapHighlightCitations",
  "citationsPaneSection",
  "citationsViewFolderId",
]);

const VIEW_CHROME_KEYS = new Set(["zoom", "showGrid", "snap"]);

const SHEETS_EPHEMERAL_KEYS = new Set(["findRunId", "findRunStatus"]);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function walkHistory(
  value: unknown,
  drop: Set<string>,
  topDrop: Set<string>,
  top: boolean,
): unknown {
  if (Array.isArray(value)) {
    return value.map((child) => walkHistory(child, drop, topDrop, false));
  }
  if (!isPlainObject(value)) return value;
  const embedRef = "blockId" in value && "kind" in value;
  const out: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(value)) {
    if (drop.has(key)) continue;
    if (top && topDrop.has(key)) continue;
    if (embedRef && key === "snapshot") continue;
    out[key] = walkHistory(child, drop, topDrop, false);
  }
  return out;
}

/** Layout, text, and sheet data — not live map features. */
export function historyDocument(
  document: Record<string, unknown>,
): Record<string, unknown> {
  const fmt = String(document.format || "");
  const drop = new Set(MAP_DATA_KEYS);
  let topDrop = new Set<string>();
  if (fmt === "sheets") {
    for (const key of SHEETS_EPHEMERAL_KEYS) drop.add(key);
  } else {
    topDrop = DESIGN_CHROME_KEYS;
  }
  const next = walkHistory(document, drop, topDrop, true);
  if (!isPlainObject(next)) return {};
  const view = next.view;
  if (isPlainObject(view)) {
    next.view = Object.fromEntries(
      Object.entries(view).filter(([key]) => !VIEW_CHROME_KEYS.has(key)),
    );
  }
  return next;
}

function mapSnapshotsByBlockId(
  blocks: DesignBlock[] | undefined,
): Map<string, unknown> {
  const out = new Map<string, unknown>();
  for (const block of blocks || []) {
    if (block.type === "map-embed" && block.embedSnapshot) {
      out.set(block.id, block.embedSnapshot);
    }
  }
  return out;
}

function rehydrateBlocks(
  current: DesignBlock[] | undefined,
  restored: DesignBlock[] | undefined,
): DesignBlock[] | undefined {
  if (!restored) return restored;
  const snaps = mapSnapshotsByBlockId(current);
  return restored.map((block) => {
    if (
      block.type === "map-embed" &&
      !block.embedSnapshot &&
      snaps.has(block.id)
    ) {
      return { ...block, embedSnapshot: snaps.get(block.id) as typeof block.embedSnapshot };
    }
    return block;
  });
}

function rehydrateSlides(
  current: DesignSlide[] | undefined,
  restored: DesignSlide[] | undefined,
): DesignSlide[] | undefined {
  if (!restored) return restored;
  const byId = new Map((current || []).map((slide) => [slide.id, slide]));
  return restored.map((slide) => ({
    ...slide,
    blocks: rehydrateBlocks(byId.get(slide.id)?.blocks, slide.blocks) || slide.blocks,
  }));
}

function rehydrateStorymap(
  current: StorymapDocument | null | undefined,
  restored: StorymapDocument | null | undefined,
): StorymapDocument | null | undefined {
  if (!restored) return restored;
  const snaps = new Map<string, unknown>();
  for (const block of current?.blocks || []) {
    if (block.designEmbed?.type === "map-embed" && block.designEmbed.embedSnapshot) {
      snaps.set(block.id, block.designEmbed.embedSnapshot);
    }
  }
  return {
    ...restored,
    publishedBoard: current?.publishedBoard ?? restored.publishedBoard,
    blocks: restored.blocks.map((block) => {
      const snap = snaps.get(block.id);
      if (
        snap &&
        block.designEmbed?.type === "map-embed" &&
        !block.designEmbed.embedSnapshot
      ) {
        return {
          ...block,
          designEmbed: { ...block.designEmbed, embedSnapshot: snap as never },
        };
      }
      return block;
    }),
  };
}

/** Restore layout/text from History without wiping live map data or canvas zoom. */
export function applyHistoryRestore(
  current: DesignDocument,
  incoming: Record<string, unknown>,
): DesignDocument {
  const restored = incoming as DesignDocument;
  return {
    ...restored,
    view: {
      ...current.view,
      ...restored.view,
      zoom: current.view.zoom,
      showGrid: current.view.showGrid,
      snap: current.view.snap,
    },
    blocks: rehydrateBlocks(current.blocks, restored.blocks) || restored.blocks,
    slides: rehydrateSlides(current.slides, restored.slides),
    storymap: rehydrateStorymap(current.storymap, restored.storymap),
  };
}
