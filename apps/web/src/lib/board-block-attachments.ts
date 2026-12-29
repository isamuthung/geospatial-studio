/**
 * Board block attachments — special UI that pairs with a normal MapBlock.
 *
 * Maps stay plain MapBlocks. Results (and future Basic Analysis widgets) live
 * in otherBlocks and point at the map via mapBlockId. Couple chrome, selection,
 * and solid-drag collision derive from attachments — never from MapBlock.role.
 */

export type BoardAttachmentKind = "analysis-results";

/** Extensible set of otherBlocks types that couple to a map. */
export const COUPLE_ATTACHMENT_KINDS: ReadonlySet<string> = new Set([
  "analysis-results",
]);

export type CoupleAttachmentRef = {
  id: string;
  kind: BoardAttachmentKind;
  mapBlockId: string;
};

type OtherBlockLike = {
  id: string;
  type: string;
  mapBlockId?: string | null;
};

type BoardTabLike = {
  mapBlocks: { id: string }[];
  otherBlocks: OtherBlockLike[];
};

export function isCoupleAttachment(
  block: OtherBlockLike,
): block is OtherBlockLike & { mapBlockId: string } {
  return (
    COUPLE_ATTACHMENT_KINDS.has(block.type) &&
    typeof block.mapBlockId === "string" &&
    Boolean(block.mapBlockId)
  );
}

export function asCoupleAttachment(
  block: OtherBlockLike,
): CoupleAttachmentRef | null {
  if (!isCoupleAttachment(block)) return null;
  return {
    id: block.id,
    kind: block.type as BoardAttachmentKind,
    mapBlockId: block.mapBlockId,
  };
}

/** Map id → attached couple blocks (order preserved). */
export function attachmentsByMapId(
  tab: BoardTabLike,
): Map<string, CoupleAttachmentRef[]> {
  const out = new Map<string, CoupleAttachmentRef[]>();
  for (const b of tab.otherBlocks) {
    const att = asCoupleAttachment(b);
    if (!att) continue;
    const list = out.get(att.mapBlockId) || [];
    list.push(att);
    out.set(att.mapBlockId, list);
  }
  return out;
}

/** First couple attachment id per map (legacy single-results helper). */
export function primaryAttachmentIdByMap(
  otherBlocks: OtherBlockLike[],
): Map<string, string> {
  const out = new Map<string, string>();
  for (const b of otherBlocks) {
    const att = asCoupleAttachment(b);
    if (!att || out.has(att.mapBlockId)) continue;
    out.set(att.mapBlockId, att.id);
  }
  return out;
}

/** @deprecated Prefer primaryAttachmentIdByMap — same behavior for analysis-results. */
export function analysisResultsIdByMap(
  otherBlocks: OtherBlockLike[],
): Map<string, string> {
  return primaryAttachmentIdByMap(otherBlocks);
}

export function mapHasCoupleAttachment(
  tab: BoardTabLike,
  mapId: string,
): boolean {
  return (attachmentsByMapId(tab).get(mapId) || []).length > 0;
}

/**
 * When moving/selecting a map or an attachment, include the full couple so
 * they stay one unit.
 */
export function expandCoupleIds(
  ids: string[],
  boardTab: BoardTabLike,
): string[] {
  const out = new Set(ids);
  const byMap = attachmentsByMapId(boardTab);
  for (const id of [...out]) {
    if (boardTab.mapBlocks.some((m) => m.id === id)) {
      for (const att of byMap.get(id) || []) out.add(att.id);
    }
    const other = boardTab.otherBlocks.find((b) => b.id === id);
    if (other) {
      const att = asCoupleAttachment(other);
      if (att) out.add(att.mapBlockId);
    }
  }
  return Array.from(out);
}

/**
 * Distinct movable units in a selection. A map + its analysis-results
 * attachment counts as one (they already share a couple shell).
 */
export function boardSelectionUnits(
  ids: Iterable<string>,
  boardTab: BoardTabLike,
): string[] {
  const set = new Set(ids);
  const units = new Set<string>();
  for (const id of set) {
    const other = boardTab.otherBlocks.find((b) => b.id === id);
    const att = other ? asCoupleAttachment(other) : null;
    if (att && set.has(att.mapBlockId)) {
      units.add(att.mapBlockId);
      continue;
    }
    units.add(id);
  }
  return Array.from(units);
}

/** Flush map + attachment card → one AABB (attachment sits on the map’s right edge). */
export function coupleAttachmentRect(
  map: { x: number; y: number; w: number; h: number },
  attachmentSize: { w: number; h: number },
): { x: number; y: number; w: number; h: number } {
  return {
    x: map.x,
    y: map.y,
    w: map.w + attachmentSize.w,
    h: Math.max(map.h, attachmentSize.h),
  };
}

/**
 * DOM size of the shared couple shell (`data-board-couple`). Prefer this over
 * unioning map+results AABBs — the shell is the true collision / highlight box.
 */
export function measureCoupleShell(
  boardEl: ParentNode | null | undefined,
  mapId: string,
): { w: number; h: number } | null {
  if (!boardEl) return null;
  const el = boardEl.querySelector(
    `[data-board-couple="${CSS.escape(mapId)}"]`,
  ) as HTMLElement | null;
  if (!el) return null;
  return {
    w: Math.max(40, el.offsetWidth || el.clientWidth),
    h: Math.max(40, el.offsetHeight || el.clientHeight),
  };
}

/** @deprecated Prefer coupleAttachmentRect */
export function analysisCoupleRect(
  map: { x: number; y: number; w: number; h: number },
  resultsSize: { w: number; h: number },
): { x: number; y: number; w: number; h: number } {
  return coupleAttachmentRect(map, resultsSize);
}
