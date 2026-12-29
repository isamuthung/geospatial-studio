import {
  allWorkspaceMapBlocks,
  emptyMapUi,
  type WorkspaceSnapshot,
} from "@/lib/workspace-board";

/**
 * Apply a teammate's saved snapshot on a Group project without stealing
 * this user's map camera, board pan, tab, layout, or in-progress styles.
 */
export function applyRemoteCollaborativeSnapshot(
  local: WorkspaceSnapshot,
  remote: WorkspaceSnapshot,
): WorkspaceSnapshot {
  const remoteTabIds = new Set([
    ...remote.tabs.map((tab) => tab.id),
    ...(remote.libraryTabs || []).map((tab) => tab.id),
  ]);
  const activeTabId = remoteTabIds.has(local.activeTabId)
    ? local.activeTabId
    : remote.activeTabId;

  const remoteMaps = new Set(
    allWorkspaceMapBlocks(remote).map((block) => block.id),
  );
  const activeMapBlockId =
    local.activeMapBlockId && remoteMaps.has(local.activeMapBlockId)
      ? local.activeMapBlockId
      : remote.activeMapBlockId;

  const remoteUi = remote.mapUi || emptyMapUi();
  const localUi = local.mapUi || emptyMapUi();

  return {
    ...remote,
    tabs: remote.tabs.map((tab) => {
      const localTab = local.tabs.find((row) => row.id === tab.id);
      if (!localTab) return tab;
      // Live board cards (Yjs) stay local; notify still brings new tabs.
      return {
        ...tab,
        mapBlocks: localTab.mapBlocks,
        layerBlocks: localTab.layerBlocks,
        otherBlocks: localTab.otherBlocks,
      };
    }),
    activeTabId,
    activeMapBlockId,
    viewMode: local.viewMode ?? remote.viewMode,
    mapCamera: local.mapCamera,
    board: local.board ?? remote.board,
    panes: local.panes ?? remote.panes,
    mapUi: {
      ...remoteUi,
      layerStyles: { ...remoteUi.layerStyles, ...localUi.layerStyles },
      blockVisibility: {
        ...(remoteUi.blockVisibility || {}),
        ...(localUi.blockVisibility || {}),
      },
      blockOpacity: {
        ...(remoteUi.blockOpacity || {}),
        ...(localUi.blockOpacity || {}),
      },
      displayLodByLayer: {
        ...(remoteUi.displayLodByLayer || {}),
        ...(localUi.displayLodByLayer || {}),
      },
      highlightedFeatureIndicesByLayer:
        localUi.highlightedFeatureIndicesByLayer || {},
      showMapLabels: localUi.showMapLabels ?? remoteUi.showMapLabels,
      hideOutsideStudyArea:
        localUi.hideOutsideStudyArea ?? remoteUi.hideOutsideStudyArea,
      showStudyAreaBoundary:
        localUi.showStudyAreaBoundary ?? remoteUi.showStudyAreaBoundary,
    },
  };
}

export const COLLAB_LIBRARY_POLL_TYPES = new Set([
  "docs-ai",
  "research-ai",
  "citations",
]);

export const COLLAB_LIBRARY_POLL_MS = 20_000;
