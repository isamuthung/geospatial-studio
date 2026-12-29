/**
 * Viewport window for the Sheets grid.
 * Keep scroll size (letters / Load More) but only mount on-screen cells.
 */

export type GridColSlot = {
  id: string;
  width: number;
  pinned?: boolean;
};

export type WindowedCol =
  | { kind: "col"; id: string; width: number }
  | { kind: "spacer"; key: string; width: number };

export type WindowedRows = {
  start: number;
  end: number;
  topPad: number;
  bottomPad: number;
};

/**
 * Extra pixels so a horizontal pan stays on columns that are already mounted.
 * The grid rebuilds only when the mounted band changes, so a wider band means
 * fewer React re-renders per pan (at the cost of mounting a few more columns).
 * Tuned up from 720 to keep left/right panning smooth through a normal flick.
 */
export const GRID_COL_OVERSCAN_PX = 1200;
export const GRID_ROW_OVERSCAN = 8;

export function windowGridColumns(
  slots: GridColSlot[],
  scrollLeft: number,
  viewWidth: number,
  overscanPx: number = GRID_COL_OVERSCAN_PX,
  forceIds?: ReadonlySet<string>,
): WindowedCol[] {
  const vw = viewWidth > 0 ? viewWidth : overscanPx;
  const start = scrollLeft - overscanPx;
  const end = scrollLeft + vw + overscanPx;
  const out: WindowedCol[] = [];
  let x = 0;
  let spacer = 0;
  let spacerN = 0;
  const flush = () => {
    if (spacer <= 0) return;
    out.push({ kind: "spacer", key: `col-sp-${spacerN}`, width: spacer });
    spacerN += 1;
    spacer = 0;
  };
  for (const slot of slots) {
    const left = x;
    const right = x + slot.width;
    x = right;
    const vis =
      Boolean(slot.pinned) ||
      Boolean(forceIds?.has(slot.id)) ||
      (right > start && left < end);
    if (vis) {
      flush();
      out.push({ kind: "col", id: slot.id, width: slot.width });
    } else {
      spacer += slot.width;
    }
  }
  flush();
  return out;
}

export function windowGridRows(opts: {
  count: number;
  rowH: number;
  originY: number;
  scrollTop: number;
  viewHeight: number;
  frozenCount?: number;
  overscan?: number;
  forceIndexes?: ReadonlySet<number>;
}): WindowedRows {
  const {
    count,
    rowH,
    originY,
    scrollTop,
    viewHeight,
    frozenCount = 0,
    overscan = GRID_ROW_OVERSCAN,
    forceIndexes,
  } = opts;
  if (count <= 0 || rowH <= 0) {
    return { start: 0, end: 0, topPad: 0, bottomPad: 0 };
  }
  const vh = viewHeight > 0 ? viewHeight : rowH * 24;
  const frozen = Math.max(0, Math.min(frozenCount, count));
  const first = Math.max(
    frozen,
    Math.floor((scrollTop - originY) / rowH) - overscan,
  );
  const last = Math.min(
    count,
    Math.ceil((scrollTop + vh - originY) / rowH) + overscan,
  );
  let start = Math.max(frozen, Math.min(first, count));
  let end = Math.max(start, Math.min(last, count));
  if (forceIndexes) {
    for (const i of forceIndexes) {
      if (i < frozen || i < 0 || i >= count) continue;
      if (i < start) start = i;
      if (i + 1 > end) end = i + 1;
    }
  }
  const topPad = Math.max(0, (start - frozen) * rowH);
  const bottomPad = Math.max(0, (count - end) * rowH);
  return { start, end, topPad, bottomPad };
}
