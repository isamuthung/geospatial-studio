/**
 * Platform seed Design skeletons — shared by Home → Templates and New Design picker.
 * Each seed carries a real DesignDocument layout (scrubbed placeholders).
 */

import {
  createAssetEmbedBlock,
  createEmptyDesignDocument,
  createMapEmbedBlock,
  createTextBlock,
  newDesignId,
  type DesignDocument,
  type DesignFormat,
  type DesignPageSizeId,
} from "@/lib/design-document";
import {
  buildPresentationLayoutBlocks,
  newSlideFromLayout,
} from "@/lib/design-presentation-layouts";
import { createEmptyStorymap, newStorymapBlock } from "@/lib/storymap-document";
import { scrubDesignDocumentForTemplate } from "@/lib/design-template-scrub";

export type DesignSeedTemplate = {
  id: string;
  name: string;
  scope: "public" | "private";
  owner: string;
  description: string;
  format: DesignFormat;
  pageSizeId: DesignPageSizeId;
  previewLines: { role: string; text: string }[];
  /** Portable layout skeleton. */
  layout: DesignDocument;
};

function docsBriefReport(): DesignDocument {
  const doc = createEmptyDesignDocument("docs", "letter");
  const inset = doc.view.inset || 72;
  const w = doc.pageWidth - inset * 2;
  doc.blocks = [
    createTextBlock({
      role: "title",
      content: "Brief report",
      frame: { x: inset, y: inset, width: w, height: 48 },
    }),
    createTextBlock({
      role: "paragraph",
      content: "Body text goes here.",
      frame: { x: inset, y: inset + 60, width: w, height: 72 },
    }),
    createTextBlock({
      role: "heading",
      content: "Findings",
      frame: { x: inset, y: inset + 150, width: w, height: 36 },
    }),
    createTextBlock({
      role: "paragraph",
      content: "Body text goes here.",
      frame: { x: inset, y: inset + 196, width: w, height: 88 },
    }),
    {
      ...createMapEmbedBlock("", {
        x: inset,
        y: inset + 300,
        width: w,
        height: 280,
      }),
      placeholder: true,
      placeholderHint: "Click to add map",
    },
  ];
  return scrubDesignDocumentForTemplate(doc);
}

function docsExecutiveBrief(): DesignDocument {
  const doc = createEmptyDesignDocument("docs", "letter");
  const inset = doc.view.inset || 72;
  const w = doc.pageWidth - inset * 2;
  doc.blocks = [
    createTextBlock({
      role: "title",
      content: "Executive brief",
      frame: { x: inset, y: inset, width: w, height: 44 },
    }),
    createTextBlock({
      role: "paragraph",
      content: "Body text goes here.",
      frame: { x: inset, y: inset + 56, width: w, height: 64 },
    }),
    createTextBlock({
      role: "heading",
      content: "Key takeaways",
      frame: { x: inset, y: inset + 140, width: w, height: 32 },
    }),
    createTextBlock({
      role: "paragraph",
      content: "Body text goes here.",
      frame: { x: inset, y: inset + 184, width: w * 0.55, height: 200 },
    }),
    {
      ...createAssetEmbedBlock("stats", "seed-stat", {
        x: inset + w * 0.6,
        y: inset + 184,
        width: w * 0.4,
        height: 120,
      }),
      variableLabel: "Metric",
      variableValue: "—",
      placeholder: true,
      placeholderHint: "Click to add figure",
    },
  ];
  return scrubDesignDocumentForTemplate(doc);
}

function docsMonitoringReport(): DesignDocument {
  const doc = createEmptyDesignDocument("docs", "letter");
  const inset = doc.view.inset || 72;
  const w = doc.pageWidth - inset * 2;
  doc.blocks = [
    createTextBlock({
      role: "title",
      content: "Monitoring report",
      frame: { x: inset, y: inset, width: w, height: 44 },
    }),
    createTextBlock({
      role: "paragraph",
      content: "Body text goes here.",
      frame: { x: inset, y: inset + 56, width: w, height: 56 },
    }),
    createTextBlock({
      role: "heading",
      content: "Observations",
      frame: { x: inset, y: inset + 130, width: w, height: 32 },
    }),
    {
      ...createAssetEmbedBlock("chart", "seed-chart", {
        x: inset,
        y: inset + 180,
        width: w,
        height: 260,
      }),
      title: "Chart",
      placeholder: true,
      placeholderHint: "Click to add chart",
    },
    createTextBlock({
      role: "paragraph",
      content: "Body text goes here.",
      frame: { x: inset, y: inset + 460, width: w, height: 72 },
    }),
  ];
  return scrubDesignDocumentForTemplate(doc);
}

function framePoster(): DesignDocument {
  const doc = createEmptyDesignDocument("frame", "portrait-3-4");
  const w = doc.pageWidth;
  const h = doc.pageHeight;
  const m = 36;
  doc.blocks = [
    createTextBlock({
      role: "title",
      content: "Poster title",
      align: "center",
      frame: { x: m, y: m, width: w - m * 2, height: 56 },
    }),
    {
      ...createMapEmbedBlock("", {
        x: m,
        y: m + 72,
        width: w - m * 2,
        height: h - m * 2 - 140,
      }),
      placeholder: true,
      placeholderHint: "Click to add map",
    },
    createTextBlock({
      role: "caption",
      content: "Caption",
      align: "center",
      frame: { x: m, y: h - m - 40, width: w - m * 2, height: 32 },
    }),
  ];
  return scrubDesignDocumentForTemplate(doc);
}

