/** Design tab document model — Frame / Docs / Presentation / Storymap / Editor. */

import {
  createEmptyStorymap,
  defaultStorymapTitle,
  normalizeStorymap,
  type StorymapDocument,
  type StorymapThemeId,
} from "@/lib/storymap-document";
import { defaultChromeOptions } from "@/lib/design-map-chrome";
import {
  PLATFORM_DEFAULTS,
  categoricalColors,
  namedHex,
  platformAccentHex,
} from "@/lib/color-system";

export type DesignFormat =
  | "frame"
  | "docs"
  | "presentation"
  | "storymap"
  | "editor";

export type DesignPageSizeId =
  | "portrait-3-4"
  | "portrait-2-3"
  | "square-1-1"
  | "custom-16-10"
  | "widescreen-16-9"
  | "standard-4-3"
  | "letter"
  | "a4"
  | "pres-16-9"
  | "pres-4-3"
  | "storymap-scroll"
  | "custom";

/** Screen CSS pixels per inch for design page sizing. */
export const DESIGN_DPI = 96;

export type DesignSizeUnit = "px" | "in" | "cm";

export function sizeToPx(value: number, unit: DesignSizeUnit): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  if (unit === "px") return Math.round(value);
  if (unit === "in") return Math.round(value * DESIGN_DPI);
  return Math.round((value * DESIGN_DPI) / 2.54);
}

export function pxToSize(px: number, unit: DesignSizeUnit): number {
  if (!Number.isFinite(px)) return 0;
  if (unit === "px") return Math.round(px);
  if (unit === "in") return Math.round((px / DESIGN_DPI) * 1000) / 1000;
  return Math.round((px * 2.54) / DESIGN_DPI * 100) / 100;
}

export function clampDesignPagePx(px: number): number {
  return Math.max(120, Math.min(4800, Math.round(px)));
}

export type DesignExportResolution = "standard" | "high" | "print";

export const EXPORT_SCALE: Record<DesignExportResolution, number> = {
  standard: 2,
  high: 3,
  print: 4,
};

export type DesignFrame = {
  x: number;
  y: number;
  width: number;
  height: number;
};

export type DesignTextRole =
  | "title"
  | "heading"
  | "subheading"
  | "paragraph"
  | "caption";

export type DesignFontId =
  | "arial"
  | "times"
  | "sans"
  | "serif"
  | "editorial"
  | "classic"
  | "mono"
  | "display"
  | "humanist";

/** Docs text wrap around embeds (Google Docs–style). */
export type DesignTextWrap =
  | "inline"
  | "wrap"
  | "break"
  | "front"
  | "behind"
  /** @deprecated use wrap */
  | "left"
  /** @deprecated use wrap */
  | "right"
  /** @deprecated use break */
  | "full";

/** Docs embed flow: break (own line) or wrap (text flows beside with margin). */
export type DocsEmbedFlow = "wrap" | "break";

/** Column share used when switching an embed to Wrap (room for beside text). */
export const DOCS_EMBED_WRAP_WIDTH_RATIO = 0.46;
/** At or above this share of the text column, Break is the natural fit. */
export const DOCS_EMBED_BREAK_WIDTH_RATIO = 0.82;

/**
 * Infer Break vs Wrap from size/placement — wide ≈ full column → break;
 * otherwise wrap so body text flows beside the asset.
 * Prefer preserving an explicit `textWrap` on resize/drag; use this for inserts only.
 */
export function inferDocsEmbedFlow(
  widthPx: number,
  pageInnerW: number,
): DocsEmbedFlow {
  const inner = Math.max(120, pageInnerW);
  const w = Math.max(1, widthPx);
  return w >= inner * DOCS_EMBED_BREAK_WIDTH_RATIO ? "break" : "wrap";
}

/** Width suggestion when enabling Wrap so text can sit beside the embed. */
export function suggestDocsEmbedWrapWidth(pageInnerW: number): number {
  return Math.max(
    80,
    Math.round(Math.max(120, pageInnerW) * DOCS_EMBED_WRAP_WIDTH_RATIO),
  );
}

/** Normalize legacy wrap ids to the current Docs set. */
export function normalizeDocsTextWrap(
  wrap: DesignTextWrap | undefined,
  isEmbed: boolean,
): Exclude<DesignTextWrap, "left" | "right" | "full"> {
  const w = wrap || (isEmbed ? "break" : "inline");
  if (w === "full") return "break";
  if (w === "left" || w === "right") return "wrap";
  if (isEmbed) {
    // Embeds only support break vs wrap (legacy front/behind/inline → wrap).
    if (w === "break") return "break";
    return "wrap";
  }
  if (
    w === "inline" ||
    w === "wrap" ||
    w === "break" ||
    w === "front" ||
    w === "behind"
  ) {
    return w;
  }
  return "inline";
}

/** Embed-only: break text or wrap text beside the asset. */
export function normalizeDocsEmbedFlow(
  wrap: DesignTextWrap | undefined,
): DocsEmbedFlow {
  return normalizeDocsTextWrap(wrap, true) === "break" ? "break" : "wrap";
}

export type DesignBlockBase = {
  id: string;
  /** Absolute frame — Frame/Presentation only; Docs ignores for layout flow */
  frame: DesignFrame;
  /** Docs only — how map/table/chart embeds wrap with surrounding text */
  textWrap?: DesignTextWrap;
  /** Docs/report caption under maps, charts, tables (italic subcaption). */
  caption?: string;
  /** Docs: show caption under embed (default true when caption/title present). */
  showCaption?: boolean;
  /** Docs caption typography. */
  captionFontFamily?: DesignFontId;
  captionFontSize?: number;
  captionItalic?: boolean;
  captionColor?: string;
  /** Layout slot — empty until the user fills it (Google Slides–style). */
  placeholder?: boolean;
  placeholderHint?: string;
  /** When true, block cannot be moved or resized. */
  locked?: boolean;
};

export type DesignTextSpan = {
  start: number;
  end: number;
  kind: "dynamic" | "workflow";
  key: string;
  /** Designer-typed sample text for workflow vars (shown with blue highlight). */
  label?: string;
};

/** Character-range typography overrides (Docs / Storymap selection styles). */
export type DesignTextStyleRun = {
  start: number;
  end: number;
  fontFamily?: DesignFontId;
  fontSize?: number;
  fontWeight?: number;
  fontStyle?: "normal" | "italic";
  underline?: boolean;
  color?: string;
  highlight?: string | null;
  /** Hyperlink URL (http/https/mailto). Null clears when applying a patch. */
  href?: string | null;
  /** Library citation this range cites (Storymap Credits / Docs Works Cited). */
  citationId?: string | null;
  /**
   * Storymap citation unit: `quote` is the excerpt (stable, roman, quoted);
   * `paraphrase` is the author’s wording linked to a source;
   * `mark` is the in-text token — generated Cite inserts are rewritten
   * when Style changes (`(Author)` / `[n]` / superscript `1`); Connect
   * and custom in-text set `citationPreserve` and keep the typed characters;
   * `entry` is a Credits / Notes bibliography line (normal text; only the URL is linked).
   */
  citationRole?: "quote" | "paraphrase" | "mark" | "entry";
  /**
   * Storymap: keep the typed characters. Connect / highlighted Cite bind
   * this range as the Credits jump without rewriting it to the generated
   * in-text (no extra parentheses, no Style “correction”).
   */
  citationPreserve?: boolean;
  /** Storymap: selection-scoped alignment (rendered as block span). */
  textAlign?: "left" | "center" | "right";
  /** Storymap: selection-scoped line height multiplier. */
  lineHeight?: number;
  /**
   * Storymap body: Header / Subheader / Paragraph on one Enter-separated
   * line so a text block can hold several headings without a second field.
   */
  role?: DesignTextRole;
  /**
   * Storymap: inline CSV download chip. Display text is this range;
   * `csvSourceId` is a board Table (sheet) id. Zip sets `href` to the packed file.
   */
  csvSourceId?: string | null;
};

