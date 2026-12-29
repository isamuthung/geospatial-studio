/** Matches WorkspaceShell’s grid-template-columns transition (~320ms + buffer). */
export const WORKSPACE_SPLIT_MOTION_MS = 360;

export function workspaceSplitIsMoving(): boolean {
  return Boolean(
    typeof document !== "undefined" &&
      document.querySelector("[data-workspace-split-motion]"),
  );
}

/** Run after the workspace split pan, or on the next tick if it is already still. */
export function afterWorkspaceSplitMotion(cb: () => void): () => void {
  const delay = workspaceSplitIsMoving() ? WORKSPACE_SPLIT_MOTION_MS : 0;
  const id = window.setTimeout(cb, delay);
  return () => window.clearTimeout(id);
}
