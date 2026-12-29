/**
 * Individual legend chrome: one block per map stack layer, with breathing room.
 */

import {
  createMapChromeBlock,
  type DesignBlock,
  type DesignDocument,
  type DesignMapChromeBlock,
  PLACE_DEFAULTS,
} from "@/lib/design-document";
import type { LegendOptions } from "@/lib/design-map-chrome";
import { stackFromMap } from "@/lib/workspace-actions";
import type { MapBlock } from "@/lib/workspace-board";

/** Horizontal gap between individual legend frames (px). */
export const LEGEND_FRAME_GAP = 14;

function isLegendBlock(b: DesignBlock): b is DesignMapChromeBlock {
  return b.type === "map-chrome" && b.chrome === "legend";
}

function layerIdsForMap(map: MapBlock): string[] {
  return stackFromMap(map)
    .filter((s) => s.visible !== false && s.projectLayerId)
    .map((s) => s.projectLayerId);
}

function legendOpts(block: DesignMapChromeBlock): Partial<LegendOptions> {
  return (block.chromeOptions || {}) as Partial<LegendOptions>;
}

function spaceAndBindLegends(
  blocks: DesignBlock[],
  map: MapBlock,
  mapId: string,
  seedLegendId: string,
  opts?: { reposition?: boolean },
): DesignBlock[] {
  const reposition = opts?.reposition !== false;
  const layerIds = layerIdsForMap(map);
  const existing = blocks.filter(
    (b) => isLegendBlock(b) && b.mapBlockId === mapId,
  ) as DesignMapChromeBlock[];
  if (!existing.length) return blocks;

  const seed =
    existing.find((b) => b.id === seedLegendId) || existing[0]!;
  const size = PLACE_DEFAULTS.legend!;
  const baseX = seed.frame.x;
  const baseY = seed.frame.y;
  const w = seed.frame.width || size.w;
  const h = seed.frame.height || size.h;

  // Prefer seed first, then others in document order.
  const pool = [
    seed,
    ...existing.filter((b) => b.id !== seed.id),
  ];

  if (!layerIds.length) {
    return blocks.map((b) =>
      b.id !== seed.id || !isLegendBlock(b)
        ? b
        : {
            ...b,
            chromeOptions: {
              ...legendOpts(b),
              legendScope: "layer" as const,
            },
          },
    );
  }

  const placed: DesignMapChromeBlock[] = [];
  for (let i = 0; i < layerIds.length; i++) {
    const layerId = layerIds[i]!;
    const prior = pool[i];
    const cascaded = {
      x: baseX + i * (w + LEGEND_FRAME_GAP),
      y: baseY,
      width: w,
      height: h,
    };
    const base = prior || createMapChromeBlock("legend", mapId, cascaded);
    // Recipe normalize must keep author-placed frames; UI "Individual" may cascade.
    const frame =
      reposition || !prior
        ? { ...base.frame, ...cascaded }
        : { ...prior.frame };
    placed.push({
      ...base,
      mapBlockId: mapId,
      frame,
      chromeOptions: {
        ...legendOpts(base),
        legendScope: "layer",
        layerId,
      },
    });
  }

  const withoutMapLegs = blocks.filter(
    (b) => !(isLegendBlock(b) && b.mapBlockId === mapId),
  );
  const insertAt = Math.max(
    0,
    withoutMapLegs.length === blocks.length
      ? withoutMapLegs.length
      : blocks.findIndex((b) => b.id === seed.id) >= 0
        ? Math.min(
            withoutMapLegs.length,
            blocks
              .slice(0, blocks.findIndex((b) => b.id === seed.id))
              .filter((b) => !(isLegendBlock(b) && b.mapBlockId === mapId))
              .length,
          )
        : withoutMapLegs.length,
  );

  return [
    ...withoutMapLegs.slice(0, insertAt),
    ...placed,
    ...withoutMapLegs.slice(insertAt),
  ];
}

