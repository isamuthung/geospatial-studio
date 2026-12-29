"use client";

import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MutableRefObject,
  type ReactNode,
} from "react";
import {
  ArrowLeft,
  BarChart3,
  BookMarked,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Clapperboard,
  Columns2,
  Download,
  ExternalLink,
  File,
  FileText,
  Film,
  GripVertical,
  Hash,
  Image as ImageIcon,
  Info,
  LayoutTemplate,
  Link2,
  FolderOpen,
  Map as MapIcon,
  Minus,
  Music,
  Plus,
  Table2,
  Timer,
  Trash2,
  Type,
  X,
  ZoomIn,
  ZoomOut,
  Maximize2,
} from "lucide-react";

import { ChartEmbedInspector } from "@/components/workspace/design/ChartEmbedInspector";
import { TableEmbedInspector } from "@/components/workspace/design/TableEmbedInspector";
import { DesignConfirmDialog } from "@/components/workspace/design/DesignConfirmDialog";
import { FigureEmbedInspector } from "@/components/workspace/design/FigureEmbedInspector";
import { ImageEmbedInspector } from "@/components/workspace/design/ImageEmbedInspector";
import type { DesignInspectorMode } from "@/components/workspace/design/DesignInspectorShell";
import { MapEmbedChromeBar } from "@/components/workspace/design/MapEmbedChromeBar";
import { IconBtn } from "@/components/workspace/WorkspaceChromeButtons";
import {
  SharedExportsSearchPane,
  type SharedExportPick,
} from "@/components/workspace/design/SharedExportsSearchPane";
import {
  ImmersiveSetupPanel,
  SwipeSetupPanel,
} from "@/components/workspace/design/storymap/ImmersiveConfigPanels";
import { StorymapMapLayersSection } from "@/components/workspace/design/storymap/StorymapMapLayersSection";
import {
  StorymapCanvas,
  type StorymapRenderContext,
} from "@/components/workspace/design/storymap/StorymapCanvas";
import { StorymapAddMediaDialog } from "@/components/workspace/design/storymap/StorymapAddMediaDialog";
import { StorymapCsvChipDialog } from "@/components/workspace/design/storymap/StorymapCsvChipDialog";
import { StorymapCoverMediaDialog } from "@/components/workspace/design/storymap/StorymapCoverMediaDialog";
import { StorymapCropMediaDialog } from "@/components/workspace/design/storymap/StorymapCropMediaDialog";
import { StorymapShipPanel } from "@/components/workspace/design/storymap/StorymapShipPanel";
import { StorymapCitePicker } from "@/components/workspace/design/storymap/StorymapCitePicker";
import {
  DocsLinkPopover,
  type DocsLinkUiState,
} from "@/components/workspace/design/DocsLinkPopover";
import { DocsCitationsPane } from "@/components/workspace/design/DocsCitationsPane";
import type { CitationsPaneSection } from "@/components/workspace/design/DocsCitationsPane";
import {
  StorymapTextStyleBar,
  type StorymapTextStylePatch,
} from "@/components/workspace/design/storymap/StorymapTextStyleBar";
import type { MapOverlay } from "@/components/workspace/WorkspaceMapView";
import {
  createAssetEmbedBlock,
  createMapEmbedBlock,
  type CitationStyleId,
  type CitationUseMode,
  type DesignAssetEmbedBlock,
  type DesignCitation,
  type DesignFontId,
  type DesignMapEmbedBlock,
  type DesignTextBlock,
} from "@/lib/design-document";
import {
  citationMatchesFolderView,
  type CitationsFolderViewId,
  type LibraryFolder,
} from "@/lib/library-folders";
import {
  formatInTextCitation,
  citationHasMedia,
  citationCreditsAnchorId,
} from "@/lib/design-citations";
import { useLatestRef } from "@/lib/use-latest-ref";
import {
  boundsFromGeoJson,
  cameraFromStudyArea,
} from "@/lib/design-map-camera";
import { isFigureEmbed, isImageEmbed } from "@/lib/design-figure";
import { DESIGN_FONTS, fontIdFromCssFamily } from "@/lib/design-style";
import {
  applyStyleRunPatch,
  overlayStyleRunPatch,
  shiftStyleRunsForText,
  splitTextStylePatch,
  styleRunAt,
  type DocsTextSelection,
} from "@/lib/design-text-runs";
import {
  applyStorymapListToggle,
  paintStorymapEditorBody,
  storymapBlockSelection,
  storymapLineRange,
  storymapListPrefixOf,
  storymapParagraphRange,
  storymapSelectionOffsets,
  storymapSetSelection,
} from "@/lib/storymap-text-flow";
import {
  resolveStorymapTextRibbonTarget,
  STORYMAP_TEXT_FIELD_SELECTOR,
} from "@/lib/storymap-text-ribbon";
import {
  applyDocsLink,
  expandDocsLinkRange,
  lastLineClientRect,
  normalizeDocsHref,
  removeDocsLink,
} from "@/lib/design-docs-links";
import type { DynamicTextContext } from "@/lib/design-variables";
import type { FeatureCollection } from "@/lib/layer-filter";
import { stashStorymapDraftPreview } from "@/lib/storymap-draft-preview";
import {
  downloadStorymapStaticZip,
  fetchExportLodByLayer,
} from "@/lib/static-site-export";
import {
  insertStorymapCsvChip,
  listStorymapCsvSheets,
} from "@/lib/storymap-csv-chip";
import {
  buildStorymapPublishedBoard,
  insertBlockAfter,
  insertBlockBeforeCredits,
  moveStorymapBlock,
  canMoveStorymapBlock,
  newStorymapBlock,
  removeStorymapBlock,
  stampStorymapEmbedSnapshots,
  freezeStorymapCoverDateForArtifact,
  isStorymapCatalogKind,
  STORYMAP_ADD_CATALOG,
  STORYMAP_BODY_PT,
  STORYMAP_COVER_TITLE_PT,
  STORYMAP_HEADING_PT,
  STORYMAP_PAGE_MAX_PX,
  STORYMAP_THEME_PICKER,
  storymapCoverMetaSizePt,
  storymapCoverPanelColor,
  storymapCoverPanelOpacity,
  isoDateLocal,
  storymapCoverShowAuthor,
  storymapCoverShowDate,
  storymapCoverShowSubtitle,
  storymapCoverTitleAutoSize,
  applyStorymapTheme,
  applyStorymapTypeScale,
  resolvedStorymapType,
  storymapAlignedStyleRuns,
  storymapBodySizePt,
  storymapHeadingSizePt,
  storymapInlineRolePreset,
  storymapTheme,
  rebuildStorymapCredits,
  applyCitationStyleToStorymap,
  storymapCreditsNeedRebuild,
  insertStorymapCitationInBlock,
  dropStorymapCreditIds,
  storymapInTextCitationIds,
  storymapCitationIndex,
  storymapCitationStillUsed,
  storymapCiteAnchorId,
  storymapRangeHasCitedPassage,
  storymapCitedPassageRange,
  storymapCitationMarkIdAtRange,
  disconnectStorymapCitationMark,
  storymapFirstUseLocation,
  insertStorymapBlockAtDrop,
  storymapDropAfterBlock,
  storymapImageBlockFromCitation,
  storymapLayoutRows,
  canStorymapStackHorizontally,
  updateStorymapBlock,
  storymapEmbedVisibleLayerIds,
  type StorymapAddKind,
  type StorymapBlock,
  type StorymapBlockKind,
  type StorymapCaptionConfig,
  type StorymapCoverDateMode,
  type StorymapDocument,
  type StorymapDropTarget,
  type StorymapEmbedKind,
  type StorymapEmbedRef,
  type StorymapSlide,
  type StorymapTextStyle,
} from "@/lib/storymap-document";
import type {
  MapBlock,
  PlaceholderBlock,
  SavedMapView,
} from "@/lib/workspace-board";
import { stackFromMap } from "@/lib/workspace-actions";
import type { LayerStyleSpec } from "@/lib/symbology-schema";

type Mode = "outline" | "style" | "add" | "citations" | "publish" | "config" | null;
type AutosaveStatus = "saved" | "saving" | "error";
type StorymapStageZoom = "fit" | 50 | 75 | 100 | 125 | 150 | 200;

/** Session memory so leaving Map / Dataset AI / Research AI does not dump you at the cover. */
type StorymapEditorViewState = {
  scrollTop: number;
  scrollLeft: number;
  selectedId: string | null;
  mode: Mode;
  stageZoom: StorymapStageZoom;
  mapAdjustId: string | null;
};

const storymapEditorViewByKey = new Map<string, StorymapEditorViewState>();

function storymapEditorViewKey(tabId: string | undefined, slug: string): string {
  return tabId || `slug:${slug}`;
}

type Props = {
  /** Workspace Design tab id — keys scroll restore across tab switches. */
  tabId?: string;
  storymap: StorymapDocument;
  onChange: (sm: StorymapDocument) => void;
  dynamicCtx: DynamicTextContext;
  onToast: (msg: string) => void;
  onSaveTemplate: () => void;
  /** Open Sources on this Storymap’s library folder. */
  onOpenDesignFolder?: () => void;
  onOpenHistory?: () => void;
  historyOpen?: boolean;
  citations?: DesignCitation[];
  citationStyle?: CitationStyleId;
  onChangeCitations?: (next: DesignCitation[]) => void;
  onChangeCitationStyle?: (style: CitationStyleId) => void;
  citationsPaneSection?: CitationsPaneSection;
  onCitationsPaneSectionChange?: (section: CitationsPaneSection) => void;
  onOpenCitationSource?: (citation: DesignCitation) => void;
  /** Open / focus the project Citations workspace tab. */
  onOpenCitationsTab?: () => void;
  libraryFolders?: LibraryFolder[];
  citationsViewFolderId?: CitationsFolderViewId;
  onCitationsViewFolderIdChange?: (id: CitationsFolderViewId) => void;
  citationsOpen?: boolean;
  onCitationsOpenChange?: (open: boolean) => void;
  highlightCitations?: boolean;
  onHighlightCitationsChange?: (on: boolean) => void;
  /** Insert citation text at the last Storymap caret. */
  insertRef?: MutableRefObject<{
    insertTextAtCaret: (text: string) => void;
  } | null>;
  /** Flush project workspace save before preview/publish. */
  onFlushSave?: () => Promise<boolean>;
  projectId?: string;
  projectName?: string;
  /** Search From Exports: scope library to this Group. */
  embedMaps?: MapBlock[];
  /** Contents-visible map cards for Select Map Asset (no Exports remnants). */
  pickerMaps?: MapBlock[];
  embedAssets?: PlaceholderBlock[];
  mapOverlays?: MapOverlay[];
  studyArea?: Record<string, unknown> | null;
  savedMapViews?: SavedMapView[];
  showMapLabels?: boolean;
  hideOutsideStudyArea?: boolean;
  geojsonByLayer?: Record<string, FeatureCollection | undefined>;
  previewAssetRows?: Record<string, Record<string, unknown>[]>;
  /** Sheet column order for CSV File chips (Clean AI / attribute table). */
  csvColumnsByLayer?: Record<string, string[]>;
  bindLayers?: {
    id: string;
    title: string;
    fields: string[];
    fieldAliases?: Record<string, string> | null;
  }[];
  useFieldAlias?: boolean;
  onOpenUpload?: () => void;
  /** Project setting — browser spell check on Storymap text. Default true. */
  spellCheckEnabled?: boolean;
  /** Mark board maps/charts/tables as shared for other projects' Storymaps. */
  onToggleBoardAssetShare?: (opts: {
    kind: "map" | "chart" | "table";
    blockId: string;
    shared: boolean;
  }) => void;
  /** Write symbology onto the Contents map card (same bag as the map block). */
  onBoardMapStyleChange?: (
    mapBlockId: string,
    projectLayerId: string,
    style: LayerStyleSpec,
  ) => void;
};

const ADD_ICONS: Record<
  string,
  React.ComponentType<{ className?: string; strokeWidth?: number }>
> = {
  introduction: FileText,
  text: Type,
  separator: Minus,
  map: MapIcon,
  chart: BarChart3,
  table: Table2,
  figure: Hash,
  image: ImageIcon,
  video: Film,
  audio: Music,
  embed: Link2,
  sidecar: Columns2,
  "map-tour": Clapperboard,
  swipe: Columns2,
  timeline: Timer,
  credits: FileText,
  "csv-download": File,
};

const ADD_ITEM =
  "border-zinc-200 bg-white text-zinc-700 hover:border-teal-300 hover:bg-teal-50/60 hover:text-teal-900";

/** Desktop page width used for editor WYSIWYG (matches published proportions). */
const STORYMAP_EDITOR_STAGE_PX = STORYMAP_PAGE_MAX_PX;

const STORYMAP_ZOOM_PERCENTS: Exclude<StorymapStageZoom, "fit">[] = [
  50, 75, 100, 125, 150, 200,
];

function stageZoomScale(
  zoom: StorymapStageZoom,
  fitScale: number,
): number {
  if (zoom === "fit") return fitScale;
  return zoom / 100;
}

function StorymapEditorStage({
  children,
  zoom,
  onFitPercentChange,
  remeasureKey = 0,
}: {
  children: React.ReactNode;
  zoom: StorymapStageZoom;
  /** Reports the current fit-to-width percent (for the ± label while on Fit). */
  onFitPercentChange?: (pct: number) => void;
  /** Bump after the side pane finishes sliding so Fit remeasures the new width. */
  remeasureKey?: number;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const scrollLockRef = useRef<{ el: Element; top: number; left: number }[] | null>(
    null,
  );
  const [layout, setLayout] = useState({
    scale: 1,
    height: 0,
    width: 0,
    hostW: 0,
    fitPct: 100,
  });
  const appliedScaleRef = useRef(1);

  const fitFromHost = Math.min(
    1,
    layout.hostW / STORYMAP_EDITOR_STAGE_PX || 1,
  );
  const renderScale = stageZoomScale(zoom, fitFromHost);
  const renderWidth = Math.ceil(STORYMAP_EDITOR_STAGE_PX * renderScale);

  useLayoutEffect(() => {
    appliedScaleRef.current = renderScale;
  }, [renderScale]);

  useEffect(() => {
    const host = hostRef.current;
    const stage = stageRef.current;
    if (!host || !stage) return;
    let timer = 0;
    const measure = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        const hostW = host.clientWidth;
        const fit = Math.min(1, hostW / STORYMAP_EDITOR_STAGE_PX || 1);
        const fitPct = Math.max(1, Math.round(fit * 100));
        const scale = stageZoomScale(zoom, fit);
        const width = Math.ceil(STORYMAP_EDITOR_STAGE_PX * scale);
        // Visual box ÷ currently applied CSS zoom (or 1). Works whether
        // `zoom` affects layout metrics or only paint.
        const applied = appliedScaleRef.current;
        const visualH = stage.getBoundingClientRect().height;
        const naturalH =
          applied > 0.001 && visualH > 1
            ? visualH / applied
            : stage.scrollHeight;
        const height = Math.ceil(naturalH * scale);
        setLayout((prev) => {
          if (
            prev.scale === scale &&
            prev.width === width &&
            Math.abs(prev.height - height) < 1 &&
            prev.hostW === hostW &&
            prev.fitPct === fitPct
          ) {
            return prev;
          }
          // Snapshot scroll before React commits a new stage height (prevents jump).
          const locks: { el: Element; top: number; left: number }[] = [];
          let cur: Element | null = host;
          while (cur) {
            if (
              cur.scrollHeight > cur.clientHeight + 1 ||
              cur.scrollWidth > cur.clientWidth + 1
            ) {
              locks.push({
                el: cur,
                top: cur.scrollTop,
                left: cur.scrollLeft,
              });
            }
            cur = cur.parentElement;
          }
          scrollLockRef.current = locks;
          return { scale, height, width, hostW, fitPct };
        });
        onFitPercentChange?.(fitPct);
      }, 0);
    };
    const ro = new ResizeObserver(measure);
    ro.observe(host);
    ro.observe(stage);
    measure();
    return () => {
      window.clearTimeout(timer);
      ro.disconnect();
    };
  }, [zoom, onFitPercentChange, remeasureKey]);

  useLayoutEffect(() => {
    const locks = scrollLockRef.current;
    if (!locks) return;
    scrollLockRef.current = null;
    const t = window.setTimeout(() => {
      for (const s of locks) {
        s.el.scrollTop = s.top;
        s.el.scrollLeft = s.left;
      }
    }, 0);
    return () => window.clearTimeout(t);
  }, [layout.height, layout.width, layout.scale]);

  const needsPan = renderWidth > layout.hostW + 1;
  const sidePad =
    !needsPan && layout.hostW > 0
      ? Math.max(0, (layout.hostW - renderWidth) / 2)
      : 0;

  return (
    <div
      ref={hostRef}
      className={`w-full max-w-full ${
        needsPan ? "overflow-x-auto" : "overflow-x-hidden"
      }`}
      title={
        needsPan
          ? "Scroll horizontally to pan while zoomed in"
          : undefined
      }
    >
      <div
        className="relative"
        style={{
          width: needsPan ? renderWidth : "100%",
          height: layout.height || undefined,
          paddingLeft: sidePad || undefined,
          // Contain layout so font reflow inside the stage does not shift the page.
          contain: "layout",
        }}
      >
        <div
          ref={stageRef}
          className="absolute top-0 bg-white shadow-md"
          style={{
            width: STORYMAP_EDITOR_STAGE_PX,
            left: sidePad,
            // Chromium does not paint native spellcheck underlines inside a
            // CSS `transform` (including `scale(1)`). `zoom` still scales the
            // stage and leaves the browser dictionary working.
            ...(Math.abs(renderScale - 1) < 0.0005
              ? {}
              : { zoom: renderScale }),
          }}
        >
          {children}
        </div>
      </div>
    </div>
  );
}

