/**
 * Static Design Templates — scrub live Design docs into portable placeholders,
 * and instantiate stored layouts into fresh Design tabs.
 */

import {
  createAssetEmbedBlock,
  createMapEmbedBlock,
  newDesignId,
  type DesignAssetEmbedBlock,
  type DesignBlock,
  type DesignDocument,
  type DesignMapChromeBlock,
  type DesignMapEmbedBlock,
  type DesignSlide,
  type DesignTextBlock,
  type DesignTextRole,
} from "@/lib/design-document";
import {
  createEmptyStorymap,
  type StorymapBlock,
  type StorymapDocument,
} from "@/lib/storymap-document";
import { emptyDesignTab } from "@/lib/workspace-board";
import type { WorkspaceTab } from "@/lib/workspace-board";

/** Short structural copy — not dense Lorem Ipsum. */
export const TEMPLATE_TEXT_BY_ROLE: Record<DesignTextRole, string> = {
  title: "Title",
  heading: "Section heading",
  subheading: "Subheading",
  paragraph: "Body text goes here.",
  caption: "Caption",
};

function rolePlaceholderText(role: DesignTextRole | undefined): string {
  return TEMPLATE_TEXT_BY_ROLE[role || "paragraph"] || "Body text goes here.";
}

function scrubTextBlock(block: DesignTextBlock): DesignTextBlock {
  const role = block.role || "paragraph";
  return {
    ...block,
    id: newDesignId("txt"),
    content: rolePlaceholderText(role),
    spans: undefined,
    placeholder: true,
    placeholderHint:
      role === "title" || role === "heading"
        ? "Click to edit title"
        : "Click to edit text",
  };
}

function scrubMapEmbed(block: DesignMapEmbedBlock): DesignMapEmbedBlock {
  return {
    ...createMapEmbedBlock("", { ...block.frame }, block.camera ?? null),
    id: newDesignId("map"),
    frame: { ...block.frame },
    textWrap: block.textWrap,
    caption: block.caption ? "Map caption" : undefined,
    showCaption: block.showCaption,
    captionFontFamily: block.captionFontFamily,
    captionFontSize: block.captionFontSize,
    locked: block.locked,
    showLabels: block.showLabels,
    asBackground: block.asBackground,
    frameBeforeBackground: block.frameBeforeBackground
      ? { ...block.frameBeforeBackground }
      : null,
    sourceProjectId: null,
    embedSnapshot: null,
    placeholder: true,
    placeholderHint: "Click to add map",
  };
}

function scrubAssetEmbed(block: DesignAssetEmbedBlock): DesignAssetEmbedBlock {
  const kind = block.kind === "variable" ? "stats" : block.kind;
  const base = createAssetEmbedBlock(
    kind,
    `tpl-${kind}-${newDesignId("src")}`,
    { ...block.frame },
    {
      title:
        block.title ||
        (kind === "chart"
          ? "Chart"
          : kind === "table"
            ? "Table"
            : kind === "snapshot"
              ? "Image"
              : "Figure"),
      showTitle: block.showTitle,
      chartType: block.chartType,
      showLegend: block.showLegend,
    },
  );
  return {
    ...base,
    id: newDesignId("asset"),
    frame: { ...block.frame },
    textWrap: block.textWrap,
    caption: block.caption
      ? kind === "snapshot"
        ? "Image caption"
        : "Caption"
      : undefined,
    showCaption: block.showCaption,
    captionFontFamily: block.captionFontFamily,
    captionFontSize: block.captionFontSize,
    locked: block.locked,
    sourceProjectId: null,
    embedSnapshot: null,
    uploadFileId: null,
    chartTitle: block.chartTitle ? "Chart title" : undefined,
    showChartTitle: block.showChartTitle,
    seriesColors: block.seriesColors,
    showValueLabels: block.showValueLabels,
    showAxisTitles: block.showAxisTitles,
    xAxisTitle: block.xAxisTitle,
    yAxisTitle: block.yAxisTitle,
    columnsCap: block.columnsCap,
    rowsCap: block.rowsCap,
    showRowNumbers: block.showRowNumbers,
    columnWidths: block.columnWidths,
    headerFontFamily: block.headerFontFamily,
    headerFontSize: block.headerFontSize,
    headerColor: block.headerColor,
    headerBackground: block.headerBackground,
    cellFontFamily: block.cellFontFamily,
    cellFontSize: block.cellFontSize,
    cellColor: block.cellColor,
    cellBackground: block.cellBackground,
    variableLabel: block.variableLabel || (kind === "stats" ? "Metric" : undefined),
    variableValue: kind === "stats" ? "—" : undefined,
    figureMode: kind === "stats" ? "static" : block.figureMode,
    figureDerive: undefined,
    figureOpacity: block.figureOpacity,
    figureFontSize: block.figureFontSize,
    figureFontWeight: block.figureFontWeight,
    figureColor: block.figureColor,
    figureLabelColor: block.figureLabelColor,
    figureAlign: block.figureAlign,
    figureWrap: block.figureWrap,
    placeholder: true,
    placeholderHint:
      kind === "chart"
        ? "Click to add chart"
        : kind === "table"
          ? "Click to add table"
          : kind === "snapshot"
            ? "Click to add image"
            : "Click to add figure",
  };
}

