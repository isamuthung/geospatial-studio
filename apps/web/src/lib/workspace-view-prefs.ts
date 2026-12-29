/**
 * Per-user last workspace tab. Server SSOT: users.preferences.workspaceViews
 * via PATCH /api/auth/me. Not collaborative board truth — do not restore
 * from the shared snapshot's activeTabId.
 */

export type WorkspaceViewPref = {
  activeTabId?: string;
};

export type WorkspaceViewsStore = Record<string, WorkspaceViewPref>;

const persistTimers = new Map<string, number>();

export function workspaceViewTabId(
  preferences:
    | { workspaceViews?: WorkspaceViewsStore | null }
    | null
    | undefined,
  projectId: string,
): string | null {
  const tab = preferences?.workspaceViews?.[projectId]?.activeTabId;
  return typeof tab === "string" && tab.trim() ? tab : null;
}

/** URL ?tab= / ?designTab= wins; else this user's saved tab. */
export function resolveInitialWorkspaceTabId(
  urlTab: string | null | undefined,
  savedTab: string | null | undefined,
): string | null {
  const fromUrl = typeof urlTab === "string" && urlTab.trim() ? urlTab : null;
  if (fromUrl) return fromUrl;
  return typeof savedTab === "string" && savedTab.trim() ? savedTab : null;
}

export function syncWorkspaceTabUrl(tabId: string): void {
  if (typeof window === "undefined" || !tabId) return;
  const url = new URL(window.location.href);
  if (url.searchParams.get("tab") === tabId) return;
  url.searchParams.set("tab", tabId);
  window.history.replaceState(
    window.history.state,
    "",
    `${url.pathname}${url.search}${url.hash}`,
  );
}

export function persistWorkspaceView(
  projectId: string,
  activeTabId: string,
): void {
  if (typeof window === "undefined" || !projectId || !activeTabId) return;
  const prior = persistTimers.get(projectId);
  if (prior) window.clearTimeout(prior);
  persistTimers.set(
    projectId,
    window.setTimeout(() => {
      persistTimers.delete(projectId);
      void fetch("/api/auth/me", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          preferences: {
            workspaceViews: {
              [projectId]: { activeTabId },
            },
          },
        }),
      }).catch(() => {
        /* reload still has ?tab= */
      });
    }, 400),
  );
}
