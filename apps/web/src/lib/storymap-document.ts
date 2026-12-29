import type {
  CitationStyleId,
  CitationUseMode,
  DesignCitation,
  DesignFontId,
  DesignTextBlock,
  DesignTextStyleRun,
} from "@/lib/design-document";
import { createAssetEmbedBlock } from "@/lib/design-document";
import {
  citationCanonicalMap,
  citationCreditsAnchorId,
  citationStyleMeta,
  citationUrlRangeInText,
  formatCitationEntry,
  formatInTextCitation,
  isNumberedCitationStyle,
  sortCitationsForStyle,
  uniqueCitationsForBibliography,
} from "@/lib/design-citations";
import { applyStyleRunPatch } from "@/lib/design-text-runs";
import {
  applyCitationMark,
  citationInsertGlue,
  DOCS_LINK_COLOR,
  normalizeDocsHref,
} from "@/lib/design-docs-links";

/** Storymap document model — continuous webpage narrative (not Frame/Docs canvas). */

export type StorymapThemeId = "glacier" | "ledger" | "canopy" | "harbor";

/** Document-level type, independent of the color theme. */
export type StorymapTypeScale = {
  headingFontId?: DesignFontId;
  headingSize?: number;
  bodyFontId?: DesignFontId;
  bodySize?: number;
};

export const STORYMAP_HEADING_PT = [12, 14, 15, 16, 18, 20, 22, 24, 28] as const;
export const STORYMAP_BODY_PT = [10, 11, 12, 13, 14, 15, 16, 18] as const;
/** Legacy ribbon Paragraph preset — Type → Paragraphs replaces this. */
export const STORYMAP_DEFAULT_BODY_PT = 12;
/** Legacy text-block Heading size when Style → Type has no header size. */
export const STORYMAP_DEFAULT_HEADING_PT = 15;
/** Credits / Notes / References body — smaller than narrative paragraphs. */
export const STORYMAP_CREDITS_BODY_PT = 10;
/** Wrap tightness inside one Credits / Notes entry. */
export const STORYMAP_CREDITS_LINE_HEIGHT = 1.28;
/** Gap between Notes / Sources entries — more than wrap, less than a blank line. */
export const STORYMAP_CREDITS_ENTRY_GAP_EM = 0.85;
/** Cover title when the field has no local size (matches the large display face). */
export const STORYMAP_COVER_TITLE_PT = 36;
/** Cover name / date when those fields have no local size (`text-sm`). */
export const STORYMAP_COVER_META_PT = 11;

export function storymapCoverMetaSizePt(explicit?: number | null): number {
  return explicit != null && Number.isFinite(explicit)
    ? explicit
    : STORYMAP_COVER_META_PT;
}

export type StorymapCoverPanelMargin = {
  top: number;
  right: number;
  bottom: number;
  left: number;
};

/** Cover date: live today, or a calendar-picked day. */
export type StorymapCoverDateMode = "today" | "fixed";

export type StorymapCoverLayout =
  | "full-bleed"
  | "centered"
  | "minimal"
  | "overlay"
  | "transparent"
  | "split-text"
  | "split-media";

export type StorymapShareVisibility = "public" | "unlisted" | "private";

export type StorymapBlockWidth = "narrow" | "medium" | "wide" | "full";

export type StorymapCreditsColumns = 1 | 2 | 3;

export function storymapCreditsColumns(
  doc: Pick<StorymapDocument, "creditsColumns">,
): StorymapCreditsColumns {
  return doc.creditsColumns === 2 || doc.creditsColumns === 3
    ? doc.creditsColumns
    : 1;
}

export type StorymapBlockKind =
  | "introduction"
  | "text"
  | "separator"
  | "map"
  | "chart"
  | "table"
  | "figure"
  | "image"
  | "video"
  | "audio"
  | "embed"
  | "sidecar"
  | "map-tour"
  | "swipe"
  | "timeline"
  | "credits";

/** @deprecated use StorymapBlockKind — kept for normalize */
export type StorymapSectionKind =
  | StorymapBlockKind
  | "cover"
  | "infographic"
  | "grid"
  | "section"
  | "button";

export type StorymapEmbedKind =
  | "map"
  | "table"
  | "chart"
  | "figure"
  | "image"
  | "snapshot";

export type StorymapEmbedRef = {
  kind: StorymapEmbedKind;
  blockId: string;
  /** Cross-project asset origin */
  projectId?: string | null;
  projectName?: string | null;
  /** When true, published view keeps fetching live data; else snapshot at publish */
  keepLive?: boolean;
  /** Frozen payload captured at publish when keepLive is false */
  snapshot?: unknown;
  title?: string | null;
  /** Per-placement layer hide/show (independent of the Contents map card stack). */
  visibleLayerIds?: string[];
  /** Per-placement map view, including remote/shared maps. */
  camera?: { center: [number, number]; zoom: number } | null;
};

/** Unset overlay means every layer on the card is on in this Storymap insertion. */
export function storymapEmbedVisibleLayerIds(
  overlayIds: string[] | null | undefined,
  stackLayerIds: string[],
): string[] {
  return overlayIds ?? stackLayerIds;
}

export type StorymapSlide = {
  id: string;
  title: string;
  body: string;
  /**
   * Map for this slide. Null/undefined = inherit the block-level map
   * (recommended for tour-style pans on one map).
   */
  embedRef?: StorymapEmbedRef | null;
  /**
   * Camera for this slide. When consecutive slides share one map,
   * the viewer eases between these cameras.
   */
  camera?: { center: [number, number]; zoom: number } | null;
};

export type StorymapSwipeConfig = {
  left: StorymapEmbedRef | null;
  right: StorymapEmbedRef | null;
  labelLeft?: string;
  labelRight?: string;
};

/** How narrative sits relative to the map in immersive blocks. */
export type StorymapImmersiveLayout =
  | "dock-left"
  | "dock-right"
  | "float-left"
  | "float-right"
  | "float-center"
  | "stack";

/** How the reader advances through immersive slides. */
export type StorymapImmersiveNav = "dots" | "arrows" | "tabs" | "rail";

export type StorymapImmersiveConfig = {
  layout: StorymapImmersiveLayout;
  nav: StorymapImmersiveNav;
  /** Docked / float panel width */
  panelSize?: "narrow" | "medium" | "wide";
};

export const IMMERSIVE_LAYOUTS: {
  id: StorymapImmersiveLayout;
  label: string;
  hint: string;
}[] = [
  { id: "dock-left", label: "Dock left", hint: "Text panel pinned left of the map" },
  { id: "dock-right", label: "Dock right", hint: "Text panel pinned right of the map" },
  { id: "float-left", label: "Float left", hint: "Card floats over the map" },
  { id: "float-right", label: "Float right", hint: "Card floats over the map" },
  { id: "float-center", label: "Float center", hint: "Card floats centered on the map" },
  { id: "stack", label: "Stack", hint: "Text above, map below" },
];

export const IMMERSIVE_NAVS: {
  id: StorymapImmersiveNav;
  label: string;
  hint: string;
}[] = [
  { id: "dots", label: "Dots", hint: "Numbered pips along the bottom" },
  { id: "arrows", label: "Arrows", hint: "Previous / next only" },
  { id: "tabs", label: "Tabs", hint: "Titled stops across the top" },
  { id: "rail", label: "Rail", hint: "Vertical list of slide titles" },
];

export function defaultImmersiveConfig(
  kind: StorymapBlockKind,
): StorymapImmersiveConfig | null {
  if (kind === "sidecar") {
    return { layout: "dock-left", nav: "dots", panelSize: "medium" };
  }
  if (kind === "map-tour") {
    return { layout: "float-left", nav: "dots", panelSize: "narrow" };
  }
  if (kind === "timeline") {
    return { layout: "stack", nav: "tabs", panelSize: "medium" };
  }
  return null;
}

export function normalizeImmersive(
  raw: unknown,
  kind: StorymapBlockKind,
): StorymapImmersiveConfig | null {
  const fallback = defaultImmersiveConfig(kind);
  if (!fallback) return null;
  const r = (raw || {}) as Partial<StorymapImmersiveConfig>;
  const layout = IMMERSIVE_LAYOUTS.some((l) => l.id === r.layout)
    ? (r.layout as StorymapImmersiveLayout)
    : fallback.layout;
  const nav = IMMERSIVE_NAVS.some((n) => n.id === r.nav)
    ? (r.nav as StorymapImmersiveNav)
    : fallback.nav;
  const panelSize =
    r.panelSize === "narrow" ||
    r.panelSize === "medium" ||
    r.panelSize === "wide"
      ? r.panelSize
      : fallback.panelSize;
  return { layout, nav, panelSize };
}

export type StorymapMediaCrop = {
  /** Left edge as a fraction of the source image (0–1). */
  x: number;
  /** Top edge as a fraction of the source image (0–1). */
  y: number;
  /** Width as a fraction of the source image (0–1). */
  w: number;
  /** Height as a fraction of the source image (0–1). */
  h: number;
  /** Cropped width / height — CSS `aspect-ratio` without measuring. */
  ratio: number;
};

export type StorymapMediaConfig = {
  url?: string;
  fileId?: string;
  caption?: string;
  alt?: string;
  /** upload | url | stock */
  source?: "upload" | "url" | "stock";
  stockId?: string;
  stockLabel?: string;
  stockCreator?: string;
  stockSourceUrl?: string;
  stockLicense?: "cc0" | "pdm";
  stockLicenseUrl?: string;
  stockAttribution?: string;
  /** Visible window of the source image. Omitted = full frame. */
  crop?: StorymapMediaCrop | null;
};

const MEDIA_CROP_MIN = 0.05;

export function storymapMediaCropIsActive(
  crop: StorymapMediaCrop | null | undefined,
): crop is StorymapMediaCrop {
  if (!crop) return false;
  return crop.w < 0.999 || crop.h < 0.999 || crop.x > 0.001 || crop.y > 0.001;
}

export function clampStorymapMediaCrop(
  raw: Partial<StorymapMediaCrop>,
  naturalW: number,
  naturalH: number,
): StorymapMediaCrop {
  const x = Math.min(1 - MEDIA_CROP_MIN, Math.max(0, raw.x ?? 0));
  const y = Math.min(1 - MEDIA_CROP_MIN, Math.max(0, raw.y ?? 0));
  const w = Math.min(1 - x, Math.max(MEDIA_CROP_MIN, raw.w ?? 1));
  const h = Math.min(1 - y, Math.max(MEDIA_CROP_MIN, raw.h ?? 1));
  const ratio =
    naturalW > 0 && naturalH > 0 ? (w * naturalW) / (h * naturalH) : w / h;
  return { x, y, w, h, ratio };
}

/** Inner <img> placement when a crop window is active. */
export function storymapMediaCropImgStyle(crop: StorymapMediaCrop): {
  position: "absolute";
  width: string;
  height: string;
  left: string;
  top: string;
  maxWidth: "none";
} {
  return {
    position: "absolute",
    width: `${100 / crop.w}%`,
    height: `${100 / crop.h}%`,
    left: `${(-crop.x / crop.w) * 100}%`,
    top: `${(-crop.y / crop.h) * 100}%`,
    maxWidth: "none",
  };
}

export type StorymapFigureConfig = {
  value: string;
  label: string;
  color?: string;
};

export type StorymapDividerConfig = {
  color: string;
  style: "solid" | "dashed" | "dotted" | "double";
  thickness: number;
  width: number;
};

/** Docs-compatible text chrome stored on narrative blocks. */
export type StorymapTextStyle = {
  fontFamily?: DesignFontId;
  fontSize?: number;
  fontWeight?: number | string;
  fontStyle?: "normal" | "italic";
  textDecoration?: "none" | "underline";
  textAlign?: "left" | "center" | "right";
  color?: string;
  highlight?: string | null;
  lineHeight?: number;
  listStyle?: "none" | "bullet" | "number" | "check";
  listVariant?: number;
  listChecked?: boolean;
/** Paragraph preset shown in the Text ribbon (Header / Subheader / Paragraph). */
  role?: "heading" | "subheading" | "paragraph";
};

/**
 * Effective body style runs: persisted runs, or a single legacy run synthesized
 * from whole-block `textStyle` (older Storymaps).
 * Align / line-height stay on the block container — never on character spans.
 */
export function storymapEffectiveStyleRuns(
  block: Pick<StorymapBlock, "body" | "textStyle" | "styleRuns">,
): DesignTextStyleRun[] | undefined {
  if (block.styleRuns?.length) {
    return block.styleRuns.map((r) => {
      if (r.textAlign == null && r.lineHeight == null) return r;
      const { textAlign: _a, lineHeight: _l, ...rest } = r;
      return rest;
    });
  }
  const s = block.textStyle;
  const len = (block.body || "").length;
  if (!s || len <= 0) return undefined;
  const has =
    s.fontFamily ||
    s.fontSize != null ||
    s.fontWeight != null ||
    s.fontStyle ||
    s.textDecoration === "underline" ||
    s.color ||
    s.highlight;
  if (!has) return undefined;
  return [
    {
      start: 0,
      end: len,
      fontFamily: s.fontFamily,
      fontSize: s.fontSize,
      fontWeight:
        typeof s.fontWeight === "number"
          ? s.fontWeight
          : s.fontWeight != null
            ? Number(s.fontWeight) || undefined
            : undefined,
      fontStyle: s.fontStyle,
      underline: s.textDecoration === "underline",
      color: s.color,
      highlight: s.highlight,
    },
  ];
}

export type StorymapCaptionConfig = {
  /** Captions are enabled by default for supported media/data blocks. */
  visible: boolean;
  text: string;
  style?: Pick<
    StorymapTextStyle,
    "fontFamily" | "fontSize" | "textAlign"
  > | null;
};

/** One content block in the scrolling story (formerly "section"). */
export type StorymapBlock = {
  id: string;
  kind: StorymapBlockKind;
  title: string;
  /** When false, the block title is hidden on the canvas (default true). */
  titleVisible?: boolean;
  /**
   * When false, the empty paragraph slot is hidden (heading-only text block).
   * Default true — new text blocks show New Heading + New Paragraph...
   */
  bodyVisible?: boolean;
  body: string;
  width?: StorymapBlockWidth;
  embedRef?: StorymapEmbedRef | null;
  media?: StorymapMediaConfig | null;
  figure?: StorymapFigureConfig | null;
  divider?: StorymapDividerConfig | null;
  textStyle?: StorymapTextStyle | null;
  /**
   * Typography for the block title / “Heading” field (text blocks).
   * Defaults to 15pt for new and legacy text blocks via normalize.
   */
  titleStyle?: StorymapTextStyle | null;
  /**
   * Selection-scoped typography on `body` (same model as Docs `styleRuns`).
   * Character styles from the Text ribbon paint here when text is highlighted.
   */
  styleRuns?: DesignTextStyleRun[];
  caption?: StorymapCaptionConfig | null;
  /**
   * Library citation this media/figure use belongs to. Credits lists it, and
   * `citationMark` is the live in-text token (IEEE [n], author–year, …).
   */
  citationId?: string | null;
  /**
   * Credits / Sources row to jump to. Several quote cards from the same work
   * share one reference; this is that row’s citation id (often the first use).
   */
  citationAnchorId?: string | null;
  citationMark?: string | null;
  /** When false, hide the in-text Credits mark beside the caption. Default true. */
  citationMarkVisible?: boolean;
  /**
   * Full Design embed payload — same map-embed / asset-embed model as Frame/Docs/Presentation
   * so Q-adjust, chart colors, and figure inspectors can be reused.
   */
  designEmbed?:
    | import("@/lib/design-document").DesignMapEmbedBlock
    | import("@/lib/design-document").DesignAssetEmbedBlock
    | null;
  slides?: StorymapSlide[];
  swipe?: StorymapSwipeConfig | null;
  /** Layout + navigation for sidecar / map-tour / timeline */
  immersive?: StorymapImmersiveConfig | null;
  /** @deprecated Section TOC removed — kept for normalize only */
  includeInToc?: boolean;
  /**
   * Blocks that share a `rowId` render side-by-side.
   * Immersive / full-bleed kinds always ignore this (solo full-width row).
   */
  rowId?: string | null;
  /**
   * Percent of a stacked row taken by this Media (`image`) or Map block.
   * Ignored unless the block shares a row. Unset = equal columns.
   */
  columnShare?: number | null;
  /**
   * Map insertion width/height ratio (CSS `aspect-ratio`). Null = 16/9.
   * Drag the bottom edge to make the frame taller or shorter.
   */
  frameAspect?: number | null;
};

