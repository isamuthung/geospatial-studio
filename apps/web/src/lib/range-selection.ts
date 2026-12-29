export type SelectionModifiers = {
  shiftKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
};

/**
 * Ctrl/Cmd toggles one row. Shift selects every visible id from the anchor
 * through the clicked id. A plain click toggles one row and moves the anchor.
 */
export function applyListSelection(
  orderedIds: readonly string[],
  selected: ReadonlySet<string>,
  id: string,
  mods: SelectionModifiers,
  anchorId: string | null,
): { selected: Set<string>; anchorId: string | null } {
  const individual = mods.ctrlKey || mods.metaKey;
  const anchor =
    anchorId && orderedIds.includes(anchorId) ? anchorId : null;
  if (mods.shiftKey && anchor) {
    const start = orderedIds.indexOf(anchor);
    const end = orderedIds.indexOf(id);
    const from = Math.min(start, end);
    const to = Math.max(start, end);
    const next = individual ? new Set(selected) : new Set<string>();
    for (let i = from; i <= to; i += 1) {
      const rowId = orderedIds[i];
      if (rowId) next.add(rowId);
    }
    return { selected: next, anchorId: anchor };
  }
  const next = new Set(selected);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  return { selected: next, anchorId: id };
}
