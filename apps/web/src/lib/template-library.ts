/**
 * Unified template library for Home → Templates and New Design.
 * Merges platform seed skeletons with Save-As-Template entries.
 */

import type { DesignDocument, DesignFormat } from "@/lib/design-document";
import {
  DESIGN_SEED_TEMPLATES,
  getSeedTemplateById,
  type DesignSeedTemplate,
} from "@/lib/design-seed-templates";
import {
  hydrateStaticTemplatesFromServer,
  listApprovedPublicTemplates,
  listStaticTemplates,
  type StaticDesignTemplate,
} from "@/lib/static-templates";

export type LibraryTemplateScope = "public" | "private" | "groups";

export type LibraryTemplate = {
  id: string;
  name: string;
  description: string;
  format: DesignFormat;
  scope: "public" | "private";
  owner: string;
  source: "seed" | "saved";
  pageSizeId?: string;
  previewLines: { role: string; text: string }[];
  reviewStatus?: string;
  /** Portable DesignDocument layout when available. */
  layout?: DesignDocument | null;
  saved?: StaticDesignTemplate;
};

function formatLabel(format: DesignFormat): string {
  switch (format) {
    case "frame":
      return "Frame";
    case "docs":
      return "Docs";
    case "presentation":
      return "Presentation";
    case "storymap":
      return "Storymap";
    default:
      return format;
  }
}

export { formatLabel as libraryFormatLabel };

function fromSeed(t: DesignSeedTemplate): LibraryTemplate {
  return {
    id: t.id,
    name: t.name,
    description: t.description,
    format: t.format,
    scope: t.scope,
    owner: t.owner,
    source: "seed",
    pageSizeId: t.pageSizeId,
    previewLines: t.previewLines,
    layout: t.layout,
  };
}

function fromSaved(t: StaticDesignTemplate): LibraryTemplate {
  return {
    id: t.id,
    name: t.name,
    description: t.description || "",
    format: t.format,
    scope: t.visibility === "public" ? "public" : "private",
    owner: "You",
    source: "saved",
    pageSizeId: t.layout?.pageSizeId,
    previewLines: [
      { role: "format", text: formatLabel(t.format) },
      {
        role: "status",
        text:
          t.reviewStatus && t.reviewStatus !== "none"
            ? t.reviewStatus
            : t.visibility,
      },
    ],
    reviewStatus: t.reviewStatus,
    layout: t.layout,
    saved: t,
  };
}

export function listLibraryTemplates(opts: {
  scope: LibraryTemplateScope;
  format?: DesignFormat | "all";
}): LibraryTemplate[] {
  const format = opts.format && opts.format !== "all" ? opts.format : null;

  if (opts.scope === "groups") return [];

  if (opts.scope === "public") {
    const seeds = DESIGN_SEED_TEMPLATES.filter(
      (t) => t.scope === "public" && (!format || t.format === format),
    ).map(fromSeed);
    const saved = listApprovedPublicTemplates()
      .filter((t) => !format || t.format === format)
      .map(fromSaved);
    // Prefer saved over seed when ids collide
    const byId = new Map<string, LibraryTemplate>();
    for (const t of seeds) byId.set(t.id, t);
    for (const t of saved) byId.set(t.id, t);
    return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name));
  }

  // private
  const saved = listStaticTemplates({ visibility: "private" })
    .filter((t) => !format || t.format === format)
    .map(fromSaved);
  return saved.sort((a, b) => a.name.localeCompare(b.name));
}

/** Resolve a library template (seed or saved) by id after optional hydrate. */
export async function resolveLibraryTemplate(
  id: string,
): Promise<LibraryTemplate | null> {
  await hydrateStaticTemplatesFromServer();
  const seed = getSeedTemplateById(id);
  if (seed) return fromSeed(seed);
  const saved =
    listStaticTemplates().find((t) => t.id === id) ||
    listApprovedPublicTemplates().find((t) => t.id === id);
  return saved ? fromSaved(saved) : null;
}