/** @deprecated alias */
export type StorymapSection = StorymapBlock;

export type StorymapDocument = {
  version: 2;
  title: string;
  subtitle: string;
  author: string;
  /**
   * `today` shows the current calendar day in the editor and draft Preview.
   * Publish and static zip freeze that day into `fixed` + `coverDate` on the
   * artifact so public copies do not change as days pass.
   * `fixed` uses `coverDate` (YYYY-MM-DD) from the calendar picker.
   */
  coverDateMode?: StorymapCoverDateMode;
  /** Calendar day when `coverDateMode` is `fixed`. */
  coverDate?: string | null;
  /** Cover byline. Default on; empty name still hides on the face. */
  coverShowAuthor?: boolean;
  /** Cover date line (Today or a fixed calendar day). Default on. */
  coverShowDate?: boolean;
  /** Cover subtitle under the title. Default on. */
  coverShowSubtitle?: boolean;
  /**
   * Size the cover title to fill leftover height in the default title card.
   * Default on. A ribbon size change turns this off.
   */
  coverTitleAutoSize?: boolean;
  /** Typography for the cover name (author) line. */
  coverAuthorStyle?: StorymapTextStyle | null;
  /** Typography for the cover date line. */
  coverDateStyle?: StorymapTextStyle | null;
  coverLayout: StorymapCoverLayout;
  theme: StorymapThemeId;
  /**
   * Header / paragraph type for the whole Storymap. Distinct from `theme`
   * (colors). When set, Style → Type rewrites every text block at once.
   */
  typeScale?: StorymapTypeScale | null;
  /**
   * Optional hex override for the introduction title panel over cover media.
   * When null/empty, uses the selected theme's `coverPanel`.
   */
  coverPanelColor?: string | null;
  /** Title-panel fill opacity 0–100. Null uses the canvas default (82). */
  coverPanelOpacity?: number | null;
  /** Outer margin (px) around the introduction title panel. Null = 0. */
  coverPanelMargin?: StorymapCoverPanelMargin | null;
  showNavigation: boolean;
  showCredits: boolean;
  /** Credits / Notes / References body columns. Default 1. */
  creditsColumns?: StorymapCreditsColumns;
  /**
   * Library citation ids used in this Storymap. Credits is rebuilt
   * alphabetically from these when the author Inserts a cite.
   */
  creditCitationIds?: string[];
  /** @deprecated Section TOC removed — kept for normalize only */
  showToc: boolean;
  blocks: StorymapBlock[];
  share: {
    visibility: StorymapShareVisibility;
    allowDuplication: boolean;
    showInSearch: boolean;
    /** Unlisted: require SI login to view (default false — link works anonymously) */
    requireSiSignIn: boolean;
  };
  slug: string;
  published: boolean;
  publishedAt?: string | null;
  devicePreview: "mobile" | "tablet" | "desktop";
  /**
   * Frozen board embeds captured at publish (maps, charts, tables + overlay geojson).
   * Hosted `/s/{slug}` renders from this bundle so viewers do not need the project workspace.
   */
  publishedBoard?: StorymapPublishedBoard | null;
};

/** Frozen board payload persisted with a published Storymap. */
export type StorymapPublishedBoard = {
  capturedAt: string;
  maps: import("@/lib/workspace-board").MapBlock[];
  assets: import("@/lib/workspace-board").PlaceholderBlock[];
  /** Layer overlays (geojson + style) keyed for DesignMapEmbedPreview */
  overlays: {
    id: string;
    data: import("@/lib/layer-filter").FeatureCollection;
    color?: string;
    visible?: boolean;
    projectLayerId?: string;
    mapBlockId?: string;
    style?: import("@/lib/symbology-schema").LayerStyleSpec;
    kind?: "layer" | "markers" | "raster" | "vector" | "image";
    rasterTiles?: string[];
    imageServiceUrl?: string;
    /** Tile URL for a layer too large to embed. The zip and the live map use it as a vector source. */
    vectorTiles?: string[];
    vectorMinZoom?: number;
    vectorMaxZoom?: number;
    vectorGeometry?: "point" | "line" | "polygon" | "mixed";
    title?: string;
    /** Baked MapLibre paint for static export. */
    paint?: {
      fill?: Record<string, unknown>;
      line?: Record<string, unknown>;
      circle?: Record<string, unknown>;
    };
    legend?: {
      kind: "list" | "bivariate";
      title: string;
      layerTitle: string;
      items?: { color: string; label: string }[];
      fieldX?: string;
      fieldY?: string;
      classesX?: number;
      classesY?: number;
      colors?: string[];
    } | null;
    fieldKeys?: string[];
    /** Inspect card copied with the layer overlay. */
    cardTemplate?: import("@/lib/feature-card-template").CardTemplate | null;
  }[];
  geojsonByLayer: Record<
    string,
    import("@/lib/layer-filter").FeatureCollection | undefined
  >;
  previewAssetRows: Record<string, Record<string, unknown>[]>;
  /** Sheet column order for CSV File chips, keyed by projectLayerId / table id. */
  csvColumnsByLayer?: Record<string, string[]>;
  /** Chart SVG / table HTML snapshots for the static zip viewer. */
  exportViz?: Record<
    string,
    {
      kind: "chart" | "table";
      html: string;
      title?: string;
      showTitle?: boolean;
    }
  >;
  studyArea?: Record<string, unknown> | null;
  showMapLabels?: boolean;
  hideOutsideStudyArea?: boolean;
};

export const DEFAULT_COVER_PANEL_OPACITY = 82;

export const STORYMAP_THEMES: {
  id: StorymapThemeId;
  label: string;
  swatch: string;
  bg: string;
  ink: string;
  muted: string;
  accent: string;
  /** Solid color for the introduction title panel over cover media. */
  coverPanel: string;
  /** Primary type on cover photo / dark panel. */
  coverText: string;
  /** Subtitle / author on cover photo / dark panel. */
  coverMuted: string;
  /** Full-bleed photo scrim tint (mixed with black in the canvas). */
  coverScrim: string;
  /** Heading / title type — Design font id (ribbon + new text blocks). */
  displayFontId: DesignFontId;
  /** Body / narrative type — Design font id (ribbon + new text blocks). */
  bodyFontId: DesignFontId;
  displayFont: string;
  bodyFont: string;
}[] = [
  {
    // Cool cartographic — Georgia titles, Inter body.
    id: "glacier",
    label: "Glacier",
    swatch: "#1b4f72",
    bg: "#f3f5f7",
    ink: "#15202b",
    muted: "#5b6b7c",
    accent: "#1b4f72",
    coverPanel: "#123a54",
    coverText: "#f5f7fa",
    coverMuted: "rgba(245, 247, 250, 0.9)",
    coverScrim: "#0c2436",
    displayFontId: "serif",
    bodyFontId: "sans",
    displayFont: 'Georgia, "Times New Roman", serif',
    bodyFont: 'var(--font-inter), "Inter", "Segoe UI", system-ui, sans-serif',
  },
  {
    // Editorial report — Palatino titles, Verdana body.
    id: "ledger",
    label: "Ledger",
    swatch: "#292524",
    bg: "#f7f5f1",
    ink: "#1c1917",
    muted: "#78716c",
    accent: "#44403c",
    coverPanel: "#1c1917",
    coverText: "#fafaf9",
    coverMuted: "rgba(250, 250, 249, 0.9)",
    coverScrim: "#0c0a09",
    displayFontId: "editorial",
    bodyFontId: "humanist",
    displayFont: '"Iowan Old Style", "Palatino Linotype", Palatino, serif',
    bodyFont: '"Verdana", "Trebuchet MS", sans-serif',
  },
  {
    // Terrain / environment — Montserrat titles, Book Antiqua body.
    id: "canopy",
    label: "Canopy",
    swatch: "#2f5d3a",
    bg: "#f4f6f2",
    ink: "#1a2e20",
    muted: "#5d6f60",
    accent: "#2f5d3a",
    coverPanel: "#1e3d28",
    coverText: "#f5f8f4",
    coverMuted: "rgba(245, 248, 244, 0.9)",
    coverScrim: "#122418",
    displayFontId: "display",
    bodyFontId: "classic",
    displayFont: 'var(--font-montserrat), "Avenir Next", "Montserrat", "Segoe UI", sans-serif',
    bodyFont: '"Book Antiqua", Palatino, serif',
  },
  {
    // Civic / maritime — Times titles, Montserrat body.
    id: "harbor",
    label: "Harbor",
    swatch: "#1e3a5f",
    bg: "#f2f4f7",
    ink: "#152033",
    muted: "#5a6a7c",
    accent: "#2c4a6e",
    coverPanel: "#16324f",
    coverText: "#f4f7fb",
    coverMuted: "rgba(244, 247, 251, 0.9)",
    coverScrim: "#0d1c2e",
    displayFontId: "times",
    bodyFontId: "display",
    displayFont: '"Times New Roman", Times, serif',
    bodyFont: 'var(--font-montserrat), "Avenir Next", "Montserrat", "Segoe UI", sans-serif',
  },
];

/** Themes shown in Style / New Design — Harbor remains a legacy id. */
export const STORYMAP_THEME_PICKER = STORYMAP_THEMES.filter(
  (t) => t.id !== "harbor",
);

export const COVER_LAYOUTS: { id: StorymapCoverLayout; label: string }[] = [
  { id: "full-bleed", label: "Full Bleed" },
  { id: "centered", label: "Centered" },
  { id: "minimal", label: "Minimal" },
  { id: "overlay", label: "Overlay" },
];

export type StorymapAddKind = StorymapBlockKind | "csv-download";

export type StorymapAddItem = {
  kind: StorymapAddKind;
  label: string;
  hint?: string;
};

export type StorymapAddGroup = {
  label: string;
  items: StorymapAddItem[];
};

export const STORYMAP_ADD_CATALOG: StorymapAddGroup[] = [
  {
    label: "Foundation",
    items: [
      { kind: "text", label: "Text" },
      {
        kind: "image",
        label: "Media",
        hint: "Cited media or upload your own",
      },
      { kind: "video", label: "Video" },
      {
        kind: "csv-download",
        label: "CSV File",
        hint: "Download chip in the text — links a project sheet",
      },
      {
        kind: "credits",
        label: "Credits",
        hint: "Footer attribution — one per storymap",
      },
    ],
  },
  {
    label: "Visualization",
    items: [
      { kind: "map", label: "Map" },
      { kind: "chart", label: "Chart" },
      { kind: "table", label: "Table" },
      {
        kind: "figure",
        label: "Figure",
        hint: "Highlight a value from data or typed",
      },
    ],
  },
  {
    label: "Immersive",
    items: [
      { kind: "swipe", label: "Swipe" },
      { kind: "timeline", label: "Timeline", hint: "Steps with map views" },
      {
        kind: "sidecar",
        label: "Sidecar",
        hint: "Shared map pans, or swap maps per slide",
      },
      { kind: "map-tour", label: "Map Tour", hint: "Guided stops on one map or many" },
    ],
  },
];

export function isStorymapCatalogKind(kind: string): kind is StorymapBlockKind {
  return STORYMAP_ADD_CATALOG.some((g) =>
    g.items.some(
      (item) => item.kind === kind && item.kind !== "csv-download",
    ),
  );
}

const LEGACY_THEME: Record<string, StorymapThemeId> = {
  summit: "glacier",
  obsidian: "ledger",
  ridgeline: "canopy",
  mesa: "canopy",
  tidal: "glacier",
  slate: "ledger",
  glacier: "glacier",
  ledger: "ledger",
  canopy: "canopy",
  harbor: "harbor",
  // Retired picker themes → nearest of Glacier / Ledger / Canopy / Harbor
  coast: "glacier",
  quartz: "ledger",
  sage: "canopy",
  navy: "harbor",
};

const LEGACY_COVER: Record<string, StorymapCoverLayout> = {
  "full-top": "full-bleed",
  "full-bleed": "full-bleed",
  centered: "centered",
  minimal: "minimal",
  overlay: "overlay",
  transparent: "transparent",
  "split-text": "split-text",
  "split-media": "split-media",
};

function nid(prefix: string) {
  return `${prefix}-${Math.random().toString(36).slice(2, 10)}`;
}

export function storymapTheme(id: StorymapThemeId) {
  return STORYMAP_THEMES.find((t) => t.id === id) || STORYMAP_THEMES[0]!;
}

const THEME_DISPLAY_FONT_IDS = new Set(
  STORYMAP_THEMES.map((t) => t.displayFontId),
);
const THEME_BODY_FONT_IDS = new Set(STORYMAP_THEMES.map((t) => t.bodyFontId));

function isThemeDefaultFont(
  id: DesignFontId | undefined,
  pool: Set<DesignFontId>,
): boolean {
  // Arial is the old ribbon fallback when theme stacks resolved to Segoe/system-ui.
  return !id || pool.has(id) || id === "arial";
}

/** Apply a theme (colors). Type Scale fonts stay if the author set them. */
export function applyStorymapTheme(
  doc: StorymapDocument,
  themeId: StorymapThemeId,
): Partial<StorymapDocument> {
  const th = storymapTheme(themeId);
  const keepType = Boolean(doc.typeScale);
  return {
    theme: themeId,
    coverPanelColor: null,
    blocks: keepType
      ? doc.blocks
      : doc.blocks.map((block) => {
          if (block.kind !== "text") return block;
          const titleFamily = block.titleStyle?.fontFamily;
          const bodyFamily = block.textStyle?.fontFamily;
          return {
            ...block,
            titleStyle: {
              ...(block.titleStyle || {}),
              fontFamily: isThemeDefaultFont(titleFamily, THEME_DISPLAY_FONT_IDS)
                ? th.displayFontId
                : titleFamily,
            },
            textStyle: {
              ...(block.textStyle || {}),
              fontFamily: isThemeDefaultFont(bodyFamily, THEME_BODY_FONT_IDS)
                ? th.bodyFontId
                : bodyFamily,
            },
          };
        }),
  };
}

const DESIGN_FONT_IDS: DesignFontId[] = [
  "arial",
  "times",
  "sans",
  "serif",
  "editorial",
  "classic",
  "mono",
  "display",
  "humanist",
];