export type DesignTextBlock = DesignBlockBase & {
  type: "text";
  role: DesignTextRole;
  content: string;
  fontFamily?: DesignFontId;
  fontSize?: number;
  fontWeight?: number;
  fontStyle?: "normal" | "italic";
  underline?: boolean;
  color?: string;
  highlight?: string | null;
  align?: "left" | "center" | "right";
  /** Vertical placement of text within the frame. */
  verticalAlign?: "top" | "middle" | "bottom";
  lineHeight?: number;
  indent?: number;
  listStyle?: "none" | "bullet" | "number" | "check";
  /** Preset within listStyle (0–2), Google Docs–style. */
  listVariant?: number;
  /** Checklist: whether the item is checked. */
  listChecked?: boolean;
  background?: string | null;
  border?: string | null;
  /** Persisted variable spans (Dynamic Text / Workflow) */
  spans?: DesignTextSpan[];
  /** Selection-scoped font / size / color (does not affect other ranges). */
  styleRuns?: DesignTextStyleRun[];
  /**
   * True when this block is a page-overflow continuation of the previous
   * paragraph. Only then may Docs auto-merge adjacent text blocks.
   */
  pageContinue?: boolean;
};

export type DesignMapEmbedBlock = DesignBlockBase & {
  type: "map-embed";
  mapBlockId: string;
  showLabels?: boolean;
  /** Saved camera when user adjusted with Q */
  camera?: { center: [number, number]; zoom: number } | null;
  /**
   * Full-bleed page background — frame fills the page, cannot be moved/resized,
   * sits under all other elements. Q still adjusts the camera.
   */
  asBackground?: boolean;
  /** Restored when clearing asBackground. */
  frameBeforeBackground?: DesignFrame | null;
  /** Cross-project embed origin (Docs / Shared Exports). */
  sourceProjectId?: string | null;
  /** Frozen board map when the source is outside the current project. */
  embedSnapshot?: { asset: unknown } | null;
};

export type DesignAssetEmbedKind = "chart" | "table" | "snapshot" | "variable" | "stats";

export type DesignAssetEmbedBlock = DesignBlockBase & {
  type: "asset-embed";
  kind: DesignAssetEmbedKind;
  /** Board block id (chart/table) or synthetic / upload id */
  sourceBlockId: string;
  /** Cross-project embed origin (Docs / Shared Exports). */
  sourceProjectId?: string | null;
  /** Frozen board chart/table when the source is outside the current project. */
  embedSnapshot?: { asset: unknown } | null;
  /** Optional label shown in the embed's upper strip. */
  title?: string;
  showTitle?: boolean;
  /** Optional title rendered inside the chart. */
  chartTitle?: string;
  showChartTitle?: boolean;
  chartType?: "bar" | "line" | "pie" | "scatter" | "area" | "histogram";
  seriesColors?: string[];
  showValueLabels?: boolean;
  showAxisTitles?: boolean;
  xAxisTitle?: string;
  yAxisTitle?: string;
  showLegend?: boolean;
  /** Max columns shown; omit / undefined = all preferred fields. */
  columnsCap?: number;
  /** Explicit Design-only column subset (ordered). Falls back to board visibleFields. */
  visibleColumns?: string[];
  /** Max data rows shown in the table embed (header excluded). */
  rowsCap?: number;
  /** Show 1-based row numbers in the first column. */
  showRowNumbers?: boolean;
  /** Relative column widths keyed by field name (default weight 1). */
  columnWidths?: Record<string, number>;
  headerFontFamily?: string;
  headerFontSize?: number;
  headerColor?: string;
  headerBackground?: string;
  cellFontFamily?: string;
  cellFontSize?: number;
  cellColor?: string;
  cellBackground?: string;
  /** Optional caption above the figure value. */
  variableLabel?: string;
  /** Static figure value (or {{token}}); ignored when figureMode is derived. */
  variableValue?: string;
  /** Figure: static typed value vs derived from a clipped layer. */
  figureMode?: "static" | "derived";
  figureDerive?: {
    kind: "extreme" | "condition" | "count" | "aggregate";
    projectLayerId?: string;
    valueField?: string;
    displayField?: string | null;
    which?: "max" | "min";
    condition?: import("@/lib/layer-filter").LayerCondition;
    aggregation?:
      | "count"
      | "sum"
      | "mean"
      | "median"
      | "mode"
      | "min"
      | "max"
      | "range"
      | "stdev"
      | "variance"
      | "quartiles"
      | "unique"
      | "blanks"
      | "filled_pct"
      | "most_common"
      | "avg_length";
    excludeValues?: number[];
    excludeBlank?: boolean;
  };
  figureOpacity?: number;
  figureFontSize?: number;
  figureFontWeight?: number;
  figureColor?: string;
  figureLabelColor?: string;
  figureAlign?: "left" | "center" | "right";
  figureWrap?: boolean;
  /** Image embed — project upload file id. */
  uploadFileId?: string | null;
  /** External image URL (Docs AI media cites). Prefer uploadFileId when both set. */
  remoteSrc?: string | null;
  /**
   * Full-bleed page background (Frame / Editor) — frame fills the page, sits
   * under other elements; Clear Background restores `frameBeforeBackground`.
   */
  asBackground?: boolean;
  frameBeforeBackground?: DesignFrame | null;
  /** Docs — force a page break before this embed (covers / Editor inserts). */
  pageBreakBefore?: boolean;
  /**
   * Docs — solidified full-page media (Editor Insert). Fills the page; body
   * text flow does not wrap around it.
   */
  docsFullPage?: boolean;
};

/** @deprecated prefer asset-embed — kept for normalize */
export type DesignTableEmbedBlock = DesignBlockBase & {
  type: "table-embed";
  tableBlockId: string;
};

export type DesignChartEmbedBlock = DesignBlockBase & {
  type: "chart-embed";
  chartBlockId: string;
};

export type DesignSnapshotEmbedBlock = DesignBlockBase & {
  type: "snapshot-embed";
  snapshotBlockId: string;
};

export type DesignAnalysisEmbedBlock = DesignBlockBase & {
  type: "analysis-embed";
  label?: string;
};

export type DesignMapChromeKind =
  | "legend"
  | "north-arrow"
  | "scale-bar"
  | "credits";

export type DesignMapChromeBlock = DesignBlockBase & {
  type: "map-chrome";
  chrome: DesignMapChromeKind;
  mapBlockId: string;
  variant?: string;
  /** Inspector options bag */
  chromeOptions?: Record<string, unknown>;
};

export type DesignShapeKind = "rect" | "ellipse" | "line" | "triangle";

export type DesignShapeBlock = DesignBlockBase & {
  type: "shape";
  shape: DesignShapeKind;
  fill?: string | null;
  stroke?: string;
  strokeWidth?: number;
  opacity?: number;
  cornerRadius?: number;
  /** Optional label drawn centered in the shape (Editor / Slide). */
  label?: string;
  labelFontSize?: number;
  labelFontWeight?: number;
  labelColor?: string;
  labelAlign?: "left" | "center" | "right";
};