export function DesignStorymapEditor({
  tabId,
  storymap,
  onChange,
  dynamicCtx,
  onToast,
  onSaveTemplate,
  onOpenDesignFolder,
  onOpenHistory,
  historyOpen = false,
  citations = [],
  citationStyle = "simple",
  onChangeCitations,
  onChangeCitationStyle,
  citationsPaneSection,
  onCitationsPaneSectionChange,
  onOpenCitationSource,
  onOpenCitationsTab,
  libraryFolders = [],
  citationsViewFolderId,
  onCitationsViewFolderIdChange,
  citationsOpen: citationsOpenProp = false,
  onCitationsOpenChange,
  highlightCitations = false,
  onHighlightCitationsChange,
  insertRef,
  onFlushSave,
  projectId,
  projectName,
  embedMaps = [],
  pickerMaps,
  embedAssets = [],
  mapOverlays = [],
  studyArea = null,
  savedMapViews = [],
  showMapLabels = true,
  hideOutsideStudyArea = false,
  geojsonByLayer = {},
  previewAssetRows = {},
  csvColumnsByLayer = {},
  bindLayers = [],
  useFieldAlias = true,
  onOpenUpload,
  spellCheckEnabled = true,
  onBoardMapStyleChange,
}: Props) {
  const viewKey = storymapEditorViewKey(tabId, storymap.slug);
  const savedView = storymapEditorViewByKey.get(viewKey);
  const [mode, setMode] = useState<Mode>(() => {
    if (citationsOpenProp) return "citations";
    if (savedView) {
      return savedView.mode === "citations" ? "outline" : savedView.mode;
    }
    return "outline";
  });
  const [stageZoom, setStageZoom] = useState<StorymapStageZoom>(() => {
    const z = savedView?.stageZoom;
    // Legacy default was 100 (1280px), which overflows whenever the right pane
    // is out. Treat that as Fit; keep a real ± percent the author chose.
    if (z === "fit" || (typeof z === "number" && z !== 100)) return z;
    return "fit";
  });
  /** Effective fit-to-width % (for the ± label while zoom is Fit). */
  const [fitPct, setFitPct] = useState(100);
  const [selectedId, setSelectedId] = useState<string | null>(() => {
    const id = savedView?.selectedId;
    if (id && storymap.blocks.some((b) => b.id === id)) return id;
    // After a visit, keep “nothing selected” — do not snap back to the cover.
    if (savedView) return null;
    return storymap.blocks[0]?.id || null;
  });
  const [mapAdjustId, setMapAdjustId] = useState<string | null>(() => {
    const id = savedView?.mapAdjustId;
    if (!id) return null;
    const sel = savedView?.selectedId;
    if (sel && (id === sel || id.startsWith(`${sel}:`))) return id;
    return null;
  });
  const [editingTextId, setEditingTextId] = useState<string | null>(null);

  useEffect(() => {
    if (!historyOpen) return;
    const id = window.setTimeout(() => {
      setMode(null);
      setEditingTextId(null);
      setMapAdjustId(null);
    }, 0);
    return () => window.clearTimeout(id);
  }, [historyOpen]);
  const storymapRef = useLatestRef(storymap);
  const citationsRef = useLatestRef(citations);
  const citationStyleRef = useLatestRef(citationStyle);
  const editingTextIdRef = useLatestRef(editingTextId);
  const selectedIdRef = useLatestRef(selectedId);
  const mapAdjustIdRef = useLatestRef(mapAdjustId);
  const modeRef = useLatestRef(mode);
  const stageZoomRef = useLatestRef(stageZoom);
  const patchBlockRef = useRef<
    (id: string, p: Partial<StorymapBlock>) => void
  >(() => {});
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const userScrolledRef = useRef(false);
  const restoringScrollRef = useRef(false);

  const persistEditorView = (scroll?: { top: number; left: number }) => {
    const el = scrollRef.current;
    const prev = storymapEditorViewByKey.get(viewKey);
    storymapEditorViewByKey.set(viewKey, {
      scrollTop: scroll?.top ?? el?.scrollTop ?? prev?.scrollTop ?? 0,
      scrollLeft: scroll?.left ?? el?.scrollLeft ?? prev?.scrollLeft ?? 0,
      selectedId: selectedIdRef.current,
      mode: modeRef.current,
      stageZoom: stageZoomRef.current,
      mapAdjustId: mapAdjustIdRef.current,
    });
  };

  const persistViewMeta = (patch?: Partial<StorymapEditorViewState>) => {
    const prev = storymapEditorViewByKey.get(viewKey);
    const el = scrollRef.current;
    storymapEditorViewByKey.set(viewKey, {
      scrollTop: prev?.scrollTop ?? el?.scrollTop ?? 0,
      scrollLeft: prev?.scrollLeft ?? el?.scrollLeft ?? 0,
      selectedId: selectedIdRef.current,
      mode: modeRef.current,
      stageZoom: stageZoomRef.current,
      mapAdjustId: mapAdjustIdRef.current,
      ...patch,
    });
  };

  const changeStageZoom = (next: StorymapStageZoom) => {
    if (stageZoomRef.current === next) return;
    setStageZoom(next);
    stageZoomRef.current = next;
    persistViewMeta({ stageZoom: next });
  };

  useLayoutEffect(() => {
    const el = scrollRef.current;
    const saved = storymapEditorViewByKey.get(viewKey);
    if (!el || saved == null) return;
    userScrolledRef.current = false;
    const apply = () => {
      if (userScrolledRef.current) return;
      const node = scrollRef.current;
      if (!node) return;
      restoringScrollRef.current = true;
      node.scrollTop = saved.scrollTop;
      node.scrollLeft = saved.scrollLeft;
      restoringScrollRef.current = false;
    };
    apply();
    const raf = window.requestAnimationFrame(apply);
    const ro = new ResizeObserver(apply);
    ro.observe(el);
    const inner = el.firstElementChild;
    if (inner) ro.observe(inner);
    const timers = [80, 280, 600, 1000].map((ms) => window.setTimeout(apply, ms));
    const stop = window.setTimeout(() => ro.disconnect(), 1600);
    return () => {
      window.cancelAnimationFrame(raf);
      ro.disconnect();
      for (const t of timers) window.clearTimeout(t);
      window.clearTimeout(stop);
    };
  }, [viewKey]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const onScroll = () => {
      if (restoringScrollRef.current) return;
      userScrolledRef.current = true;
      persistEditorView({ top: el.scrollTop, left: el.scrollLeft });
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      const prev = storymapEditorViewByKey.get(viewKey);
      const liveUnusable = el.clientHeight < 16;
      const useLive =
        !liveUnusable && (userScrolledRef.current || prev == null);
      storymapEditorViewByKey.set(viewKey, {
        scrollTop: useLive ? el.scrollTop : (prev?.scrollTop ?? el.scrollTop),
        scrollLeft: useLive ? el.scrollLeft : (prev?.scrollLeft ?? el.scrollLeft),
        selectedId: selectedIdRef.current, // eslint-disable-line react-hooks/exhaustive-deps -- persist latest
        mode: modeRef.current, // eslint-disable-line react-hooks/exhaustive-deps -- persist latest
        stageZoom: stageZoomRef.current,
        mapAdjustId: mapAdjustIdRef.current,
      });
      el.removeEventListener("scroll", onScroll);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- persist latest editor chrome on unmount
  }, [viewKey]);

  useEffect(() => {
    persistViewMeta({ selectedId, mode, mapAdjustId });
    // Map is visit memory — persistViewMeta is stable enough for this visit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewKey, selectedId, mode, mapAdjustId]);

  const citationsOpenNow = mode === "citations";
  const persistCitationsOpenRef = useRef(citationsOpenNow);
  useEffect(() => {
    if (persistCitationsOpenRef.current === citationsOpenNow) return;
    persistCitationsOpenRef.current = citationsOpenNow;
    onCitationsOpenChange?.(citationsOpenNow);
  }, [citationsOpenNow, onCitationsOpenChange]);
  const [insertAfterId, setInsertAfterId] = useState<string | null>(null);
  const [publishing, setPublishing] = useState(false);
  const [exportingZip, setExportingZip] = useState(false);
  const [shipSubpane, setShipSubpane] = useState<"publish" | "repo">(
    "publish",
  );
  const [autosaveStatus, setAutosaveStatus] =
    useState<AutosaveStatus>("saved");
  const [pendingRemoveBlockId, setPendingRemoveBlockId] = useState<
    string | null
  >(null);
  const autosaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const autosaveRunRef = useRef(0);
  const [coverOpen, setCoverOpen] = useState(false);
  const [imageMediaBlockId, setImageMediaBlockId] = useState<string | null>(
    null,
  );
  const [cropMediaBlockId, setCropMediaBlockId] = useState<string | null>(
    null,
  );
  const [mediaAddOpen, setMediaAddOpen] = useState(false);
  const [csvChipOpen, setCsvChipOpen] = useState(false);
  /** Active slide inside sidecar / map-tour / timeline (for Q + camera capture). */
  const [activeImmersiveSlideId, setActiveImmersiveSlideId] = useState<
    string | null
  >(null);
  const [inspectorMode, setInspectorMode] =
    useState<DesignInspectorMode>("docked");
  const [picker, setPicker] = useState<{
    blockId: string;
    kinds: StorymapEmbedKind[];
    slideId?: string;
    swipeSide?: "left" | "right";
  } | null>(null);
  const [fitStudy, setFitStudy] = useState<{
    blockId: string;
    nonce: number;
  } | null>(null);
  const fitStudyRef = useLatestRef(fitStudy);

  const ctx: StorymapRenderContext = useMemo(
    () => ({
      embedMaps,
      embedAssets,
      mapOverlays,
      studyArea,
      showMapLabels,
      hideOutsideStudyArea,
      geojsonByLayer,
      dynamicCtx,
      projectId,
      previewAssetRows,
      csvColumnsByLayer,
      mapAdjustBlockId: mapAdjustId,
      fitStudyBlockId: fitStudy?.blockId ?? null,
      fitStudyNonce: fitStudy?.nonce ?? 0,
    }),
    [
      embedMaps,
      embedAssets,
      mapOverlays,
      studyArea,
      showMapLabels,
      hideOutsideStudyArea,
      geojsonByLayer,
      dynamicCtx,
      projectId,
      previewAssetRows,
      csvColumnsByLayer,
      mapAdjustId,
      fitStudy,
    ],
  );

  const csvSheets = useMemo(
    () => {
      const seen = new Set<string>();
      const maps: MapBlock[] = [];
      for (const m of [...embedMaps, ...(pickerMaps || [])]) {
        if (!m?.id || seen.has(m.id)) continue;
        seen.add(m.id);
        maps.push(m);
      }
      return listStorymapCsvSheets({
        document: storymap,
        maps,
        assets: embedAssets,
        bindLayers,
        geojsonByLayer,
        overlays: mapOverlays,
      });
    },
    [
      storymap,
      embedMaps,
      pickerMaps,
      embedAssets,
      bindLayers,
      geojsonByLayer,
      mapOverlays,
    ],
  );

  const selected = storymap.blocks.find((b) => b.id === selectedId) || null;
  const pendingRemoveBlock =
    storymap.blocks.find((block) => block.id === pendingRemoveBlockId) || null;
  const paneOpen = mode !== null && !historyOpen;
  const mapDesign =
    selected?.designEmbed?.type === "map-embed"
      ? (selected.designEmbed as DesignMapEmbedBlock)
      : null;
  const assetDesign =
    selected?.designEmbed?.type === "asset-embed"
      ? (selected.designEmbed as DesignAssetEmbedBlock)
      : null;

  const isImmersive =
    selected?.kind === "sidecar" ||
    selected?.kind === "map-tour" ||
    selected?.kind === "timeline";

  const activeImmersiveSlide: StorymapSlide | null =
    isImmersive && activeImmersiveSlideId && selected?.slides
      ? selected.slides.find((s) => s.id === activeImmersiveSlideId) ||
        selected.slides[0] ||
        null
      : null;

  const immersiveHasMap = Boolean(
    isImmersive &&
    (activeImmersiveSlide?.embedRef?.kind === "map" ||
      selected?.embedRef?.kind === "map" ||
      mapDesign),
  );
  const swipeHasMap = Boolean(
    selected?.kind === "swipe" &&
    (selected.swipe?.left?.kind === "map" ||
      selected.swipe?.right?.kind === "map"),
  );

  const pushAssetInspector = Boolean(
    mode === "config" &&
      assetDesign &&
      (assetDesign.kind === "chart" ||
        assetDesign.kind === "table" ||
        isFigureEmbed(assetDesign) ||
        isImageEmbed(assetDesign)),
  );

  // Text / Credits use canvas + ribbon only — no config side pane.
  const skipConfigPane =
    mode === "config" &&
    (selected?.kind === "text" || selected?.kind === "credits");
  const showSidePane = paneOpen && !skipConfigPane;

  /** Smooth slide: keep pane mounted while width animates closed. */
  const SIDE_PANE_MS = 300;
  const [paneAnimOpen, setPaneAnimOpen] = useState(showSidePane);
  const [paneMounted, setPaneMounted] = useState(showSidePane);
  const [exitMode, setExitMode] = useState<Mode>(mode);
  const [exitSelectedId, setExitSelectedId] = useState<string | null>(
    selectedId,
  );

  useEffect(() => {
    if (!mode) return;
    if (exitMode === mode && exitSelectedId === selectedId) return;
    let cancelled = false;
    const id = window.setTimeout(() => {
      if (cancelled) return;
      setExitMode(mode);
      setExitSelectedId(selectedId);
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(id);
    };
  }, [mode, selectedId, exitMode, exitSelectedId]);

  const [fitEpoch, setFitEpoch] = useState(0);
  const paneEffectFirstRef = useRef(true);
  useEffect(() => {
    const first = paneEffectFirstRef.current;
    paneEffectFirstRef.current = false;
    let cancelled = false;
    let openTimer = 0;
    let closeTimer = 0;
    let snapTimer = 0;
    let fitTimer = 0;
    if (showSidePane) {
      if (!paneMounted || stageZoomRef.current !== "fit") {
        snapTimer = window.setTimeout(() => {
          if (cancelled) return;
          if (!paneMounted) setPaneMounted(true);
          if (stageZoomRef.current !== "fit") changeStageZoom("fit");
        }, 0);
      }
      if (!paneAnimOpen) {
        openTimer = window.setTimeout(() => {
          if (cancelled) return;
          setPaneAnimOpen(true);
        }, 16);
      }
      // Remeasure after the 78%/22% width transition so Fit matches the pane.
      if (!first) {
        fitTimer = window.setTimeout(() => {
          if (cancelled) return;
          changeStageZoom("fit");
          setFitEpoch((n) => n + 1);
        }, SIDE_PANE_MS + 40);
      }
    } else if (!first) {
      snapTimer = window.setTimeout(() => {
        if (cancelled) return;
        setPaneAnimOpen(false);
      }, 0);
      closeTimer = window.setTimeout(() => {
        if (cancelled) return;
        setPaneMounted(false);
      }, SIDE_PANE_MS);
      fitTimer = window.setTimeout(() => {
        if (cancelled) return;
        setFitEpoch((n) => n + 1);
      }, SIDE_PANE_MS + 40);
    }
    return () => {
      cancelled = true;
      window.clearTimeout(snapTimer);
      window.clearTimeout(openTimer);
      window.clearTimeout(closeTimer);
      window.clearTimeout(fitTimer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showSidePane]);

  const paneMode = mode ?? exitMode;
  const paneSelected =
    (showSidePane ? selected : null) ||
    storymap.blocks.find((b) => b.id === exitSelectedId) ||
    null;

  const editingTextBlock = editingTextId
    ? storymap.blocks.find((block) => block.id === editingTextId) || null
    : null;
  const textChromeBlock =
    editingTextBlock &&
    (editingTextBlock.kind === "text" ||
      editingTextBlock.kind === "introduction" ||
      editingTextBlock.kind === "credits")
      ? editingTextBlock
      : null;
  const storymapType = resolvedStorymapType(storymap);

  const textSelectionRef = useRef<DocsTextSelection | null>(null);
  const textCaretRef = useRef<{ blockId: string; offset: number } | null>(
    null,
  );
  const headingFocusRef = useRef<string | null>(null);
  const crossFieldSelRef = useRef(false);
  const coverMetaFocusRef = useRef<"author" | "date" | null>(null);
  const [coverMetaFocus, setCoverMetaFocus] = useState<
    "author" | "date" | null
  >(null);
  const [textSelection, setTextSelection] = useState<DocsTextSelection | null>(
    null,
  );
  const [textSelectionStyle, setTextSelectionStyle] =
    useState<StorymapTextStyle | null>(null);
  const [headingChrome, setHeadingChrome] = useState(false);
  const [bodyFieldLive, setBodyFieldLive] = useState(false);
  const bodyFieldLiveRef = useRef(false);
  const [focusCitationId, setFocusCitationId] = useState<string | null>(null);
  const [focusCitationNonce, setFocusCitationNonce] = useState(0);
  const connectableSelection = useMemo(() => {
    const sel = textSelection;
    if (!sel || sel.end <= sel.start) return false;
    const block = storymap.blocks.find((b) => b.id === sel.blockId);
    if (
      !block ||
      (block.kind !== "text" && block.kind !== "introduction")
    ) {
      return false;
    }
    return !storymapRangeHasCitedPassage(block, sel.start, sel.end);
  }, [textSelection, storymap.blocks]);
  const connectedCitationId = useMemo(() => {
    const sel = textSelection;
    if (!sel || sel.end <= sel.start) return null;
    const block = storymap.blocks.find((b) => b.id === sel.blockId);
    if (
      !block ||
      (block.kind !== "text" && block.kind !== "introduction")
    ) {
      return null;
    }
    return storymapCitationMarkIdAtRange(block, sel.start, sel.end);
  }, [textSelection, storymap.blocks]);

  useEffect(() => {
    function titleChromeStyle(
      block: StorymapBlock | undefined,
      el?: HTMLElement | null,
    ): StorymapTextStyle {
      const t = block?.titleStyle || {};
      let computedFamily: ReturnType<typeof fontIdFromCssFamily>;
      if (el) {
        computedFamily = fontIdFromCssFamily(
          window.getComputedStyle(el).fontFamily,
        );
      }
      return {
        fontFamily:
          t.fontFamily ||
          computedFamily ||
          (block?.kind === "introduction"
            ? resolvedStorymapType(storymap).headingFontId
            : undefined),
        fontSize:
          block?.kind === "introduction"
            ? t.fontSize ?? STORYMAP_COVER_TITLE_PT
            : storymapHeadingSizePt(
                t.fontSize,
                resolvedStorymapType(storymap).headingSize,
              ),
        fontWeight:
          typeof t.fontWeight === "number"
            ? t.fontWeight
            : t.fontWeight != null
              ? Number(t.fontWeight) || 600
              : 600,
        fontStyle: t.fontStyle,
        textDecoration: t.textDecoration,
        color: t.color,
        highlight: t.highlight,
        textAlign: t.textAlign || block?.textStyle?.textAlign,
        lineHeight: t.lineHeight ?? 1.25,
        role: "heading",
      };
    }

    function bodyChromeStyle(
      blockId: string,
      start: number,
      styleNode?: HTMLElement | null,
    ): StorymapTextStyle {
      const block = storymap.blocks.find((b) => b.id === blockId);
      const type = resolvedStorymapType(storymap);
      const runs = block
        ? storymapAlignedStyleRuns(
            block,
            type.bodySize,
            type.headingSize,
          )
        : undefined;
      const run = styleRunAt(runs, start);
      const blockStyle = block?.textStyle || {};
      let computedFamily: ReturnType<typeof fontIdFromCssFamily>;
      if (styleNode) {
        computedFamily = fontIdFromCssFamily(
          window.getComputedStyle(styleNode).fontFamily,
        );
      }
      const inlineRole =
        run?.role === "heading" ||
        run?.role === "subheading" ||
        run?.role === "paragraph"
          ? run.role
          : "paragraph";
      const headingRole =
        inlineRole === "heading" || inlineRole === "subheading";
      return {
        fontFamily:
          run?.fontFamily || blockStyle.fontFamily || computedFamily,
        fontSize: headingRole
          ? (run?.fontSize ??
            (inlineRole === "heading"
              ? type.headingSize
              : Math.max(type.bodySize, type.headingSize - 1)))
          : storymapBodySizePt(
              run?.fontSize ?? blockStyle.fontSize,
              type.bodySize,
            ),
        fontWeight:
          run?.fontWeight ??
          (typeof blockStyle.fontWeight === "number"
            ? blockStyle.fontWeight
            : blockStyle.fontWeight != null
              ? Number(blockStyle.fontWeight) || undefined
              : undefined),
        fontStyle: run?.fontStyle || blockStyle.fontStyle,
        textDecoration: run?.underline
          ? "underline"
          : blockStyle.textDecoration,
        color: run?.color || blockStyle.color,
        highlight: run?.highlight ?? blockStyle.highlight,
        textAlign: run?.textAlign || blockStyle.textAlign,
        lineHeight: run?.lineHeight ?? blockStyle.lineHeight,
        role: inlineRole,
        listStyle: (() => {
          const kind = storymapListPrefixOf(
            storymapLineRange(block?.body || "", start).text,
          ).kind;
          return kind === "p" ? "none" : kind;
        })(),
      };
    }

    function armBodyChrome(
      blockId: string,
      start: number,
      styleNode?: HTMLElement | null,
    ) {
      bodyFieldLiveRef.current = true;
      setBodyFieldLive(true);
      setEditingTextId(blockId);
      setTextSelectionStyle(bodyChromeStyle(blockId, start, styleNode));
    }

    function clearBodyChrome() {
      bodyFieldLiveRef.current = false;
      setBodyFieldLive(false);
    }

    function syncSelection() {
      const sel = window.getSelection();
      const ae = document.activeElement as HTMLElement | null;
      const ribbonHit = resolveStorymapTextRibbonTarget(ae, sel);
      const inTextChrome = Boolean(
        ribbonHit?.kind === "chrome" ||
          ae?.closest?.(
            "[data-storymap-text-toolbar], [data-design-chrome], [data-font-menu], [data-storymap-cite-picker], [data-storymap-open-citations]",
          ),
      );
      const coverMetaEl = ae?.closest?.(
        "[data-storymap-cover-meta]",
      ) as HTMLElement | null;
      const coverMetaRole = coverMetaEl?.getAttribute(
        "data-storymap-cover-meta",
      );
      if (coverMetaRole === "author" || coverMetaRole === "date") {
        coverMetaFocusRef.current = coverMetaRole;
        headingFocusRef.current = null;
        bodyFieldLiveRef.current = false;
        textSelectionRef.current = null;
        setTextSelection(null);
        setHeadingChrome(false);
        setBodyFieldLive(false);
        setCoverMetaFocus(coverMetaRole);
        if (ribbonHit?.kind === "cover-meta") {
          setEditingTextId(ribbonHit.blockId);
        }
        const metaStyle =
          coverMetaRole === "author"
            ? storymap.coverAuthorStyle
            : storymap.coverDateStyle;
        setTextSelectionStyle({
          fontFamily: metaStyle?.fontFamily,
          fontSize: storymapCoverMetaSizePt(metaStyle?.fontSize),
          fontWeight: metaStyle?.fontWeight ?? 500,
          fontStyle: metaStyle?.fontStyle,
          textDecoration: metaStyle?.textDecoration,
          color: metaStyle?.color,
          role: "paragraph",
        });
        return;
      }

      const headingEl = ae?.closest?.(
        "[data-storymap-heading], [data-storymap-cover-title]",
      ) as HTMLElement | null;
      const textRoot = (
        headingEl ||
        (sel?.anchorNode instanceof HTMLElement
          ? sel.anchorNode
          : sel?.anchorNode?.parentElement)
      )?.closest?.("[data-storymap-text]") as HTMLElement | null;
      const fields = textRoot ? storymapBlockSelection(textRoot) : null;
      const fieldBlockId =
        textRoot?.getAttribute("data-storymap-text") ||
        headingEl?.getAttribute("data-storymap-heading");
      const headingOnly =
        Boolean(fields?.heading) &&
        (!fields?.body || fields.body.start === fields.body.end);
      const bodyHighlight =
        fields?.body && fields.body.end > fields.body.start
          ? fields.body
          : null;
      const headingHighlight =
        fields?.heading && fields.heading.end > fields.heading.start
          ? fields.heading
          : null;
      const crossHighlight = Boolean(headingHighlight && bodyHighlight);
      crossFieldSelRef.current = crossHighlight;

      if (fieldBlockId && (headingOnly || crossHighlight || headingEl)) {
        const headingNode =
          headingEl ||
          (textRoot?.querySelector(
            "[data-storymap-heading]",
          ) as HTMLElement | null);
        if (headingOnly && !crossHighlight) {
          headingFocusRef.current = fieldBlockId;
          coverMetaFocusRef.current = null;
          bodyFieldLiveRef.current = false;
          textSelectionRef.current = null;
          setTextSelection(null);
          setHeadingChrome(true);
          setCoverMetaFocus(null);
          setBodyFieldLive(false);
          setEditingTextId(fieldBlockId);
          const block = storymap.blocks.find((b) => b.id === fieldBlockId);
          setTextSelectionStyle(titleChromeStyle(block, headingNode));
          return;
        }
        if (crossHighlight && bodyHighlight) {
          headingFocusRef.current = fieldBlockId;
          coverMetaFocusRef.current = null;
          bodyFieldLiveRef.current = false;
          setHeadingChrome(true);
          setCoverMetaFocus(null);
          setBodyFieldLive(false);
          setEditingTextId(fieldBlockId);
          const nextSel = {
            blockId: fieldBlockId,
            start: bodyHighlight.start,
            end: bodyHighlight.end,
          };
          textSelectionRef.current = nextSel;
          setTextSelection(nextSel);
          const block = storymap.blocks.find((b) => b.id === fieldBlockId);
          setTextSelectionStyle(titleChromeStyle(block, headingNode));
          return;
        }
        if (headingEl) {
          const blockId =
            headingEl.getAttribute("data-storymap-heading") ||
            (ribbonHit?.kind === "heading" ? ribbonHit.blockId : null);
          if (blockId) {
            headingFocusRef.current = blockId;
            coverMetaFocusRef.current = null;
            bodyFieldLiveRef.current = false;
            textSelectionRef.current = null;
            setTextSelection(null);
            setHeadingChrome(true);
            setCoverMetaFocus(null);
            setBodyFieldLive(false);
            setEditingTextId(blockId);
            const block = storymap.blocks.find((b) => b.id === blockId);
            setTextSelectionStyle(titleChromeStyle(block, headingEl));
            return;
          }
        }
      }

      if (ribbonHit?.kind === "heading") {
        headingFocusRef.current = ribbonHit.blockId;
        coverMetaFocusRef.current = null;
        bodyFieldLiveRef.current = false;
        textSelectionRef.current = null;
        setTextSelection(null);
        setHeadingChrome(true);
        setCoverMetaFocus(null);
        setBodyFieldLive(false);
        setEditingTextId(ribbonHit.blockId);
        const headingNode =
          headingEl ||
          (ae?.closest?.(
            "[data-storymap-heading], [data-storymap-cover-title]",
          ) as HTMLElement | null);
        const block = storymap.blocks.find((b) => b.id === ribbonHit.blockId);
        setTextSelectionStyle(titleChromeStyle(block, headingNode));
        return;
      }

      // Keep heading / cover-meta / body chrome while using the size stepper / font menu.
      if (
        inTextChrome &&
        (headingFocusRef.current ||
          coverMetaFocusRef.current ||
          bodyFieldLiveRef.current)
      ) {
        return;
      }

      headingFocusRef.current = null;
      coverMetaFocusRef.current = null;
      crossFieldSelRef.current = false;
      setHeadingChrome(false);
      setCoverMetaFocus(null);

      // Keep the last highlight while the Text ribbon / font-size control is used
      // (focusing the size input collapses the native selection).
      if (
        (!sel || sel.rangeCount === 0 || sel.isCollapsed) &&
        inTextChrome &&
        (textSelectionRef.current || bodyFieldLiveRef.current)
      ) {
        return;
      }
      if (!sel || sel.rangeCount === 0) {
        if (ribbonHit?.kind === "body") {
          textSelectionRef.current = null;
          setTextSelection(null);
          armBodyChrome(ribbonHit.blockId, 0, ae);
          return;
        }
        textSelectionRef.current = null;
        setTextSelection(null);
        setTextSelectionStyle(null);
        clearBodyChrome();
        return;
      }
      const node = sel.anchorNode;
      const el = (
        node instanceof HTMLElement ? node : node?.parentElement
      )?.closest?.("[data-storymap-text]") as HTMLElement | null;
      if (!el) {
        if (inTextChrome && textSelectionRef.current) return;
        if (ribbonHit?.kind === "body") {
          textSelectionRef.current = null;
          setTextSelection(null);
          armBodyChrome(ribbonHit.blockId, 0, ae);
          return;
        }
        textSelectionRef.current = null;
        setTextSelection(null);
        setTextSelectionStyle(null);
        clearBodyChrome();
        return;
      }
      const blockId = el.getAttribute("data-storymap-text");
      if (!blockId) {
        textSelectionRef.current = null;
        setTextSelection(null);
        setTextSelectionStyle(null);
        clearBodyChrome();
        return;
      }
      const off = storymapSelectionOffsets(el);
      if (off) {
        textCaretRef.current = { blockId, offset: off.start };
      }
      const range = sel.rangeCount > 0 ? sel.getRangeAt(0) : null;
      const styleNode = range
        ? range.startContainer instanceof HTMLElement
          ? range.startContainer
          : range.startContainer.parentElement
        : el;
      if (!off || off.end <= off.start) {
        if (inTextChrome && textSelectionRef.current) return;
        textSelectionRef.current = null;
        setTextSelection(null);
        armBodyChrome(blockId, off?.start ?? 0, styleNode);
        return;
      }
      const nextSel = {
        blockId,
        start: off.start,
        end: off.end,
      };
      textSelectionRef.current = nextSel;
      setTextSelection(nextSel);
      armBodyChrome(blockId, off.start, styleNode);
    }
    document.addEventListener("selectionchange", syncSelection);
    document.addEventListener("focusin", syncSelection);
    return () => {
      document.removeEventListener("selectionchange", syncSelection);
      document.removeEventListener("focusin", syncSelection);
    };
  }, [storymap]);

  function applyTextChromePatch(patch: StorymapTextStylePatch) {
    if (!textChromeBlock) return;
    const prev = textChromeBlock.textStyle || {};
    const designPatch: Partial<DesignTextBlock> = {
      fontFamily: patch.fontFamily,
      fontSize: patch.fontSize,
      fontWeight:
        typeof patch.fontWeight === "number"
          ? patch.fontWeight
          : patch.fontWeight != null
            ? Number(patch.fontWeight) || undefined
            : undefined,
      fontStyle: patch.fontStyle,
      underline: patch.underline,
      color: patch.color,
      highlight: patch.highlight,
      align: patch.textAlign,
      lineHeight: patch.lineHeight,
      listStyle: patch.listStyle,
      listVariant: patch.listVariant,
      listChecked: patch.listChecked,
      role: patch.role,
    };
    for (const key of Object.keys(designPatch) as (keyof typeof designPatch)[]) {
      if (designPatch[key] === undefined) delete designPatch[key];
    }

    const { run: charRun, block: blockLevel } =
      splitTextStylePatch(designPatch);

    const live = textSelectionRef.current;
    const sel =
      live && live.blockId === textChromeBlock.id && live.end > live.start
        ? live
        : null;

    const toolbarMemory: StorymapTextStyle = {
      ...prev,
      ...(patch.fontFamily !== undefined
        ? { fontFamily: patch.fontFamily }
        : null),
      ...(patch.fontSize !== undefined ? { fontSize: patch.fontSize } : null),
      ...(patch.fontWeight !== undefined
        ? { fontWeight: patch.fontWeight }
        : null),
      ...(patch.fontStyle !== undefined ? { fontStyle: patch.fontStyle } : null),
      ...(patch.underline !== undefined
        ? { textDecoration: patch.underline ? "underline" : "none" }
        : null),
      ...(patch.color !== undefined ? { color: patch.color } : null),
      ...(patch.highlight !== undefined ? { highlight: patch.highlight } : null),
      ...(patch.textAlign !== undefined
        ? { textAlign: patch.textAlign }
        : null),
      ...(patch.lineHeight !== undefined
        ? { lineHeight: patch.lineHeight }
        : null),
      ...(patch.listStyle !== undefined ? { listStyle: patch.listStyle } : null),
      ...(patch.listVariant !== undefined
        ? { listVariant: patch.listVariant }
        : null),
      ...(patch.listChecked !== undefined
        ? { listChecked: patch.listChecked }
        : null),
      ...(patch.role !== undefined ? { role: patch.role } : null),
    };

    const coverMeta = coverMetaFocusRef.current;
    if (coverMeta) {
      const prevMeta =
        (coverMeta === "author"
          ? storymapRef.current.coverAuthorStyle
          : storymapRef.current.coverDateStyle) || {};
      const nextMeta: StorymapTextStyle = {
        ...prevMeta,
        ...(patch.fontFamily !== undefined
          ? { fontFamily: patch.fontFamily }
          : null),
        ...(patch.fontWeight !== undefined
          ? { fontWeight: patch.fontWeight }
          : null),
        ...(patch.fontStyle !== undefined
          ? { fontStyle: patch.fontStyle }
          : null),
        ...(patch.underline !== undefined
          ? { textDecoration: patch.underline ? "underline" : "none" }
          : null),
        ...(patch.color !== undefined ? { color: patch.color } : null),
        ...(patch.fontSize !== undefined ? { fontSize: patch.fontSize } : null),
        role: "paragraph",
      };
      setCoverMetaFocus(coverMeta);
      setTextSelectionStyle({
        ...nextMeta,
        fontSize: storymapCoverMetaSizePt(nextMeta.fontSize),
      });
      queueAutosave({
        ...storymapRef.current,
        ...(coverMeta === "author"
          ? { coverAuthorStyle: nextMeta }
          : { coverDateStyle: nextMeta }),
      });
      return;
    }

    // Title / “Heading” field (text blocks, Introduction cover title, Credits).
    // Ribbon font/size stay on this field only — Style → Type still restyles all.
    const headingTarget =
      headingFocusRef.current === textChromeBlock.id ||
      Boolean(
        (document.activeElement as HTMLElement | null)?.closest?.(
          "[data-storymap-heading]",
        ),
      );
    const headingKinds =
      textChromeBlock.kind === "text" ||
      textChromeBlock.kind === "introduction" ||
      textChromeBlock.kind === "credits";
    const crossField =
      textChromeBlock.kind === "text" &&
      crossFieldSelRef.current &&
      sel &&
      headingTarget;

    if (headingKinds && headingTarget && !crossField) {
      const prevTitle = textChromeBlock.titleStyle || {
        ...(textChromeBlock.kind === "introduction"
          ? null
          : { fontSize: storymapType.headingSize }),
        fontWeight: 600,
        role: "heading" as const,
      };
      const nextTitle: StorymapTextStyle = {
        ...prevTitle,
        ...(patch.fontFamily !== undefined
          ? { fontFamily: patch.fontFamily }
          : null),
        ...(patch.fontWeight !== undefined
          ? { fontWeight: patch.fontWeight }
          : null),
        ...(patch.fontStyle !== undefined
          ? { fontStyle: patch.fontStyle }
          : null),
        ...(patch.underline !== undefined
          ? { textDecoration: patch.underline ? "underline" : "none" }
          : null),
        ...(patch.color !== undefined ? { color: patch.color } : null),
        ...(patch.highlight !== undefined
          ? { highlight: patch.highlight }
          : null),
        ...(patch.textAlign !== undefined
          ? { textAlign: patch.textAlign }
          : null),
        ...(patch.fontSize !== undefined ? { fontSize: patch.fontSize } : null),
        ...(patch.lineHeight !== undefined
          ? { lineHeight: patch.lineHeight }
          : null),
        role: patch.role || prevTitle.role || "heading",
      };
      headingFocusRef.current = textChromeBlock.id;
      setHeadingChrome(true);
      setTextSelectionStyle({
        ...nextTitle,
        fontFamily:
          nextTitle.fontFamily ||
          (textChromeBlock.kind === "introduction"
            ? storymapType.headingFontId
            : nextTitle.fontFamily),
        fontSize:
          nextTitle.fontSize ??
          (textChromeBlock.kind === "introduction"
            ? STORYMAP_COVER_TITLE_PT
            : storymapType.headingSize),
      });
      if (
        textChromeBlock.kind === "introduction" &&
        patch.fontSize !== undefined
      ) {
        const next = {
          ...updateStorymapBlock(storymapRef.current, textChromeBlock.id, {
            titleStyle: nextTitle,
          }),
          coverTitleAutoSize: false,
        };
        queueAutosave(next);
      } else {
        patchBlockRef.current(textChromeBlock.id, { titleStyle: nextTitle });
      }
      return;
    }

    // Narrative / Credits body: character styles → highlight only; align → whole body.
    // Header / Subheader / Paragraph stamp the Enter-separated paragraph(s).
    if (textChromeBlock.kind === "text" || textChromeBlock.kind === "credits") {
      const inlineRole =
        patch.role === "heading" ||
        patch.role === "subheading" ||
        patch.role === "paragraph"
          ? patch.role
          : null;
      const hasRunKeys = Object.keys(charRun).length > 0;
      const hasParagraph =
        patch.textAlign !== undefined ||
        (patch.lineHeight !== undefined && !inlineRole) ||
        blockLevel.listStyle !== undefined ||
        blockLevel.listVariant !== undefined ||
        blockLevel.listChecked !== undefined;
      if (!hasRunKeys && !hasParagraph && !inlineRole) return;
      if (hasRunKeys && !sel && !hasParagraph && !inlineRole) return;

      const chrome: StorymapTextStyle = {
        ...prev,
        ...(patch.textAlign !== undefined
          ? { textAlign: patch.textAlign }
          : null),
        ...(patch.lineHeight !== undefined && !inlineRole
          ? { lineHeight: patch.lineHeight }
          : null),
        ...(blockLevel.listStyle !== undefined
          ? { listStyle: blockLevel.listStyle }
          : null),
        ...(blockLevel.listVariant !== undefined
          ? { listVariant: blockLevel.listVariant }
          : null),
        ...(blockLevel.listChecked !== undefined
          ? { listChecked: blockLevel.listChecked }
          : null),
      };

      let nextRuns = textChromeBlock.styleRuns;
      let paintedRuns = false;
      let nextBody = textChromeBlock.body || "";
      let listCaret: number | null = null;

      if (blockLevel.listStyle !== undefined) {
        const kind =
          blockLevel.listStyle === "number"
            ? "number"
            : blockLevel.listStyle === "none"
              ? "none"
              : "bullet";
        const caret = textCaretRef.current;
        const from =
          sel?.start ??
          (caret?.blockId === textChromeBlock.id ? caret.offset : 0);
        const to = sel?.end ?? from;
        const toggled = applyStorymapListToggle(
          nextBody,
          nextRuns,
          from,
          to,
          kind,
        );
        nextBody = toggled.body;
        nextRuns = toggled.styleRuns;
        listCaret = toggled.caret;
        paintedRuns = true;
        textCaretRef.current = {
          blockId: textChromeBlock.id,
          offset: toggled.caret,
        };
      }

      const aligned = storymapAlignedStyleRuns(
        { ...textChromeBlock, body: nextBody, styleRuns: nextRuns },
        storymapType.bodySize,
        storymapType.headingSize,
      );
      const fake = {
        id: textChromeBlock.id,
        type: "text" as const,
        role: "paragraph" as DesignTextBlock["role"],
        content: nextBody,
        frame: { x: 0, y: 0, width: 0, height: 0 },
        styleRuns: aligned,
      };

      if (inlineRole) {
        const caret = textCaretRef.current;
        const from =
          sel?.start ??
          (caret?.blockId === textChromeBlock.id ? caret.offset : 0);
        const to = sel?.end ?? from;
        const para = storymapParagraphRange(nextBody, from, to);
        if (para.end > para.start) {
          const preset = storymapInlineRolePreset(
            inlineRole,
            storymapType.headingSize,
            storymapType.bodySize,
          );
          nextRuns = overlayStyleRunPatch(fake, para.start, para.end, {
            role: inlineRole,
            fontSize: preset.fontSize,
            fontWeight: preset.fontWeight,
            lineHeight: preset.lineHeight,
            fontStyle: "normal",
            fontFamily:
              inlineRole === "paragraph"
                ? storymapType.bodyFontId
                : storymapType.headingFontId,
          }).styleRuns;
          paintedRuns = true;
          setTextSelectionStyle({
            ...chrome,
            role: inlineRole,
            fontSize: preset.fontSize,
            fontWeight: preset.fontWeight,
            lineHeight: preset.lineHeight,
            fontFamily:
              inlineRole === "paragraph"
                ? storymapType.bodyFontId
                : storymapType.headingFontId,
          });
        }
      } else if (hasRunKeys && sel) {
        nextRuns = applyStyleRunPatch(
          fake,
          sel.start,
          sel.end,
          charRun,
        ).styleRuns;
        paintedRuns = true;
      }
      const crossTitle = (() => {
        if (!crossField) return null;
        const prevTitle = textChromeBlock.titleStyle || {
          fontWeight: 600,
          role: "heading" as const,
        };
        return {
          ...prevTitle,
          ...(patch.fontWeight !== undefined
            ? { fontWeight: patch.fontWeight }
            : null),
          ...(patch.fontStyle !== undefined
            ? { fontStyle: patch.fontStyle }
            : null),
          ...(patch.underline !== undefined
            ? {
                textDecoration: (patch.underline
                  ? "underline"
                  : "none") as "underline" | "none",
              }
            : null),
          ...(patch.color !== undefined ? { color: patch.color } : null),
          ...(patch.highlight !== undefined
            ? { highlight: patch.highlight }
            : null),
          role: "heading" as const,
        };
      })();
      patchBlockRef.current(textChromeBlock.id, {
        textStyle: chrome,
        ...(paintedRuns ? { styleRuns: nextRuns } : null),
        ...(listCaret != null ? { body: nextBody } : null),
        ...(crossTitle ? { titleStyle: crossTitle } : null),
      });
      if (listCaret != null) {
        const root = document.querySelector(
          `[data-storymap-text="${CSS.escape(textChromeBlock.id)}"]`,
        );
        if (root instanceof HTMLElement) {
          paintStorymapEditorBody(root, nextBody, nextRuns, listCaret);
        }
        setTextSelectionStyle({
          ...chrome,
          listStyle:
            blockLevel.listStyle === "number"
              ? "number"
              : blockLevel.listStyle === "none"
                ? "none"
                : "bullet",
        });
      }
      return;
    }

    // Introduction subtitle (plain field): style the focused subtitle only.
    patchBlockRef.current(textChromeBlock.id, { textStyle: toolbarMemory });
  }

  const [linkUi, setLinkUi] = useState<DocsLinkUiState | null>(null);
  const linkUiRef = useLatestRef(linkUi);
  const [citeUi, setCiteUi] = useState<{ left: number; top: number } | null>(
    null,
  );

  function storymapCiteSources(): DesignCitation[] {
    const list = citations.filter((c) => c.kind !== "media");
    if (citationsViewFolderId == null) return list;
    return list.filter((c) =>
      citationMatchesFolderView(
        c.folderId,
        citationsViewFolderId,
        libraryFolders,
      ),
    );
  }

  function storymapBlockAsDesignText(block: StorymapBlock): DesignTextBlock {
    return {
      id: block.id,
      type: "text",
      role: (block.textStyle?.role || "paragraph") as DesignTextBlock["role"],
      content: block.body || "",
      frame: { x: 0, y: 0, width: 0, height: 0 },
      styleRuns: storymapAlignedStyleRuns(
        block,
        storymapType.bodySize,
        storymapType.headingSize,
      ),
    };
  }

  function caretRectNearStorymapText(): DOMRect | null {
    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0) {
      const range = sel.getRangeAt(0);
      const rects = range.getClientRects();
      if (rects.length > 0) return rects[rects.length - 1]!;
      const br = range.getBoundingClientRect();
      if (br.width > 0 || br.height > 0 || br.top !== 0) return br;
    }
    const active = document.activeElement as HTMLElement | null;
    const root = active?.closest?.("[data-storymap-text]") as HTMLElement | null;
    return root?.getBoundingClientRect() || null;
  }

  function openStorymapCitePicker() {
    const sel = textSelectionRef.current;
    if (!sel || sel.end <= sel.start) {
      onToast("Highlight wording, then Cite");
      return;
    }
    const block = storymapRef.current.blocks.find((b) => b.id === sel.blockId);
    if (
      !block ||
      (block.kind !== "text" && block.kind !== "introduction")
    ) {
      onToast("Highlight wording in the narrative to cite");
      return;
    }
    if (storymapRangeHasCitedPassage(block, sel.start, sel.end)) {
      onToast(
        "Already cited — click the mark to open it in Citations, or Shift+click to jump to Credits",
      );
      return;
    }
    textSelectionRef.current = {
      blockId: block.id,
      start: sel.start,
      end: sel.end,
    };
    setTextSelection(textSelectionRef.current);
    const sources = storymapCiteSources();
    if (!sources.length) {
      setMode("citations");
      onCitationsPaneSectionChange?.("library");
      onToast("Cite a source in Research AI or Sources first");
      return;
    }
    if (sources.length === 1) {
      insertCitationUse(sources[0]!, "paraphrase");
      return;
    }
    const rect = caretRectNearStorymapText();
    setCiteUi({
      left: rect?.left ?? 40,
      top: rect?.bottom ?? 80,
    });
  }

  function openStorymapLinkEditor(mode: "edit" | "preview" = "edit") {
    const ae = document.activeElement as HTMLElement | null;
    const textEl = (ae?.closest?.("[data-storymap-text]") ||
      null) as HTMLElement | null;
    const blockId =
      textEl?.getAttribute("data-storymap-text") ||
      textSelectionRef.current?.blockId ||
      editingTextId ||
      null;
    let start = textSelectionRef.current?.start ?? 0;
    let end = textSelectionRef.current?.end ?? start;
    let anchorLeft = 40;
    let anchorTop = 80;

    if (textEl && blockId) {
      const off = storymapSelectionOffsets(textEl);
      start = off?.start ?? 0;
      end = off?.end ?? start;
      const rect = caretRectNearStorymapText() || textEl.getBoundingClientRect();
      anchorLeft = rect.left;
      anchorTop = rect.bottom;
    }

    if (!blockId) {
      onToast("Select Text To Add A Link");
      return;
    }
    const block = storymap.blocks.find((b) => b.id === blockId);
    if (!block || block.kind !== "text") {
      onToast("Select Storymap Text To Add A Link");
      return;
    }

    const design = storymapBlockAsDesignText(block);
    const expanded = expandDocsLinkRange(design, start, end);
    if (expanded) {
      start = expanded.start;
      end = expanded.end;
    }
    if (end <= start && !expanded) {
      onToast("Highlight Text To Add A Link");
      return;
    }

    const text = (block.body || "").slice(start, end);
    const href = expanded?.href || normalizeDocsHref(text) || "";
    setLinkUi({
      mode: expanded && mode === "preview" ? "preview" : "edit",
      blockId,
      start,
      end,
      text,
      href,
      left: anchorLeft,
      top: anchorTop,
    });
  }

  function applyStorymapLink(text: string, rawHref: string) {
    const ui = linkUi;
    if (!ui) return;
    const href = normalizeDocsHref(rawHref);
    if (!href) {
      onToast("Enter A Valid Link (https://…)");
      return;
    }
    const block = storymap.blocks.find((b) => b.id === ui.blockId);
    if (
      !block ||
      (block.kind !== "text" &&
        block.kind !== "introduction" &&
        block.kind !== "credits")
    ) {
      return;
    }
    const design = storymapBlockAsDesignText(block);
    const expanded =
      expandDocsLinkRange(design, ui.start, ui.end) ||
      expandDocsLinkRange(design, ui.start, ui.start);
    const start = expanded?.start ?? ui.start;
    const end = expanded?.end ?? ui.end;
    const currentSlice = (block.body || "").slice(start, end);
    const typed = (text || "").trim();
    const next = applyDocsLink(
      design,
      start,
      end,
      href,
      typed && typed !== currentSlice ? typed : undefined,
    );
    patchBlockRef.current(ui.blockId, {
      body: next.content || "",
      styleRuns: next.styleRuns,
    });
    setLinkUi(null);
    onToast("Link Applied");
  }

  function unlinkStorymapLink() {
    const ui = linkUi;
    if (!ui) return;
    const block = storymap.blocks.find((b) => b.id === ui.blockId);
    if (
      !block ||
      (block.kind !== "text" &&
        block.kind !== "introduction" &&
        block.kind !== "credits")
    ) {
      return;
    }
    const design = storymapBlockAsDesignText(block);
    const expanded =
      expandDocsLinkRange(design, ui.start, ui.end) ||
      expandDocsLinkRange(design, ui.start, ui.start);
    const next = removeDocsLink(
      design,
      expanded?.start ?? ui.start,
      expanded?.end ?? ui.end,
    );
    patchBlockRef.current(ui.blockId, {
      body: next.content || "",
      styleRuns: next.styleRuns,
    });
    setLinkUi(null);
  }

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (!(e.ctrlKey || e.metaKey)) return;
      if (e.key.toLowerCase() !== "k") return;
      const ae = document.activeElement as HTMLElement | null;
      const inStory =
        ae?.closest?.("[data-storymap-text]") ||
        ae?.closest?.("[data-storymap-text-toolbar]") ||
        textSelectionRef.current;
      if (!inStory) return;
      e.preventDefault();
      e.stopPropagation();
      openStorymapLinkEditor("edit");
    }
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storymap.blocks, editingTextId]);

  function offsetBeforeElement(root: HTMLElement, el: HTMLElement): number {
    try {
      const pre = document.createRange();
      pre.selectNodeContents(root);
      pre.setEndBefore(el);
      return pre.toString().length;
    } catch {
      return 0;
    }
  }

  function applyStorymapPassageSelection(
    blockId: string,
    start: number,
    end: number,
    textRoot?: HTMLElement | null,
  ) {
    const root =
      textRoot ||
      (document.querySelector(
        `[data-storymap-text="${CSS.escape(blockId)}"]`,
      ) as HTMLElement | null);
    setEditingTextId(blockId);
    setSelectedId(blockId);
    const sel = { blockId, start, end };
    textSelectionRef.current = sel;
    setTextSelection(sel);
    if (root) storymapSetSelection(root, start, end);
  }

  function focusLibraryCitation(citationId: string) {
    setFocusCitationId(citationId);
    setFocusCitationNonce((n) => n + 1);
    setMode("citations");
    onCitationsPaneSectionChange?.("library");
  }

  function revealCitationUse(citationId: string) {
    const loc = storymapFirstUseLocation(storymapRef.current, citationId);
    if (!loc) return;
    document
      .getElementById(`sm-${loc.blockId}`)
      ?.scrollIntoView({ behavior: "smooth", block: "center" });
    setSelectedId(loc.blockId);
    if (loc.start != null && loc.end != null && loc.end > loc.start) {
      applyStorymapPassageSelection(loc.blockId, loc.start, loc.end);
    }
    setFocusCitationId(citationId);
    setFocusCitationNonce((n) => n + 1);
  }

  useEffect(() => {
    function onPointerDown(e: PointerEvent) {
      const t = e.target as HTMLElement | null;
      if (!t) return;
      if (t.closest?.("[data-design-chrome]")) return;
      const onLink = Boolean(t.closest?.("[data-docs-href]"));
      if (linkUiRef.current && !onLink) setLinkUi(null);
      const otherBlock = t.closest?.("[id^='sm-']");
      const otherId = otherBlock?.id?.replace(/^sm-/, "") || null;
      if (
        otherId &&
        selectedIdRef.current &&
        otherId !== selectedIdRef.current &&
        !t.closest?.("[data-storymap-side-pane]")
      ) {
        textSelectionRef.current = null;
        setTextSelection(null);
        setCiteUi(null);
      }
      const citeEl = t.closest?.("[data-citation-id]") as HTMLElement | null;
      const citeRole = citeEl?.getAttribute("data-citation-role");
      if (citeRole === "quote" || citeRole === "paraphrase") {
        return;
      }
      const linkEl = t.closest?.("[data-docs-href]") as HTMLElement | null;
      const textRoot = t.closest?.(
        "[data-storymap-text]",
      ) as HTMLElement | null;
      if ((!linkEl && !citeEl) || !textRoot) return;
      const blockId = textRoot.getAttribute("data-storymap-text");
      const citationId = citeEl?.getAttribute("data-citation-id");
      if (
        citeEl &&
        citationId &&
        blockId &&
        citeRole !== "quote" &&
        citeRole !== "paraphrase" &&
        citeRole !== "entry"
      ) {
        e.preventDefault();
        e.stopPropagation();
        if (e.shiftKey) {
          const sm = storymapRef.current;
          const coveringHref = (sm.blocks.find((b) => b.id === blockId)
            ?.styleRuns || [])
            .find(
              (r) =>
                r.citationId === citationId &&
                r.citationRole !== "quote" &&
                r.citationRole !== "paraphrase" &&
                r.citationRole !== "entry",
            )?.href;
          const anchorId = coveringHref?.startsWith("#")
            ? coveringHref.slice(1)
            : storymapCiteAnchorId(
                citationCreditsAnchorId(
                  sm.creditCitationIds || [],
                  citationsRef.current,
                  citationId,
                ),
              );
          document
            .getElementById(anchorId)
            ?.scrollIntoView({ behavior: "smooth", block: "center" });
          return;
        }
        const block = storymapRef.current.blocks.find((b) => b.id === blockId);
        if (
          !block ||
          (block.kind !== "text" && block.kind !== "introduction")
        ) {
          return;
        }
        const near =
          storymapSelectionOffsets(textRoot)?.start ??
          offsetBeforeElement(textRoot, citeEl);
        const covering = (block.styleRuns || []).find(
          (r) =>
            r.citationId === citationId &&
            r.citationRole !== "quote" &&
            r.citationRole !== "paraphrase" &&
            r.citationRole !== "entry" &&
            r.start <= near &&
            near <= r.end,
        );
        const range = covering
          ? { start: covering.start, end: covering.end }
          : storymapCitedPassageRange(block, citationId, near);
        applyStorymapPassageSelection(
          blockId,
          range.start,
          range.end,
          textRoot,
        );
        focusLibraryCitation(citationId);
        return;
      }
      const href = linkEl?.getAttribute("data-docs-href");
      if (!href || !blockId) return;
      // Narrative hyperlinks: leave the caret in the field so the wording
      // can be edited. The preview chip opens on click (not pointerdown).
    }
    document.addEventListener("pointerdown", onPointerDown, true);
    return () =>
      document.removeEventListener("pointerdown", onPointerDown, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storymap.blocks]);

  useEffect(() => {
    function onClick(e: MouseEvent) {
      const t = e.target as HTMLElement | null;
      if (!t) return;
      if (t.closest?.("[data-design-chrome]")) return;
      if (t.closest?.("[data-citation-id]")) return;
      const linkEl = t.closest?.("[data-docs-href]") as HTMLElement | null;
      const textRoot = t.closest?.(
        "[data-storymap-text]",
      ) as HTMLElement | null;
      if (!linkEl || !textRoot) return;
      const blockId = textRoot.getAttribute("data-storymap-text");
      const href = linkEl.getAttribute("data-docs-href");
      if (!href || !blockId) return;
      const block = storymapRef.current.blocks.find((b) => b.id === blockId);
      if (
        !block ||
        (block.kind !== "text" &&
          block.kind !== "introduction" &&
          block.kind !== "credits")
      ) {
        return;
      }
      const design = storymapBlockAsDesignText(block);
      const off = storymapSelectionOffsets(textRoot);
      const at =
        off?.start ?? offsetBeforeElement(textRoot, linkEl);
      const expanded =
        expandDocsLinkRange(design, at, at + 1) ||
        expandDocsLinkRange(design, at, at);
      if (!expanded) return;
      const rect =
        lastLineClientRect(linkEl) || linkEl.getBoundingClientRect();
      setLinkUi({
        mode: "preview",
        blockId,
        start: expanded.start,
        end: expanded.end,
        text: (block.body || "").slice(expanded.start, expanded.end),
        href: expanded.href || href,
        left: rect.left,
        top: rect.bottom,
      });
    }
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storymap.blocks]);

  useEffect(() => {
    if (!editingTextId) return;

    function leaveTextEditing(event: Event) {
      const target = event.target;
      if (!(target instanceof HTMLElement)) return;
      if (target.closest("[data-storymap-text-toolbar]")) return;
      if (target.closest("[data-design-chrome]")) return;
      if (target.closest("[data-storymap-open-citations]")) return;
      if (target.closest("[data-storymap-side-pane]")) return;
      if (
        target.closest("[data-citation-id]") &&
        target.closest("[data-storymap-text]")
      ) {
        return;
      }

      const otherText = target.closest(
        "[data-storymap-text]",
      ) as HTMLElement | null;
      const otherTextId = otherText?.getAttribute("data-storymap-text");
      if (otherTextId && otherTextId !== editingTextId) {
        setEditingTextId(otherTextId);
        setSelectedId(otherTextId);
        return;
      }

      const block = target.closest("[id^='sm-']");
      const isCurrentTextField =
        block?.id === `sm-${editingTextId}` &&
        Boolean(
          target.closest(STORYMAP_TEXT_FIELD_SELECTOR),
        );
      if (!isCurrentTextField) {
        setEditingTextId(null);
        bodyFieldLiveRef.current = false;
        setBodyFieldLive(false);
      }
    }

    document.addEventListener("pointerdown", leaveTextEditing, true);
    document.addEventListener("focusin", leaveTextEditing, true);
    return () => {
      document.removeEventListener("pointerdown", leaveTextEditing, true);
      document.removeEventListener("focusin", leaveTextEditing, true);
    };
  }, [editingTextId]);

  /** Backfill Design embed model for older storymaps that only stored embedRef. */
  useEffect(() => {
    if (!selected?.embedRef || selected.designEmbed) return;
    const ref = selected.embedRef;
    const frame = { x: 0, y: 0, width: 720, height: 400 };
    let designEmbed: StorymapBlock["designEmbed"] = null;
    if (ref.kind === "map") {
      designEmbed = createMapEmbedBlock(
        ref.blockId,
        frame,
        cameraFromStudyArea(studyArea, {
          width: frame.width,
          height: frame.height,
        }),
      );
    } else if (ref.kind === "chart") {
      designEmbed = createAssetEmbedBlock("chart", ref.blockId, frame);
    } else if (ref.kind === "table") {
      designEmbed = createAssetEmbedBlock("table", ref.blockId, frame);
    } else if (ref.kind === "figure") {
      designEmbed = createAssetEmbedBlock("stats", ref.blockId, {
        ...frame,
        height: 140,
      });
    } else if (ref.kind === "image" || ref.kind === "snapshot") {
      designEmbed = createAssetEmbedBlock("snapshot", ref.blockId, frame);
    }
    if (designEmbed) patchBlockRef.current(selected.id, { designEmbed });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only migrate when selection gains embedRef without designEmbed
  }, [selectedId, selected?.embedRef, selected?.designEmbed]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape" && mapAdjustId) {
        if (document.querySelector("[data-floating-pane]")) return;
        e.preventDefault();
        setMapAdjustId(null);
        return;
      }
      const canAdjustMap =
        (selected?.kind === "map" && Boolean(selected.embedRef)) ||
        selected?.designEmbed?.type === "map-embed" ||
        immersiveHasMap ||
        swipeHasMap;
      if ((e.key === "q" || e.key === "Q") && canAdjustMap) {
        const t = e.target as HTMLElement | null;
        if (t?.closest("textarea, select, [contenteditable=true]")) return;
        if (
          t?.closest("input") &&
          (t as HTMLInputElement).type !== "checkbox" &&
          (t as HTMLInputElement).type !== "range"
        ) {
          return;
        }
        e.preventDefault();
        const target =
          selected?.kind === "swipe"
            ? mapAdjustId?.startsWith(`${selected.id}:swipe-`)
              ? mapAdjustId
              : selected.swipe?.left?.kind === "map"
                ? `${selected.id}:swipe-left`
                : `${selected.id}:swipe-right`
            : selected!.id;
        setMapAdjustId((cur) => (cur === target ? null : target));
      }
    }
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [mapAdjustId, selected, immersiveHasMap, swipeHasMap]);

  useEffect(() => {
    if (!mapAdjustId) return;
    if (
      selectedId !== mapAdjustId &&
      !mapAdjustId.startsWith(`${selectedId}:`)
    ) {
      const id = window.setTimeout(() => setMapAdjustId(null), 0);
      return () => window.clearTimeout(id);
    }
  }, [selectedId, mapAdjustId]);

  useEffect(() => {
    if (!isImmersive) {
      const id = window.setTimeout(() => setActiveImmersiveSlideId(null), 0);
      return () => window.clearTimeout(id);
    }
  }, [isImmersive, selectedId]);

  function applySlideCamera(
    blockId: string,
    slideId: string,
    camera: { center: [number, number]; zoom: number },
  ) {
    const b = storymap.blocks.find((x) => x.id === blockId);
    if (!b?.slides) return;
    const slide = b.slides.find((item) => item.id === slideId);
    const usesSharedMap =
      !slide?.embedRef ||
      slide.embedRef.kind !== "map" ||
      (b.embedRef?.kind === "map" &&
        slide.embedRef.blockId === b.embedRef.blockId);
    patchBlockRef.current(blockId, {
      slides: b.slides.map((s) => (s.id === slideId ? { ...s, camera } : s)),
      // Keep block designEmbed camera in sync when slide uses shared map
      ...(usesSharedMap && b.designEmbed?.type === "map-embed"
        ? {
            designEmbed: {
              ...b.designEmbed,
              camera,
            } as StorymapBlock["designEmbed"],
          }
        : {}),
    });
  }

  function toggleMode(next: Mode) {
    setMode((m) => (m === next ? null : next));
  }

  function queueAutosave(next: StorymapDocument) {
    onChange(next);
    setAutosaveStatus("saving");
    const run = ++autosaveRunRef.current;
    if (autosaveTimerRef.current) clearTimeout(autosaveTimerRef.current);

    const persist = async () => {
      const ok = onFlushSave ? await onFlushSave() : true;
      if (run !== autosaveRunRef.current) return;
      setAutosaveStatus(ok ? "saved" : "error");
      if (!ok) {
        autosaveTimerRef.current = setTimeout(() => void persist(), 2000);
      }
    };

    autosaveTimerRef.current = setTimeout(() => void persist(), 100);
  }

  useEffect(
    () => () => {
      autosaveRunRef.current += 1;
      if (autosaveTimerRef.current) clearTimeout(autosaveTimerRef.current);
    },
    [],
  );

  useEffect(() => {
    const id = window.setTimeout(() => {
      const cur = storymapRef.current;
      const credits = cur.blocks.find((b) => b.kind === "credits");
      const stale = credits?.styleRuns?.some(
        (r) => Boolean(r.href) && r.citationRole !== "entry",
      );
      const library = citationsRef.current;
      const needsUnique = storymapCreditsNeedRebuild(cur, library);
      if (!stale && !needsUnique) return;
      const next = applyCitationStyleToStorymap(
        cur,
        citationStyleRef.current,
        library,
      );
      if (next) queueAutosave(next);
    }, 0);
    return () => window.clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- citation style heal; refs hold latest docs
  }, [citationStyle, citations.length]);

  function patch(p: Partial<StorymapDocument>) {
    queueAutosave({ ...storymapRef.current, ...p });
  }

  function patchBlock(id: string, p: Partial<StorymapBlock>) {
    let next = updateStorymapBlock(storymapRef.current, id, p);
    const blk = next.blocks.find((b) => b.id === id);
    if (blk?.kind === "introduction") {
      if (typeof p.title === "string") next = { ...next, title: p.title };
      if (typeof p.body === "string") next = { ...next, subtitle: p.body };
    }
    if (p.body !== undefined || p.styleRuns !== undefined || "citationId" in p) {
      const before = new Set(
        storymapInTextCitationIds(storymapRef.current),
      );
      const after = new Set(storymapInTextCitationIds(next));
      const dropped = [...before].filter((id) => !after.has(id));
      if (dropped.length) {
        next = dropStorymapCreditIds(
          next,
          citationsRef.current,
          citationStyleRef.current,
          dropped,
        );
      }
    }
    queueAutosave(next);
  }

  useEffect(() => {
    patchBlockRef.current = patchBlock;
  });

  function insertCitationUse(
    citation: DesignCitation,
    mode: CitationUseMode | boolean = "quote",
  ) {
    const useMode: CitationUseMode =
      mode === true ? "quote" : mode === false ? "cite" : mode;
    const library = citationsRef.current;
    const style = citationStyleRef.current;
    let next = rebuildStorymapCredits(
      storymapRef.current,
      library,
      style,
      citation.id,
    );
    const n = storymapCitationIndex(
      next.creditCitationIds || [],
      library,
      citation.id,
    );
    const sm = next;
    const sel = textSelectionRef.current;
    const caret = textCaretRef.current;
    const candidateIds = [
      sel?.blockId,
      caret?.blockId,
      editingTextIdRef.current,
      selectedIdRef.current,
    ].filter(Boolean) as string[];
    const block = candidateIds
      .map((id) => sm.blocks.find((b) => b.id === id) || null)
      .find((b) => b && (b.kind === "text" || b.kind === "introduction"));
    if (block) {
      const body = block.body || "";
      const range =
        sel && sel.blockId === block.id && sel.end > sel.start ? sel : null;
      let effectiveMode = useMode;
      if (useMode === "paraphrase") {
        if (!range) {
          effectiveMode = "cite";
        } else if (
          storymapRangeHasCitedPassage(block, range.start, range.end)
        ) {
          onToast(
            "Already cited — click the mark to open it in Citations, or Shift+click to jump to Credits",
          );
          return;
        }
      }
      const caretOff =
        range
          ? range.end
          : caret && caret.blockId === block.id
            ? caret.offset
            : body.length;
      const placed = insertStorymapCitationInBlock(block, citation, style, n, {
        caret: range ? range.start : caretOff,
        selectionEnd: range?.end ?? caretOff,
        mode: effectiveMode,
        anchorId: citationCreditsAnchorId(
          next.creditCitationIds || [],
          library,
          citation.id,
        ),
      });
      if (placed.connectFailed) {
        onToast("Highlight the in-text citation, then Connect");
        return;
      }
      next = {
        ...next,
        blocks: next.blocks.map((b) =>
          b.id === block.id ? placed.block : b,
        ),
      };
      const afterLen = (placed.block.body || "").length;
      textCaretRef.current = {
        blockId: block.id,
        offset: Math.min(afterLen, placed.caretAfter),
      };
      if (placed.markRange) {
        applyStorymapPassageSelection(
          block.id,
          placed.markRange.start,
          placed.markRange.end,
        );
        focusLibraryCitation(citation.id);
      } else {
        textSelectionRef.current = null;
        setTextSelection(null);
        window.getSelection()?.removeAllRanges();
      }
      setCiteUi(null);
      setEditingTextId(block.id);
      if (effectiveMode !== "paraphrase" && !placed.markRange) {
        next = applyCitationStyleToStorymap(next, style, library) || next;
      }
      queueAutosave(next);
      if (placed.alreadyCited && !placed.insertedQuote) {
        onToast(
          "Already cited — click the mark to open it in Citations, or Shift+click to jump to Credits",
        );
      } else if (placed.markRange || effectiveMode === "paraphrase") {
        onToast("Citation connected");
      } else if (effectiveMode === "cite") {
        onToast("Citation inserted");
      } else {
        onToast("Quote and citation inserted");
      }
      return;
    }
    queueAutosave(next);
    onToast("Added to Credits — click a text box, then Cite, Quote, or Paraphrase");
  }

  function disconnectCitationUse(citation: DesignCitation) {
    const sm = storymapRef.current;
    const sel = textSelectionRef.current;
    const loc = storymapFirstUseLocation(sm, citation.id);
    const blockId = sel?.blockId || loc?.blockId;
    const block = blockId
      ? sm.blocks.find((b) => b.id === blockId) || null
      : null;
    if (
      !block ||
      (block.kind !== "text" && block.kind !== "introduction")
    ) {
      onToast("Click the connected in-text citation, then Disconnect");
      return;
    }
    const start = sel?.blockId === block.id ? sel.start : loc?.start ?? 0;
    const end =
      sel?.blockId === block.id ? sel.end : loc?.end ?? start;
    const placed = disconnectStorymapCitationMark(
      block,
      start,
      end,
      citation.id,
    );
    if (!placed.citationId) {
      onToast("Click the connected in-text citation, then Disconnect");
      return;
    }
    let next = {
      ...sm,
      blocks: sm.blocks.map((b) => (b.id === block.id ? placed.block : b)),
    };
    if (!storymapCitationStillUsed(next, citationsRef.current, citation.id)) {
      next = dropStorymapCreditIds(
        next,
        citationsRef.current,
        citationStyleRef.current,
        [citation.id],
      );
    }
    textSelectionRef.current = null;
    setTextSelection(null);
    setFocusCitationId(null);
    window.getSelection()?.removeAllRanges();
    queueAutosave(next);
    onToast("Citation disconnected");
  }

  function insertCitationById(id: string, blockId?: string, caret?: number) {
    const c = citationsRef.current.find((x) => x.id === id);
    if (!c) return;
    if (citationHasMedia(c)) {
      insertCitationMedia(
        c,
        blockId
          ? { kind: "beside", targetId: blockId, side: "after" }
          : undefined,
      );
      return;
    }
    if (blockId) {
      textCaretRef.current = { blockId, offset: caret ?? 0 };
      setEditingTextId(blockId);
    }
    insertCitationUse(c, "quote");
  }

  function defaultCitationMediaTarget(
    doc: StorymapDocument,
  ): StorymapDropTarget {
    const rows = storymapLayoutRows(doc.blocks);
    const selected = selectedIdRef.current;
    if (selected) {
      const hit = doc.blocks.find((b) => b.id === selected);
      if (
        hit &&
        hit.kind !== "introduction" &&
        hit.kind !== "credits" &&
        canStorymapStackHorizontally(hit.kind)
      ) {
        return { kind: "beside", targetId: selected, side: "after" };
      }
      const idx = rows.findIndex((r) => r.some((b) => b.id === selected));
      if (idx >= 0) {
        return { kind: "between-rows", beforeRowIndex: idx + 1 };
      }
    }
    const creditsRow = rows.findIndex((r) =>
      r.some((b) => b.kind === "credits"),
    );
    return {
      kind: "between-rows",
      beforeRowIndex: creditsRow >= 0 ? creditsRow : rows.length,
    };
  }

  function insertCitationMedia(
    citation: DesignCitation,
    target?: StorymapDropTarget,
  ) {
    if (!citationHasMedia(citation)) {
      onToast("This citation has no media to place");
      return;
    }
    const library = citationsRef.current;
    const style = citationStyleRef.current;
    let next = rebuildStorymapCredits(
      storymapRef.current,
      library,
      style,
      citation.id,
    );
    const n = storymapCitationIndex(
      next.creditCitationIds || [],
      library,
      citation.id,
    );
    const mark = formatInTextCitation(citation, style, n);
    const block = storymapImageBlockFromCitation(
      citation,
      mark,
      next.theme,
      next.typeScale,
    );
    next = insertStorymapBlockAtDrop(
      next,
      block,
      target || defaultCitationMediaTarget(next),
    );
    next = applyCitationStyleToStorymap(next, style, library) || next;
    queueAutosave(next);
    setSelectedId(block.id);
    setInsertAfterId(block.id);
    setMode("config");
    changeStageZoom("fit");
    scrollToStorymapBlock(block.id);
    onToast("Media placed — caption links to Credits");
  }

  function insertTextAtCaret(text: string) {
    const t = (text || "").trim();
    if (!t) return;
    const sm = storymapRef.current;
    const sel = textSelectionRef.current;
    const candidateIds = [
      sel?.blockId,
      editingTextIdRef.current,
      selectedIdRef.current,
    ].filter(Boolean) as string[];
    const block = candidateIds
      .map((id) => sm.blocks.find((b) => b.id === id) || null)
      .find(
        (b) =>
          b &&
          (b.kind === "text" ||
            b.kind === "credits" ||
            b.kind === "introduction"),
      );
    if (!block) {
      onToast("Click a Storymap text box, then Insert");
      return;
    }
    const body = block.body || "";
    const start = sel && sel.blockId === block.id ? sel.start : body.length;
    const end =
      sel && sel.blockId === block.id ? Math.max(sel.end, start) : start;
    const nextBody = body.slice(0, start) + t + body.slice(end);
    patchBlockRef.current(block.id, {
      body: nextBody,
      styleRuns: shiftStyleRunsForText(
        block.styleRuns,
        start,
        body,
        nextBody,
      ),
    });
    textSelectionRef.current = {
      blockId: block.id,
      start: start + t.length,
      end: start + t.length,
    };
    setEditingTextId(block.id);
    onToast("Citation inserted");
  }

  useEffect(() => {
    if (!insertRef) return;
    insertRef.current = { insertTextAtCaret };
    return () => {
      insertRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [insertRef]);

  function confirmRemoveBlock() {
    if (!pendingRemoveBlockId) return;
    const id = pendingRemoveBlockId;
    setPendingRemoveBlockId(null);
    const sm = storymapRef.current;
    const block = sm.blocks.find((b) => b.id === id);
    let next = removeStorymapBlock(sm, id);
    if (block?.citationId) {
      if (
        !storymapCitationStillUsed(
          next,
          citationsRef.current,
          block.citationId,
        )
      ) {
        next = dropStorymapCreditIds(
          next,
          citationsRef.current,
          citationStyleRef.current,
          [block.citationId],
        );
      }
    }
    queueAutosave(next);
    if (selectedId === id) {
      setSelectedId(null);
      setEditingTextId(null);
      setMode(null);
    }
    onToast("Block Removed");
  }

  const pendingScrollIdRef = useRef<string | null>(null);

  function scrollToStorymapBlock(
    id: string,
    opts?: { behavior?: ScrollBehavior },
  ) {
    pendingScrollIdRef.current = id;
    const behavior = opts?.behavior ?? "smooth";
    const doScroll = (): boolean => {
      const el = document.getElementById(`sm-${id}`);
      if (!el) return false;
      const scroller = el.closest(
        "[data-storymap-scroll]",
      ) as HTMLElement | null;
      if (scroller) {
        const elRect = el.getBoundingClientRect();
        const scRect = scroller.getBoundingClientRect();
        const topInScroller =
          elRect.top - scRect.top + scroller.scrollTop;
        // Prefer upper-third so chrome / Add Below ribbon stay visible too.
        const target =
          topInScroller - Math.max(48, scroller.clientHeight * 0.22);
        restoringScrollRef.current = true;
        scroller.scrollTo({
          top: Math.max(0, target),
          behavior,
        });
        restoringScrollRef.current = false;
      } else {
        el.scrollIntoView({
          behavior,
          block: "center",
          inline: "nearest",
        });
      }
      return true;
    };
    const run = (attempt: number) => {
      if (pendingScrollIdRef.current !== id) return;
      if (doScroll()) {
        pendingScrollIdRef.current = null;
        return;
      }
      if (attempt < 20) {
        window.setTimeout(() => run(attempt + 1), 40);
      }
    };
    // Wait past React commit + stage height scroll-lock, then scroll once.
    window.setTimeout(() => run(0), 50);
  }

  useEffect(() => {
    const id = savedView?.selectedId;
    if (!id || !storymapRef.current.blocks.some((b) => b.id === id)) return;
    const timers = [120, 400, 900, 1600].map((ms) =>
      window.setTimeout(() => {
        scrollToStorymapBlock(id, { behavior: "auto" });
      }, ms),
    );
    return () => {
      for (const t of timers) window.clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- restore once per visit
  }, [viewKey]);

  function reorderStorymapBlock(
    dragId: string,
    targetId: string,
    side: "before" | "after",
  ) {
    if (dragId === targetId) return;
    const moving = storymap.blocks.find((block) => block.id === dragId);
    if (!moving || moving.kind === "introduction") return;
    const blocks = storymap.blocks.filter((block) => block.id !== dragId);
    const targetIndex = blocks.findIndex((block) => block.id === targetId);
    if (targetIndex < 0) return;
    const target = blocks[targetIndex]!;
    const insertAfter = target.kind === "introduction" || side === "after";
    blocks.splice(targetIndex + (insertAfter ? 1 : 0), 0, {
      ...moving,
      rowId: null,
    });
    queueAutosave({ ...storymap, blocks });
    setSelectedId(dragId);
    scrollToStorymapBlock(dragId);
  }

  function addCatalogMediaTarget(): StorymapDropTarget {
    if (insertAfterId) return storymapDropAfterBlock(storymap, insertAfterId);
    const rows = storymapLayoutRows(storymap.blocks);
    const creditsRow = rows.findIndex((r) =>
      r.some((b) => b.kind === "credits"),
    );
    return {
      kind: "between-rows",
      beforeRowIndex: creditsRow >= 0 ? creditsRow : rows.length,
    };
  }

  function addOwnImageBlock() {
    const block = newStorymapBlock(
      "image",
      undefined,
      storymap.theme,
      storymap.typeScale,
    );
    const next = insertAfterId
      ? insertBlockAfter(storymap, insertAfterId, block)
      : insertBlockBeforeCredits(storymap, block);
    queueAutosave(next);
    setSelectedId(block.id);
    setInsertAfterId(block.id);
    scrollToStorymapBlock(block.id);
    setImageMediaBlockId(block.id);
    onToast("Media Added");
  }

  function addBlock(kind: StorymapBlockKind) {
    if (!isStorymapCatalogKind(kind)) return;
    try {
      if (kind === "image") {
        setMediaAddOpen(true);
        return;
      }
      if (kind === "credits") {
        if (storymap.blocks.some((b) => b.kind === "credits")) {
          onToast("Credits Already Added");
          return;
        }
        const block = newStorymapBlock("credits");
        queueAutosave({
          ...storymap,
          blocks: [...storymap.blocks, block],
          showCredits: true,
        });
        setSelectedId(block.id);
        setInsertAfterId(block.id);
        onToast("Credits Added");
        scrollToStorymapBlock(block.id);
        return;
      }
      const block = newStorymapBlock(
        kind,
        undefined,
        storymap.theme,
        storymap.typeScale,
      );
      const next = insertAfterId
        ? insertBlockAfter(storymap, insertAfterId, block)
        : insertBlockBeforeCredits(storymap, block);
      queueAutosave(next);
      setSelectedId(block.id);
      setInsertAfterId(block.id);
      onToast(`${kindLabel(kind)} Added`);
      scrollToStorymapBlock(block.id);
      if (kind === "map") {
        setMode("config");
        setPicker({ blockId: block.id, kinds: ["map"] });
      }
    } catch {
      onToast("Could Not Add Block");
    }
  }

  function addFromCatalog(kind: StorymapAddKind) {
    if (kind === "csv-download") {
      setCsvChipOpen(true);
      return;
    }
    addBlock(kind);
  }

  function insertCsvChip(opts: { label: string; sourceId: string }) {
    setCsvChipOpen(false);
    const sm = storymapRef.current;
    const sel = textSelectionRef.current;
    const caret = textCaretRef.current;
    const candidateIds = [
      sel?.blockId,
      caret?.blockId,
      editingTextIdRef.current,
      selectedIdRef.current,
    ].filter(Boolean) as string[];
    let block = candidateIds
      .map((id) => sm.blocks.find((b) => b.id === id) || null)
      .find((b) => b && b.kind === "text");
    let nextDoc = sm;
    if (!block) {
      const created = newStorymapBlock(
        "text",
        undefined,
        sm.theme,
        sm.typeScale,
      );
      created.titleVisible = false;
      nextDoc = insertAfterId
        ? insertBlockAfter(sm, insertAfterId, created)
        : insertBlockBeforeCredits(sm, created);
      block = created;
    }
    const body = block.body || "";
    const range =
      sel && sel.blockId === block.id && sel.end > sel.start ? sel : null;
    const caretOff = range
      ? range.end
      : caret && caret.blockId === block.id
        ? caret.offset
        : body.length;
    const placed = insertStorymapCsvChip(block, {
      caret: caretOff,
      label: opts.label,
      sourceId: opts.sourceId,
      fontSize: block.textStyle?.fontSize,
      fontFamily: block.textStyle?.fontFamily,
    });
    nextDoc = {
      ...nextDoc,
      blocks: nextDoc.blocks.map((b) =>
        b.id === block!.id ? placed.block : b,
      ),
    };
    queueAutosave(nextDoc);
    setSelectedId(block.id);
    setInsertAfterId(block.id);
    setEditingTextId(block.id);
    textCaretRef.current = {
      blockId: block.id,
      offset: placed.caretAfter,
    };
    textSelectionRef.current = null;
    setTextSelection(null);
    scrollToStorymapBlock(block.id);
    onToast("CSV File Added");
  }

  async function publish() {
    setPublishing(true);
    try {
      const publishedBoard = buildStorymapPublishedBoard(storymap, {
        embedMaps,
        embedAssets,
        mapOverlays,
        geojsonByLayer,
        previewAssetRows,
        csvColumnsByLayer,
        studyArea,
        showMapLabels,
        hideOutsideStudyArea,
      });
      const document = {
        ...stampStorymapEmbedSnapshots(
          freezeStorymapCoverDateForArtifact(storymap),
        ),
        publishedBoard,
        publishedAt: new Date().toISOString(),
      };
      const res = await fetch(`/api/storymaps/${storymap.slug}/publish`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          document,
          projectId: projectId || null,
          projectName: projectName || null,
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        onToast(
          typeof err?.detail === "string"
            ? err.detail
            : "Publish Failed — Try Again",
        );
        return;
      }
      const data = await res.json();
      patch({
        published: true,
        publishedAt: data.publishedAt || new Date().toISOString(),
        slug: data.slug || storymap.slug,
        publishedBoard,
      });
      onToast(`Published · /s/${data.slug || storymap.slug}`);
      setMode("publish");
    } catch {
      onToast("Publish Failed — Network Error");
    } finally {
      setPublishing(false);
    }
  }

  async function exportStaticZip(opts?: { cartoApiKey?: string }) {
    if (exportingZip) return;
    setExportingZip(true);
    try {
      const ok = await flushSaveLatest();
      if (!ok) {
        onToast("Save Failed — Try Again Before Exporting");
        return;
      }
      const exportByLayer = projectId
        ? await fetchExportLodByLayer(projectId, [
            ...Object.keys(geojsonByLayer || {}),
            ...(mapOverlays || []).map((overlay) => overlay.projectLayerId),
          ])
        : {};
      const exportOverlays = (mapOverlays || []).map((overlay) => {
        const data =
          overlay.projectLayerId && exportByLayer[overlay.projectLayerId];
        return data ? { ...overlay, data } : overlay;
      });
      const publishedBoard = buildStorymapPublishedBoard(storymap, {
        embedMaps,
        embedAssets,
        mapOverlays: exportOverlays,
        geojsonByLayer: { ...geojsonByLayer, ...exportByLayer },
        previewAssetRows,
        csvColumnsByLayer,
        studyArea,
        showMapLabels,
        hideOutsideStudyArea,
      });
      const { byteLength } = await downloadStorymapStaticZip(
        stampStorymapEmbedSnapshots(
          freezeStorymapCoverDateForArtifact(storymap),
        ),
        publishedBoard,
        opts,
      );
      if (byteLength > 40 * 1024 * 1024) {
        onToast("Zip downloaded — file is large because map data is included");
      } else {
        onToast("Downloaded static Storymap zip");
      }
    } catch {
      onToast("Could Not Build Zip — Try Again");
    } finally {
      setExportingZip(false);
    }
  }

  async function stashPreviewBoard() {
    const publishedBoard = buildStorymapPublishedBoard(storymap, {
      embedMaps,
      embedAssets,
      mapOverlays,
      geojsonByLayer,
      previewAssetRows,
      csvColumnsByLayer,
      studyArea,
      showMapLabels,
      hideOutsideStudyArea,
    });
    await stashStorymapDraftPreview({
      document: { ...storymap, publishedBoard },
      projectId,
      projectName,
      publishedBoard,
    });
  }

  function applyEmbed(ref: StorymapEmbedRef) {
    if (!picker) return;
    const block = storymap.blocks.find((b) => b.id === picker.blockId);
    if (!block) return;

    const frame = { x: 0, y: 0, width: 720, height: 400 };
    const studyCam = cameraFromStudyArea(studyArea, {
      width: frame.width,
      height: frame.height,
    });
    let designEmbed: StorymapBlock["designEmbed"] = block.designEmbed || null;
    if (ref.kind === "map") {
      designEmbed = createMapEmbedBlock(ref.blockId, frame, studyCam, {
        sourceProjectId: ref.projectId,
        embedSnapshot: ref.snapshot as { asset: unknown } | null | undefined,
      });
    } else if (ref.kind === "chart") {
      designEmbed = createAssetEmbedBlock("chart", ref.blockId, frame, {
        sourceProjectId: ref.projectId,
        embedSnapshot: ref.snapshot as { asset: unknown } | null | undefined,
      });
    } else if (ref.kind === "table") {
      designEmbed = createAssetEmbedBlock("table", ref.blockId, frame, {
        sourceProjectId: ref.projectId,
        embedSnapshot: ref.snapshot as { asset: unknown } | null | undefined,
      });
    } else if (ref.kind === "figure") {
      designEmbed = createAssetEmbedBlock("stats", ref.blockId, {
        ...frame,
        height: 140,
      });
    } else if (ref.kind === "image" || ref.kind === "snapshot") {
      designEmbed = createAssetEmbedBlock("snapshot", ref.blockId, frame);
    }

    if (picker.swipeSide && block.swipe) {
      patchBlockRef.current(block.id, {
        swipe: {
          ...block.swipe,
          [picker.swipeSide]:
            ref.kind === "map" ? { ...ref, camera: studyCam } : ref,
        },
      });
    } else if (picker.slideId && block.slides) {
      const sameAsShared =
        block.embedRef?.kind === "map" &&
        ref.kind === "map" &&
        block.embedRef.blockId === ref.blockId;

      if (!block.embedRef && ref.kind === "map") {
        // First map on an immersive block becomes the shared map;
        // slide inherits it (embedRef null) and can store its own camera.
        patchBlockRef.current(block.id, {
          embedRef: ref,
          designEmbed,
          slides: block.slides.map((s) =>
            s.id === picker.slideId
              ? {
                  ...s,
                  embedRef: null,
                  camera: s.camera || studyCam || null,
                }
              : s,
          ),
        });
      } else if (sameAsShared) {
        patchBlockRef.current(block.id, {
          slides: block.slides.map((s) =>
            s.id === picker.slideId
              ? {
                  ...s,
                  embedRef: null,
                  camera: s.camera || studyCam || null,
                }
              : s,
          ),
        });
      } else {
        // Distinct map for this slide only.
        patchBlockRef.current(block.id, {
          slides: block.slides.map((s) =>
            s.id === picker.slideId
              ? {
                  ...s,
                  embedRef: ref,
                  camera: s.camera || studyCam || null,
                }
              : s,
          ),
        });
      }
      setActiveImmersiveSlideId(picker.slideId);
    } else {
      patchBlockRef.current(block.id, {
        embedRef: ref.kind === "map" ? { ...ref, camera: studyCam } : ref,
        designEmbed,
        ...(block.kind === "image"
          ? { media: null }
          : null),
      });
    }
    setMode("config");
  }

  function patchDesignEmbed(
    patch: Partial<DesignMapEmbedBlock> | Partial<DesignAssetEmbedBlock>,
  ) {
    if (!selected?.designEmbed) return;
    patchBlockRef.current(selected.id, {
      designEmbed: {
        ...selected.designEmbed,
        ...patch,
      } as StorymapBlock["designEmbed"],
    });
  }

  async function flushSaveLatest(): Promise<boolean> {
    if (!onFlushSave) return true;
    return onFlushSave();
  }

  async function previewInNewTab() {
    try {
      await flushSaveLatest();
      await stashPreviewBoard();
      window.open("/s/preview", "_blank", "noopener,noreferrer");
      onToast(
        storymap.published
          ? "Opening draft Preview (published link is under Export)"
          : "Opening draft Preview",
      );
    } catch {
      onToast("Could Not Prepare Preview — Try Again");
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-col bg-[#f3f4f6]" spellCheck={spellCheckEnabled !== false} lang="en">
      {historyOpen ? null : (
      <div className="relative flex shrink-0 items-center gap-1.5 border-b border-zinc-200/80 bg-white px-2 py-1.5">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
        <input
          value={storymap.title}
          spellCheck={spellCheckEnabled}
          onChange={(e) => {
            const title = e.target.value;
            queueAutosave({
              ...storymap,
              title,
              blocks: storymap.blocks.map((b) =>
                b.kind === "introduction" ? { ...b, title } : b,
              ),
            });
          }}
          className="w-52 rounded border-0 bg-zinc-100/80 px-2 py-1 text-[11px] font-medium text-zinc-800 outline-none"
        />

        {storymap.published ? (
          <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[9.5px] font-semibold tracking-wide text-emerald-800 uppercase">
            Published
          </span>
        ) : null}

        <span className="mx-1 h-4 w-px bg-zinc-200" />

        {(["outline", "style", "add"] as const).map((m) => (
          <button
            key={m}
            type="button"
            onClick={() => toggleMode(m)}
            className={`cursor-pointer rounded-md px-2 py-1 text-[11px] font-medium capitalize ${
              mode === m
                ? "bg-teal-700 text-white"
                : "text-zinc-600 hover:bg-teal-50"
            }`}
          >
            {m}
          </button>
        ))}
        </div>

        <div className="pointer-events-none absolute inset-x-0 z-[1] flex justify-center">
          <div className="pointer-events-auto inline-flex items-center rounded-md border border-zinc-200 bg-white">
            <button
              type="button"
              className="inline-flex size-6 cursor-pointer items-center justify-center rounded-l-md text-zinc-600 hover:bg-zinc-100 disabled:cursor-default disabled:opacity-30"
              disabled={
                stageZoom === 50 ||
                (stageZoom === "fit" && fitPct <= 50)
              }
              title="Zoom out"
              aria-label="Zoom out"
              onClick={() => {
                if (stageZoom === "fit") {
                  const next = [...STORYMAP_ZOOM_PERCENTS]
                    .reverse()
                    .find((p) => p < fitPct);
                  if (next != null) changeStageZoom(next);
                  return;
                }
                const i = STORYMAP_ZOOM_PERCENTS.indexOf(stageZoom);
                if (i > 0) changeStageZoom(STORYMAP_ZOOM_PERCENTS[i - 1]!);
              }}
            >
              <ZoomOut className="size-3.5" strokeWidth={1.75} />
            </button>
            <span
              className="min-w-[2.4rem] select-none text-center text-[10px] font-medium tabular-nums text-zinc-600"
              title="Canvas zoom"
            >
              {stageZoom === "fit" ? fitPct : stageZoom}%
            </span>
            <button
              type="button"
              className="inline-flex size-6 cursor-pointer items-center justify-center text-zinc-600 hover:bg-zinc-100 disabled:cursor-default disabled:opacity-30"
              disabled={
                stageZoom === 200 ||
                (stageZoom === "fit" && fitPct >= 200)
              }
              title="Zoom in"
              aria-label="Zoom in"
              onClick={() => {
                if (stageZoom === "fit") {
                  const next = STORYMAP_ZOOM_PERCENTS.find((p) => p > fitPct);
                  if (next != null) changeStageZoom(next);
                  return;
                }
                const i = STORYMAP_ZOOM_PERCENTS.indexOf(stageZoom);
                if (i >= 0 && i < STORYMAP_ZOOM_PERCENTS.length - 1) {
                  changeStageZoom(STORYMAP_ZOOM_PERCENTS[i + 1]!);
                }
              }}
            >
              <ZoomIn className="size-3.5" strokeWidth={1.75} />
            </button>
            <button
              type="button"
              className={`inline-flex size-6 cursor-pointer items-center justify-center rounded-r-md hover:bg-zinc-100 ${
                stageZoom === "fit"
                  ? "bg-zinc-100 text-zinc-800"
                  : "text-zinc-600"
              }`}
              title="Fit canvas to editor width"
              aria-label="Fit canvas to editor width"
              onClick={() => changeStageZoom("fit")}
            >
              <Maximize2 className="size-3.5" strokeWidth={1.75} />
            </button>
          </div>
        </div>

        <div className="relative z-[2] flex min-w-0 flex-1 flex-wrap items-center justify-end gap-0.5">
        {onOpenHistory ? (
          <IconBtn
            title={historyOpen ? "Close History" : "History"}
            label="History"
            active={historyOpen}
            onMouseDown={(e) => e.preventDefault()}
            onClick={onOpenHistory}
          >
            <Clock className="size-3.5" strokeWidth={1.75} />
          </IconBtn>
        ) : null}
        {onOpenDesignFolder ? (
          <IconBtn
            title="Open this Storymap’s folder in Sources"
            label="Open Folder"
            onClick={onOpenDesignFolder}
          >
            <FolderOpen className="size-3.5" strokeWidth={1.75} />
          </IconBtn>
        ) : null}
        <span data-storymap-open-citations className="inline-flex">
          <IconBtn
            title={
              mode === "citations" ? "Close Citations pane" : "Open Citations"
            }
            label="Citations"
            active={mode === "citations"}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => toggleMode("citations")}
          >
            <BookMarked className="size-3.5" strokeWidth={1.75} />
          </IconBtn>
        </span>
        <IconBtn
          title="Save As Template"
          label="Save As Template"
          showLabel
          onClick={() => {
            onSaveTemplate();
            onToast("Template Saved");
          }}
        >
          <LayoutTemplate className="size-3.5" strokeWidth={1.75} />
        </IconBtn>
        <IconBtn
          title="Open a full-screen preview in a new tab"
          label="Preview"
          showLabel
          onClick={() => void previewInNewTab()}
        >
          <ExternalLink className="size-3.5" strokeWidth={1.75} />
        </IconBtn>
        <IconBtn
          title={
            publishing ? "Publishing…" : exportingZip ? "Exporting…" : "Export"
          }
          label={
            publishing ? "Publishing…" : exportingZip ? "Exporting…" : "Export"
          }
          showLabel
          active={mode === "publish"}
          disabled={publishing || exportingZip || autosaveStatus !== "saved"}
          onClick={() => {
            toggleMode("publish");
          }}
        >
          <Download className="size-3.5" strokeWidth={1.75} />
        </IconBtn>
        </div>
      </div>
      )}

      {(mapDesign || immersiveHasMap) && selected && mode === "config" && !historyOpen ? (
        <div className="flex flex-col gap-0.5 border-b border-zinc-200/80 bg-white">
          {isImmersive && activeImmersiveSlide ? (
            <div className="px-3 pt-1.5 text-[10px] text-teal-800/80">
              Slide view · {activeImmersiveSlide.title || "Untitled"} — press{" "}
              <kbd className="rounded border border-teal-200 bg-teal-50 px-1">
                Q
              </kbd>{" "}
              to pan/zoom; leaving adjust saves this slide’s camera. Shared maps
              ease between slides.
            </div>
          ) : null}
          {mapDesign ? (
            <MapEmbedChromeBar
              block={mapDesign}
              embedMaps={embedMaps}
              savedMapViews={savedMapViews}
              studyArea={studyArea}
              mapAdjustActive={mapAdjustId === selected.id}
              onMapAdjustId={(id) => setMapAdjustId(id ? selected.id : null)}
              onApplyCamera={(camera) => {
                if (isImmersive && activeImmersiveSlide) {
                  applySlideCamera(
                    selected.id,
                    activeImmersiveSlide.id,
                    camera,
                  );
                } else {
                  patchDesignEmbed({ camera });
                }
              }}
              onToggleLock={() =>
                patchDesignEmbed({ locked: !mapDesign.locked })
              }
            />
          ) : null}
        </div>
      ) : null}

      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        <div
          className={`relative flex min-h-0 min-w-0 flex-col transition-[width] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
            paneAnimOpen ? "w-[78%]" : "w-full"
          }`}
        >
          {textChromeBlock &&
          !historyOpen &&
          (headingChrome || coverMetaFocus || bodyFieldLive) ? (
            <div className="pointer-events-none absolute inset-x-0 top-0 z-40 overflow-visible">
              <div className="pointer-events-auto overflow-visible border-b border-zinc-200/80 bg-white/95 shadow-sm backdrop-blur-sm">
                <StorymapTextStyleBar
                  style={
                    coverMetaFocus
                      ? {
                          ...((coverMetaFocus === "author"
                            ? storymap.coverAuthorStyle
                            : storymap.coverDateStyle) || {}),
                          fontSize: storymapCoverMetaSizePt(
                            coverMetaFocus === "author"
                              ? storymap.coverAuthorStyle?.fontSize
                              : storymap.coverDateStyle?.fontSize,
                          ),
                          fontWeight:
                            (coverMetaFocus === "author"
                              ? storymap.coverAuthorStyle?.fontWeight
                              : storymap.coverDateStyle?.fontWeight) ?? 500,
                          role: "paragraph",
                        }
                    : headingChrome
                      ? {
                          ...(textChromeBlock.titleStyle || {}),
                          fontFamily:
                            textChromeBlock.titleStyle?.fontFamily ||
                            storymapType.headingFontId,
                          fontSize:
                            textChromeBlock.kind === "introduction"
                              ? textChromeBlock.titleStyle?.fontSize ??
                                STORYMAP_COVER_TITLE_PT
                              : storymapHeadingSizePt(
                                  textChromeBlock.titleStyle?.fontSize,
                                  storymapType.headingSize,
                                ),
                          fontWeight:
                            textChromeBlock.titleStyle?.fontWeight ?? 600,
                          lineHeight:
                            textChromeBlock.titleStyle?.lineHeight ?? 1.25,
                          textAlign:
                            textChromeBlock.titleStyle?.textAlign ||
                            textChromeBlock.textStyle?.textAlign,
                          role: "heading",
                        }
                      : {
                          ...(textChromeBlock.textStyle || {}),
                          fontSize: storymapBodySizePt(
                            textChromeBlock.textStyle?.fontSize,
                            storymapType.bodySize,
                          ),
                          fontFamily:
                            textChromeBlock.textStyle?.fontFamily ||
                            storymapType.bodyFontId,
                        }
                  }
                  selectionStyle={
                    coverMetaFocus || headingChrome || bodyFieldLive
                      ? textSelectionStyle
                      : null
                  }
                  fallbackFontFamily={
                    headingChrome
                      ? storymapType.headingFontId
                      : storymapType.bodyFontId
                  }
                  typeBodySize={storymapType.bodySize}
                  typeHeadingSize={storymapType.headingSize}
                  onChange={applyTextChromePatch}
                  onRequestLink={
                    textChromeBlock.kind === "text"
                      ? () => openStorymapLinkEditor("edit")
                      : undefined
                  }
                  onRequestCite={
                    !headingChrome &&
                    !coverMetaFocus &&
                    (textChromeBlock.kind === "text" ||
                      textChromeBlock.kind === "introduction")
                      ? openStorymapCitePicker
                      : undefined
                  }
                />
              </div>
            </div>
          ) : null}
          <div
            ref={scrollRef}
            data-storymap-scroll
            className={`no-scrollbar min-h-0 min-w-0 flex-1 overflow-y-auto bg-[#eceef1] transition-[padding] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
              paneAnimOpen ? "py-2 pl-2 pr-0" : "p-4 lg:p-6"
            }`}
          >
            <div className="mx-auto min-h-full w-full">
              <StorymapEditorStage
                zoom={stageZoom}
                onFitPercentChange={setFitPct}
                remeasureKey={fitEpoch}
              >
              <StorymapCanvas
                doc={storymap}
                ctx={ctx}
                editing
                highlightCitations={highlightCitations}
                onCitationDrop={(citationId, blockId, caret) =>
                  insertCitationById(citationId, blockId, caret)
                }
                onCitationMediaDrop={(citationId, target) => {
                  const c = citationsRef.current.find((x) => x.id === citationId);
                  if (c) insertCitationMedia(c, target);
                }}
                selectedId={selectedId}
                onSelect={(id) => {
                  setSelectedId(id);
                  const b = storymap.blocks.find((x) => x.id === id);
                  if (!b || b.kind === "text" || b.kind === "credits") {
                    if (mode === "config") setMode(null);
                    return;
                  }
                  if (b.kind === "image" || b.kind === "map") {
                    // First select: highlight + caption pane (not the media picker).
                    changeStageZoom("fit");
                    setMode("config");
                    return;
                  }
                  if (b.kind === "introduction") {
                    changeStageZoom("fit");
                    if (
                      mode !== "config" &&
                      mode !== "publish" &&
                      mode !== "add"
                    ) {
                      setMode("config");
                    }
                  }
                }}
                onEdit={(id) => {
                  setSelectedId(id);
                  const b = storymap.blocks.find((x) => x.id === id);
                  if (b?.kind === "text" || b?.kind === "credits") {
                    setMode(null);
                    return;
                  }
                  if (b?.kind === "image") {
                    setMode("config");
                    changeStageZoom("fit");
                    return;
                  }
                  changeStageZoom("fit");
                  setMode("config");
                }}
                onTextFocus={(id) => {
                  setSelectedId(id);
                  setEditingTextId(id);
                  const b = storymap.blocks.find((x) => x.id === id);
                  if (b?.kind === "text" || b?.kind === "credits") {
                    if (mode === "config") setMode(null);
                    return;
                  }
                  changeStageZoom("fit");
                  setMode("config");
                }}
                onDelete={setPendingRemoveBlockId}
                onShowCreditsChange={(showCredits) => patch({ showCredits })}
                onCreditsColumnsChange={(creditsColumns) =>
                  patch({ creditsColumns })
                }
                onAddAfter={(afterId) => {
                  setInsertAfterId(afterId);
                  setMode("add");
                }}
                onPatchBlock={patchBlock}
                onDocPatch={patch}
                onReorder={queueAutosave}
                onMoveBlock={(id, dir) =>
                  queueAutosave(moveStorymapBlock(storymap, id, dir))
                }
                onPickImageMedia={(blockId) => {
                  // First click selects + opens pane; click again opens Upload / URL / Stock.
                  if (selectedId === blockId) {
                    setImageMediaBlockId(blockId);
                    return;
                  }
                  setSelectedId(blockId);
                  setMode("config");
                }}
                onPickMapAsset={(blockId) => {
                  setSelectedId(blockId);
                  setMode("config");
                  setPicker({ blockId, kinds: ["map"] });
                }}
                spellCheckEnabled={spellCheckEnabled}
                onActiveSlideChange={(blockId, slideId) => {
                  if (blockId === selectedId) {
                    setActiveImmersiveSlideId(slideId);
                  }
                }}
                onCameraCommit={(blockId, camera, surface) => {
                  if (!camera) return;
                  if (fitStudyRef.current?.blockId === blockId) {
                    setFitStudy(null);
                  }
                  const b = storymap.blocks.find((x) => x.id === blockId);
                  if (!b) return;
                  if (
                    b.kind === "swipe" &&
                    b.swipe &&
                    (surface === "swipe-left" || surface === "swipe-right")
                  ) {
                    const side = surface === "swipe-left" ? "left" : "right";
                    const ref = b.swipe[side];
                    if (ref?.kind === "map") {
                      patchBlockRef.current(blockId, {
                        swipe: {
                          ...b.swipe,
                          [side]: { ...ref, camera },
                        },
                      });
                    }
                    return;
                  }
                  const immersive =
                    b.kind === "sidecar" ||
                    b.kind === "map-tour" ||
                    b.kind === "timeline";
                  if (immersive && b.slides?.length) {
                    const slideId =
                      (blockId === selectedId
                        ? activeImmersiveSlideId
                        : null) || b.slides[0]?.id;
                    if (slideId) {
                      applySlideCamera(blockId, slideId, camera);
                      return;
                    }
                  }
                  if (b.kind === "map" && b.embedRef?.kind === "map") {
                    patchBlockRef.current(blockId, {
                      embedRef: { ...b.embedRef, camera },
                      designEmbed:
                        b.designEmbed?.type === "map-embed"
                          ? { ...b.designEmbed, camera }
                          : b.designEmbed,
                    });
                    return;
                  }
                  if (b.designEmbed?.type === "map-embed") {
                    patchBlockRef.current(blockId, {
                      designEmbed: { ...b.designEmbed, camera },
                      embedRef:
                        b.embedRef?.kind === "map"
                          ? { ...b.embedRef, camera }
                          : b.embedRef,
                    });
                  }
                }}
              />
              </StorymapEditorStage>
            </div>
          </div>
        </div>

        <aside
          data-storymap-side-pane
          className={`flex h-full shrink-0 flex-col overflow-hidden bg-gradient-to-b from-teal-50/40 to-white text-[11px] transition-[width,border-color] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
            paneAnimOpen
              ? "w-[22%] border-l border-teal-100"
              : "w-0 border-l border-transparent"
          } ${paneAnimOpen ? "pointer-events-auto" : "pointer-events-none"}`}
          aria-hidden={paneAnimOpen ? undefined : true}
        >
          {paneMounted ? (
            <div className="no-scrollbar flex h-full w-full min-w-0 flex-col overflow-hidden">
            {pushAssetInspector && assetDesign ? (
              <div className="flex min-h-0 h-full flex-1 flex-col">
                {assetDesign.kind === "chart" ? (
                  <ChartEmbedInspector
                    block={assetDesign}
                    onChange={patchDesignEmbed}
                    onClose={() => setMode(null)}
                    onToast={onToast}
                    mode={inspectorMode}
                    onModeChange={setInspectorMode}
                    layout="push"
                    allowFloating={false}
                    additionalControls={
                      selected ? (
                        <CaptionControls
                          block={selected}
                          onPatch={(p) => patchBlockRef.current(selected.id, p)}
                        />
                      ) : null
                    }
                  />
                ) : null}
                {assetDesign.kind === "table" ? (
                  <TableEmbedInspector
                    block={assetDesign}
                    onChange={patchDesignEmbed}
                    onClose={() => setMode(null)}
                    onToast={onToast}
                    mode={inspectorMode}
                    onModeChange={setInspectorMode}
                    layout="push"
                    allowFloating={false}
                    additionalControls={
                      selected ? (
                        <CaptionControls
                          block={selected}
                          onPatch={(p) => patchBlockRef.current(selected.id, p)}
                        />
                      ) : null
                    }
                  />
                ) : null}
                {isFigureEmbed(assetDesign) ? (
                  <FigureEmbedInspector
                    block={assetDesign}
                    onChange={patchDesignEmbed}
                    onClose={() => setMode(null)}
                    mode={inspectorMode}
                    onModeChange={setInspectorMode}
                    layers={bindLayers}
                    geojsonByLayer={geojsonByLayer}
                    useFieldAlias={useFieldAlias}
                    productLabel="Figure"
                    layout="push"
                    allowFloating={false}
                  />
                ) : null}
                {isImageEmbed(assetDesign) ? (
                  <ImageEmbedInspector
                    block={assetDesign}
                    projectId={projectId || ""}
                    onChange={patchDesignEmbed}
                    onClose={() => setMode(null)}
                    mode={inspectorMode}
                    onModeChange={setInspectorMode}
                    onOpenUpload={onOpenUpload}
                    layout="push"
                    allowFloating={false}
                    additionalControls={
                      selected ? (
                        <CaptionControls
                          block={selected}
                          onPatch={(p) => patchBlockRef.current(selected.id, p)}
                        />
                      ) : null
                    }
                  />
                ) : null}
              </div>
            ) : paneMode === "citations" ? (
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
              <DocsCitationsPane
                variant="embedded"
                surface="canvas"
                citations={citations}
                citationStyle={citationStyle}
                usedCitationIds={storymap.creditCitationIds || []}
                focusCitationId={focusCitationId}
                focusCitationNonce={focusCitationNonce}
                connectableSelection={connectableSelection}
                connectedCitationId={connectedCitationId}
                onDisconnectCitation={disconnectCitationUse}
                highlightInserted={highlightCitations}
                onToggleHighlightInserted={
                  onHighlightCitationsChange
                    ? () => onHighlightCitationsChange(!highlightCitations)
                    : undefined
                }
                onRevealCitationUse={revealCitationUse}
                onChangeCitations={onChangeCitations || (() => {})}
                onChangeStyle={(style) => onChangeCitationStyle?.(style)}
                section={citationsPaneSection || "library"}
                onSectionChange={onCitationsPaneSectionChange}
                onInsertCitation={(c, _n, mode) =>
                  insertCitationUse(c, mode ?? "quote")
                }
                onInsertMedia={(c) => insertCitationMedia(c)}
                onOpenInDesignTab={onOpenCitationsTab}
                onOpenCitationSource={onOpenCitationSource}
                libraryFolders={libraryFolders}
                viewFolderId={citationsViewFolderId}
                onViewFolderIdChange={onCitationsViewFolderIdChange}
                onClose={() => setMode(null)}
                mode="docked"
                onModeChange={() => {}}
                allowFloating={false}
                onToast={onToast}
              />
            </div>
            ) : (
              <>
            <div className="flex items-center justify-between border-b border-teal-100 px-3 py-2">
              <div className="flex min-w-0 items-center gap-1.5">
                <button
                  type="button"
                  className="inline-flex size-6 shrink-0 items-center justify-center rounded text-zinc-500 hover:bg-teal-100 hover:text-zinc-800"
                  title="Back to Storymap"
                  aria-label="Back to Storymap"
                  onClick={() => setMode(null)}
                >
                  <ArrowLeft className="size-3.5" strokeWidth={1.75} />
                </button>
                <span className="truncate text-[10px] font-semibold tracking-wide text-teal-900/70 uppercase">
                  {paneMode === "config"
                    ? paneSelected
                      ? kindLabel(paneSelected.kind)
                      : "Block"
                    : paneMode === "publish"
                      ? "Export"
                      : paneMode || "Pane"}
                </span>
              </div>
              <div className="flex shrink-0 items-center gap-0.5">
                {paneMode === "publish" ? (
                  <button
                    type="button"
                    aria-label="How Storymap publishing works"
                    title={`Publish hosts this Storymap at /s/${storymap.slug} on Geospatial Intelligence. Export as code repo downloads a static copy of Preview you can open locally or put on GitHub Pages — no login or secrets.`}
                    className="inline-flex size-6 items-center justify-center rounded-full text-teal-700 hover:bg-teal-100"
                  >
                    <Info className="size-3.5" strokeWidth={1.75} />
                  </button>
                ) : null}
                <button
                  type="button"
                  className="rounded p-1 text-zinc-500 hover:bg-teal-100 hover:text-zinc-800"
                  title="Close pane"
                  onClick={() => setMode(null)}
                >
                  <X className="size-3.5" />
                </button>
              </div>
            </div>
            <div className="no-scrollbar relative min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-3 py-3 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {paneMode === "outline" ? (
                <OutlinePanel
                  storymap={storymap}
                  selectedId={selectedId}
                  onSelect={(id) => {
                    setSelectedId(id);
                    scrollToStorymapBlock(id);
                    const b = storymap.blocks.find((x) => x.id === id);
                    if (b?.kind === "image" || b?.kind === "map") setMode("config");
                  }}
                  onMove={(id, dir) =>
                    queueAutosave(moveStorymapBlock(storymap, id, dir))
                  }
                  onReorder={reorderStorymapBlock}
                  onRemove={setPendingRemoveBlockId}
                />
              ) : null}
              {paneMode === "style" ? (
                <StylePanel storymap={storymap} patch={patch} />
              ) : null}
              {paneMode === "add" ? (
                <AddPanel
                  onAdd={addFromCatalog}
                  hasCredits={storymap.blocks.some((b) => b.kind === "credits")}
                />
              ) : null}
              {paneMode === "publish" ? (
                <StorymapShipPanel
                  storymap={storymap}
                  patch={patch}
                  onPublish={() => void publish()}
                  publishing={publishing}
                  saveReady={autosaveStatus === "saved"}
                  onFlushSave={flushSaveLatest}
                  onToast={onToast}
                  exporting={exportingZip}
                  onExportZip={(opts) => void exportStaticZip(opts)}
                  subpane={shipSubpane}
                  onSubpaneChange={setShipSubpane}
                />
              ) : null}
              {paneMode === "config" && paneSelected ? (
                <ConfigPanel
                  block={paneSelected}
                  storymap={storymap}
                  onPatch={(p) => patchBlockRef.current(paneSelected.id, p)}
                  onOpenPicker={(kinds, opts) =>
                    setPicker({
                      blockId: paneSelected.id,
                      kinds,
                      slideId: opts?.slideId,
                      swipeSide: opts?.swipeSide,
                    })
                  }
                  onDocPatch={patch}
                  onOpenCover={() => setCoverOpen(true)}
                  onRevealBlock={() => scrollToStorymapBlock(paneSelected.id)}
                  onChangeMedia={() => setImageMediaBlockId(paneSelected.id)}
                  onCropMedia={() => setCropMediaBlockId(paneSelected.id)}
                  activeSlideId={activeImmersiveSlideId}
                  onSelectSlide={(id) => setActiveImmersiveSlideId(id)}
                  onStartMapAdjust={(swipeSide) => {
                    setMapAdjustId(
                      swipeSide
                        ? `${paneSelected.id}:swipe-${swipeSide}`
                        : paneSelected.id,
                    );
                    setMode("config");
                  }}
                  embedMaps={embedMaps}
                  studyArea={studyArea}
                  bindLayers={bindLayers}
                  mapOverlays={mapOverlays}
                  geojsonByLayer={geojsonByLayer}
                  useFieldAlias={useFieldAlias}
                  onBoardMapStyleChange={onBoardMapStyleChange}
                  onFitMap={() => {
                    const b = paneSelected;
                    if (!b.embedRef || !boundsFromGeoJson(studyArea)) return;
                    scrollToStorymapBlock(b.id);
                    window.requestAnimationFrame(() => {
                      window.requestAnimationFrame(() => {
                        setFitStudy((prev) => ({
                          blockId: b.id,
                          nonce: (prev?.nonce ?? 0) + 1,
                        }));
                      });
                    });
                  }}
                />
              ) : null}
            </div>
              </>
            )}
            </div>
          ) : null}
        </aside>
      </div>

      <SharedExportsSearchPane
        open={Boolean(picker)}
        onClose={() => setPicker(null)}
        title={
          picker?.kinds.length === 1 && picker.kinds[0] === "map"
            ? "Select Map Asset"
            : "Search from Exports"
        }
        hint={
          picker?.kinds.length === 1 && picker.kinds[0] === "map"
            ? "Pick a map card from this project's Contents. Close to keep an empty placeholder."
            : undefined
        }
        allowKinds={(() => {
          const kinds = (picker?.kinds || ["map"]).filter(
            (k): k is "map" | "chart" | "table" =>
              k === "map" || k === "chart" || k === "table",
          );
          return kinds.length ? kinds : ["map", "chart", "table"];
        })()}
        currentProjectId={projectId}
        localMaps={pickerMaps ?? embedMaps}
        localAssets={embedAssets}
        mapOverlays={mapOverlays}
        studyArea={studyArea}
        mapsFromBoardOnly
        onPick={(pick: SharedExportPick) => {
          applyEmbed({
            kind: pick.kind,
            blockId: pick.blockId,
            projectId: pick.projectId || null,
            projectName: pick.projectName,
            title: pick.title,
            keepLive: false,
            snapshot: pick.snapshot,
          });
        }}
      />

      <StorymapCoverMediaDialog
        open={coverOpen}
        onClose={() => setCoverOpen(false)}
        title="Cover Image"
        value={storymap.blocks.find((b) => b.kind === "introduction")?.media}
        projectId={projectId}
        onChange={(media) => {
          const intro = storymap.blocks.find((b) => b.kind === "introduction");
          if (intro) patchBlockRef.current(intro.id, { media });
        }}
      />

      {linkUi ? (
        <DocsLinkPopover
          key={`${linkUi.blockId}:${linkUi.start}:${linkUi.href}`}
          state={linkUi}
          onClose={() => setLinkUi(null)}
          onApply={applyStorymapLink}
          onUnlink={unlinkStorymapLink}
          onSwitchMode={(mode) =>
            setLinkUi((prev) => {
              if (!prev) return null;
              if (mode !== "edit") return { ...prev, mode };
              const block = storymapRef.current.blocks.find(
                (b) => b.id === prev.blockId,
              );
              if (!block) return { ...prev, mode };
              const design = storymapBlockAsDesignText(block);
              const expanded =
                expandDocsLinkRange(design, prev.start, prev.end) ||
                expandDocsLinkRange(design, prev.start, prev.start);
              const start = expanded?.start ?? prev.start;
              const end = expanded?.end ?? prev.end;
              return {
                ...prev,
                mode,
                start,
                end,
                text: (block.body || "").slice(start, end),
                href: expanded?.href || prev.href,
              };
            })
          }
        />
      ) : null}

      {citeUi ? (
        <StorymapCitePicker
          citations={storymapCiteSources()}
          left={citeUi.left}
          top={citeUi.top}
          onPick={(c) => insertCitationUse(c, "paraphrase")}
          onClose={() => setCiteUi(null)}
        />
      ) : null}

      {mediaAddOpen ? (
        <StorymapAddMediaDialog
          open
          citations={citations}
          onClose={() => setMediaAddOpen(false)}
          onCitedMedia={(c) => {
            setMediaAddOpen(false);
            insertCitationMedia(c, addCatalogMediaTarget());
          }}
          onUploadOwn={() => {
            setMediaAddOpen(false);
            addOwnImageBlock();
          }}
          onOpenCitations={() => {
            setMediaAddOpen(false);
            setMode("citations");
            onCitationsPaneSectionChange?.("library");
          }}
        />
      ) : null}

      {csvChipOpen ? (
        <StorymapCsvChipDialog
          sheets={csvSheets}
          onClose={() => setCsvChipOpen(false)}
          onApply={insertCsvChip}
        />
      ) : null}

      <StorymapCoverMediaDialog
        open={Boolean(imageMediaBlockId)}
        onClose={() => setImageMediaBlockId(null)}
        title="Media"
        value={
          storymap.blocks.find((b) => b.id === imageMediaBlockId)?.media
        }
        projectId={projectId}
        onChange={(media) => {
          if (!imageMediaBlockId) return;
          patchBlockRef.current(imageMediaBlockId, {
            media: media
              ? { ...media, crop: undefined }
              : media,
            ...(media
              ? { embedRef: null, designEmbed: null }
              : null),
          });
        }}
      />

      <StorymapCropMediaDialog
        open={Boolean(cropMediaBlockId)}
        onClose={() => setCropMediaBlockId(null)}
        projectId={projectId}
        media={
          storymap.blocks.find((b) => b.id === cropMediaBlockId)?.media
        }
        onApply={(crop) => {
          if (!cropMediaBlockId) return;
          const block = storymap.blocks.find((b) => b.id === cropMediaBlockId);
          if (!block?.media) {
            setCropMediaBlockId(null);
            return;
          }
          patchBlockRef.current(cropMediaBlockId, {
            media: { ...block.media, crop: crop || undefined },
          });
          setCropMediaBlockId(null);
        }}
      />

      <DesignConfirmDialog
        open={Boolean(pendingRemoveBlockId)}
        title="Remove Block"
        message={
          pendingRemoveBlock
            ? `This removes “${
                pendingRemoveBlock.title || kindLabel(pendingRemoveBlock.kind)
              }” from the Storymap.`
            : "This removes the block from the Storymap."
        }
        confirmLabel="Remove"
        onConfirm={confirmRemoveBlock}
        onCancel={() => setPendingRemoveBlockId(null)}
      />
    </div>
  );
}

function kindLabel(kind: string) {
  if (kind === "separator") return "Divider";
  if (kind === "figure") return "Figure";
  if (kind === "image") return "Media";
  if (kind === "csv-download") return "CSV File";
  return kind
    .split("-")
    .map((p) => p.charAt(0).toUpperCase() + p.slice(1))
    .join(" ");
}

/** Outline clusters: Dividers split mid-story blocks into grounded groups. */
type OutlineItem = { block: StorymapBlock; index: number };
type OutlineSegment =
  | { type: "solo"; item: OutlineItem }
  | { type: "group"; items: OutlineItem[] }
  | { type: "divider"; item: OutlineItem };

function buildOutlineSegments(blocks: StorymapBlock[]): OutlineSegment[] {
  const segs: OutlineSegment[] = [];
  let group: OutlineItem[] = [];

  const flushGroup = () => {
    if (!group.length) return;
    segs.push({ type: "group", items: group });
    group = [];
  };

  blocks.forEach((block, index) => {
    if (block.kind === "introduction" || block.kind === "credits") {
      flushGroup();
      segs.push({ type: "solo", item: { block, index } });
      return;
    }
    if (block.kind === "separator") {
      flushGroup();
      segs.push({ type: "divider", item: { block, index } });
      return;
    }
    group.push({ block, index });
  });
  flushGroup();
  return segs;
}

function OutlinePanel({
  storymap,
  selectedId,
  onSelect,
  onMove,
  onReorder,
  onRemove,
}: {
  storymap: StorymapDocument;
  selectedId: string | null;
  onSelect: (id: string) => void;
  onMove: (id: string, dir: -1 | 1) => void;
  onReorder: (
    dragId: string,
    targetId: string,
    side: "before" | "after",
  ) => void;
  onRemove: (id: string) => void;
}) {
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<{
    id: string;
    side: "before" | "after";
  } | null>(null);
  const draggingOutlineRef = useRef<string | null>(null);
  const segments = buildOutlineSegments(storymap.blocks);

  function renderRow(
    item: OutlineItem,
    opts?: { compact?: boolean; inGroup?: boolean },
  ) {
    const { block: b, index: i } = item;
    const protectedFromDelete = b.kind === "introduction";
    const fixedPosition =
      b.kind === "introduction" || b.kind === "credits";
    const isDivider = b.kind === "separator";
    const compact = opts?.compact || isDivider;
    const inGroup = opts?.inGroup;
    const canUp = !fixedPosition && canMoveStorymapBlock(storymap, b.id, -1);
    const canDown = !fixedPosition && canMoveStorymapBlock(storymap, b.id, 1);

    return (
      <div
        key={b.id}
        onDragOver={(event) => {
          event.preventDefault();
          const from = draggingOutlineRef.current || draggingId;
          if (!from || from === b.id) return;
          const rect = event.currentTarget.getBoundingClientRect();
          const side =
            event.clientY < rect.top + rect.height / 2 ? "before" : "after";
          setDropTarget({ id: b.id, side });
        }}
        onDrop={(event) => {
          event.preventDefault();
          const dragId =
            draggingOutlineRef.current ||
            draggingId ||
            event.dataTransfer.getData("text/storymap-outline-block");
          if (dragId && dragId !== b.id) {
            onReorder(
              dragId,
              b.id,
              dropTarget?.id === b.id ? dropTarget.side : "before",
            );
          }
          draggingOutlineRef.current = null;
          setDraggingId(null);
          setDropTarget(null);
        }}
        className={`relative flex items-center gap-1 px-2 transition ${
          compact ? "min-h-7 py-0.5" : "min-h-9 py-1"
        } ${
          inGroup
            ? selectedId === b.id
              ? "rounded-sm bg-teal-50"
              : "rounded-sm bg-white/70 hover:bg-teal-50/40"
            : selectedId === b.id
              ? "rounded-md border border-teal-500 bg-teal-50"
              : isDivider
                ? "rounded-md border border-dashed border-teal-200/80 bg-teal-50/30"
                : "rounded-md border border-teal-100 bg-white"
        } ${draggingId === b.id ? "opacity-40" : ""} ${
          dropTarget?.id === b.id && dropTarget.side === "before"
            ? "border-t-2 border-t-teal-600"
            : ""
        } ${
          dropTarget?.id === b.id && dropTarget.side === "after"
            ? "border-b-2 border-b-teal-600"
            : ""
        }`}
      >
        {isDivider ? (
          <button
            type="button"
            className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-left"
            onClick={() => onSelect(b.id)}
            title="Divider — separates outline groups"
          >
            <span className="h-px min-w-[1.25rem] flex-1 bg-teal-300/70" />
            <span className="shrink-0 text-[9.5px] font-semibold tracking-wide text-teal-800/55 uppercase">
              Divider
            </span>
            <span className="h-px min-w-[1.25rem] flex-1 bg-teal-300/70" />
          </button>
        ) : (
          <button
            type="button"
            className="min-w-0 flex-1 cursor-pointer truncate text-left text-[10.5px] text-zinc-800"
            onClick={() => onSelect(b.id)}
            title={b.title || "(untitled)"}
          >
            <span className="font-semibold text-teal-700/70">
              {i + 1} · {kindLabel(b.kind)}
            </span>
            <span className="px-1 text-zinc-300">·</span>
            <span className="font-medium">{b.title || "(untitled)"}</span>
          </button>
        )}

        <div className="ml-auto flex shrink-0 items-center gap-0.5">
          {!fixedPosition ? (
            <span
              draggable
              className="inline-flex size-6 shrink-0 cursor-grab items-center justify-center rounded text-teal-700 hover:bg-teal-100 active:cursor-grabbing"
              title="Drag to reorder"
              aria-label="Drag to reorder"
              onDragStart={(event) => {
                event.stopPropagation();
                event.dataTransfer.setData("text/storymap-outline-block", b.id);
                event.dataTransfer.setData("text/plain", b.id);
                event.dataTransfer.effectAllowed = "move";
                draggingOutlineRef.current = b.id;
                window.setTimeout(() => setDraggingId(b.id), 0);
              }}
              onDragEnd={() => {
                draggingOutlineRef.current = null;
                setDraggingId(null);
                setDropTarget(null);
              }}
            >
              <GripVertical className="size-3.5" strokeWidth={1.75} />
            </span>
          ) : null}

          {!fixedPosition ? (
            <>
              <button
                type="button"
                className="inline-flex size-6 cursor-pointer items-center justify-center rounded text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 disabled:cursor-default disabled:opacity-25"
                disabled={!canUp}
                title="Move up (side-by-side: right → left → above)"
                onMouseDown={(e) => {
                  e.stopPropagation();
                }}
                onClick={(e) => {
                  e.stopPropagation();
                  onMove(b.id, -1);
                }}
              >
                <ChevronUp className="size-3.5" strokeWidth={1.75} />
              </button>
              <button
                type="button"
                className="inline-flex size-6 cursor-pointer items-center justify-center rounded text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 disabled:cursor-default disabled:opacity-25"
                disabled={!canDown}
                title="Move down (side-by-side: left → right → below)"
                onMouseDown={(e) => {
                  e.stopPropagation();
                }}
                onClick={(e) => {
                  e.stopPropagation();
                  onMove(b.id, 1);
                }}
              >
                <ChevronDown className="size-3.5" strokeWidth={1.75} />
              </button>
            </>
          ) : null}
          {!protectedFromDelete ? (
            <button
              type="button"
              className="inline-flex size-6 cursor-pointer items-center justify-center rounded text-zinc-400 hover:bg-red-50 hover:text-red-500"
              title="Delete block"
              aria-label="Delete block"
              onMouseDown={(e) => {
                e.stopPropagation();
              }}
              onClick={(e) => {
                e.stopPropagation();
                onRemove(b.id);
              }}
            >
              <Trash2 className="size-3.5" />
            </button>
          ) : null}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-1">
      {segments.map((seg, si) => {
        if (seg.type === "solo" || seg.type === "divider") {
          return (
            <div key={seg.item.block.id}>{renderRow(seg.item)}</div>
          );
        }
        if (seg.items.length === 1) {
          return (
            <div key={seg.items[0]!.block.id}>
              {renderRow(seg.items[0]!)}
            </div>
          );
        }
        return (
          <div
            key={`group-${si}-${seg.items[0]!.block.id}`}
            className="rounded-md border border-teal-200/45 bg-teal-50/15 p-0.5"
            title="Grouped by surrounding Dividers"
          >
            <div className="space-y-0.5">
              {seg.items.map((item) => renderRow(item, { inGroup: true }))}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function TypeFontSelect({
  value,
  onChange,
  "aria-label": ariaLabel,
}: {
  value: DesignFontId;
  onChange: (id: DesignFontId) => void;
  "aria-label"?: string;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const current = DESIGN_FONTS.find((f) => f.id === value) || DESIGN_FONTS[0]!;

  useEffect(() => {
    if (!open) return;
    function onDoc(e: Event) {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("pointerdown", onDoc);
    return () => document.removeEventListener("pointerdown", onDoc);
  }, [open]);

  return (
    <div ref={rootRef} className="relative min-w-0 flex-1">
      <button
        type="button"
        aria-label={ariaLabel}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex w-full min-w-0 items-center justify-between gap-1 rounded border border-zinc-200 bg-white px-1 py-0.5 text-left text-[10px] text-zinc-800 outline-none hover:border-teal-300 focus:border-teal-400"
        style={{ fontFamily: current.stack }}
      >
        <span className="truncate">{current.label}</span>
        <ChevronDown className="size-3 shrink-0 text-zinc-400" strokeWidth={2} />
      </button>
      {open ? (
        <ul className="no-scrollbar absolute top-full left-0 z-50 mt-0.5 max-h-52 w-full min-w-[10rem] overflow-y-auto rounded-md border border-zinc-200 bg-white py-1 shadow-lg">
          {DESIGN_FONTS.map((font) => (
            <li key={font.id}>
              <button
                type="button"
                className={`block w-full truncate px-2 py-1 text-left text-[11px] hover:bg-teal-50 ${
                  font.id === value
                    ? "bg-teal-50 text-teal-900"
                    : "text-zinc-800"
                }`}
                style={{ fontFamily: font.stack }}
                onClick={() => {
                  onChange(font.id);
                  setOpen(false);
                }}
              >
                {font.label}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function StylePanel({
  storymap,
  patch,
}: {
  storymap: StorymapDocument;
  patch: (p: Partial<StorymapDocument>) => void;
}) {
  const type = resolvedStorymapType(storymap);
  const headingSizes = STORYMAP_HEADING_PT.includes(
    type.headingSize as (typeof STORYMAP_HEADING_PT)[number],
  )
    ? STORYMAP_HEADING_PT
    : [...STORYMAP_HEADING_PT, type.headingSize].sort((a, b) => a - b);
  const bodySizes = STORYMAP_BODY_PT.includes(
    type.bodySize as (typeof STORYMAP_BODY_PT)[number],
  )
    ? STORYMAP_BODY_PT
    : [...STORYMAP_BODY_PT, type.bodySize].sort((a, b) => a - b);
  const selectCls =
    "min-w-0 rounded border border-zinc-200 bg-white px-1 py-0.5 text-[10px] text-zinc-800 outline-none focus:border-teal-400";

  return (
    <div className="space-y-3">
      <div>
        <p className="mb-1.5 text-[9.5px] font-semibold tracking-wide text-teal-800/60 uppercase">
          Theme
        </p>
        <div className="grid grid-cols-3 gap-1">
          {STORYMAP_THEME_PICKER.map((t) => {
            const on = storymap.theme === t.id;
            return (
              <button
                key={t.id}
                type="button"
                title={t.label}
                onClick={() => patch(applyStorymapTheme(storymap, t.id))}
                className={`cursor-pointer rounded-md border p-1 text-center ${
                  on
                    ? "border-teal-600 bg-teal-50 ring-1 ring-teal-500/40"
                    : "border-zinc-200 bg-white hover:border-teal-300"
                }`}
              >
                <span
                  className="mx-auto block h-7 w-full rounded-[3px] ring-1 ring-black/10"
                  style={{
                    background: `linear-gradient(145deg, ${t.coverPanel} 0%, ${t.accent} 48%, ${t.bg} 48%, ${t.bg} 100%)`,
                  }}
                  aria-hidden
                />
                <span
                  className="mt-0.5 block truncate text-[8.5px] font-semibold leading-tight text-zinc-800"
                  style={{ fontFamily: t.displayFont }}
                >
                  {t.label}
                </span>
              </button>
            );
          })}
        </div>
      </div>
      <div>
        <p className="mb-1.5 text-[9.5px] font-semibold tracking-wide text-teal-800/60 uppercase">
          Type
        </p>
        <p className="mb-1.5 text-[9.5px] leading-snug text-zinc-500">
          Applies to every text block. Theme keeps colors.
        </p>
        <div className="space-y-1.5">
          <label className="flex items-center gap-1">
            <span className="w-[4.4rem] shrink-0 text-[10px] font-medium text-zinc-700">
              Headers
            </span>
            <TypeFontSelect
              aria-label="Header font"
              value={type.headingFontId}
              onChange={(id) =>
                patch(
                  applyStorymapTypeScale(storymap, {
                    headingFontId: id,
                  }),
                )
              }
            />
            <select
              className={`${selectCls} w-[3.35rem] shrink-0`}
              value={type.headingSize}
              onChange={(e) =>
                patch(
                  applyStorymapTypeScale(storymap, {
                    headingSize: Number(e.target.value),
                  }),
                )
              }
              aria-label="Header size"
            >
              {headingSizes.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
          <label className="flex items-center gap-1">
            <span className="w-[4.4rem] shrink-0 text-[10px] font-medium text-zinc-700">
              Paragraphs
            </span>
            <TypeFontSelect
              aria-label="Paragraph font"
              value={type.bodyFontId}
              onChange={(id) =>
                patch(
                  applyStorymapTypeScale(storymap, {
                    bodyFontId: id,
                  }),
                )
              }
            />
            <select
              className={`${selectCls} w-[3.35rem] shrink-0`}
              value={type.bodySize}
              onChange={(e) =>
                patch(
                  applyStorymapTypeScale(storymap, {
                    bodySize: Number(e.target.value),
                  }),
                )
              }
              aria-label="Paragraph size"
            >
              {bodySizes.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>
      {(
        [["showNavigation", "Show Navigation"]] as const
      ).map(([key, label]) => (
        <label
          key={key}
          className="flex cursor-pointer items-center justify-between rounded-md border border-teal-100 bg-white px-2 py-1.5"
        >
          {label}
          <input
            type="checkbox"
            className="accent-check"
            checked={Boolean(storymap[key])}
            onChange={(e) => patch({ [key]: e.target.checked })}
          />
        </label>
      ))}
    </div>
  );
}

function AddPanel({
  onAdd,
  hasCredits = false,
}: {
  onAdd: (kind: StorymapAddKind) => void;
  hasCredits?: boolean;
}) {
  return (
    <div className="space-y-3">
      {STORYMAP_ADD_CATALOG.map((g) => (
        <div key={g.label}>
          <p className="mb-1.5 text-[9.5px] font-semibold tracking-wide text-teal-800/60 uppercase">
            {g.label}
          </p>
          <div className="grid grid-cols-2 gap-1.5">
            {g.items.map((item) => {
              const Icon = ADD_ICONS[item.kind] || Plus;
              const disabled = item.kind === "credits" && hasCredits;
              return (
                <button
                  key={item.kind}
                  type="button"
                  disabled={disabled}
                  title={
                    disabled
                      ? "Credits already on this storymap — delete it to add again"
                      : item.hint
                  }
                  onClick={() => onAdd(item.kind)}
                  className={`relative flex items-center gap-1.5 rounded-md border px-2 py-2 text-left text-[10.5px] font-medium ${
                    disabled
                      ? "cursor-not-allowed border-zinc-100 bg-zinc-50 text-zinc-400 opacity-50"
                      : `cursor-pointer ${ADD_ITEM}`
                  }`}
                >
                  <Icon
                    className={`size-3.5 shrink-0 ${
                      disabled ? "text-zinc-400" : "text-teal-700/80"
                    }`}
                    strokeWidth={1.75}
                  />
                  <span className="min-w-0 flex-1 truncate">{item.label}</span>
                  {item.hint && !disabled ? (
                    <span
                      title={item.hint}
                      className="shrink-0 text-zinc-400"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <Info className="size-3" />
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

function CaptionControls({
  block,
  onPatch,
  onChangeMedia,
  onCropMedia,
}: {
  block: StorymapBlock;
  onPatch: (patch: Partial<StorymapBlock>) => void;
  onChangeMedia?: () => void;
  onCropMedia?: () => void;
}) {
  const caption: StorymapCaptionConfig = block.caption || {
    visible: true,
    text: block.body || "",
    style: null,
  };
  const titleVisible = block.titleVisible !== false;
  const markVisible = block.citationMarkVisible !== false;
  const hasMedia = Boolean(
    block.media?.url ||
      block.media?.fileId ||
      block.media?.source === "stock",
  );
  const fieldCls =
    "w-full rounded-md border-0 bg-white px-2 py-1.5 text-[12px] text-zinc-800 outline-none ring-1 ring-zinc-200";

  return (
    <div>
      {onChangeMedia || onCropMedia ? (
        <div className="mb-3 grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={!hasMedia || !onCropMedia}
            onClick={onCropMedia}
            className="rounded-md border border-teal-200 bg-white py-2 text-[12px] font-medium text-teal-900 hover:bg-teal-50 disabled:cursor-not-allowed disabled:opacity-40"
          >
            Crop Media
          </button>
          <button
            type="button"
            disabled={!onChangeMedia}
            onClick={onChangeMedia}
            className="rounded-md border border-teal-200 bg-white py-2 text-[12px] font-medium text-teal-900 hover:bg-teal-50 disabled:cursor-not-allowed disabled:opacity-40"
          >
            Change Media
          </button>
        </div>
      ) : null}
      <div>
        <MediaMetaRow
          label="Title"
          enabled={titleVisible}
          onEnabled={(next) => onPatch({ titleVisible: next })}
        >
          <input
            value={block.title}
            placeholder="Add a title"
            onChange={(event) => onPatch({ title: event.target.value })}
            className={fieldCls}
          />
        </MediaMetaRow>
        <MediaMetaRow
          label="Caption"
          enabled={caption.visible}
          onEnabled={(next) =>
            onPatch({ caption: { ...caption, visible: next } })
          }
        >
          <input
            value={caption.text}
            placeholder="Add a caption"
            onChange={(event) =>
              onPatch({ caption: { ...caption, text: event.target.value } })
            }
            className={fieldCls}
          />
        </MediaMetaRow>
        {block.citationId ? (
          <MediaMetaRow
            label="Reference"
            enabled={markVisible}
            onEnabled={(next) => onPatch({ citationMarkVisible: next })}
          >
            <input
              value={block.citationMark || ""}
              placeholder="In-text mark"
              onChange={(event) =>
                onPatch({ citationMark: event.target.value || null })
              }
              className={fieldCls}
              title="Live Credits mark — Citations Style rewrites this"
            />
          </MediaMetaRow>
        ) : null}
      </div>
    </div>
  );
}

function MediaMetaRow({
  label,
  enabled,
  onEnabled,
  children,
}: {
  label: string;
  enabled: boolean;
  onEnabled: (next: boolean) => void;
  children?: ReactNode;
}) {
  return (
    <div className={enabled ? "mb-3.5" : "mb-1"}>
      <label className="flex cursor-pointer items-center gap-2">
        <span className="relative size-3.5 shrink-0">
          <input
            type="checkbox"
            className="absolute inset-0 z-10 cursor-pointer opacity-0"
            checked={enabled}
            aria-label={`Show ${label}`}
            onChange={(event) => onEnabled(event.target.checked)}
          />
          <span
            className={`pointer-events-none flex size-3.5 items-center justify-center rounded-[3px] border ${
              enabled
                ? "border-zinc-400 bg-zinc-200 text-zinc-600"
                : "border-zinc-300 bg-zinc-100"
            }`}
          >
            {enabled ? <Check className="size-2.5 stroke-[2.5]" aria-hidden /> : null}
          </span>
        </span>
        <span
          className={`text-[12px] font-medium ${
            enabled ? "text-zinc-700" : "text-zinc-400"
          }`}
        >
          {label}
        </span>
      </label>
      {enabled && children ? (
        <div className="mt-1.5 pl-[1.375rem]">{children}</div>
      ) : null}
    </div>
  );
}

function MapAssetControls({
  block,
  onPatch,
  onOpenPicker,
  onRevealBlock,
  onFitMap,
  canFitMap,
  boardMap,
  bindLayers,
  mapOverlays,
  geojsonByLayer,
  useFieldAlias,
  onStyleChange,
}: {
  block: StorymapBlock;
  onPatch: (patch: Partial<StorymapBlock>) => void;
  onOpenPicker: () => void;
  onRevealBlock?: () => void;
  onFitMap?: () => void;
  canFitMap?: boolean;
  boardMap?: MapBlock | null;
  bindLayers?: {
    id: string;
    title: string;
    fields: string[];
    fieldAliases?: Record<string, string> | null;
  }[];
  mapOverlays?: import("@/components/workspace/WorkspaceMapView").MapOverlay[];
  geojsonByLayer?: Record<string, FeatureCollection | undefined>;
  useFieldAlias?: boolean;
  onStyleChange?: (projectLayerId: string, style: LayerStyleSpec) => void;
}) {
  const caption: StorymapCaptionConfig = block.caption || {
    visible: true,
    text: block.body || "",
    style: null,
  };
  const titleVisible = block.titleVisible !== false;
  const fullWidth = block.width === "full";
  const fieldCls =
    "w-full rounded-md border-0 bg-white px-2 py-1.5 text-[12px] text-zinc-800 outline-none ring-1 ring-zinc-200";

  return (
    <div>
      <div className="mb-3 grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={onOpenPicker}
          title={
            block.embedRef
              ? block.embedRef.title || block.embedRef.blockId.slice(0, 8)
              : undefined
          }
          className="inline-flex items-center justify-center gap-1.5 rounded-md border border-teal-200 bg-white py-2 text-[12px] font-medium text-teal-900 hover:bg-teal-50"
        >
          <MapIcon className="size-3.5" strokeWidth={1.75} />
          {block.embedRef ? "Change Map" : "Select Map"}
        </button>
        <button
          type="button"
          onClick={onFitMap}
          disabled={!canFitMap}
          title={
            !block.embedRef
              ? "Select a map first"
              : !canFitMap
                ? "No study area outline to fit"
                : "Zoom so the study area outline is fully visible"
          }
          className="inline-flex items-center justify-center gap-1.5 rounded-md border border-teal-200 bg-white py-2 text-[12px] font-medium text-teal-900 hover:bg-teal-50 disabled:cursor-not-allowed disabled:border-zinc-200 disabled:text-zinc-400 disabled:hover:bg-white"
        >
          <Maximize2 className="size-3.5" strokeWidth={1.75} />
          Fit Map
        </button>
      </div>
      <MediaMetaRow
        label="Title"
        enabled={titleVisible}
        onEnabled={(next) => {
          onPatch({ titleVisible: next });
          onRevealBlock?.();
        }}
      >
        <input
          value={block.title}
          placeholder="Add a title"
          onChange={(event) => onPatch({ title: event.target.value })}
          className={fieldCls}
        />
      </MediaMetaRow>
      <MediaMetaRow
        label="Caption"
        enabled={caption.visible}
        onEnabled={(next) => {
          onPatch({ caption: { ...caption, visible: next } });
          onRevealBlock?.();
        }}
      >
        <input
          value={caption.text}
          placeholder="Add a caption"
          onChange={(event) =>
            onPatch({ caption: { ...caption, text: event.target.value } })
          }
          className={fieldCls}
        />
      </MediaMetaRow>
      <MediaMetaRow
        label="Full Width"
        enabled={fullWidth}
        onEnabled={(next) => {
          onPatch({
            width: next ? "full" : "medium",
            rowId: next ? null : block.rowId,
          });
          onRevealBlock?.();
        }}
      />
      <StorymapMapLayersSection
        map={boardMap}
        bindLayers={bindLayers}
        mapOverlays={mapOverlays}
        geojsonByLayer={geojsonByLayer}
        useFieldAlias={useFieldAlias}
        visibleLayerIds={
          block.embedRef?.kind === "map"
            ? block.embedRef.visibleLayerIds
            : undefined
        }
        onToggleLayer={
          boardMap && block.embedRef?.kind === "map"
            ? (layerId) => {
                const ref = block.embedRef;
                if (ref?.kind !== "map") return;
                const all = stackFromMap(boardMap).map(
                  (e) => e.projectLayerId,
                );
                const current = storymapEmbedVisibleLayerIds(
                  ref.visibleLayerIds,
                  all,
                );
                const next = current.includes(layerId)
                  ? current.filter((id) => id !== layerId)
                  : [...current, layerId];
                onPatch({ embedRef: { ...ref, visibleLayerIds: next } });
              }
            : undefined
        }
        onStyleChange={onStyleChange}
      />
    </div>
  );
}

function IntroSeg<T extends string>({
  value,
  options,
  disabled,
  onChange,
}: {
  value: T;
  options: readonly { id: T; label: string }[];
  disabled?: boolean;
  onChange: (id: T) => void;
}) {
  return (
    <div className="inline-flex min-w-0 rounded-md border border-zinc-200 bg-zinc-50 p-px">
      {options.map((opt) => {
        const on = value === opt.id;
        return (
          <button
            key={opt.id}
            type="button"
            disabled={disabled}
            onClick={() => onChange(opt.id)}
            className={`rounded px-2 py-0.5 text-[11px] font-medium disabled:cursor-not-allowed ${
              on
                ? "bg-teal-700 text-white"
                : "text-zinc-600 hover:bg-white"
            }`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

function IntroEnableRow({
  label,
  enabled,
  onEnabled,
  children,
  lockField = true,
  labelClassName = "w-[4.75rem]",
}: {
  label: string;
  enabled: boolean;
  onEnabled: (next: boolean) => void;
  children?: ReactNode;
  /** When false, the field stays editable even if the cover line is hidden. */
  lockField?: boolean;
  labelClassName?: string;
}) {
  const lock = lockField && !enabled;
  return (
    <div className="flex min-w-0 items-center gap-2">
      <input
        type="checkbox"
        className="size-3.5 shrink-0 accent-teal-700"
        checked={enabled}
        aria-label={`Show ${label}`}
        onChange={(event) => onEnabled(event.target.checked)}
      />
      <span
        className={`${labelClassName} shrink-0 text-[12px] font-medium ${
          enabled ? "text-zinc-700" : "text-zinc-400"
        }`}
      >
        {label}
      </span>
      <div
        className={`min-w-0 flex-1 ${
          lock ? "pointer-events-none opacity-40" : ""
        }`}
      >
        {children}
      </div>
    </div>
  );
}

function IntroLabeledRow({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="flex min-w-0 items-center gap-2">
      <span className="w-[6.25rem] shrink-0 text-[12px] text-zinc-600">
        {label}
      </span>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

function ConfigPanel({
  block,
  storymap,
  onPatch,
  onOpenPicker,
  onDocPatch,
  onOpenCover,
  onRevealBlock,
  onChangeMedia,
  onCropMedia,
  activeSlideId,
  onSelectSlide,
  onStartMapAdjust,
  embedMaps = [],
  studyArea = null,
  onFitMap,
  bindLayers = [],
  mapOverlays = [],
  geojsonByLayer = {},
  useFieldAlias = true,
  onBoardMapStyleChange,
}: {
  block: StorymapBlock;
  storymap: StorymapDocument;
  onPatch: (p: Partial<StorymapBlock>) => void;
  onOpenPicker: (
    kinds: StorymapEmbedKind[],
    opts?: { slideId?: string; swipeSide?: "left" | "right" },
  ) => void;
  onDocPatch: (p: Partial<StorymapDocument>) => void;
  onOpenCover: () => void;
  onRevealBlock?: () => void;
  onChangeMedia?: () => void;
  onCropMedia?: () => void;
  activeSlideId?: string | null;
  onSelectSlide?: (id: string) => void;
  onStartMapAdjust?: (swipeSide?: "left" | "right") => void;
  embedMaps?: MapBlock[];
  studyArea?: Record<string, unknown> | null;
  onFitMap?: () => void;
  bindLayers?: {
    id: string;
    title: string;
    fields: string[];
    fieldAliases?: Record<string, string> | null;
  }[];
  mapOverlays?: import("@/components/workspace/WorkspaceMapView").MapOverlay[];
  geojsonByLayer?: Record<string, FeatureCollection | undefined>;
  useFieldAlias?: boolean;
  onBoardMapStyleChange?: (
    mapBlockId: string,
    projectLayerId: string,
    style: LayerStyleSpec,
  ) => void;
}) {
  const needsAsset =
    block.kind === "chart" ||
    block.kind === "table" ||
    block.kind === "figure";

  const assetKinds: StorymapEmbedKind[] =
    block.kind === "map"
      ? ["map"]
      : block.kind === "chart"
        ? ["chart"]
        : block.kind === "table"
          ? ["table"]
          : block.kind === "figure"
            ? ["figure", "chart"]
            : ["image", "snapshot"];

  const isImmersiveKind =
    block.kind === "sidecar" ||
    block.kind === "map-tour" ||
    block.kind === "timeline";

  const boardMapId =
    block.embedRef?.kind === "map" ? block.embedRef.blockId : null;
  const boardMap = boardMapId
    ? embedMaps.find((m) => m.id === boardMapId) || null
    : null;

  const panelColor = storymapCoverPanelColor(storymap);
  const themeDefaultPanel = storymapTheme(storymap.theme).coverPanel;
  const isCustomPanel = Boolean(storymap.coverPanelColor);
  const panelOpacity = Math.round(storymapCoverPanelOpacity(storymap));
  const dateMode: StorymapCoverDateMode =
    storymap.coverDateMode === "fixed" ? "fixed" : "today";
  const dateValue = storymap.coverDate || isoDateLocal();
  const showName = storymapCoverShowAuthor(storymap);
  const showDate = storymapCoverShowDate(storymap);
  const showSubtitle = storymapCoverShowSubtitle(storymap);
  const autoTitleSize = storymapCoverTitleAutoSize(storymap);
  const fieldCls =
    "w-full rounded-md border-0 bg-white px-2 py-1.5 text-[12px] text-zinc-800 outline-none ring-1 ring-zinc-200 disabled:cursor-not-allowed";
  const hexLabel = panelColor.toUpperCase();

  return (
    <div className="space-y-3">
      {block.kind === "introduction" ? (
        <>
          <button
            type="button"
            className="flex w-full items-center justify-center gap-2 rounded-md border border-dashed border-teal-300 bg-teal-50/60 py-3 text-[12px] font-medium text-teal-900 hover:bg-teal-50"
            onClick={onOpenCover}
          >
            <ImageIcon className="size-3.5" />
            {block.media ? "Change Cover Image" : "Add Cover / Banner Image"}
          </button>
          <div className="space-y-2.5">
            <IntroEnableRow
              label="Name"
              enabled={showName}
              onEnabled={(next) => {
                onDocPatch({ coverShowAuthor: next });
                onRevealBlock?.();
              }}
            >
              <input
                value={storymap.author}
                disabled={!showName}
                placeholder="Author name"
                onChange={(e) => onDocPatch({ author: e.target.value })}
                className={fieldCls}
              />
            </IntroEnableRow>
            <div className="space-y-2">
            <IntroEnableRow
              label="Date"
              enabled={showDate}
              onEnabled={(next) => {
                onDocPatch({ coverShowDate: next });
                onRevealBlock?.();
              }}
            >
              <IntroSeg
                value={dateMode}
                disabled={!showDate}
                options={
                  [
                    { id: "today", label: "Today" },
                    { id: "fixed", label: "Choose" },
                  ] as const
                }
                onChange={(id) => {
                  onDocPatch(
                    id === "today"
                      ? { coverDateMode: "today" }
                      : {
                          coverDateMode: "fixed",
                          coverDate: storymap.coverDate || isoDateLocal(),
                        },
                  );
                  onRevealBlock?.();
                }}
              />
            </IntroEnableRow>
            {showDate && dateMode === "fixed" ? (
              <div className="flex min-w-0 items-center gap-2">
                <span className="size-3.5 shrink-0" aria-hidden />
                <span className="w-[4.75rem] shrink-0" aria-hidden />
                <input
                  type="date"
                  value={dateValue}
                  aria-label="Cover date"
                  onChange={(e) => {
                    onDocPatch({
                      coverDateMode: "fixed",
                      coverDate: e.target.value || isoDateLocal(),
                    });
                    onRevealBlock?.();
                  }}
                  className={`${fieldCls} min-w-0 flex-1 py-1`}
                />
              </div>
            ) : null}
            </div>
            <IntroEnableRow
              label="Subtitle"
              enabled={showSubtitle}
              lockField={false}
              onEnabled={(next) => {
                onDocPatch({ coverShowSubtitle: next });
                onRevealBlock?.();
              }}
            >
              <input
                value={
                  typeof block.body === "string"
                    ? block.body
                    : storymap.subtitle || ""
                }
                placeholder="Subtitle"
                onChange={(e) => onPatch({ body: e.target.value })}
                className={fieldCls}
              />
            </IntroEnableRow>
            <label className="flex min-w-0 items-center gap-2">
              <input
                type="checkbox"
                className="size-3.5 shrink-0 accent-teal-700"
                checked={autoTitleSize}
                aria-label="Auto Adjust Title Font Size"
                onChange={(event) => {
                  onDocPatch({ coverTitleAutoSize: event.target.checked });
                  onRevealBlock?.();
                }}
              />
              <span
                className={`text-[12px] font-medium ${
                  autoTitleSize ? "text-zinc-700" : "text-zinc-400"
                }`}
              >
                Auto Adjust Title Font Size
              </span>
            </label>
          </div>
          <div className="space-y-2.5 border-t border-zinc-100 pt-3">
            <IntroLabeledRow label="Alignment">
              <div className="flex w-full rounded-md border border-zinc-200 bg-zinc-50 p-px">
                {(
                  [
                    ["left", "Left"],
                    ["center", "Center"],
                    ["right", "Right"],
                  ] as const
                ).map(([id, label]) => {
                  const on = (block.textStyle?.textAlign || "center") === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => {
                        onPatch({
                          textStyle: {
                            ...(block.textStyle || {}),
                            textAlign: id,
                          },
                        });
                        onRevealBlock?.();
                      }}
                      className={`min-w-0 flex-1 rounded px-2 py-0.5 text-[11px] font-medium ${
                        on
                          ? "bg-teal-700 text-white"
                          : "text-zinc-600 hover:bg-white"
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </IntroLabeledRow>
            <IntroLabeledRow label="Panel color">
              <div className="flex items-center gap-2 rounded-md ring-1 ring-zinc-200 bg-white px-2 py-1">
                <input
                  type="color"
                  aria-label="Title panel color"
                  value={panelColor}
                  onChange={(e) => {
                    onDocPatch({ coverPanelColor: e.target.value });
                    onRevealBlock?.();
                  }}
                  className="size-6 cursor-pointer rounded border-0 bg-transparent p-0"
                />
                <span className="min-w-0 flex-1 truncate text-[12px] text-zinc-700">
                  {hexLabel}
                  {!isCustomPanel ? " · theme" : ""}
                </span>
                {isCustomPanel ? (
                  <button
                    type="button"
                    className="shrink-0 text-[11px] font-medium text-teal-800 hover:underline"
                    onClick={() => {
                      onDocPatch({ coverPanelColor: null });
                      onRevealBlock?.();
                    }}
                  >
                    Reset
                  </button>
                ) : (
                  <span
                    className="size-3 shrink-0 rounded-full ring-1 ring-black/10"
                    style={{ background: themeDefaultPanel }}
                    title="Theme default"
                  />
                )}
              </div>
            </IntroLabeledRow>
            <IntroLabeledRow label="Opacity">
              <div className="flex items-center gap-2">
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={panelOpacity}
                  aria-label="Title panel opacity"
                  onChange={(e) => {
                    onDocPatch({ coverPanelOpacity: Number(e.target.value) });
                    onRevealBlock?.();
                  }}
                  className="sm-range-thin min-w-0 flex-1 cursor-pointer"
                />
                <span className="w-9 shrink-0 text-right text-[12px] text-zinc-600">
                  {panelOpacity}%
                </span>
              </div>
            </IntroLabeledRow>
          </div>
        </>
      ) : null}

      {isImmersiveKind ? (
        <ImmersiveSetupPanel
          block={block}
          onPatch={onPatch}
          onOpenPicker={onOpenPicker}
          activeSlideId={activeSlideId}
          onSelectSlide={onSelectSlide}
          onStartMapAdjust={onStartMapAdjust}
          embedMaps={embedMaps}
        />
      ) : null}

      {block.kind === "swipe" ? (
        <SwipeSetupPanel
          block={block}
          onPatch={onPatch}
          onOpenPicker={onOpenPicker}
          onStartMapAdjust={(side) => onStartMapAdjust?.(side)}
          embedMaps={embedMaps}
        />
      ) : null}

      {!isImmersiveKind &&
      block.kind !== "introduction" &&
      block.kind !== "separator" &&
      block.kind !== "text" &&
      block.kind !== "credits" &&
      block.kind !== "swipe" &&
      block.kind !== "image" &&
      block.kind !== "map" &&
      block.kind !== "chart" &&
      block.kind !== "table" ? (
        <label className="block space-y-1">
          <span className="text-[10px] text-zinc-500">Title</span>
          <input
            value={block.title}
            onChange={(e) => onPatch({ title: e.target.value })}
            className="w-full rounded border-0 bg-white px-1.5 py-1 text-[10.5px] outline-none ring-1 ring-teal-100"
          />
        </label>
      ) : null}

      {block.kind === "map" ? (
        <MapAssetControls
          block={block}
          onPatch={onPatch}
          onOpenPicker={() => onOpenPicker(["map"])}
          onRevealBlock={onRevealBlock}
          onFitMap={onFitMap}
          canFitMap={Boolean(block.embedRef && boundsFromGeoJson(studyArea))}
          boardMap={boardMap}
          bindLayers={bindLayers}
          mapOverlays={mapOverlays}
          geojsonByLayer={geojsonByLayer}
          useFieldAlias={useFieldAlias}
          onStyleChange={
            boardMapId && onBoardMapStyleChange
              ? (layerId, style) =>
                  onBoardMapStyleChange(boardMapId, layerId, style)
              : undefined
          }
        />
      ) : null}

      {(block.kind === "chart" ||
        block.kind === "table" ||
        block.kind === "image") ? (
        <CaptionControls
          block={block}
          onPatch={onPatch}
          onChangeMedia={
            block.kind === "image" ? onChangeMedia : undefined
          }
          onCropMedia={block.kind === "image" ? onCropMedia : undefined}
        />
      ) : null}

      {block.kind === "separator" ? (
        <div className="space-y-3 rounded-md border border-teal-100 bg-white p-2.5">
          <p className="text-[10px] leading-relaxed text-zinc-500">
            This divider is part of the story and appears in preview and
            published views. Dashed guides between blocks are editor-only.
          </p>
          <label className="flex items-center justify-between gap-3">
            <span className="text-[10px] text-zinc-500">Color</span>
            <input
              type="color"
              value={block.divider?.color || "#d4d4d8"}
              onChange={(e) =>
                onPatch({
                  divider: {
                    color: e.target.value,
                    style: block.divider?.style || "solid",
                    thickness: block.divider?.thickness || 1,
                    width: block.divider?.width || 100,
                  },
                })
              }
              className="h-7 w-10 cursor-pointer rounded border border-zinc-200 bg-white p-0.5"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-[10px] text-zinc-500">Line style</span>
            <select
              value={block.divider?.style || "solid"}
              onChange={(e) =>
                onPatch({
                  divider: {
                    color: block.divider?.color || "#d4d4d8",
                    style: e.target.value as
                      "solid" | "dashed" | "dotted" | "double",
                    thickness: block.divider?.thickness || 1,
                    width: block.divider?.width || 100,
                  },
                })
              }
              className="w-full rounded border-0 bg-white px-1.5 py-1 text-[10.5px] outline-none ring-1 ring-teal-100"
            >
              <option value="solid">Solid</option>
              <option value="dashed">Dashed</option>
              <option value="dotted">Dotted</option>
              <option value="double">Double</option>
            </select>
          </label>
          <label className="block space-y-1">
            <span className="flex justify-between text-[10px] text-zinc-500">
              <span>Thickness</span>
              <span>{block.divider?.thickness || 1}px</span>
            </span>
            <input
              type="range"
              min={1}
              max={6}
              step={1}
              value={block.divider?.thickness || 1}
              onChange={(e) =>
                onPatch({
                  divider: {
                    color: block.divider?.color || "#d4d4d8",
                    style: block.divider?.style || "solid",
                    thickness: Number(e.target.value),
                    width: block.divider?.width || 100,
                  },
                })
              }
              className="w-full accent-teal-700"
            />
          </label>
          <label className="block space-y-1">
            <span className="flex justify-between text-[10px] text-zinc-500">
              <span>Width</span>
              <span>{block.divider?.width || 100}%</span>
            </span>
            <input
              type="range"
              min={20}
              max={100}
              step={5}
              value={block.divider?.width || 100}
              onChange={(e) =>
                onPatch({
                  divider: {
                    color: block.divider?.color || "#d4d4d8",
                    style: block.divider?.style || "solid",
                    thickness: block.divider?.thickness || 1,
                    width: Number(e.target.value),
                  },
                })
              }
              className="w-full accent-teal-700"
            />
          </label>
        </div>
      ) : null}

      {block.kind === "video" ||
      block.kind === "audio" ||
      block.kind === "embed" ? (
        <label className="block space-y-1">
          <span className="text-[10px] text-zinc-500">Media URL</span>
          <input
            value={block.media?.url || ""}
            onChange={(e) =>
              onPatch({
                media: { ...(block.media || {}), url: e.target.value },
              })
            }
            className="w-full rounded border-0 bg-white px-1.5 py-1 text-[10.5px] outline-none ring-1 ring-teal-100"
            placeholder="https://"
          />
        </label>
      ) : null}

      {needsAsset ? (
        <div className="space-y-1.5">
          <button
            type="button"
            className="w-full rounded-md border border-dashed border-teal-300 bg-white py-1.5 text-[10.5px] text-teal-900 hover:bg-teal-50"
            onClick={() => onOpenPicker(assetKinds)}
          >
            {block.embedRef
              ? `Asset: ${block.embedRef.title || block.embedRef.blockId.slice(0, 8)}`
              : "Search from Exports"}
          </button>
        </div>
      ) : null}

    </div>
  );
}