function parseFontId(raw: unknown): DesignFontId | undefined {
  return DESIGN_FONT_IDS.includes(raw as DesignFontId)
    ? (raw as DesignFontId)
    : undefined;
}

function clampTypePt(raw: unknown, fallback: number): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(48, Math.max(8, Math.round(n)));
}

export function normalizeStorymapTypeScale(
  raw: unknown,
): StorymapTypeScale | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const headingFontId = parseFontId(o.headingFontId);
  const bodyFontId = parseFontId(o.bodyFontId);
  const headingSize =
    o.headingSize != null
      ? clampTypePt(o.headingSize, STORYMAP_DEFAULT_HEADING_PT)
      : undefined;
  const bodySize =
    o.bodySize != null
      ? clampTypePt(o.bodySize, STORYMAP_DEFAULT_BODY_PT)
      : undefined;
  if (!headingFontId && !bodyFontId && headingSize == null && bodySize == null) {
    return null;
  }
  return {
    ...(headingFontId ? { headingFontId } : null),
    ...(bodyFontId ? { bodyFontId } : null),
    ...(headingSize != null ? { headingSize } : null),
    ...(bodySize != null ? { bodySize } : null),
  };
}

/** Theme fonts/sizes, with Style → Type overrides on top. */
export function resolvedStorymapType(
  doc: Pick<StorymapDocument, "theme" | "typeScale"> & {
    blocks?: StorymapBlock[];
  },
): Required<StorymapTypeScale> {
  const th = storymapTheme(doc.theme);
  const t = doc.typeScale || {};
  const sample = doc.blocks?.find((b) => b.kind === "text");
  return {
    headingFontId:
      t.headingFontId || sample?.titleStyle?.fontFamily || th.displayFontId,
    headingSize: t.headingSize ?? STORYMAP_DEFAULT_HEADING_PT,
    bodyFontId: t.bodyFontId || sample?.textStyle?.fontFamily || th.bodyFontId,
    bodySize: t.bodySize ?? STORYMAP_DEFAULT_BODY_PT,
  };
}

/**
 * Style → Type paragraph size is SSOT. Missing sizes and the old 12pt
 * Paragraph preset inherit Type; other sizes (emphasis) stay local.
 */
export function storymapBodySizePt(
  explicit: number | undefined,
  typeBodySize: number,
): number {
  if (explicit == null) return typeBodySize;
  if (
    explicit === STORYMAP_DEFAULT_BODY_PT &&
    typeBodySize !== STORYMAP_DEFAULT_BODY_PT
  ) {
    return typeBodySize;
  }
  return explicit;
}

/**
 * Credits / References stay smaller than Style → Type Paragraphs.
 * Missing size, leftover 12pt, and sizes that were stamped from Type
 * all become 10pt; a true per-block override (11, 13, …) is kept.
 */
export function storymapCreditsBodySizePt(
  explicit: number | undefined,
  typeBodySize: number,
): number {
  if (explicit == null) return STORYMAP_CREDITS_BODY_PT;
  if (explicit === STORYMAP_DEFAULT_BODY_PT) return STORYMAP_CREDITS_BODY_PT;
  if (explicit === typeBodySize) return STORYMAP_CREDITS_BODY_PT;
  return explicit;
}

/**
 * Style → Type Headers size is SSOT for every block Heading field.
 * Leftover per-block stamps (old 15pt default, ribbon +/−, 17pt, …) follow Type.
 */
export function storymapHeadingSizePt(
  _explicit: number | undefined,
  typeHeadingSize: number,
): number {
  return typeHeadingSize;
}

export function storymapSubheadingSizePt(
  headingSize: number,
  bodySize: number,
): number {
  return Math.max(bodySize, headingSize - 1);
}

/** Ribbon Header / Subheader / Paragraph sizes for one body paragraph. */
export function storymapInlineRolePreset(
  role: "heading" | "subheading" | "paragraph",
  headingSize: number,
  bodySize: number,
): { fontSize: number; fontWeight: number; lineHeight: number } {
  if (role === "heading") {
    return { fontSize: headingSize, fontWeight: 600, lineHeight: 1.25 };
  }
  if (role === "subheading") {
    return {
      fontSize: storymapSubheadingSizePt(headingSize, bodySize),
      fontWeight: 600,
      lineHeight: 1.3,
    };
  }
  return { fontSize: bodySize, fontWeight: 400, lineHeight: 1.5 };
}

/** Body styleRuns with Type paragraph size filled in for paint / the ribbon. */
export function storymapAlignedStyleRuns(
  block: Pick<StorymapBlock, "body" | "textStyle" | "styleRuns">,
  typeBodySize: number,
  typeHeadingSize: number = STORYMAP_DEFAULT_HEADING_PT,
): DesignTextStyleRun[] | undefined {
  const runs = storymapEffectiveStyleRuns(block);
  if (!runs?.length) return runs;
  return runs.map((r) => {
    const citeUnit =
      r.citationRole === "quote" ||
      r.citationRole === "paraphrase" ||
      r.citationRole === "mark" ||
      r.citationRole === "entry";
    const inlineRole = r.role;
    let fontSize: number | undefined;
    if (citeUnit) fontSize = undefined;
    else if (inlineRole === "heading") fontSize = r.fontSize ?? typeHeadingSize;
    else if (inlineRole === "subheading") {
      fontSize =
        r.fontSize ?? storymapSubheadingSizePt(typeHeadingSize, typeBodySize);
    } else fontSize = storymapBodySizePt(r.fontSize, typeBodySize);
    return {
      ...r,
      fontSize,
      ...(r.citationRole === "quote" || r.citationRole === "paraphrase"
        ? { fontStyle: "normal" as const }
        : null),
    };
  });
}

const STORYMAP_BODY_TYPE_KINDS: StorymapBlockKind[] = [
  "text",
  "introduction",
];

/** Stamp Type sizes onto leftover 12pt / missing body (and heading) styles. */
export function alignStorymapBlocksToType(
  doc: StorymapDocument,
): StorymapDocument {
  const scale = resolvedStorymapType(doc);
  return {
    ...doc,
    blocks: doc.blocks.map((block) => {
      const healBody = STORYMAP_BODY_TYPE_KINDS.includes(block.kind);
      const textStyle =
        block.kind === "credits"
          ? {
              ...(block.textStyle || {}),
              fontSize: storymapCreditsBodySizePt(
                block.textStyle?.fontSize,
                scale.bodySize,
              ),
            }
          : healBody || block.textStyle?.fontSize != null
            ? {
                ...(block.textStyle || {}),
                fontSize: storymapBodySizePt(
                  block.textStyle?.fontSize,
                  scale.bodySize,
                ),
              }
            : block.textStyle;
      const styleRuns = block.styleRuns?.length
        ? block.styleRuns.map((r) => {
            if (
              r.citationRole === "quote" ||
              r.citationRole === "paraphrase" ||
              r.citationRole === "mark" ||
              r.citationRole === "entry"
            ) {
              const next: DesignTextStyleRun = {
                ...r,
                fontStyle:
                  r.citationRole === "quote" || r.citationRole === "paraphrase"
                    ? "normal"
                    : r.fontStyle,
              };
              delete next.fontSize;
              delete next.fontFamily;
              if (r.citationRole === "mark") delete next.color;
              return next;
            }
            return {
              ...r,
              fontSize: storymapBodySizePt(r.fontSize, scale.bodySize),
            };
          })
        : block.styleRuns;
      const titleStyle =
        block.kind === "text"
          ? {
              ...(block.titleStyle || {}),
              fontSize: scale.headingSize,
            }
          : block.titleStyle;
      return { ...block, textStyle, styleRuns, titleStyle };
    }),
  };
}

function restyleTextBlockBody(
  block: StorymapBlock,
  scale: Required<StorymapTypeScale>,
  patch: StorymapTypeScale,
): StorymapBlock {
  const body = block.body || "";
  const prior = storymapEffectiveStyleRuns(block);
  const runs =
    prior?.length
      ? prior
      : body.length
        ? [{ start: 0, end: body.length }]
        : undefined;
  return {
    ...block,
    textStyle: {
      ...(block.textStyle || {}),
      ...(patch.bodyFontId !== undefined
        ? { fontFamily: scale.bodyFontId }
        : null),
      ...(patch.bodySize !== undefined ? { fontSize: scale.bodySize } : null),
    },
    styleRuns: runs?.map((r) => ({
      ...r,
      ...(patch.bodyFontId !== undefined
        ? { fontFamily: scale.bodyFontId }
        : null),
      ...(patch.bodySize !== undefined ? { fontSize: scale.bodySize } : null),
    })),
  };
}

/** Apply header / paragraph type to every Storymap text surface at once. */
export function applyStorymapTypeScale(
  doc: StorymapDocument,
  patch: StorymapTypeScale,
): Partial<StorymapDocument> {
  const typeScale: StorymapTypeScale = {
    ...(doc.typeScale || {}),
    ...patch,
  };
  const scale = resolvedStorymapType({ ...doc, typeScale });
  const heading =
    patch.headingFontId !== undefined || patch.headingSize !== undefined;
  const body = patch.bodyFontId !== undefined || patch.bodySize !== undefined;
  return {
    typeScale,
    blocks: doc.blocks.map((block) => {
      let next = block;
      const cover = block.kind === "introduction";
      if (heading) {
        next = {
          ...next,
          titleStyle: {
            ...(next.titleStyle || {}),
            ...(patch.headingFontId !== undefined
              ? { fontFamily: scale.headingFontId }
              : null),
            ...(patch.headingSize !== undefined && !cover
              ? { fontSize: scale.headingSize }
              : null),
          },
        };
      }
      if (body) {
        if (cover) {
          next = {
            ...next,
            textStyle: {
              ...(next.textStyle || {}),
              ...(patch.bodyFontId !== undefined
                ? { fontFamily: scale.bodyFontId }
                : null),
              ...(patch.bodySize !== undefined
                ? { fontSize: scale.bodySize }
                : null),
            },
          };
        } else if (block.kind === "credits") {
          next = {
            ...next,
            textStyle: {
              ...(next.textStyle || {}),
              ...(patch.bodyFontId !== undefined
                ? { fontFamily: scale.bodyFontId }
                : null),
              fontSize: storymapCreditsBodySizePt(
                next.textStyle?.fontSize,
                scale.bodySize,
              ),
            },
          };
        } else {
          next = restyleTextBlockBody(next, scale, patch);
        }
      }
      return next;
    }),
  };
}

function normalizeCoverMetaStyle(raw: unknown): StorymapTextStyle | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as StorymapTextStyle;
  const next: StorymapTextStyle = {};
  const font = parseFontId(o.fontFamily);
  if (font) next.fontFamily = font;
  if (typeof o.fontSize === "number" && Number.isFinite(o.fontSize)) {
    next.fontSize = o.fontSize;
  }
  if (typeof o.fontWeight === "number" && Number.isFinite(o.fontWeight)) {
    next.fontWeight = o.fontWeight;
  } else if (typeof o.fontWeight === "string" && o.fontWeight) {
    next.fontWeight = o.fontWeight;
  }
  if (o.fontStyle === "italic" || o.fontStyle === "normal") {
    next.fontStyle = o.fontStyle;
  }
  if (o.textDecoration === "underline" || o.textDecoration === "none") {
    next.textDecoration = o.textDecoration;
  }
  if (o.color) next.color = o.color;
  return Object.keys(next).length ? next : null;
}

/** Normalize a user color picker value to #rrggbb, or null if invalid. */
export function normalizeHexColor(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const s = raw.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(s)) return s.toLowerCase();
  if (/^#[0-9a-fA-F]{3}$/.test(s)) {
    const h = s.slice(1);
    return `#${h[0]}${h[0]}${h[1]}${h[1]}${h[2]}${h[2]}`.toLowerCase();
  }
  return null;
}

/** Effective introduction panel fill — custom override or theme default. */
export function storymapCoverPanelColor(doc: {
  theme: StorymapThemeId;
  coverPanelColor?: string | null;
}): string {
  return (
    normalizeHexColor(doc.coverPanelColor) ||
    storymapTheme(doc.theme).coverPanel
  );
}

/** Introduction title-panel opacity 0–100. */
export function storymapCoverPanelOpacity(
  doc: { coverPanelOpacity?: number | null },
  fallback = DEFAULT_COVER_PANEL_OPACITY,
): number {
  const n = doc.coverPanelOpacity;
  if (typeof n === "number" && Number.isFinite(n)) {
    return Math.min(100, Math.max(0, n));
  }
  return fallback;
}

const ZERO_COVER_MARGIN: StorymapCoverPanelMargin = {
  top: 0,
  right: 0,
  bottom: 0,
  left: 0,
};

/** Symmetric inset from origin (0). Kept so older docs still normalize. */
export const STORYMAP_COVER_MARGIN_MAX = {
  height: 120,
  width: 180,
} as const;

/** Extra top/bottom gap around the introduction title card. */
export const STORYMAP_COVER_PANEL_INSET_Y_PX = 28;

/** Title card never shrinks narrower than this (avoids overflow). */
export const STORYMAP_COVER_PANEL_MIN_WIDTH_PX = 256;

export function storymapCoverPanelBoxCss(
  align: "left" | "center" | "right" | string | undefined,
): {
  width: string;
  minWidth: string;
  maxWidth: string;
  marginTop: number;
  marginBottom: number;
  marginLeft: string;
  marginRight: string;
} {
  const side =
    align === "left"
      ? { marginLeft: "0", marginRight: "auto" }
      : align === "right"
        ? { marginLeft: "auto", marginRight: "0" }
        : { marginLeft: "auto", marginRight: "auto" };
  return {
    width: "min(100%, 48rem)",
    minWidth: `min(100%, ${STORYMAP_COVER_PANEL_MIN_WIDTH_PX}px)`,
    maxWidth: "48rem",
    marginTop: STORYMAP_COVER_PANEL_INSET_Y_PX,
    marginBottom: STORYMAP_COVER_PANEL_INSET_Y_PX,
    ...side,
  };
}

const COVER_DATE_ISO = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isoDateLocal(d = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function parseCoverDateIso(iso: string): Date | null {
  const m = COVER_DATE_ISO.exec(iso.trim());
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Number.isNaN(d.getTime()) ? null : d;
}

export function formatStorymapCoverDate(iso: string): string {
  const d = parseCoverDateIso(iso);
  if (!d) return "";
  return d.toLocaleDateString("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
  });
}

export function storymapCoverDateLabel(
  doc: {
    coverDateMode?: StorymapCoverDateMode | null;
    coverDate?: string | null;
  },
  now = new Date(),
): string {
  if (doc.coverDateMode === "fixed") {
    const iso = typeof doc.coverDate === "string" ? doc.coverDate : "";
    return formatStorymapCoverDate(iso) || formatStorymapCoverDate(isoDateLocal(now));
  }
  return formatStorymapCoverDate(isoDateLocal(now));
}

/**
 * Bake cover "Today" into a fixed calendar day for publish / static zip.
 * Does not change how the live editor document behaves — call this only when
 * building the hosted or exported artifact.
 */