/** Auto-built References / Works Cited section (Docs). Renders from selected `worksCitedIds`. */
export type DesignWorksCitedBlock = DesignBlockBase & {
  type: "works-cited";
  /** Pack onto a fresh page below body content. */
  pageBreakBefore?: true;
};

/**
 * Saved Editor composition — rasterized once, then insertable into Docs
 * as a solidified full-page media embed.
 */
export type DesignEditorAsset = {
  id: string;
  name: string;
  uploadFileId: string;
  pageWidth: number;
  pageHeight: number;
  sourceTabId?: string | null;
  sourceDocsTabId?: string | null;
  createdAt: string;
};

export type DesignBlock =
  | DesignTextBlock
  | DesignMapEmbedBlock
  | DesignAssetEmbedBlock
  | DesignTableEmbedBlock
  | DesignChartEmbedBlock
  | DesignSnapshotEmbedBlock
  | DesignAnalysisEmbedBlock
  | DesignMapChromeBlock
  | DesignShapeBlock
  | DesignWorksCitedBlock;

/** Citation library entry for Docs (see `lib/design-citations.ts`). */
export type DesignCitation = {
  id: string;
  title: string;
  url?: string | null;
  authors?: string | null;
  year?: string | null;
  siteName?: string | null;
  accessedAt?: string | null;
  quote?: string | null;
  quotePage?: number | null;
  sourceUploadId?: string | null;
  sourceFilename?: string | null;
  /** Docs AI Bundle id (when cited from a Bundle reader). */
  bundleId?: string | null;
  /** Docs AI source id within the session. */
  sourceId?: string | null;
  blockIndex?: number | null;
  charStart?: number | null;
  charEnd?: number | null;
  /** quote = text excerpt; media = figure from a Bundle or a PDF screenshot. */
  kind?: "quote" | "media" | null;
  mediaUrl?: string | null;
  mediaCaption?: string | null;
  /** Project upload id for a screenshot / local figure (IndexedDB blob). */
  mediaUploadId?: string | null;
  /** Shared library folder id (workspace snapshot). */
  folderId?: string | null;
  createdAt: string;
};

export type CitationStyleId =
  | "simple"
  | "apa"
  | "mla"
  | "chicago"
  | "footnote"
  | "ieee";

/** How a Design uses a library entry in the body (not the canonical record). */
export type CitationUseMode = "cite" | "quote" | "paraphrase";

/** Deep-clone a design block with a fresh id (Docs copy/paste). */
export function cloneDesignBlock(block: DesignBlock): DesignBlock {
  const copy = structuredClone(block) as DesignBlock;
  const prefix =
    copy.type === "map-embed"
      ? "map"
      : copy.type === "asset-embed"
        ? "asset"
        : copy.type === "analysis-embed"
          ? "an"
          : copy.type === "map-chrome"
            ? "mc"
            : copy.type === "shape"
              ? "shp"
              : copy.type === "works-cited"
                ? "wc"
                : "txt";
  copy.id = newDesignId(prefix);
  return copy;
}

export type DesignSlideLogoCorner = "tl" | "tr" | "bl" | "br";

export type DesignSlideLogo = {
  uploadFileId: string;
  corner: DesignSlideLogoCorner;
  margin: number;
  width: number;
  opacity?: number;
};

export type DesignSlideBanner = {
  position: "top" | "bottom";
  height: number;
  color?: string | null;
  uploadFileId?: string | null;
  opacity?: number;
};

/** Chrome fields that can be applied to one slide or copied to all. */
export type DesignSlideChromePatch = {
  backgroundColor?: string | null;
  backgroundImage?: string | null;
  logo?: DesignSlideLogo | null;
  banner?: DesignSlideBanner | null;
};

export type DesignSlide = {
  id: string;
  title: string;
  blocks: DesignBlock[];
  backgroundColor?: string;
  /** Project upload file id for full-bleed background image. */
  backgroundImage?: string | null;
  logo?: DesignSlideLogo | null;
  banner?: DesignSlideBanner | null;
  /**
   * Presentation Workflow — mark as a Template Slide (repeating unit).
   * Expanded copies clear this flag.
   */
  isWorkflowTemplate?: boolean;
  /**
   * Presentation Workflow — slide produced by Expand into deck.
   * Carries the row-specific geo/rows so maps/charts/figures keep that county's data.
   */
  generatedFromWorkflow?: DesignSlideWorkflowGeneration | null;
};

/** Frozen per-row payload attached to generated Presentation slides. */
export type DesignSlideWorkflowGeneration = {
  rowId: string;
  studyAreaKey: string;
  countyName: string;
  studyAreaGeoJSON?: Record<string, unknown> | null;
  geoByLayerId?: Record<string, import("@/lib/layer-filter").FeatureCollection | undefined>;
  assetRowsByBlockId?: Record<string, Record<string, unknown>[]>;
  overlays?: import("@/components/workspace/WorkspaceMapView").MapOverlay[];
};

export type DesignViewState = {
  zoom: number;
  showGrid: boolean;
  showMargins: boolean;
  snap: boolean;
  gridSize: number;
  inset: number;
  pageColor: string;
  /** Docs — full-bleed background image (project upload id), all pages. */
  pageBackgroundImage?: string | null;
  /** Docs — per-page overrides (1-based page index as string key). */
  pageBackgroundByPage?: Record<
    string,
    { color?: string; image?: string | null }
  >;
  /** Docs — extra gap between paragraph blocks (default on). */
  docsParagraphSpacing?: boolean;
  /** Docs */
  showHeader?: boolean;
  showFooter?: boolean;
  showPageNumber?: boolean;
  showPageTotal?: boolean;
  /** When page numbers are on, hide them on page 1. */
  pageNumbersStartFromSecond?: boolean;
  /** Where the dynamic page number is drawn. */
  pageNumberPlacement?: "header" | "footer";
  differentFirstPage?: boolean;
  differentOddEven?: boolean;
  /** Header/footer margin from page edge, in inches (Docs). */
  headerMarginIn?: number;
  footerMarginIn?: number;
  coverColor?: string;
  coverImage?: string | null;
  headerText?: string;
  footerText?: string;
  /** Text styles for Docs header / footer chrome. */
  headerStyle?: DesignDocsChromeStyle | null;
  footerStyle?: DesignDocsChromeStyle | null;
};

/** Shared text look for Docs header & footer (not freeform blocks). */
export type DesignDocsChromeStyle = {
  fontFamily?: DesignFontId;
  fontSize?: number;
  fontWeight?: number;
  fontStyle?: "normal" | "italic";
  underline?: boolean;
  color?: string;
  highlight?: string | null;
  align?: "left" | "center" | "right";
  lineHeight?: number;
  background?: string | null;
  border?: string | null;
};

