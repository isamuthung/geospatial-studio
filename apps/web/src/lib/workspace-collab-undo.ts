import type { WorkspaceSnapshot, WorkspaceTab } from "@/lib/workspace-board";

function tabMap(tabs: WorkspaceTab[] | undefined): Map<string, WorkspaceTab> {
  const out = new Map<string, WorkspaceTab>();
  for (const tab of tabs || []) {
    if (tab?.id) out.set(tab.id, tab);
  }
  return out;
}

function sameTab(a: WorkspaceTab | undefined, b: WorkspaceTab | undefined): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return JSON.stringify(a) === JSON.stringify(b);
}

function revertTabList(
  current: WorkspaceTab[],
  before: WorkspaceTab[],
  after: WorkspaceTab[],
): WorkspaceTab[] {
  const cur = tabMap(current);
  const prev = tabMap(before);
  const next = tabMap(after);
  const ids = new Set<string>([
    ...cur.keys(),
    ...prev.keys(),
    ...next.keys(),
  ]);
  const out: WorkspaceTab[] = [];
  const seen = new Set<string>();

  const push = (tab: WorkspaceTab | undefined) => {
    if (!tab || seen.has(tab.id)) return;
    seen.add(tab.id);
    out.push(tab);
  };

  for (const id of ids) {
    const was = prev.get(id);
    const mine = next.get(id);
    const now = cur.get(id);
    const addedByMe = Boolean(mine && !was);
    const removedByMe = Boolean(was && !mine);
    const editedByMe = Boolean(was && mine && !sameTab(was, mine));

    if (addedByMe) {
      if (now && !sameTab(now, mine)) {
        push(now);
      }
      continue;
    }
    if (removedByMe) {
      if (!now) {
        push(was);
      } else {
        push(now);
      }
      continue;
    }
    if (editedByMe) {
      if (now && sameTab(now, mine)) {
        push(was);
      } else if (now) {
        push(now);
      } else {
        push(was);
      }
      continue;
    }
    push(now ?? mine ?? was);
  }

  const order = current.map((tab) => tab.id).filter((id) => seen.has(id));
  const extra = out.filter((tab) => !order.includes(tab.id));
  const byId = tabMap(out);
  return [...order.map((id) => byId.get(id)!).filter(Boolean), ...extra];
}

/**
 * Undo this user's last local snapshot edit without wiping teammate work
 * that landed afterward.
 */
export function revertLocalWorkspaceEdit(
  current: WorkspaceSnapshot,
  before: WorkspaceSnapshot,
  after: WorkspaceSnapshot,
): WorkspaceSnapshot {
  return {
    ...current,
    tabs: revertTabList(current.tabs, before.tabs, after.tabs),
    libraryTabs: revertTabList(
      current.libraryTabs || [],
      before.libraryTabs || [],
      after.libraryTabs || [],
    ),
    boardRemovedIds: (() => {
      const cur = new Set(current.boardRemovedIds || []);
      const prev = new Set(before.boardRemovedIds || []);
      const next = new Set(after.boardRemovedIds || []);
      const added = [...next].filter((id) => !prev.has(id));
      const removed = [...prev].filter((id) => !next.has(id));
      for (const id of added) cur.delete(id);
      for (const id of removed) cur.add(id);
      return [...cur];
    })(),
    removedProjectLayerIds: (() => {
      const cur = new Set(current.removedProjectLayerIds || []);
      const prev = new Set(before.removedProjectLayerIds || []);
      const next = new Set(after.removedProjectLayerIds || []);
      const added = [...next].filter((id) => !prev.has(id));
      const removed = [...prev].filter((id) => !next.has(id));
      for (const id of added) cur.delete(id);
      for (const id of removed) cur.add(id);
      return [...cur];
    })(),
    attributeTables: (() => {
      if (
        JSON.stringify(current.attributeTables || []) ===
        JSON.stringify(after.attributeTables || [])
      ) {
        return before.attributeTables;
      }
      return current.attributeTables;
    })(),
    mapUi: (() => {
      if (JSON.stringify(current.mapUi || {}) === JSON.stringify(after.mapUi || {})) {
        return before.mapUi;
      }
      return current.mapUi;
    })(),
  };
}