export function freezeStorymapCoverDateForArtifact(
  doc: StorymapDocument,
  now = new Date(),
): StorymapDocument {
  if (doc.coverDateMode === "fixed") {
    const iso =
      typeof doc.coverDate === "string" && parseCoverDateIso(doc.coverDate)
        ? doc.coverDate.trim()
        : isoDateLocal(now);
    return { ...doc, coverDateMode: "fixed", coverDate: iso };
  }
  return {
    ...doc,
    coverDateMode: "fixed",
    coverDate: isoDateLocal(now),
  };
}

export function storymapCoverShowAuthor(doc: {
  coverShowAuthor?: boolean | null;
}): boolean {
  return doc.coverShowAuthor !== false;
}

export function storymapCoverShowDate(doc: {
  coverShowDate?: boolean | null;
}): boolean {
  return doc.coverShowDate !== false;
}

export function storymapCoverShowSubtitle(doc: {
  coverShowSubtitle?: boolean | null;
}): boolean {
  return doc.coverShowSubtitle !== false;
}

export function storymapCoverTitleAutoSize(doc: {
  coverTitleAutoSize?: boolean | null;
}): boolean {
  return doc.coverTitleAutoSize !== false;
}

function normalizeCoverDateMode(raw: unknown): StorymapCoverDateMode {
  return raw === "fixed" ? "fixed" : "today";
}

function normalizeCoverDate(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  return parseCoverDateIso(raw) ? raw.trim() : null;
}

function clampCoverMarginPx(raw: unknown, max: number): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) return 0;
  return Math.min(max, Math.max(0, Math.round(n)));
}

export function normalizeCoverPanelMargin(
  raw: unknown,
): StorymapCoverPanelMargin | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  return {
    top: clampCoverMarginPx(o.top, STORYMAP_COVER_MARGIN_MAX.height),
    right: clampCoverMarginPx(o.right, STORYMAP_COVER_MARGIN_MAX.width),
    bottom: clampCoverMarginPx(o.bottom, STORYMAP_COVER_MARGIN_MAX.height),
    left: clampCoverMarginPx(o.left, STORYMAP_COVER_MARGIN_MAX.width),
  };
}

export function storymapCoverPanelMargin(doc: {
  coverPanelMargin?: StorymapCoverPanelMargin | null;
}): StorymapCoverPanelMargin {
  return doc.coverPanelMargin || ZERO_COVER_MARGIN;
}

export function defaultStorymapTitle(_projectName?: string | null): string {
  return "Untitled Storymap";
}

export function createEmptyStorymap(
  title = "Untitled Storymap",
  opts?: { theme?: StorymapThemeId },
): StorymapDocument {
  const slug = nid("sm");
  const themeId =
    opts?.theme && STORYMAP_THEMES.some((t) => t.id === opts.theme)
      ? opts.theme
      : "glacier";
  return {
    version: 2,
    title,
    subtitle: "",
    author: "",
    coverDateMode: "today",
    coverDate: null,
    coverShowAuthor: true,
    coverShowDate: true,
    coverShowSubtitle: true,
    coverTitleAutoSize: true,
    coverLayout: "full-bleed",
    theme: themeId,
    coverPanelColor: null,
    coverPanelOpacity: null,
    coverPanelMargin: null,
    showNavigation: true,
    showCredits: true,
    showToc: false,
    slug,
    published: false,
    publishedAt: null,
    devicePreview: "desktop",
    share: {
      visibility: "private",
      allowDuplication: false,
      showInSearch: false,
      requireSiSignIn: false,
    },
    blocks: [
      {
        id: nid("blk"),
        kind: "introduction",
        title,
        body: "Visualize the story behind the map.",
        width: "full",
        includeInToc: false,
        embedRef: null,
        textStyle: { textAlign: "center" },
      },
      {
        id: nid("blk"),
        kind: "credits",
        title: "Credits",
        body: "Data sources and attribution.",
        includeInToc: false,
        embedRef: null,
        textStyle: { fontSize: STORYMAP_CREDITS_BODY_PT },
      },
    ],
  };
}

function orderStorymapCredits(
  doc: StorymapDocument,
  picked: DesignCitation[],
  style: CitationStyleId,
): DesignCitation[] {
  if (!isNumberedCitationStyle(style)) {
    return sortCitationsForStyle(picked, style);
  }
  const byId = new Map(picked.map((c) => [c.id, c]));
  const ordered: DesignCitation[] = [];
  const seen = new Set<string>();
  for (const id of storymapInTextCitationIds(doc)) {
    const c = byId.get(id);
    if (!c || seen.has(id)) continue;
    seen.add(id);
    ordered.push(c);
  }
  const rest = picked
    .filter((c) => !seen.has(c.id))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  return [...ordered, ...rest];
}

function bibliographyEntryStyleRuns(
  start: number,
  text: string,
  citationId: string,
  url: string | null | undefined,
): DesignTextStyleRun[] {
  const end = start + text.length;
  const href = normalizeDocsHref(url || "") || undefined;
  const range = href ? citationUrlRangeInText(text, url) : null;
  const base: Pick<DesignTextStyleRun, "citationId" | "citationRole"> = {
    citationId,
    citationRole: "entry",
  };
  if (!href || !range) {
    return [{ start, end, ...base }];
  }
  const us = start + range.start;
  const ue = start + range.end;
  const runs: DesignTextStyleRun[] = [];
  if (us > start) runs.push({ start, end: us, ...base });
  runs.push({
    start: us,
    end: ue,
    ...base,
    href,
    underline: true,
    color: DOCS_LINK_COLOR,
  });
  if (ue < end) runs.push({ start: ue, end, ...base });
  return runs;
}

/** Drop blank lines between Credits / Notes entries (legacy `\n\n` joins). */
export function compactStorymapCreditsBlankLines(
  body: string,
  runs?: DesignTextStyleRun[],
): { body: string; styleRuns: DesignTextStyleRun[] | undefined } {
  if (!body.includes("\n\n")) return { body, styleRuns: runs };
  let out = "";
  const map: number[] = new Array(body.length + 1);
  let prevNl = false;
  for (let i = 0; i < body.length; i++) {
    map[i] = out.length;
    const ch = body[i]!;
    if (ch === "\n") {
      if (prevNl) continue;
      prevNl = true;
    } else {
      prevNl = false;
    }
    out += ch;
  }
  map[body.length] = out.length;
  const styleRuns = runs
    ?.map((r) => {
      const start =
        map[Math.min(Math.max(0, r.start), body.length)] ?? out.length;
      const end = map[Math.min(Math.max(0, r.end), body.length)] ?? out.length;
      return { ...r, start, end };
    })
    .filter((r) => r.end > r.start);
  return { body: out, styleRuns };
}

/** Rebuild Storymap Credits from used library ids. */
export function rebuildStorymapCredits(
  doc: StorymapDocument,
  library: DesignCitation[],
  style: CitationStyleId,
  extraId?: string,
): StorymapDocument {
  const ids = [
    ...new Set(
      [...(doc.creditCitationIds || []), extraId].filter(
        (id): id is string => Boolean(id),
      ),
    ),
  ];
  const picked = library.filter((c) => ids.includes(c.id));
  const sorted = uniqueCitationsForBibliography(
    library,
    orderStorymapCredits(doc, picked, style).map((c) => c.id),
  );
  const orderedIds = sorted.map((c) => c.id);
  let body = "";
  const styleRuns: DesignTextStyleRun[] = [];
  sorted.forEach((c, i) => {
    if (i > 0) body += "\n";
    const start = body.length;
    const text = formatCitationEntry(c, style, i + 1);
    body += text;
    styleRuns.push(
      ...bibliographyEntryStyleRuns(start, text, c.id, c.url),
    );
  });
  const title = citationStyleMeta(style).worksCitedTitle;
  let blocks = doc.blocks;
  const creditsPatch = {
    title,
    body: body || "Data sources and attribution.",
    styleRuns: body ? styleRuns : undefined,
  };
  if (!blocks.some((b) => b.kind === "credits")) {
    blocks = [
      ...blocks,
      {
        id: nid("blk"),
        kind: "credits" as const,
        includeInToc: false,
        embedRef: null,
        ...creditsPatch,
      },
    ];
  } else {
    blocks = blocks.map((b) =>
      b.kind === "credits" ? { ...b, ...creditsPatch } : b,
    );
  }
  return {
    ...doc,
    creditCitationIds: orderedIds,
    showCredits: true,
    blocks,
  };
}

export function storymapCiteAnchorId(citationId: string): string {
  return `sm-cite-${citationId}`;
}

export function storymapCiteHref(citationId: string): string {
  return `#${storymapCiteAnchorId(citationId)}`;
}

function storymapAsDesignText(block: StorymapBlock): DesignTextBlock {
  return {
    id: block.id,
    type: "text",
    role: "paragraph",
    content: block.body || "",
    frame: { x: 0, y: 0, width: 0, height: 0 },
    styleRuns: block.styleRuns,
  };
}

function storymapSentenceEnd(body: string, from: number): number {
  const n = body.length;
  let i = Math.max(0, Math.min(from, n));
  for (; i < n; i++) {
    const ch = body[i]!;
    if (ch === "\n") return i;
    if (ch === "." || ch === "!" || ch === "?") return i;
  }
  return n;
}

function storymapSentenceStart(body: string, from: number): number {
  let i = Math.max(0, Math.min(from, body.length));
  while (i > 0) {
    const ch = body[i - 1]!;
    if (ch === "\n") return i;
    if (ch === "." || ch === "!" || ch === "?") return i;
    i--;
  }
  return 0;
}

/** Expand a caret/selection to the enclosing sentence(s). */
export function storymapSentenceRange(
  body: string,
  start: number,
  end: number,
): { start: number; end: number } {
  const n = body.length;
  const from = Math.max(0, Math.min(start, end, n));
  const to = Math.max(from, Math.min(Math.max(start, end), n));
  const probe = to > from ? to - 1 : from;
  let a = storymapSentenceStart(body, from);
  let b = storymapSentenceEnd(body, probe);
  while (a < n && /\s/.test(body[a]!)) a += 1;
  if (b < n && /[.!?]/.test(body[b]!)) b += 1;
  return { start: a, end: Math.max(a, b) };
}

/** True when the range already has a quote, paraphrase, or in-text mark. */
export function storymapRangeHasCitedPassage(
  block: StorymapBlock,
  start: number,
  end: number,
): boolean {
  return (block.styleRuns || []).some(
    (r) =>
      Boolean(r.citationId) &&
      r.citationRole !== "entry" &&
      r.end > start &&
      r.start < end,
  );
}

function isStorymapCiteMarkRun(run: DesignTextStyleRun): boolean {
  return (
    Boolean(run.citationId) &&
    run.citationRole !== "quote" &&
    run.citationRole !== "paraphrase" &&
    run.citationRole !== "entry"
  );
}

/**
 * Connect / highlighted Cite: the exact highlight, spaces trimmed only.
 * Do not snap to nearby parentheses or strip wrapping parens — custom
 * in-text stays as typed.
 */
export function storymapConnectMarkRange(
  body: string,
  start: number,
  end: number,
): { start: number; end: number } {
  const n = body.length;
  let a = Math.max(0, Math.min(start, end, n));
  let b = Math.max(0, Math.min(Math.max(start, end), n));
  while (a < b && /\s/.test(body[a]!)) a += 1;
  while (b > a && /\s/.test(body[b - 1]!)) b -= 1;
  return { start: a, end: b };
}

export function storymapCitationMarkIdAtRange(
  block: StorymapBlock,
  start: number,
  end: number,
): string | null {
  const hit = (block.styleRuns || []).find(
    (r) => isStorymapCiteMarkRun(r) && r.end > start && r.start < end,
  );
  return hit?.citationId || null;
}

function tagStorymapCiteMark(
  block: StorymapBlock,
  start: number,
  end: number,
  citationId: string,
  href: string,
  underline: boolean,
  preserve = false,
): StorymapBlock {
  if (end <= start) return block;
  const tagged = applyStyleRunPatch(storymapAsDesignText(block), start, end, {
    citationId,
    citationRole: "mark",
    citationPreserve: preserve || undefined,
    fontStyle: "normal",
    fontFamily: undefined,
    fontSize: undefined,
    href,
    underline,
    color: undefined,
  });
  return {
    ...block,
    styleRuns: (tagged.styleRuns || []).map((r) => {
      if (r.citationRole !== "mark" || r.end <= start || r.start >= end) {
        return r;
      }
      const next = { ...r };
      delete next.color;
      if (preserve) next.citationPreserve = true;
      return next;
    }),
  };
}

/**
 * Passage that belongs with an in-text mark: the mark itself (typed
 * parenthetical), else a quote/paraphrase run, else the sentence before.
 */
export function storymapCitedPassageRange(
  block: StorymapBlock,
  citationId: string,
  near: number,
): { start: number; end: number } {
  const body = block.body || "";
  const marks = (block.styleRuns || []).filter(
    (r) => r.citationId === citationId && isStorymapCiteMarkRun(r),
  );
  if (marks.length) {
    const covering = marks.filter((r) => r.start <= near && near <= r.end);
    const hit =
      covering[0] ||
      [...marks].sort(
        (a, b) => Math.abs(a.start - near) - Math.abs(b.start - near),
      )[0]!;
    return { start: hit.start, end: hit.end };
  }
  const passages = (block.styleRuns || []).filter(
    (r) =>
      r.citationId === citationId &&
      (r.citationRole === "quote" || r.citationRole === "paraphrase"),
  );
  if (passages.length) {
    const before = passages
      .filter((r) => r.end <= near + 2)
      .sort((x, y) => y.end - x.end);
    const hit =
      before[0] ||
      [...passages].sort(
        (x, y) => Math.abs(x.start - near) - Math.abs(y.start - near),
      )[0]!;
    return { start: hit.start, end: hit.end };
  }
  const probe = Math.max(0, near > 0 ? near - 1 : near);
  return storymapSentenceRange(body, probe, probe);
}

export type StorymapCitationUseLocation = {
  blockId: string;
  start?: number;
  end?: number;
};

/** First narrative or media use of a library id (Credits rows are skipped). */
export function storymapFirstUseLocation(
  doc: StorymapDocument,
  citationId: string,
): StorymapCitationUseLocation | null {
  for (const block of doc.blocks) {
    if (block.kind === "credits") continue;
    if (block.citationId === citationId) {
      return { blockId: block.id };
    }
    if (block.kind !== "text" && block.kind !== "introduction") continue;
    const mark = (block.styleRuns || []).find(
      (r) => r.citationId === citationId && isStorymapCiteMarkRun(r),
    );
    if (mark) {
      return { blockId: block.id, start: mark.start, end: mark.end };
    }
    const passage = (block.styleRuns || []).find(
      (r) =>
        r.citationId === citationId &&
        (r.citationRole === "quote" || r.citationRole === "paraphrase"),
    );
    if (passage) {
      return {
        blockId: block.id,
        start: passage.start,
        end: passage.end,
      };
    }
  }
  return null;
}

/**
 * Insert the in-text mark immediately after the caret or highlight.
 * Do not skip trailing punctuation — that stays with the rest of the sentence.
 */
export function storymapCiteInsertPoint(
  body: string,
  caret: number,
  selectionEnd?: number,
): { at: number; spacer: string; trail: string } {
  const n = body.length;
  const from = Math.max(0, Math.min(caret, n));
  const to =
    selectionEnd != null
      ? Math.max(0, Math.min(Math.max(from, selectionEnd), n))
      : from;
  const at = to;
  const prev = at > 0 ? body[at - 1]! : "";
  const nextCh = at < n ? body[at]! : "";
  return { at, ...citationInsertGlue(prev, nextCh) };
}