export type DesignDocument = {
  version: 1;
  format: DesignFormat;
  pageSizeId: DesignPageSizeId;
  pageWidth: number;
  pageHeight: number;
  blocks: DesignBlock[];
  slides?: DesignSlide[];
  activeSlideId?: string | null;
  view: DesignViewState;
  workflowTemplatePending?: boolean;
  /** Bound Workflow Template (1:1 Design → Workflow). */
  workflowTemplate?: {
    workflowId: string;
    locked: boolean;
    /** One-time “Highlight Text → Variable” banner dismissed for this Design. */
    variableHintDismissed?: boolean;
  } | null;
  templateMeta?: {
    name: string;
    description: string;
    isPublic: boolean;
  } | null;
  /** Storymap payload lives alongside when format=storymap */
  storymapId?: string | null;
  storymap?: StorymapDocument | null;
  /** Docs citation library (Works Cited / in-text). */
  citations?: DesignCitation[];
  /**
   * Citation ids included on the Works Cited / References page.
   * Empty or omitted = page lists nothing until the user publishes a selection.
   */
  worksCitedIds?: string[];
  /** Docs bibliography style. Defaults: Storymap `simple`, Docs/Frame/Slides `apa`. */
  citationStyle?: CitationStyleId;
  /**
   * Docs / Design Citations inspector subtab
   * (Citations / Style). Survives tab switches.
   * Persisted `"add"` or `"page"` is treated as the library.
   */
  citationsPaneSection?: "library" | "add" | "style" | "page";
  /**
   * Open Citations list filter for this Design tab.
   * Omit = this tab’s library folder. `"all"` / `"unfiled"` or a folder id.
   */
  citationsViewFolderId?: string | "all" | "unfiled";
  /** Storymap: keep the Citations side pane open across workspace tab switches. */
  storymapCitationsOpen?: boolean;
  /** Storymap: amber-highlight every inserted quote + in-text mark. */
  storymapHighlightCitations?: boolean;
  /** Editor — Docs tab that opened this canvas (Open Editor). */
  editorSourceDocsTabId?: string | null;
  /** Editor — last Save into the insertable library. */
  editorSavedAt?: string | null;
  editorAssetId?: string | null;
};

export type DesignPageSizePreset = {
  id: DesignPageSizeId;
  label: string;
  format: DesignFormat | "any";
  width: number;
  height: number;
};

export const DESIGN_PAGE_PRESETS: DesignPageSizePreset[] = [
  { id: "portrait-3-4", label: "Portrait · 3:4", format: "frame", width: 720, height: 960 },
  { id: "portrait-2-3", label: "Portrait · 2:3", format: "frame", width: 720, height: 1080 },
  { id: "square-1-1", label: "Square · 1:1", format: "frame", width: 800, height: 800 },
  { id: "custom-16-10", label: "Landscape · 16:10", format: "frame", width: 960, height: 600 },
  { id: "widescreen-16-9", label: "Landscape · 16:9", format: "frame", width: 960, height: 540 },
  { id: "standard-4-3", label: "Landscape · 4:3", format: "frame", width: 960, height: 720 },
  /** Docs + Editor share Letter / A4 (single-page cover / diagram canvas). */
  { id: "letter", label: "Letter", format: "any", width: 816, height: 1056 },
  { id: "a4", label: "A4", format: "any", width: 794, height: 1123 },
  { id: "pres-16-9", label: "16:9", format: "presentation", width: 960, height: 540 },
  { id: "pres-4-3", label: "4:3", format: "presentation", width: 800, height: 600 },
  { id: "storymap-scroll", label: "Storymap · Scroll", format: "storymap", width: 720, height: 1280 },
  { id: "custom", label: "Custom", format: "any", width: 900, height: 600 },
];

export const PLACE_DEFAULTS: Record<string, { w: number; h: number }> = {
  title: { w: 420, h: 56 },
  heading: { w: 380, h: 48 },
  subheading: { w: 340, h: 40 },
  paragraph: { w: 320, h: 88 },
  "map-embed": { w: 400, h: 280 },
  "asset-embed": { w: 400, h: 280 },
  "asset-embed-stats": { w: 200, h: 120 },
  "asset-embed-variable": { w: 200, h: 88 },
  "analysis-embed": { w: 400, h: 280 },
  legend: { w: 108, h: 86 },
  "north-arrow": { w: 56, h: 72 },
  "scale-bar": { w: 160, h: 40 },
  credits: { w: 320, h: 28 },
  "shape-rect": { w: 200, h: 120 },
  "shape-ellipse": { w: 160, h: 160 },
  "shape-line": { w: 220, h: 24 },
  "shape-triangle": { w: 160, h: 140 },
};

export const MIN_BLOCK = { w: 40, h: 24 };
/** Discrete page-zoom steps for Frame / Docs / Presentation (board-like increments). */
export const DESIGN_ZOOM_LEVELS = [0.55, 0.8, 1, 1.25, 1.5, 1.75, 2] as const;

export const ZOOM_MIN = DESIGN_ZOOM_LEVELS[0];
export const ZOOM_MAX = DESIGN_ZOOM_LEVELS[DESIGN_ZOOM_LEVELS.length - 1]!;
export const INSET_MAX = 160;

function nid(prefix: string) {
  return `${prefix}-${Math.random().toString(36).slice(2, 10)}`;
}

export function newDesignId(prefix: string) {
  return nid(prefix);
}

export function designFormatLabel(format: DesignFormat): string {
  switch (format) {
    case "frame":
      return "Frame";
    case "docs":
      return "Docs";
    case "presentation":
      return "Presentation";
    case "storymap":
      return "Storymap";
    case "editor":
      return "Canvas";
  }
}

/** Default strip / document title: Untitled Frame, Untitled Storymap, … */
export function defaultDesignTabTitle(format: DesignFormat): string {
  return `Untitled ${designFormatLabel(format)}`;
}

/**
 * User-facing product name for Frame Workflow vs Presentation Script.
 * Internal APIs stay `workflow*`; only labels change for Presentation.
 */
export function automationProductLabel(format: DesignFormat): {
  product: "Workflow" | "Script";
  productLower: "workflow" | "script";
  variable: string;
  create: string;
  open: string;
} {
  if (format === "presentation") {
    return {
      product: "Script",
      productLower: "script",
      variable: "Script Variable",
      create: "Create Script",
      open: "Open Script",
    };
  }
  return {
    product: "Workflow",
    productLower: "workflow",
    variable: "Workflow Variable",
    create: "Create Workflow",
    open: "Open Workflow",
  };
}

export function defaultPresetForFormat(format: DesignFormat): DesignPageSizePreset {
  if (format === "editor") {
    return (
      DESIGN_PAGE_PRESETS.find((p) => p.id === "letter") ||
      DESIGN_PAGE_PRESETS[0]!
    );
  }
  return (
    DESIGN_PAGE_PRESETS.find((p) => p.format === format) ||
    DESIGN_PAGE_PRESETS[0]!
  );
}

export function defaultViewForFormat(format: DesignFormat): DesignViewState {
  if (format === "docs") {
    return {
      zoom: 0.8,
      showGrid: false,
      showMargins: false,
      snap: false,
      gridSize: 8,
      inset: 96, // 1 inch at 96 dpi
      pageColor: "#ffffff",
      docsParagraphSpacing: true,
      showHeader: false,
      showFooter: false,
      showPageNumber: false,
      showPageTotal: false,
      pageNumbersStartFromSecond: false,
      pageNumberPlacement: "header",
      differentFirstPage: false,
      differentOddEven: false,
      headerMarginIn: 0.5,
      footerMarginIn: 0.5,
      coverColor: "#ffffff",
      coverImage: null,
      headerText: "",
      footerText: "",
      headerStyle: null,
      footerStyle: null,
    };
  }
  if (format === "presentation") {
    return {
      zoom: 0.8,
      showGrid: false,
      showMargins: false,
      snap: true,
      gridSize: 8,
      // Full-bleed slide: legends / chrome can sit anywhere on the page.
      inset: 0,
      pageColor: "#ffffff",
    };
  }
  if (format === "editor") {
    // Full-bleed page canvas for covers / diagrams (matches Docs Letter by default).
    return {
      zoom: 0.8,
      showGrid: false,
      showMargins: false,
      snap: true,
      gridSize: 8,
      inset: 0,
      pageColor: "#ffffff",
    };
  }
  // frame — blank canvas; gridlines optional (off by default), snap for alignment
  return {
    zoom: 0.8,
    showGrid: false,
    showMargins: false,
    snap: true,
    gridSize: 8,
    inset: 24,
    pageColor: "#ffffff",
  };
}

