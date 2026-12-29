import type { StorymapDocument, StorymapPublishedBoard } from "@/lib/storymap-document";
import { storymapTheme } from "@/lib/storymap-document";
import type { PublishedMapDocument } from "@/lib/published-map";
import { bakeStorymapCsvDownloads } from "@/lib/static-site-export/bake-csv";
import { bakeStorymapMedia } from "@/lib/static-site-export/bake-media";
import { bakeOverlaysForExport } from "@/lib/static-site-export/bake-overlays";
import { bakeStorymapViz } from "@/lib/static-site-export/bake-viz";
import { scrubForStaticExport } from "@/lib/static-site-export/scrub";
import {
  buildStorymapStaticChrome,
  type StorymapStaticChrome,
} from "@/lib/static-site-export/storymap-chrome";
import { staticExportIndexHtml } from "@/lib/static-site-export/index-html";
import { normalizeExportCartoKey } from "@/lib/static-site-export/export-carto-key";
import {
  STATIC_EXPORT_GITIGNORE,
  staticExportReadme,
} from "@/lib/static-site-export/readme";
import {
  buildZipStore,
  downloadBlob,
  type ZipEntry,
} from "@/lib/static-site-export/zip-store";

export type StaticExportKind = "storymap" | "map";

export type StaticExportBasemap = {
  provider: "openfreemap" | "carto";
  /** User-supplied only. Never the platform NEXT_PUBLIC key. */
  cartoApiKey?: string;
};

export type StaticExportOpts = {
  cartoApiKey?: string;
};

export type StaticPublication = {
  kind: StaticExportKind;
  generatedAt: string;
  generator: "spatial-intelligence-static-export";
  basemap?: StaticExportBasemap;
  storymap?: {
    document: unknown;
    board: unknown;
    /** Snapshot of Preview layout tokens (StorymapCanvas), not a second design system. */
    chrome: StorymapStaticChrome;
    theme: {
      bg: string;
      ink: string;
      muted: string;
      accent: string;
      coverPanel: string;
      coverText: string;
      displayFont: string;
      bodyFont: string;
    };
  };
  map?: unknown;
};

function slugFile(title: string, kind: StaticExportKind): string {
  const base = (title || kind)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 48);
  return `${base || kind}-static.zip`;
}

function exportBasemap(opts?: StaticExportOpts): StaticExportBasemap {
  const parsed = normalizeExportCartoKey(opts?.cartoApiKey);
  if (parsed.ok && parsed.key) {
    return { provider: "carto", cartoApiKey: parsed.key };
  }
  return { provider: "openfreemap" };
}

export function buildStorymapStaticPublication(
  document: StorymapDocument,
  board: StorymapPublishedBoard,
  opts?: StaticExportOpts,
): StaticPublication {
  const theme = storymapTheme(document.theme);
  const { publishedBoard: _drop, ...docRest } = document;
  const chrome = buildStorymapStaticChrome(document);
  const overlays = bakeOverlaysForExport(board.overlays, board.maps);
  const bakedBoard: StorymapPublishedBoard = {
    ...board,
    overlays,
    exportViz: bakeStorymapViz(document, { ...board, overlays }),
  };
  return {
    kind: "storymap",
    generatedAt: new Date().toISOString(),
    generator: "spatial-intelligence-static-export",
    basemap: exportBasemap(opts),
    storymap: {
      document: scrubForStaticExport({ ...docRest, publishedBoard: undefined }),
      board: scrubForStaticExport(bakedBoard),
      chrome,
      theme: {
        bg: theme.bg,
        ink: theme.ink,
        muted: theme.muted,
        accent: theme.accent,
        coverPanel: chrome.vars.coverPanel,
        coverText: theme.coverText,
        displayFont: chrome.vars.displayFont,
        bodyFont: chrome.vars.bodyFont,
      },
    },
  };
}

export function buildMapStaticPublication(
  document: PublishedMapDocument,
  opts?: StaticExportOpts,
): StaticPublication {
  const { keepLive: _k, ...rest } = document;
  return {
    kind: "map",
    generatedAt: new Date().toISOString(),
    generator: "spatial-intelligence-static-export",
    basemap: exportBasemap(opts),
    map: scrubForStaticExport({
      ...rest,
      overlays: bakeOverlaysForExport(rest.overlays),
    }),
  };
}

export function staticSiteFiles(
  publication: StaticPublication,
  extraFiles: ZipEntry[] = [],
): ZipEntry[] {
  const title =
    publication.kind === "storymap"
      ? String(
          (publication.storymap?.document as { title?: string } | undefined)
            ?.title || "Storymap",
        )
      : String(
          (publication.map as { title?: string } | undefined)?.title || "Map",
        );
  const pub = scrubForStaticExport(publication);
  return [
    {
      name: "README.md",
      data: staticExportReadme(publication.kind, title, publication.basemap),
    },
    { name: ".gitignore", data: STATIC_EXPORT_GITIGNORE },
    {
      name: "data/publication.json",
      data: JSON.stringify(pub),
    },
    {
      name: "index.html",
      data: staticExportIndexHtml({ title, publication: pub }),
    },
    ...extraFiles,
  ];
}

export function downloadStaticSiteZip(
  publication: StaticPublication,
  extraFiles: ZipEntry[] = [],
) {
  const files = staticSiteFiles(publication, extraFiles);
  const blob = buildZipStore(files);
  const title =
    publication.kind === "storymap"
      ? String(
          (publication.storymap?.document as { title?: string } | undefined)
            ?.title || "storymap",
        )
      : String(
          (publication.map as { title?: string } | undefined)?.title || "map",
        );
  downloadBlob(blob, slugFile(title, publication.kind));
  return { byteLength: blob.size };
}

/** Storymap zip: copy uploads/blob images into `media/` then pack. */
export async function downloadStorymapStaticZip(
  document: StorymapDocument,
  board: StorymapPublishedBoard,
  opts?: StaticExportOpts,
) {
  const { document: withMedia, files: mediaFiles } = await bakeStorymapMedia(
    document,
  );
  const { document: baked, files: csvFiles } = bakeStorymapCsvDownloads(
    withMedia,
    board,
  );
  return downloadStaticSiteZip(
    buildStorymapStaticPublication(baked, board, opts),
    [...mediaFiles, ...csvFiles],
  );
}