export function storymapInTextCitationIds(doc: StorymapDocument): string[] {
  const ids: string[] = [];
  const seen = new Set<string>();
  for (const block of doc.blocks) {
    if (block.citationId && !seen.has(block.citationId)) {
      seen.add(block.citationId);
      ids.push(block.citationId);
    }
    if (block.kind !== "text" && block.kind !== "introduction") continue;
    for (const r of block.styleRuns || []) {
      if (!r.citationId || r.citationRole === "quote") continue;
      if (seen.has(r.citationId)) continue;
      seen.add(r.citationId);
      ids.push(r.citationId);
    }
  }
  return ids;
}

function tagStorymapQuote(
  block: StorymapBlock,
  start: number,
  end: number,
  citationId: string,
): StorymapBlock {
  if (end <= start) return block;
  const tagged = applyStyleRunPatch(storymapAsDesignText(block), start, end, {
    citationId,
    citationRole: "quote",
    fontStyle: "normal",
    fontFamily: undefined,
    fontSize: undefined,
    href: null,
    underline: false,
    color: undefined,
  });
  return { ...block, styleRuns: tagged.styleRuns };
}

/**
 * Insert a library use: Cite (generated mark at the caret), Quote
 * (excerpt + mark), or Connect / highlighted Cite (tag the exact
 * highlight as the Credits jump — no insert, no extra parentheses,
 * no rewrite to the generated in-text).
 */
export function insertStorymapCitationInBlock(
  block: StorymapBlock,
  citation: DesignCitation,
  style: CitationStyleId,
  index1Based: number,
  opts: {
    caret: number;
    selectionEnd?: number;
    asQuote?: boolean;
    mode?: CitationUseMode;
    /** Credits row to jump to when several quotes share one source. */
    anchorId?: string;
  },
): {
  block: StorymapBlock;
  alreadyCited: boolean;
  insertedQuote: boolean;
  caretAfter: number;
  markRange?: { start: number; end: number };
  connectFailed?: boolean;
} {
  const mode: CitationUseMode =
    opts.mode ?? (opts.asQuote === false ? "cite" : "quote");
  const citeText = formatInTextCitation(citation, style, index1Based);
  const href = storymapCiteHref(opts.anchorId || citation.id);
  const excerpt = (citation.quote || "").trim();
  const wantQuote = mode === "quote";
  let insertedQuote = false;
  let { at, spacer, trail } = storymapCiteInsertPoint(
    block.body || "",
    opts.caret,
    opts.selectionEnd,
  );

  const selStart = Math.min(opts.caret, opts.selectionEnd ?? opts.caret);
  const selEnd = Math.max(opts.caret, opts.selectionEnd ?? opts.caret);
  const bindHighlight =
    (mode === "paraphrase" || mode === "cite") && selEnd > selStart;

  if (bindHighlight) {
    const range = storymapConnectMarkRange(
      block.body || "",
      selStart,
      selEnd,
    );
    if (range.end > range.start) {
      if (storymapRangeHasCitedPassage(block, range.start, range.end)) {
        return {
          block,
          alreadyCited: true,
          insertedQuote: false,
          caretAfter: range.end,
          markRange: range,
        };
      }
      block = tagStorymapCiteMark(
        block,
        range.start,
        range.end,
        citation.id,
        href,
        style !== "footnote",
        true,
      );
      return {
        block,
        alreadyCited: false,
        insertedQuote: false,
        caretAfter: range.end,
        markRange: range,
      };
    }
  }

  if (mode === "paraphrase") {
    return {
      block,
      alreadyCited: false,
      insertedQuote: false,
      caretAfter: selEnd,
      connectFailed: true,
    };
  }

  if (wantQuote && excerpt) {
    const wrapped = `“${excerpt}”`;
    const chunk = `${spacer}${wrapped}`;
    const quoteStart = at + spacer.length;
    const body = (block.body || "").slice(0, at) + chunk + (block.body || "").slice(at);
    const delta = chunk.length;
    const runs = (block.styleRuns || []).map((r) =>
      r.start >= at
        ? { ...r, start: r.start + delta, end: r.end + delta }
        : r.end > at
          ? { ...r, end: r.end + delta }
          : r,
    );
    block = { ...block, body, styleRuns: runs };
    block = tagStorymapQuote(
      block,
      quoteStart,
      quoteStart + wrapped.length,
      citation.id,
    );
    at += chunk.length;
    {
      const nextCh = (block.body || "")[at] || "";
      const glue = citationInsertGlue("”", nextCh);
      spacer = glue.spacer;
      trail = glue.trail;
    }
    insertedQuote = true;
  }

  if (style === "footnote") {
    spacer = "";
  }

  if (
    (block.styleRuns || []).some(
      (r) =>
        isStorymapCiteMarkRun(r) &&
        r.citationId === citation.id &&
        r.start >= at &&
        r.start <= at + 2,
    )
  ) {
    return {
      block,
      alreadyCited: true,
      insertedQuote,
      caretAfter: at,
    };
  }

  if (spacer) {
    const body = block.body || "";
    const nextBody = body.slice(0, at) + spacer + body.slice(at);
    const delta = spacer.length;
    const runs = (block.styleRuns || []).map((r) =>
      r.start >= at
        ? { ...r, start: r.start + delta, end: r.end + delta }
        : r.end > at
          ? { ...r, end: r.end + delta }
          : r,
    );
    block = { ...block, body: nextBody, styleRuns: runs };
    at += spacer.length;
  }

  const marked = applyCitationMark(
    storymapAsDesignText(block),
    at,
    at,
    citeText,
    citation.id,
    href,
    { underline: style !== "footnote" },
  );
  block = {
    ...block,
    body: marked.content || "",
    styleRuns: marked.styleRuns,
  };
  let caretAfter = at + citeText.length;
  if (trail) {
    const afterMark = at + citeText.length;
    const nextBody =
      (block.body || "").slice(0, afterMark) +
      trail +
      (block.body || "").slice(afterMark);
    const delta = trail.length;
    const runs = (block.styleRuns || []).map((r) =>
      r.start >= afterMark
        ? { ...r, start: r.start + delta, end: r.end + delta }
        : r.end > afterMark
          ? { ...r, end: r.end + delta }
          : r,
    );
    block = { ...block, body: nextBody, styleRuns: runs };
    caretAfter += delta;
  }
  block = {
    ...block,
    styleRuns: (block.styleRuns || []).map((r) => {
      if (r.citationRole !== "quote" && r.citationRole !== "paraphrase") {
        return r;
      }
      const next = { ...r, underline: false, fontStyle: "normal" as const };
      delete next.href;
      delete next.color;
      return next;
    }),
  };
  return {
    block,
    alreadyCited: false,
    insertedQuote,
    caretAfter,
  };
}

/** Unlink a connected in-text mark; keep the typed characters. */
export function disconnectStorymapCitationMark(
  block: StorymapBlock,
  start: number,
  end: number,
  citationId?: string,
): { block: StorymapBlock; citationId: string | null } {
  const targetId =
    citationId || storymapCitationMarkIdAtRange(block, start, end);
  if (!targetId) return { block, citationId: null };
  const hit = (block.styleRuns || []).find(
    (r) =>
      isStorymapCiteMarkRun(r) &&
      r.citationId === targetId &&
      r.end > start &&
      r.start < end,
  );
  if (!hit) return { block, citationId: null };
  const runs = (block.styleRuns || []).map((r) => {
    if (
      !isStorymapCiteMarkRun(r) ||
      r.citationId !== targetId ||
      r.end <= hit.start ||
      r.start >= hit.end
    ) {
      return r;
    }
    const next = { ...r, underline: false };
    delete next.citationId;
    delete next.citationRole;
    delete next.citationPreserve;
    delete next.href;
    return next;
  });
  return { block: { ...block, styleRuns: runs }, citationId: targetId };
}

/** True when this card or another quote from the same work is still in the body. */
export function storymapCitationStillUsed(
  doc: StorymapDocument,
  library: DesignCitation[],
  citationId: string,
): boolean {
  const groupOf = citationCanonicalMap(library);
  const group = groupOf.get(citationId) || citationId;
  return storymapInTextCitationIds(doc).some(
    (id) => id === citationId || (groupOf.get(id) || id) === group,
  );
}

/** Remove Credits rows whose last in-text mark was deleted. */
export function dropStorymapCreditIds(
  doc: StorymapDocument,
  library: DesignCitation[],
  style: CitationStyleId,
  _dropIds: string[],
): StorymapDocument {
  const still = new Set(storymapInTextCitationIds(doc));
  const groupOf = citationCanonicalMap(library);
  const stillGroups = new Set(
    [...still].map((id) => groupOf.get(id) || id),
  );
  const nextIds = (doc.creditCitationIds || []).filter((id) => {
    if (still.has(id)) return true;
    return stillGroups.has(groupOf.get(id) || id);
  });
  if (nextIds.length === (doc.creditCitationIds || []).length) {
    const prev = doc.creditCitationIds || [];
    if (nextIds.every((id, i) => id === prev[i])) return doc;
  }
  return rebuildStorymapCredits(
    { ...doc, creditCitationIds: nextIds },
    library,
    style,
  );
}

export function storymapCitationIndex(
  ids: string[],
  library: DesignCitation[],
  citationId: string,
): number {
  const groupOf = citationCanonicalMap(library);
  const target = groupOf.get(citationId) || citationId;
  for (let i = 0; i < ids.length; i++) {
    const id = ids[i]!;
    if (id === citationId) return i + 1;
    if ((groupOf.get(id) || id) === target) return i + 1;
  }
  return ids.length + 1;
}

function healStorymapCiteRun(
  run: DesignTextStyleRun,
  style: CitationStyleId,
): DesignTextStyleRun {
  if (run.citationRole === "quote" || run.citationRole === "paraphrase") {
    const next: DesignTextStyleRun = {
      ...run,
      fontStyle: "normal",
      underline: false,
    };
    delete next.fontSize;
    delete next.fontFamily;
    delete next.color;
    return next;
  }
  if (run.citationRole === "entry") return run;
  if (run.citationId) {
    const next: DesignTextStyleRun = {
      ...run,
      fontStyle: "normal",
      citationRole: "mark",
      underline: style !== "footnote",
    };
    delete next.fontSize;
    delete next.fontFamily;
    delete next.color;
    return next;
  }
  return run;
}

/**
 * Refresh generated in-text citation tokens (IEEE [n], APA author-year,
 * footnotes) after Credits is rebuilt or the citation style changes.
 * Connect / custom in-text (`citationPreserve`) is left as typed; only
 * the Credits jump href is updated.
 */
export function rewriteStorymapCitationRuns(
  doc: StorymapDocument,
  library: DesignCitation[],
  style: CitationStyleId,
): StorymapDocument {
  const ids = doc.creditCitationIds || [];
  const byId = new Map(library.map((c) => [c.id, c]));
  const blocks = doc.blocks.map((block) => {
    let next = block;
    if (next.citationId) {
      const cited = byId.get(next.citationId);
      if (cited) {
        const n = storymapCitationIndex(ids, library, cited.id);
        const anchor = citationCreditsAnchorId(ids, library, cited.id);
        next = {
          ...next,
          citationMark: formatInTextCitation(cited, style, n),
          citationAnchorId: anchor,
        };
      }
    }
    if (next.kind === "credits") return next;
    if (next.kind !== "text" && next.kind !== "introduction") return next;
    const citeRuns = (next.styleRuns || []).filter(
      (r) =>
        r.citationId &&
        r.citationRole !== "quote" &&
        r.citationRole !== "paraphrase" &&
        r.citationRole !== "entry",
    );
    if (!citeRuns.length) {
      const healed = (next.styleRuns || []).map((r) =>
        healStorymapCiteRun(r, style),
      );
      return { ...next, styleRuns: healed };
    }
    let body = next.body || "";
    let runs = [...(next.styleRuns || [])];
    const ordered = [...citeRuns].sort((a, b) => b.start - a.start);
    for (const r of ordered) {
      const c = byId.get(r.citationId || "");
      if (!c) continue;
      const n = storymapCitationIndex(ids, library, c.id);
      const nextText = formatInTextCitation(c, style, n);
      const href = storymapCiteHref(
        citationCreditsAnchorId(ids, library, c.id),
      );
      if (r.citationPreserve) {
        if (r.href !== href) {
          runs = runs.map((run) =>
            run.start === r.start &&
            run.end === r.end &&
            run.citationId === r.citationId
              ? { ...run, href, citationPreserve: true }
              : run,
          );
        }
        continue;
      }
      if (body.slice(r.start, r.end) === nextText && r.href === href) {
        continue;
      }
      const delta = nextText.length - (r.end - r.start);
      body = body.slice(0, r.start) + nextText + body.slice(r.end);
      runs = runs.map((run) => {
        if (run.end <= r.start) return run;
        if (run.start >= r.end) {
          return { ...run, start: run.start + delta, end: run.end + delta };
        }
        if (run.start === r.start && run.end === r.end) {
          return {
            ...run,
            end: r.start + nextText.length,
            href,
            citationId: c.id,
            citationRole: "mark",
            underline: style !== "footnote",
            fontStyle: "normal",
            fontSize: undefined,
            fontFamily: undefined,
          };
        }
        return run;
      });
    }
    return {
      ...next,
      body,
      styleRuns: runs.map((r) => healStorymapCiteRun(r, style)),
    };
  });
  return { ...doc, blocks };
}

/** True when Credits still lists duplicate works or mark jumps miss the unique row. */
export function storymapCreditsNeedRebuild(
  doc: StorymapDocument,
  library: DesignCitation[],
): boolean {
  const ids = doc.creditCitationIds || [];
  const uniqueIds = uniqueCitationsForBibliography(library, ids).map(
    (c) => c.id,
  );
  if (
    uniqueIds.length !== ids.length ||
    uniqueIds.some((id, i) => id !== ids[i])
  ) {
    return true;
  }
  for (const block of doc.blocks) {
    if (block.citationId) {
      const want = citationCreditsAnchorId(ids, library, block.citationId);
      if ((block.citationAnchorId || block.citationId) !== want) return true;
    }
    if (block.kind === "credits") continue;
    for (const r of block.styleRuns || []) {
      if (
        !r.citationId ||
        r.citationRole === "quote" ||
        r.citationRole === "paraphrase" ||
        r.citationRole === "entry"
      ) {
        continue;
      }
      const want = storymapCiteHref(
        citationCreditsAnchorId(ids, library, r.citationId),
      );
      if (r.href !== want) return true;
    }
  }
  return false;
}

/** Rebuild Credits + rewrite every in-text mark for a Style change. */
export function applyCitationStyleToStorymap(
  doc: StorymapDocument | null | undefined,
  style: CitationStyleId,
  library: DesignCitation[],
): StorymapDocument | null | undefined {
  if (!doc) return doc;
  return rewriteStorymapCitationRuns(
    rebuildStorymapCredits(doc, library, style),
    library,
    style,
  );
}