function slideDeck(): DesignDocument {
  const doc = createEmptyDesignDocument("presentation", "pres-16-9");
  const w = doc.pageWidth;
  const h = doc.pageHeight;
  const title = newSlideFromLayout("title", w, h, "Title");
  const agenda = {
    id: newDesignId("slide"),
    title: "Agenda",
    blocks: buildPresentationLayoutBlocks("title-body", w, h),
  };
  const mapSlide = {
    id: newDesignId("slide"),
    title: "Map",
    blocks: buildPresentationLayoutBlocks("map-text", w, h),
  };
  doc.slides = [title, agenda, mapSlide];
  doc.activeSlideId = title.id;
  doc.blocks = [];
  return scrubDesignDocumentForTemplate(doc);
}

function storymapTour(): DesignDocument {
  const doc = createEmptyDesignDocument("storymap", "storymap-scroll", undefined, {
    projectName: "Neighborhood",
  });
  const sm = createEmptyStorymap("Neighborhood Tour", { theme: "glacier" });
  sm.subtitle = "Subtitle";
  sm.blocks = [
    {
      id: newDesignId("blk"),
      kind: "introduction",
      title: "Neighborhood Tour",
      body: "Introduce the story.",
      width: "full",
      includeInToc: false,
      embedRef: null,
      textStyle: { textAlign: "center" },
    },
    {
      ...newStorymapBlock("text", "Overview"),
      title: "Overview",
      body: "",
    },
    {
      ...newStorymapBlock("text"),
      title: "",
      body: "Body text goes here.",
    },
    {
      ...newStorymapBlock("map", "Map"),
      body: "",
    },
    {
      ...newStorymapBlock("text", "Findings"),
      title: "Findings",
      body: "",
    },
    {
      ...newStorymapBlock("chart", "Chart"),
      body: "",
    },
    {
      id: newDesignId("blk"),
      kind: "credits",
      title: "Credits",
      body: "Data sources and attribution.",
      includeInToc: false,
      embedRef: null,
    },
  ];
  doc.storymap = sm;
  doc.storymapId = sm.slug;
  return scrubDesignDocumentForTemplate(doc);
}

/** Curated public skeletons shipped with the product. */
export const DESIGN_SEED_TEMPLATES: DesignSeedTemplate[] = [
  {
    id: "brief-report",
    name: "Brief Report",
    scope: "public",
    owner: "Geospatial Intelligence",
    description: "Letter page with title, intro, findings, and a map slot",
    format: "docs",
    pageSizeId: "letter",
    previewLines: [
      { role: "heading", text: "Brief report" },
      { role: "paragraph", text: "Opening + findings + map placeholder" },
    ],
    layout: docsBriefReport(),
  },
  {
    id: "executive-brief",
    name: "Executive Brief",
    scope: "public",
    owner: "Geospatial Intelligence",
    description: "One-page executive summary with a figure slot",
    format: "docs",
    pageSizeId: "letter",
    previewLines: [
      { role: "heading", text: "Executive brief" },
      { role: "paragraph", text: "Summary + key takeaways + metric" },
    ],
    layout: docsExecutiveBrief(),
  },
  {
    id: "monitoring-report",
    name: "Monitoring Report",
    scope: "public",
    owner: "Geospatial Intelligence",
    description: "Status monitoring with a chart slot",
    format: "docs",
    pageSizeId: "letter",
    previewLines: [
      { role: "heading", text: "Monitoring report" },
      { role: "paragraph", text: "Period overview + chart placeholder" },
    ],
    layout: docsMonitoringReport(),
  },
  {
    id: "frame-poster",
    name: "Poster Layout",
    scope: "public",
    owner: "Geospatial Intelligence",
    description: "Portrait frame with title band and map area",
    format: "frame",
    pageSizeId: "portrait-3-4",
    previewLines: [
      { role: "heading", text: "Poster title" },
      { role: "paragraph", text: "Map focus with caption" },
    ],
    layout: framePoster(),
  },
  {
    id: "slide-deck",
    name: "Stakeholder Deck",
    scope: "public",
    owner: "Geospatial Intelligence",
    description: "Widescreen presentation: title, agenda, and map slides",
    format: "presentation",
    pageSizeId: "pres-16-9",
    previewLines: [
      { role: "heading", text: "Project update" },
      { role: "paragraph", text: "Title · Agenda · Map" },
    ],
    layout: slideDeck(),
  },
  {
    id: "storymap-tour",
    name: "Neighborhood Tour",
    scope: "public",
    owner: "Geospatial Intelligence",
    description: "Storymap chapters for a neighborhood narrative",
    format: "storymap",
    pageSizeId: "storymap-scroll",
    previewLines: [
      { role: "heading", text: "Welcome" },
      { role: "paragraph", text: "Intro · map · chart · credits" },
    ],
    layout: storymapTour(),
  },
];

export function seedTemplatesForFormat(
  format: DesignFormat,
): DesignSeedTemplate[] {
  return DESIGN_SEED_TEMPLATES.filter((t) => t.format === format);
}

export function getSeedTemplateById(id: string): DesignSeedTemplate | null {
  return DESIGN_SEED_TEMPLATES.find((t) => t.id === id) || null;
}
