"use client";

import {
  Fragment,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from "react";
import { ChevronDown, ChevronUp, Search, X } from "lucide-react";

import type {
  DesignBlock,
  DesignDocsChromeStyle,
  DesignDocument,
  DesignFontId,
  DesignMapChromeKind,
  DesignTextStyleRun,
  DesignTextWrap,
  DesignViewState,
} from "@/lib/design-document";
import {
  deleteDocsRange,
  joinWithNext,
  joinWithPrevious,
  replaceInTextBlock,
  sameDocsPoint,
  splitDocsBlock,
  textLength,
  type DocsEditResult,
  type DocsPoint,
  type DocsRange,
} from "@/lib/docs-text-edit";
import {
  DocsEmbedResizeHandles,
  DocsEmbedToolbar,
  clampDocsEmbedOffsetX,
  docsEmbedLayoutStyle,
  type DocsEmbedResizeResult,
} from "@/components/workspace/design/DocsEmbedChrome";
import { selectionRingClass } from "@/lib/design-map-chrome";
import type { LegendOptions } from "@/lib/design-map-chrome";
import {
  hugLegendToFrame,
  legendFrameNeedsHug,
} from "@/lib/design-legend-resize";
import { fontStack, designFontSizeCssPx, designLineHeightCssPx, DOCS_SCREEN_TYPE_SCALE, docsBulletGlyph, docsNumberLabel } from "@/lib/design-style";
import { getProjectUploadBlob } from "@/lib/project-uploads";
import {
  countBlocksText,
  type DesignWordCount,
} from "@/lib/design-word-count";
import { useNativeSpellcheck } from "@/lib/native-spellcheck";
import {
  MAX_DOCS_PAGES,
  MAX_DOCS_TEXT_BLOCKS,
  budgetDocsInsert,
  clampDocsPasteLines,
  countDocsBodyCharacters,
  countDocsTextBlocks,
  docsLimitToast,
} from "@/lib/design-docs-limits";
import type {
  ChartBlock,
  MapBlock,
  PlaceholderBlock,
  SavedMapView,
  TableBlock,
} from "@/lib/workspace-board";
import { DesignMapEmbedPreview } from "@/components/workspace/design/DesignMapEmbedPreview";
import { DesignLegendPreview } from "@/components/workspace/design/DesignLegendPreview";
import { DesignConfirmDialog } from "@/components/workspace/design/DesignConfirmDialog";
import { ChartRenderer } from "@/components/workspace/charts/ChartRenderer";
import { useChartRows } from "@/components/workspace/charts/useChartRows";
import { DesignTableGrid } from "@/components/workspace/design/DesignTableGrid";
import { MapChromeRender } from "@/components/workspace/design/MapChromeRender";
import { buildChartFromRows } from "@/lib/chart-data";
import { resolveDesignChartRender } from "@/lib/design-embed-chart";
import { applyTableSelectionCriteria } from "@/lib/table-selection";
import {
  normalizeWorkflowContent,
  rematchWorkflowSpans,
  renderDesignTextNodes,
  type DynamicTextContext,
} from "@/lib/design-variables";
import {
  applyFaceToggle,
  docsFontSizeAt,
  docsFaceIsOn,
  fillPlainStyledText,
  rangeFaceIsOn,
  selectionOffsetsInElement,
  setSelectionOffsets,
  shiftStyleRunsAfterEdit,
  splitStyleRunsAt,
  stampPlainStyle,
  styleForCaret,
  type DocsTextFace,
  type DocsTextSelection,
} from "@/lib/design-text-runs";
import { applyEditableClickSelect } from "@/lib/design-word-select";
import { FigureOrImagePreview } from "@/components/workspace/design/FigureOrImagePreview";
import {
  DocsLinkPopover,
  type DocsLinkUiState,
} from "@/components/workspace/design/DocsLinkPopover";
import type { FeatureCollection } from "@/lib/layer-filter";
import {
  cloneDesignBlock,
  createTextBlock,
  normalizeDocsEmbedFlow,
  resolveDesignAssetSource,
  resolveDesignMapBlock,
} from "@/lib/design-document";
import {
  applyDocsLink,
  expandDocsLinkRange,
  insertCitationUseInTextBlock,
  lastLineClientRect,
  normalizeDocsHref,
  removeDocsLink,
} from "@/lib/design-docs-links";
import {
  citationStyleMeta,
  citationsForWorksCitedPage,
  citationUrlRangeInText,
  formatCitationEntry,
  sortCitationsForStyle,
} from "@/lib/design-citations";
import type {
  CitationStyleId,
  CitationUseMode,
  DesignCitation,
} from "@/lib/design-document";

const BLOCK_GAP = 8;
/** Space after a Docs paragraph when “Add space between paragraphs” is on. */
const PARA_SPACING_GAP = 6;
const DOCS_PARA_AFTER = BLOCK_GAP + PARA_SPACING_GAP; // 14 — Google-like gap between paras
const INCH_PX = 96;

/** Live caret (or active Docs text) viewport rect. */
function getDocsCaretClientRect(): DOMRect | null {
  const sel = window.getSelection();
  if (sel && sel.rangeCount > 0) {
    const range = sel.getRangeAt(0);
    if (
      range.collapsed &&
      range.startContainer.nodeType === Node.ELEMENT_NODE &&
      !(range.startContainer as HTMLElement).childNodes.length
    ) {
      const el = range.startContainer as HTMLElement;
      if (el.closest?.("[data-docs-text]")) {
        return el.getBoundingClientRect();
      }
    }
    const rects = range.getClientRects();
    if (rects.length > 0) {
      return rects[rects.length - 1]!;
    }
    const br = range.getBoundingClientRect();
    if (br.width > 0 || br.height > 0 || br.top !== 0) return br;
  }
  const active = document.activeElement as HTMLElement | null;
  if (active?.closest?.("[data-docs-text]")) {
    return active.getBoundingClientRect();
  }
  return null;
}

/**
 * Keep the caret in view only when it crosses the viewport edge.
 * Does not scroll while the caret stays inside the visible area.
 */
function scrollDocsToRevealCaret(
  root: HTMLElement,
  opts?: { margin?: number },
) {
  const caret = getDocsCaretClientRect();
  if (!caret) return;
  const rootRect = root.getBoundingClientRect();
  // Small edge band — only move the page when the caret is nearly off-screen.
  const margin = opts?.margin ?? 28;
  const topLimit = rootRect.top + margin;
  const bottomLimit = rootRect.bottom - margin;
  let dy = 0;
  if (caret.bottom > bottomLimit) dy = caret.bottom - bottomLimit;
  else if (caret.top < topLimit) dy = caret.top - topLimit;
  if (Math.abs(dy) < 1) return;
  root.scrollTop += dy;
}

/** Block outer height including vertical margins (matches visual pack spacing). */
function measureBlockOuterHeight(el: HTMLElement): number {
  const cs = getComputedStyle(el);
  const mt = parseFloat(cs.marginTop) || 0;
  const mb = parseFloat(cs.marginBottom) || 0;
  // offsetHeight is pre-transform (matches page usableHeight); margins too.
  return el.offsetHeight + mt + mb;
}

/** Native text selection across every Docs body editor (not full-width block paint). */
function selectAllDocsBodyText(root: HTMLElement): boolean {
  const els = Array.from(
    root.querySelectorAll<HTMLElement>("[data-docs-text]"),
  );
  if (!els.length) return false;
  const sel = window.getSelection();
  if (!sel) return false;

  function deepestText(node: Node, fromEnd: boolean): Node {
    if (node.nodeType === Node.TEXT_NODE) return node;
    const kids = node.childNodes;
    if (!kids.length) return node;
    if (fromEnd) {
      for (let i = kids.length - 1; i >= 0; i--) {
        const hit = deepestText(kids[i]!, true);
        if (hit.nodeType === Node.TEXT_NODE || hit !== kids[i]) return hit;
      }
      return kids[kids.length - 1]!;
    }
    for (let i = 0; i < kids.length; i++) {
      const hit = deepestText(kids[i]!, false);
      if (hit.nodeType === Node.TEXT_NODE || hit !== kids[i]) return hit;
    }
    return kids[0]!;
  }

  const first = els[0]!;
  const last = els[els.length - 1]!;
  const startNode = deepestText(first, false);
  const endNode = deepestText(last, true);
  const range = document.createRange();
  try {
    if (startNode.nodeType === Node.TEXT_NODE) {
      range.setStart(startNode, 0);
    } else {
      range.setStart(first, 0);
    }
    if (endNode.nodeType === Node.TEXT_NODE) {
      range.setEnd(endNode, endNode.textContent?.length ?? 0);
    } else {
      range.setEnd(last, last.childNodes.length);
    }
  } catch {
    range.selectNodeContents(first);
  }
  sel.removeAllRanges();
  sel.addRange(range);
  first.focus?.({ preventScroll: true });
  return true;
}

/** Offscreen measure matching DocsEditableText pre-wrap layout. */
function measureDocsPlainTextHeight(
  content: string,
  widthPx: number,
  opts: {
    fontFamily?: DesignFontId | string;
    fontSize?: number;
    fontWeight?: number;
    fontStyle?: string;
    lineHeight?: number;
  },
): number {
  if (typeof document === "undefined") {
    const lh = (opts.lineHeight ?? 1.15) * (opts.fontSize ?? 11);
    const lines = Math.max(1, Math.ceil((content || "").length / 72));
    return lines * lh;
  }
  const el = document.createElement("div");
  const fontPx = designFontSizeCssPx(
    opts.fontSize,
    11,
    DOCS_SCREEN_TYPE_SCALE,
  );
  const lineBoxPx = designLineHeightCssPx(
    opts.fontSize,
    opts.lineHeight ?? 1.15,
    11,
    1.15,
    DOCS_SCREEN_TYPE_SCALE,
  );
  el.style.cssText = [
    "position:absolute",
    "left:-99999px",
    "top:0",
    "visibility:hidden",
    `width:${Math.max(40, widthPx)}px`,
    "white-space:pre-wrap",
    "word-break:break-word",
    `font-family:${fontStack(opts.fontFamily as DesignFontId | undefined)}`,
    `font-size:${fontPx}px`,
    `font-weight:${opts.fontWeight ?? 400}`,
    `font-style:${opts.fontStyle ?? "normal"}`,
    `line-height:${lineBoxPx}px`,
  ].join(";");
  el.textContent = content.length ? content : "\u00a0";
  document.body.appendChild(el);
  const h = el.getBoundingClientRect().height;
  document.body.removeChild(el);
  return Math.max(lineBoxPx, h);
}

function snapTextCut(content: string, cut: number): number {
  const c = Math.max(1, Math.min(content.length - 1, cut));
  const nl = content.lastIndexOf("\n", c);
  if (nl > c * 0.35) return nl + 1;
  const sp = content.lastIndexOf(" ", c);
  if (sp > c * 0.4) return sp + 1;
  return c;
}

/**
 * Split overflowing text so the head fits within maxH (page body budget).
 * Binary-searches cut points against an offscreen layout measure.
 */
function splitTextForPage(
  content: string,
  measuredH: number,
  maxH: number,
  widthPx?: number,
  style?: {
    fontFamily?: string;
    fontSize?: number;
    fontWeight?: number;
    fontStyle?: string;
    lineHeight?: number;
  },
): [string, string] {
  if (!content || measuredH <= maxH) return [content, ""];
  const w = widthPx ?? 600;
  const sty = style || {};

  let lo = 1;
  let hi = content.length - 1;
  let best = Math.floor(content.length * Math.max(0.2, Math.min(0.9, maxH / measuredH)));

  while (lo <= hi) {
    const mid = Math.floor((lo + hi) / 2);
    const cut = snapTextCut(content, mid);
    const head = content.slice(0, cut);
    if (!head.trim()) {
      lo = mid + 1;
      continue;
    }
    const h = measureDocsPlainTextHeight(head, w, sty);
    if (h <= maxH) {
      best = cut;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }

  best = snapTextCut(content, best);
  best = Math.max(1, Math.min(content.length - 1, best));
  const head = content.slice(0, best);
  const tail = content.slice(best);
  if (!tail.trim()) return [content, ""];
  // Ensure head actually fits; if not, force a smaller cut.
  if (measureDocsPlainTextHeight(head, w, sty) > maxH + 2 && best > 1) {
    const smaller = snapTextCut(content, Math.floor(best * 0.85));
    return [content.slice(0, smaller), content.slice(smaller)];
  }
  return [head, tail];
}

function isWrapFloatEmbed(block: DesignBlock): boolean {
  if (
    block.type !== "map-embed" &&
    block.type !== "asset-embed" &&
    block.type !== "analysis-embed" &&
    block.type !== "map-chrome"
  ) {
    return false;
  }
  return normalizeDocsEmbedFlow(block.textWrap) === "wrap";
}

function isBreakEmbed(block: DesignBlock): boolean {
  if (
    block.type !== "map-embed" &&
    block.type !== "asset-embed" &&
    block.type !== "analysis-embed" &&
    block.type !== "map-chrome"
  ) {
    return false;
  }
  return normalizeDocsEmbedFlow(block.textWrap) === "break";
}

function sameDocsTextStyle(
  a: Extract<DesignBlock, { type: "text" }>,
  b: Extract<DesignBlock, { type: "text" }>,
): boolean {
  const listA = a.listStyle && a.listStyle !== "none" ? a.listStyle : "none";
  const listB = b.listStyle && b.listStyle !== "none" ? b.listStyle : "none";
  if (listA !== "none" || listB !== "none") return false;
  return (
    a.role === b.role &&
    a.fontFamily === b.fontFamily &&
    a.fontSize === b.fontSize &&
    a.fontWeight === b.fontWeight &&
    a.fontStyle === b.fontStyle &&
    a.underline === b.underline &&
    a.color === b.color &&
    a.highlight === b.highlight &&
    a.align === b.align &&
    a.lineHeight === b.lineHeight &&
    (a.indent ?? 0) === (b.indent ?? 0)
  );
}

/**
 * Rejoin page-overflow shards only (`pageContinue`). Intentional Enter
 * paragraphs must stay separate — merging them made Tab/Enter feel broken.
 */
function mergeAdjacentDocsTextBlocks(blocks: DesignBlock[]): DesignBlock[] {
  const out: DesignBlock[] = [];
  for (const b of blocks) {
    const prev = out[out.length - 1];
    if (
      prev?.type === "text" &&
      b.type === "text" &&
      b.pageContinue &&
      sameDocsTextStyle(prev, b)
    ) {
      const left = prev.content || "";
      const right = b.content || "";
      const content = left + right;
      const leftSpans = normalizeWorkflowContent(left, prev.spans).spans;
      const rightSpans = normalizeWorkflowContent(right, b.spans).spans.map(
        (s) => ({
          ...s,
          start: s.start + left.length,
          end: s.end + left.length,
        }),
      );
      const leftRuns = prev.styleRuns || [];
      const rightRuns = (b.styleRuns || []).map((r) => ({
        ...r,
        start: r.start + left.length,
        end: r.end + left.length,
      }));
      out[out.length - 1] = {
        ...prev,
        content,
        pageContinue: undefined,
        spans: rematchWorkflowSpans(content, [...leftSpans, ...rightSpans]),
        styleRuns: [...leftRuns, ...rightRuns].filter((r) => r.end > r.start),
      };
      continue;
    }
    // Drop empty text sandwiches between embeds (they inflate gaps).
    if (
      b.type === "text" &&
      !(b.content || "").trim() &&
      out.length > 0 &&
      isDocsEmbedBlock(out[out.length - 1]!)
    ) {
      continue;
    }
    out.push(b);
  }
  // Trailing empty text after an embed
  while (
    out.length > 1 &&
    out[out.length - 1]!.type === "text" &&
    !((out[out.length - 1] as Extract<DesignBlock, { type: "text" }>).content || "").trim() &&
    isDocsEmbedBlock(out[out.length - 2]!)
  ) {
    out.pop();
  }
  return out;
}

type DocsPaintHost = HTMLElement & { __docsPaint?: string };

/**
 * The only writer of Docs paragraph text on screen. It paints model content
 * and style runs; nothing reads the text back out as content.
 */
function writeDocsText(
  el: HTMLElement,
  content: string,
  runs: DesignTextStyleRun[] | undefined,
  keepSelection = true,
): boolean {
  const host = el as DocsPaintHost;
  const sig = `${content}\u0000${JSON.stringify(runs || [])}`;
  if (host.__docsPaint === sig && (el.textContent || "") === content) {
    return false;
  }
  let keep: { start: number; end: number } | null = null;
  if (keepSelection) {
    const sel = window.getSelection();
    if (
      sel &&
      sel.rangeCount > 0 &&
      sel.anchorNode &&
      sel.focusNode &&
      el.contains(sel.anchorNode) &&
      el.contains(sel.focusNode)
    ) {
      keep = selectionOffsetsInElement(el);
    }
  }
  if (runs?.length) {
    fillPlainStyledText(el, content, runs, DOCS_SCREEN_TYPE_SCALE);
  } else {
    el.textContent = content;
  }
  host.__docsPaint = sig;
  if (keep) {
    setSelectionOffsets(
      el,
      Math.min(keep.start, content.length),
      Math.min(keep.end, content.length),
    );
  }
  return true;
}

/** Newer-than-saved text for a paragraph while typing waits on its timer. */
const DocsLiveTextContext = createContext<
  (id: string) => Extract<DesignBlock, { type: "text" }> | null
>(() => null);

function isDocsEmbedBlock(block: DesignBlock): boolean {
  return (
    block.type === "map-embed" ||
    block.type === "asset-embed" ||
    block.type === "analysis-embed" ||
    block.type === "map-chrome"
  );
}

/** Module clipboard for Docs embeds (survives remount within the tab session). */
let docsEmbedClipboard: DesignBlock | null = null;

function plainTextOffsetInElement(root: HTMLElement, target: Node, offset: number) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let total = 0;
  let node = walker.nextNode();
  while (node) {
    const len = (node.textContent || "").length;
    if (node === target) return total + Math.max(0, Math.min(offset, len));
    total += len;
    node = walker.nextNode();
  }
  return total;
}

type Props = {
  doc: DesignDocument;
  blocks: DesignBlock[];
  embedMaps: MapBlock[];
  embedAssets: PlaceholderBlock[];
  mapOverlays?: import("@/components/workspace/WorkspaceMapView").MapOverlay[];
  showMapLabels?: boolean;
  hideOutsideStudyArea?: boolean;
  pageRef: RefObject<HTMLDivElement | null>;
  selectedId: string | null;
  onSelectedId: (id: string | null) => void;
  onChangeBlocks: (
    blocks: DesignBlock[],
    opts?: { coalesce?: boolean },
  ) => void;
  /** Bumped on undo/redo so focused editors re-sync from the model. */
  historyEpoch?: number;
  onChangeView: (patch: Partial<DesignViewState>) => void;
  onToast: (msg: string) => void;
  studyArea?: Record<string, unknown> | null;
  savedMapViews?: SavedMapView[];
  dynamicCtx?: DynamicTextContext;
  /** Project setting — show live word count corner badge. Default true. */
  showWordCount?: boolean;
  /** Project setting — browser spell check on Docs text. Default true. */
  spellCheckEnabled?: boolean;
  /** Hide corner badge while workflow lock/status occupies the corner. */
  hideWordCountForWorkflow?: boolean;
  wordCountOpen?: boolean;
  onWordCountOpenChange?: (open: boolean) => void;
  previewAssetRows?: Record<string, Record<string, unknown>[]>;
  projectId?: string;
  workflowCaptureKey?: string | null;
  workflowMapAutoFit?: boolean;
  exportModeForced?: boolean;
  /** Version History — view the page, no typing or embed chrome. */
  readOnly?: boolean;
  geojsonByLayer?: Record<string, FeatureCollection | undefined>;
  onOpenAssetEdit?: (blockId: string) => void;
  /** Open Docs embed options side pane (map / image / chart / table). */
  onOpenEmbedOptions?: (
    blockId: string,
    section?: "size" | "caption" | "adjust",
  ) => void;
  /** Fired when Docs header/footer editing starts or ends (for StyleToolbar). */
  onEditingChromeChange?: (kind: "header" | "footer" | null) => void;
  /** Visible page (1-based) while scrolling — for page background scope. */
  onVisiblePageChange?: (page: number) => void;
  /** Q-adjust map camera (same as Frame / Presentation). */
  mapAdjustId?: string | null;
  onMapAdjustId?: (id: string | null) => void;
  /**
   * Live Docs text selection for StyleToolbar (selection-scoped typography).
   * `allText` is set by Ctrl/Cmd+A (text only; embeds stay put).
   */
  docsSelectionRef?: RefObject<{
    selection: DocsTextSelection | null;
    allText: boolean;
    caret: { blockId: string; offset: number } | null;
    typingFont: {
      blockId: string;
      offset?: number;
      fontFamily?: DesignFontId;
      fontSize?: number;
    } | null;
  } | null>;
  /** Point size at the caret or selection. Null when the selection mixes sizes. */
  onShownFontSize?: (size: number | null) => void;
  /** Parent calls `current.insertEmbed(block)` to insert at text caret (splits paragraph). */
  docsInsertRef?: RefObject<{
    insertEmbed: (block: DesignBlock) => void;
    openLinkEditor: () => void;
    insertTextAtCaret: (text: string) => void;
    insertCitationUse: (
      citation: import("@/lib/design-document").DesignCitation,
      index1Based: number,
      mode?: import("@/lib/design-document").CitationUseMode,
    ) => void;
    /** Save typed text still waiting on the typing timer. */
    flushTyping: () => void;
  } | null>;
  /** Docs citation library (Works Cited render). */
  citations?: import("@/lib/design-document").DesignCitation[];
  /** Ids published on the Works Cited page. */
  worksCitedIds?: string[];
  citationStyle?: import("@/lib/design-document").CitationStyleId;
};

function estimateHeight(
  block: DesignBlock,
  textAfterGap = DOCS_PARA_AFTER,
): number {
  if (block.type === "text") {
    const lh = designLineHeightCssPx(
      block.fontSize,
      block.lineHeight ?? 1.15,
      11,
      1.15,
      DOCS_SCREEN_TYPE_SCALE,
    );
    const lines = Math.max(
      1,
      (block.content || "").split("\n").reduce((n, line) => {
        // Rough wrap estimate for empty / short lines
        const chars = Math.max(1, line.length);
        return n + Math.max(1, Math.ceil(chars / 72));
      }, 0),
    );
    // Include after-spacing so packing matches measured outer height.
    return Math.max(22, lines * lh + 4) + textAfterGap;
  }
  if (block.type === "asset-embed" || block.type === "map-embed") {
    if (block.type === "asset-embed" && block.docsFullPage) {
      return Math.max(200, block.frame?.height || 1056);
    }
    const h = block.frame?.height || (block.type === "map-embed" ? 220 : 180);
    return h + (block.showCaption === false ? 8 : 28) + 16;
  }
  if (block.type === "works-cited") {
    return Math.max(80, block.frame?.height || 200);
  }
  return 220;
}

export function DesignDocsEditor(props: Props) {
  const {
    doc,
    blocks,
    embedMaps,
    embedAssets,
    mapOverlays = [],
    showMapLabels = true,
    hideOutsideStudyArea = false,
    pageRef,
    selectedId,
    onSelectedId,
    onChangeBlocks,
    historyEpoch = 0,
    onChangeView,
    onToast,
    studyArea = null,
    savedMapViews = [],
    dynamicCtx = { projectName: "" },
    showWordCount = true,
    spellCheckEnabled = true,
    hideWordCountForWorkflow = false,
    wordCountOpen = false,
    onWordCountOpenChange,
    previewAssetRows = {},
    projectId,
    workflowCaptureKey = null,
    workflowMapAutoFit = false,
    exportModeForced = false,
    readOnly = false,
    geojsonByLayer = {},
    onOpenAssetEdit,
    onOpenEmbedOptions,
    onEditingChromeChange,
    onVisiblePageChange,
    mapAdjustId = null,
    docsSelectionRef,
    docsInsertRef,
    onShownFontSize,
    citations = [],
    worksCitedIds = [],
    citationStyle = "apa",
  } = props;

  const worksCitedCitations = useMemo(
    () => citationsForWorksCitedPage(citations, worksCitedIds, citationStyle),
    [citations, worksCitedIds, citationStyle],
  );

  const view = doc.view;
  const zoom = exportModeForced ? 1 : view.zoom || 1;
  const pageW = doc.pageWidth;
  const pageH = doc.pageHeight;
  const inset = view.inset;
  const innerW = Math.max(120, pageW - inset * 2);
  const paraSpacingOn = view.docsParagraphSpacing !== false;
  /** Visual after-spacing; included in measured heights — do not add again when packing. */
  const textAfterGap = paraSpacingOn ? DOCS_PARA_AFTER : BLOCK_GAP;

  const [heights, setHeights] = useState<Record<string, number>>({});
  const [currentPage, setCurrentPage] = useState(1);
  const [allTextSelected, setAllTextSelected] = useState(false);
  const allTextSelectedRef = useRef(false);
  allTextSelectedRef.current = allTextSelected;
  const [focusTextId, setFocusTextId] = useState<string | null>(null);
  const lastCaretRef = useRef<{ blockId: string; offset: number } | null>(null);
  const citationStyleRef = useRef(citationStyle);
  citationStyleRef.current = citationStyle;
  const [editingChrome, setEditingChrome] = useState<"header" | "footer" | null>(
    null,
  );
  const [editingChromePage, setEditingChromePage] = useState(0);
  /** Ctrl+A in header/footer — highlights text + page number; styles already sync via view.*Style. */
  const [chromeAllSelected, setChromeAllSelected] = useState(false);
  /** Measured chrome content heights so body padding clears the overlay. */
  const [chromeMeasuredH, setChromeMeasuredH] = useState({
    header: 0,
    footer: 0,
  });
  const [chromeMenu, setChromeMenu] = useState<
    null | "main" | "page-numbers" | "format"
  >(null);
  const [pendingRemoveId, setPendingRemoveId] = useState<string | null>(null);
  const [findOpen, setFindOpen] = useState(false);
  const [findQuery, setFindQuery] = useState("");
  const [findMatchCount, setFindMatchCount] = useState(0);
  const [findMatchIndex, setFindMatchIndex] = useState(-1);
  const [linkUi, setLinkUi] = useState<DocsLinkUiState | null>(null);
  const pendingRemoveIdRef = useRef<string | null>(null);
  pendingRemoveIdRef.current = pendingRemoveId;
  const scrollRef = useRef<HTMLDivElement>(null);
  const findInputRef = useRef<HTMLInputElement>(null);
  const findMatchIndexRef = useRef(-1);
  const observers = useRef<Map<string, ResizeObserver>>(new Map());
  const chromePanelRef = useRef<HTMLDivElement>(null);
  const lastPointerRef = useRef<{ x: number; y: number } | null>(null);
  /**
   * The document as the user sees it right now. Typing writes here first and
   * reaches `onChangeBlocks` on a short timer; every other edit reads from here.
   */
  const blocksRef = useRef(blocks);
  const typingDirtyRef = useRef(false);
  const typingTimerRef = useRef<number | null>(null);
  const pendingCaretRef = useRef<DocsPoint | null>(null);
  const onChangeBlocksRef = useRef(onChangeBlocks);
  useLayoutEffect(() => {
    onChangeBlocksRef.current = onChangeBlocks;
    if (!typingDirtyRef.current) blocksRef.current = blocks;
  });

  function commitBlocks(
    next: DesignBlock[],
    opts?: { coalesce?: boolean },
  ) {
    if (typingTimerRef.current) {
      window.clearTimeout(typingTimerRef.current);
      typingTimerRef.current = null;
    }
    typingDirtyRef.current = false;
    blocksRef.current = next;
    onChangeBlocksRef.current(next, opts);
  }

  /** Save typed text that is still on the short typing timer. */
  function flushTyping() {
    if (!typingDirtyRef.current) return;
    commitBlocks(blocksRef.current, { coalesce: true });
  }

  const readLiveText = useCallback((id: string) => {
    if (!typingDirtyRef.current) return null;
    const b = blocksRef.current.find((x) => x.id === id);
    return b && b.type === "text" ? b : null;
  }, []);

  // Undo / redo replace the document. Nothing typed before it may come back.
  useLayoutEffect(() => {
    if (typingTimerRef.current) {
      window.clearTimeout(typingTimerRef.current);
      typingTimerRef.current = null;
    }
    typingDirtyRef.current = false;
    blocksRef.current = blocks;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [historyEpoch]);

  /** After a structural edit re-renders, put the caret where the edit left it. */
  useLayoutEffect(() => {
    const p = pendingCaretRef.current;
    if (!p) return;
    const el = scrollRef.current?.querySelector<HTMLElement>(
      `[data-docs-text][data-editable][data-block-id="${p.blockId}"]`,
    );
    if (!el) return;
    pendingCaretRef.current = null;
    const len = (el.textContent || "").length;
    if (document.activeElement !== el) el.focus({ preventScroll: true });
    const off = Math.max(0, Math.min(p.offset, len));
    setSelectionOffsets(el, off, off);
    lastCaretRef.current = { blockId: p.blockId, offset: off };
  });

  useEffect(() => {
    const flush = () => flushTyping();
    window.addEventListener("pagehide", flush, true);
    return () => {
      window.removeEventListener("pagehide", flush, true);
      flushTyping();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Editable paragraph that owns this event, or null for chrome / embeds. */
  function docsEventHost(target: EventTarget | null): HTMLElement | null {
    const t = target instanceof Node ? target : null;
    const el = (t instanceof HTMLElement ? t : t?.parentElement)?.closest?.(
      "[data-docs-text][data-editable]",
    ) as HTMLElement | null;
    if (!el || !scrollRef.current?.contains(el)) return null;
    return el;
  }

  function targetRangeOf(e: InputEvent): DocsRange | null {
    try {
      const r = e.getTargetRanges?.()[0];
      if (!r) return null;
      const a = docsPointFrom(r.startContainer, r.startOffset);
      const b = docsPointFrom(r.endContainer, r.endOffset);
      return a && b ? orderDocsRange(a, b) : null;
    } catch {
      return null;
    }
  }

  /**
   * Every text change goes through here. The browser never edits the page;
   * the model changes and the page is painted from it.
   */
  function onDocsBeforeInput(e: InputEvent) {
    if (!docsEventHost(e.target)) return;
    const type = e.inputType || "";
    if (type === "insertCompositionText" || e.isComposing) return;
    e.preventDefault();
    if (readOnly) return;
    const range = docsModelSelection();
    if (!range) return;
    if (type === "insertText") {
      if (e.data) docsInsertText(range, e.data);
      return;
    }
    if (type === "insertReplacementText") {
      const text = e.dataTransfer?.getData("text/plain") ?? e.data ?? "";
      docsInsertText(targetRangeOf(e) ?? range, text);
      return;
    }
    if (type === "insertLineBreak") {
      docsInsertText(range, "\n");
      return;
    }
    if (type === "insertParagraph") {
      docsSplitParagraph(range);
      return;
    }
    if (type.startsWith("delete") && type !== "deleteByDrag") {
      docsDelete(
        range,
        type.includes("Forward") ? "forward" : "backward",
        targetRangeOf(e),
      );
    }
  }

  const dragRef = useRef<{
    x: number;
    y: number;
    anchor: DocsPoint;
    active: boolean;
  } | null>(null);

  function docsTextEl(blockId: string): HTMLElement | null {
    return (
      scrollRef.current?.querySelector<HTMLElement>(
        `[data-docs-text][data-block-id="${CSS.escape(blockId)}"]`,
      ) ?? null
    );
  }

  /** Map a character offset to the text node the browser selection speaks. */
  function nodeAtOffset(
    el: HTMLElement,
    offset: number,
  ): { node: Node; offset: number } | null {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let pos = 0;
    let last: Text | null = null;
    const target = Math.max(0, offset);
    let node = walker.nextNode() as Text | null;
    while (node) {
      last = node;
      if (pos + node.data.length >= target) {
        return { node, offset: Math.min(node.data.length, target - pos) };
      }
      pos += node.data.length;
      node = walker.nextNode() as Text | null;
    }
    if (last) return { node: last, offset: last.data.length };
    return { node: el, offset: 0 };
  }

  function clearDocsRangeHighlight() {
    try {
      CSS.highlights?.delete("docs-range");
    } catch {
      /* Highlight API missing */
    }
  }

  /** Blue wash for a highlight that crosses paragraphs. Same-paragraph uses the browser's. */
  function paintDocsRangeHighlight(anchor: DocsPoint, focus: DocsPoint) {
    clearDocsRangeHighlight();
    if (anchor.blockId === focus.blockId || typeof Highlight === "undefined") return;
    const root = scrollRef.current;
    if (!root) return;
    const ordered = orderDocsRange(anchor, focus);
    const ranges: Range[] = [];
    let started = false;
    for (const block of blocksRef.current) {
      if (block.type !== "text") continue;
      const isFrom = block.id === ordered.from.blockId;
      const isTo = block.id === ordered.to.blockId;
      if (!started && !isFrom) continue;
      started = true;
      const el = docsTextEl(block.id);
      if (el) {
        const start = isFrom ? ordered.from.offset : 0;
        const end = isTo ? ordered.to.offset : (el.textContent || "").length;
        if (end > start) {
          const a = nodeAtOffset(el, start);
          const b = nodeAtOffset(el, end);
          if (a && b) {
            const range = document.createRange();
            try {
              range.setStart(a.node, a.offset);
              range.setEnd(b.node, b.offset);
              ranges.push(range);
            } catch {
              /* detached */
            }
          }
        }
      }
      if (isTo) break;
    }
    if (!ranges.length) return;
    try {
      CSS.highlights.set("docs-range", new Highlight(...ranges));
    } catch {
      /* ignore */
    }
  }

  function selectDocsPoints(anchor: DocsPoint, focus: DocsPoint) {
    const aEl = docsTextEl(anchor.blockId);
    const bEl = docsTextEl(focus.blockId);
    if (!aEl || !bEl) return;
    const a = nodeAtOffset(aEl, anchor.offset);
    const b = nodeAtOffset(bEl, focus.offset);
    const sel = window.getSelection();
    if (!a || !b || !sel) return;
    try {
      sel.setBaseAndExtent(a.node, a.offset, b.node, b.offset);
    } catch {
      return;
    }
    lastCaretRef.current = focus;
    paintDocsRangeHighlight(anchor, focus);
  }

  function placeDocsCaret(p: DocsPoint) {
    clearDocsRangeHighlight();
    const el =
      scrollRef.current?.querySelector<HTMLElement>(
        `[data-docs-text][data-editable][data-block-id="${CSS.escape(p.blockId)}"]`,
      ) ?? docsTextEl(p.blockId);
    if (!el) return;
    if (document.activeElement !== el) el.focus({ preventScroll: true });
    const len = (el.textContent || "").length;
    const off = Math.max(0, Math.min(p.offset, len));
    setSelectionOffsets(el, off, off);
    lastCaretRef.current = { blockId: p.blockId, offset: off };
    const root = scrollRef.current;
    if (root) scrollDocsToRevealCaret(root, { margin: 28 });
  }

  function neighborTextBlock(id: string, dir: -1 | 1) {
    const list = blocksRef.current;
    let i = list.findIndex((b) => b.id === id);
    if (i < 0) return null;
    i += dir;
    while (i >= 0 && i < list.length) {
      const block = list[i];
      if (block?.type === "text") return block;
      i += dir;
    }
    return null;
  }

  function caretClientX(): number {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return 0;
    const range = sel.getRangeAt(0).cloneRange();
    range.collapse(true);
    const rect = range.getClientRects()[0];
    if (rect) return rect.left;
    const host = docsEventHost(sel.focusNode);
    return host?.getBoundingClientRect().left ?? 0;
  }

  /** A one-line paragraph is both the first and the last line, so Up and Down leave it. */
  function caretOnLineEdge(el: HTMLElement, edge: "first" | "last"): boolean {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return true;
    const range = sel.getRangeAt(0).cloneRange();
    range.collapse(true);
    const rect = range.getClientRects()[0];
    if (!rect || rect.height < 1) return true;
    const box = el.getBoundingClientRect();
    const line = parseFloat(getComputedStyle(el).lineHeight) || rect.height;
    if (edge === "first") return rect.top <= box.top + line * 0.45;
    return rect.bottom >= box.bottom - line * 0.45;
  }

  function pointInTextBlock(
    blockId: string,
    clientX: number,
    edge: "top" | "bottom",
  ): DocsPoint {
    const el = docsTextEl(blockId);
    const block = blocksRef.current.find((b) => b.id === blockId);
    const len = block && block.type === "text" ? textLength(block) : 0;
    if (!el) return { blockId, offset: edge === "top" ? 0 : len };
    const box = el.getBoundingClientRect();
    const y =
      edge === "top"
        ? Math.min(box.bottom - 1, box.top + 3)
        : Math.max(box.top + 1, box.bottom - 3);
    const x = Math.min(Math.max(clientX, box.left + 1), Math.max(box.left + 1, box.right - 1));
    const hit = (
      document as Document & {
        caretRangeFromPoint?: (x: number, y: number) => Range | null;
      }
    ).caretRangeFromPoint?.(x, y);
    if (hit && el.contains(hit.startContainer)) {
      const p = docsPointFrom(hit.startContainer, hit.startOffset);
      if (p && p.blockId === blockId) return p;
    }
    return { blockId, offset: edge === "top" ? 0 : len };
  }

  /** Paragraph and offset under the pointer, including the gap between paragraphs. */
  function pointFromClient(x: number, y: number): DocsPoint | null {
    const root = scrollRef.current;
    if (!root) return null;
    const doc = document as Document & {
      caretRangeFromPoint?: (x: number, y: number) => Range | null;
    };
    const direct = doc.caretRangeFromPoint?.(x, y);
    if (direct) {
      const p = docsPointFrom(direct.startContainer, direct.startOffset);
      if (p) return p;
    }
    const hosts = [
      ...root.querySelectorAll<HTMLElement>("[data-docs-text][data-block-id]"),
    ];
    let best: HTMLElement | null = null;
    let bestDist = Infinity;
    for (const el of hosts) {
      const rect = el.getBoundingClientRect();
      const dy = y < rect.top ? rect.top - y : y > rect.bottom ? y - rect.bottom : 0;
      if (dy < bestDist) {
        bestDist = dy;
        best = el;
      }
    }
    if (!best || bestDist > 48) return null;
    const id = best.getAttribute("data-block-id");
    if (!id) return null;
    const rect = best.getBoundingClientRect();
    const cy = Math.min(Math.max(y, rect.top + 1), Math.max(rect.top + 1, rect.bottom - 1));
    const cx = Math.min(Math.max(x, rect.left + 1), Math.max(rect.left + 1, rect.right - 1));
    const again = doc.caretRangeFromPoint?.(cx, cy);
    if (again) {
      const p = docsPointFrom(again.startContainer, again.startOffset);
      if (p) return p;
    }
    const len = (best.textContent || "").length;
    return { blockId: id, offset: y > (rect.top + rect.bottom) / 2 ? len : 0 };
  }

  /**
   * Arrow keys move within a paragraph on their own. At the first or last line,
   * or the start or end of the paragraph, they step into the next one.
   * Shift keeps the highlight and grows it.
   */
  function moveDocsCaret(e: KeyboardEvent): boolean {
    const key = e.key;
    if (
      key !== "ArrowLeft" &&
      key !== "ArrowRight" &&
      key !== "ArrowUp" &&
      key !== "ArrowDown"
    ) {
      return false;
    }
    if (e.altKey || e.ctrlKey || e.metaKey) return false;
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return false;
    if (!e.shiftKey && !sel.isCollapsed) {
      const range = docsModelSelection();
      if (range && range.from.blockId !== range.to.blockId) {
        e.preventDefault();
        placeDocsCaret(key === "ArrowLeft" || key === "ArrowUp" ? range.from : range.to);
        return true;
      }
      return false;
    }
    const focus = docsPointFrom(sel.focusNode, sel.focusOffset);
    if (!focus) return false;
    const block = blocksRef.current.find((b) => b.id === focus.blockId);
    if (!block || block.type !== "text") return false;
    const host = docsTextEl(focus.blockId);
    if (!host) return false;
    const len = textLength(block);
    let dest: DocsPoint | null = null;
    if (key === "ArrowLeft" && focus.offset <= 0) {
      const prev = neighborTextBlock(focus.blockId, -1);
      if (!prev || prev.type !== "text") return false;
      dest = { blockId: prev.id, offset: textLength(prev) };
    } else if (key === "ArrowRight" && focus.offset >= len) {
      const next = neighborTextBlock(focus.blockId, 1);
      if (!next || next.type !== "text") return false;
      dest = { blockId: next.id, offset: 0 };
    } else if (key === "ArrowUp" && caretOnLineEdge(host, "first")) {
      const prev = neighborTextBlock(focus.blockId, -1);
      if (!prev) return false;
      dest = pointInTextBlock(prev.id, caretClientX(), "bottom");
    } else if (key === "ArrowDown" && caretOnLineEdge(host, "last")) {
      const next = neighborTextBlock(focus.blockId, 1);
      if (!next) return false;
      dest = pointInTextBlock(next.id, caretClientX(), "top");
    } else {
      return false;
    }
    e.preventDefault();
    if (e.shiftKey) {
      const anchor = docsPointFrom(sel.anchorNode, sel.anchorOffset) ?? focus;
      selectDocsPoints(anchor, dest);
    } else {
      placeDocsCaret(dest);
    }
    return true;
  }

  function onDocsPointerDown(e: PointerEvent) {
    if (e.button !== 0 || readOnly) return;
    const node = e.target instanceof Node ? e.target : null;
    const el = node instanceof HTMLElement ? node : node?.parentElement;
    if (!el?.closest?.("[data-docs-text]") || el.closest("button, a, input, textarea")) return;
    if (!scrollRef.current?.contains(el)) return;
    if (e.detail >= 2) return;
    const pt = pointFromClient(e.clientX, e.clientY);
    if (!pt) return;
    if (e.shiftKey) {
      const sel = window.getSelection();
      const anchor =
        (sel && sel.rangeCount
          ? docsPointFrom(sel.anchorNode, sel.anchorOffset)
          : null) ?? lastCaretRef.current;
      if (!anchor) return;
      e.preventDefault();
      clearAllTextSelection();
      selectDocsPoints(anchor, pt);
      return;
    }
    clearDocsRangeHighlight();
    dragRef.current = { x: e.clientX, y: e.clientY, anchor: pt, active: false };
  }

  function onDocsPointerMove(e: PointerEvent) {
    const drag = dragRef.current;
    if (!drag || (e.buttons & 1) === 0) return;
    if (!drag.active) {
      if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 4) return;
      drag.active = true;
      clearAllTextSelection();
    }
    const pt = pointFromClient(e.clientX, e.clientY);
    if (!pt) return;
    const anchor = drag.anchor;
    selectDocsPoints(anchor, pt);
    // The browser extends its own highlight after this event. Put ours back.
    requestAnimationFrame(() => {
      if (dragRef.current?.active) selectDocsPoints(anchor, pt);
    });
  }

  function onDocsPointerUp() {
    dragRef.current = null;
  }

  /** A selection across paragraphs may not raise beforeinput; handle those keys here. */
  function onDocsKeyDown(e: KeyboardEvent) {
    if (e.isComposing || readOnly) return;
    if (!docsEventHost(e.target)) return;
    if (moveDocsCaret(e)) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const range = docsModelSelection();
    if (!range || range.from.blockId === range.to.blockId) return;
    if (e.key === "Enter") {
      e.preventDefault();
      docsSplitParagraph(range);
    } else if (e.key === "Backspace" || e.key === "Delete") {
      e.preventDefault();
      docsDelete(range, e.key === "Delete" ? "forward" : "backward", null);
    } else if (e.key.length === 1) {
      e.preventDefault();
      docsInsertText(range, e.key);
    }
  }

  function onDocsPaste(e: ClipboardEvent) {
    if (!docsEventHost(e.target)) return;
    e.preventDefault();
    e.stopPropagation();
    if (readOnly) return;
    const plain =
      e.clipboardData?.getData("text/plain") ||
      e.clipboardData?.getData("text") ||
      "";
    const range = docsModelSelection();
    if (!range || !plain) return;
    flushTyping();
    clearAllTextSelection();
    if (range.from.blockId === range.to.blockId) {
      pasteTextIntoBlock(range.from.blockId, plain, range.from.offset, range.to.offset);
      return;
    }
    const cleared = collapseDocsRange(range);
    if (!cleared) return;
    pasteTextIntoBlock(
      cleared.caret.blockId,
      plain,
      cleared.caret.offset,
      cleared.caret.offset,
      cleared.blocks,
    );
  }

  function onDocsCut(e: ClipboardEvent) {
    if (!docsEventHost(e.target)) return;
    const range = docsModelSelection();
    if (!range || sameDocsPoint(range.from, range.to)) return;
    e.preventDefault();
    e.stopPropagation();
    e.clipboardData?.setData("text/plain", window.getSelection()?.toString() || "");
    if (readOnly) return;
    docsDelete(range, "backward", null);
  }

  /** IME text is composed natively, then replaced by one model insert. */
  const composingRef = useRef<{ range: DocsRange; host: HTMLElement } | null>(
    null,
  );
  function onDocsCompositionStart(e: CompositionEvent) {
    const host = docsEventHost(e.target);
    const range = docsModelSelection();
    if (!host || !range) return;
    flushTyping();
    composingRef.current = { range, host };
    host.setAttribute("data-docs-composing", "1");
  }
  function onDocsCompositionEnd(e: CompositionEvent) {
    const started = composingRef.current;
    composingRef.current = null;
    if (!started) return;
    started.host.removeAttribute("data-docs-composing");
    const block = blocksRef.current.find(
      (b) => b.id === started.host.getAttribute("data-block-id"),
    );
    if (block?.type === "text") {
      (started.host as DocsPaintHost).__docsPaint = undefined;
      writeDocsText(
        started.host,
        normalizeWorkflowContent(block.content, block.spans).content,
        block.styleRuns,
        false,
      );
    }
    if (e.data && !readOnly) docsInsertText(started.range, e.data);
  }

  const docsInputHandlersRef = useRef({
    onDocsBeforeInput,
    onDocsKeyDown,
    onDocsPaste,
    onDocsCut,
    onDocsCompositionStart,
    onDocsCompositionEnd,
    onDocsPointerDown,
    onDocsPointerMove,
    onDocsPointerUp,
  });
  useLayoutEffect(() => {
    docsInputHandlersRef.current = {
      onDocsBeforeInput,
      onDocsKeyDown,
      onDocsPaste,
      onDocsCut,
      onDocsCompositionStart,
      onDocsCompositionEnd,
      onDocsPointerDown,
      onDocsPointerMove,
      onDocsPointerUp,
    };
  });
  useEffect(() => {
    const root = scrollRef.current;
    if (!root) return;
    const h = docsInputHandlersRef;
    const beforeInput = (e: Event) => h.current.onDocsBeforeInput(e as InputEvent);
    const keyDown = (e: KeyboardEvent) => h.current.onDocsKeyDown(e);
    const paste = (e: ClipboardEvent) => h.current.onDocsPaste(e);
    const cut = (e: ClipboardEvent) => h.current.onDocsCut(e);
    const cStart = (e: CompositionEvent) => h.current.onDocsCompositionStart(e);
    const cEnd = (e: CompositionEvent) => h.current.onDocsCompositionEnd(e);
    const down = (e: PointerEvent) => h.current.onDocsPointerDown(e);
    const move = (e: PointerEvent) => h.current.onDocsPointerMove(e);
    const up = () => h.current.onDocsPointerUp();
    const selectStart = (e: Event) => {
      if (dragRef.current?.active) e.preventDefault();
    };
    root.addEventListener("beforeinput", beforeInput, true);
    root.addEventListener("keydown", keyDown, true);
    root.addEventListener("paste", paste, true);
    root.addEventListener("cut", cut, true);
    root.addEventListener("compositionstart", cStart, true);
    root.addEventListener("compositionend", cEnd, true);
    root.addEventListener("pointerdown", down, true);
    root.addEventListener("selectstart", selectStart, true);
    window.addEventListener("pointermove", move, true);
    window.addEventListener("pointerup", up, true);
    return () => {
      root.removeEventListener("beforeinput", beforeInput, true);
      root.removeEventListener("keydown", keyDown, true);
      root.removeEventListener("paste", paste, true);
      root.removeEventListener("cut", cut, true);
      root.removeEventListener("compositionstart", cStart, true);
      root.removeEventListener("compositionend", cEnd, true);
      root.removeEventListener("pointerdown", down, true);
      root.removeEventListener("selectstart", selectStart, true);
      window.removeEventListener("pointermove", move, true);
      window.removeEventListener("pointerup", up, true);
    };
  }, []);
  const selectedIdRef = useRef(selectedId);
  selectedIdRef.current = selectedId;
  const embedDragRef = useRef<{
    id: string;
    startX: number;
    startY: number;
    startOffsetX: number;
    moved: boolean;
  } | null>(null);
  const embedDropIndexRef = useRef<number | null>(null);
  const [embedDropIndex, setEmbedDropIndex] = useState<number | null>(null);
  /** Live horizontal offset while dragging an embed. */
  const [embedDragOffset, setEmbedDragOffset] = useState<{
    id: string;
    x: number;
  } | null>(null);

  const runFind = useCallback((query: string, direction: -1 | 0 | 1 = 0) => {
    const root = scrollRef.current;
    const normalized = query.trim().toLocaleLowerCase();
    if (!root || !normalized) {
      window.getSelection()?.removeAllRanges();
      findMatchIndexRef.current = -1;
      setFindMatchIndex(-1);
      setFindMatchCount(0);
      return;
    }

    const ranges: Range[] = [];
    root.querySelectorAll<HTMLElement>("[data-docs-text]").forEach((element) => {
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      let node = walker.nextNode();
      while (node) {
        const text = node.textContent || "";
        const haystack = text.toLocaleLowerCase();
        let from = 0;
        while (from <= haystack.length - normalized.length) {
          const at = haystack.indexOf(normalized, from);
          if (at < 0) break;
          const range = document.createRange();
          range.setStart(node, at);
          range.setEnd(node, at + normalized.length);
          ranges.push(range);
          from = at + Math.max(1, normalized.length);
        }
        node = walker.nextNode();
      }
    });

    setFindMatchCount(ranges.length);
    if (!ranges.length) {
      window.getSelection()?.removeAllRanges();
      findMatchIndexRef.current = -1;
      setFindMatchIndex(-1);
      return;
    }

    const current = findMatchIndexRef.current;
    const next =
      direction === 0
        ? 0
        : (Math.max(0, current) + direction + ranges.length) % ranges.length;
    const range = ranges[next]!;
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    range.startContainer.parentElement?.scrollIntoView({
      behavior: "smooth",
      block: "center",
      inline: "nearest",
    });
    findMatchIndexRef.current = next;
    setFindMatchIndex(next);
  }, []);

  useEffect(() => {
    function openDocsFind(event: KeyboardEvent) {
      if (
        !(event.ctrlKey || event.metaKey) ||
        event.key.toLocaleLowerCase() !== "f"
      ) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      setFindOpen(true);
      requestAnimationFrame(() => {
        findInputRef.current?.focus();
        findInputRef.current?.select();
      });
    }
    window.addEventListener("keydown", openDocsFind, true);
    return () => window.removeEventListener("keydown", openDocsFind, true);
  }, []);

  const pageNumberInHeader =
    Boolean(view.showPageNumber) && view.pageNumberPlacement === "header";
  const pageNumberInFooter =
    Boolean(view.showPageNumber) && view.pageNumberPlacement !== "header";

  const showHeaderChrome =
    Boolean(view.showHeader) ||
    editingChrome === "header" ||
    pageNumberInHeader;
  const showFooterChrome =
    Boolean(view.showFooter) ||
    pageNumberInFooter ||
    editingChrome === "footer";

  const measureRef = useCallback(
    (id: string) => (el: HTMLDivElement | null) => {
      const map = observers.current;
      const prev = map.get(id);
      if (prev) {
        prev.disconnect();
        map.delete(id);
      }
      if (!el) return;
      const ro = new ResizeObserver((entries) => {
        const entry = entries[0];
        if (!entry) return;
        const h = measureBlockOuterHeight(entry.target as HTMLElement);
        if (typeof h === "number" && Number.isFinite(h)) {
          setHeights((cur) =>
            Math.abs((cur[id] || 0) - h) > 0.5 ? { ...cur, [id]: h } : cur,
          );
        }
      });
      ro.observe(el);
      map.set(id, ro);
      // Seed height immediately so Enter / insert don't pack with a stale estimate.
      const seed = measureBlockOuterHeight(el);
      setHeights((cur) =>
        Math.abs((cur[id] || 0) - seed) > 0.5 ? { ...cur, [id]: seed } : cur,
      );
    },
    [],
  );

  useLayoutEffect(() => {
    return () => {
      observers.current.forEach((ro) => ro.disconnect());
      observers.current.clear();
    };
  }, []);

  useEffect(() => {
    if (!editingChrome) {
      const id = window.setTimeout(() => setChromeMenu(null), 0);
      return () => window.clearTimeout(id);
    }
    function onPointerDown(e: PointerEvent) {
      const t = e.target as HTMLElement;
      if (chromePanelRef.current?.contains(t)) return;
      if (t.closest?.("[data-design-chrome]")) return;
      const page = t.closest?.("[data-docs-page]");
      if (page && t.closest?.("[data-docs-chrome]")) return;
      setEditingChrome(null);
      setChromeMenu(null);
      if (
        editingChrome === "header" &&
        !(view.headerText || "").trim() &&
        !pageNumberInHeader
      ) {
        onChangeView({ showHeader: false });
      }
      if (
        editingChrome === "footer" &&
        !(view.footerText || "").trim() &&
        !pageNumberInFooter
      ) {
        onChangeView({ showFooter: false });
      }
    }
    window.addEventListener("pointerdown", onPointerDown);
    return () => window.removeEventListener("pointerdown", onPointerDown);
  }, [
    editingChrome,
    onChangeView,
    view.footerText,
    view.headerText,
    pageNumberInHeader,
    pageNumberInFooter,
  ]);

  const headerMarginPx = Math.max(8, (view.headerMarginIn ?? 0.5) * INCH_PX);
  const footerMarginPx = Math.max(8, (view.footerMarginIn ?? 0.5) * INCH_PX);

  /** Body column height inside page margins (matches default pads; chrome can grow pads further). */
  const usableHeight = Math.max(
    80,
    pageH -
      Math.max(inset, headerMarginPx + 4) -
      Math.max(inset, footerMarginPx + 4),
  );

  /** Split text blocks that overflow the remaining page body so content flows to the next page. */
  const splitGuard = useRef(false);
  /** After paste / overflow, keep chasing the caret onto the last continuation shard. */
  const followCaretToSplitTailRef = useRef(false);
  /** While resizing an embed, keep its screen Y stable (no page jerk). */
  const embedScrollAnchorRef = useRef<{ id: string; top: number } | null>(
    null,
  );
  useLayoutEffect(() => {
    if (splitGuard.current) return;
    // Typed text still on the timer is newer than `blocks`. Save it first;
    // that save runs this split again on the new blocks.
    if (typingDirtyRef.current) {
      flushTyping();
      return;
    }

    let working = [...blocks];
    let changed = false;
    let caretFollowId: string | null = null;
    let caretFollowOffset = 0;
    /** Local height overrides — head keeps the old id but must not keep the full paste height. */
    const heightOverride: Record<string, number> = {};

    const focusedEl = document.activeElement as HTMLElement | null;
    const textEl = focusedEl?.closest?.(
      "[data-docs-text][data-block-id]",
    ) as HTMLElement | null;
    const focusedBlockId = textEl?.getAttribute("data-block-id") || null;

    let focusedCaretOff: number | null = null;
    let typingAtEnd = false;
    if (focusedBlockId && textEl) {
      const idx = working.findIndex((b) => b.id === focusedBlockId);
      const cur = idx >= 0 ? working[idx] : null;
      if (cur?.type === "text") {
        const len = (cur.content || "").length;
        focusedCaretOff = selectionOffsetsInElement(textEl)?.start ?? len;
        typingAtEnd = focusedCaretOff >= Math.max(0, len - 1);
      }
    }

    for (let iter = 0; iter < 80; iter++) {
      let acc = 0;
      let floatRemain = 0;
      let didSplit = false;

      for (const b of working) {
        const estimated = estimateHeight(b, textAfterGap);
        const measured =
          heightOverride[b.id] ?? heights[b.id];
        // Prefer estimate when RO height is stale (paste grew model before DOM).
        const rawH =
          measured != null && estimated > measured * 1.35 + 24
            ? estimated
            : (measured ?? estimated);
        let packH = rawH;
        if (b.type === "text" && floatRemain > 0) {
          const beside = Math.min(rawH, floatRemain);
          packH = Math.max(0, rawH - beside);
          floatRemain = Math.max(0, floatRemain - rawH);
        }

        const aloneOverflow = rawH > usableHeight + 1;
        const pageOverflow = acc > 0 && acc + packH > usableHeight;
        const remaining = aloneOverflow
          ? usableHeight
          : Math.max(40, usableHeight - acc);

        if (
          b.type === "text" &&
          (b.content || "").trim() &&
          (aloneOverflow || (pageOverflow && rawH > remaining + 1))
        ) {
          const [head, tail] = splitTextForPage(
            b.content,
            rawH,
            remaining,
            innerW,
            {
              fontFamily: b.fontFamily,
              fontSize: b.fontSize,
              fontWeight: b.fontWeight,
              fontStyle: b.fontStyle,
              lineHeight: b.lineHeight,
            },
          );
          if (tail) {
            const [leftRuns, rightRuns] = splitStyleRunsAt(
              b.styleRuns,
              head.length,
            );
            const prior = normalizeWorkflowContent(b.content, b.spans);
            const cont = createTextBlock({
              role: b.role,
              content: tail,
              fontFamily: b.fontFamily,
              fontSize: b.fontSize,
              fontWeight: b.fontWeight,
              fontStyle: b.fontStyle,
              underline: b.underline,
              color: b.color,
              highlight: b.highlight,
              align: b.align,
              lineHeight: b.lineHeight,
              indent: b.indent,
              listStyle: b.listStyle,
              listVariant: b.listVariant,
              background: b.background,
              border: b.border,
              frame: { ...b.frame },
              styleRuns: rightRuns,
              spans: rematchWorkflowSpans(tail, prior.spans),
            });
            const headBlock: DesignBlock = {
              ...b,
              content: head,
              pageContinue: undefined,
              styleRuns: leftRuns,
              spans: rematchWorkflowSpans(head, prior.spans),
            };
            const tailBlock: DesignBlock = {
              ...cont,
              pageContinue: true,
            };
            working = working.flatMap((x) =>
              x.id === b.id ? [headBlock, tailBlock] : [x],
            );
            heightOverride[headBlock.id] = estimateHeight(
              headBlock,
              textAfterGap,
            );
            heightOverride[tailBlock.id] = estimateHeight(
              tailBlock,
              textAfterGap,
            );
            changed = true;
            didSplit = true;

            if (followCaretToSplitTailRef.current || typingAtEnd) {
              // Typing/paste at end → caret always leads on the newest shard.
              caretFollowId = tailBlock.id;
              caretFollowOffset = tail.length;
            } else if (
              b.id === focusedBlockId ||
              b.id === caretFollowId
            ) {
              const off =
                b.id === caretFollowId
                  ? caretFollowOffset
                  : (focusedCaretOff ?? (b.content || "").length);
              if (off >= head.length) {
                caretFollowId = tailBlock.id;
                caretFollowOffset = Math.min(tail.length, off - head.length);
              } else {
                caretFollowId = headBlock.id;
                caretFollowOffset = off;
              }
            }
            break;
          }
        }

        if (acc > 0 && acc + packH > usableHeight) {
          acc = 0;
          floatRemain = 0;
          packH = rawH;
        }
        if (isWrapFloatEmbed(b)) {
          floatRemain = Math.max(floatRemain, rawH);
        } else if (isBreakEmbed(b)) {
          floatRemain = 0;
        }
        acc += packH;
      }

      if (!didSplit) break;
    }

    if (!changed) {
      followCaretToSplitTailRef.current = false;
      return;
    }

    const pageEstimate = Math.ceil(
      working.reduce((s, b) => {
        const h =
          heightOverride[b.id] ??
          heights[b.id] ??
          estimateHeight(b, textAfterGap);
        return s + h;
      }, 0) / usableHeight,
    );
    if (pageEstimate > MAX_DOCS_PAGES) {
      onToast(docsLimitToast("pages"));
      followCaretToSplitTailRef.current = false;
      return;
    }

    splitGuard.current = true;
    commitBlocks(working);
    if (caretFollowId) {
      followCaretToSplitTailRef.current = false;
      onSelectedId(caretFollowId);
      setFocusTextId(caretFollowId);
      lastCaretRef.current = {
        blockId: caretFollowId,
        offset: caretFollowOffset,
      };
    } else {
      followCaretToSplitTailRef.current = false;
    }
    requestAnimationFrame(() => {
      splitGuard.current = false;
    });
  }, [
    blocks,
    heights,
    usableHeight,
    innerW,
    onChangeBlocks,
    onToast,
    textAfterGap,
    onSelectedId,
  ]);

  function chromeTextStyle(
    style: DesignDocsChromeStyle | null | undefined,
  ): CSSProperties {
    const s = style || {};
    return {
      fontFamily: fontStack(s.fontFamily || "arial"),
      fontSize: designFontSizeCssPx(
        s.fontSize ?? 10,
        10,
        DOCS_SCREEN_TYPE_SCALE,
      ),
      fontWeight: s.fontWeight ?? 400,
      fontStyle: s.fontStyle || "normal",
      textDecoration: s.underline ? "underline" : undefined,
      color: s.color || "#52525b",
      background: s.highlight || s.background || undefined,
      textAlign: (s.align || "left") as CSSProperties["textAlign"],
      lineHeight: s.lineHeight ?? 1.2,
      border: undefined,
    };
  }

  useEffect(() => {
    onEditingChromeChange?.(editingChrome);
  }, [editingChrome, onEditingChromeChange]);

  // Keep Works Cited measured height in sync with published entries.
  useLayoutEffect(() => {
    const wc = blocks.find((b) => b.type === "works-cited");
    if (!wc) return;
    const h =
      36 +
      Math.max(1, worksCitedCitations.length) *
        (citationStyle === "ieee" || citationStyle === "footnote" ? 44 : 52) +
      24;
    const id = window.setTimeout(() => {
      setHeights((cur) =>
        Math.abs((cur[wc.id] || 0) - h) > 1 ? { ...cur, [wc.id]: h } : cur,
      );
    }, 0);
    return () => window.clearTimeout(id);
  }, [blocks, worksCitedCitations.length, citationStyle]);

  const pages = useMemo(() => {
    const result: DesignBlock[][] = [[]];
    let acc = 0;
    let floatRemain = 0;
    for (const b of blocks) {
      const rawH = heights[b.id] ?? estimateHeight(b, textAfterGap);
      let packH = rawH;
      if (b.type === "text" && floatRemain > 0) {
        const beside = Math.min(rawH, floatRemain);
        packH = Math.max(0, rawH - beside);
        floatRemain = Math.max(0, floatRemain - rawH);
      }
      const forceBreak =
        (b.type === "works-cited" ||
          (b.type === "asset-embed" && b.docsFullPage) ||
          ("pageBreakBefore" in b && b.pageBreakBefore)) &&
        acc > 0;
      if (forceBreak || (acc > 0 && acc + packH > usableHeight)) {
        if (result.length >= MAX_DOCS_PAGES) {
          result[result.length - 1]!.push(b);
          continue;
        }
        result.push([]);
        acc = 0;
        floatRemain = 0;
        // Recompute packH on a fresh page (no float from previous page).
        packH = rawH;
      }
      result[result.length - 1]!.push(b);
      if (isWrapFloatEmbed(b)) {
        floatRemain = Math.max(floatRemain, rawH);
      } else if (isBreakEmbed(b)) {
        floatRemain = 0;
      }
      acc += packH;
    }
    return result;
  }, [blocks, heights, usableHeight, textAfterGap]);

  const pageCount = pages.length;

  function pageNumberFor(pageIndex: number): string | null {
    if (!view.showPageNumber) return null;
    if (view.pageNumbersStartFromSecond && pageIndex === 0) return null;
    const n = pageIndex + 1;
    return view.showPageTotal ? `${n} / ${pageCount}` : String(n);
  }

  const wordCount: DesignWordCount = useMemo(
    () => ({ ...countBlocksText(blocks), pages: pageCount }),
    [blocks, pageCount],
  );

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    function onScroll() {
      const root = scrollRef.current;
      if (!root) return;
      const pageEls = root.querySelectorAll<HTMLElement>("[data-docs-page]");
      if (!pageEls.length) return;
      const mid = root.scrollTop + root.clientHeight / 2;
      let best = 1;
      let bestDist = Infinity;
      pageEls.forEach((node, i) => {
        const top = node.offsetTop;
        const center = top + node.offsetHeight / 2;
        const d = Math.abs(center - mid);
        if (d < bestDist) {
          bestDist = d;
          best = i + 1;
        }
      });
      setCurrentPage(best);
    }
    el.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
    return () => {
      el.removeEventListener("scroll", onScroll);
    };
  }, [pageCount, zoom]);

  function syncEmbedResizeAnchor() {
    const root = scrollRef.current;
    const lock = embedScrollAnchorRef.current;
    if (!root || !lock) return;
    const el = root.querySelector(
      `[data-docs-block="${lock.id}"]`,
    ) as HTMLElement | null;
    if (!el) return;
    const top = el.getBoundingClientRect().top;
    const dy = top - lock.top;
    if (Math.abs(dy) > 0.5) {
      root.scrollTop += dy;
      lock.top = el.getBoundingClientRect().top;
    }
  }

  /** Only scroll when the caret leaves the visible edge — never lock-to-caret-Y. */
  useLayoutEffect(() => {
    const root = scrollRef.current;
    if (!root) return;
    // Keep a resizing embed visually locked so height growth doesn't jerk the page.
    if (embedScrollAnchorRef.current) {
      syncEmbedResizeAnchor();
      return;
    }
    const active = document.activeElement as HTMLElement | null;
    if (!active || !root.contains(active)) return;
    if (!active.closest?.("[data-docs-text]")) return;
    scrollDocsToRevealCaret(root, { margin: 28 });
  }, [blocks, heights, pages]);

  useEffect(() => {
    onVisiblePageChange?.(currentPage);
  }, [currentPage, onVisiblePageChange]);

  function beginEmbedResizeAnchor(id: string) {
    const root = scrollRef.current;
    const el = root?.querySelector(
      `[data-docs-block="${id}"]`,
    ) as HTMLElement | null;
    if (!root || !el) {
      embedScrollAnchorRef.current = null;
      return;
    }
    embedScrollAnchorRef.current = {
      id,
      top: el.getBoundingClientRect().top,
    };
  }

  function endEmbedResizeAnchor() {
    embedScrollAnchorRef.current = null;
  }

  function updateBlock(
    id: string,
    patch: Partial<DesignBlock>,
    opts?: { coalesce?: boolean },
  ) {
    commitBlocks(
      blocksRef.current.map((b) =>
        b.id === id ? ({ ...b, ...patch } as DesignBlock) : b,
      ),
      opts,
    );
  }

  /**
   * Paste plain text over [start, end) of one paragraph. Newlines become
   * paragraphs; large content is committed then paginated with the caret
   * following to the end. Returns the applied paste body, or null if blocked.
   */
  function pasteTextIntoBlock(
    id: string,
    plain: string,
    start: number,
    end: number,
    from: DesignBlock[] = blocksRef.current,
  ): string | null {
    const blocks = from;
    const i = blocks.findIndex((b) => b.id === id);
    if (i < 0) return null;
    const block = blocks[i]!;
    if (block.type !== "text") return null;

    const textBlock = block;
    const current = normalizeWorkflowContent(block.content, block.spans).content;
    const before = current.slice(0, Math.max(0, Math.min(start, current.length)));
    const after = current.slice(Math.max(before.length, Math.min(end, current.length)));
    const normalizedRaw = plain.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
    const replaceChars = Math.max(
      0,
      (textBlock.content || "").length - before.length - after.length,
    );
    const charBudget = budgetDocsInsert({
      currentChars: countDocsBodyCharacters(blocks),
      replaceChars,
      incoming: normalizedRaw,
      isPaste: true,
    });
    if (charBudget.blocked) {
      onToast(docsLimitToast(charBudget.limit || "chars"));
      return null;
    }
    if (charBudget.truncated && charBudget.limit) {
      onToast(docsLimitToast(charBudget.limit));
    }
    let normalized = charBudget.allowed;

    let lines = normalized.split("\n");
    const lineClamp = clampDocsPasteLines(lines, countDocsTextBlocks(blocks));
    if (lineClamp.truncated) {
      onToast(docsLimitToast("blocks"));
      lines = lineClamp.lines;
      normalized = lines.join("\n");
    }
    if (!normalized && normalizedRaw) {
      return null;
    }
    followCaretToSplitTailRef.current = true;

    const typing = docsSelectionRef?.current?.typingFont;
    const caretStyle = styleForCaret(textBlock, before.length);
    if (typing?.blockId === id) {
      if (typing.fontFamily) caretStyle.fontFamily = typing.fontFamily;
      if (typing.fontSize != null) caretStyle.fontSize = typing.fontSize;
    }
    const pastedLook = {
      fontFamily: caretStyle.fontFamily || textBlock.fontFamily,
      fontSize: caretStyle.fontSize ?? textBlock.fontSize,
      fontWeight: caretStyle.fontWeight ?? textBlock.fontWeight,
      fontStyle: caretStyle.fontStyle || textBlock.fontStyle,
      underline: caretStyle.underline ?? textBlock.underline,
      color: caretStyle.color || textBlock.color,
      highlight: caretStyle.highlight || textBlock.highlight,
    };

    function styledPara(text: string) {
      return createTextBlock({
        role: textBlock.role,
        content: text,
        ...pastedLook,
        align: textBlock.align,
        lineHeight: textBlock.lineHeight,
        indent: textBlock.indent,
        listStyle: "none",
        background: textBlock.background,
        border: textBlock.border,
        frame: { ...textBlock.frame },
      });
    }

    if (lines.length <= 1) {
      const inserted = lines[0] || "";
      const caret = before.length + inserted.length;
      const replaced = replaceInTextBlock(
        textBlock,
        before.length,
        current.length - after.length,
        inserted,
      );
      const nextContent = replaced.content || "";
      const stamped = stampPlainStyle(
        replaced,
        before.length,
        before.length + inserted.length,
        caretStyle,
      );
      commitBlocks(
        blocks.map((b) =>
          b.id === id ? { ...replaced, styleRuns: stamped.styleRuns } : b,
        ),
      );
      pendingCaretRef.current = { blockId: id, offset: caret };
      // Seed height from model so page-2 paste paginates before ResizeObserver.
      const seeded =
        measureDocsPlainTextHeight(nextContent, innerW, {
          fontFamily: block.fontFamily,
          fontSize: block.fontSize,
          fontWeight: block.fontWeight,
          fontStyle: block.fontStyle,
          lineHeight: block.lineHeight,
        }) + textAfterGap;
      setHeights((cur) =>
        Math.abs((cur[id] || 0) - seeded) > 0.5
          ? { ...cur, [id]: seeded }
          : cur,
      );
      onSelectedId(id);
      setFocusTextId(id);
      lastCaretRef.current = { blockId: id, offset: caret };
      return normalized;
    }

    const firstContent = before + (lines[0] || "");
    const lastLine = lines[lines.length - 1] || "";
    const lastContent = lastLine + after;
    const middle = lines.slice(1, -1).map((line) => styledPara(line));
    const selStart = before.length;
    const selEnd = Math.max(selStart, current.length - after.length);
    const [beforeRuns, restRuns] = splitStyleRunsAt(
      textBlock.styleRuns,
      selStart,
    );
    const [, afterRuns] = splitStyleRunsAt(restRuns, selEnd - selStart);
    const prior = normalizeWorkflowContent(block.content, block.spans);
    const headStyled = stampPlainStyle(
      { ...textBlock, content: firstContent, styleRuns: beforeRuns },
      before.length,
      firstContent.length,
      caretStyle,
    );
    const head: DesignBlock = {
      ...block,
      content: firstContent,
      pageContinue: undefined,
      spans: rematchWorkflowSpans(firstContent, prior.spans),
      styleRuns: headStyled.styleRuns,
    };
    const lastBase = styledPara(lastContent);
    const shiftedAfter = (afterRuns || []).map((run) => ({
      ...run,
      start: run.start + lastLine.length,
      end: run.end + lastLine.length,
    }));
    const lastStyled = stampPlainStyle(
      { ...lastBase, styleRuns: shiftedAfter.length ? shiftedAfter : undefined },
      0,
      lastLine.length,
      caretStyle,
    );
    const lastBlock: DesignBlock = {
      ...lastBase,
      styleRuns: lastStyled.styleRuns,
    };
    const next = [
      ...blocks.slice(0, i),
      head,
      ...middle,
      lastBlock,
      ...blocks.slice(i + 1),
    ];
    const heightPatch: Record<string, number> = {};
    for (const b of [head, ...middle, lastBlock]) {
      if (b.type !== "text") continue;
      heightPatch[b.id] =
        measureDocsPlainTextHeight(b.content || "", innerW, {
          fontFamily: b.fontFamily,
          fontSize: b.fontSize,
          fontWeight: b.fontWeight,
          fontStyle: b.fontStyle,
          lineHeight: b.lineHeight,
        }) + textAfterGap;
    }
    setHeights((cur) => ({ ...cur, ...heightPatch }));
    commitBlocks(next);
    onSelectedId(lastBlock.id);
    setFocusTextId(lastBlock.id);
    lastCaretRef.current = {
      blockId: lastBlock.id,
      offset: lastLine.length,
    };
    pendingCaretRef.current = { ...lastCaretRef.current };
    return normalized;
  }

  /** Commit a model edit and put the caret where the edit says. */
  function applyDocsEdit(result: DocsEditResult | null) {
    if (!result) return false;
    commitBlocks(result.blocks);
    onSelectedId(result.caret.blockId);
    setFocusTextId(result.caret.blockId);
    lastCaretRef.current = { ...result.caret };
    pendingCaretRef.current = { ...result.caret };
    return true;
  }

  /** Repaint one paragraph from the model right away (typing path). */
  function paintDocsBlockNow(blockId: string, caret: number) {
    const block = blocksRef.current.find((b) => b.id === blockId);
    if (!block || block.type !== "text") return;
    const el = scrollRef.current?.querySelector<HTMLElement>(
      `[data-docs-text][data-editable][data-block-id="${blockId}"]`,
    );
    if (!el) {
      pendingCaretRef.current = { blockId, offset: caret };
      flushTyping();
      return;
    }
    writeDocsText(
      el,
      normalizeWorkflowContent(block.content, block.spans).content,
      block.styleRuns,
      false,
    );
    if (document.activeElement !== el) el.focus({ preventScroll: true });
    setSelectionOffsets(el, caret, caret);
    lastCaretRef.current = { blockId, offset: caret };
  }

  /**
   * Type into one paragraph. The model changes first; the page is painted
   * from it. Saving to the document waits for a short pause in typing.
   */
  function typeIntoBlock(
    blockId: string,
    start: number,
    end: number,
    text: string,
  ) {
    const list = blocksRef.current;
    const block = list.find((b) => b.id === blockId);
    if (!block || block.type !== "text") return;
    const budget = budgetDocsInsert({
      currentChars: countDocsBodyCharacters(list),
      replaceChars: Math.max(0, end - start),
      incoming: text,
    });
    if (budget.blocked) {
      onToast(docsLimitToast("chars"));
      return;
    }
    if (budget.truncated) onToast(docsLimitToast("chars"));
    const typing = docsSelectionRef?.current?.typingFont;
    const sameTyping = typing && typing.blockId === blockId ? typing : null;
    const next = replaceInTextBlock(
      block,
      start,
      end,
      budget.allowed,
      sameTyping?.fontFamily ?? null,
      sameTyping?.fontSize ?? null,
    );
    if (sameTyping && docsSelectionRef?.current) {
      docsSelectionRef.current.typingFont = {
        ...sameTyping,
        offset: start + budget.allowed.length,
      };
    }
    blocksRef.current = list.map((b) => (b.id === blockId ? next : b));
    typingDirtyRef.current = true;
    if (typingTimerRef.current) window.clearTimeout(typingTimerRef.current);
    typingTimerRef.current = window.setTimeout(() => {
      typingTimerRef.current = null;
      flushTyping();
    }, 220);
    paintDocsBlockNow(blockId, Math.min(start, end) + budget.allowed.length);
  }

  /** Where the selection sits in the model (blocks + character offsets). */
  function docsPointFrom(node: Node | null, offset: number): DocsPoint | null {
    if (!node) return null;
    const host = (
      node instanceof HTMLElement ? node : node.parentElement
    )?.closest?.("[data-docs-text][data-block-id]") as HTMLElement | null;
    if (!host || !scrollRef.current?.contains(host)) return null;
    const blockId = host.getAttribute("data-block-id");
    if (!blockId) return null;
    try {
      const pre = document.createRange();
      pre.selectNodeContents(host);
      pre.setEnd(node, offset);
      return { blockId, offset: pre.toString().length };
    } catch {
      return null;
    }
  }

  function orderDocsRange(a: DocsPoint, b: DocsPoint): DocsRange {
    const list = blocksRef.current;
    const ia = list.findIndex((x) => x.id === a.blockId);
    const ib = list.findIndex((x) => x.id === b.blockId);
    if (ia < ib || (ia === ib && a.offset <= b.offset)) return { from: a, to: b };
    return { from: b, to: a };
  }

  function docsModelSelection(): DocsRange | null {
    const list = blocksRef.current;
    if (allTextSelectedRef.current) {
      const texts = list.filter((b) => b.type === "text");
      const first = texts[0];
      const last = texts[texts.length - 1];
      if (!first || !last) return null;
      return {
        from: { blockId: first.id, offset: 0 },
        to: { blockId: last.id, offset: textLength(last) },
      };
    }
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return null;
    const a = docsPointFrom(sel.anchorNode, sel.anchorOffset);
    const b = docsPointFrom(sel.focusNode, sel.focusOffset);
    if (!a || !b) return null;
    return orderDocsRange(
      { blockId: a.blockId, offset: Math.min(a.offset, textLength(list.find((x) => x.id === a.blockId))) },
      { blockId: b.blockId, offset: Math.min(b.offset, textLength(list.find((x) => x.id === b.blockId))) },
    );
  }

  /** Drop a non-collapsed selection; returns the blocks and caret afterward. */
  function collapseDocsRange(range: DocsRange): DocsEditResult | null {
    if (sameDocsPoint(range.from, range.to)) {
      return { blocks: blocksRef.current, caret: range.from };
    }
    return deleteDocsRange(blocksRef.current, range);
  }

  function clearAllTextSelection() {
    if (!allTextSelectedRef.current) return;
    allTextSelectedRef.current = false;
    setAllTextSelected(false);
    writeDocsSelection(null, false);
  }

  /** Text typed or replaced over a range. Crossing paragraphs joins them first. */
  function docsInsertText(range: DocsRange, text: string) {
    const crosses = range.from.blockId !== range.to.blockId;
    clearAllTextSelection();
    if (!crosses) {
      typeIntoBlock(range.from.blockId, range.from.offset, range.to.offset, text);
      return;
    }
    const cleared = collapseDocsRange(range);
    if (!cleared) return;
    commitBlocks(cleared.blocks);
    typeIntoBlock(cleared.caret.blockId, cleared.caret.offset, cleared.caret.offset, text);
  }

  /** Enter: drop any selection, then start a new paragraph at the caret. */
  function docsSplitParagraph(range: DocsRange) {
    flushTyping();
    clearAllTextSelection();
    if (countDocsTextBlocks(blocksRef.current) >= MAX_DOCS_TEXT_BLOCKS) {
      onToast(docsLimitToast("blocks"));
      return;
    }
    const cleared = collapseDocsRange(range);
    if (!cleared) return;
    applyDocsEdit(splitDocsBlock(cleared.blocks, cleared.caret));
  }

  /** Backspace / Delete over a range, or one step from a caret. */
  function docsDelete(
    range: DocsRange,
    direction: "backward" | "forward",
    target: DocsRange | null,
  ) {
    clearAllTextSelection();
    if (!sameDocsPoint(range.from, range.to)) {
      if (range.from.blockId === range.to.blockId) {
        typeIntoBlock(range.from.blockId, range.from.offset, range.to.offset, "");
        return;
      }
      flushTyping();
      applyDocsEdit(deleteDocsRange(blocksRef.current, range));
      return;
    }
    const at = range.from;
    const block = blocksRef.current.find((b) => b.id === at.blockId);
    if (!block || block.type !== "text") return;
    const len = textLength(block);
    if (direction === "backward" && at.offset === 0) {
      flushTyping();
      if ((block.indent ?? 0) > 0) {
        updateBlock(block.id, { indent: (block.indent ?? 0) - 1 });
        pendingCaretRef.current = { ...at };
        return;
      }
      applyDocsEdit(joinWithPrevious(blocksRef.current, block.id));
      return;
    }
    if (direction === "forward" && at.offset >= len) {
      flushTyping();
      applyDocsEdit(joinWithNext(blocksRef.current, block.id));
      return;
    }
    // The browser knows grapheme and word edges; use its range when it is in this paragraph.
    if (
      target &&
      target.from.blockId === block.id &&
      target.to.blockId === block.id &&
      target.to.offset > target.from.offset
    ) {
      typeIntoBlock(block.id, target.from.offset, target.to.offset, "");
      return;
    }
    const start = direction === "backward" ? at.offset - 1 : at.offset;
    typeIntoBlock(block.id, start, start + 1, "");
  }

  function removeBlock(id: string) {
    pendingRemoveIdRef.current = id;
    setPendingRemoveId(id);
  }

  function confirmRemoveBlock() {
    const id = pendingRemoveIdRef.current;
    if (!id) return;
    pendingRemoveIdRef.current = null;
    setPendingRemoveId(null);
    flushTyping();
    const next = mergeAdjacentDocsTextBlocks(
      blocksRef.current.filter((b) => b.id !== id),
    );
    commitBlocks(next);
    if (selectedId === id) onSelectedId(null);
    onToast("Element Removed");
  }

  function moveBlock(id: string, dir: -1 | 1) {
    flushTyping();
    const list = blocksRef.current;
    const i = list.findIndex((b) => b.id === id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= list.length) return;
    const next = [...list];
    [next[i], next[j]] = [next[j]!, next[i]!];
    commitBlocks(mergeAdjacentDocsTextBlocks(next));
  }

  /** Move block so it lands at `toIndex` in the document flow (0…length). */
  function moveBlockToIndex(id: string, toIndex: number) {
    flushTyping();
    const list = blocksRef.current;
    const from = list.findIndex((b) => b.id === id);
    if (from < 0) return;
    const clamped = Math.max(0, Math.min(list.length, toIndex));
    if (clamped === from || clamped === from + 1) return;
    const next = [...list];
    const [item] = next.splice(from, 1);
    if (!item) return;
    const insertAt = clamped > from ? clamped - 1 : clamped;
    next.splice(insertAt, 0, item);
    commitBlocks(mergeAdjacentDocsTextBlocks(next));
  }

  function insertIndexFromPoint(clientY: number): number {
    const root = scrollRef.current;
    if (!root) return blocks.length;
    const nodes = Array.from(
      root.querySelectorAll<HTMLElement>("[data-docs-block]"),
    );
    if (!nodes.length) return 0;
    for (let i = 0; i < nodes.length; i++) {
      const rect = nodes[i]!.getBoundingClientRect();
      const mid = rect.top + rect.height / 2;
      if (clientY < mid) {
        const id = nodes[i]!.getAttribute("data-docs-block");
        const idx = blocks.findIndex((b) => b.id === id);
        return idx >= 0 ? idx : i;
      }
    }
    return blocks.length;
  }

  function copySelectedEmbed() {
    const id = selectedIdRef.current;
    if (!id) return false;
    const block = blocksRef.current.find((b) => b.id === id);
    if (!block || !isDocsEmbedBlock(block)) return false;
    docsEmbedClipboard = cloneDesignBlock(block);
    onToast("Copied");
    return true;
  }

  function caretPasteTarget():
    | { kind: "text"; blockId: string; offset: number }
    | { kind: "after"; blockId: string }
    | { kind: "end" } {
    const sel = window.getSelection();
    if (sel && sel.anchorNode) {
      const el =
        sel.anchorNode.nodeType === Node.ELEMENT_NODE
          ? (sel.anchorNode as HTMLElement)
          : sel.anchorNode.parentElement;
      const textEl = el?.closest<HTMLElement>("[data-docs-text]");
      if (textEl && scrollRef.current?.contains(textEl)) {
        const blockId = textEl.getAttribute("data-block-id");
        if (blockId) {
          const offset = plainTextOffsetInElement(
            textEl,
            sel.anchorNode,
            sel.anchorOffset,
          );
          lastCaretRef.current = { blockId, offset };
          return { kind: "text", blockId, offset };
        }
      }
    }
    // Insert / ribbon clicks clear the live selection — use last Docs caret.
    if (lastCaretRef.current) {
      const still = blocksRef.current.some(
        (b) => b.id === lastCaretRef.current!.blockId && b.type === "text",
      );
      if (still) {
        return {
          kind: "text",
          blockId: lastCaretRef.current.blockId,
          offset: lastCaretRef.current.offset,
        };
      }
    }
    const pt = lastPointerRef.current;
    if (pt && scrollRef.current) {
      const hit = document.elementFromPoint(pt.x, pt.y);
      const textEl = hit?.closest?.("[data-docs-text]") as HTMLElement | null;
      if (textEl && scrollRef.current.contains(textEl)) {
        const blockId = textEl.getAttribute("data-block-id");
        if (blockId) {
          const docAny = document as Document & {
            caretRangeFromPoint?: (x: number, y: number) => Range | null;
          };
          const range = docAny.caretRangeFromPoint?.(pt.x, pt.y) || null;
          if (range && textEl.contains(range.startContainer)) {
            const offset = plainTextOffsetInElement(
              textEl,
              range.startContainer,
              range.startOffset,
            );
            return { kind: "text", blockId, offset };
          }
          return { kind: "text", blockId, offset: (textEl.textContent || "").length };
        }
      }
      const blockEl = hit?.closest?.("[data-docs-block]") as HTMLElement | null;
      if (blockEl && scrollRef.current.contains(blockEl)) {
        const blockId = blockEl.getAttribute("data-docs-block");
        if (blockId) return { kind: "after", blockId };
      }
      return { kind: "end" };
    }
    const selId = selectedIdRef.current;
    if (selId) return { kind: "after", blockId: selId };
    return { kind: "end" };
  }

  function insertEmbedAtCaret(embed: DesignBlock) {
    const copy = isDocsEmbedBlock(embed)
      ? ({ ...embed, textWrap: embed.textWrap || "break" } as DesignBlock)
      : embed;
    const target = caretPasteTarget();
    const list = [...blocksRef.current];

    const finishInsert = (next: DesignBlock[]) => {
      commitBlocks(next);
      onSelectedId(copy.id);
      requestAnimationFrame(() => {
        const root = scrollRef.current;
        if (!root) return;
        const el = root.querySelector(
          `[data-docs-block="${copy.id}"]`,
        ) as HTMLElement | null;
        if (!el) return;
        const er = el.getBoundingClientRect();
        const rr = root.getBoundingClientRect();
        const margin = 28;
        let nudge = 0;
        if (er.bottom > rr.bottom - margin) {
          nudge = er.bottom - (rr.bottom - margin);
        } else if (er.top < rr.top + margin) {
          nudge = er.top - (rr.top + margin);
        }
        if (Math.abs(nudge) > 1) root.scrollTop += nudge;
      });
    };

    if (target.kind === "text") {
      const i = list.findIndex((b) => b.id === target.blockId);
      const text = list[i];
      if (i >= 0 && text?.type === "text") {
        const content = text.content || "";
        const offset = Math.max(0, Math.min(content.length, target.offset));
        const before = content.slice(0, offset);
        const after = content.slice(offset);
        const prior = normalizeWorkflowContent(text.content, text.spans);
        const head: DesignBlock = {
          ...text,
          content: before,
          spans: rematchWorkflowSpans(before, prior.spans),
          styleRuns: shiftStyleRunsAfterEdit(
            text.styleRuns,
            0,
            content.length,
            before.length,
          ),
        };
        // Rematch style runs on the tail by shifting from offset
        const tailRuns = (text.styleRuns || [])
          .map((r) => ({
            ...r,
            start: r.start - offset,
            end: r.end - offset,
          }))
          .filter((r) => r.end > 0 && r.start < after.length)
          .map((r) => ({
            ...r,
            start: Math.max(0, r.start),
            end: Math.min(after.length, r.end),
          }))
          .filter((r) => r.end > r.start);
        const tail =
          after.length > 0
            ? createTextBlock({
                role: text.role || "paragraph",
                content: after,
                fontFamily: text.fontFamily,
                fontSize: text.fontSize,
                fontWeight: text.fontWeight,
                fontStyle: text.fontStyle,
                underline: text.underline,
                color: text.color,
                highlight: text.highlight,
                align: text.align,
                lineHeight: text.lineHeight,
                indent: text.indent,
                listStyle: "none",
                spans: rematchWorkflowSpans(after, prior.spans),
                styleRuns: tailRuns.length ? tailRuns : undefined,
                frame: { ...text.frame },
              })
            : null;
        const insert: DesignBlock[] = [];
        if (before.length > 0) insert.push(head);
        insert.push(copy);
        if (tail) insert.push(tail);
        if (insert.length === 1) {
          // Empty paragraph at caret → replace with embed
          list.splice(i, 1, copy);
        } else {
          list.splice(i, 1, ...insert);
        }
        finishInsert(list);
        return;
      }
    }

    let insertAt = list.length;
    if (target.kind === "after") {
      const i = list.findIndex((b) => b.id === target.blockId);
      insertAt = i >= 0 ? i + 1 : list.length;
    } else if (lastPointerRef.current) {
      insertAt = insertIndexFromPoint(lastPointerRef.current.y);
    } else if (selectedIdRef.current) {
      const i = list.findIndex((b) => b.id === selectedIdRef.current);
      insertAt = i >= 0 ? i + 1 : list.length;
    }
    list.splice(insertAt, 0, copy);
    finishInsert(list);
  }

  function insertTextAtCaret(text: string) {
    if (!text) return;
    const target = caretPasteTarget();
    const list = [...blocksRef.current];
    if (target.kind === "text") {
      const i = list.findIndex((b) => b.id === target.blockId);
      const block = i >= 0 ? list[i] : null;
      if (block?.type === "text") {
        const content = block.content || "";
        const off = Math.max(0, Math.min(target.offset, content.length));
        const nextContent = content.slice(0, off) + text + content.slice(off);
        const prior = normalizeWorkflowContent(block.content, block.spans);
        list[i] = {
          ...block,
          content: nextContent,
          spans: rematchWorkflowSpans(nextContent, prior.spans),
          styleRuns: shiftStyleRunsAfterEdit(
            block.styleRuns,
            off,
            content.length,
            nextContent.length,
          ),
        };
        commitBlocks(list);
        onSelectedId(block.id);
        setFocusTextId(block.id);
        lastCaretRef.current = {
          blockId: block.id,
          offset: off + text.length,
        };
        return;
      }
    }
    const para = createTextBlock({
      role: "paragraph",
      content: text,
    });
    let insertAt = list.length;
    // Keep Works Cited last.
    const wcIdx = list.findIndex((b) => b.type === "works-cited");
    if (wcIdx >= 0) insertAt = wcIdx;
    if (target.kind === "after") {
      const i = list.findIndex((b) => b.id === target.blockId);
      insertAt = i >= 0 ? i + 1 : insertAt;
      if (wcIdx >= 0 && insertAt > wcIdx) insertAt = wcIdx;
    }
    list.splice(insertAt, 0, para);
    commitBlocks(list);
    onSelectedId(para.id);
    setFocusTextId(para.id);
    lastCaretRef.current = { blockId: para.id, offset: text.length };
  }

  function insertCitationUse(
    citation: DesignCitation,
    index1Based: number,
    mode: CitationUseMode = "cite",
  ) {
    const target = caretPasteTarget();
    const list = [...blocksRef.current];
    if (target.kind === "text") {
      const i = list.findIndex((b) => b.id === target.blockId);
      const block = i >= 0 ? list[i] : null;
      if (block?.type === "text") {
        const live = docsSelectionRef?.current?.selection;
        let sel =
          live && live.blockId === block.id && live.end > live.start
            ? live
            : null;
        if (!sel) {
          const textEl = scrollRef.current?.querySelector(
            `[data-docs-text][data-block-id="${block.id}"]`,
          ) as HTMLElement | null;
          const range = textEl ? selectionOffsetsInElement(textEl) : null;
          if (range && range.end > range.start) {
            sel = { blockId: block.id, start: range.start, end: range.end };
          }
        }
        const next = insertCitationUseInTextBlock(
          block,
          citation,
          citationStyleRef.current,
          index1Based,
          {
            caret: sel ? sel.start : target.offset,
            selectionEnd: sel ? sel.end : target.offset,
            mode,
          },
        );
        list[i] = next;
        commitBlocks(list);
        onSelectedId(block.id);
        setFocusTextId(block.id);
        lastCaretRef.current = {
          blockId: block.id,
          offset: (next.content || "").length,
        };
        return;
      }
    }
    const starter = createTextBlock({
      role: "paragraph",
      content: "",
    });
    const next = insertCitationUseInTextBlock(
      starter,
      citation,
      citationStyleRef.current,
      index1Based,
      { caret: 0, mode },
    );
    let insertAt = list.length;
    const wcIdx = list.findIndex((b) => b.type === "works-cited");
    if (wcIdx >= 0) insertAt = wcIdx;
    list.splice(insertAt, 0, next);
    commitBlocks(list);
    onSelectedId(next.id);
    setFocusTextId(next.id);
    lastCaretRef.current = {
      blockId: next.id,
      offset: (next.content || "").length,
    };
  }

  useEffect(() => {
    if (!docsInsertRef) return;
    docsInsertRef.current = {
      insertEmbed: insertEmbedAtCaret,
      openLinkEditor,
      insertTextAtCaret,
      insertCitationUse,
      flushTyping,
    };
    return () => {
      if (docsInsertRef) docsInsertRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [docsInsertRef]);

  function openLinkEditor(mode: "edit" | "preview" = "edit") {
    const ae = document.activeElement as HTMLElement | null;
    const textEl = (ae?.closest?.("[data-docs-text][data-block-id]") ||
      null) as HTMLElement | null;
    let blockId = textEl?.getAttribute("data-block-id") || null;
    let start = 0;
    let end = 0;
    let anchorLeft = 40;
    let anchorTop = 80;

    if (textEl && blockId) {
      const off = selectionOffsetsInElement(textEl);
      start = off?.start ?? 0;
      end = off?.end ?? start;
      const rect =
        getDocsCaretClientRect() || textEl.getBoundingClientRect();
      anchorLeft = rect.left;
      anchorTop = rect.bottom;
    } else {
      const live = docsSelectionRef?.current?.selection;
      if (live) {
        blockId = live.blockId;
        start = live.start;
        end = live.end;
      }
    }

    if (!blockId) {
      onToast("Select Text To Add A Link");
      return;
    }
    const block = blocksRef.current.find((b) => b.id === blockId);
    if (!block || block.type !== "text") {
      onToast("Select Text To Add A Link");
      return;
    }

    const expanded = expandDocsLinkRange(block, start, end);
    if (expanded) {
      start = expanded.start;
      end = expanded.end;
    }
    if (end <= start && !expanded) {
      start = Math.min(start, (block.content || "").length);
      end = start;
    }

    const text = (block.content || "").slice(start, end);
    const href = expanded?.href || normalizeDocsHref(text) || "";
    setLinkUi({
      mode: expanded && mode === "preview" ? "preview" : mode,
      blockId,
      start,
      end,
      text,
      href,
      left: anchorLeft,
      top: anchorTop,
    });
  }

  function applyLinkUi(text: string, rawHref: string) {
    const ui = linkUi;
    if (!ui) return;
    const href = normalizeDocsHref(rawHref);
    if (!href) {
      onToast("Enter A Valid Link (https://…)");
      return;
    }
    const display = (text || "").trim() ? text : href;
    const next = blocksRef.current.map((b) => {
      if (b.id !== ui.blockId || b.type !== "text") return b;
      return applyDocsLink(b, ui.start, ui.end, href, display);
    });
    commitBlocks(next);
    setLinkUi(null);
    onToast("Link Applied");
  }

  function unlinkFromUi() {
    const ui = linkUi;
    if (!ui) return;
    const next = blocksRef.current.map((b) => {
      if (b.id !== ui.blockId || b.type !== "text") return b;
      return removeDocsLink(b, ui.start, ui.end);
    });
    commitBlocks(next);
    setLinkUi(null);
  }

  function pasteEmbedFromClipboard() {
    const source = docsEmbedClipboard;
    if (!source) return false;
    const copy = cloneDesignBlock(source);
    if (isDocsEmbedBlock(copy) && !copy.textWrap) {
      copy.textWrap = "break";
    }
    insertEmbedAtCaret(copy);
    onToast("Pasted");
    return true;
  }

  function setTextWrap(id: string, textWrap: DesignTextWrap) {
    updateBlock(id, { textWrap });
  }

  const onShownFontSizeRef = useRef(onShownFontSize);
  useEffect(() => {
    onShownFontSizeRef.current = onShownFontSize;
  });

  function reportShownFontSize(
    blockId: string | null,
    start: number,
    end: number,
    allText: boolean,
  ) {
    const report = onShownFontSizeRef.current;
    if (!report) return;
    const typing = docsSelectionRef?.current?.typingFont;
    const collapsed = end <= start;
    if (
      !allText &&
      collapsed &&
      blockId &&
      typing?.blockId === blockId &&
      typing.fontSize != null &&
      typing.offset === start
    ) {
      report(typing.fontSize);
      return;
    }
    if (
      typing?.fontSize != null &&
      docsSelectionRef?.current?.typingFont &&
      (allText ||
        !collapsed ||
        typing.blockId !== blockId ||
        typing.offset !== start)
    ) {
      docsSelectionRef.current.typingFont = {
        ...typing,
        fontSize: undefined,
        offset: undefined,
      };
    }
    if (allText) {
      let size: number | null | undefined;
      for (const block of blocksRef.current) {
        if (block.type !== "text" || !(block.content || "").length) continue;
        const n = docsFontSizeAt(block, 0, (block.content || "").length);
        if (n == null || (size != null && size !== n)) {
          report(null);
          return;
        }
        size = n;
      }
      report(size ?? null);
      return;
    }
    const block = blocksRef.current.find((b) => b.id === blockId);
    if (!block || block.type !== "text") return;
    report(docsFontSizeAt(block, start, collapsed ? start : end));
  }

  function writeDocsSelection(
    selection: DocsTextSelection | null,
    allText = allTextSelectedRef.current,
  ) {
    if (!docsSelectionRef) return;
    docsSelectionRef.current = {
      selection,
      allText,
      caret: lastCaretRef.current,
      typingFont: docsSelectionRef.current?.typingFont ?? null,
    };
  }

  useEffect(() => {
    function syncSelection() {
      if (allTextSelectedRef.current) {
        writeDocsSelection(null, true);
        reportShownFontSize(null, 0, 0, true);
        return;
      }
      const sel = window.getSelection();
      if (!sel || sel.rangeCount === 0) {
        writeDocsSelection(null, false);
        return;
      }
      const node = sel.anchorNode;
      const el =
        (node instanceof HTMLElement ? node : node?.parentElement)?.closest?.(
          "[data-docs-text][data-block-id]",
        ) as HTMLElement | null;
      if (!el || !scrollRef.current?.contains(el)) {
        writeDocsSelection(null, false);
        return;
      }
      const blockId = el.getAttribute("data-block-id");
      if (!blockId) {
        writeDocsSelection(null, false);
        return;
      }
      const off = selectionOffsetsInElement(el);
      const start = off?.start ?? 0;
      const end = off?.end ?? start;
      lastCaretRef.current = { blockId, offset: start };
      const collapsed = sel.isCollapsed || end <= start;
      if (collapsed) {
        writeDocsSelection(null, false);
      } else {
        writeDocsSelection({ blockId, start, end }, false);
      }
      reportShownFontSize(blockId, start, end, false);
    }
    document.addEventListener("selectionchange", syncSelection);
    return () => document.removeEventListener("selectionchange", syncSelection);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [docsSelectionRef]);

  useEffect(() => {
    function clearAllTextSel() {
      if (!allTextSelectedRef.current) return;
      setAllTextSelected(false);
      writeDocsSelection(null, false);
    }

    /** Ctrl+A then Backspace/Delete — wipe body text, keep embeds, one empty para. */
    function deleteAllSelectedDocsText() {
      const list = blocksRef.current;
      const nonText = list.filter((b) => b.type !== "text");
      const firstText = list.find((b) => b.type === "text");
      const starter =
        firstText && firstText.type === "text"
          ? createTextBlock({
              role: firstText.role || "paragraph",
              content: "",
              fontFamily: firstText.fontFamily,
              fontSize: firstText.fontSize,
              fontWeight: firstText.fontWeight,
              fontStyle: firstText.fontStyle,
              underline: firstText.underline,
              color: firstText.color,
              highlight: firstText.highlight,
              align: firstText.align,
              lineHeight: firstText.lineHeight,
              indent: 0,
              listStyle: "none",
              background: firstText.background,
              border: firstText.border,
              frame: { ...firstText.frame },
            })
          : createTextBlock({ role: "paragraph", content: "" });
      const next = [starter, ...nonText];
      commitBlocks(next);
      setAllTextSelected(false);
      writeDocsSelection(null, false);
      onSelectedId(starter.id);
      setFocusTextId(starter.id);
      lastCaretRef.current = { blockId: starter.id, offset: 0 };
      // Drop stale heights so pagination collapses immediately.
      setHeights((cur) => {
        const keep = new Set(next.map((b) => b.id));
        const out: Record<string, number> = {};
        for (const id of Object.keys(cur)) {
          if (keep.has(id)) out[id] = cur[id]!;
        }
        return out;
      });
    }

    function onPointerDown(e: PointerEvent) {
      // Toolbars and other panes edit the saved document; give them the typed text first.
      flushTyping();
      const t = e.target as HTMLElement | null;
      if (t?.closest?.("[data-design-chrome]")) return;
      clearAllTextSel();
    }
    function faceRanges(): { id: string; start: number; end: number }[] {
      if (allTextSelectedRef.current) {
        return blocksRef.current
          .filter(
            (b): b is Extract<DesignBlock, { type: "text" }> =>
              b.type === "text" && (b.content || "").length > 0,
          )
          .map((b) => ({
            id: b.id,
            start: 0,
            end: (b.content || "").length,
          }));
      }
      const root = scrollRef.current;
      const sel = window.getSelection();
      if (!root || !sel || sel.rangeCount === 0 || sel.isCollapsed) return [];
      const range = sel.getRangeAt(0);
      const out: { id: string; start: number; end: number }[] = [];
      for (const el of root.querySelectorAll<HTMLElement>(
        "[data-docs-text][data-block-id]",
      )) {
        let hit = false;
        try {
          hit = range.intersectsNode(el);
        } catch {
          hit = false;
        }
        if (!hit) continue;
        const id = el.getAttribute("data-block-id");
        if (!id) continue;
        const len = (el.textContent || "").length;
        let start = 0;
        let end = len;
        try {
          if (el.contains(range.startContainer)) {
            const pre = document.createRange();
            pre.selectNodeContents(el);
            pre.setEnd(range.startContainer, range.startOffset);
            start = pre.toString().length;
          }
          if (el.contains(range.endContainer)) {
            const pre = document.createRange();
            pre.selectNodeContents(el);
            pre.setEnd(range.endContainer, range.endOffset);
            end = pre.toString().length;
          }
        } catch {
          continue;
        }
        if (end < start) {
          const swap = start;
          start = end;
          end = swap;
        }
        if (end > start) out.push({ id, start, end });
      }
      return out;
    }

    function toggleDocsFace(face: DocsTextFace) {
      flushTyping();
      let ranges = faceRanges();
      if (!ranges.length) {
        const caret = lastCaretRef.current;
        const block = blocksRef.current.find((b) => b.id === caret?.blockId);
        if (!block || block.type !== "text") return false;
        ranges = [{ id: block.id, start: 0, end: textLength(block) }];
      }
      const byId = new Map(ranges.map((r) => [r.id, r]));
      const covered = blocksRef.current.filter(
        (b): b is Extract<DesignBlock, { type: "text" }> =>
          b.type === "text" && byId.has(b.id),
      );
      if (!covered.length) return false;
      const turnOn = !covered.every((b) => {
        const r = byId.get(b.id)!;
        return docsFaceIsOn(b, r.start, r.end, face);
      });
      commitBlocks(
        blocksRef.current.map((b) => {
          if (b.type !== "text") return b;
          const r = byId.get(b.id);
          if (!r) return b;
          return applyFaceToggle(b, r.start, r.end, face, turnOn);
        }),
      );
      return true;
    }

    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        clearAllTextSel();
        return;
      }
      if (
        allTextSelectedRef.current &&
        (e.key === "Backspace" || e.key === "Delete") &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey
      ) {
        e.preventDefault();
        e.stopPropagation();
        deleteAllSelectedDocsText();
        return;
      }
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return;
      const face: DocsTextFace | null =
        e.key.toLowerCase() === "b"
          ? "bold"
          : e.key.toLowerCase() === "i"
            ? "italic"
            : e.key.toLowerCase() === "u"
              ? "underline"
              : null;
      if (!face) return;
      const target = e.target as HTMLElement | null;
      if (
        target?.closest?.("input, textarea, select") &&
        !target.closest?.("[data-docs-text]")
      ) {
        return;
      }
      const inDocs = Boolean(
        allTextSelectedRef.current ||
          target?.closest?.("[data-docs-text], [data-docs-editor], [data-design-docs]"),
      );
      if (!inDocs) return;
      if (!toggleDocsFace(face)) return;
      e.preventDefault();
      e.stopPropagation();
    }
    function onCopy(e: ClipboardEvent) {
      if (!allTextSelectedRef.current) return;
      const texts = blocksRef.current
        .filter((b) => b.type === "text")
        .map((b) => (b.type === "text" ? b.content || "" : ""))
        .filter(Boolean);
      if (!texts.length) return;
      e.preventDefault();
      e.clipboardData?.setData("text/plain", texts.join("\n\n"));
    }
    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("copy", onCopy, true);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("copy", onCopy, true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const docsStyleKey = allTextSelected
    ? blocks
        .map((b) =>
          b.type === "text"
            ? `${b.id}:${b.fontWeight ?? ""}:${b.fontStyle ?? ""}:${b.underline ? 1 : 0}:${JSON.stringify(b.styleRuns || [])}`
            : "",
        )
        .join("\n")
    : "";
  useLayoutEffect(() => {
    if (!allTextSelected) return;
    const root = scrollRef.current;
    if (!root) return;
    // Repainting styled paragraphs drops the highlight; Select All stays selected.
    selectAllDocsBodyText(root);
  }, [allTextSelected, docsStyleKey]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (!(e.ctrlKey || e.metaKey)) return;
      const key = e.key.toLowerCase();
      if (key === "k") {
        const ae = document.activeElement as HTMLElement | null;
        const inDocs =
          ae?.closest?.("[data-docs-text]") ||
          ae?.closest?.("[data-design-docs]");
        if (!inDocs && !docsSelectionRef?.current?.selection) return;
        e.preventDefault();
        e.stopPropagation();
        openLinkEditor("edit");
        return;
      }
      if (key !== "c" && key !== "v") return;
      const ae = document.activeElement as HTMLElement | null;
      const inEditable =
        ae?.isContentEditable ||
        ae?.tagName === "INPUT" ||
        ae?.tagName === "TEXTAREA";
      if (key === "c") {
        if (inEditable) {
          docsEmbedClipboard = null;
          return;
        }
        if (copySelectedEmbed()) e.preventDefault();
        return;
      }
      if (!docsEmbedClipboard) return;
      if (pasteEmbedFromClipboard()) {
        e.preventDefault();
        e.stopPropagation();
      }
    }
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
    // paste/copy close over latest handlers via refs
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    function onClick(e: MouseEvent) {
      const t = e.target as HTMLElement | null;
      if (!t || t.closest?.("[data-design-chrome]")) return;
      const linkEl = t.closest?.("[data-docs-href]") as HTMLElement | null;
      if (!linkEl) {
        if (linkUi?.mode === "preview") setLinkUi(null);
        return;
      }
      const textRoot = linkEl.closest?.(
        "[data-docs-text][data-block-id]",
      ) as HTMLElement | null;
      const blockId = textRoot?.getAttribute("data-block-id");
      const href = linkEl.getAttribute("data-docs-href");
      if (!blockId || !href || !textRoot) return;
      e.preventDefault();
      e.stopPropagation();
      const block = blocksRef.current.find((b) => b.id === blockId);
      if (!block || block.type !== "text") return;
      const off = selectionOffsetsInElement(textRoot);
      const probe = off?.start ?? 0;
      const expanded = expandDocsLinkRange(block, probe, probe);
      const rect =
        lastLineClientRect(linkEl) || linkEl.getBoundingClientRect();
      setLinkUi({
        mode: "preview",
        blockId,
        start: expanded?.start ?? probe,
        end: expanded?.end ?? probe,
        text: expanded
          ? (block.content || "").slice(expanded.start, expanded.end)
          : linkEl.textContent || "",
        href: expanded?.href || href,
        left: rect.left,
        top: rect.bottom,
      });
    }
    window.addEventListener("click", onClick, true);
    return () => window.removeEventListener("click", onClick, true);
  }, [linkUi?.mode]);

  useEffect(() => {
    function onMove(e: PointerEvent) {
      const d = embedDragRef.current;
      if (!d) return;
      const dxScreen = e.clientX - d.startX;
      const dyScreen = e.clientY - d.startY;
      if (!d.moved && dxScreen * dxScreen + dyScreen * dyScreen < 36) return;
      d.moved = true;
      const root = scrollRef.current;
      const list = blocksRef.current;
      const block = list.find((b) => b.id === d.id);
      const w = block?.frame?.width || 320;
      const nextX = clampDocsEmbedOffsetX(
        d.startOffsetX + dxScreen / Math.max(0.2, zoom),
        w,
        innerW,
        inset,
      );
      setEmbedDragOffset({ id: d.id, x: nextX });

      let insertAt = list.length;
      if (root) {
        const nodes = Array.from(
          root.querySelectorAll<HTMLElement>("[data-docs-block]"),
        );
        for (let i = 0; i < nodes.length; i++) {
          const rect = nodes[i]!.getBoundingClientRect();
          if (e.clientY < rect.top + rect.height / 2) {
            const id = nodes[i]!.getAttribute("data-docs-block");
            const idx = list.findIndex((b) => b.id === id);
            insertAt = idx >= 0 ? idx : i;
            break;
          }
        }
        const rect = root.getBoundingClientRect();
        const edge = 48;
        if (e.clientY < rect.top + edge) root.scrollTop -= 18;
        else if (e.clientY > rect.bottom - edge) root.scrollTop += 18;
      }
      embedDropIndexRef.current = insertAt;
      setEmbedDropIndex(insertAt);
    }
    function onUp(e: PointerEvent) {
      const d = embedDragRef.current;
      embedDragRef.current = null;
      if (!d?.moved) {
        embedDropIndexRef.current = null;
        setEmbedDropIndex(null);
        setEmbedDragOffset(null);
        return;
      }
      const list = blocksRef.current;
      const from = list.findIndex((b) => b.id === d.id);
      const block = from >= 0 ? list[from] : null;
      const w = block?.frame?.width || 320;
      const nextX = clampDocsEmbedOffsetX(
        d.startOffsetX + (e.clientX - d.startX) / Math.max(0.2, zoom),
        w,
        innerW,
        inset,
      );

      let to = list.length;
      const root = scrollRef.current;
      if (root) {
        const nodes = Array.from(
          root.querySelectorAll<HTMLElement>("[data-docs-block]"),
        );
        for (let i = 0; i < nodes.length; i++) {
          const rect = nodes[i]!.getBoundingClientRect();
          if (e.clientY < rect.top + rect.height / 2) {
            const id = nodes[i]!.getAttribute("data-docs-block");
            const idx = list.findIndex((b) => b.id === id);
            to = idx >= 0 ? idx : i;
            break;
          }
        }
      }

      if (from >= 0 && block) {
        const next = [...list];
        const patched = {
          ...block,
          frame: {
            x: nextX,
            y: block.frame?.y ?? 0,
            width: block.frame?.width ?? w,
            height: block.frame?.height ?? 180,
          },
        } as DesignBlock;
        next[from] = patched;
        const clamped = Math.max(0, Math.min(next.length, to));
        if (clamped !== from && clamped !== from + 1) {
          const [item] = next.splice(from, 1);
          if (item) {
            const insertAt = clamped > from ? clamped - 1 : clamped;
            next.splice(insertAt, 0, {
              ...item,
              frame: {
                x: nextX,
                y: item.frame?.y ?? 0,
                width: item.frame?.width ?? w,
                height: item.frame?.height ?? 180,
              },
            } as DesignBlock);
          }
        }
        commitBlocks(next);
      }
      embedDropIndexRef.current = null;
      setEmbedDropIndex(null);
      setEmbedDragOffset(null);
    }
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
  }, [onChangeBlocks, zoom, innerW, inset]);

  function openHeader(pageIndex = 0) {
    setEditingChrome("header");
    setEditingChromePage(pageIndex);
    setChromeMenu(null);
    setChromeAllSelected(false);
    onSelectedId(null);
    onChangeView({ showHeader: true });
  }

  function openFooter(pageIndex = 0) {
    setEditingChrome("footer");
    setEditingChromePage(pageIndex);
    setChromeMenu(null);
    setChromeAllSelected(false);
    onSelectedId(null);
    onChangeView({ showFooter: true });
  }

  function noteChromeContentHeight(kind: "header" | "footer", h: number) {
    const next = Math.max(0, Math.ceil(h));
    setChromeMeasuredH((prev) =>
      prev[kind] === next ? prev : { ...prev, [kind]: next },
    );
  }

  return (
    <DocsLiveTextContext.Provider value={readLiveText}>
    <div className="relative flex h-full min-h-0 min-w-0 flex-col" data-design-docs>
      {linkUi && !exportModeForced && !readOnly ? (
        <DocsLinkPopover
          key={`${linkUi.blockId}:${linkUi.start}:${linkUi.href}`}
          state={linkUi}
          onClose={() => setLinkUi(null)}
          onApply={applyLinkUi}
          onUnlink={unlinkFromUi}
          onSwitchMode={(mode) => setLinkUi((cur) => (cur ? { ...cur, mode } : cur))}
        />
      ) : null}
      {findOpen && !exportModeForced && !readOnly ? (
        <div
          role="search"
          className="absolute top-2 right-4 z-50 flex items-center gap-1 rounded-md border border-zinc-200 bg-white p-1 shadow-lg"
        >
          <Search className="ml-1 size-3.5 shrink-0 text-zinc-400" />
          <input
            ref={findInputRef}
            value={findQuery}
            onChange={(event) => {
              const value = event.target.value;
              setFindQuery(value);
              runFind(value, 0);
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                runFind(findQuery, event.shiftKey ? -1 : 1);
              } else if (event.key === "Escape") {
                event.preventDefault();
                setFindOpen(false);
                window.getSelection()?.removeAllRanges();
              }
            }}
            placeholder="Find in document"
            aria-label="Find text in document"
            className="w-48 border-0 bg-transparent px-1 py-1 text-[11px] text-zinc-800 outline-none"
          />
          <span
            className="min-w-10 text-center text-[9.5px] text-zinc-400"
            aria-live="polite"
          >
            {findQuery.trim()
              ? findMatchCount
                ? `${findMatchIndex + 1}/${findMatchCount}`
                : "0/0"
              : ""}
          </span>
          <button
            type="button"
            title="Previous match (Shift+Enter)"
            aria-label="Previous match"
            className="rounded p-1 text-zinc-500 hover:bg-zinc-100"
            onClick={() => runFind(findQuery, -1)}
          >
            <ChevronUp className="size-3.5" />
          </button>
          <button
            type="button"
            title="Next match (Enter)"
            aria-label="Next match"
            className="rounded p-1 text-zinc-500 hover:bg-zinc-100"
            onClick={() => runFind(findQuery, 1)}
          >
            <ChevronDown className="size-3.5" />
          </button>
          <button
            type="button"
            title="Close find"
            aria-label="Close find"
            className="rounded p-1 text-zinc-500 hover:bg-zinc-100"
            onClick={() => {
              setFindOpen(false);
              window.getSelection()?.removeAllRanges();
            }}
          >
            <X className="size-3.5" />
          </button>
        </div>
      ) : null}
      <div
        ref={(node) => {
          scrollRef.current = node;
          if (pageRef && "current" in pageRef) {
            (pageRef as { current: HTMLDivElement | null }).current = node;
          }
        }}
        data-design-page
        data-docs-editor
        data-design-viewport
        data-docs-all-text-sel={allTextSelected ? "1" : undefined}
        className={`docs-scrollbar min-h-0 min-w-0 flex-1 overflow-x-auto overflow-y-auto${
          allTextSelected ? " docs-all-text-sel" : ""
        }`}
        style={{ overflowAnchor: "none" }}
        onPointerMove={(e) => {
          lastPointerRef.current = { x: e.clientX, y: e.clientY };
        }}
        onKeyDownCapture={(e) => {
          if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== "a") return;
          const target = e.target as HTMLElement | null;
          // Header/footer: select chrome text + page number (not the body).
          if (
            editingChrome ||
            target?.closest?.("[data-docs-chrome]")
          ) {
            e.preventDefault();
            e.stopPropagation();
            const root = scrollRef.current;
            const kind =
              editingChrome ||
              (target?.closest?.("[data-docs-chrome='header']")
                ? "header"
                : target?.closest?.("[data-docs-chrome='footer']")
                  ? "footer"
                  : null);
            if (kind && root) {
              const ta = root.querySelector<HTMLTextAreaElement>(
                `[data-docs-chrome="${kind}"] textarea`,
              );
              ta?.focus({ preventScroll: true });
              ta?.select();
            }
            setChromeAllSelected(true);
            setAllTextSelected(false);
            writeDocsSelection(null, false);
            return;
          }
          // Select all Docs body text with a real range (glyph highlight only).
          e.preventDefault();
          e.stopPropagation();
          const root = scrollRef.current;
          if (!root) return;
          setChromeAllSelected(false);
          setAllTextSelected(true);
          writeDocsSelection(null, true);
          selectAllDocsBodyText(root);
        }}
      >
        <div
          className="box-border flex min-w-full flex-col items-center gap-12 px-8 py-12"
          style={{
            /* max-content + min-w-full: center when narrow; full L/R scroll when wide */
            width: "max-content",
            transformOrigin: "top center",
          }}
        >
          <div
            className="flex flex-col items-center gap-12"
            style={{ width: pageW * zoom }}
          >
          {pages.map((pageBlocks, pi) => {
            const editingHeader =
              editingChrome === "header" && editingChromePage === pi;
            const editingFooter =
              editingChrome === "footer" && editingChromePage === pi;
            const headerEmpty =
              !(view.headerText || "").trim() && !pageNumberInHeader;
            const footerEmpty =
              !(view.footerText || "").trim() && !pageNumberInFooter;
            const headerDisplayText =
              view.differentFirstPage && pi === 0 ? "" : view.headerText || "";
            const footerDisplayText =
              view.differentFirstPage && pi === 0 ? "" : view.footerText || "";

            const headerFontPx = designFontSizeCssPx(
              view.headerStyle?.fontSize ?? 10,
              10,
              DOCS_SCREEN_TYPE_SCALE,
            );
            const headerLinePx =
              (view.headerStyle?.lineHeight ?? 1.2) * headerFontPx;
            const headerLines = Math.max(
              1,
              (view.headerText || "").split("\n").length,
            );
            const headerContentPx =
              editingHeader || showHeaderChrome
                ? Math.max(
                    headerLines * headerLinePx,
                    chromeMeasuredH.header,
                  )
                : 0;
            const headerBarPx = editingHeader ? 48 : 0;
            const bodyPadTop = Math.max(
              inset,
              headerMarginPx + headerContentPx + headerBarPx + 8,
            );

            const footerFontPx = designFontSizeCssPx(
              view.footerStyle?.fontSize ?? 10,
              10,
              DOCS_SCREEN_TYPE_SCALE,
            );
            const footerLinePx =
              (view.footerStyle?.lineHeight ?? 1.2) * footerFontPx;
            const footerLines = Math.max(
              1,
              (view.footerText || "").split("\n").length,
            );
            const footerContentPx =
              editingFooter || showFooterChrome
                ? Math.max(
                    footerLines * footerLinePx,
                    chromeMeasuredH.footer,
                  )
                : 0;
            const footerBarPx = editingFooter ? 48 : 0;
            const bodyPadBottom = Math.max(
              inset,
              footerMarginPx + footerContentPx + footerBarPx + 8,
            );

            /** Hover strip stays in the upper margin — never over body text. */
            const headerHoverH = Math.min(
              headerMarginPx + 24,
              Math.max(36, inset - 12),
            );
            const footerHoverH = Math.min(
              footerMarginPx + 24,
              Math.max(36, inset - 12),
            );

            return (
            <div
              key={pi}
              data-docs-page={pi + 1}
              className="relative origin-top"
              style={{
                width: pageW * zoom,
                height: pageH * zoom,
              }}
            >
              <div
                data-design-export-canvas=""
                data-design-export-page=""
                className="absolute top-0 left-0 flex flex-col bg-white"
                style={{
                  width: pageW,
                  height: pageH,
                  transform: `scale(${zoom})`,
                  transformOrigin: "top left",
                  background: (() => {
                    const ov = view.pageBackgroundByPage?.[String(pi + 1)];
                    return ov?.color || view.pageColor || "#ffffff";
                  })(),
                  boxShadow: "0 1px 4px rgba(0,0,0,0.07)",
                }}
              >
                <DocsPageBackgroundImage
                  uploadId={
                    view.pageBackgroundByPage?.[String(pi + 1)]?.image ??
                    view.pageBackgroundImage ??
                    null
                  }
                />

                {/* Body — normal typing starts at page margin; pads grow if chrome is taller. */}
                <div
                  className="relative z-[1] min-h-0 flex-1 overflow-hidden"
                  style={{
                    paddingTop: bodyPadTop,
                    paddingBottom: bodyPadBottom,
                    paddingInline: inset,
                  }}
                  onClick={() => {
                    onSelectedId(null);
                    setChromeAllSelected(false);
                    if (editingChrome) {
                      setEditingChrome(null);
                      setChromeMenu(null);
                    }
                  }}
                >
                  {(() => {
                    const indentCounters: Record<string, number> = {};
                    return pageBlocks.map((block) => {
                      let listNumber: number | undefined;
                      if (
                        block.type === "text" &&
                        block.listStyle === "number"
                      ) {
                        const key = `${block.listVariant ?? 0}:${block.indent ?? 0}`;
                        indentCounters[key] = (indentCounters[key] || 0) + 1;
                        listNumber = indentCounters[key];
                      }
                      return (
                    <Fragment key={block.id}>
                    {embedDropIndex ===
                    blocks.findIndex((b) => b.id === block.id) ? (
                      <div
                        data-export-hide
                        className="my-1 h-0.5 w-full rounded bg-zinc-300"
                        aria-hidden
                      />
                    ) : null}
                    <DocBlockRow
                      block={block}
                      listNumber={listNumber}
                      designBlocks={blocks}
                      width={innerW}
                      pageInset={inset}
                      pageWidth={pageW}
                      citations={worksCitedCitations}
                      citationStyle={citationStyle}
                      dragOffsetX={
                        embedDragOffset?.id === block.id
                          ? embedDragOffset.x
                          : null
                      }
                      selected={selectedId === block.id}
                      embedMaps={embedMaps}
                      embedAssets={embedAssets}
                      mapOverlays={mapOverlays}
                      showMapLabels={showMapLabels}
                      hideOutsideStudyArea={hideOutsideStudyArea}
                      studyArea={studyArea}
                      savedMapViews={savedMapViews}
                      dynamicCtx={dynamicCtx}
                      previewAssetRows={previewAssetRows}
                      projectId={projectId}
                      geojsonByLayer={geojsonByLayer}
                      workflowCaptureKey={workflowCaptureKey}
                      workflowMapAutoFit={workflowMapAutoFit}
                      measureRef={measureRef(block.id)}
                      autoFocusText={
                        block.id === focusTextId ||
                        (pi === 0 &&
                          block.type === "text" &&
                          !(block.content || "").trim() &&
                          block.id ===
                            blocks.find(
                              (b) =>
                                b.type === "text" && !(b.content || "").trim(),
                            )?.id)
                      }
                      onSelect={() => {
                        if (focusTextId && focusTextId !== block.id) {
                          setFocusTextId(null);
                        }
                        onSelectedId(block.id);
                      }}
                      onOpenAssetEdit={
                        onOpenAssetEdit
                          ? () => onOpenAssetEdit(block.id)
                          : undefined
                      }
                      historyEpoch={historyEpoch}
                      onDropText={(plain, start, end) => {
                        if (block.type !== "text") return;
                        flushTyping();
                        pasteTextIntoBlock(block.id, plain, start, end);
                      }}
                      onPatchText={(patch) => {
                        if (block.type !== "text") return;
                        updateBlock(block.id, patch);
                      }}
                      caretOffset={
                        block.id === focusTextId &&
                        lastCaretRef.current?.blockId === block.id
                          ? lastCaretRef.current.offset
                          : undefined
                      }
                      paragraphSpacing={paraSpacingOn}
                      textAfterGap={textAfterGap}
                      onCaretPlaced={() => {
                        const root = scrollRef.current;
                        if (!root) return;
                        scrollDocsToRevealCaret(root, { margin: 28 });
                      }}
                      onRemove={() => removeBlock(block.id)}
                      onMove={(dir) => moveBlock(block.id, dir)}
                      onWrap={(w) => setTextWrap(block.id, w)}
                      onResizeEmbed={(size) => {
                        const prev = block.frame || {
                          x: 0,
                          y: 0,
                          width: size.width,
                          height: size.height,
                        };
                        const nextW = size.width;
                        const nextH = size.height;
                        const nextX = clampDocsEmbedOffsetX(
                          (prev.x ?? 0) + (size.deltaX || 0),
                          nextW,
                          innerW,
                          inset,
                        );
                        updateBlock(block.id, {
                          frame: {
                            x: nextX,
                            y: prev.y ?? 0,
                            width: nextW,
                            height: nextH,
                          },
                        });
                      }}
                      onResizeActiveChange={(active) => {
                        if (active) beginEmbedResizeAnchor(block.id);
                        else endEmbedResizeAnchor();
                      }}
                      onEmbedResizeSync={syncEmbedResizeAnchor}
                      onOpenEmbedOptions={
                        onOpenEmbedOptions
                          ? () => onOpenEmbedOptions(block.id)
                          : undefined
                      }
                      onCamera={(camera) => updateBlock(block.id, { camera })}
                      mapAdjustActive={mapAdjustId === block.id}
                      canMoveUp={
                        blocks.findIndex((b) => b.id === block.id) > 0
                      }
                      canMoveDown={
                        blocks.findIndex((b) => b.id === block.id) <
                        blocks.length - 1
                      }
                      onEmbedDragStart={(e) => {
                        if (block.locked || mapAdjustId === block.id) return;
                        const t = e.target as HTMLElement;
                        if (
                          t.closest("[data-docs-resize]") ||
                          t.closest("[data-design-chrome]")
                        ) {
                          return;
                        }
                        onSelectedId(block.id);
                        embedDragRef.current = {
                          id: block.id,
                          startX: e.clientX,
                          startY: e.clientY,
                          startOffsetX: block.frame?.x ?? 0,
                          moved: false,
                        };
                      }}
                      spellCheckEnabled={spellCheckEnabled}
                    />
                    </Fragment>
                      );
                    });
                  })()}
                  {embedDropIndex === blocks.length ? (
                    <div
                      data-export-hide
                      className="my-1 h-0.5 w-full rounded bg-zinc-300"
                      aria-hidden
                    />
                  ) : null}
                  <div className="pointer-events-none clear-both h-0 w-full" aria-hidden />
                </div>

                {/* Header overlay — margin only; outer is non-hit so body stays clickable. */}
                <div
                  data-docs-chrome="header"
                  className="pointer-events-none absolute inset-x-0 top-0 z-[3]"
                  style={{
                    paddingTop: headerMarginPx,
                    paddingInline: inset,
                  }}
                >
                  {editingHeader ? (
                    <div
                      className="pointer-events-auto"
                      ref={(el) => {
                        if (!el) return;
                        noteChromeContentHeight("header", el.offsetHeight);
                        const ro = new ResizeObserver(() => {
                          noteChromeContentHeight("header", el.offsetHeight);
                        });
                        ro.observe(el);
                        return () => ro.disconnect();
                      }}
                    >
                      <div className="flex w-full items-baseline justify-between gap-3">
                        <textarea
                          autoFocus
                          spellCheck={spellCheckEnabled}
                          rows={Math.max(
                            1,
                            (view.headerText || "").split("\n").length,
                          )}
                          value={view.headerText || ""}
                          onChange={(e) => {
                            setChromeAllSelected(false);
                            onChangeView({ headerText: e.target.value });
                            const el = e.target;
                            el.style.height = "auto";
                            el.style.height = `${el.scrollHeight}px`;
                          }}
                          onKeyDown={(e) => {
                            if (e.key === "Escape") {
                              setEditingChrome(null);
                              setChromeMenu(null);
                              setChromeAllSelected(false);
                            }
                          }}
                          ref={(el) => {
                            if (!el) return;
                            el.style.height = "auto";
                            el.style.height = `${el.scrollHeight}px`;
                          }}
                          placeholder="Header"
                          className={`min-w-0 flex-1 resize-none overflow-hidden border-0 bg-transparent outline-none placeholder:text-zinc-300 ${
                            chromeAllSelected ? "rounded-sm bg-[var(--accent-soft)]" : ""
                          }`}
                          style={chromeTextStyle(view.headerStyle)}
                        />
                        {pageNumberInHeader ? (
                          <span
                            className={`shrink-0 tabular-nums ${
                              chromeAllSelected
                                ? "rounded-sm bg-[var(--accent-soft)]"
                                : ""
                            }`}
                            style={chromeTextStyle(view.headerStyle)}
                          >
                            {pageNumberFor(pi) || ""}
                          </span>
                        ) : null}
                      </div>
                      <DocsChromeBar
                        label="Header"
                        menuOpen={chromeMenu}
                        onToggleMenu={() =>
                          setChromeMenu((m) => (m ? null : "main"))
                        }
                        panelRef={chromePanelRef}
                        kind="header"
                        view={view}
                        onChangeView={onChangeView}
                        setMenu={setChromeMenu}
                        onRemove={() => {
                          onChangeView({
                            showHeader: false,
                            headerText: "",
                            headerStyle: null,
                            ...(pageNumberInHeader
                              ? {
                                  showPageNumber: false,
                                  pageNumbersStartFromSecond: false,
                                }
                              : {}),
                          });
                          setEditingChrome(null);
                          setChromeMenu(null);
                          setChromeAllSelected(false);
                        }}
                        onCloseMenu={() => setChromeMenu(null)}
                        onDone={() => {
                          setEditingChrome(null);
                          setChromeMenu(null);
                          setChromeAllSelected(false);
                        }}
                        pageInset={inset}
                      />
                    </div>
                  ) : showHeaderChrome ? (
                    <div
                      className="pointer-events-auto flex w-full min-h-[1.2em] cursor-text items-baseline justify-between gap-3"
                      ref={(el) => {
                        if (!el) return;
                        noteChromeContentHeight("header", el.offsetHeight);
                        const ro = new ResizeObserver(() => {
                          noteChromeContentHeight("header", el.offsetHeight);
                        });
                        ro.observe(el);
                        return () => ro.disconnect();
                      }}
                      onDoubleClick={(e) => {
                        e.stopPropagation();
                        openHeader(pi);
                      }}
                    >
                      <p
                        className="min-w-0 flex-1 whitespace-pre-wrap"
                        style={chromeTextStyle(view.headerStyle)}
                      >
                        {headerDisplayText}
                      </p>
                      {pageNumberInHeader ? (
                        <span
                          className="shrink-0 tabular-nums"
                          style={chromeTextStyle(view.headerStyle)}
                        >
                          {pageNumberFor(pi) || ""}
                        </span>
                      ) : null}
                    </div>
                  ) : null}
                </div>

                {!editingHeader ? (
                  <div
                    data-export-hide
                    data-docs-chrome="header"
                    className="pointer-events-none absolute inset-x-0 top-0 z-[4] flex justify-center"
                    style={{ height: headerHoverH }}
                  >
                    <div className="group/header pointer-events-auto self-start pt-1.5">
                      <button
                        type="button"
                        className="h-fit cursor-pointer rounded-md border border-zinc-200/90 bg-white/95 px-2.5 py-1 text-[10px] text-zinc-400 opacity-0 shadow-sm transition-opacity group-hover/header:opacity-100 hover:text-zinc-600 focus-visible:opacity-100"
                        onClick={(e) => {
                          e.stopPropagation();
                          openHeader(pi);
                        }}
                      >
                        {showHeaderChrome && !headerEmpty
                          ? "Edit header"
                          : "Add header"}
                      </button>
                    </div>
                  </div>
                ) : null}

                {/* Footer overlay */}
                <div
                  data-docs-chrome="footer"
                  className="pointer-events-none absolute inset-x-0 bottom-0 z-[3] flex flex-col justify-end"
                  style={{
                    paddingBottom: footerMarginPx,
                    paddingInline: inset,
                  }}
                >
                  {editingFooter ? (
                    <div
                      className="pointer-events-auto"
                      ref={(el) => {
                        if (!el) return;
                        noteChromeContentHeight("footer", el.offsetHeight);
                        const ro = new ResizeObserver(() => {
                          noteChromeContentHeight("footer", el.offsetHeight);
                        });
                        ro.observe(el);
                        return () => ro.disconnect();
                      }}
                    >
                      <DocsChromeBar
                        label="Footer"
                        menuOpen={chromeMenu}
                        onToggleMenu={() =>
                          setChromeMenu((m) => (m ? null : "main"))
                        }
                        panelRef={chromePanelRef}
                        kind="footer"
                        view={view}
                        onChangeView={onChangeView}
                        setMenu={setChromeMenu}
                        onRemove={() => {
                          onChangeView({
                            showFooter: false,
                            footerText: "",
                            footerStyle: null,
                            ...(pageNumberInFooter
                              ? {
                                  showPageNumber: false,
                                  pageNumbersStartFromSecond: false,
                                }
                              : {}),
                          });
                          setEditingChrome(null);
                          setChromeMenu(null);
                          setChromeAllSelected(false);
                        }}
                        onCloseMenu={() => setChromeMenu(null)}
                        onDone={() => {
                          setEditingChrome(null);
                          setChromeMenu(null);
                          setChromeAllSelected(false);
                        }}
                        pageInset={inset}
                      />
                      <div className="flex w-full items-baseline justify-between gap-3">
                        <textarea
                          autoFocus
                          spellCheck={spellCheckEnabled}
                          rows={Math.max(
                            1,
                            (view.footerText || "").split("\n").length,
                          )}
                          value={view.footerText || ""}
                          onChange={(e) => {
                            setChromeAllSelected(false);
                            onChangeView({ footerText: e.target.value });
                            const el = e.target;
                            el.style.height = "auto";
                            el.style.height = `${el.scrollHeight}px`;
                          }}
                          onKeyDown={(e) => {
                            if (e.key === "Escape") {
                              setEditingChrome(null);
                              setChromeMenu(null);
                              setChromeAllSelected(false);
                            }
                          }}
                          ref={(el) => {
                            if (!el) return;
                            el.style.height = "auto";
                            el.style.height = `${el.scrollHeight}px`;
                          }}
                          placeholder="Footer"
                          className={`min-w-0 flex-1 resize-none overflow-hidden border-0 bg-transparent outline-none placeholder:text-zinc-300 ${
                            chromeAllSelected ? "rounded-sm bg-[var(--accent-soft)]" : ""
                          }`}
                          style={chromeTextStyle(view.footerStyle)}
                        />
                        {pageNumberInFooter ? (
                          <span
                            className={`shrink-0 tabular-nums ${
                              chromeAllSelected
                                ? "rounded-sm bg-[var(--accent-soft)]"
                                : ""
                            }`}
                            style={chromeTextStyle(view.footerStyle)}
                          >
                            {pageNumberFor(pi) || ""}
                          </span>
                        ) : null}
                      </div>
                    </div>
                  ) : showFooterChrome ? (
                    <div
                      className="pointer-events-auto flex w-full min-h-[1.2em] cursor-text items-baseline justify-between gap-3"
                      ref={(el) => {
                        if (!el) return;
                        noteChromeContentHeight("footer", el.offsetHeight);
                        const ro = new ResizeObserver(() => {
                          noteChromeContentHeight("footer", el.offsetHeight);
                        });
                        ro.observe(el);
                        return () => ro.disconnect();
                      }}
                      onDoubleClick={(e) => {
                        e.stopPropagation();
                        openFooter(pi);
                      }}
                    >
                      <p
                        className="min-w-0 flex-1 whitespace-pre-wrap"
                        style={chromeTextStyle(view.footerStyle)}
                      >
                        {footerDisplayText}
                      </p>
                      {pageNumberInFooter ? (
                        <span
                          className="shrink-0 tabular-nums"
                          style={chromeTextStyle(view.footerStyle)}
                        >
                          {pageNumberFor(pi) || ""}
                        </span>
                      ) : null}
                    </div>
                  ) : null}
                </div>

                {!editingFooter ? (
                  <div
                    data-export-hide
                    data-docs-chrome="footer"
                    className="pointer-events-none absolute inset-x-0 bottom-0 z-[4] flex items-end justify-center"
                    style={{ height: footerHoverH }}
                  >
                    <div className="group/footer pointer-events-auto self-end pb-1.5">
                      <button
                        type="button"
                        className="h-fit cursor-pointer rounded-md border border-zinc-200/90 bg-white/95 px-2.5 py-1 text-[10px] text-zinc-400 opacity-0 shadow-sm transition-opacity group-hover/footer:opacity-100 hover:text-zinc-600 focus-visible:opacity-100"
                        onClick={(e) => {
                          e.stopPropagation();
                          openFooter(pi);
                        }}
                      >
                        {showFooterChrome && !footerEmpty
                          ? "Edit footer"
                          : "Add footer"}
                      </button>
                    </div>
                  </div>
                ) : null}
              </div>
            </div>
            );
          })}
          </div>
        </div>
      </div>

      <div className="pointer-events-none absolute bottom-3 left-3 z-10">
        {showWordCount && !hideWordCountForWorkflow ? (
          <button
            type="button"
            data-export-hide
            className="pointer-events-auto cursor-pointer rounded-full bg-white/90 px-2.5 py-1 text-[10px] font-medium tabular-nums text-zinc-600 shadow-sm ring-1 ring-zinc-200/80 hover:bg-white hover:text-zinc-900"
            title="Word count — click for details"
            onClick={() => onWordCountOpenChange?.(true)}
          >
            {wordCount.words.toLocaleString()}{" "}
            {wordCount.words === 1 ? "word" : "words"}
          </button>
        ) : null}
      </div>
      <div
        data-export-hide
        className="pointer-events-none absolute right-7 bottom-3 z-10 rounded-full bg-white/90 px-2.5 py-1 text-[10px] font-medium tabular-nums text-zinc-500 shadow-sm ring-1 ring-zinc-200/80"
      >
        Page {currentPage} of {pageCount}
      </div>

      {wordCountOpen ? (
        <WordCountDialog
          count={wordCount}
          onClose={() => onWordCountOpenChange?.(false)}
        />
      ) : null}

      <DesignConfirmDialog
        open={Boolean(pendingRemoveId)}
        title="Remove Element"
        message="This removes it from the page."
        confirmLabel="Remove"
        onConfirm={confirmRemoveBlock}
        onCancel={() => {
          pendingRemoveIdRef.current = null;
          setPendingRemoveId(null);
        }}
      />
    </div>
    </DocsLiveTextContext.Provider>
  );
}

function DocsChromeBar({
  label,
  kind,
  menuOpen,
  onToggleMenu,
  panelRef,
  view,
  onChangeView,
  setMenu,
  onRemove,
  onCloseMenu,
  onDone,
  pageInset = 96,
}: {
  label: string;
  kind: "header" | "footer";
  menuOpen: null | "main" | "page-numbers" | "format";
  onToggleMenu: () => void;
  panelRef: RefObject<HTMLDivElement | null>;
  view: DesignViewState;
  onChangeView: (patch: Partial<DesignViewState>) => void;
  setMenu: (m: null | "main" | "page-numbers" | "format") => void;
  onRemove: () => void;
  onCloseMenu: () => void;
  onDone: () => void;
  pageInset?: number;
}) {
  const isHeader = kind === "header";
  const placementIsHeader = view.pageNumberPlacement === "header";
  /** First-time / unset: Header is the default selection when opening Page numbers. */
  const headerSelected =
    Boolean(view.showPageNumber) && placementIsHeader
      ? true
      : !view.showPageNumber && isHeader;
  const footerSelected =
    Boolean(view.showPageNumber) && !placementIsHeader
      ? true
      : !view.showPageNumber && !isHeader;
  const pageNumOn =
    Boolean(view.showPageNumber) &&
    (isHeader ? placementIsHeader : !placementIsHeader);

  return (
    <div
      data-export-hide
      className={`relative ${isHeader ? "mt-1.5" : "mb-1.5"}`}
      style={{
        width: `calc(100% + ${pageInset * 2}px)`,
        marginLeft: -pageInset,
      }}
    >
      <div className="flex items-center justify-between gap-3 border-y border-zinc-200 bg-zinc-50/95 px-3 py-1.5">
        <span className="text-[10px] font-semibold tracking-wide text-zinc-500 uppercase">
          {label}
        </span>
        <div className="flex items-center gap-2.5">
          <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-zinc-600">
            <input
              type="checkbox"
              checked={Boolean(view.differentFirstPage)}
              onChange={(e) =>
                onChangeView({ differentFirstPage: e.target.checked })
              }
              className="size-3.5 rounded border-zinc-300 accent-[var(--accent)]"
            />
            Different first page
          </label>
          <button
            type="button"
            className={`inline-flex cursor-pointer items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors ${
              menuOpen
                ? "border-[var(--accent)]/40 bg-[var(--accent-soft)] text-[var(--accent)]"
                : "border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50 hover:text-zinc-800"
            }`}
            onClick={(e) => {
              e.stopPropagation();
              onToggleMenu();
            }}
          >
            Options
            <ChevronDown
              className={`size-3 transition-transform ${menuOpen ? "rotate-180" : ""}`}
              strokeWidth={1.75}
            />
          </button>
        </div>
      </div>

      {menuOpen ? (
        <div
          ref={panelRef}
          data-export-hide
          className={`absolute right-3 z-30 w-[15.5rem] rounded-md border border-zinc-200 bg-white py-1.5 text-[11px] shadow-lg ${
            isHeader ? "top-full mt-1" : "bottom-full mb-1"
          }`}
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
        >
          {menuOpen === "main" ? (
            <>
              <p className="px-2.5 pt-0.5 pb-1 text-[9px] font-semibold tracking-wide text-zinc-400 uppercase">
                {label} options
              </p>
              <button
                type="button"
                className="block w-full px-2.5 py-1.5 text-left text-[11px] text-zinc-700 hover:bg-zinc-50"
                onClick={() => setMenu("format")}
              >
                {label} format
              </button>
              <button
                type="button"
                className="block w-full px-2.5 py-1.5 text-left text-[11px] text-zinc-700 hover:bg-zinc-50"
                onClick={() => {
                  // First open: enable numbers in the chrome you're editing (Header by default).
                  if (!view.showPageNumber) {
                    onChangeView(
                      isHeader
                        ? {
                            showPageNumber: true,
                            pageNumberPlacement: "header",
                            showHeader: true,
                          }
                        : {
                            showPageNumber: true,
                            pageNumberPlacement: "footer",
                            showFooter: true,
                          },
                    );
                  }
                  setMenu("page-numbers");
                }}
              >
                Page numbers
              </button>
              <div className="my-1 border-t border-zinc-100" />
              <button
                type="button"
                className="block w-full px-2.5 py-1.5 text-left text-[11px] text-zinc-500 hover:bg-zinc-50 hover:text-zinc-800"
                onClick={onRemove}
              >
                Remove {label.toLowerCase()}
              </button>
            </>
          ) : null}

          {menuOpen === "page-numbers" ? (
            <div className="space-y-2.5 px-2.5 py-1">
              <p className="text-[9px] font-semibold tracking-wide text-zinc-400 uppercase">
                Page numbers
              </p>
              <div>
                <p className="mb-1 text-[10px] font-medium text-zinc-500">
                  Position
                </p>
                <div className="grid grid-cols-2 gap-1">
                  <button
                    type="button"
                    className={`rounded-md px-2 py-1.5 text-[11px] font-medium ${
                      headerSelected
                        ? "bg-zinc-900 text-white"
                        : "bg-zinc-100 text-zinc-600 hover:bg-zinc-200"
                    }`}
                    onClick={() =>
                      onChangeView({
                        showPageNumber: true,
                        pageNumberPlacement: "header",
                        showHeader: true,
                      })
                    }
                  >
                    Header
                  </button>
                  <button
                    type="button"
                    className={`rounded-md px-2 py-1.5 text-[11px] font-medium ${
                      footerSelected
                        ? "bg-zinc-900 text-white"
                        : "bg-zinc-100 text-zinc-600 hover:bg-zinc-200"
                    }`}
                    onClick={() =>
                      onChangeView({
                        showPageNumber: true,
                        pageNumberPlacement: "footer",
                        showFooter: true,
                      })
                    }
                  >
                    Footer
                  </button>
                </div>
                <label
                  className={`mt-2 flex items-center gap-2 text-[11px] ${
                    pageNumOn
                      ? "cursor-pointer text-zinc-700"
                      : "cursor-not-allowed text-zinc-300"
                  }`}
                >
                  <input
                    type="checkbox"
                    disabled={!pageNumOn}
                    checked={pageNumOn && !view.pageNumbersStartFromSecond}
                    onChange={(e) =>
                      onChangeView({
                        pageNumbersStartFromSecond: !e.target.checked,
                      })
                    }
                    className="size-3.5 rounded border-zinc-300 accent-[var(--accent)]"
                  />
                  Show on first page
                </label>
              </div>
              <div>
                <p className="mb-1 text-[10px] font-medium text-zinc-500">
                  Numbering
                </p>
                <label className="flex items-center gap-2 text-[11px] text-zinc-700">
                  Start at
                  <input
                    type="number"
                    min={1}
                    max={999}
                    value={1}
                    disabled
                    title="Custom start index coming later"
                    className="w-12 rounded-md border border-zinc-200 bg-zinc-50 px-1.5 py-1 text-[11px] outline-none"
                  />
                </label>
              </div>
              <div className="flex justify-end gap-1.5 border-t border-zinc-100 pt-2">
                <button
                  type="button"
                  className="cursor-pointer rounded-md px-2.5 py-1 text-[11px] font-medium text-zinc-500 hover:bg-zinc-100 hover:text-zinc-800"
                  onClick={() => {
                    onChangeView({
                      showPageNumber: false,
                      pageNumbersStartFromSecond: false,
                    });
                    onCloseMenu();
                  }}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="cursor-pointer rounded-md bg-zinc-900 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-zinc-800"
                  onClick={onCloseMenu}
                >
                  Apply
                </button>
              </div>
            </div>
          ) : null}

          {menuOpen === "format" ? (
            <div className="space-y-2.5 px-2.5 py-1">
              <p className="text-[9px] font-semibold tracking-wide text-zinc-400 uppercase">
                Headers & footers
              </p>
              <label className="block text-[11px] text-zinc-600">
                {isHeader
                  ? "Header (inches from top)"
                  : "Footer (inches from bottom)"}
                <input
                  type="number"
                  min={0}
                  max={2}
                  step={0.1}
                  value={
                    isHeader
                      ? (view.headerMarginIn ?? 0.5)
                      : (view.footerMarginIn ?? 0.5)
                  }
                  onChange={(e) => {
                    const n = Math.max(
                      0,
                      Math.min(2, Number(e.target.value) || 0),
                    );
                    onChangeView(
                      isHeader ? { headerMarginIn: n } : { footerMarginIn: n },
                    );
                  }}
                  className="mt-1 w-full rounded-md border border-zinc-200 bg-white px-2 py-1.5 text-[11px] outline-none focus:border-zinc-400"
                />
              </label>
              <label className="flex cursor-pointer items-center gap-2 text-[11px] text-zinc-700">
                <input
                  type="checkbox"
                  checked={Boolean(view.differentFirstPage)}
                  onChange={(e) =>
                    onChangeView({ differentFirstPage: e.target.checked })
                  }
                  className="size-3.5 rounded border-zinc-300 accent-[var(--accent)]"
                />
                Different first page
              </label>
              <label className="flex cursor-pointer items-center gap-2 text-[11px] text-zinc-700">
                <input
                  type="checkbox"
                  checked={Boolean(view.differentOddEven)}
                  onChange={(e) =>
                    onChangeView({ differentOddEven: e.target.checked })
                  }
                  className="size-3.5 rounded border-zinc-300 accent-[var(--accent)]"
                />
                Different odd & even
              </label>
              <div className="flex justify-end gap-1.5 border-t border-zinc-100 pt-2">
                <button
                  type="button"
                  className="cursor-pointer rounded-md px-2.5 py-1 text-[11px] font-medium text-zinc-500 hover:bg-zinc-100 hover:text-zinc-800"
                  onClick={onCloseMenu}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="cursor-pointer rounded-md bg-zinc-900 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-zinc-800"
                  onClick={onDone}
                >
                  Apply
                </button>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function WordCountDialog({
  count,
  onClose,
}: {
  count: DesignWordCount;
  onClose: () => void;
}) {
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/25 p-4">
      <div
        className="w-full max-w-xs rounded-xl border border-zinc-200 bg-white shadow-2xl"
        role="dialog"
        aria-label="Word count"
      >
        <div className="flex items-center justify-between border-b border-zinc-100 px-4 py-2.5">
          <h3 className="text-sm font-semibold text-zinc-900">Word count</h3>
          <button
            type="button"
            className="rounded-md px-1.5 py-0.5 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
            onClick={onClose}
            aria-label="Close"
          >
            ✕
          </button>
        </div>
        <dl className="space-y-2 px-4 py-3 text-[12px]">
          <div className="flex justify-between gap-4">
            <dt className="text-zinc-500">Pages</dt>
            <dd className="tabular-nums font-medium text-zinc-900">
              {count.pages}
            </dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-zinc-500">Words</dt>
            <dd className="tabular-nums font-medium text-zinc-900">
              {count.words.toLocaleString()}
            </dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-zinc-500">Characters</dt>
            <dd className="tabular-nums font-medium text-zinc-900">
              {count.characters.toLocaleString()}
            </dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-zinc-500">Characters excluding spaces</dt>
            <dd className="tabular-nums font-medium text-zinc-900">
              {count.charactersNoSpaces.toLocaleString()}
            </dd>
          </div>
        </dl>
        <div className="border-t border-zinc-100 px-4 py-2.5 text-right">
          <button
            type="button"
            className="btn-accent"
            onClick={onClose}
          >
            OK
          </button>
        </div>
      </div>
    </div>
  );
}

function WorksCitedEntryText({
  text,
  url,
}: {
  text: string;
  url?: string | null;
}) {
  const href = normalizeDocsHref(url || "");
  const range = href ? citationUrlRangeInText(text, url) : null;
  if (!href || !range) return <>{text}</>;
  return (
    <>
      {text.slice(0, range.start)}
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        data-docs-href={href}
        className="text-[#1a73e8] underline"
      >
        {text.slice(range.start, range.end)}
      </a>
      {text.slice(range.end)}
    </>
  );
}

function WorksCitedSection({
  citations,
  styleId,
}: {
  citations: DesignCitation[];
  styleId: CitationStyleId;
}) {
  const meta = citationStyleMeta(styleId);
  const sorted = sortCitationsForStyle(citations, styleId);
  return (
    <div className="works-cited border-t border-zinc-300 pt-3">
      <h2
        className="mb-3 text-[14px] font-bold tracking-wide text-zinc-900 uppercase"
        style={{ fontFamily: fontStack("arial") }}
      >
        {meta.worksCitedTitle}
      </h2>
      {!sorted.length ? (
        <p className="text-[11px] text-zinc-400 italic">
          Select citations on the Citations → Page tab to build this list.
        </p>
      ) : (
        <ol
          className={`flex flex-col gap-2.5 ${styleId === "ieee" ? "list-none pl-0" : "list-none pl-0"}`}
        >
          {sorted.map((c, i) => (
            <li
              key={c.id}
              className="text-[11px] leading-snug text-zinc-800"
              style={{
                fontFamily: fontStack("arial"),
                paddingLeft: styleId === "ieee" ? 0 : 24,
                textIndent: styleId === "ieee" ? 0 : -24,
              }}
            >
              <WorksCitedEntryText
                text={formatCitationEntry(c, styleId, i + 1)}
                url={c.url}
              />
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

function DocBlockRow({
  block,
  listNumber,
  designBlocks,
  width,
  pageInset = 0,
  pageWidth,
  dragOffsetX = null,
  selected,
  embedMaps,
  embedAssets,
  mapOverlays = [],
  showMapLabels = true,
  hideOutsideStudyArea = false,
  studyArea,
  savedMapViews,
  dynamicCtx,
  measureRef,
  onSelect,
  onOpenAssetEdit,
  onOpenEmbedOptions,
  onDropText,
  onPatchText,
  onRemove,
  onMove,
  onWrap: _onWrap,
  onResizeEmbed,
  onResizeActiveChange,
  onEmbedResizeSync,
  onCamera,
  canMoveUp,
  canMoveDown,
  previewAssetRows = {},
  projectId,
  geojsonByLayer = {},
  workflowCaptureKey = null,
  workflowMapAutoFit = false,
  autoFocusText = false,
  caretOffset,
  mapAdjustActive = false,
  onEmbedDragStart,
  paragraphSpacing = true,
  textAfterGap = DOCS_PARA_AFTER,
  onCaretPlaced,
  historyEpoch = 0,
  citations = [],
  citationStyle = "apa",
  spellCheckEnabled = true,
}: {
  block: DesignBlock;
  listNumber?: number;
  designBlocks: DesignBlock[];
  width: number;
  pageInset?: number;
  pageWidth: number;
  dragOffsetX?: number | null;
  selected: boolean;
  embedMaps: MapBlock[];
  embedAssets: PlaceholderBlock[];
  mapOverlays?: import("@/components/workspace/WorkspaceMapView").MapOverlay[];
  showMapLabels?: boolean;
  hideOutsideStudyArea?: boolean;
  studyArea: Record<string, unknown> | null;
  savedMapViews: SavedMapView[];
  dynamicCtx: DynamicTextContext;
  measureRef: (el: HTMLDivElement | null) => void;
  onSelect: () => void;
  onOpenAssetEdit?: () => void;
  onOpenEmbedOptions?: () => void;
  /** Dropped plain text replacing [start, end) of this paragraph. */
  onDropText?: (plain: string, start: number, end: number) => void;
  onPatchText?: (patch: Partial<Extract<DesignBlock, { type: "text" }>>) => void;
  onRemove: () => void;
  onMove: (dir: -1 | 1) => void;
  onWrap: (wrap: DesignTextWrap) => void;
  onResizeEmbed?: (size: DocsEmbedResizeResult) => void;
  onResizeActiveChange?: (active: boolean) => void;
  /** After a live resize preview paint — keep embed screen Y stable. */
  onEmbedResizeSync?: () => void;
  onCamera: (camera: { center: [number, number]; zoom: number }) => void;
  canMoveUp: boolean;
  canMoveDown: boolean;
  previewAssetRows?: Record<string, Record<string, unknown>[]>;
  projectId?: string;
  autoFocusText?: boolean;
  /** Caret offset when auto-focusing after Enter / Backspace merge. */
  caretOffset?: number;
  geojsonByLayer?: Record<string, FeatureCollection | undefined>;
  workflowCaptureKey?: string | null;
  workflowMapAutoFit?: boolean;
  mapAdjustActive?: boolean;
  onEmbedDragStart?: (e: ReactPointerEvent) => void;
  /** Docs: extra space after each paragraph block (default on). */
  paragraphSpacing?: boolean;
  /** Pixel after-gap for text blocks (must match pagination packing). */
  textAfterGap?: number;
  onCaretPlaced?: () => void;
  historyEpoch?: number;
  citations?: import("@/lib/design-document").DesignCitation[];
  citationStyle?: import("@/lib/design-document").CitationStyleId;
  spellCheckEnabled?: boolean;
}) {
  const [resizePreview, setResizePreview] = useState<DocsEmbedResizeResult | null>(
    null,
  );
  useLayoutEffect(() => {
    if (!resizePreview) return;
    onEmbedResizeSync?.();
  }, [resizePreview, onEmbedResizeSync]);
  const ringClass = selectionRingClass(
    block.type,
    block.type === "map-chrome" ? block.chrome : undefined,
  );
  const isEmbed =
    block.type === "map-embed" ||
    block.type === "asset-embed" ||
    block.type === "analysis-embed" ||
    block.type === "map-chrome";
  const isWorksCited = block.type === "works-cited";
  const wrapMode = normalizeDocsEmbedFlow(block.textWrap);
  const maxEmbedW = pageWidth;
  const defaultEmbedW = Math.round(width * (wrapMode === "break" ? 0.92 : 0.46));
  const baseW = Math.min(
    maxEmbedW,
    Math.max(80, block.frame?.width || defaultEmbedW),
  );
  const defaultEmbedH =
    block.type === "map-embed"
      ? wrapMode === "break"
        ? 220
        : 160
      : block.type === "asset-embed" &&
          (block.kind === "stats" || block.kind === "variable")
        ? 96
        : wrapMode === "break"
          ? 200
          : 148;
  const baseH = Math.max(60, block.frame?.height || defaultEmbedH);
  const embedW = resizePreview?.width ?? baseW;
  const embedH = resizePreview?.height ?? baseH;
  const offsetX =
    dragOffsetX != null
      ? dragOffsetX
      : clampDocsEmbedOffsetX(
          (block.frame?.x ?? 0) + (resizePreview?.deltaX ?? 0),
          embedW,
          width,
          pageInset,
        );

  // Text after wrap floats shares the column. Break clears above/below.
  const layoutStyle: CSSProperties = isWorksCited
    ? {
        display: "block",
        clear: "both",
        width: "100%",
        marginTop: 8,
        marginBottom: 16,
        position: "relative",
        zIndex: 1,
      }
    : isEmbed
    ? {
        ...docsEmbedLayoutStyle({
          wrap: wrapMode,
          widthPx: embedW,
          pageInnerW: width,
          inset: pageInset,
          offsetX,
        }),
        // Selected embeds paint above following text so the options ribbon stays usable.
        zIndex: selected ? 40 : 2,
      }
    : {
        clear: "none",
        display: "block",
        width: "100%",
        overflow: "visible",
        marginBottom: paragraphSpacing ? textAfterGap : BLOCK_GAP,
        marginTop: 0,
        position: "relative",
        zIndex: 1,
      };

  const optionsLabel =
    block.type === "map-embed"
      ? "Map Options"
      : block.type === "asset-embed" && block.kind === "snapshot"
        ? "Image Options"
        : block.type === "asset-embed" && block.kind === "chart"
          ? "Chart Options"
          : block.type === "asset-embed" && block.kind === "table"
            ? "Table Options"
            : "Object Options";

  const showCaption = block.showCaption !== false;
  const captionFallback =
    block.type === "map-embed"
      ? (
          resolveDesignMapBlock(block, embedMaps) as MapBlock | null
        )?.title || ""
      : block.type === "asset-embed"
        ? block.showTitle === false
          ? ""
          : block.title ||
            (block.kind === "chart"
              ? ""
              : block.kind === "table"
                ? "Table"
                : "")
        : "";

  return (
    <div
      ref={measureRef}
      data-docs-block={block.id}
      data-presence-focus={selected ? "1" : undefined}
      data-docs-embed={isEmbed ? "1" : undefined}
      className={`relative ${isEmbed && !block.locked ? "cursor-grab active:cursor-grabbing" : ""}`}
      title={
        isEmbed
          ? "Drag to move · resize corners · double-click for options"
          : undefined
      }
      data-design-export-overlay={
        block.type !== "map-embed" &&
        (block.type === "map-chrome" ||
          block.type === "asset-embed" ||
          block.type === "analysis-embed" ||
          block.type === "text")
          ? ""
          : undefined
      }
      style={layoutStyle}
      onClick={(e) => {
        if (block.type === "text") return;
        e.stopPropagation();
        onSelect();
      }}
      onPointerDown={(e) => {
        if (!isEmbed) return;
        onEmbedDragStart?.(e);
      }}
      onDoubleClick={(e) => {
        if (!isEmbed) return;
        e.stopPropagation();
        e.preventDefault();
        if (
          block.type === "asset-embed" &&
          (block.kind === "stats" ||
            block.kind === "variable" ||
            block.kind === "snapshot")
        ) {
          onOpenAssetEdit?.();
          return;
        }
        onOpenEmbedOptions?.();
      }}
    >
      {selected && isEmbed ? (
        <div
          data-export-hide
          className={`pointer-events-none absolute inset-0 z-[1] ring-1 ring-zinc-400 ${ringClass}`}
          aria-hidden
        />
      ) : null}
      {selected && isEmbed ? (
        <DocsEmbedResizeHandles
          width={baseW}
          height={baseH}
          maxWidth={maxEmbedW}
          locked={Boolean(block.locked)}
          lockAspect={
            block.type === "map-chrome" && block.chrome === "legend"
          }
          onResizePreview={setResizePreview}
          onResizeActiveChange={onResizeActiveChange}
          onResizeCommit={(size) => {
            setResizePreview(null);
            onResizeEmbed?.(size);
          }}
        />
      ) : null}
      {selected && isEmbed ? (
        <DocsEmbedToolbar
          canMoveUp={canMoveUp}
          canMoveDown={canMoveDown}
          onMoveUp={() => onMove(-1)}
          onMoveDown={() => onMove(1)}
          optionsLabel={optionsLabel}
          onOpenOptions={() => onOpenEmbedOptions?.()}
          onRemove={onRemove}
        />
      ) : null}

      {block.type === "works-cited" ? (
        <WorksCitedSection
          citations={citations}
          styleId={citationStyle}
        />
      ) : block.type === "text" ? (
        <DocsEditableText
          key={block.id}
          block={block}
          listNumber={listNumber}
          onDropText={onDropText}
          onPatchText={onPatchText}
          autoFocus={autoFocusText}
          caretOffset={autoFocusText ? caretOffset : undefined}
          onSelectBlock={onSelect}
          onCaretPlaced={onCaretPlaced}
          historyEpoch={historyEpoch}
          spellCheckEnabled={spellCheckEnabled}
        />
      ) : block.type === "map-embed" ? (
        <div className="overflow-hidden">
          <div
            className="relative overflow-hidden bg-zinc-100"
            style={{ height: embedH }}
          >
            <DesignMapEmbedPreview
              key={workflowCaptureKey || block.id}
              mapBlock={
                (resolveDesignMapBlock(block, embedMaps) as MapBlock | null) ||
                null
              }
              camera={block.camera}
              studyArea={studyArea}
              overlays={mapOverlays}
              showLabels={showMapLabels}
              hideOutsideStudyArea={hideOutsideStudyArea}
              interactive={mapAdjustActive}
              onCameraCommit={onCamera}
              captureSessionKey={workflowCaptureKey}
              autoFitStudyArea={workflowMapAutoFit}
              suspendLayoutResize={Boolean(resizePreview)}
              className="absolute inset-0 h-full w-full"
            />
          </div>
          {showCaption ? (
            <DocsEmbedCaption
              text={block.caption || captionFallback}
              fontFamily={block.captionFontFamily}
              fontSize={block.captionFontSize}
              italic={block.captionItalic}
              color={block.captionColor}
            />
          ) : null}
        </div>
      ) : block.type === "asset-embed" ? (
        <div className="overflow-hidden">
          <DocsAssetEmbed
            block={block}
            embedAssets={embedAssets}
            dynamicCtx={dynamicCtx}
            previewAssetRows={previewAssetRows}
            projectId={projectId}
            geojsonByLayer={geojsonByLayer}
            mapOverlays={mapOverlays}
            width={embedW}
            height={embedH}
          />
          {showCaption ? (
            <DocsEmbedCaption
              text={block.caption || captionFallback}
              fontFamily={block.captionFontFamily}
              fontSize={block.captionFontSize}
              italic={block.captionItalic}
              color={block.captionColor}
            />
          ) : null}
        </div>
      ) : block.type === "map-chrome" ? (
        <div className="overflow-hidden" style={{ height: embedH }}>
          <DocsMapChromePreview
            kind={block.chrome}
            variant={block.variant}
            mapTitle={(() => {
              const embed = designBlocks.find(
                (b) =>
                  b.type === "map-embed" &&
                  b.mapBlockId === block.mapBlockId,
              );
              const map =
                embed && embed.type === "map-embed"
                  ? (resolveDesignMapBlock(embed, embedMaps) as MapBlock | null)
                  : embedMaps.find((m) => m.id === block.mapBlockId) || null;
              return map?.title;
            })()}
            mapBlock={(() => {
              const embed = designBlocks.find(
                (b) =>
                  b.type === "map-embed" &&
                  b.mapBlockId === block.mapBlockId,
              );
              return (
                (embed && embed.type === "map-embed"
                  ? (resolveDesignMapBlock(embed, embedMaps) as MapBlock | null)
                  : embedMaps.find((m) => m.id === block.mapBlockId)) || null
              );
            })()}
            chromeOptions={block.chromeOptions}
            mapOverlays={mapOverlays}
            hugFrame={
              block.chrome === "legend" && !resizePreview
                ? (width, height) => {
                    const next = hugLegendToFrame(
                      { width: embedW, height: embedH },
                      width,
                      height,
                    );
                    if (!next) return;
                    if (
                      !legendFrameNeedsHug(
                        { width: embedW, height: embedH },
                        next.width,
                        next.height,
                      )
                    ) {
                      return;
                    }
                    onResizeEmbed?.({
                      width: next.width,
                      height: next.height,
                      deltaX: 0,
                    });
                  }
                : undefined
            }
            camera={(() => {
              const embed = designBlocks.find(
                (b) =>
                  b.type === "map-embed" &&
                  b.mapBlockId === block.mapBlockId,
              );
              return embed && embed.type === "map-embed"
                ? embed.camera
                : null;
            })()}
            frameWidth={embedW}
          />
        </div>
      ) : (
        <div className="flex h-24 items-center justify-center rounded border border-zinc-200 bg-white text-[10px] text-zinc-400">
          {block.type}
        </div>
      )}
    </div>
  );
}



function DocsMapChromePreview({
  kind,
  variant,
  mapTitle,
  mapBlock,
  chromeOptions,
  mapOverlays = [],
  camera = null,
  frameWidth = 160,
  hugFrame,
}: {
  kind: DesignMapChromeKind;
  variant?: string;
  mapTitle?: string;
  mapBlock?: MapBlock | null;
  chromeOptions?: Record<string, unknown>;
  mapOverlays?: import("@/components/workspace/WorkspaceMapView").MapOverlay[];
  camera?: { center: [number, number]; zoom: number } | null;
  frameWidth?: number;
  hugFrame?: (width: number, height: number) => void;
}) {
  if (kind === "legend") {
    return (
      <DesignLegendPreview
        mapBlock={mapBlock}
        mapTitle={mapTitle}
        variant={variant}
        options={(chromeOptions || {}) as Partial<LegendOptions>}
        overlays={mapOverlays}
        scaleToFrame
        onVisualSize={hugFrame}
      />
    );
  }

  return (
    <MapChromeRender
      kind={kind}
      variant={variant}
      options={chromeOptions || {}}
      mapTitle={mapTitle}
      camera={camera}
      frameWidth={frameWidth}
    />
  );
}

function DocsAssetEmbed({
  block,
  embedAssets,
  dynamicCtx,
  previewAssetRows = {},
  projectId,
  geojsonByLayer = {},
  mapOverlays = [],
  width,
  height,
}: {
  block: Extract<DesignBlock, { type: "asset-embed" }>;
  embedAssets: PlaceholderBlock[];
  dynamicCtx: DynamicTextContext;
  previewAssetRows?: Record<string, Record<string, unknown>[]>;
  projectId?: string;
  geojsonByLayer?: Record<string, FeatureCollection | undefined>;
  mapOverlays?: import("@/components/workspace/WorkspaceMapView").MapOverlay[];
  width: number;
  height: number;
}) {
  const source = resolveDesignAssetSource(block, embedAssets) as
    | PlaceholderBlock
    | null
    | undefined;
  const previewRows =
    (block.sourceBlockId && previewAssetRows[block.sourceBlockId]) || null;
  const chartSource =
    source && source.type === "chart" ? (source as ChartBlock) : null;
  const tableSource =
    source && source.type === "table" ? (source as TableBlock) : null;
  const figureSource =
    source && source.type === "figure" ? source : null;

  if (
    block.kind === "stats" ||
    block.kind === "variable" ||
    block.kind === "snapshot"
  ) {
    return (
      <div
        className="overflow-hidden rounded border border-zinc-200 bg-white"
        style={{ height }}
      >
        <FigureOrImagePreview
          block={block}
          dynamicCtx={dynamicCtx}
          geojsonByLayer={geojsonByLayer}
          boardFigure={figureSource}
        />
      </div>
    );
  }

  return (
    <div
      className="flex flex-col overflow-hidden rounded border border-zinc-200 bg-white"
      style={{ height }}
    >
      <div className="flex flex-1 items-center justify-center overflow-hidden p-2">
        {block.kind === "chart" && chartSource ? (
          <DocsLiveChart
            block={chartSource}
            embed={block}
            frameW={width}
            frameH={height}
            previewRows={previewRows}
            projectId={projectId}
            geojson={geojsonByLayer[chartSource.projectLayerId]}
            layerStyle={
              mapOverlays.find(
                (ov) =>
                  ov.projectLayerId === chartSource.projectLayerId && ov.style,
              )?.style || null
            }
          />
        ) : block.kind === "chart" ? (
          <div className="flex h-full w-full items-end gap-1 px-1">
            {(
              block.seriesColors || ["#7c6bc7", "#0ea5e9", "#10b981", "#f59e0b"]
            ).map((c, i) => (
              <div
                key={i}
                className="flex-1 rounded-t-sm"
                style={{
                  height: `${30 + ((i * 17) % 55)}%`,
                  background: c,
                }}
              />
            ))}
          </div>
        ) : block.kind === "table" ? (
          tableSource ? (
            <DocsLiveTable
              projectId={projectId}
              projectLayerId={tableSource.projectLayerId}
              geojson={geojsonByLayer[tableSource.projectLayerId]}
              previewRows={previewRows}
              snapshotRows={tableSource.snapshotRows}
              selectionCriteria={tableSource.selectionCriteria}
              visibleFields={tableSource.visibleFields}
              layout={tableSource.layout}
              propertyOrientation={tableSource.propertyOrientation}
              embed={block}
            />
          ) : previewRows && previewRows.length > 0 ? (
            <DesignTableGrid rows={previewRows} embed={block} />
          ) : (
            <div className="w-full space-y-1.5 px-1">
              {[0, 1, 2, 3].map((i) => (
                <div
                  key={i}
                  className="h-2 w-full rounded-sm bg-zinc-100"
                  style={{ opacity: 1 - i * 0.15 }}
                />
              ))}
            </div>
          )
        ) : (
          <div className="text-[10.5px] text-zinc-400">Board asset embed</div>
        )}
      </div>
    </div>
  );
}

function DocsLiveTable({
  projectId,
  projectLayerId,
  geojson,
  previewRows = null,
  snapshotRows,
  selectionCriteria,
  visibleFields,
  layout,
  propertyOrientation,
  embed,
}: {
  projectId?: string;
  projectLayerId: string;
  geojson?: FeatureCollection | undefined;
  previewRows?: Record<string, unknown>[] | null;
  snapshotRows?: Record<string, unknown>[] | null;
  selectionCriteria?: import("@/lib/workspace-board").TableRowSelectionCriteria;
  visibleFields?: string[];
  layout?: import("@/lib/workspace-board").TableLayout;
  propertyOrientation?: import("@/lib/workspace-board").TablePropertyOrientation;
  embed?: import("@/lib/design-document").DesignAssetEmbedBlock | null;
}) {
  const { rows: rawRows, ready } = useChartRows({
    projectId,
    projectLayerId,
    geojson,
    previewRows: previewRows?.length
      ? previewRows
      : snapshotRows?.length
        ? snapshotRows
        : null,
  });
  const rows =
    previewRows?.length || snapshotRows?.length
      ? rawRows
      : applyTableSelectionCriteria(rawRows, selectionCriteria, visibleFields);
  return (
    <div data-design-asset-ready={ready ? "1" : "0"} className="w-full">
      <DesignTableGrid
        rows={rows}
        embed={embed}
        columnFields={visibleFields}
        layout={layout || "grid"}
        propertyOrientation={propertyOrientation || "vertical"}
      />
    </div>
  );
}

function DocsLiveChart({
  block,
  embed,
  frameW,
  frameH,
  previewRows = null,
  projectId,
  geojson,
  layerStyle = null,
}: {
  block: ChartBlock;
  embed?: import("@/lib/design-document").DesignAssetEmbedBlock | null;
  frameW: number;
  frameH: number;
  previewRows?: Record<string, unknown>[] | null;
  projectId?: string;
  geojson?: FeatureCollection | undefined;
  layerStyle?: import("@/lib/symbology-schema").LayerStyleSpec | null;
}) {
  const { rows, ready } = useChartRows({
    projectId,
    projectLayerId: block.projectLayerId,
    geojson,
    previewRows:
      previewRows ?? (block.snapshotRows?.length ? block.snapshotRows : null),
  });
  const { chartType, config, style } = resolveDesignChartRender(block, embed, {
    layerStyle,
    previewRows: rows,
  });
  const built = buildChartFromRows(rows, chartType, config, style);
  const chartW = Math.max(80, Math.round(frameW - 16) || 120);
  const chartH = Math.max(60, Math.round(frameH - 36) || 80);

  return (
    <div data-design-asset-ready={ready ? "1" : "0"} className="h-full w-full">
      <ChartRenderer
        chart={built}
        style={style}
        loading={!ready && !rows.length}
        width={chartW}
        height={chartH}
      />
    </div>
  );
}

function DocsEmbedCaption({
  text,
  fontFamily,
  fontSize,
  italic,
  color,
}: {
  text: string;
  fontFamily?: string;
  fontSize?: number;
  italic?: boolean;
  color?: string;
}) {
  const label = text.trim();
  if (!label) return null;
  const useItalic = italic !== false;
  return (
    <p
      className="mt-1.5 text-center"
      style={{
        fontFamily: fontStack(
          (fontFamily as import("@/lib/design-document").DesignFontId) || "arial",
        ),
        fontSize: designFontSizeCssPx(
          fontSize ?? 10,
          10,
          DOCS_SCREEN_TYPE_SCALE,
        ),
        fontStyle: useItalic ? "italic" : "normal",
        color: color || "#71717a",
        lineHeight: 1.35,
      }}
    >
      {label}
    </p>
  );
}

function DocsPageBackgroundImage({ uploadId }: { uploadId: string | null }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let revoke: string | null = null;
    let cancelled = false;
    (async () => {
      if (!uploadId) {
        setUrl(null);
        return;
      }
      const blob = await getProjectUploadBlob(uploadId);
      if (cancelled) return;
      if (!blob) {
        setUrl(null);
        return;
      }
      const next = URL.createObjectURL(blob);
      revoke = next;
      setUrl(next);
    })();
    return () => {
      cancelled = true;
      if (revoke) URL.revokeObjectURL(revoke);
    };
  }, [uploadId]);
  if (!url) return null;
  return (
    <div
      className="pointer-events-none absolute inset-0 z-0"
      style={{
        backgroundImage: `url(${url})`,
        backgroundSize: "cover",
        backgroundPosition: "center",
        opacity: 1,
      }}
      aria-hidden
    />
  );
}

function DocsEditableText({
  block,
  listNumber,
  onDropText,
  onPatchText,
  autoFocus = false,
  caretOffset,
  onSelectBlock,
  onCaretPlaced,
  historyEpoch = 0,
  spellCheckEnabled = true,
}: {
  block: Extract<DesignBlock, { type: "text" }>;
  listNumber?: number;
  onDropText?: (plain: string, start: number, end: number) => void;
  onPatchText?: (patch: Partial<Extract<DesignBlock, { type: "text" }>>) => void;
  autoFocus?: boolean;
  caretOffset?: number;
  onSelectBlock?: () => void;
  onCaretPlaced?: () => void;
  historyEpoch?: number;
  spellCheckEnabled?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useNativeSpellcheck(ref, spellCheckEnabled !== false);
  const readLiveText = useContext(DocsLiveTextContext);
  const [focused, setFocused] = useState(false);
  const skipBlurCommit = useRef(false);
  const hadAutoFocus = useRef(false);
  const normalized = normalizeWorkflowContent(block.content, block.spans);
  const hasWorkflowPaint = (normalized.spans || []).some(
    (s) => s.kind === "workflow" && s.end > s.start,
  );
  const styleRunsKey = JSON.stringify(block.styleRuns || []);
  const showPaint = !focused && hasWorkflowPaint;

  // The page shows the model. Text typed but not yet saved is newer, so paint that.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || el.hasAttribute("data-docs-composing")) return;
    const live = readLiveText(block.id) ?? block;
    writeDocsText(
      el,
      normalizeWorkflowContent(live.content, live.spans).content,
      live.styleRuns,
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [normalized.content, styleRunsKey, block.id, historyEpoch, showPaint]);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!autoFocus || !el) {
      hadAutoFocus.current = false;
      return;
    }
    if (hadAutoFocus.current) return;
    hadAutoFocus.current = true;
    el.focus({ preventScroll: true });
    const text = el.textContent || "";
    const off = Math.max(0, Math.min(caretOffset ?? 0, text.length));
    setSelectionOffsets(el, off, off);
    onCaretPlaced?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoFocus, block.id, caretOffset]);

  const indent = Math.max(0, block.indent ?? 0);
  const indentPx = indent * 24;
  const listStyle = block.listStyle && block.listStyle !== "none" ? block.listStyle : null;
  /** Lists nest with padding; normal paragraphs use first-line text-indent only. */
  const useFirstLineIndent = !listStyle && indent > 0;
  const variant = block.listVariant ?? 0;
  const marker =
    listStyle === "bullet"
      ? docsBulletGlyph(variant, indent)
      : listStyle === "number"
        ? docsNumberLabel(variant, listNumber || 1, indent)
        : listStyle === "check"
          ? block.listChecked
            ? "☑"
            : "☐"
          : null;
  const strikeCheck =
    listStyle === "check" &&
    block.listChecked &&
    (variant === 0 || variant === undefined);

  const lineBoxPx = designLineHeightCssPx(
    block.fontSize,
    block.lineHeight ?? 1.15,
    11,
    1.15,
    DOCS_SCREEN_TYPE_SCALE,
  );
  const style: CSSProperties = {
    fontFamily: fontStack(block.fontFamily),
    fontSize: designFontSizeCssPx(block.fontSize, 11, DOCS_SCREEN_TYPE_SCALE),
    fontWeight: block.fontWeight ?? 400,
    fontStyle: block.fontStyle ?? "normal",
    textDecorationLine: strikeCheck
      ? "line-through"
      : block.underline
        ? "underline"
        : undefined,
    color: block.color ?? "#18181b",
    textAlign: (block.align ?? "left") as "left" | "center" | "right",
    lineHeight: `${lineBoxPx}px`,
    minHeight: lineBoxPx,
    whiteSpace: "pre-wrap",
    wordBreak: "break-word",
    textIndent: useFirstLineIndent ? indentPx : undefined,
    background:
      block.highlight && block.highlight !== "#ffffff"
        ? block.highlight
        : undefined,
  };

  function placeCaretFromPoint(clientX: number, clientY: number) {
    const el = ref.current;
    if (!el) return;
    const docAny = document as Document & {
      caretRangeFromPoint?: (x: number, y: number) => Range | null;
      caretPositionFromPoint?: (
        x: number,
        y: number,
      ) => { offsetNode: Node; offset: number } | null;
    };
    let range: Range | null = null;
    if (typeof docAny.caretRangeFromPoint === "function") {
      range = docAny.caretRangeFromPoint(clientX, clientY);
    } else if (typeof docAny.caretPositionFromPoint === "function") {
      const pos = docAny.caretPositionFromPoint(clientX, clientY);
      if (pos) {
        range = document.createRange();
        range.setStart(pos.offsetNode, pos.offset);
        range.collapse(true);
      }
    }
    if (!range || !el.contains(range.startContainer)) {
      range = document.createRange();
      range.selectNodeContents(el);
      range.collapse(false);
    }
    const sel = window.getSelection();
    if (!sel) return;
    sel.removeAllRanges();
    sel.addRange(range);
  }

  function beginEdit(clientX?: number, clientY?: number) {
    setFocused(true);
    onSelectBlock?.();
    requestAnimationFrame(() => {
      const el = ref.current;
      if (!el) return;
      el.focus({ preventScroll: true });
      if (clientX != null && clientY != null) {
        placeCaretFromPoint(clientX, clientY);
      }
      onCaretPlaced?.();
    });
  }

  return (
    <div
      className="relative w-full"
      style={{ paddingLeft: listStyle ? indentPx : undefined }}
    >
      {marker ? (
        <button
          type="button"
          tabIndex={-1}
          data-export-keep
          className={`absolute top-[0.15em] left-0 w-5 select-none text-left text-[inherit] leading-[inherit] ${
            listStyle === "check"
              ? "cursor-pointer text-zinc-600 hover:text-zinc-900"
              : "cursor-default text-zinc-700"
          }`}
          style={{
            fontFamily: fontStack(block.fontFamily),
            fontSize: designFontSizeCssPx(block.fontSize, 11, DOCS_SCREEN_TYPE_SCALE),
            lineHeight: `${lineBoxPx}px`,
          }}
          onMouseDown={(e) => e.preventDefault()}
          onClick={(e) => {
            e.stopPropagation();
            if (listStyle === "check") {
              onPatchText?.({ listChecked: !block.listChecked });
            }
          }}
          aria-label={listStyle === "check" ? "Toggle checklist item" : undefined}
        >
          {marker}
        </button>
      ) : null}
      {showPaint ? (
        <div
          data-docs-text
          data-block-id={block.id}
          className="caret-zinc-900 outline-none"
          style={style}
          onMouseDown={(e) => {
            e.stopPropagation();
            beginEdit(e.clientX, e.clientY);
          }}
          onClick={(e) => e.stopPropagation()}
        >
          {renderDesignTextNodes(normalized.content, {
            spans: normalized.spans,
            styleRuns: block.styleRuns,
            styleScale: DOCS_SCREEN_TYPE_SCALE,
          })}
        </div>
      ) : (
        // Painted only by writeDocsText; text input is handled by the editor.
        <div
          ref={ref}
          data-editable
          data-docs-text
          data-block-id={block.id}
          contentEditable
          spellCheck={spellCheckEnabled}
          lang="en-US"
          suppressContentEditableWarning
          className="caret-zinc-900 outline-none"
          style={style}
          onFocus={() => {
            setFocused(true);
            onSelectBlock?.();
          }}
          onMouseDown={(e) => {
            e.stopPropagation();
            onSelectBlock?.();
            if (e.detail >= 2) e.preventDefault();
          }}
          onDragOver={(e) => {
            const types = Array.from(e.dataTransfer.types || []);
            if (
              types.includes("application/x-si-citation-quote") ||
              types.includes("text/plain")
            ) {
              e.preventDefault();
              e.dataTransfer.dropEffect = "copy";
            }
          }}
          onDrop={(e) => {
            e.preventDefault();
            e.stopPropagation();
            const plain = (
              e.dataTransfer.getData("application/x-si-citation-quote") ||
              e.dataTransfer.getData("text/plain") ||
              ""
            ).trim();
            const el = ref.current;
            if (!plain || !el) return;
            el.focus({ preventScroll: true });
            placeCaretFromPoint(e.clientX, e.clientY);
            const len = (el.textContent || "").length;
            const off = selectionOffsetsInElement(el);
            const start = off?.start ?? len;
            onDropText?.(plain, start, off?.end ?? start);
          }}
          onMouseUp={(e) => {
            if (e.detail < 2) return;
            e.preventDefault();
            const el = ref.current;
            if (el) applyEditableClickSelect(el, e);
          }}
          onClick={(e) => {
            e.stopPropagation();
            onSelectBlock?.();
            if (e.detail >= 2) {
              e.preventDefault();
              const el = ref.current;
              if (el) applyEditableClickSelect(el, e);
              return;
            }
            if (document.activeElement !== ref.current) {
              ref.current?.focus({ preventScroll: true });
              placeCaretFromPoint(e.clientX, e.clientY);
            }
          }}
          onDoubleClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            const el = ref.current;
            if (el) applyEditableClickSelect(el, e);
          }}
          onBlur={(e) => {
            const related = e.relatedTarget as HTMLElement | null;
            if (
              related?.closest?.("[data-design-chrome]") ||
              skipBlurCommit.current
            ) {
              skipBlurCommit.current = false;
              requestAnimationFrame(() => {
                if (!ref.current) return;
                ref.current.focus({ preventScroll: true });
              });
              return;
            }
            setFocused(false);
          }}
          onKeyDown={(e) => {
            e.stopPropagation();
            // Design history owns undo / redo.
            if (
              (e.ctrlKey || e.metaKey) &&
              (e.key.toLowerCase() === "z" || e.key.toLowerCase() === "y")
            ) {
              e.preventDefault();
              return;
            }
            if (
              (e.ctrlKey || e.metaKey) &&
              !e.altKey &&
              (e.key.toLowerCase() === "b" ||
                e.key.toLowerCase() === "i" ||
                e.key.toLowerCase() === "u")
            ) {
              // Face toggles change style runs; the browser must not wrap text in <b>.
              e.preventDefault();
              return;
            }
            if (e.key === "Tab") {
              e.preventDefault();
              const next = e.shiftKey
                ? Math.max(0, indent - 1)
                : Math.min(6, indent + 1);
              onPatchText?.({ indent: next });
            }
          }}
        />
      )}
    </div>
  );
}