function migrateKind(kind: string): StorymapBlockKind {
  if (kind === "cover") return "introduction";
  if (kind === "infographic") return "figure";
  // Legacy Section / grid → Text (optional title becomes the heading).
  if (kind === "grid" || kind === "section") return "text";
  // Legacy Button removed — callers drop these in normalizeStorymap.
  if (kind === "button") return "text";
  const known: StorymapBlockKind[] = [
    "introduction",
    "text",
    "separator",
    "map",
    "chart",
    "table",
    "figure",
    "image",
    "video",
    "audio",
    "embed",
    "sidecar",
    "map-tour",
    "swipe",
    "timeline",
    "credits",
  ];
  return (known.includes(kind as StorymapBlockKind)
    ? kind
    : "text") as StorymapBlockKind;
}

function normalizeBlock(raw: unknown): StorymapBlock {
  const s = (raw || {}) as Partial<StorymapBlock> & {
    kind?: string;
    slides?: StorymapSlide[];
  };
  const kind = migrateKind(String(s.kind || "text"));
  const slides =
    kind === "sidecar" || kind === "map-tour" || kind === "timeline"
      ? Array.isArray(s.slides) && s.slides.length
        ? s.slides
        : [{ id: nid("ss"), title: "Slide 1", body: "", embedRef: null }]
      : s.slides;
  const rawDivider = (s as { divider?: Partial<StorymapDividerConfig> | null })
    .divider;
  const dividerStyle =
    rawDivider?.style === "dashed" ||
    rawDivider?.style === "dotted" ||
    rawDivider?.style === "double"
      ? rawDivider.style
      : "solid";
  const divider: StorymapDividerConfig | null =
    kind === "separator"
      ? {
          color:
            typeof rawDivider?.color === "string"
              ? rawDivider.color
              : "#d4d4d8",
          style: dividerStyle,
          thickness: Math.min(
            6,
            Math.max(1, Number(rawDivider?.thickness) || 1),
          ),
          width: Math.min(100, Math.max(20, Number(rawDivider?.width) || 100)),
        }
      : null;
  const supportsCaption =
    kind === "map" ||
    kind === "chart" ||
    kind === "table" ||
    kind === "image";
  const rawCaption = (
    s as { caption?: Partial<StorymapCaptionConfig> | null }
  ).caption;
  const legacyCaption =
    kind === "image" && s.body === "New content"
      ? ""
      : typeof s.body === "string"
        ? s.body
        : "";
  const caption: StorymapCaptionConfig | null = supportsCaption
    ? {
        visible: rawCaption?.visible ?? true,
        text:
          typeof rawCaption?.text === "string"
            ? rawCaption.text
            : typeof s.media?.caption === "string"
              ? s.media.caption
              : legacyCaption,
        style: rawCaption?.style ?? null,
      }
    : null;
  let body = typeof s.body === "string" ? s.body : "";
  let styleRuns: DesignTextStyleRun[] | undefined = Array.isArray(
    (s as { styleRuns?: unknown }).styleRuns,
  )
    ? ((s as { styleRuns: DesignTextStyleRun[] }).styleRuns || []).filter(
        (r) =>
          typeof r?.start === "number" &&
          typeof r?.end === "number" &&
          r.end > r.start,
      )
    : undefined;
  if (kind === "credits") {
    const compact = compactStorymapCreditsBlankLines(body, styleRuns);
    body = compact.body;
    styleRuns = compact.styleRuns;
  }
  return {
    id: s.id || nid("blk"),
    kind,
    title: typeof s.title === "string" ? s.title : kind,
    titleVisible: (s as { titleVisible?: boolean }).titleVisible !== false,
    bodyVisible: (s as { bodyVisible?: boolean }).bodyVisible !== false,
    body,
    embedRef: s.embedRef ?? null,
    media: s.media ?? null,
    figure: s.figure ?? null,
    divider,
    textStyle: s.textStyle ?? null,
    titleStyle:
      (s as { titleStyle?: StorymapTextStyle | null }).titleStyle ??
      (kind === "text"
        ? {
            fontSize: STORYMAP_DEFAULT_HEADING_PT,
            fontWeight: 600,
            role: "heading" as const,
          }
        : null),
    styleRuns,
    caption,
    citationId:
      typeof (s as { citationId?: unknown }).citationId === "string"
        ? (s as { citationId: string }).citationId
        : null,
    citationAnchorId:
      typeof (s as { citationAnchorId?: unknown }).citationAnchorId ===
      "string"
        ? (s as { citationAnchorId: string }).citationAnchorId
        : null,
    citationMark:
      typeof (s as { citationMark?: unknown }).citationMark === "string"
        ? (s as { citationMark: string }).citationMark
        : null,
    citationMarkVisible:
      (s as { citationMarkVisible?: boolean }).citationMarkVisible !== false,
    designEmbed: (s as { designEmbed?: StorymapBlock["designEmbed"] })
      .designEmbed ?? null,
    slides,
    swipe:
      kind === "swipe"
        ? s.swipe || { left: null, right: null, labelLeft: "Before", labelRight: "After" }
        : s.swipe ?? null,
    immersive: normalizeImmersive(
      (s as { immersive?: unknown }).immersive,
      kind,
    ),
    includeInToc: false,
    rowId: isStorymapFullBleedKind(kind)
      ? null
      : ((s as { rowId?: string | null }).rowId ?? null),
    columnShare:
      (kind === "image" || kind === "map") &&
      typeof (s as { columnShare?: unknown }).columnShare === "number" &&
      Number.isFinite((s as { columnShare: number }).columnShare)
        ? clampStorymapMediaColumnShare(
            (s as { columnShare: number }).columnShare,
          )
        : null,
    frameAspect:
      kind === "map" &&
      typeof (s as { frameAspect?: unknown }).frameAspect === "number" &&
      Number.isFinite((s as { frameAspect: number }).frameAspect)
        ? clampStorymapMapFrameAspect((s as { frameAspect: number }).frameAspect)
        : null,
    width: isStorymapFullBleedKind(kind)
      ? "full"
      : kind === "credits"
        ? "medium"
        : s.width === "full" ||
            s.width === "wide" ||
            s.width === "narrow" ||
            s.width === "medium"
          ? s.width
          : kind === "introduction"
            ? "full"
            : "medium",
  };
}

export function normalizeStorymap(raw: unknown): StorymapDocument {
  if (!raw || typeof raw !== "object") return createEmptyStorymap();
  const d = raw as Partial<StorymapDocument> & {
    sections?: unknown[];
    theme?: string;
    coverLayout?: string;
  };
  const empty = createEmptyStorymap(d.title || "Untitled Storymap");
  const theme = LEGACY_THEME[String(d.theme || "")] || empty.theme;
  const coverLayout =
    LEGACY_COVER[String(d.coverLayout || "")] || empty.coverLayout;

  const rawBlocks = Array.isArray(d.blocks)
    ? d.blocks
    : Array.isArray(d.sections)
      ? d.sections
      : null;
  let blocks = rawBlocks
    ? rawBlocks.flatMap((raw) => {
        const s = (raw || {}) as { kind?: string; title?: string; body?: string };
        const rawKind = String(s.kind || "text");
        // Drop removed Button blocks entirely.
        if (rawKind === "button") return [];
        const block = normalizeBlock(raw);
        // Drop empty legacy Section / grid placeholders (default title only).
        if (
          (rawKind === "section" || rawKind === "grid") &&
          !String(s.body || "").trim() &&
          (!String(s.title || "").trim() ||
            s.title === "Section" ||
            s.title === "Grid")
        ) {
          return [];
        }
        if (
          (rawKind === "section" || rawKind === "grid") &&
          block.title === "Section"
        ) {
          return [{ ...block, title: "" }];
        }
        return [block];
      })
    : empty.blocks;

  // Ensure introduction first; credits last when present (optional — can be removed).
  const intro = blocks.find((b) => b.kind === "introduction");
  const credits = blocks.find((b) => b.kind === "credits");
  const mid = blocks.filter(
    (b) => b.kind !== "introduction" && b.kind !== "credits",
  );
  blocks = credits
    ? [intro || empty.blocks[0]!, ...mid, credits]
    : [intro || empty.blocks[0]!, ...mid];

  return alignStorymapBlocksToType({
    ...empty,
    ...d,
    version: 2,
    title: d.title || empty.title,
    subtitle: typeof d.subtitle === "string" ? d.subtitle : empty.subtitle,
    author: typeof d.author === "string" ? d.author : empty.author,
    coverDateMode: normalizeCoverDateMode(
      (d as { coverDateMode?: unknown }).coverDateMode,
    ),
    coverDate: normalizeCoverDate((d as { coverDate?: unknown }).coverDate),
    coverShowAuthor: (d as { coverShowAuthor?: unknown }).coverShowAuthor !== false,
    coverShowDate: (d as { coverShowDate?: unknown }).coverShowDate !== false,
    coverShowSubtitle:
      (d as { coverShowSubtitle?: unknown }).coverShowSubtitle !== false,
    coverTitleAutoSize:
      (d as { coverTitleAutoSize?: unknown }).coverTitleAutoSize !== false,
    coverAuthorStyle: normalizeCoverMetaStyle(
      (d as { coverAuthorStyle?: unknown }).coverAuthorStyle,
    ),
    coverDateStyle: normalizeCoverMetaStyle(
      (d as { coverDateStyle?: unknown }).coverDateStyle,
    ),
    theme,
    typeScale: normalizeStorymapTypeScale(
      (d as { typeScale?: unknown }).typeScale,
    ),
    coverLayout,
    coverPanelColor: normalizeHexColor(
      (d as { coverPanelColor?: unknown }).coverPanelColor,
    ),
    coverPanelOpacity: (() => {
      const n = (d as { coverPanelOpacity?: unknown }).coverPanelOpacity;
      if (typeof n !== "number" || !Number.isFinite(n)) return null;
      return Math.min(100, Math.max(0, n));
    })(),
    coverPanelMargin: normalizeCoverPanelMargin(
      (d as { coverPanelMargin?: unknown }).coverPanelMargin,
    ),
    showNavigation: d.showNavigation ?? empty.showNavigation,
    showCredits: credits ? (d.showCredits ?? empty.showCredits) : false,
    creditsColumns: storymapCreditsColumns(
      d as Pick<StorymapDocument, "creditsColumns">,
    ),
    creditCitationIds: Array.isArray(
      (d as { creditCitationIds?: unknown }).creditCitationIds,
    )
      ? (d as { creditCitationIds: unknown[] }).creditCitationIds.filter(
          (id): id is string => typeof id === "string" && Boolean(id),
        )
      : [],
    showToc: false,
    blocks,
    share: {
      ...empty.share,
      ...(d.share || {}),
      requireSiSignIn: Boolean(d.share?.requireSiSignIn),
    },
    slug: d.slug || empty.slug,
    published: Boolean(d.published),
    publishedAt: d.publishedAt ?? null,
    devicePreview: d.devicePreview || "desktop",
    publishedBoard: normalizePublishedBoard(
      (d as { publishedBoard?: unknown }).publishedBoard,
    ),
  });
}

function normalizeCsvColumnsByLayer(
  raw: unknown,
): Record<string, string[]> | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const out: Record<string, string[]> = {};
  for (const [id, cols] of Object.entries(raw as Record<string, unknown>)) {
    if (!id || !Array.isArray(cols)) continue;
    const names = cols.filter(
      (c): c is string => typeof c === "string" && Boolean(c) && !c.startsWith("__"),
    );
    if (names.length) out[id] = names;
  }
  return Object.keys(out).length ? out : undefined;
}

function normalizePublishedBoard(raw: unknown): StorymapPublishedBoard | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as StorymapPublishedBoard;
  return {
    capturedAt:
      typeof o.capturedAt === "string"
        ? o.capturedAt
        : new Date().toISOString(),
    maps: Array.isArray(o.maps) ? o.maps : [],
    assets: Array.isArray(o.assets) ? o.assets : [],
    overlays: Array.isArray(o.overlays) ? o.overlays : [],
    geojsonByLayer:
      o.geojsonByLayer && typeof o.geojsonByLayer === "object"
        ? o.geojsonByLayer
        : {},
    previewAssetRows:
      o.previewAssetRows && typeof o.previewAssetRows === "object"
        ? o.previewAssetRows
        : {},
    csvColumnsByLayer: normalizeCsvColumnsByLayer(o.csvColumnsByLayer),
    studyArea: o.studyArea ?? null,
    showMapLabels: Boolean(o.showMapLabels),
    hideOutsideStudyArea: Boolean(o.hideOutsideStudyArea),
  };
}

/** Every embed blockId referenced by the Storymap (including designEmbed bindings). */
export function collectStorymapEmbedIds(doc: StorymapDocument): {
  mapIds: Set<string>;
  assetIds: Set<string>;
} {
  const mapIds = new Set<string>();
  const assetIds = new Set<string>();

  function takeRef(ref: StorymapEmbedRef | null | undefined) {
    if (!ref?.blockId) return;
    if (ref.kind === "map") mapIds.add(ref.blockId);
    else assetIds.add(ref.blockId);
  }

  for (const b of doc.blocks) {
    takeRef(b.embedRef);
    for (const s of b.slides || []) takeRef(s.embedRef);
    if (b.swipe) {
      takeRef(b.swipe.left);
      takeRef(b.swipe.right);
    }
    const de = b.designEmbed;
    if (de && de.type === "map-embed" && de.mapBlockId) {
      mapIds.add(de.mapBlockId);
    }
    if (de && de.type === "asset-embed" && de.sourceBlockId) {
      assetIds.add(de.sourceBlockId);
    }
  }
  return { mapIds, assetIds };
}

/**
 * Capture the board maps/assets (and layer geojson) needed to render a hosted Storymap
 * without the authoring workspace.
 */