function scrubMapChrome(block: DesignMapChromeBlock): DesignMapChromeBlock {
  return {
    ...block,
    id: newDesignId("chrome"),
    mapBlockId: "",
    placeholder: true,
    placeholderHint: "Map chrome",
  };
}

function scrubDesignBlock(block: DesignBlock): DesignBlock {
  switch (block.type) {
    case "text":
      return scrubTextBlock(block);
    case "map-embed":
      return scrubMapEmbed(block);
    case "asset-embed":
      return scrubAssetEmbed(block);
    case "map-chrome":
      return scrubMapChrome(block);
    case "shape":
      return { ...block, id: newDesignId("shape") };
    case "table-embed":
      return scrubAssetEmbed({
        ...createAssetEmbedBlock("table", "legacy-table", block.frame),
        frame: block.frame,
        type: "asset-embed",
        kind: "table",
        sourceBlockId: "legacy-table",
      });
    case "chart-embed":
      return scrubAssetEmbed({
        ...createAssetEmbedBlock("chart", "legacy-chart", block.frame),
        frame: block.frame,
        type: "asset-embed",
        kind: "chart",
        sourceBlockId: "legacy-chart",
      });
    case "snapshot-embed":
      return scrubAssetEmbed({
        ...createAssetEmbedBlock("snapshot", "legacy-snap", block.frame),
        frame: block.frame,
        type: "asset-embed",
        kind: "snapshot",
        sourceBlockId: "legacy-snap",
      });
    case "analysis-embed":
      return {
        ...block,
        id: newDesignId("analysis"),
        label: block.label || "Analysis",
        placeholder: true,
        placeholderHint: "Analysis",
      };
    case "works-cited":
      return {
        ...block,
        id: newDesignId("wc"),
        pageBreakBefore: true,
      };
  }
}

function scrubStorymapBlock(block: StorymapBlock): StorymapBlock {
  const kind = block.kind;
  const next: StorymapBlock = {
    ...block,
    id: newDesignId("blk"),
    title:
      kind === "introduction"
        ? "Story title"
        : kind === "credits"
          ? "Credits"
          : kind === "text" || kind === "separator"
            ? block.title || ""
            : block.title?.trim()
              ? kindLabelFallback(kind)
              : kindLabelFallback(kind),
    body:
      kind === "separator" || kind === "figure"
        ? ""
        : kind === "introduction"
          ? "Introduce the story."
          : kind === "credits"
            ? "Data sources and attribution."
            : "Body text goes here.",
    embedRef: null,
    media: block.media
      ? {
          ...block.media,
          url: undefined,
          fileId: undefined,
          stockId: undefined,
          caption: block.media.caption ? "Caption" : undefined,
        }
      : null,
    figure: block.figure
      ? { value: "—", label: block.figure.label || "Metric", color: block.figure.color }
      : kind === "figure"
        ? { value: "—", label: "Metric" }
        : null,
    designEmbed: block.designEmbed
      ? (scrubDesignBlock(block.designEmbed) as StorymapBlock["designEmbed"])
      : null,
    slides: block.slides?.map((s) => ({
      ...s,
      id: newDesignId("ss"),
      title: s.title || "Slide",
      body: "Describe this moment.",
      embedRef: null,
    })),
    swipe: block.swipe
      ? {
          ...block.swipe,
          left: null,
          right: null,
        }
      : null,
    immersive: block.immersive ? { ...block.immersive } : null,
    rowId: block.rowId ? newDesignId("row") : null,
    caption: block.caption
      ? { ...block.caption, text: block.caption.text ? "Caption" : "" }
      : null,
  };
  return next;
}

function kindLabelFallback(kind: string): string {
  const map: Record<string, string> = {
    map: "Map",
    chart: "Chart",
    table: "Table",
    image: "Image",
    figure: "Figure",
    text: "Text",
    sidecar: "Sidecar",
    "map-tour": "Map tour",
    timeline: "Timeline",
    swipe: "Swipe",
    separator: "Separator",
  };
  return map[kind] || "Block";
}