export function createEmptyDesignDocument(
  format: DesignFormat,
  pageSizeId?: DesignPageSizeId,
  dims?: { width?: number; height?: number },
  opts?: { projectName?: string | null; theme?: StorymapThemeId },
): DesignDocument {
  const preset =
    format === "presentation"
      ? DESIGN_PAGE_PRESETS.find((p) => p.id === "pres-16-9") ||
        defaultPresetForFormat(format)
      : DESIGN_PAGE_PRESETS.find((p) => p.id === pageSizeId && (p.format === format || p.format === "any")) ||
        DESIGN_PAGE_PRESETS.find((p) => p.id === pageSizeId) ||
        defaultPresetForFormat(format);
  const view = defaultViewForFormat(format);
  const pageWidth = clampDesignPagePx(dims?.width ?? preset.width);
  const pageHeight = clampDesignPagePx(dims?.height ?? preset.height);
  const base: DesignDocument = {
    version: 1,
    format,
    pageSizeId: pageSizeId === "custom" ? "custom" : preset.id,
    pageWidth,
    pageHeight,
    blocks: [],
    view,
    citationStyle: format === "storymap" ? "simple" : "apa",
  };

  if (format === "presentation") {
    const slideId = nid("slide");
    base.slides = [{ id: slideId, title: "Slide 1", blocks: [] }];
    base.activeSlideId = slideId;
    base.blocks = [];
  }

    if (format === "docs") {
      base.blocks = [
        createTextBlock({
          role: "paragraph",
          content: "",
          fontFamily: "arial",
          fontSize: 11,
          lineHeight: 1.15,
          frame: {
            x: view.inset,
            y: view.inset,
            width: pageWidth - view.inset * 2,
            height: 88,
          },
        }),
      ];
    }

  if (format === "frame" || format === "editor") {
    // blank canvas — empty blocks
  }

  if (format === "storymap") {
    base.storymap = createEmptyStorymap(
      defaultStorymapTitle(opts?.projectName),
      { theme: opts?.theme },
    );
    base.storymapId = base.storymap.slug;
  }

  return base;
}

export function activeDesignBlocks(doc: DesignDocument): DesignBlock[] {
  if (doc.format === "presentation" && doc.slides?.length) {
    const slide =
      doc.slides.find((s) => s.id === doc.activeSlideId) || doc.slides[0];
    return slide?.blocks || [];
  }
  return doc.blocks;
}

export function patchActiveBlocks(
  doc: DesignDocument,
  blocks: DesignBlock[],
): DesignDocument {
  if (doc.format === "presentation" && doc.slides?.length) {
    const id = doc.activeSlideId || doc.slides[0]!.id;
    return {
      ...doc,
      slides: doc.slides.map((s) => (s.id === id ? { ...s, blocks } : s)),
      activeSlideId: id,
    };
  }
  return { ...doc, blocks };
}

export function createTextBlock(
  partial?: Partial<DesignTextBlock> & { role?: DesignTextRole },
): DesignTextBlock {
  const role = partial?.role || "paragraph";
  const defaults: Record<DesignTextRole, Partial<DesignTextBlock>> = {
    title: {
      content: "Title",
      fontFamily: "editorial",
      fontSize: 42,
      fontWeight: 600,
      lineHeight: 1.15,
    },
    heading: {
      content: "Heading",
      fontFamily: "editorial",
      fontSize: 26,
      fontWeight: 600,
      lineHeight: 1.25,
    },
    subheading: {
      content: "Sub Header",
      fontFamily: "editorial",
      fontSize: 16,
      fontWeight: 500,
      lineHeight: 1.3,
    },
    paragraph: {
      content: "",
      fontFamily: "editorial",
      fontSize: 14,
      fontWeight: 400,
      lineHeight: 1.35,
    },
    caption: {
      content: "Caption",
      fontFamily: "arial",
      fontSize: 10,
      fontWeight: 400,
      fontStyle: "italic",
      lineHeight: 1.2,
    },
  };
  const d = defaults[role];
  const size = PLACE_DEFAULTS[role] || PLACE_DEFAULTS.paragraph!;
  return {
    id: nid("txt"),
    type: "text",
    content: d.content || "",
    fontFamily: (d.fontFamily as DesignFontId) || "editorial",
    fontSize: d.fontSize,
    fontWeight: d.fontWeight,
    fontStyle: d.fontStyle || "normal",
    underline: false,
    color: "#18181b",
    highlight: null,
    align: "left",
    verticalAlign: "top",
    lineHeight: d.lineHeight,
    indent: 0,
    listStyle: "none",
    background: null,
    border: null,
    spans: [],
    frame: {
      x: 64,
      y: 64,
      width: size.w,
      height: size.h,
    },
    ...partial,
    role,
  };
}

export function createMapEmbedBlock(
  mapBlockId: string,
  frame?: Partial<DesignFrame>,
  camera?: { center: [number, number]; zoom: number } | null,
  extras?: {
    sourceProjectId?: string | null;
    embedSnapshot?: { asset: unknown } | null;
  },
): DesignMapEmbedBlock {
  const d = PLACE_DEFAULTS["map-embed"]!;
  return {
    id: nid("map"),
    type: "map-embed",
    mapBlockId,
    showLabels: true,
    camera: camera ?? null,
    frame: { x: 80, y: 120, width: d.w, height: d.h, ...frame },
    ...(extras?.sourceProjectId != null
      ? { sourceProjectId: extras.sourceProjectId }
      : {}),
    ...(extras?.embedSnapshot != null
      ? { embedSnapshot: extras.embedSnapshot }
      : {}),
  };
}

/** Full-page frame for a background map embed. */
export function backgroundMapFrame(
  pageWidth: number,
  pageHeight: number,
): DesignFrame {
  return { x: 0, y: 0, width: pageWidth, height: pageHeight };
}

/**
 * Set one map embed as the page background (clears any other background map).
 * Pass `asBackground: false` to restore the prior inset frame.
 */
export function patchMapEmbedBackground(
  blocks: DesignBlock[],
  mapEmbedId: string,
  asBackground: boolean,
  pageWidth: number,
  pageHeight: number,
): DesignBlock[] {
  const d = PLACE_DEFAULTS["map-embed"]!;
  return blocks.map((b) => {
    if (b.type !== "map-embed") return b;
    if (b.id === mapEmbedId) {
      if (asBackground) {
        return {
          ...b,
          asBackground: true,
          locked: true,
          frameBeforeBackground: b.asBackground
            ? b.frameBeforeBackground
            : { ...b.frame },
          frame: backgroundMapFrame(pageWidth, pageHeight),
        };
      }
      const restored =
        b.frameBeforeBackground ||
        ({
          x: 80,
          y: 120,
          width: d.w,
          height: d.h,
        } satisfies DesignFrame);
      return {
        ...b,
        asBackground: false,
        locked: false,
        frame: { ...restored },
        frameBeforeBackground: null,
      };
    }
    if (asBackground && b.asBackground) {
      const restored =
        b.frameBeforeBackground ||
        ({
          x: 80,
          y: 120,
          width: d.w,
          height: d.h,
        } satisfies DesignFrame);
      return {
        ...b,
        asBackground: false,
        locked: false,
        frame: { ...restored },
        frameBeforeBackground: null,
      };
    }
    return b;
  });
}