export function buildStorymapPublishedBoard(
  doc: StorymapDocument,
  opts: {
    embedMaps: import("@/lib/workspace-board").MapBlock[];
    embedAssets: import("@/lib/workspace-board").PlaceholderBlock[];
    mapOverlays?: {
      id: string;
      data: import("@/lib/layer-filter").FeatureCollection;
      color?: string;
      visible?: boolean;
      projectLayerId?: string;
      mapBlockId?: string;
      style?: import("@/lib/symbology-schema").LayerStyleSpec;
      kind?: "layer" | "markers" | "raster" | "vector" | "image";
      rasterTiles?: string[];
      imageServiceUrl?: string;
      vectorTiles?: string[];
      vectorMinZoom?: number;
      vectorMaxZoom?: number;
      vectorGeometry?: "point" | "line" | "polygon" | "mixed";
      cardTemplate?: import("@/lib/feature-card-template").CardTemplate | null;
    }[];
    geojsonByLayer?: Record<
      string,
      import("@/lib/layer-filter").FeatureCollection | undefined
    >;
    previewAssetRows?: Record<string, Record<string, unknown>[]>;
    csvColumnsByLayer?: Record<string, string[]> | null;
    studyArea?: Record<string, unknown> | null;
    showMapLabels?: boolean;
    hideOutsideStudyArea?: boolean;
  },
): StorymapPublishedBoard {
  const { mapIds, assetIds } = collectStorymapEmbedIds(doc);
  const maps = opts.embedMaps.filter((m) => mapIds.has(m.id));
  const knownMapIds = new Set(maps.map((map) => map.id));
  function takeSnapshotMap(ref: StorymapEmbedRef | null | undefined) {
    if (ref?.kind !== "map" || knownMapIds.has(ref.blockId)) return;
    const snapshot = ref.snapshot as { asset?: unknown } | null | undefined;
    const asset = snapshot?.asset;
    if (
      asset &&
      typeof asset === "object" &&
      "id" in asset &&
      (asset as { id?: unknown }).id === ref.blockId
    ) {
      maps.push(asset as import("@/lib/workspace-board").MapBlock);
      knownMapIds.add(ref.blockId);
    }
  }
  for (const block of doc.blocks) {
    takeSnapshotMap(block.embedRef);
    for (const slide of block.slides || []) takeSnapshotMap(slide.embedRef);
    takeSnapshotMap(block.swipe?.left);
    takeSnapshotMap(block.swipe?.right);
  }
  const assets = opts.embedAssets.filter((a) => assetIds.has(a.id));

  const layerIds = new Set<string>();
  for (const m of maps) {
    for (const e of m.stack || []) layerIds.add(e.projectLayerId);
    for (const id of m.overlayLayerIds || []) layerIds.add(id);
  }
  for (const a of assets) {
    if ("projectLayerId" in a && a.projectLayerId) {
      layerIds.add(a.projectLayerId);
    }
  }

  const geojsonByLayer: StorymapPublishedBoard["geojsonByLayer"] = {};
  const srcGj = opts.geojsonByLayer || {};
  for (const id of layerIds) {
    if (srcGj[id]) geojsonByLayer[id] = srcGj[id];
  }

  const overlays = (opts.mapOverlays || [])
    .filter((ov) => {
      if (ov.mapBlockId && knownMapIds.has(ov.mapBlockId)) return true;
      if (ov.projectLayerId && layerIds.has(ov.projectLayerId)) return true;
      return false;
    })
    .map((ov) => {
      const fromLayer =
        ov.projectLayerId && srcGj[ov.projectLayerId]
          ? srcGj[ov.projectLayerId]
          : undefined;
      const features = (ov.data as { features?: unknown[] } | undefined)
        ?.features;
      const hasData = Array.isArray(features) && features.length > 0;
      return {
        ...ov,
        // Prefer live layer GeoJSON so sheet edits (rows / attributes)
        // show in Storymap preview and static export, not a stale overlay copy.
        data: (fromLayer || (hasData ? ov.data : ov.data)) as typeof ov.data,
        rasterTiles:
          ov.kind === "image" && ov.imageServiceUrl
            ? [ov.imageServiceUrl]
            : ov.rasterTiles,
      };
    });

  const previewAssetRows: StorymapPublishedBoard["previewAssetRows"] = {};
  const srcRows = opts.previewAssetRows || {};
  for (const id of assetIds) {
    if (srcRows[id]) previewAssetRows[id] = srcRows[id];
  }
  for (const b of doc.blocks) {
    for (const r of b.styleRuns || []) {
      const csvId = r.csvSourceId;
      if (!csvId) continue;
      if (srcGj[csvId]) geojsonByLayer[csvId] = srcGj[csvId];
      const table = opts.embedAssets.find((a) => a.id === csvId);
      const layerId =
        table && "projectLayerId" in table
          ? (table as { projectLayerId?: string }).projectLayerId
          : undefined;
      if (layerId && srcGj[layerId]) geojsonByLayer[layerId] = srcGj[layerId];
      if (srcRows[csvId]) previewAssetRows[csvId] = srcRows[csvId];
      if (layerId && srcRows[layerId]) previewAssetRows[layerId] = srcRows[layerId];
    }
  }

  const wantedCols = new Set<string>([...layerIds, ...Object.keys(geojsonByLayer)]);
  for (const b of doc.blocks) {
    for (const r of b.styleRuns || []) {
      if (r.csvSourceId) wantedCols.add(r.csvSourceId);
    }
  }
  const csvColumnsByLayer: Record<string, string[]> = {};
  const srcCols = opts.csvColumnsByLayer || {};
  for (const id of wantedCols) {
    const cols = srcCols[id];
    if (cols?.length) csvColumnsByLayer[id] = cols;
  }

  return {
    capturedAt: new Date().toISOString(),
    maps,
    assets,
    overlays,
    geojsonByLayer,
    previewAssetRows,
    ...(Object.keys(csvColumnsByLayer).length ? { csvColumnsByLayer } : {}),
    studyArea: opts.studyArea ?? null,
    showMapLabels: Boolean(opts.showMapLabels),
    hideOutsideStudyArea: Boolean(opts.hideOutsideStudyArea),
  };
}

/** Stamp capture metadata onto non-live embed refs before publish. */
export function stampStorymapEmbedSnapshots(
  doc: StorymapDocument,
): StorymapDocument {
  const capturedAt = new Date().toISOString();

  function stampRef(
    ref: StorymapEmbedRef | null | undefined,
  ): StorymapEmbedRef | null | undefined {
    if (!ref) return ref;
    if (ref.keepLive) return ref;
    const previous =
      ref.snapshot && typeof ref.snapshot === "object"
        ? (ref.snapshot as Record<string, unknown>)
        : {};
    return {
      ...ref,
      snapshot: {
        ...previous,
        capturedAt,
        kind: ref.kind,
        blockId: ref.blockId,
        title: ref.title ?? null,
      },
    };
  }

  return {
    ...doc,
    published: true,
    blocks: doc.blocks.map((b) => ({
      ...b,
      embedRef: stampRef(b.embedRef) ?? null,
      slides: b.slides?.map((s) => ({
        ...s,
        embedRef: stampRef(s.embedRef) ?? s.embedRef,
      })),
      swipe: b.swipe
        ? {
            ...b.swipe,
            left: stampRef(b.swipe.left) ?? null,
            right: stampRef(b.swipe.right) ?? null,
          }
        : b.swipe,
    })),
  };
}

export function insertBlockBeforeCredits(
  doc: StorymapDocument,
  block: StorymapBlock,
): StorymapDocument {
  const creditsIdx = doc.blocks.findIndex((s) => s.kind === "credits");
  const blocks = [...doc.blocks];
  if (creditsIdx >= 0) blocks.splice(creditsIdx, 0, block);
  else blocks.push(block);
  return { ...doc, blocks };
}

/** Insert a new block after `afterId` (or after that block's whole side-by-side row). Never after credits. */
export function insertBlockAfter(
  doc: StorymapDocument,
  afterId: string,
  block: StorymapBlock,
): StorymapDocument {
  const idx = doc.blocks.findIndex((b) => b.id === afterId);
  if (idx < 0) return insertBlockBeforeCredits(doc, block);
  // Side-by-side: insert beneath the entire row, not between siblings.
  const rows = storymapLayoutRows(doc.blocks);
  const row = rows.find((r) => r.some((b) => b.id === afterId));
  const anchorId =
    row && row.length > 0 ? row[row.length - 1]!.id : afterId;
  const anchorIdx = doc.blocks.findIndex((b) => b.id === anchorId);
  const blocks = [...doc.blocks];
  const insertAt = Math.min(anchorIdx + 1, blocks.length);
  const creditsIdx = blocks.findIndex((b) => b.kind === "credits");
  const at = creditsIdx >= 0 ? Math.min(insertAt, creditsIdx) : insertAt;
  // New block starts its own row (does not join the side-by-side stack).
  blocks.splice(at, 0, { ...block, rowId: null });
  return { ...doc, blocks };
}

export function newStorymapBlock(
  kind: StorymapBlockKind,
  title?: string,
  themeId?: StorymapThemeId,
  typeScale?: StorymapTypeScale | null,
): StorymapBlock {
  if (kind === "introduction") {
    throw new Error("Cannot add locked Introduction via Add catalog");
  }
  if (kind === "credits") {
    return {
      id: nid("blk"),
      kind: "credits",
      title: "Credits",
      body: "Data sources and attribution.",
      width: "medium",
      includeInToc: false,
      embedRef: null,
      rowId: null,
      textStyle: { fontSize: STORYMAP_CREDITS_BODY_PT },
    };
  }
  const label = title || kindLabel(kind);
  const base: StorymapBlock = {
    id: nid("blk"),
    kind,
    title: kind === "text" || kind === "separator" ? "" : label,
    body: kind === "separator" || kind === "text" ? "" : "New content",
    width:
      kind === "sidecar" ||
      kind === "map-tour" ||
      kind === "swipe" ||
      kind === "timeline"
        ? "full"
        : "medium",
    embedRef: null,
    includeInToc: false,
    rowId: null,
  };
  if (kind === "text") {
    const scale = resolvedStorymapType({
      theme: themeId || "glacier",
      typeScale: typeScale || null,
    });
    base.titleStyle = {
      fontSize: scale.headingSize,
      fontWeight: 600,
      role: "heading",
      fontFamily: scale.headingFontId,
    };
    base.textStyle = {
      fontFamily: scale.bodyFontId,
      fontSize: scale.bodySize,
    };
  }
  if (kind === "figure") {
    base.figure = { value: "—", label: "Metric", color: undefined };
    base.body = "";
    // Data-driven Figure uses the Design stats embed + inspector.
    base.designEmbed = createAssetEmbedBlock(
      "stats",
      `sm-figure-${base.id}`,
      { x: 0, y: 0, width: 480, height: 120 },
      { title: "Figure" },
    );
    if (base.designEmbed.type === "asset-embed") {
      base.designEmbed = {
        ...base.designEmbed,
        variableLabel: "Metric",
        variableValue: "—",
        figureMode: "derived",
        figureDerive: {
          kind: "count",
          projectLayerId: "",
          which: "max",
          valueField: "",
          displayField: null,
        },
      };
    }
  }
  if (kind === "separator") {
    base.divider = {
      color: "#d4d4d8",
      style: "solid",
      thickness: 1,
      width: 100,
    };
  }
  if (kind === "sidecar" || kind === "map-tour" || kind === "timeline") {
    base.slides = [
      { id: nid("ss"), title: "Slide 1", body: "Describe this moment.", embedRef: null },
    ];
    base.immersive = defaultImmersiveConfig(kind);
  }
  if (kind === "swipe") {
    base.swipe = {
      left: null,
      right: null,
      labelLeft: "Before",
      labelRight: "After",
    };
    base.body = "";
  }
  if (kind === "map" || kind === "chart" || kind === "table") {
    base.body = "";
  }
  if (
    kind === "map" ||
    kind === "chart" ||
    kind === "table" ||
    kind === "image"
  ) {
    base.body = "";
    base.titleVisible = true;
    base.caption = {
      visible: true,
      text: "",
      style: null,
    };
  }
  return base;
}

/** @deprecated */
export function insertSectionBeforeCredits(
  doc: StorymapDocument,
  section: StorymapBlock,
): StorymapDocument {
  return insertBlockBeforeCredits(doc, section);
}

/** @deprecated */
export function newStorymapSection(
  kind: StorymapSectionKind,
  title?: string,
): StorymapBlock {
  return newStorymapBlock(migrateKind(kind), title);
}

function kindLabel(kind: StorymapBlockKind): string {
  const map: Record<StorymapBlockKind, string> = {
    introduction: "Introduction",
    text: "Text",
    separator: "Divider",
    map: "Map",
    chart: "Chart",
    table: "Table",
    figure: "Figure",
    image: "Image",
    video: "Video",
    audio: "Audio",
    embed: "Embed",
    sidecar: "Sidecar",
    "map-tour": "Map Tour",
    swipe: "Swipe",
    timeline: "Timeline",
    credits: "Credits",
  };
  return map[kind] || kind;
}

export function updateStorymapBlock(
  doc: StorymapDocument,
  id: string,
  patch: Partial<StorymapBlock>,
): StorymapDocument {
  return {
    ...doc,
    blocks: doc.blocks.map((b) => {
      if (b.id !== id) return b;
      // Protect locked kinds
      const nextKind =
        b.kind === "introduction" || b.kind === "credits"
          ? b.kind
          : patch.kind || b.kind;
      return { ...b, ...patch, kind: nextKind, id: b.id };
    }),
  };
}

function clearOrphanRowIds(blocks: StorymapBlock[]): StorymapBlock[] {
  const counts = new Map<string, number>();
  for (const b of blocks) {
    if (!b.rowId) continue;
    counts.set(b.rowId, (counts.get(b.rowId) || 0) + 1);
  }
  return blocks.map((b) =>
    b.rowId && (counts.get(b.rowId) || 0) < 2 ? { ...b, rowId: null } : b,
  );
}

/** Move a block one step in outline / ribbon arrows.
 *
 * Within a side-by-side row: up walks right→left; down walks left→right.
 * At the left edge, up peels the block into a solo row above.
 * At the right edge, down peels it into a solo row below.
 * That avoids getting stuck swapping forever inside a 2–3 stack.
 */
export function moveStorymapBlock(
  doc: StorymapDocument,
  id: string,
  dir: -1 | 1,
): StorymapDocument {
  const rows = storymapLayoutRows(doc.blocks);
  let rowIndex = -1;
  let colIndex = -1;
  for (let r = 0; r < rows.length; r++) {
    const c = rows[r]!.findIndex((b) => b.id === id);
    if (c >= 0) {
      rowIndex = r;
      colIndex = c;
      break;
    }
  }
  if (rowIndex < 0 || colIndex < 0) return doc;
  const row = rows[rowIndex]!;
  const block = row[colIndex]!;
  if (block.kind === "introduction" || block.kind === "credits") {
    return doc;
  }

  if (dir === -1) {
    // Within row: step toward the left (right → left → above).
    if (colIndex > 0) {
      const nextRow = [...row];
      const left = nextRow[colIndex - 1]!;
      nextRow[colIndex - 1] = block;
      nextRow[colIndex] = left;
      rows[rowIndex] = nextRow;
      return { ...doc, blocks: flattenLayoutRows(rows) };
    }
    // Leftmost / solo: peel out as a solo row above this row.
    if (rowIndex <= 0) return doc;
    const prev = rows[rowIndex - 1]!;
    if (prev.some((b) => b.kind === "introduction")) {
      // Never move above Introduction.
      return doc;
    }
    const remaining = row.filter((b) => b.id !== id);
    const solo: StorymapBlock = { ...block, rowId: null };
    const nextRows: StorymapBlock[][] = [
      ...rows.slice(0, rowIndex),
      [solo],
      ...(remaining.length ? [remaining] : []),
      ...rows.slice(rowIndex + 1),
    ];
    return {
      ...doc,
      blocks: clearOrphanRowIds(flattenLayoutRows(nextRows)),
    };
  }

  // dir === 1 — within row: step toward the right (left → right → below).
  if (colIndex < row.length - 1) {
    const nextRow = [...row];
    const right = nextRow[colIndex + 1]!;
    nextRow[colIndex + 1] = block;
    nextRow[colIndex] = right;
    rows[rowIndex] = nextRow;
    return { ...doc, blocks: flattenLayoutRows(rows) };
  }
  // Rightmost / solo: peel out as a solo row below this row.
  if (rowIndex >= rows.length - 1) return doc;
  const next = rows[rowIndex + 1]!;
  if (next.some((b) => b.kind === "credits")) {
    return doc;
  }
  const remaining = row.filter((b) => b.id !== id);
  const solo: StorymapBlock = { ...block, rowId: null };
  const nextRows: StorymapBlock[][] = [
    ...rows.slice(0, rowIndex),
    ...(remaining.length ? [remaining] : []),
    [solo],
    ...rows.slice(rowIndex + 1),
  ];
  return {
    ...doc,
    blocks: clearOrphanRowIds(flattenLayoutRows(nextRows)),
  };
}

function flattenLayoutRows(rows: StorymapBlock[][]): StorymapBlock[] {
  return rows.flatMap((r) => r);
}