function scrubStorymap(doc: StorymapDocument): StorymapDocument {
  return {
    ...doc,
    title: doc.title?.trim() || "Untitled Storymap",
    subtitle: doc.subtitle ? "Subtitle" : "",
    author: "",
    coverDateMode: "today",
    coverDate: null,
    coverShowAuthor: doc.coverShowAuthor !== false,
    coverShowDate: doc.coverShowDate !== false,
    coverShowSubtitle: doc.coverShowSubtitle !== false,
    slug: newDesignId("sm"),
    published: false,
    publishedAt: null,
    publishedBoard: null,
    blocks: (doc.blocks || []).map(scrubStorymapBlock),
    share: {
      visibility: "private",
      allowDuplication: false,
      showInSearch: false,
      requireSiSignIn: false,
    },
  };
}

function scrubSlide(slide: DesignSlide): DesignSlide {
  return {
    ...slide,
    id: newDesignId("slide"),
    title: slide.title || "Slide",
    blocks: (slide.blocks || []).map(scrubDesignBlock),
    isWorkflowTemplate: undefined,
    generatedFromWorkflow: null,
    logo: slide.logo ? { ...slide.logo, uploadFileId: "" } : slide.logo,
    banner: slide.banner
      ? { ...slide.banner, uploadFileId: null }
      : slide.banner,
    backgroundImage: null,
  };
}

/**
 * Convert a live Design document into a portable static template layout.
 * Preserves geometry, fonts, and block types; strips project-bound data.
 */
export function scrubDesignDocumentForTemplate(
  doc: DesignDocument,
): DesignDocument {
  const clone = structuredClone(doc) as DesignDocument;
  const scrubbed: DesignDocument = {
    ...clone,
    blocks: (clone.blocks || []).map(scrubDesignBlock),
    slides: clone.slides?.map(scrubSlide),
    activeSlideId: undefined,
    workflowTemplate: null,
    workflowTemplatePending: undefined,
    templateMeta: clone.templateMeta
      ? { ...clone.templateMeta }
      : undefined,
    storymap: clone.storymap ? scrubStorymap(clone.storymap) : undefined,
    storymapId: clone.storymap ? newDesignId("sm") : null,
    view: {
      ...clone.view,
      pageBackgroundImage: null,
      coverImage: null,
    },
  };
  if (scrubbed.slides?.length) {
    scrubbed.activeSlideId = scrubbed.slides[0]!.id;
    scrubbed.blocks = [];
  }
  if (scrubbed.format === "storymap" && !scrubbed.storymap) {
    scrubbed.storymap = createEmptyStorymap("Untitled Storymap");
    scrubbed.storymapId = scrubbed.storymap.slug;
  }
  return scrubbed;
}

/**
 * Fresh IDs for applying a stored template into a workspace Design tab.
 * Layout should already be scrubbed (or seed layout).
 */
export function instantiateStaticTemplate(
  layout: DesignDocument,
  opts?: { title?: string },
): DesignDocument {
  // Re-scrub to guarantee fresh IDs even if a raw live doc was stored historically.
  const scrubbed = scrubDesignDocumentForTemplate(layout);
  if (opts?.title?.trim() && scrubbed.format === "storymap" && scrubbed.storymap) {
    const title = opts.title.trim();
    scrubbed.storymap = {
      ...scrubbed.storymap,
      title,
      blocks: scrubbed.storymap.blocks.map((b) =>
        b.kind === "introduction" ? { ...b, title } : b,
      ),
    };
  }
  return scrubbed;
}

/** Build a Design workspace tab from a static template layout. */
export function designTabFromStaticTemplate(
  layout: DesignDocument,
  opts?: { title?: string; id?: string },
): WorkspaceTab {
  const design = instantiateStaticTemplate(layout, { title: opts?.title });
  const tab = emptyDesignTab(design.format, {
    id: opts?.id,
    title: opts?.title?.trim() || designFormatFallback(design.format),
    pageSizeId: design.pageSizeId,
    pageWidth: design.pageWidth,
    pageHeight: design.pageHeight,
  });
  return {
    ...tab,
    design,
  };
}

function designFormatFallback(format: DesignDocument["format"]): string {
  switch (format) {
    case "docs":
      return "Docs";
    case "presentation":
      return "Presentation";
    case "storymap":
      return "Storymap";
    default:
      return "Frame";
  }
}