/** Keep background map frames matched to the current page size. */
export function syncBackgroundMapFrames(
  blocks: DesignBlock[],
  pageWidth: number,
  pageHeight: number,
): DesignBlock[] {
  const nextFrame = backgroundMapFrame(pageWidth, pageHeight);
  let changed = false;
  const out = blocks.map((b) => {
    if (b.type === "map-embed" && b.asBackground) {
      if (
        b.frame.x === nextFrame.x &&
        b.frame.y === nextFrame.y &&
        b.frame.width === nextFrame.width &&
        b.frame.height === nextFrame.height
      ) {
        return b;
      }
      changed = true;
      return { ...b, frame: nextFrame };
    }
    if (b.type === "asset-embed" && b.kind === "snapshot" && b.asBackground) {
      if (
        b.frame.x === nextFrame.x &&
        b.frame.y === nextFrame.y &&
        b.frame.width === nextFrame.width &&
        b.frame.height === nextFrame.height
      ) {
        return b;
      }
      changed = true;
      return { ...b, frame: nextFrame };
    }
    return b;
  });
  return changed ? out : blocks;
}

/**
 * Set one image (snapshot) embed as the page background.
 * Pass `asBackground: false` to restore the prior frame.
 */
export function patchImageEmbedBackground(
  blocks: DesignBlock[],
  embedId: string,
  asBackground: boolean,
  pageWidth: number,
  pageHeight: number,
): DesignBlock[] {
  const d = PLACE_DEFAULTS["asset-embed"]!;
  return blocks.map((b) => {
    if (b.type !== "asset-embed" || b.kind !== "snapshot") return b;
    if (b.id === embedId) {
      if (asBackground) {
        return {
          ...b,
          asBackground: true,
          locked: true,
          frameBeforeBackground: b.asBackground
            ? b.frameBeforeBackground
            : { ...b.frame },
          frame: backgroundMapFrame(pageWidth, pageHeight),
        };
      }
      const restored =
        b.frameBeforeBackground ||
        ({
          x: 80,
          y: 120,
          width: d.w,
          height: d.h,
        } satisfies DesignFrame);
      return {
        ...b,
        asBackground: false,
        locked: false,
        frame: { ...restored },
        frameBeforeBackground: null,
      };
    }
    if (asBackground && b.asBackground) {
      const restored =
        b.frameBeforeBackground ||
        ({
          x: 80,
          y: 120,
          width: d.w,
          height: d.h,
        } satisfies DesignFrame);
      return {
        ...b,
        asBackground: false,
        locked: false,
        frame: { ...restored },
        frameBeforeBackground: null,
      };
    }
    return b;
  });
}

export function createAssetEmbedBlock(
  kind: DesignAssetEmbedKind,
  sourceBlockId: string,
  frame?: Partial<DesignFrame>,
  overrides?: Partial<
    Pick<
      DesignAssetEmbedBlock,
      | "chartType"
      | "title"
      | "showTitle"
      | "showLegend"
      | "showValueLabels"
      | "sourceProjectId"
      | "embedSnapshot"
      | "variableLabel"
      | "variableValue"
      | "figureMode"
      | "figureDerive"
    >
  >,
): DesignAssetEmbedBlock {
  const sizeKey =
    kind === "stats" || kind === "variable"
      ? "asset-embed-stats"
      : "asset-embed";
  const d = PLACE_DEFAULTS[sizeKey] || PLACE_DEFAULTS["asset-embed"]!;
  const isFigure = kind === "stats" || kind === "variable";
  return {
    id: nid("asset"),
    type: "asset-embed",
    kind: kind === "variable" ? "stats" : kind,
    sourceBlockId,
    title:
      overrides?.title ??
      (isFigure ? "Figure" : kind === "snapshot" ? "Image" : undefined),
    showTitle: overrides?.showTitle ?? (kind === "table"),
    showChartTitle: kind === "chart" ? true : undefined,
    // Leave undefined so board ChartBlock.chartType wins (scatter for correlation).
    chartType: overrides?.chartType,
    seriesColors: categoricalColors(PLATFORM_DEFAULTS.categorical, 8),
    showValueLabels: overrides?.showValueLabels ?? (kind === "chart" ? true : undefined),
    showAxisTitles: true,
    showLegend: overrides?.showLegend ?? true,
    rowsCap: kind === "table" ? 12 : undefined,
    showRowNumbers: kind === "table" ? true : undefined,
    headerFontFamily: kind === "table" ? "Arial" : undefined,
    headerFontSize: kind === "table" ? 10 : undefined,
    headerColor: kind === "table" ? "#3f3f46" : undefined,
    headerBackground: kind === "table" ? "#f4f4f5" : undefined,
    cellFontFamily: kind === "table" ? "Arial" : undefined,
    cellFontSize: kind === "table" ? 9 : undefined,
    cellColor: kind === "table" ? "#27272a" : undefined,
    cellBackground: kind === "table" ? "#ffffff" : undefined,
    variableLabel:
      overrides?.variableLabel ?? (isFigure ? "" : undefined),
    variableValue:
      overrides?.variableValue ?? (isFigure ? "12,480" : undefined),
    figureMode: overrides?.figureMode ?? (isFigure ? "static" : undefined),
    figureDerive: overrides?.figureDerive,
    figureOpacity: isFigure ? 1 : undefined,
    figureFontSize: isFigure ? 28 : undefined,
    figureFontWeight: isFigure ? 600 : undefined,
    figureColor: isFigure ? "#18181b" : undefined,
    figureLabelColor: isFigure ? "#a1a1aa" : undefined,
    figureAlign: isFigure ? "center" : undefined,
    figureWrap: isFigure ? true : undefined,
    uploadFileId: kind === "snapshot" ? null : undefined,
    frame: { x: 80, y: 120, width: d.w, height: d.h, ...frame },
    ...(overrides?.sourceProjectId != null
      ? { sourceProjectId: overrides.sourceProjectId }
      : {}),
    ...(overrides?.embedSnapshot != null
      ? { embedSnapshot: overrides.embedSnapshot }
      : {}),
  };
}

/** Resolve a map embed against live board maps, then frozen Shared Exports snapshot. */
export function resolveDesignMapBlock(
  block: DesignMapEmbedBlock,
  embedMaps: { id: string }[],
): unknown | null {
  const local = embedMaps.find((m) => m.id === block.mapBlockId);
  if (local) return local;
  const asset = block.embedSnapshot?.asset;
  if (
    asset &&
    typeof asset === "object" &&
    "id" in asset &&
    (asset as { id?: unknown }).id === block.mapBlockId
  ) {
    return asset;
  }
  return null;
}

/** Resolve a chart/table embed against live board assets, then frozen snapshot. */
export function resolveDesignAssetSource(
  block: DesignAssetEmbedBlock,
  embedAssets: { id: string }[],
): unknown | null {
  const local = embedAssets.find((a) => a.id === block.sourceBlockId);
  if (local) return local;
  const asset = block.embedSnapshot?.asset;
  if (
    asset &&
    typeof asset === "object" &&
    "id" in asset &&
    (asset as { id?: unknown }).id === block.sourceBlockId
  ) {
    return asset;
  }
  return null;
}