/** Whether outline / ribbon up-down would change layout. */
export function canMoveStorymapBlock(
  doc: StorymapDocument,
  id: string,
  dir: -1 | 1,
): boolean {
  const fingerprint = (d: StorymapDocument) =>
    d.blocks.map((b) => `${b.id}:${b.rowId ?? ""}`).join(">");
  return fingerprint(doc) !== fingerprint(moveStorymapBlock(doc, id, dir));
}

export function removeStorymapBlock(
  doc: StorymapDocument,
  id: string,
): StorymapDocument {
  const block = doc.blocks.find((b) => b.id === id);
  if (!block || block.kind === "introduction") {
    return doc;
  }
  const blocks = doc.blocks.filter((b) => b.id !== id);
  if (block.kind === "credits") {
    return { ...doc, blocks, showCredits: false };
  }
  return { ...doc, blocks };
}

/** Compatibility: expose sections getter for older code paths. */
export function storymapSections(doc: StorymapDocument): StorymapBlock[] {
  return doc.blocks;
}

/** Immersive + introduction — always solo full-width rows. */
export function isStorymapFullBleedKind(kind: StorymapBlockKind): boolean {
  return (
    kind === "introduction" ||
    kind === "sidecar" ||
    kind === "map-tour" ||
    kind === "swipe" ||
    kind === "timeline"
  );
}

/**
 * Edge-to-edge row: immersive/intro, or a solo block with `width: "full"`.
 * Credits and other content sit on a 1280px page with ~1.5in inner inset
 * (editor, Preview, published, zip).
 */
export function isStorymapFullBleedRow(row: StorymapBlock[]): boolean {
  if (row.length !== 1) return false;
  const b = row[0]!;
  return isStorymapFullBleedKind(b.kind) || b.width === "full";
}

/**
 * Side gutter for non-full-bleed rows. Keep the Tailwind class and this
 * CSS length in lockstep — Preview and the static export zip both use them.
 *
 * The editor stages at `STORYMAP_PAGE_MAX_PX`. Preview / published / zip
 * used to span the full viewport with only this inset, so stacked text sat
 * short beside a tall image. Cap the page at the same 1280px and keep the
 * inset as padding so wide screens get larger side margins and wrap like Fit.
 */
export const STORYMAP_PAGE_MAX_PX = 1280;
export const STORYMAP_PAGE_MAX_CSS = `${STORYMAP_PAGE_MAX_PX}px`;
export const STORYMAP_CONTENT_INSET_CSS = "clamp(1rem, 5vw, 1.5in)";

/** Centered 1280px page + ~1.5in inner inset (clamped on small viewports). */
export const STORYMAP_CONTENT_INSET_CLASS =
  "mx-auto box-border w-full max-w-[1280px] px-[clamp(1rem,5vw,1.5in)]";

/** Full-bleed / overlay / transparent Introduction min-height (Preview + zip). */
export const STORYMAP_COVER_MIN_HEIGHT_CSS = "max(680px, 100svh)";

/** Title card stays this tall when Name / Date / Subtitle are hidden so the cover does not jump. */
export const STORYMAP_COVER_CARD_MIN_HEIGHT_CSS = "22rem";
/** Vertical padding inside the introduction title card (Preview + zip). */
export const STORYMAP_COVER_CARD_PAD_Y_CSS = "1.5rem";

/** Cover title when no ribbon size is set — wraps inside the title card. */
export const STORYMAP_COVER_TITLE_SIZE_CSS = "clamp(2.75rem, 6.5vw, 4.25rem)";

/** Smaller narrative / media that may sit side-by-side. */
export function canStorymapStackHorizontally(kind: StorymapBlockKind): boolean {
  return (
    kind === "text" ||
    kind === "chart" ||
    kind === "table" ||
    kind === "figure" ||
    kind === "image" ||
    kind === "map" ||
    kind === "video" ||
    kind === "audio" ||
    kind === "embed"
  );
}

export const STORYMAP_MAX_STACKED_BLOCKS = 3;

/** Group consecutive same-row stackable blocks into horizontal rows. */
export function storymapLayoutRows(blocks: StorymapBlock[]): StorymapBlock[][] {
  const rows: StorymapBlock[][] = [];
  let i = 0;
  while (i < blocks.length) {
    const b = blocks[i]!;
    if (
      isStorymapFullBleedKind(b.kind) ||
      !canStorymapStackHorizontally(b.kind) ||
      !b.rowId
    ) {
      rows.push([b]);
      i += 1;
      continue;
    }
    const row: StorymapBlock[] = [b];
    let j = i + 1;
    while (j < blocks.length) {
      const n = blocks[j]!;
      if (
        n.rowId !== b.rowId ||
        isStorymapFullBleedKind(n.kind) ||
        !canStorymapStackHorizontally(n.kind)
      ) {
        break;
      }
      row.push(n);
      j += 1;
    }
    rows.push(row);
    i = j;
  }
  return rows;
}

/** Min/max percent a Media or Map column may take in a stacked row. */
export const STORYMAP_MEDIA_COLUMN_SHARE_MIN = 28;
export const STORYMAP_MEDIA_COLUMN_SHARE_MAX = 72;

export const STORYMAP_MAP_ASPECT_DEFAULT = 16 / 9;
/** Taller than square — enough for a statewide outline in a half-width column. */
export const STORYMAP_MAP_ASPECT_MIN = 0.55;
/** Wider / shorter than 16:9. */
export const STORYMAP_MAP_ASPECT_MAX = 2.2;

export function clampStorymapMapFrameAspect(n: number): number {
  if (!Number.isFinite(n) || n <= 0) return STORYMAP_MAP_ASPECT_DEFAULT;
  return Math.min(
    STORYMAP_MAP_ASPECT_MAX,
    Math.max(STORYMAP_MAP_ASPECT_MIN, n),
  );
}

export function storymapMapFrameAspect(block: Pick<StorymapBlock, "kind" | "frameAspect">): number {
  if (block.kind !== "map") return STORYMAP_MAP_ASPECT_DEFAULT;
  if (typeof block.frameAspect === "number") {
    return clampStorymapMapFrameAspect(block.frameAspect);
  }
  return STORYMAP_MAP_ASPECT_DEFAULT;
}

function takesColumnShare(kind: StorymapBlock["kind"]): boolean {
  return kind === "image" || kind === "map";
}

export function clampStorymapMediaColumnShare(
  n: number,
  rowLength = 2,
): number {
  const others = Math.max(1, rowLength - 1);
  const max = Math.min(
    STORYMAP_MEDIA_COLUMN_SHARE_MAX,
    100 - others * STORYMAP_MEDIA_COLUMN_SHARE_MIN,
  );
  const min = Math.min(
    STORYMAP_MEDIA_COLUMN_SHARE_MIN,
    Math.max(18, max),
  );
  if (!Number.isFinite(n)) return 50;
  return Math.round(Math.min(Math.max(n, min), Math.max(min, max)));
}

/**
 * Flex percents for a stacked row, or null to keep equal `flex: 1`.
 * Media (`image`) or Map `columnShare` changes the split.
 */
export function storymapRowColumnShares(
  row: StorymapBlock[],
): number[] | null {
  if (row.length < 2) return null;
  if (!row.some((b) => takesColumnShare(b.kind))) return null;
  const owner = row.find(
    (b) =>
      takesColumnShare(b.kind) &&
      typeof b.columnShare === "number" &&
      Number.isFinite(b.columnShare),
  );
  if (!owner || typeof owner.columnShare !== "number") return null;
  const share = clampStorymapMediaColumnShare(owner.columnShare, row.length);
  const each = (100 - share) / Math.max(1, row.length - 1);
  return row.map((b) => (b.id === owner.id ? share : each));
}

/** Write Media/Map column share; clear other shares in the same row. */
export function applyStorymapMediaColumnShare(
  doc: StorymapDocument,
  mediaId: string,
  share: number | null,
): StorymapDocument {
  const media = doc.blocks.find((b) => b.id === mediaId);
  if (!media || !takesColumnShare(media.kind)) return doc;
  const rows = storymapLayoutRows(doc.blocks);
  const row = rows.find((r) => r.some((b) => b.id === mediaId));
  const nextShare =
    share == null || !row || row.length < 2
      ? null
      : clampStorymapMediaColumnShare(share, row.length);
  return {
    ...doc,
    blocks: doc.blocks.map((b) => {
      if (b.id === mediaId) return { ...b, columnShare: nextShare };
      if (row?.some((entry) => entry.id === b.id) && takesColumnShare(b.kind)) {
        return { ...b, columnShare: null };
      }
      return b;
    }),
  };
}

function flatIndexBeforeRow(rows: StorymapBlock[][], rowIndex: number): number {
  let n = 0;
  for (let i = 0; i < rowIndex && i < rows.length; i++) {
    n += rows[i]!.length;
  }
  return n;
}

/**
 * Move a block onto a purple drop target.
 * - `between-rows`: solo row insert (full-bleed when immersive)
 * - `beside`: share a row with a stackable neighbor
 */
export function placeStorymapBlock(
  doc: StorymapDocument,
  dragId: string,
  target:
    | { kind: "between-rows"; beforeRowIndex: number }
    | { kind: "beside"; targetId: string; side: "before" | "after" },
): StorymapDocument {
  const drag = doc.blocks.find((b) => b.id === dragId);
  if (!drag) return doc;
  if (target.kind === "beside" && target.targetId === dragId) return doc;

  const without = doc.blocks.filter((b) => b.id !== dragId);
  const rows = storymapLayoutRows(without);

  if (target.kind === "between-rows") {
    const insertAt = Math.min(
      Math.max(0, flatIndexBeforeRow(rows, target.beforeRowIndex)),
      without.length,
    );
    const nextBlock: StorymapBlock = isStorymapFullBleedKind(drag.kind)
      ? { ...drag, rowId: null, width: "full" }
      : { ...drag, rowId: null };

    const blocks = [...without];
    blocks.splice(insertAt, 0, nextBlock);
    return { ...doc, blocks: clearOrphanRowIds(blocks) };
  }

  // beside
  const targetBlock = without.find((b) => b.id === target.targetId);
  if (!targetBlock) return doc;
  const targetRow = rows.find((row) =>
    row.some((block) => block.id === target.targetId),
  );
  if (
    isStorymapFullBleedKind(drag.kind) ||
    isStorymapFullBleedKind(targetBlock.kind) ||
    !canStorymapStackHorizontally(drag.kind) ||
    !canStorymapStackHorizontally(targetBlock.kind) ||
    (targetRow?.length || 0) >= STORYMAP_MAX_STACKED_BLOCKS
  ) {
    // Fall back to inserting as solo row after the target's row
    const rowsWithTarget = storymapLayoutRows(without);
    const rowIdx = rowsWithTarget.findIndex((r) =>
      r.some((b) => b.id === target.targetId),
    );
    return placeStorymapBlock(doc, dragId, {
      kind: "between-rows",
      beforeRowIndex: rowIdx < 0 ? rowsWithTarget.length : rowIdx + 1,
    });
  }

  const rowId = targetBlock.rowId || nid("row");
  const patchedWithout = without.map((b) =>
    b.id === targetBlock.id
      ? {
          ...b,
          rowId,
          width: b.width === "full" ? "medium" : b.width,
        }
      : b,
  );
  const targetIdx = patchedWithout.findIndex((b) => b.id === target.targetId);
  if (targetIdx < 0) return doc;
  const insertAt = target.side === "before" ? targetIdx : targetIdx + 1;
  const nextDrag: StorymapBlock = {
    ...drag,
    rowId,
    width: drag.width === "full" ? "medium" : drag.width,
  };
  const blocks = [...patchedWithout];
  blocks.splice(insertAt, 0, nextDrag);
  return { ...doc, blocks: clearOrphanRowIds(blocks) };
}

export type StorymapDropTarget =
  | { kind: "between-rows"; beforeRowIndex: number }
  | { kind: "beside"; targetId: string; side: "before" | "after" };

function clampStorymapDropTarget(
  doc: StorymapDocument,
  target: StorymapDropTarget,
): StorymapDropTarget {
  const rows = storymapLayoutRows(doc.blocks);
  if (target.kind === "beside") {
    const hit = doc.blocks.find((b) => b.id === target.targetId);
    if (!hit || hit.kind === "introduction" || hit.kind === "credits") {
      const intro = rows[0]?.some((b) => b.kind === "introduction");
      return { kind: "between-rows", beforeRowIndex: intro ? 1 : 0 };
    }
    return target;
  }
  let i = Math.max(0, target.beforeRowIndex);
  if (rows[0]?.some((b) => b.kind === "introduction")) i = Math.max(1, i);
  const creditsRow = rows.findIndex((r) => r.some((b) => b.kind === "credits"));
  if (creditsRow >= 0) i = Math.min(i, creditsRow);
  return { kind: "between-rows", beforeRowIndex: i };
}

/** Insert a new block at a purple/teal drop target. Credits stay last. */
export function insertStorymapBlockAtDrop(
  doc: StorymapDocument,
  block: StorymapBlock,
  target: StorymapDropTarget,
): StorymapDocument {
  const hint = clampStorymapDropTarget(doc, target);
  const credits = doc.blocks.filter((b) => b.kind === "credits");
  const rest = doc.blocks.filter(
    (b) => b.kind !== "credits" && b.id !== block.id,
  );
  const seeded: StorymapDocument = {
    ...doc,
    blocks: [...rest, { ...block, rowId: null }, ...credits],
  };
  const placed = placeStorymapBlock(seeded, block.id, hint);
  const cred = placed.blocks.filter((b) => b.kind === "credits");
  const body = placed.blocks.filter((b) => b.kind !== "credits");
  return { ...placed, blocks: [...body, ...cred] };
}

/** New row after the row that contains `blockId` (Credits stay last). */
export function storymapDropAfterBlock(
  doc: StorymapDocument,
  blockId: string,
): StorymapDropTarget {
  const rows = storymapLayoutRows(doc.blocks);
  const idx = rows.findIndex((r) => r.some((b) => b.id === blockId));
  if (idx < 0) {
    const creditsRow = rows.findIndex((r) =>
      r.some((b) => b.kind === "credits"),
    );
    return {
      kind: "between-rows",
      beforeRowIndex: creditsRow >= 0 ? creditsRow : rows.length,
    };
  }
  return { kind: "between-rows", beforeRowIndex: idx + 1 };
}

/** Image block from a Citations library media card. */
export function storymapImageBlockFromCitation(
  citation: DesignCitation,
  mark: string,
  themeId?: StorymapThemeId,
  typeScale?: StorymapTypeScale | null,
): StorymapBlock {
  const block = newStorymapBlock("image", "", themeId, typeScale);
  const captionText = (
    citation.mediaCaption ||
    citation.title ||
    ""
  ).trim();
  return {
    ...block,
    title: citation.title || "Figure",
    titleVisible: false,
    body: "",
    media: {
      url: citation.mediaUrl || "",
      fileId: citation.mediaUploadId || undefined,
      alt: captionText || citation.title || "Figure",
      caption: captionText,
      source: citation.mediaUploadId ? "upload" : "url",
    },
    caption: {
      visible: true,
      text: captionText,
      style: null,
    },
    citationId: citation.id,
    citationAnchorId: citation.id,
    citationMark: mark || null,
  };
}
