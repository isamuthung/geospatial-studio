/** Ctrl/Cmd + Shift click selection for Sources / Citations left trees. */

export function clickModifiers(e: {
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
}): { additive: boolean; range: boolean } {
  return {
    additive: e.ctrlKey || e.metaKey,
    range: e.shiftKey,
  };
}

export function applyTreeClickSelection(
  visibleIds: string[],
  prev: Iterable<string>,
  clicked: string,
  opts: { additive: boolean; range: boolean; anchor: string | null },
): { ids: Set<string>; anchor: string } {
  const prevSet = new Set(prev);
  if (opts.range && opts.anchor) {
    const a = visibleIds.indexOf(opts.anchor);
    const b = visibleIds.indexOf(clicked);
    if (a >= 0 && b >= 0) {
      const lo = Math.min(a, b);
      const hi = Math.max(a, b);
      const range = visibleIds.slice(lo, hi + 1);
      if (opts.additive) {
        const next = new Set(prevSet);
        for (const id of range) next.add(id);
        return { ids: next, anchor: opts.anchor };
      }
      return { ids: new Set(range), anchor: opts.anchor };
    }
  }
  if (opts.additive) {
    const next = new Set(prevSet);
    if (next.has(clicked) && next.size > 1) next.delete(clicked);
    else next.add(clicked);
    if (next.size === 0) next.add(clicked);
    return { ids: next, anchor: clicked };
  }
  return { ids: new Set([clicked]), anchor: clicked };
}