export function createMapChromeBlock(
  chrome: DesignMapChromeKind,
  mapBlockId: string,
  frame?: Partial<DesignFrame>,
): DesignMapChromeBlock {
  const key =
    chrome === "north-arrow"
      ? "north-arrow"
      : chrome === "scale-bar"
        ? "scale-bar"
        : chrome;
  const d = PLACE_DEFAULTS[key] || { w: 140, h: 40 };
  const variants: Record<DesignMapChromeKind, string> = {
    legend: "stacked",
    "north-arrow": "classic",
    "scale-bar": "bar",
    credits: "footer",
  };
  return {
    id: nid("mc"),
    type: "map-chrome",
    chrome,
    mapBlockId,
    variant: variants[chrome],
    chromeOptions: defaultChromeOptions(chrome),
    frame: { x: 40, y: 40, width: d.w, height: d.h, ...frame },
  };
}

/** Seed a new Design document with a live map embed from a board Map block. */
export function seedDesignWithMapEmbed(
  doc: DesignDocument,
  mapBlockId: string,
  camera?: { center: [number, number]; zoom: number } | null,
  opts?: { includeLegend?: boolean },
): DesignDocument {
  const inset = doc.view.inset ?? 24;
  const mapW = Math.min(
    PLACE_DEFAULTS["map-embed"]!.w,
    Math.max(200, doc.pageWidth - inset * 2),
  );
  const mapH = Math.min(
    PLACE_DEFAULTS["map-embed"]!.h,
    Math.max(160, doc.pageHeight - inset * 2 - 80),
  );
  const mapEmbed = createMapEmbedBlock(
    mapBlockId,
    {
      x: inset,
      y: inset,
      width: mapW,
      height: mapH,
    },
    camera,
  );

  const legendSize = PLACE_DEFAULTS.legend!;
  const legendBlock = opts?.includeLegend
    ? createMapChromeBlock("legend", mapBlockId, {
        x: inset + 12,
        y: inset + mapH - legendSize.h - 12,
        width: legendSize.w,
        height: legendSize.h,
      })
    : null;

  if (doc.format === "storymap" && doc.storymap) {
    const blocks = doc.storymap.blocks.map((blk) =>
      blk.kind === "introduction"
        ? {
            ...blk,
            embedRef: {
              kind: "map" as const,
              blockId: mapBlockId,
              keepLive: false,
            },
          }
        : blk,
    );
    return {
      ...doc,
      storymap: { ...doc.storymap, blocks },
    };
  }

  // Frame / Presentation / Docs: map embed (+ optional legend chrome element).
  if (doc.format === "docs") {
    return {
      ...doc,
      blocks: [
        { ...mapEmbed, frame: { ...mapEmbed.frame, y: inset }, textWrap: "break" },
        ...(legendBlock ? [legendBlock] : []),
        ...doc.blocks.filter(
          (b) => b.type !== "text" || (b as DesignTextBlock).content !== "",
        ),
      ],
    };
  }

  return patchActiveBlocks(doc, [
    mapEmbed,
    ...(legendBlock ? [legendBlock] : []),
  ]);
}


export function createAnalysisEmbedBlock(
  frame?: Partial<DesignFrame>,
): DesignAnalysisEmbedBlock {
  const d = PLACE_DEFAULTS["analysis-embed"]!;
  return {
    id: nid("an"),
    type: "analysis-embed",
    label: "Analysis",
    frame: { x: 80, y: 120, width: d.w, height: d.h, ...frame },
  };
}

export function createShapeBlock(
  shape: DesignShapeKind,
  frame?: Partial<DesignFrame>,
): DesignShapeBlock {
  const d = PLACE_DEFAULTS[`shape-${shape}`] || PLACE_DEFAULTS["shape-rect"]!;
  return {
    id: nid("shp"),
    type: "shape",
    shape,
    fill: shape === "line" ? null : namedHex("wisteria"),
    stroke: platformAccentHex(),
    strokeWidth: shape === "line" ? 3 : 1.5,
    opacity: 1,
    cornerRadius: shape === "rect" ? 4 : undefined,
    label: "",
    labelFontSize: 14,
    labelFontWeight: 600,
    labelColor: "#18181b",
    labelAlign: "center",
    frame: { x: 80, y: 120, width: d.w, height: d.h, ...frame },
  };
}

/**
 * Stack z-order for Editor (and optional Frame): later array index paints on top.
 * `up` / `front` = toward top; `down` / `back` = toward bottom.
 */
export function reorderDesignBlock(
  blocks: DesignBlock[],
  id: string,
  dir: "up" | "down" | "front" | "back",
): DesignBlock[] {
  const i = blocks.findIndex((b) => b.id === id);
  if (i < 0) return blocks;
  const next = [...blocks];
  const [item] = next.splice(i, 1);
  if (!item) return blocks;
  let j = i;
  if (dir === "up") j = Math.min(blocks.length - 1, i + 1);
  else if (dir === "down") j = Math.max(0, i - 1);
  else if (dir === "front") j = blocks.length - 1;
  else j = 0;
  next.splice(j, 0, item);
  return next;
}

/** Build a Docs full-page embed from a saved Editor asset. */
export function createEditorPageEmbed(
  asset: DesignEditorAsset,
  pageWidth: number,
  pageHeight: number,
): DesignAssetEmbedBlock {
  return {
    ...createAssetEmbedBlock("snapshot", asset.uploadFileId, {
      x: 0,
      y: 0,
      width: pageWidth,
      height: pageHeight,
    }, {
      title: asset.name,
    }),
    uploadFileId: asset.uploadFileId,
    textWrap: "break",
    pageBreakBefore: true,
    docsFullPage: true,
    showCaption: false,
    showTitle: false,
  };
}

export function activeDesignSlide(doc: DesignDocument): DesignSlide | null {
  if (doc.format !== "presentation" || !doc.slides?.length) return null;
  return (
    doc.slides.find((s) => s.id === doc.activeSlideId) || doc.slides[0] || null
  );
}

/** Patch chrome on the active slide, or copy onto every slide. */
export function applySlideChrome(
  doc: DesignDocument,
  patch: DesignSlideChromePatch,
  scope: "this" | "all",
): DesignDocument {
  if (doc.format !== "presentation" || !doc.slides?.length) return doc;
  const activeId = doc.activeSlideId || doc.slides[0]!.id;
  return {
    ...doc,
    slides: doc.slides.map((s) => {
      if (scope === "this" && s.id !== activeId) return s;
      return {
        ...s,
        ...(patch.backgroundColor !== undefined
          ? {
              backgroundColor:
                patch.backgroundColor === null
                  ? undefined
                  : patch.backgroundColor,
            }
          : {}),
        ...(patch.backgroundImage !== undefined
          ? { backgroundImage: patch.backgroundImage }
          : {}),
        ...(patch.logo !== undefined ? { logo: patch.logo } : {}),
        ...(patch.banner !== undefined ? { banner: patch.banner } : {}),
      };
    }),
  };
}

const DESIGN_FORMATS: DesignFormat[] = [
  "frame",
  "docs",
  "presentation",
  "storymap",
  "editor",
];