/**
 * When switching a legend to Individual: bind each stack layer to its own
 * legend chrome (creating extras as needed) and cascade frames with a gap.
 */
export function expandLegendToIndividualLayers(
  blocks: DesignBlock[],
  selectedLegendId: string,
  map: MapBlock,
): DesignBlock[] {
  const selected = blocks.find(
    (b) => b.id === selectedLegendId && isLegendBlock(b),
  );
  if (!selected || !isLegendBlock(selected)) return blocks;
  return spaceAndBindLegends(
    blocks,
    map,
    selected.mapBlockId || map.id,
    selected.id,
    { reposition: true },
  );
}

/**
 * Bind multi-legend layouts to stack layers without rewriting author frames.
 * Used when capturing a Workflow/Script recipe so Insert Into Deck keeps
 * template legend size and position.
 */
export function normalizeDesignLegendsForMaps(
  doc: DesignDocument,
  maps: MapBlock[],
): DesignDocument {
  const mapById = new Map(maps.map((m) => [m.id, m]));

  function normalizeBlockList(blocks: DesignBlock[]): DesignBlock[] {
    let next = blocks;
    const byMap = new Map<string, DesignMapChromeBlock[]>();
    for (const b of next) {
      if (!isLegendBlock(b)) continue;
      const list = byMap.get(b.mapBlockId) || [];
      list.push(b);
      byMap.set(b.mapBlockId, list);
    }

    for (const [mapId, legs] of byMap) {
      const map = mapById.get(mapId);
      if (!map) continue;
      if (legs.length >= 2) {
        next = spaceAndBindLegends(next, map, mapId, legs[0]!.id, {
          reposition: false,
        });
        continue;
      }
      const leg = legs[0];
      if (!leg) continue;
      const opts = legendOpts(leg);
      if (opts.legendScope === "layer" && !opts.layerId) {
        const first = layerIdsForMap(map)[0];
        if (first) {
          next = next.map((b) =>
            b.id !== leg.id || !isLegendBlock(b)
              ? b
              : {
                  ...b,
                  chromeOptions: {
                    ...opts,
                    legendScope: "layer",
                    layerId: first,
                  },
                },
          );
        }
      }
    }
    return next;
  }

  if (doc.format === "presentation" && doc.slides?.length) {
    return {
      ...doc,
      blocks: normalizeBlockList(doc.blocks || []),
      slides: doc.slides.map((slide) => ({
        ...slide,
        blocks: normalizeBlockList(slide.blocks || []),
      })),
    };
  }

  return {
    ...doc,
    blocks: normalizeBlockList(doc.blocks || []),
  };
}

/**
 * Copy legend frames from the live template slide onto a recipe layout slide
 * (match by layerId, then by document order). Keeps Insert Into Deck aligned
 * even when an older recipe snapshot had cascaded positions baked in.
 */
export function overlayLegendFramesFromTemplate(
  layoutBlocks: DesignBlock[],
  templateBlocks: DesignBlock[],
): DesignBlock[] {
  const liveByMap = new Map<string, DesignMapChromeBlock[]>();
  for (const b of templateBlocks) {
    if (!isLegendBlock(b)) continue;
    const list = liveByMap.get(b.mapBlockId) || [];
    list.push(b);
    liveByMap.set(b.mapBlockId, list);
  }
  if (!liveByMap.size) return layoutBlocks;

  const used = new Set<string>();
  return layoutBlocks.map((b) => {
    if (!isLegendBlock(b)) return b;
    const livePool = liveByMap.get(b.mapBlockId) || [];
    if (!livePool.length) return b;
    const layerId = legendOpts(b).layerId;
    const live =
      (layerId
        ? livePool.find(
            (l) =>
              !used.has(l.id) && legendOpts(l).layerId === layerId,
          )
        : undefined) ||
      livePool.find((l) => !used.has(l.id));
    if (!live) return b;
    used.add(live.id);
    return {
      ...b,
      frame: { ...live.frame },
    };
  });
}
