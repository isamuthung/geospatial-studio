export type ExportsPrimaryTab =
  | "all"
  | "frame"
  | "docs"
  | "presentation"
  | "storymap"
  | "visual-assets"
  | "published-maps"
  | "collections";

export type ExportsDesignSection =
  | "all-designs"
  | "frame"
  | "docs"
  | "presentation"
  | "storymap";

export type ExportsStorymapTab = "unpublished" | "published";

/** Legacy Design nested tabs still appear in old URLs. */
export function parseExportsDesignSection(
  raw?: string | null,
): ExportsDesignSection {
  const s = (raw || "all-designs").toLowerCase().replace(/\s+/g, "-");
  if (
    s === "frame" ||
    s === "docs" ||
    s === "presentation" ||
    s === "storymap"
  ) {
    return s;
  }
  return "all-designs";
}

export function parseExportsPrimary(
  raw?: string | null,
  designRaw?: string | null,
): ExportsPrimaryTab {
  const s = (raw || "all").toLowerCase().replace(/\s+/g, "-");
  if (s === "files") return "all";
  if (s === "design" || s === "designs") {
    const nested = parseExportsDesignSection(designRaw);
    if (
      nested === "frame" ||
      nested === "docs" ||
      nested === "presentation" ||
      nested === "storymap"
    ) {
      return nested;
    }
    return "all";
  }
  if (s === "frame") return "frame";
  if (s === "docs") return "docs";
  if (s === "presentation" || s === "presentations") return "presentation";
  if (s === "storymap" || s === "storymaps") return "storymap";
  if (s === "published-maps") return "published-maps";
  if (s === "collections") return "collections";
  if (s === "visuals" || s === "visual-assets" || s === "visual_asset") {
    return "visual-assets";
  }
  if (s === "maps" || s === "charts" || s === "tables" || s === "hosted-layers") {
    return "all";
  }
  return "all";
}

export function parseExportsStorymapTab(
  raw?: string | null,
): ExportsStorymapTab {
  const s = (raw || "unpublished").toLowerCase();
  if (s === "published") return "published";
  if (s === "drafts") return "unpublished";
  return "unpublished";
}

export function exportsPrimaryLabel(tab: ExportsPrimaryTab): string {
  switch (tab) {
    case "frame":
      return "Frame";
    case "docs":
      return "Docs";
    case "presentation":
      return "Presentation";
    case "storymap":
      return "Storymap";
    case "published-maps":
      return "Published Maps";
    case "collections":
      return "Collections";
    case "visual-assets":
      return "Visuals";
    case "all":
    default:
      return "All";
  }
}

export function exportsDesignLabel(section: ExportsDesignSection): string {
  switch (section) {
    case "frame":
      return "Frame";
    case "docs":
      return "Docs";
    case "presentation":
      return "Presentation";
    case "storymap":
      return "Storymap";
    case "all-designs":
    default:
      return "All Designs";
  }
}

export function exportsStorymapLabel(tab: ExportsStorymapTab): string {
  return tab === "published" ? "Published" : "Unpublished";
}

export function exportsLoadingLabel(tab: ExportsPrimaryTab): string {
  switch (tab) {
    case "storymap":
      return "Storymaps";
    case "frame":
      return "Frame";
    case "docs":
      return "Docs";
    case "presentation":
      return "Presentations";
    case "visual-assets":
      return "Visuals";
    case "published-maps":
      return "Published Maps";
    case "collections":
      return "Collections";
    case "all":
    default:
      return "Exports";
  }
}

/** Open a Design tab full-view (no map split). */
export function designWorkspaceHref(
  projectId: string,
  tabId: string,
  opts?: { present?: boolean; export?: "pdf" | "png" | "jpeg" },
): string {
  const q = new URLSearchParams();
  q.set("designTab", tabId);
  q.set("view", "board");
  if (opts?.present) q.set("present", "1");
  if (opts?.export) q.set("export", opts.export);
  return `/project/${projectId}?${q.toString()}`;
}

/** Open a Design Presentation tab and start slideshow playback. */
export function presentationPresentHref(
  projectId: string,
  tabId: string,
): string {
  return designWorkspaceHref(projectId, tabId, { present: true });
}

/** Open a Sheets Visualize draft in the studio. */
export function visualAssetHref(
  projectId: string,
  tabId: string,
  visualId: string,
): string {
  const q = new URLSearchParams();
  q.set("tab", tabId);
  q.set("visual", visualId);
  return `/project/${projectId}?${q.toString()}`;
}

export function visualKindLabel(
  metadata?: Record<string, unknown> | null,
): string {
  const kind = String(metadata?.kind || "").toLowerCase();
  const viz = String(metadata?.viz || "").toLowerCase();
  if (kind === "table" || viz === "table") return "Table";
  if (kind === "stats") return "Stat";
  if (viz) return viz.charAt(0).toUpperCase() + viz.slice(1);
  if (kind === "chart") return "Chart";
  return "Visual";
}