export function normalizeDesignDocument(raw: unknown): DesignDocument {
  if (!raw || typeof raw !== "object") {
    return createEmptyDesignDocument("frame");
  }
  const d = raw as Partial<DesignDocument>;
  const format = DESIGN_FORMATS.includes(d.format as DesignFormat)
    ? (d.format as DesignFormat)
    : "frame";
  const empty = createEmptyDesignDocument(format, d.pageSizeId);
  const view = { ...empty.view, ...(d.view || {}) };
  view.zoom = nearestDesignZoom(
    typeof view.zoom === "number" ? view.zoom : 1,
  );
  // Presentation used to default inset:32 which trapped legends above the
  // slide edge; keep slides full-bleed for free placement.
  const presentationPreset = DESIGN_PAGE_PRESETS.find((p) => p.id === "pres-16-9");
  if (format === "presentation") {
    view.inset = 0;
  }

  function migrateDesignBlocks(blocks: DesignBlock[]): DesignBlock[] {
    return blocks.map((b) => {
      if (b.type !== "asset-embed" || b.kind !== "chart") return b;
      return {
        ...b,
        // Former create default was false — flip to on so Design matches board.
        showValueLabels:
          b.showValueLabels === false ? true : (b.showValueLabels ?? true),
      };
    });
  }

  const slides = Array.isArray(d.slides)
    ? d.slides.map((s) =>
        s && typeof s === "object" && Array.isArray((s as { blocks?: unknown }).blocks)
          ? {
              ...s,
              blocks: migrateDesignBlocks(
                (s as { blocks: DesignBlock[] }).blocks,
              ),
            }
          : s,
      )
    : empty.slides;

  return {
    ...empty,
    ...d,
    version: 1,
    format,
    pageSizeId:
      format === "presentation"
        ? "pres-16-9"
        : d.pageSizeId || empty.pageSizeId,
    pageWidth:
      format === "presentation"
        ? presentationPreset?.width ?? 960
        : typeof d.pageWidth === "number"
          ? d.pageWidth
          : empty.pageWidth,
    pageHeight:
      format === "presentation"
        ? presentationPreset?.height ?? 540
        : typeof d.pageHeight === "number"
          ? d.pageHeight
          : empty.pageHeight,
    blocks: Array.isArray(d.blocks)
      ? migrateDesignBlocks(d.blocks as DesignBlock[])
      : empty.blocks,
    slides,
    activeSlideId: d.activeSlideId ?? empty.activeSlideId,
    view,
    workflowTemplatePending: Boolean(d.workflowTemplatePending),
    workflowTemplate:
      d.workflowTemplate &&
      typeof (d.workflowTemplate as { workflowId?: string }).workflowId ===
        "string"
        ? {
            workflowId: String(
              (d.workflowTemplate as { workflowId: string }).workflowId,
            ),
            locked: Boolean(
              (d.workflowTemplate as { locked?: boolean }).locked,
            ),
            variableHintDismissed: Boolean(
              (d.workflowTemplate as { variableHintDismissed?: boolean })
                .variableHintDismissed,
            ),
          }
        : null,
    templateMeta: d.templateMeta ?? null,
    storymapId: d.storymapId ?? null,
    storymap: d.storymap ? normalizeStorymap(d.storymap) : format === "storymap" ? createEmptyStorymap() : null,
  };
}

export function clampZoom(z: number): number {
  return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z));
}

const DOCS_CHROME_STYLE_KEYS = [
  "fontFamily",
  "fontSize",
  "fontWeight",
  "fontStyle",
  "underline",
  "color",
  "highlight",
  "align",
  "lineHeight",
  "background",
  "border",
] as const satisfies ReadonlyArray<keyof DesignDocsChromeStyle>;

/** Build a StyleToolbar-compatible text block for Docs header/footer editing. */
export function docsChromeAsTextBlock(
  view: DesignViewState,
  kind: "header" | "footer",
): DesignTextBlock {
  const style =
    (kind === "header" ? view.headerStyle : view.footerStyle) || {};
  const content =
    (kind === "header" ? view.headerText : view.footerText) || "";
  return {
    id: `docs-chrome-${kind}`,
    type: "text",
    role: "caption",
    content,
    frame: { x: 0, y: 0, width: 200, height: 24 },
    fontFamily: style.fontFamily || "arial",
    fontSize: style.fontSize ?? 10,
    fontWeight: style.fontWeight ?? 400,
    fontStyle: style.fontStyle || "normal",
    underline: Boolean(style.underline),
    color: style.color || "#52525b",
    highlight: style.highlight ?? null,
    align: style.align || "left",
    lineHeight: style.lineHeight ?? 1.2,
    background: style.background ?? null,
    border: style.border ?? null,
  };
}

/** Keep only chrome-relevant fields from a StyleToolbar patch. */
export function patchDocsChromeStyle(
  prev: DesignDocsChromeStyle | null | undefined,
  patch: Partial<DesignTextBlock>,
): DesignDocsChromeStyle {
  const next: DesignDocsChromeStyle = { ...(prev || {}) };
  for (const key of DOCS_CHROME_STYLE_KEYS) {
    if (key in patch) {
      (next as Record<string, unknown>)[key] = patch[key];
    }
  }
  return next;
}

/** Margin (px) around the page when fitting to the available viewport. */
export const DESIGN_FIT_MARGIN_PX = 24;
/** Presentation Fit — gutters so the 16:9 slide is not flush to the canvas. */
export const DESIGN_PRESENTATION_FIT_MARGIN_X_PX = 72;
export const DESIGN_PRESENTATION_FIT_MARGIN_Y_PX = 48;

/**
 * Zoom that fits `pageW×pageH` into a viewport with a small margin.
 * Allows values below ZOOM_MIN so both side panes can still leave room.
 * `mode: "cover"` fills the viewport (may crop); default `"contain"` letterboxes.
 */
export function fitDesignZoom(
  pageW: number,
  pageH: number,
  viewportW: number,
  viewportH: number,
  opts?: {
    margin?: number;
    marginX?: number;
    marginY?: number;
    topPad?: number;
    mode?: "contain" | "cover";
  },
): number {
  const margin = opts?.margin ?? DESIGN_FIT_MARGIN_PX;
  const marginX = opts?.marginX ?? margin;
  const marginY = opts?.marginY ?? margin;
  const topPad = opts?.topPad ?? 0;
  const mode = opts?.mode ?? "contain";
  const availW = Math.max(64, viewportW - marginX * 2);
  const availH = Math.max(64, viewportH - marginY * 2 - topPad);
  const zx = availW / Math.max(1, pageW);
  const zy = availH / Math.max(1, pageH);
  const zoom = mode === "cover" ? Math.max(zx, zy) : Math.min(zx, zy);
  return Math.min(ZOOM_MAX * 2, Math.max(0.15, Math.round(zoom * 1000) / 1000));
}

export function nearestDesignZoom(zoom: number): number {
  const levels = DESIGN_ZOOM_LEVELS;
  let best: number = levels[0]!;
  let bestDist = Math.abs(zoom - best);
  for (const z of levels) {
    const d = Math.abs(zoom - z);
    if (d < bestDist) {
      best = z;
      bestDist = d;
    }
  }
  return best;
}

export function stepDesignZoom(current: number, direction: 1 | -1): number {
  const levels = DESIGN_ZOOM_LEVELS;
  let i = 0;
  let bestDist = Infinity;
  for (let k = 0; k < levels.length; k++) {
    const d = Math.abs(levels[k]! - current);
    if (d < bestDist) {
      bestDist = d;
      i = k;
    }
  }
  return levels[Math.max(0, Math.min(levels.length - 1, i + direction))]!;
}

export function clampInset(n: number): number {
  const stepped = Math.round(n / 4) * 4;
  return Math.min(INSET_MAX, Math.max(0, stepped));
}
