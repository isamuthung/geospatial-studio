"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { createPortal, flushSync } from "react-dom";
import { X } from "lucide-react";

import {
  activeDesignBlocks,
  activeDesignSlide,
  applySlideChrome,
  createEmptyDesignDocument,
  createTextBlock,
  createEditorPageEmbed,
  docsChromeAsTextBlock,
  patchDocsChromeStyle,
  patchActiveBlocks,
  patchMapEmbedBackground,
  patchImageEmbedBackground,
  syncBackgroundMapFrames,
  PLACE_DEFAULTS,
  DESIGN_PAGE_PRESETS,
  nearestDesignZoom,
  stepDesignZoom,
  clampZoom,
  fitDesignZoom,
  DESIGN_FIT_MARGIN_PX,
  DESIGN_PRESENTATION_FIT_MARGIN_X_PX,
  DESIGN_PRESENTATION_FIT_MARGIN_Y_PX,
  EXPORT_SCALE,
  designFormatLabel,
  resolveDesignAssetSource,
  automationProductLabel,
  reorderDesignBlock,
  newDesignId,
  createAssetEmbedBlock,
  type DesignBlock,
  type DesignDocument,
  type DesignEditorAsset,
  type DesignExportResolution,
  type DesignFormat,
  type DesignPageSizeId,
  type DesignShapeBlock,
  type DesignSlideChromePatch,
  type DesignFontId,
  type DesignTextSpan,
  type DesignViewState,
} from "@/lib/design-document";
import { clampFrameToInset } from "@/lib/design-snap";
import { expandLegendToIndividualLayers } from "@/lib/design-legend-layout";
import { createDesignHistory } from "@/lib/design-history";
import {
  applyHistoryRestore,
  historyDocument,
} from "@/lib/design-history-payload";
import { prefetchDesignRevisions } from "@/lib/design-revisions";
import { DesignHistoryPanel } from "@/components/workspace/design/DesignHistoryPanel";
import type { DynamicTextContext } from "@/lib/design-variables";
import { cameraFromStudyArea } from "@/lib/design-map-camera";
import { waitForExportReady } from "@/lib/design-export-ready";
import {
  exportDesignCanvas,
  exportFileBase,
  rasterizeElement,
  resolveDesignExportNode,
  resolveDesignExportNodes,
  type DesignExportSource,
} from "@/lib/design-exporters";
import type { ExportFormat } from "@/lib/design-exporters";
import { registerServerExportArtifact } from "@/lib/export-library";
import { defaultTextStyle } from "@/lib/design-style";
import type {
  MapBlock,
  PlaceholderBlock,
  SavedMapView,
  MapCamera,
} from "@/lib/workspace-board";
import {
  defaultCitationsViewFolderId,
  type CitationsFolderViewId,
  type LibraryFolder,
} from "@/lib/library-folders";
import type { MapOverlay } from "@/components/workspace/WorkspaceMapView";
import {
  matchKeybind,
} from "@/lib/workspace-keybinds";

import {
  buildPlacedBlock,
  DesignFreeformCanvas,
  placeDefaultKey,
  type PlaceKind,
} from "@/components/workspace/design/DesignFreeformCanvas";
import { DesignRibbon } from "@/components/workspace/design/DesignRibbon";
import { StyleToolbar } from "@/components/workspace/design/StyleToolbar";
import { MapEmbedChromeBar } from "@/components/workspace/design/MapEmbedChromeBar";
import {
  DESIGN_INSPECTOR_CITATIONS_DOCK_W,
  DESIGN_INSPECTOR_DOCK_W,
  type DesignInspectorMode,
} from "@/components/workspace/design/DesignInspectorShell";
import { MapChromeInspector } from "@/components/workspace/design/MapChromeInspector";
import { ChartEmbedInspector } from "@/components/workspace/design/ChartEmbedInspector";
import { TableEmbedInspector } from "@/components/workspace/design/TableEmbedInspector";
import { FigureEmbedInspector } from "@/components/workspace/design/FigureEmbedInspector";
import { ImageEmbedInspector } from "@/components/workspace/design/ImageEmbedInspector";
import { DocsEmbedOptionsPane } from "@/components/workspace/design/DocsEmbedOptionsPane";
import { DocsCitationsPane } from "@/components/workspace/design/DocsCitationsPane";
import type { CitationsPaneSection } from "@/components/workspace/design/DocsCitationsPane";
import { SlideDesignPane } from "@/components/workspace/design/SlideDesignPane";
import { EditorShapeInspector } from "@/components/workspace/design/EditorShapeInspector";
import { UploadDialog } from "@/components/workspace/UploadDialog";
import { isFigureEmbed, isImageEmbed } from "@/lib/design-figure";
import { DesignDocsEditor } from "@/components/workspace/design/DesignDocsEditor";
import { DesignPresentation } from "@/components/workspace/design/DesignPresentation";
import { DesignStorymapEditor } from "@/components/workspace/design/DesignStorymapEditor";
import { StorymapCanvas } from "@/components/workspace/design/storymap/StorymapCanvas";
import {
  applyCitationStyleToStorymap,
} from "@/lib/storymap-document";
import {
  SharedExportsSearchPane,
  type SharedExportPick,
} from "@/components/workspace/design/SharedExportsSearchPane";
import { saveProjectUpload } from "@/lib/project-uploads";
import { WorkflowVariableBindDialog } from "@/components/workspace/workflow/WorkflowVariableBindDialog";
import {
  bindWorkflowVariableSpan,
  normalizeWorkflowContent,
  rematchWorkflowSpans,
  selectionOffsetsInHost,
  suggestVariableKey,
} from "@/lib/design-variables";
import {
  adoptCaretFont,
  applyFaceToggle,
  docsFaceIsOn,
  applyStyleRunPatch,
  isStyleRunPatch,
  rangeFaceIsOn,
  splitTextStylePatch,
  textBlockRangesInSelection,
  type DocsTextFace,
  type DocsTextSelection,
} from "@/lib/design-text-runs";
import { STATIC_TEMPLATE_PLATFORM_NOTE } from "@/lib/design-deliverables";
import {
  SI_OPEN_CITATIONS_EVENT,
  defaultCitationStyleForFormat,
  formatInTextCitation,
  formatMediaInsert,
  formatQuoteInsert,
  citationHasMedia,
} from "@/lib/design-citations";
import type {
  CitationStyleId,
  CitationUseMode,
  DesignCitation,
} from "@/lib/design-document";

/** Text block ids covered by the live DOM selection (multi-paragraph). */
function docsTextBlockIdsInDomSelection(): string[] {
  if (typeof document === "undefined") return [];
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return [];
  const root = document.querySelector("[data-docs-editor]");
  if (!root) return [];
  const ids: string[] = [];
  root.querySelectorAll<HTMLElement>("[data-docs-text][data-block-id]").forEach(
    (el) => {
      const id = el.getAttribute("data-block-id");
      if (!id) return;
      try {
        if (sel.containsNode(el, true)) ids.push(id);
      } catch {
        /* cross-document / detached */
      }
    },
  );
  return ids;
}

/** Bold / italic / underline patches toggle; other typography is absolute. */
function docsFacePatch(run: {
  fontWeight?: number;
  fontStyle?: string;
  underline?: boolean;
}): DocsTextFace | null {
  const keys = (Object.keys(run) as (keyof typeof run)[]).filter(
    (key) => run[key] !== undefined,
  );
  if (keys.length !== 1) return null;
  if (keys[0] === "fontWeight") return "bold";
  if (keys[0] === "fontStyle") return "italic";
  if (keys[0] === "underline") return "underline";
  return null;
}

const DESIGN_HISTORY_FORMATS = new Set([
  "docs",
  "frame",
  "presentation",
  "storymap",
]);

function designContentFingerprint(doc: DesignDocument): string {
  return JSON.stringify(historyDocument(doc as unknown as Record<string, unknown>));
}

type Props = {
  document: DesignDocument;
  projectName: string;
  dynamicCtx: DynamicTextContext;
  embedMaps: MapBlock[];
  /** Contents-visible maps for Search / Select Map (defaults to embedMaps). */
  pickerMaps?: MapBlock[];
  embedAssets: PlaceholderBlock[];
  /** Live map overlays so Design map embeds match the Map view (styles + data). */
  mapOverlays?: MapOverlay[];
  /** Mirror live map UI basemap options into Design embeds. */
  showMapLabels?: boolean;
  hideOutsideStudyArea?: boolean;
  /** Discrete Design zoom steps (Behavior setting). Default true. */
  designZoomStepped?: boolean;
  /** Show Docs corner word count (Project Settings). Default true. */
  docsShowWordCount?: boolean;
  /** Browser spell check on Design prose (Project Settings). Default true. */
  spellCheckEnabled?: boolean;
  /** Project setting — show Workflow/Script tip banners. Default false. */
  showAutomationHints?: boolean;
  onChange: (doc: DesignDocument) => void;
  onToast: (msg: string) => void;
  measurementSystem?: "metric" | "imperial";
  studyArea?: Record<string, unknown> | null;
  savedMapViews?: SavedMapView[];
  mapCamera?: MapCamera;
  /** Bound workflow id when this Design is a Workflow Template. */
  workflowBoundId?: string | null;
  onCreateWorkflow?: () => void;
  onOpenWorkflow?: () => void;
  /** Drawn (non-county) study areas do not support Workflow. */
  workflowsUnavailable?: boolean;
  workflowsUnavailableReason?: string;
  onSaveStaticTemplate?: (meta: {
    name: string;
    description: string;
  }) => void;
  onBindWorkflowVariable?: (payload: {
    label: string;
    key: string;
    source: "manual" | "metadata" | "derived";
    metadataField?: string;
    derivedConfig?: {
      projectLayerId?: string;
      field?: string;
      nameField?: string;
      aggregation:
        | "highest-name"
        | "lowest-name"
        | "max"
        | "min"
        | "sum"
        | "count";
    };
    required?: boolean;
    prefillStudyArea?: boolean;
    selectionText: string;
    blockId: string;
  }) => void;
  bindLayers?: {
    id: string;
    title: string;
    fields: string[];
    fieldAliases?: Record<string, string> | null;
  }[];
  useFieldAlias?: boolean;
  /** Project id for image upload binding. */
  projectId?: string;
  /** Group project — Design History clock + periodic checkpoints. */
  collaborative?: boolean;
  /** Search From Exports: scope library to this Group. */
  canRestoreHistory?: boolean;
  /** Clipped layer geojson for derived figures. */
  geojsonByLayer?: Record<
    string,
    import("@/lib/layer-filter").FeatureCollection | undefined
  >;
  /** Sheet column order for Storymap CSV File chips. */
  csvColumnsByLayer?: Record<string, string[]>;
  /** Open the ribbon Upload dialog from Image inspector. */
  onOpenUpload?: () => void;
  /** Open a project upload in its own workspace tab. */
  onOpenUploadTab?: (entry: {
    id: string;
    kind: "pdf" | "csv" | "image";
    filename: string;
  }) => void;
  /** Flush debounced workspace PUT immediately (Storymap preview/publish). */
  onFlushSave?: () => Promise<boolean>;
  onToggleBoardAssetShare?: (opts: {
    kind: "map" | "chart" | "table";
    blockId: string;
    shared: boolean;
  }) => void;
  /** Persist Figure settings back to the board `FigureBlock` when linked. */
  onPatchBoardFigure?: (
    figureBlockId: string,
    patch: {
      figureDerive?: import("@/lib/design-figure").FigureDerive;
      label?: string;
      title?: string;
    },
  ) => void;
  onBoardMapStyleChange?: (
    mapBlockId: string,
    projectLayerId: string,
    style: import("@/lib/symbology-schema").LayerStyleSpec,
  ) => void;
  workflowRunning?: boolean;
  exportModeForced?: boolean;
  /** Precomputed chart/table rows during workflow preview (keyed by board block id). */
  previewAssetRows?: Record<string, Record<string, unknown>[]>;
  workflowCaptureKey?: string | null;
  /** Fit map embed to study boundary when switching workflow preview rows. */
  workflowMapAutoFit?: boolean;
  /** This Design tab id (Editor Save / Open Editor linkage). */
  tabId?: string;
  /** Tab title used when saving an Editor asset. */
  tabTitle?: string;
  /**
   * Storymap title → tab title (one-way). Tab renames do not write back into
   * the storymap document.
   */
  onSyncTabTitle?: (title: string) => void;
  /** Project Editor library (Docs Insert → Editor). */
  editorLibrary?: import("@/lib/design-document").DesignEditorAsset[];
  onEditorLibraryChange?: (
    next: import("@/lib/design-document").DesignEditorAsset[],
  ) => void;
  /** Docs → Open Editor (shell creates an Editor tab). */
  onOpenEditor?: () => void;
  /** Design → Source AI research tab. */
  onOpenDocsAi?: () => void;
  /** Design → Sources library focused on this tab’s folder. */
  onOpenDesignFolder?: () => void;
  /** Open the standalone Citations workspace tab (from Citations pane icon). */
  onOpenCitationsTab?: () => void;
  /** Reopen PDF / Source AI Bundle / URL for a citation. */
  onOpenCitationSource?: (citation: DesignCitation) => void;
  /** Project-shared citation library (SSOT). */
  citationsLibrary?: DesignCitation[];
  onChangeCitationsLibrary?: (next: DesignCitation[]) => void;
  /** Shared Sources + Citations folders (Design-tab folders, Research AI, …). */
  libraryFolders?: LibraryFolder[];
  /** Home → Exports Presentations: start slideshow once this tab mounts. */
  initialPresent?: boolean;
  /** Home Preview: view-only canvas (no ribbon / inspectors). */
  previewOnly?: boolean;
  /** Close the Home overlay when slideshow Esc fires. */
  onPreviewExit?: () => void;
  /** Home Download / `?export=` — run a file export after mount. */
  initialExport?: "pdf" | "png" | "jpeg" | null;
  /** Increment `id` to run another file export from Home Preview. */
  exportRequest?: { id: number; format: "pdf" | "png" | "jpeg" } | null;
  /** Increment to start Present from Home Preview chrome. */
  presentRequest?: number;
};

/** Frame / Docs / Presentation selection while switching Map / Sheets / Research. */
type DesignTabViewState = {
  selectedIds: string[];
  mapAdjustId: string | null;
};
const designTabViewById = new Map<string, DesignTabViewState>();

export function DesignWorkspaceTab(props: Props) {
  const {
    document: doc,
    dynamicCtx,
    embedMaps,
    pickerMaps,
    embedAssets,
    mapOverlays = [],
    showMapLabels = true,
    hideOutsideStudyArea = false,
    designZoomStepped = true,
    docsShowWordCount = true,
    spellCheckEnabled = true,
    showAutomationHints = false,
    onChange,
    onToast,
    measurementSystem = "imperial",
    studyArea = null,
    savedMapViews = [],
    mapCamera = null,
    workflowBoundId = null,
    onCreateWorkflow,
    onOpenWorkflow,
    workflowsUnavailable = false,
    workflowsUnavailableReason = "Drawn Study Area doesn't support Workflow.",
    onSaveStaticTemplate,
    onBindWorkflowVariable,
    bindLayers = [],
    useFieldAlias = true,
    projectId,
    collaborative = false,
    canRestoreHistory = false,
    geojsonByLayer = {},
    csvColumnsByLayer = {},
    onOpenUpload,
    onOpenUploadTab,
    onFlushSave,
    onToggleBoardAssetShare,
    onPatchBoardFigure,
    onBoardMapStyleChange,
    workflowRunning = false,
    exportModeForced = false,
    previewAssetRows = {},
    workflowCaptureKey = null,
    workflowMapAutoFit = false,
    tabId,
    tabTitle,
    onSyncTabTitle,
    editorLibrary = [],
    onEditorLibraryChange,
    onOpenEditor,
    onOpenDocsAi,
    onOpenDesignFolder,
    onOpenCitationsTab,
    onOpenCitationSource,
    citationsLibrary,
    onChangeCitationsLibrary,
    libraryFolders = [],
    initialPresent = false,
    previewOnly = false,
    onPreviewExit,
    initialExport = null,
    exportRequest = null,
    presentRequest = 0,
  } = props;

  function defaultMapCamera(frameSize?: { width: number; height: number }) {
    return (
      cameraFromStudyArea(studyArea, frameSize) ||
      mapCamera ||
      null
    );
  }

  const historyRef = useRef(createDesignHistory(doc));
  const [docsHistoryEpoch, setDocsHistoryEpoch] = useState(0);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyPreview, setHistoryPreview] = useState<DesignDocument | null>(
    null,
  );
  const lastLocalDocRef = useRef(designContentFingerprint(doc));
  const onHistoryPreview = useCallback(
    (next: Record<string, unknown> | null) => {
      setHistoryPreview(next ? (next as DesignDocument) : null);
      setDocsHistoryEpoch((n) => n + 1);
    },
    [],
  );
  const [placeKind, setPlaceKind] = useState<PlaceKind | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>(() => {
    if (!tabId) return [];
    const saved = designTabViewById.get(tabId)?.selectedIds || [];
    const live = new Set(activeDesignBlocks(doc).map((b) => b.id));
    return saved.filter((id) => live.has(id));
  });
  const [mapAdjustId, setMapAdjustId] = useState<string | null>(() => {
    if (!tabId) return null;
    const saved = designTabViewById.get(tabId);
    const id = saved?.mapAdjustId;
    if (!id) return null;
    return saved?.selectedIds.includes(id) ? id : null;
  });
  const [inspectorMode, setInspectorMode] =
    useState<DesignInspectorMode>("docked");
  /** Figure / Image inspector only after double-click (click alone selects + drags). */
  const [editingAssetId, setEditingAssetId] = useState<string | null>(null);
  const [docsEmbedOptions, setDocsEmbedOptions] = useState<{
    id: string;
    section?: "size" | "caption" | "adjust";
  } | null>(null);
  const [citationsOpen, setCitationsOpen] = useState(false);
  const [slideDesignOpen, setSlideDesignOpen] = useState(false);
  const [presenting, setPresenting] = useState(false);
  const zoomBeforePresentRef = useRef<number | null>(null);
  const [docsEditingChrome, setDocsEditingChrome] = useState<
    "header" | "footer" | null
  >(null);
  const [wordCountOpen, setWordCountOpen] = useState(false);
  const [bindOpen, setBindOpen] = useState(false);
  const [bindPreview, setBindPreview] = useState("");
  const [bindKey, setBindKey] = useState("value");
  /** Docs: block resolved from caret/highlight (selection may clear on ribbon click). */
  const [bindBlockId, setBindBlockId] = useState<string | null>(null);
  /** Exact highlight offsets in the target text block content. */
  const [bindRange, setBindRange] = useState<{ start: number; end: number } | null>(
    null,
  );
  const [saveTplOpen, setSaveTplOpen] = useState(false);
  const [exportsSearchOpen, setExportsSearchOpen] = useState(false);
  const [editorSaving, setEditorSaving] = useState(false);
  const [mediaUploadOpen, setMediaUploadOpen] = useState(false);
  const [tplName, setTplName] = useState("");
  const [tplDesc, setTplDesc] = useState("");
  const [docsVisiblePage, setDocsVisiblePage] = useState(1);
  const pageRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const docsSelectionRef = useRef<{
    selection: DocsTextSelection | null;
    allText: boolean;
    caret: { blockId: string; offset: number } | null;
    typingFont: {
      blockId: string;
      offset?: number;
      fontFamily?: DesignFontId;
      fontSize?: number;
    } | null;
  } | null>(null);
  const [docsShownFontSize, setDocsShownFontSize] = useState<
    number | null | undefined
  >(undefined);
  const onDocsShownFontSize = useCallback((size: number | null) => {
    setDocsShownFontSize((cur) => (cur === size ? cur : size));
  }, []);
  const docsInsertRef = useRef<{
    insertEmbed: (block: DesignBlock) => void;
    openLinkEditor: () => void;
    insertTextAtCaret: (text: string) => void;
    insertCitationUse: (
      citation: DesignCitation,
      index1Based: number,
      mode?: import("@/lib/design-document").CitationUseMode,
    ) => void;
    flushTyping: () => void;
  } | null>(null);
  const storymapInsertRef = useRef<{
    insertTextAtCaret: (text: string) => void;
  } | null>(null);
  const docRef = useRef(doc);
  docRef.current = doc;
  useEffect(() => {
    const incoming = designContentFingerprint(doc);
    const id = window.setTimeout(() => {
      if (incoming === lastLocalDocRef.current) return;
      const tip = historyRef.current.current();
      const sameText =
        doc.format === "docs" &&
        tip.format === "docs" &&
        activeDesignBlocks(tip)
          .map((b) => (b.type === "text" ? b.content || "" : ""))
          .join("\n") ===
          activeDesignBlocks(doc)
            .map((b) => (b.type === "text" ? b.content || "" : ""))
            .join("\n");
      lastLocalDocRef.current = incoming;
      // A save echoing back is already the history tip. Do not wipe Ctrl+Z
      // or repaint an older copy over the page.
      if (sameText) return;
      historyRef.current.reset(doc);
      setDocsHistoryEpoch((n) => n + 1);
    }, 0);
    return () => window.clearTimeout(id);
  }, [doc]);
  useEffect(() => {
    if (!projectId || !tabId) return;
    if (!DESIGN_HISTORY_FORMATS.has(docRef.current.format)) return;
    const prime = window.setTimeout(() => {
      void prefetchDesignRevisions(projectId, tabId);
    }, 0);
    const id = window.setInterval(() => {
      void fetch(
        `/api/projects/${projectId}/tabs/${encodeURIComponent(tabId)}/revisions`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "same-origin",
          body: JSON.stringify({
            document: historyDocument(
              docRef.current as unknown as Record<string, unknown>,
            ),
          }),
        },
      ).catch(() => {});
    }, 45_000);
    return () => {
      window.clearTimeout(prime);
      window.clearInterval(id);
    };
  }, [projectId, tabId, doc.format]);
  const [localExportForced, setLocalExportForced] = useState(false);
  const [exportTileStatus, setExportTileStatus] = useState<string | null>(null);
  const exportForced = exportModeForced || localExportForced;

  async function prepareDesignExport(ctx?: {
    format?: ExportFormat;
    resolution?: DesignExportResolution;
    includeTemplateSlides?: boolean;
  }): Promise<DesignExportSource | null> {
    setSelectedIds([]);
    setMapAdjustId(null);
    flushSync(() => {
      setLocalExportForced(true);
    });
    // Let MapLibre resize after zoom snaps to 100%.
    await new Promise<void>((r) => requestAnimationFrame(() => r()));
    await new Promise<void>((r) => requestAnimationFrame(() => r()));

    // Presentation: only the active slide is mounted — walk slides and rasterize each.
    if (docRef.current.format === "presentation") {
      const allSlides = docRef.current.slides || [];
      // Template Slides are Workflow masters — omit from PDF unless toggled on.
      const slides =
        ctx?.includeTemplateSlides === true
          ? allSlides
          : allSlides.filter((s) => !s.isWorkflowTemplate);
      if (!slides.length) return null;
      const originalSlideId =
        docRef.current.activeSlideId || allSlides[0]?.id || null;
      const resolution = ctx?.resolution || "high";
      const scale = EXPORT_SCALE[resolution];
      const layoutW = Math.max(1, docRef.current.pageWidth);
      const layoutH = Math.max(1, docRef.current.pageHeight);
      const pages: Array<{ jpeg: Blob; widthPx: number; heightPx: number }> =
        [];
      for (const slide of slides) {
        flushSync(() => {
          const next = {
            ...docRef.current,
            activeSlideId: slide.id,
          };
          docRef.current = next;
          onChange(next);
        });
        await new Promise<void>((r) => requestAnimationFrame(() => r()));
        await new Promise<void>((r) => requestAnimationFrame(() => r()));
        const el =
          resolveDesignExportNode(pageRef.current) ||
          resolveDesignExportNode(rootRef.current);
        if (!el) continue;
        try {
          await waitForExportReady(el, 20_000, setExportTileStatus);
        } catch (err) {
          const message = err instanceof Error ? err.message : "";
          if (
            message.startsWith("A map layer") ||
            message.startsWith("A map legend")
          ) {
            onToast(`${message} The export may be missing part of that layer.`);
          }
        }
        const jpeg = await rasterizeElement(el, scale, "image/jpeg", 0.92, {
          width: layoutW,
          height: layoutH,
        });
        pages.push({
          jpeg,
          widthPx: Math.max(1, Math.round(layoutW * scale)),
          heightPx: Math.max(1, Math.round(layoutH * scale)),
        });
      }

      if (originalSlideId) {
        flushSync(() => {
          const next = {
            ...docRef.current,
            activeSlideId: originalSlideId,
          };
          docRef.current = next;
          onChange(next);
        });
      }

      return pages.length ? { pages } : null;
    }

    const nodes =
      resolveDesignExportNodes(pageRef.current).length > 0
        ? resolveDesignExportNodes(pageRef.current)
        : resolveDesignExportNodes(rootRef.current);
    if (!nodes.length) return null;
    // Wait on the scroll root so off-screen Docs pages' maps/charts settle too.
    const waitRoot = pageRef.current || rootRef.current || nodes[0]!;
    try {
      await waitForExportReady(waitRoot, 20_000, setExportTileStatus);
    } catch (err) {
      const message = err instanceof Error ? err.message : "";
      if (
        message.startsWith("A map layer") ||
        message.startsWith("A map legend")
      ) {
        onToast(`${message} The export may be missing part of that layer.`);
      }
    }
    return nodes.length === 1 ? nodes[0]! : nodes;
  }

  function finishDesignExport() {
    setLocalExportForced(false);
  }

  async function runFileExport(format: "pdf" | "png" | "jpeg") {
    try {
      const prepared = await prepareDesignExport({
        format,
        resolution: "high",
      });
      if (!prepared) {
        onToast("Export Failed — page not ready");
        return;
      }
      const exported = await exportDesignCanvas(prepared, {
        filenameBase: exportFileBase(tabTitle, designFormatLabel(doc.format)),
        format,
        resolution: "high",
        pageSize: {
          width: doc.pageWidth,
          height: doc.pageHeight,
        },
      });
      if (projectId) {
        try {
          await registerServerExportArtifact({
            blob: exported.blob,
            filename: exported.filename,
            projectId,
          });
        } catch {
          onToast("Downloaded, but not added to this project's exports");
        }
      }
      onToast(`Exported ${format.toUpperCase()}`);
    } catch {
      onToast("Export Failed");
    } finally {
      finishDesignExport();
    }
  }

  async function saveEditorAsset() {
    if (doc.format !== "editor" || !projectId || editorSaving) return;
    setEditorSaving(true);
    try {
      const source = await prepareDesignExport({
        format: "png",
        resolution: "high",
      });
      let el: HTMLElement | null = null;
      if (source instanceof HTMLElement) el = source;
      else if (Array.isArray(source) && source[0] instanceof HTMLElement) {
        el = source[0];
      }
      if (!el) {
        onToast("Nothing to save");
        return;
      }
      const scale = EXPORT_SCALE.high;
      const blob = await rasterizeElement(el, scale, "image/png", 1, {
        width: doc.pageWidth,
        height: doc.pageHeight,
      });
      const name = (tabTitle || "Canvas").trim() || "Canvas";
      const file = new File([blob], `${name}.png`, { type: "image/png" });
      const upload = await saveProjectUpload({ projectId, file });
      const asset: DesignEditorAsset = {
        id: newDesignId("edasset"),
        name,
        uploadFileId: upload.id,
        pageWidth: doc.pageWidth,
        pageHeight: doc.pageHeight,
        sourceTabId: tabId || null,
        sourceDocsTabId: doc.editorSourceDocsTabId || null,
        createdAt: new Date().toISOString(),
      };
      const nextLib = [
        asset,
        ...editorLibrary.filter((a) => a.id !== doc.editorAssetId),
      ];
      onEditorLibraryChange?.(nextLib);
      updateDoc({
        ...doc,
        editorSavedAt: asset.createdAt,
        editorAssetId: asset.id,
      });
      onToast("Saved — Insert → Canvas in Docs");
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Save failed");
    } finally {
      finishDesignExport();
      setEditorSaving(false);
    }
  }

  function insertEditorAsset(asset: DesignEditorAsset) {
    if (doc.format !== "docs") return;
    const block = createEditorPageEmbed(
      asset,
      doc.pageWidth,
      doc.pageHeight,
    );
    if (docsInsertRef.current?.insertEmbed) {
      docsInsertRef.current.insertEmbed(block);
    } else {
      setBlocks((prev) => {
        const wcIdx = prev.findIndex((b) => b.type === "works-cited");
        if (wcIdx >= 0) {
          const next = [...prev];
          next.splice(wcIdx, 0, block);
          return next;
        }
        return [...prev, block];
      });
    }
    onToast(`Inserted “${asset.name}”`);
  }

  const viewDoc = historyPreview ?? doc;
  const showDesignHistory = Boolean(
    projectId && tabId && DESIGN_HISTORY_FORMATS.has(doc.format) && !previewOnly,
  );
  const historyView = previewOnly || (historyOpen && showDesignHistory);

  function enterHistoryMode() {
    setHistoryOpen(true);
    setHistoryPreview(null);
    setCitationsOpen(false);
    setSlideDesignOpen(false);
    setSelectedIds([]);
    setEditingAssetId(null);
    setDocsEmbedOptions(null);
    setPlaceKind(null);
    setMapAdjustId(null);
    setWordCountOpen(false);
    setExportsSearchOpen(false);
    const cur = docRef.current;
    if (cur.storymapCitationsOpen) {
      updateDoc({ ...cur, storymapCitationsOpen: false });
    }
  }

  function exitHistoryMode() {
    setHistoryOpen(false);
    setHistoryPreview(null);
  }

  function toggleHistoryMode() {
    if (historyOpen) exitHistoryMode();
    else enterHistoryMode();
  }
  const activeBlocks = useMemo(() => activeDesignBlocks(doc), [doc]);
  const viewBlocks = useMemo(
    () => activeDesignBlocks(viewDoc),
    [viewDoc],
  );
  const autoLabels = automationProductLabel(doc.format);
  const selectedBlock =
    selectedIds.length === 1 ? activeBlocks.find((b) => b.id === selectedIds[0]) || null : null;

  const presentationInspectorOpen =
    doc.format === "presentation" &&
    !exportForced &&
    !presenting &&
    !historyView &&
    inspectorMode === "docked" &&
    (citationsOpen ||
      slideDesignOpen ||
      Boolean(editingAssetId) ||
      Boolean(docsEmbedOptions) ||
      selectedBlock?.type === "map-chrome" ||
      selectedBlock?.type === "asset-embed" ||
      selectedBlock?.type === "shape");

  useEffect(() => {
    if (!tabId) return;
    designTabViewById.set(tabId, { selectedIds, mapAdjustId });
  }, [tabId, selectedIds, mapAdjustId]);

  const skipFormatDeselectRef = useRef(true);
  useEffect(() => {
    if (skipFormatDeselectRef.current) {
      skipFormatDeselectRef.current = false;
      return;
    }
    const id = window.setTimeout(() => {
      setSelectedIds([]);
      setPlaceKind(null);
      setMapAdjustId(null);
    }, 0);
    return () => window.clearTimeout(id);
  }, [doc.format]);

  /** Deselecting the map embed exits adjust mode. */
  useEffect(() => {
    if (!mapAdjustId) return;
    if (!selectedIds.includes(mapAdjustId)) {
      const id = window.setTimeout(() => setMapAdjustId(null), 0);
      return () => window.clearTimeout(id);
    }
  }, [selectedIds, mapAdjustId]);

  /** Pinch / Ctrl+wheel zooms the design page — stepped by default (Behavior). */
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    let cooldown = 0;
    const onWheel = (e: WheelEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      // While adjusting a map embed, yield Ctrl/Cmd+wheel to MapLibre.
      if (mapAdjustId) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      const cur = docRef.current;
      if (designZoomStepped) {
        const now = Date.now();
        if (now - cooldown < 90) return;
        cooldown = now;
        const dir: 1 | -1 = e.deltaY > 0 ? -1 : 1;
        const nextZoom = stepDesignZoom(nearestDesignZoom(cur.view.zoom || 1), dir);
        if (Math.abs(nextZoom - (cur.view.zoom || 1)) < 1e-6) return;
        const next = { ...cur, view: { ...cur.view, zoom: nextZoom } };
        docRef.current = next;
        onChange(next);
        return;
      }
      const factor = Math.exp(-e.deltaY * 0.0015);
      const nextZoom = clampZoom((cur.view.zoom || 1) * factor);
      if (Math.abs(nextZoom - (cur.view.zoom || 1)) < 1e-4) return;
      const next = { ...cur, view: { ...cur.view, zoom: nextZoom } };
      docRef.current = next;
      onChange(next);
    };
    root.addEventListener("wheel", onWheel, { passive: false });
    return () => root.removeEventListener("wheel", onWheel);
  }, [onChange, designZoomStepped, mapAdjustId]);

  useEffect(() => {
    function commitLiveDocsTextIntoHistory() {
      if (docRef.current.format !== "docs") return;
      docsInsertRef.current?.flushTyping();
    }

    function applyHistoryDoc(next: DesignDocument) {
      docRef.current = next;
      onChange(next);
      setSelectedIds([]);
      setDocsHistoryEpoch((n) => n + 1);
    }

    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape" && mapAdjustId) {
        e.preventDefault();
        setMapAdjustId(null);
        return;
      }
      if (e.key === "Escape" && placeKind) {
        setPlaceKind(null);
        return;
      }

      const isRedoY =
        (e.ctrlKey || e.metaKey) &&
        !e.altKey &&
        !e.shiftKey &&
        e.key.toLowerCase() === "y";
      if (matchKeybind("redoDesign", e) || isRedoY) {
        e.preventDefault();
        e.stopPropagation();
        commitLiveDocsTextIntoHistory();
        const next = historyRef.current.redo();
        if (next) applyHistoryDoc(next);
        return;
      }
      if (matchKeybind("undoDesign", e)) {
        e.preventDefault();
        e.stopPropagation();
        commitLiveDocsTextIntoHistory();
        const prev = historyRef.current.undo();
        if (prev) applyHistoryDoc(prev);
        return;
      }

      const target = e.target as HTMLElement | null;
      if (
        target?.closest(
          "input, textarea, select, [contenteditable='true'], [data-editable]",
        )
      ) {
        return;
      }
      if ((e.key === "q" || e.key === "Q") && selectedIds.length === 1) {
        const b = activeBlocks.find((x) => x.id === selectedIds[0]);
        if (b?.type === "map-embed") {
          e.preventDefault();
          setMapAdjustId((cur) => (cur === b.id ? null : b.id));
          return;
        }
      }
      if (doc.format === "docs" && matchKeybind("wordCount", e)) {
        e.preventDefault();
        setWordCountOpen(true);
        return;
      }
    }
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [
    placeKind,
    onChange,
    doc.format,
    mapAdjustId,
    selectedIds,
    activeBlocks,
  ]);

  function updateDoc(
    next: DesignDocument,
    opts?: { coalesce?: boolean; coalesceKey?: string },
  ) {
    docRef.current = next;
    lastLocalDocRef.current = designContentFingerprint(next);
    onChange(next);
    historyRef.current.push(next, opts);
  }

  function setBlocks(
    next: DesignBlock[] | ((prev: DesignBlock[]) => DesignBlock[]),
    opts?: { coalesce?: boolean; coalesceKey?: string },
  ) {
    const prev = activeDesignBlocks(docRef.current);
    const resolved = typeof next === "function" ? next(prev) : next;
    updateDoc(patchActiveBlocks(docRef.current, resolved), opts);
  }

  function updateSelectedBlock(patch: Record<string, unknown>) {
    if (selectedIds.length !== 1) return;
    const id = selectedIds[0]!;
    setBlocks((prev) =>
      prev.map((b) => {
        if (b.id !== id) return b;
        // Merge patch onto the live block — never rebuild from role defaults.
        return { ...b, ...patch } as DesignBlock;
      }),
    );
  }

  function onChangeView(patch: Partial<DesignViewState>) {
    const cur = docRef.current;
    const next = { ...cur.view, ...patch };
    if (patch.zoom !== undefined) {
      next.zoom = designZoomStepped
        ? nearestDesignZoom(patch.zoom)
        : clampZoom(patch.zoom);
    }
    updateDoc({ ...cur, view: next });
  }

  function setCitations(next: DesignCitation[]) {
    if (onChangeCitationsLibrary) {
      onChangeCitationsLibrary(next);
      return;
    }
    const cur = docRef.current;
    const keep = new Set(next.map((c) => c.id));
    const worksCitedIds = (cur.worksCitedIds || []).filter((id) =>
      keep.has(id),
    );
    updateDoc({ ...cur, citations: next, worksCitedIds });
  }

  const libraryCitations = citationsLibrary ?? doc.citations ?? [];
  const boundCitationsFolder = libraryFolders.find(
    (f) => f.designTabId === tabId && !f.parentId,
  );
  const citationsViewFolderId =
    doc.format === "storymap" &&
    (doc.citationsViewFolderId == null ||
      doc.citationsViewFolderId === "" ||
      (boundCitationsFolder &&
        doc.citationsViewFolderId === boundCitationsFolder.id))
      ? "all"
      : defaultCitationsViewFolderId(
          libraryFolders,
          tabId,
          doc.citationsViewFolderId,
        );

  function setCitationsViewFolderId(id: CitationsFolderViewId) {
    const cur = docRef.current;
    if (cur.citationsViewFolderId === id) return;
    updateDoc({ ...cur, citationsViewFolderId: id });
  }

  function setCitationStyle(style: CitationStyleId) {
    const cur = docRef.current;
    const lib = citationsLibrary ?? cur.citations ?? [];
    const storymap = applyCitationStyleToStorymap(cur.storymap, style, lib);
    updateDoc({ ...cur, citationStyle: style, storymap: storymap ?? cur.storymap });
  }

  function setCitationsPaneSection(section: CitationsPaneSection) {
    const cur = docRef.current;
    if (cur.citationsPaneSection === section) return;
    updateDoc({ ...cur, citationsPaneSection: section });
  }

  useEffect(() => {
    const ok =
      doc.format === "docs" ||
      doc.format === "frame" ||
      doc.format === "presentation" ||
      doc.format === "storymap";
    if (!ok) return;
    function onOpen(e: Event) {
      const detail = (e as CustomEvent<{ tabId?: string }>).detail;
      if (detail?.tabId && tabId && detail.tabId !== tabId) return;
      setCitationsOpen(true);
    }
    window.addEventListener(SI_OPEN_CITATIONS_EVENT, onOpen);
    return () => {
      window.removeEventListener(SI_OPEN_CITATIONS_EVENT, onOpen);
    };
  }, [doc.format, tabId]);

  function applyExactZoom(zoom: number) {
    const cur = docRef.current;
    updateDoc({
      ...cur,
      view: { ...cur.view, zoom },
    });
  }

  function fitToScreen(opts?: { fullscreen?: boolean }) {
    const cur = docRef.current;
    let viewportW = 0;
    let viewportH = 0;
    if (opts?.fullscreen) {
      viewportW = window.innerWidth;
      viewportH = window.innerHeight;
    } else {
      const el =
        rootRef.current?.querySelector<HTMLElement>("[data-design-viewport]") ||
        rootRef.current?.querySelector<HTMLElement>("[data-design-canvas-host]");
      if (el) {
        // clientWidth includes padding — subtract so docked panes (inspector /
        // workflow pad) leave real margin around the page.
        const cs = getComputedStyle(el);
        const padX =
          (parseFloat(cs.paddingLeft) || 0) +
          (parseFloat(cs.paddingRight) || 0);
        const padY =
          (parseFloat(cs.paddingTop) || 0) +
          (parseFloat(cs.paddingBottom) || 0);
        viewportW = Math.max(0, el.clientWidth - padX);
        viewportH = Math.max(0, el.clientHeight - padY);
      }
    }
    if (viewportW < 32 || viewportH < 32) return;
    const zoom = fitDesignZoom(
      cur.pageWidth,
      cur.pageHeight,
      viewportW,
      viewportH,
      opts?.fullscreen
        ? { margin: 0, mode: "cover" }
        : {
            // Extra breathing room beside filmstrip / inspector when open.
            margin: DESIGN_FIT_MARGIN_PX,
            marginX:
              cur.format === "presentation"
                ? DESIGN_PRESENTATION_FIT_MARGIN_X_PX
                : undefined,
            marginY:
              cur.format === "presentation"
                ? DESIGN_PRESENTATION_FIT_MARGIN_Y_PX
                : undefined,
            mode: "contain",
          },
    );
    applyExactZoom(zoom);
  }

  function enterPresent() {
    if (doc.format !== "presentation") return;
    zoomBeforePresentRef.current = doc.view.zoom;
    setPlaceKind(null);
    setSelectedIds([]);
    setEditingAssetId(null);
    setMapAdjustId(null);
    setSlideDesignOpen(false);
    setPresenting(true);
    // Fit after layout paints fullscreen (no filmstrip / ribbon).
    requestAnimationFrame(() => {
      requestAnimationFrame(() => fitToScreen({ fullscreen: true }));
    });
  }

  const autoPresentRef = useRef(false);
  useEffect(() => {
    if (!initialPresent || autoPresentRef.current) return;
    if (doc.format !== "presentation") return;
    autoPresentRef.current = true;
    const timer = window.setTimeout(() => {
      enterPresent();
      try {
        const url = new URL(window.location.href);
        if (url.searchParams.has("present")) {
          url.searchParams.delete("present");
          window.history.replaceState({}, "", url.toString());
        }
      } catch {
        /* ignore */
      }
    }, 0);
    return () => window.clearTimeout(timer);
    // Home → Exports Presentations deep-link: start slideshow once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialPresent, doc.format]);

  function exitPresent() {
    setPresenting(false);
    const prev = zoomBeforePresentRef.current;
    zoomBeforePresentRef.current = null;
    if (prev != null) {
      requestAnimationFrame(() => applyExactZoom(prev));
    }
    if (previewOnly) onPreviewExit?.();
  }

  const lastPresentRequestRef = useRef(0);
  useEffect(() => {
    if (!presentRequest || presentRequest === lastPresentRequestRef.current) {
      return;
    }
    lastPresentRequestRef.current = presentRequest;
    const timer = window.setTimeout(() => enterPresent(), 0);
    return () => window.clearTimeout(timer);
    // enterPresent reads latest doc / setters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [presentRequest]);

  const autoExportRef = useRef(false);
  useEffect(() => {
    if (!initialExport || autoExportRef.current) return;
    if (doc.format === "storymap") return;
    autoExportRef.current = true;
    const timer = window.setTimeout(() => {
      void runFileExport(initialExport);
      try {
        const url = new URL(window.location.href);
        if (url.searchParams.has("export")) {
          url.searchParams.delete("export");
          window.history.replaceState({}, "", url.toString());
        }
      } catch {
        /* ignore */
      }
    }, 400);
    return () => window.clearTimeout(timer);
    // Home → Download deep-link: export once after the tab paints.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialExport, doc.format]);

  const lastExportRequestRef = useRef(0);
  useEffect(() => {
    if (!exportRequest || exportRequest.id === lastExportRequestRef.current) {
      return;
    }
    lastExportRequestRef.current = exportRequest.id;
    const timer = window.setTimeout(() => {
      void runFileExport(exportRequest.format);
    }, 0);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [exportRequest]);

  useEffect(() => {
    if (!presenting) return;
    function onResize() {
      fitToScreen({ fullscreen: true });
    }
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("resize", onResize);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("resize", onResize);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- present-only resize fit
  }, [presenting]);

  function onChangePageSize(
    pageSizeId: DesignPageSizeId,
    dims?: { width: number; height: number },
  ) {
    if (pageSizeId === "custom") {
      const pageWidth = dims?.width ?? doc.pageWidth;
      const pageHeight = dims?.height ?? doc.pageHeight;
      updateDoc(
        patchActiveBlocks(
          {
            ...doc,
            pageSizeId: "custom",
            pageWidth,
            pageHeight,
          },
          syncBackgroundMapFrames(activeBlocks, pageWidth, pageHeight),
        ),
      );
      return;
    }
    const preset = DESIGN_PAGE_PRESETS.find((p) => p.id === pageSizeId);
    if (!preset) return;
    updateDoc(
      patchActiveBlocks(
        {
          ...doc,
          pageSizeId: preset.id,
          pageWidth: preset.width,
          pageHeight: preset.height,
        },
        syncBackgroundMapFrames(
          activeBlocks,
          preset.width,
          preset.height,
        ),
      ),
    );
  }

  function startPlace(kind: PlaceKind) {
    setSelectedIds([]);
    setMapAdjustId(null);
    // Always clear an in-progress drag-place so chrome/assets can auto-insert.
    setPlaceKind(null);
    if (doc.format === "docs") {
      insertDocsBlock(kind);
      return;
    }
    // Map embeds: draw the frame on the canvas, then adjust the view (like text).
    if (kind.type === "map-embed") {
      setPlaceKind({
        ...kind,
        camera:
          kind.camera ??
          defaultMapCamera({
            width: PLACE_DEFAULTS["map-embed"]!.w,
            height: PLACE_DEFAULTS["map-embed"]!.h,
          }),
      });
      return;
    }
    // Assets / chrome: place immediately — no drag rectangle.
    if (kind.type === "asset-embed" || kind.type === "map-chrome") {
      const key = placeDefaultKey(kind);
      const def = PLACE_DEFAULTS[key] || { w: 240, h: 120 };
      const offset = (activeBlocks.length % 6) * 18;
      const frame = clampFrameToInset(
        {
          x: doc.view.inset + 48 + offset,
          y: doc.view.inset + 48 + offset,
          width: def.w,
          height: def.h,
        },
        doc.pageWidth,
        doc.pageHeight,
        doc.view.inset,
      );
      onPlaceBlock(buildPlacedBlock(kind, frame));
      return;
    }
    setPlaceKind(kind);
  }

  function insertDocsBlock(kind: PlaceKind) {
    const innerW = Math.max(120, doc.pageWidth - doc.view.inset * 2);
    const isEmbedKind =
      kind.type === "map-embed" ||
      kind.type === "asset-embed" ||
      kind.type === "map-chrome";
    // Docs embed `frame.x` is offset from the text column (0 = left, not centered).
    const embedW = isEmbedKind ? Math.round(innerW * 0.92) : innerW;
    const frame = { x: 0, y: 0, width: embedW, height: 80 };
    const placeKindResolved =
      kind.type === "map-embed"
        ? {
            ...kind,
            camera:
              kind.camera ??
              defaultMapCamera({ width: frame.width, height: 220 }),
          }
        : kind;
    let block = buildPlacedBlock(
      placeKindResolved,
      kind.type === "map-embed"
        ? { ...frame, height: 220 }
        : kind.type === "asset-embed" &&
            (kind.kind === "stats" || kind.kind === "variable")
          ? { ...frame, width: Math.min(280, embedW), height: 100 }
          : kind.type === "asset-embed" && kind.kind === "snapshot"
            ? { ...frame, height: 180 }
            : kind.type === "asset-embed"
              ? { ...frame, height: 200 }
              : kind.type === "map-chrome"
                ? { ...frame, width: Math.min(200, embedW), height: 120 }
                : frame,
    );
    if (isEmbedKind) {
      block = { ...block, textWrap: "break" } as typeof block;
      if (block.frame) {
        block = {
          ...block,
          frame: {
            ...block.frame,
            x: 0,
            width: Math.max(160, Math.round(embedW)),
          },
        } as typeof block;
      }
    }
    if (
      block.type === "asset-embed" &&
      isFigureEmbed(block) &&
      block.figureMode === "derived" &&
      !(block.figureDerive?.projectLayerId || "").trim() &&
      bindLayers[0]?.id
    ) {
      block = {
        ...block,
        figureDerive: {
          ...(block.figureDerive || {
            kind: "aggregate",
            aggregation: "count",
            valueField: "",
            displayField: null,
            which: "max",
          }),
          projectLayerId: bindLayers[0].id,
        },
      };
    }
    if (block.type === "text") {
      const style = defaultTextStyle("docs", block.role);
      block = {
        ...block,
        content: "",
        fontFamily: style.fontFamily,
        fontSize: style.fontSize,
        lineHeight: style.lineHeight,
        fontWeight: style.fontWeight,
      };
    }
    if (isEmbedKind && docsInsertRef.current?.insertEmbed) {
      docsInsertRef.current.insertEmbed(block);
      setSelectedIds([block.id]);
      if (
        block.type === "asset-embed" &&
        (isFigureEmbed(block) || isImageEmbed(block))
      ) {
        setEditingAssetId(block.id);
      }
      onToast("Element Inserted");
      return;
    }
    const blocks = doc.blocks;
    const idx =
      selectedIds.length === 1
        ? blocks.findIndex((b) => b.id === selectedIds[0])
        : blocks.length - 1;
    const insertAt = idx >= 0 ? idx + 1 : blocks.length;
    const next = [...blocks.slice(0, insertAt), block, ...blocks.slice(insertAt)];
    updateDoc({ ...doc, blocks: next });
    setSelectedIds([block.id]);
    if (
      block.type === "asset-embed" &&
      (isFigureEmbed(block) || isImageEmbed(block))
    ) {
      setEditingAssetId(block.id);
    }
    onToast("Element Inserted");
  }

  function onPlaceBlock(block: DesignBlock) {
    let placed = block;
    if (placed.type === "map-embed" && !placed.camera) {
      placed = {
        ...placed,
        camera: defaultMapCamera({
          width: placed.frame.width,
          height: placed.frame.height,
        }),
      };
    }
    if (
      placed.type === "asset-embed" &&
      isFigureEmbed(placed) &&
      placed.figureMode === "derived" &&
      !(placed.figureDerive?.projectLayerId || "").trim() &&
      bindLayers[0]?.id
    ) {
      placed = {
        ...placed,
        figureDerive: {
          ...(placed.figureDerive || {
            kind: "aggregate",
            aggregation: "count",
            valueField: "",
            displayField: null,
            which: "max",
          }),
          projectLayerId: bindLayers[0].id,
        },
      };
    }
    setBlocks([...activeBlocks, placed]);
    setSelectedIds([placed.id]);
    setPlaceKind(null);
    if (placed.type === "map-embed") {
      setMapAdjustId(placed.id);
      onToast("Map Placed — Press Q to Adjust Map");
      return;
    }
    if (
      placed.type === "asset-embed" &&
      (isFigureEmbed(placed) || isImageEmbed(placed))
    ) {
      setEditingAssetId(placed.id);
    }
    onToast("Element Placed");
  }

  function insertDynamicToken(key: string) {
    if (selectedBlock?.type === "text") {
      const spans: DesignTextSpan[] = [
        ...(selectedBlock.spans || []).filter((s) => s.key !== key),
        { start: 0, end: 0, kind: "dynamic", key },
      ];
      updateSelectedBlock({
        content: selectedBlock.content ? `${selectedBlock.content} {{${key}}}` : `{{${key}}}`,
        spans,
      });
    } else {
      const block = createTextBlock({
        role: "paragraph",
        content: `{{${key}}}`,
        spans: [{ start: 0, end: 0, kind: "dynamic", key }],
      });
      setBlocks([...activeBlocks, block]);
      setSelectedIds([block.id]);
    }
    onToast("Dynamic Text Inserted");
  }

  function markWorkflowVariable() {
    if (!workflowBoundId && !doc.workflowTemplate?.workflowId) {
      onToast("Create A Workflow First");
      return;
    }
    // Capture selection before chrome focus can clear it.
    const sel = window.getSelection();
    const selText = sel?.toString()?.trim() || "";
    let textBlock =
      selectedBlock?.type === "text" ? selectedBlock : null;
    let host: HTMLElement | null = null;
    if (sel?.anchorNode) {
      const node =
        sel.anchorNode instanceof Element
          ? sel.anchorNode
          : sel.anchorNode.parentElement;
      host =
        (node?.closest?.("[data-docs-text][data-block-id]") as HTMLElement | null) ||
        (node?.closest?.("[data-editable]") as HTMLElement | null) ||
        null;
      const id =
        host?.getAttribute("data-block-id") ||
        host?.closest?.("[data-block-id]")?.getAttribute("data-block-id") ||
        null;
      if (id) {
        const found = activeBlocks.find((b) => b.id === id);
        if (found?.type === "text") textBlock = found;
      }
    }
    if (!textBlock) {
      onToast(
        doc.format === "docs"
          ? "Highlight Text In The Document First"
          : "Select A Text Block First",
      );
      return;
    }
    if (!selectedIds.includes(textBlock.id)) {
      setSelectedIds([textBlock.id]);
    }

    const migrated = normalizeWorkflowContent(
      textBlock.content,
      textBlock.spans,
    );
    let range: { start: number; end: number } | null = null;
    if (host) {
      const offs = selectionOffsetsInHost(host, sel);
      if (
        offs &&
        offs.start >= 0 &&
        offs.end <= migrated.content.length &&
        migrated.content.slice(offs.start, offs.end) === offs.text
      ) {
        range = { start: offs.start, end: offs.end };
      }
    }
    // Fallback: locate the highlighted string in content (first match only if unique).
    if (!range && selText) {
      const first = migrated.content.indexOf(selText);
      const last = migrated.content.lastIndexOf(selText);
      if (first >= 0 && first === last) {
        range = { start: first, end: first + selText.length };
      }
    }

    const preview =
      (range
        ? migrated.content.slice(range.start, range.end)
        : selText) ||
      migrated.content.trim().slice(0, 80) ||
      "value";

    if (!range && !selText) {
      onToast(
        doc.format === "docs"
          ? `Highlight The Exact Text To Bind As A ${autoLabels.variable}`
          : "Highlight Text In The Text Block First",
      );
      return;
    }
    if (!range && selText) {
      onToast(
        "Could Not Pinpoint That Highlight — try a more unique phrase",
      );
      return;
    }

    setBindBlockId(textBlock.id);
    setBindRange(range);
    setBindPreview(preview);
    setBindKey(suggestVariableKey(preview));
    setBindOpen(true);
  }

  function createWorkflowTemplateLeadIn() {
    if (doc.format === "docs" || doc.format === "storymap") {
      onToast(
        "Docs And Storymaps Do Not Support Workflow — Use Frame Or Presentation",
      );
      return;
    }
    if (workflowsUnavailable) {
      onToast(workflowsUnavailableReason);
      return;
    }
    if (onCreateWorkflow) {
      onCreateWorkflow();
      return;
    }
    updateDoc({ ...doc, workflowTemplatePending: true });
    onToast("Workflow Scope Coming Next");
  }

  function insertFromSharedExport(pick: SharedExportPick) {
    if (pick.kind === "map") {
      insertDocsBlock({
        type: "map-embed",
        mapBlockId: pick.blockId,
        sourceProjectId: pick.projectId,
        embedSnapshot: pick.snapshot,
      });
      return;
    }
    insertDocsBlock({
      type: "asset-embed",
      kind: pick.kind,
      sourceBlockId: pick.blockId,
      title: pick.title,
      sourceProjectId: pick.projectId,
      embedSnapshot: pick.snapshot,
    });
  }

  function saveTemplate() {
    setTplName(doc.templateMeta?.name || `${props.projectName} Template`);
    setTplDesc(doc.templateMeta?.description || "");
    setSaveTplOpen(true);
  }

  function changeFormat(format: DesignFormat) {
    if (format === doc.format) return;
    if (!window.confirm("Change Design Type? Current Content Will Be Reset.")) return;
    updateDoc(createEmptyDesignDocument(format, undefined, undefined, {
      projectName: props.projectName,
    }));
    setSelectedIds([]);
    setPlaceKind(null);
  }

  if (doc.format === "storymap" && doc.storymap) {
    if (previewOnly) {
      const storymapDoc = doc.storymap;
      return (
        <div className="h-full min-h-0 overflow-y-auto bg-[#eceef1]">
          <StorymapCanvas
            doc={storymapDoc}
            editing={false}
            ctx={{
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
              preferCarto: true,
            }}
          />
        </div>
      );
    }
    const storymapDoc = (historyPreview ?? doc).storymap || doc.storymap;
    return (
      <div className="relative flex h-full min-h-0 min-w-0">
        <div className="min-h-0 min-w-0 flex-1">
        <DesignStorymapEditor
          tabId={tabId}
          storymap={storymapDoc}
          onChange={(sm) => {
            if (historyView) return;
            const cur = docRef.current;
            const prevSm = cur.storymap;
            const prevLen =
              (prevSm?.title || "").length +
              (prevSm?.blocks || []).reduce(
                (n, b) => n + (b.title || "").length + (b.body || "").length,
                0,
              );
            const nextLen =
              (sm.title || "").length +
              (sm.blocks || []).reduce(
                (n, b) => n + (b.title || "").length + (b.body || "").length,
                0,
              );
            const prevTitle = prevSm?.title?.trim() || "";
            const nextTitle = sm.title.trim();
            updateDoc(
              { ...cur, storymap: sm },
              {
                coalesce: true,
                coalesceKey: nextLen < prevLen ? "delete" : "insert",
              },
            );
            if (
              onSyncTabTitle &&
              nextTitle &&
              nextTitle !== prevTitle
            ) {
              onSyncTabTitle(nextTitle);
            }
          }}
          dynamicCtx={dynamicCtx}
          onToast={onToast}
          onSaveTemplate={saveTemplate}
          onOpenDesignFolder={onOpenDesignFolder}
          onOpenHistory={
            showDesignHistory ? toggleHistoryMode : undefined
          }
          historyOpen={historyOpen}
          citations={libraryCitations}
          citationStyle={doc.citationStyle || defaultCitationStyleForFormat(doc.format)}
          onChangeCitations={setCitations}
          onChangeCitationStyle={setCitationStyle}
          citationsPaneSection={doc.citationsPaneSection || "library"}
          onCitationsPaneSectionChange={setCitationsPaneSection}
          libraryFolders={libraryFolders}
          citationsViewFolderId={citationsViewFolderId}
          onCitationsViewFolderIdChange={setCitationsViewFolderId}
          onOpenCitationsTab={onOpenCitationsTab}
          citationsOpen={Boolean(doc.storymapCitationsOpen)}
          onCitationsOpenChange={(open) => {
            const cur = docRef.current;
            if (Boolean(cur.storymapCitationsOpen) === open) return;
            updateDoc({ ...cur, storymapCitationsOpen: open });
          }}
          highlightCitations={Boolean(doc.storymapHighlightCitations)}
          onHighlightCitationsChange={(on) => {
            const cur = docRef.current;
            if (Boolean(cur.storymapHighlightCitations) === on) return;
            updateDoc({ ...cur, storymapHighlightCitations: on });
          }}
          insertRef={storymapInsertRef}
          projectId={props.projectId}
          projectName={props.projectName}
          embedMaps={embedMaps}
          pickerMaps={pickerMaps}
          embedAssets={embedAssets}
          mapOverlays={props.mapOverlays}
          studyArea={props.studyArea}
          savedMapViews={savedMapViews}
          showMapLabels={props.showMapLabels}
          hideOutsideStudyArea={props.hideOutsideStudyArea}
          geojsonByLayer={props.geojsonByLayer}
          previewAssetRows={previewAssetRows}
          csvColumnsByLayer={csvColumnsByLayer}
          bindLayers={bindLayers}
          useFieldAlias={useFieldAlias}
          spellCheckEnabled={spellCheckEnabled}
          onOpenUpload={onOpenUpload}
          onFlushSave={onFlushSave}
          onToggleBoardAssetShare={onToggleBoardAssetShare}
          onBoardMapStyleChange={onBoardMapStyleChange}
        />
        </div>
        {historyOpen && showDesignHistory ? (
          <DesignHistoryPanel
            projectId={projectId!}
            tabId={tabId!}
            canRestore={canRestoreHistory}
            onPreview={onHistoryPreview}
            onToast={onToast}
            onClose={exitHistoryMode}
            onRestore={(next) => {
              const restored = applyHistoryRestore(docRef.current, next);
              lastLocalDocRef.current = designContentFingerprint(restored);
              docRef.current = restored;
              historyRef.current.reset(restored);
              onChange(restored);
              setDocsHistoryEpoch((n) => n + 1);
              exitHistoryMode();
            }}
          />
        ) : null}
      </div>
    );
  }

  const firstDocsText =
    doc.format === "docs"
      ? activeBlocks.find((b) => b.type === "text") || null
      : null;

  const textStyleBar =
    doc.format === "docs" && docsEditingChrome ? (
      <StyleToolbar
        block={docsChromeAsTextBlock(doc.view, docsEditingChrome)}
        format={doc.format}
        view={doc.view}
        onChangeView={onChangeView}
        docsPageIndex={docsVisiblePage}
        projectId={projectId}
        onChange={(patch) => {
          const key =
            docsEditingChrome === "header" ? "headerStyle" : "footerStyle";
          const prev =
            docsEditingChrome === "header"
              ? doc.view.headerStyle
              : doc.view.footerStyle;
          onChangeView({
            [key]: patchDocsChromeStyle(prev, patch),
          });
        }}
      />
    ) : doc.format === "docs" &&
      (selectedBlock?.type === "text" || firstDocsText?.type === "text") ? (
      <StyleToolbar
        block={
          selectedBlock?.type === "text" ? selectedBlock : firstDocsText!
        }
        format={doc.format}
        view={doc.view}
        onChangeView={onChangeView}
        docsPageIndex={docsVisiblePage}
        projectId={projectId}
        onRequestLink={() => docsInsertRef.current?.openLinkEditor()}
        shownFontSize={docsShownFontSize}
        workflowBound={
          doc.format !== "docs" &&
          Boolean(workflowBoundId || doc.workflowTemplate?.workflowId)
        }
        onMarkWorkflowVariable={
          workflowsUnavailable ? undefined : markWorkflowVariable
        }
        onChange={(patch) => {
          const targetId =
            selectedBlock?.type === "text"
              ? selectedBlock.id
              : firstDocsText!.id;
          const live = docsSelectionRef.current;
          const { run, block: blockPatch } = splitTextStylePatch(patch);

          if (live?.allText && (isStyleRunPatch(patch) || Object.keys(blockPatch).length)) {
            if (docsSelectionRef.current) docsSelectionRef.current.typingFont = null;
            const face = docsFacePatch(run);
            if (face && Object.keys(blockPatch).length === 0) {
              const covered = activeBlocks.filter(
                (b): b is Extract<DesignBlock, { type: "text" }> =>
                  b.type === "text" && (b.content || "").length > 0,
              );
              const turnOn = !covered.every((b) =>
                rangeFaceIsOn(b, 0, (b.content || "").length, face),
              );
              setBlocks(
                activeBlocks.map((b) => {
                  if (b.type !== "text" || !(b.content || "").length) return b;
                  return applyFaceToggle(
                    b,
                    0,
                    (b.content || "").length,
                    face,
                    turnOn,
                  );
                }),
              );
              return;
            }
            setBlocks(
              activeBlocks.map((b) => {
                if (b.type !== "text") return b;
                let next = b;
                if (Object.keys(run).length && (b.content || "").length > 0) {
                  next = applyStyleRunPatch(b, 0, (b.content || "").length, run);
                }
                next = { ...next, ...blockPatch } as typeof next;
                return next;
              }),
            );
            return;
          }

          const sel =
            live?.selection && live.selection.blockId === targetId
              ? live.selection
              : null;
          const target = activeBlocks.find((b) => b.id === targetId);

          const faceOnly =
            Object.keys(blockPatch).length === 0 ? docsFacePatch(run) : null;
          if (faceOnly) {
            const root = document.querySelector("[data-docs-editor]");
            const dragged =
              root instanceof HTMLElement
                ? textBlockRangesInSelection(root)
                : [];
            const paragraph =
              target?.type === "text"
                ? [
                    {
                      id: target.id,
                      start: 0,
                      end: (target.content || "").length,
                    },
                  ]
                : [];
            const covered = dragged.length ? dragged : paragraph;
            if (covered.length) {
              const byId = new Map(covered.map((r) => [r.id, r]));
              const texts = activeBlocks.filter(
                (b): b is Extract<DesignBlock, { type: "text" }> =>
                  b.type === "text" && byId.has(b.id),
              );
              const turnOn = !texts.every((b) => {
                const r = byId.get(b.id)!;
                return docsFaceIsOn(b, r.start, r.end, faceOnly);
              });
              setBlocks(
                activeBlocks.map((b) => {
                  if (b.type !== "text") return b;
                  const r = byId.get(b.id);
                  if (!r) return b;
                  return applyFaceToggle(b, r.start, r.end, faceOnly, turnOn);
                }),
              );
              if (!selectedIds.includes(targetId)) setSelectedIds([targetId]);
              return;
            }
          }

          // Line spacing / align: apply to every paragraph the selection covers,
          // or document-wide when caret-only (so Spacing menu actually changes the page).
          const blockLevelKeys = Object.keys(blockPatch).filter((k) =>
            ["lineHeight", "align"].includes(k),
          );
          if (
            blockLevelKeys.length > 0 &&
            Object.keys(run).length === 0 &&
            (!sel || sel.end <= sel.start)
          ) {
            const covered = docsTextBlockIdsInDomSelection();
            const ids =
              covered.length > 1
                ? new Set(covered)
                : null; // null → all text blocks
            setBlocks(
              activeBlocks.map((b) => {
                if (b.type !== "text") return b;
                if (ids && !ids.has(b.id)) return b;
                return { ...b, ...blockPatch } as DesignBlock;
              }),
            );
            if (!selectedIds.includes(targetId)) setSelectedIds([targetId]);
            return;
          }

          if (
            target?.type === "text" &&
            run.fontFamily &&
            Object.keys(run).length === 1 &&
            Object.keys(blockPatch).length === 0 &&
            !(sel && sel.end > sel.start)
          ) {
            const caret =
              live?.caret && live.caret.blockId === targetId
                ? live.caret.offset
                : (target.content || "").length;
            const next = adoptCaretFont(target, caret, run.fontFamily);
            const typingFont = { blockId: targetId, fontFamily: run.fontFamily };
            if (docsSelectionRef.current) {
              docsSelectionRef.current.typingFont = typingFont;
            } else {
              docsSelectionRef.current = {
                selection: null,
                allText: false,
                caret: { blockId: targetId, offset: caret },
                typingFont,
              };
            }
            setBlocks(
              activeBlocks.map((b) => (b.id === targetId ? next : b)),
            );
            if (!selectedIds.includes(targetId)) setSelectedIds([targetId]);
            return;
          }

          if (
            target?.type === "text" &&
            run.fontSize != null &&
            Object.keys(run).length === 1 &&
            Object.keys(blockPatch).length === 0 &&
            !(sel && sel.end > sel.start)
          ) {
            const caret =
              live?.caret && live.caret.blockId === targetId
                ? live.caret.offset
                : (target.content || "").length;
            const prev = docsSelectionRef.current?.typingFont;
            const typingFont = {
              blockId: targetId,
              offset: caret,
              fontFamily:
                prev?.blockId === targetId ? prev.fontFamily : undefined,
              fontSize: run.fontSize,
            };
            if (docsSelectionRef.current) {
              docsSelectionRef.current.typingFont = typingFont;
            } else {
              docsSelectionRef.current = {
                selection: null,
                allText: false,
                caret: { blockId: targetId, offset: caret },
                typingFont,
              };
            }
            setDocsShownFontSize(run.fontSize);
            if (!selectedIds.includes(targetId)) setSelectedIds([targetId]);
            return;
          }

          if (
            target?.type === "text" &&
            sel &&
            sel.end > sel.start &&
            Object.keys(run).length > 0
          ) {
            const full =
              sel.start === 0 && sel.end >= (target.content || "").length;
            const face =
              Object.keys(blockPatch).length === 0 ? docsFacePatch(run) : null;
            let next = face
              ? applyFaceToggle(
                  target,
                  sel.start,
                  sel.end,
                  face,
                  !rangeFaceIsOn(target, sel.start, sel.end, face),
                )
              : applyStyleRunPatch(target, sel.start, sel.end, run);
            const { role: rolePatch, ...restBlock } = blockPatch;
            next = { ...next, ...restBlock } as typeof next;
            // Full-block selection may also set Title/Heading role; partial paints typography only.
            if (full && (rolePatch || patch.role)) {
              next = { ...next, role: (rolePatch || patch.role)! };
            }
            if (docsSelectionRef.current) docsSelectionRef.current.typingFont = null;
            if (run.fontSize != null) setDocsShownFontSize(run.fontSize);
            setBlocks(
              activeBlocks.map((b) => (b.id === targetId ? next : b)),
            );
            if (!selectedIds.includes(targetId)) setSelectedIds([targetId]);
            return;
          }

          setBlocks(
            activeBlocks.map((b) =>
              b.id === targetId ? ({ ...b, ...patch } as DesignBlock) : b,
            ),
          );
          if (!selectedIds.includes(targetId)) setSelectedIds([targetId]);
        }}
      />
    ) : selectedBlock?.type === "text" ? (
      <StyleToolbar
        block={selectedBlock}
        format={doc.format}
        view={doc.view}
        onChangeView={onChangeView}
        projectId={projectId}
        onChange={(patch) => updateSelectedBlock(patch)}
      />
    ) : null;

  const mapChromeBar =
    selectedBlock?.type === "map-embed" ? (
      <MapEmbedChromeBar
        block={selectedBlock}
        embedMaps={embedMaps}
        savedMapViews={savedMapViews}
        studyArea={studyArea}
        mapAdjustActive={mapAdjustId === selectedBlock.id}
        onMapAdjustId={setMapAdjustId}
        onApplyCamera={(camera) => updateSelectedBlock({ camera })}
        onToggleLock={() =>
          updateSelectedBlock({ locked: !selectedBlock.locked })
        }
        onToggleBackground={() => {
          setBlocks(
            patchMapEmbedBackground(
              activeBlocks,
              selectedBlock.id,
              !selectedBlock.asBackground,
              doc.pageWidth,
              doc.pageHeight,
            ),
          );
        }}
      />
    ) : null;

  const contextSlot =
    doc.format === "docs"
      ? textStyleBar || mapChromeBar
      : textStyleBar || mapChromeBar || null;

  const docsEmbedBlock =
    doc.format === "docs" && docsEmbedOptions
      ? activeBlocks.find((b) => b.id === docsEmbedOptions.id)
      : null;

  const supportsCitations =
    doc.format === "docs" ||
    doc.format === "frame" ||
    doc.format === "presentation" ||
    doc.format === "storymap";

  /** Docs: dock Citations as a push column so the page shifts left (not overlay). */
  const citationsPush =
    citationsOpen &&
    supportsCitations &&
    doc.format === "docs" &&
    inspectorMode === "docked";

  const citationsPane =
    citationsOpen && supportsCitations ? (
      <DocsCitationsPane
        citations={libraryCitations}
        citationStyle={doc.citationStyle || defaultCitationStyleForFormat(doc.format)}
        onChangeCitations={setCitations}
        onChangeStyle={setCitationStyle}
        section={doc.citationsPaneSection || "library"}
        onSectionChange={setCitationsPaneSection}
        surface={doc.format === "docs" ? "docs" : "canvas"}
        libraryChrome="storymap"
        shellLayout={citationsPush ? "push" : "overlay"}
        dockWidthPx={
          citationsPush || doc.format === "presentation"
            ? DESIGN_INSPECTOR_CITATIONS_DOCK_W
            : undefined
        }
        allowFloating={
          doc.format !== "docs" && doc.format !== "presentation"
        }
        deferBody={doc.format === "presentation"}
        onOpenInDesignTab={onOpenCitationsTab}
        onOpenCitationSource={onOpenCitationSource}
        libraryFolders={libraryFolders}
        viewFolderId={citationsViewFolderId}
        onViewFolderIdChange={setCitationsViewFolderId}
        onInsertText={
          doc.format === "docs"
            ? (text) => {
                docsInsertRef.current?.insertTextAtCaret(text);
              }
            : undefined
        }
        onInsertCitation={
          doc.format === "docs"
            ? (citation, index1Based, mode) => {
                const useMode: CitationUseMode = mode ?? "cite";
                docsInsertRef.current?.insertCitationUse(
                  citation,
                  index1Based,
                  useMode,
                );
                const cur = docRef.current;
                if (!(cur.worksCitedIds || []).includes(citation.id)) {
                  updateDoc({
                    ...cur,
                    worksCitedIds: [...(cur.worksCitedIds || []), citation.id],
                  });
                }
              }
            : doc.format === "frame" || doc.format === "presentation"
              ? (citation, index1Based, mode) => {
                  const style = doc.citationStyle || defaultCitationStyleForFormat(doc.format);
                  const text =
                    (mode ?? "cite") === "quote"
                      ? formatQuoteInsert(citation, style, index1Based)
                      : formatInTextCitation(citation, style, index1Based);
                  void navigator.clipboard.writeText(text.trim());
                  onToast("Copied — paste into a text box");
                }
              : undefined
        }
        onInsertMedia={
          doc.format === "docs"
            ? (citation, index1Based) => {
                if (!citationHasMedia(citation)) return;
                const style = doc.citationStyle || defaultCitationStyleForFormat(doc.format);
                const caption = formatMediaInsert(
                  citation,
                  style,
                  index1Based,
                );
                const block = {
                  ...createAssetEmbedBlock(
                    "snapshot",
                    `cite-media-${citation.id}`,
                    undefined,
                    {
                      title:
                        citation.mediaCaption || citation.title || "Figure",
                      showTitle: false,
                    },
                  ),
                  remoteSrc: citation.mediaUrl,
                  uploadFileId: citation.mediaUploadId || undefined,
                  caption,
                  showCaption: true,
                };
                docsInsertRef.current?.insertEmbed(block);
              }
            : undefined
        }
        onClose={() => setCitationsOpen(false)}
        mode={inspectorMode}
        onModeChange={setInspectorMode}
        onToast={onToast}
      />
    ) : null;

  const dockedInspector = citationsOpen
    ? citationsPush
      ? null
      : citationsPane
    : selectedBlock?.type === "asset-embed" &&
        selectedBlock.kind === "chart" ? (
      <ChartEmbedInspector
        block={selectedBlock}
        onChange={(patch) => updateSelectedBlock(patch)}
        onClose={() => {
          setSelectedIds([]);
          setEditingAssetId(null);
          setDocsEmbedOptions(null);
        }}
        onToast={onToast}
        mode={inspectorMode}
        onModeChange={setInspectorMode}
      />
    ) : selectedBlock?.type === "asset-embed" &&
      selectedBlock.kind === "table" ? (
      <TableEmbedInspector
        block={selectedBlock}
        onChange={(patch) => updateSelectedBlock(patch)}
        onClose={() => {
          setSelectedIds([]);
          setEditingAssetId(null);
          setDocsEmbedOptions(null);
        }}
        onToast={onToast}
        mode={inspectorMode}
        onModeChange={setInspectorMode}
        columnFields={(() => {
          const src = resolveDesignAssetSource(
            selectedBlock,
            embedAssets,
          ) as { type?: string; visibleFields?: string[]; snapshotRows?: Record<string, unknown>[] } | null;
          if (src?.visibleFields?.length) return src.visibleFields;
          const row = src?.snapshotRows?.[0];
          if (row) {
            return Object.keys(row).filter((k) => !k.startsWith("__"));
          }
          return Object.keys(selectedBlock.columnWidths || {});
        })()}
      />
    ) : selectedBlock?.type === "asset-embed" &&
      isFigureEmbed(selectedBlock) ? (
      <FigureEmbedInspector
        block={selectedBlock}
        onChange={(patch) => {
          updateSelectedBlock(patch);
          const sourceId = selectedBlock.sourceBlockId;
          if (!sourceId || sourceId.startsWith("local-")) return;
          const board = embedAssets.find(
            (a) => a.id === sourceId && a.type === "figure",
          );
          if (!board) return;
          const nextDerive =
            patch.figureDerive !== undefined
              ? patch.figureDerive
              : selectedBlock.figureDerive;
          const nextLabel =
            patch.variableLabel !== undefined
              ? patch.variableLabel
              : selectedBlock.variableLabel;
          onPatchBoardFigure?.(sourceId, {
            ...(nextDerive ? { figureDerive: nextDerive } : {}),
            ...(nextLabel != null ? { label: nextLabel } : {}),
          });
        }}
        onClose={() => {
          setEditingAssetId(null);
          setSelectedIds([]);
          setDocsEmbedOptions(null);
        }}
        mode={inspectorMode}
        onModeChange={setInspectorMode}
        layers={bindLayers}
        geojsonByLayer={geojsonByLayer}
        useFieldAlias={useFieldAlias}
        productLabel={doc.format === "docs" ? "Dynamic Text" : "Figure"}
      />
    ) : selectedBlock?.type === "asset-embed" &&
      isImageEmbed(selectedBlock) ? (
      <ImageEmbedInspector
        block={selectedBlock}
        projectId={projectId || ""}
        onChange={(patch) => updateSelectedBlock(patch)}
        onClose={() => {
          setEditingAssetId(null);
          setSelectedIds([]);
          setDocsEmbedOptions(null);
        }}
        mode={inspectorMode}
        onModeChange={setInspectorMode}
        mediaMode={doc.format === "editor"}
        onOpenUpload={
          doc.format === "editor" || doc.format === "frame"
            ? () => setMediaUploadOpen(true)
            : onOpenUpload
        }
        onOpenUploadTab={onOpenUploadTab}
        onToggleBackground={
          doc.format === "editor" || doc.format === "frame"
            ? () => {
                if (
                  selectedBlock.type !== "asset-embed" ||
                  selectedBlock.kind !== "snapshot"
                ) {
                  return;
                }
                setBlocks(
                  patchImageEmbedBackground(
                    activeBlocks,
                    selectedBlock.id,
                    !selectedBlock.asBackground,
                    doc.pageWidth,
                    doc.pageHeight,
                  ),
                );
              }
            : undefined
        }
        additionalControls={
          doc.format === "editor" ? (
            <div className="space-y-1.5 border-t border-zinc-100 pt-2">
              <p className="text-[10px] font-medium text-zinc-500">
                Layer order
              </p>
              <div className="grid grid-cols-2 gap-1.5">
                {(
                  [
                    ["up", "Move Up"],
                    ["down", "Move Down"],
                    ["front", "Bring to Front"],
                    ["back", "Send to Back"],
                  ] as const
                ).map(([dir, label]) => (
                  <button
                    key={dir}
                    type="button"
                    className="rounded-md border border-zinc-200 px-2 py-1.5 hover:bg-zinc-50"
                    onClick={() =>
                      setBlocks((prev) =>
                        reorderDesignBlock(prev, selectedBlock.id, dir),
                      )
                    }
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          ) : undefined
        }
      />
    ) : docsEmbedBlock &&
      (docsEmbedBlock.type === "map-embed" ||
        docsEmbedBlock.type === "asset-embed" ||
        docsEmbedBlock.type === "map-chrome") ? (
      <DocsEmbedOptionsPane
        block={docsEmbedBlock}
        maxWidthPx={Math.max(120, doc.pageWidth)}
        initialSection={docsEmbedOptions?.section || "size"}
        onChange={(patch) => {
          setBlocks(
            activeBlocks.map((b) =>
              b.id === docsEmbedBlock.id ? ({ ...b, ...patch } as typeof b) : b,
            ),
          );
        }}
        onClose={() => setDocsEmbedOptions(null)}
        mode={inspectorMode}
        onModeChange={setInspectorMode}
      />
    ) : selectedBlock?.type === "map-chrome" ? (
      <MapChromeInspector
        block={selectedBlock}
        embedMaps={embedMaps}
        onChange={(patch) => updateSelectedBlock(patch)}
        onChangeOptions={(options) =>
          updateSelectedBlock({ chromeOptions: options })
        }
        onExpandIndividualLegends={() => {
          if (selectedBlock.type !== "map-chrome") return;
          const map =
            embedMaps.find((m) => m.id === selectedBlock.mapBlockId) ||
            embedMaps[0];
          if (!map) return;
          setBlocks((prev) =>
            expandLegendToIndividualLayers(prev, selectedBlock.id, map),
          );
        }}
        onClose={() => setSelectedIds([])}
        mode={inspectorMode}
        onModeChange={setInspectorMode}
      />
    ) : null;

  const selectedShape: DesignShapeBlock | null =
    selectedBlock?.type === "shape" ? selectedBlock : null;

  const editorShapePane =
    doc.format === "editor" && selectedShape ? (
      <EditorShapeInspector
        block={selectedShape}
        mode={inspectorMode}
        onModeChange={setInspectorMode}
        onClose={() => setSelectedIds([])}
        onChange={(patch) => updateSelectedBlock(patch)}
        onMoveLayer={(dir) => {
          if (!selectedShape) return;
          setBlocks((prev) =>
            reorderDesignBlock(prev, selectedShape.id, dir),
          );
        }}
      />
    ) : null;

  const slideDesignPane =
    slideDesignOpen && doc.format === "presentation" ? (
      <SlideDesignPane
        projectId={projectId || ""}
        slide={activeDesignSlide(doc)}
        selectedShape={selectedShape}
        mode={inspectorMode}
        onModeChange={setInspectorMode}
        onClose={() => setSlideDesignOpen(false)}
        onApplyChrome={(patch: DesignSlideChromePatch, scope) => {
          updateDoc(applySlideChrome(doc, patch, scope));
        }}
        onPlaceShape={(shape) => {
          startPlace({ type: "shape", shape });
        }}
        onChangeShape={(patch) => {
          if (!selectedShape) return;
          updateSelectedBlock(patch);
        }}
        onOpenUpload={onOpenUpload}
      />
    ) : null;

  /** Always overlay — never steal flex width from the page/frame. */
  const overlayInspector =
    editorShapePane || slideDesignPane || dockedInspector;
  /** Docked inspector overlays the canvas; reserve scroll/pad room so the page can sit clear of it. */
  const inspectorDockPad =
    !exportForced && overlayInspector && inspectorMode === "docked"
      ? citationsOpen && supportsCitations
        ? DESIGN_INSPECTOR_CITATIONS_DOCK_W
        : DESIGN_INSPECTOR_DOCK_W
      : 0;

  const ribbon = (
    <DesignRibbon
      doc={doc}
      tabTitle={tabTitle}
      projectId={projectId}
      onChangeView={onChangeView}
      onChangePageSize={onChangePageSize}
      placeKind={placeKind}
      onStartPlace={startPlace}
      onCancelPlace={() => setPlaceKind(null)}
      embedMaps={embedMaps}
      embedAssets={embedAssets}
      selectedBlock={selectedBlock}
      onInsertDynamicToken={insertDynamicToken}
      onSaveTemplate={saveTemplate}
      onCreateWorkflowTemplate={createWorkflowTemplateLeadIn}
      workflowBound={
        doc.format !== "docs" &&
        Boolean(workflowBoundId || doc.workflowTemplate?.workflowId)
      }
      workflowsUnavailable={workflowsUnavailable}
      workflowsUnavailableReason={workflowsUnavailableReason}
      onMarkWorkflowVariable={
        doc.format === "docs" || workflowsUnavailable
          ? undefined
          : markWorkflowVariable
      }
      pageSizeLocked={Boolean(
        workflowRunning ||
          workflowBoundId ||
          doc.workflowTemplate?.workflowId,
      )}
      onOpenWorkflow={onOpenWorkflow}
      onSearchExports={
        doc.format === "docs" ? () => setExportsSearchOpen(true) : undefined
      }
      onOpenCitations={
        supportsCitations
          ? () => {
              setDocsEmbedOptions(null);
              setEditingAssetId(null);
              setInspectorMode("docked");
              setCitationsOpen((v) => !v);
            }
          : undefined
      }
      citationsOpen={citationsOpen}
      onOpenEditor={
        doc.format === "docs" ? onOpenEditor : undefined
      }
      onOpenDocsAi={undefined}
      onOpenDesignFolder={supportsCitations ? onOpenDesignFolder : undefined}
      editorLibrary={doc.format === "docs" ? editorLibrary : undefined}
      onInsertEditorAsset={
        doc.format === "docs" ? insertEditorAsset : undefined
      }
      onSaveEditor={
        doc.format === "editor" ? () => void saveEditorAsset() : undefined
      }
      editorSaveLabel={
        editorSaving
          ? "Saving…"
          : doc.editorSavedAt
            ? "Saved"
            : "Save"
      }
      onDismissSelection={() => {
        setSelectedIds([]);
        setEditingAssetId(null);
        setMapAdjustId(null);
      }}
      pageRef={pageRef}
      onPrepareExport={prepareDesignExport}
      onFinishExport={finishDesignExport}
      onToast={onToast}
      hideGridSnap={doc.format === "docs"}
      measurementSystem={measurementSystem}
      onOpenLayouts={
        doc.format === "presentation"
          ? () =>
              window.dispatchEvent(
                new CustomEvent("design-presentation-layouts", {
                  detail: { mode: "apply" },
                }),
              )
          : undefined
      }
      onOpenSlideDesign={
        doc.format === "presentation"
          ? () => {
              setSelectedIds([]);
              setEditingAssetId(null);
              setSlideDesignOpen(true);
            }
          : undefined
      }
      onFitToScreen={() => fitToScreen()}
      onPresent={
        doc.format === "presentation" ? () => enterPresent() : undefined
      }
      onOpenHistory={
        showDesignHistory ? toggleHistoryMode : undefined
      }
      historyOpen={historyOpen}
      contextSlot={contextSlot}
    />
  );

  /** Docs keeps the StyleToolbar mounted; no empty spacer strip. */
  const docsStyleStrip = null;

  return (
    <div
      ref={rootRef}
      className={`flex h-full min-h-0 flex-col bg-[#f3f4f6] ${
        doc.workflowTemplate?.workflowId || doc.workflowTemplatePending
          ? "ring-2 ring-inset ring-[var(--accent)]/50"
          : ""
      } ${workflowRunning ? "pointer-events-none select-none opacity-55 saturate-50" : ""}`}
    >
      {workflowsUnavailable ? (
        <div className="flex shrink-0 items-center gap-2 border-b border-amber-200 bg-amber-50 px-3 py-1.5 text-[11px] text-amber-950">
          <span>
            {workflowsUnavailableReason} Workflow controls are hidden in Design.
          </span>
        </div>
      ) : null}
      {showAutomationHints &&
      !historyView &&
      doc.workflowTemplate?.workflowId &&
      !doc.workflowTemplate.variableHintDismissed &&
      !workflowsUnavailable &&
      doc.format !== "docs" ? (
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--accent)]/25 bg-[var(--accent-soft)] px-3 py-1.5 text-[11px] text-[var(--accent)]">
          <span>
            <strong className="font-semibold">{autoLabels.variable}</strong>
            {" · "}
            1. Highlight text · 2. Ribbon → {autoLabels.variable}
            <span className="text-[var(--accent)]/70">
              {" "}
              (maps, charts & tables already refresh per study area)
            </span>
          </span>
          <div className="flex shrink-0 items-center gap-1">
            {workflowRunning ? (
              <span className="inline-flex items-center gap-1 font-medium">
                Running…
              </span>
            ) : null}
            <button
              type="button"
              className="inline-flex size-6 cursor-pointer items-center justify-center rounded text-[var(--accent)]/70 hover:bg-white/60 hover:text-[var(--accent)]"
              title="Dismiss"
              aria-label="Dismiss"
              onClick={() => {
                const wt = doc.workflowTemplate;
                if (!wt) return;
                updateDoc({
                  ...doc,
                  workflowTemplate: { ...wt, variableHintDismissed: true },
                });
              }}
            >
              <X className="size-3.5" strokeWidth={1.75} />
            </button>
          </div>
        </div>
      ) : null}
      {!presenting && !historyView ? ribbon : null}
      {!presenting ? docsStyleStrip : null}

      {((node: ReactNode) =>
        presenting && typeof document !== "undefined"
          ? createPortal(node, document.body)
          : node)(
      <div
        className={
          presenting
            ? "fixed inset-0 z-[400] flex min-h-0 overflow-hidden bg-black"
            : "relative flex min-h-0 flex-1"
        }
        data-design-canvas-host
        style={
          {
            ["--design-inspector-dock-w" as string]:
              presenting || doc.format === "presentation"
                ? "0px"
                : `${inspectorDockPad}px`,
          } as CSSProperties
        }
      >
        <div className="relative min-h-0 min-w-0 flex-1">
          {exportTileStatus ? (
            <div
              role="status"
              className="pointer-events-none absolute left-1/2 top-3 z-30 -translate-x-1/2 rounded bg-white/95 px-3 py-1 text-xs font-medium text-zinc-800 shadow"
            >
              {exportTileStatus}
            </div>
          ) : null}
          <div
            data-design-viewport={
              doc.format === "frame" ||
              doc.format === "docs" ||
              doc.format === "editor"
                ? ""
                : undefined
            }
            className={
              (doc.format === "docs" || doc.format === "presentation"
                ? "absolute inset-0 z-0 overflow-hidden"
                : "no-scrollbar absolute inset-0 z-0 overflow-auto") +
              (historyView && doc.format !== "presentation"
                ? " pointer-events-none"
                : "")
            }
            style={
              {
                ["--design-overlay-pad-right" as string]: presenting
                  ? "0px"
                  : doc.format === "presentation"
                    ? "var(--workflow-scope-dock-w, 0px)"
                    : "calc(var(--workflow-scope-dock-w, 0px) + var(--design-inspector-dock-w, 0px))",
                paddingRight: "var(--design-overlay-pad-right)",
              } as CSSProperties
            }
          >
            {doc.format === "docs" ? (
              <DesignDocsEditor
                doc={viewDoc}
                blocks={viewDoc.blocks || []}
                embedMaps={embedMaps}
                embedAssets={embedAssets}
                mapOverlays={mapOverlays}
                showMapLabels={showMapLabels}
                hideOutsideStudyArea={hideOutsideStudyArea}
                pageRef={pageRef}
                selectedId={selectedIds[0] ?? null}
                onSelectedId={(id) => {
                  setSelectedIds(id ? [id] : []);
                  if (!id || id !== editingAssetId) {
                    setEditingAssetId(null);
                  }
                }}
                onChangeBlocks={historyView ? () => {} : setBlocks}
                historyEpoch={docsHistoryEpoch}
                readOnly={historyView}
                onChangeView={onChangeView}
                onToast={onToast}
                studyArea={studyArea}
                savedMapViews={savedMapViews}
                dynamicCtx={dynamicCtx}
                showWordCount={docsShowWordCount}
                spellCheckEnabled={spellCheckEnabled}
                hideWordCountForWorkflow={Boolean(workflowRunning)}
                wordCountOpen={wordCountOpen}
                onWordCountOpenChange={setWordCountOpen}
                previewAssetRows={previewAssetRows}
                projectId={projectId}
                geojsonByLayer={geojsonByLayer}
                workflowCaptureKey={workflowCaptureKey}
                workflowMapAutoFit={workflowMapAutoFit}
                exportModeForced={exportForced}
                onOpenAssetEdit={(id) => {
                  setSelectedIds([id]);
                  setEditingAssetId(id);
                }}
                onOpenEmbedOptions={(id, section) => {
                  setSelectedIds([id]);
                  setDocsEmbedOptions({ id, section });
                  const b = activeBlocks.find((x) => x.id === id);
                  if (
                    b?.type === "asset-embed" &&
                    (b.kind === "chart" ||
                      isFigureEmbed(b) ||
                      isImageEmbed(b))
                  ) {
                    setEditingAssetId(id);
                  }
                }}
                onEditingChromeChange={setDocsEditingChrome}
                onVisiblePageChange={setDocsVisiblePage}
                mapAdjustId={mapAdjustId}
                onMapAdjustId={setMapAdjustId}
                docsSelectionRef={docsSelectionRef}
                docsInsertRef={docsInsertRef}
                onShownFontSize={onDocsShownFontSize}
                citations={libraryCitations}
                worksCitedIds={viewDoc.worksCitedIds || []}
                citationStyle={viewDoc.citationStyle || defaultCitationStyleForFormat(viewDoc.format)}
              />
            ) : doc.format === "presentation" ? (
              <DesignPresentation
                doc={viewDoc}
                dynamicCtx={dynamicCtx}
                embedMaps={embedMaps}
                embedAssets={embedAssets}
                mapOverlays={mapOverlays}
                showMapLabels={showMapLabels}
                hideOutsideStudyArea={hideOutsideStudyArea}
                pageRef={pageRef}
                placeKind={placeKind}
                onCancelPlace={() => setPlaceKind(null)}
                onPlace={onPlaceBlock}
                onChangeDoc={historyView ? () => {} : updateDoc}
                onChangeBlocks={historyView ? () => {} : setBlocks}
                readOnly={historyView}
                onToast={onToast}
                mapAdjustId={mapAdjustId}
                onMapAdjustId={setMapAdjustId}
                selectedIds={selectedIds}
                onSelectedIds={(ids) => {
                  setSelectedIds(ids);
                  if (!ids.includes(editingAssetId || "")) {
                    setEditingAssetId(null);
                  }
                }}
                studyArea={studyArea}
                savedMapViews={savedMapViews}
                spellCheckEnabled={spellCheckEnabled}
                previewAssetRows={previewAssetRows}
                projectId={projectId}
                workflowCaptureKey={workflowCaptureKey}
                workflowMapAutoFit={workflowMapAutoFit}
                exportModeForced={exportForced}
                geojsonByLayer={geojsonByLayer}
                onOpenAssetEdit={(id) => {
                  setSelectedIds([id]);
                  setEditingAssetId(id);
                }}
                presentMode={presenting}
                onExitPresent={exitPresent}
                containInViewport={presentationInspectorOpen}
              />
            ) : (
              <div className="relative h-full min-h-0 w-full">
                <DesignFreeformCanvas
                  doc={viewDoc}
                  blocks={viewBlocks}
                  dynamicCtx={dynamicCtx}
                  embedMaps={embedMaps}
                  embedAssets={embedAssets}
                  mapOverlays={mapOverlays}
                  showMapLabels={showMapLabels}
                  hideOutsideStudyArea={hideOutsideStudyArea}
                  pageRef={pageRef}
                  placeKind={historyView ? null : placeKind}
                  onCancelPlace={() => setPlaceKind(null)}
                  onPlace={onPlaceBlock}
                  onChangeBlocks={historyView ? () => {} : setBlocks}
                  readOnly={historyView}
                  onToast={onToast}
                  mapAdjustId={mapAdjustId}
                  onMapAdjustId={setMapAdjustId}
                  selectedIds={selectedIds}
                  onSelectedIds={(ids) => {
                    setSelectedIds(ids);
                    if (!ids.includes(editingAssetId || "")) {
                      setEditingAssetId(null);
                    }
                  }}
                  studyArea={studyArea}
                  savedMapViews={savedMapViews}
                  spellCheckEnabled={spellCheckEnabled}
                  exportModeForced={exportForced}
                  previewAssetRows={previewAssetRows}
                  projectId={projectId}
                  workflowCaptureKey={workflowCaptureKey}
                  workflowMapAutoFit={workflowMapAutoFit}
                  geojsonByLayer={geojsonByLayer}
                  onOpenAssetEdit={(id) => {
                    setSelectedIds([id]);
                    setEditingAssetId(id);
                  }}
                  stackOrderMode={
                    doc.format === "editor" ? "stack" : "auto"
                  }
                />
              </div>
            )}
          </div>

          {doc.format !== "presentation" && overlayInspector && !exportForced && !historyView ? (
            <div className="pointer-events-none absolute inset-0 z-[30] overflow-hidden">
              {overlayInspector}
            </div>
          ) : null}
        </div>

        {citationsPush && citationsPane && !exportForced && !historyView ? (
          <div
            className="relative z-10 h-full shrink-0"
            style={{ width: DESIGN_INSPECTOR_CITATIONS_DOCK_W }}
          >
            {citationsPane}
          </div>
        ) : null}
        {doc.format === "presentation" && !exportForced && !presenting && !historyView ? (
          <div
            data-presentation-inspector
            className="relative z-10 h-full shrink-0 overflow-hidden bg-white"
            style={{ width: inspectorDockPad }}
          >
            <div
              className="pointer-events-auto h-full"
              style={{
                width:
                  citationsOpen && supportsCitations
                    ? DESIGN_INSPECTOR_CITATIONS_DOCK_W
                    : DESIGN_INSPECTOR_DOCK_W,
              }}
            >
              {overlayInspector}
            </div>
          </div>
        ) : null}
        {historyOpen && showDesignHistory && !presenting ? (
          <DesignHistoryPanel
            projectId={projectId!}
            tabId={tabId!}
            canRestore={canRestoreHistory}
            onPreview={onHistoryPreview}
            onToast={onToast}
            onClose={exitHistoryMode}
            onRestore={(next) => {
              const restored = applyHistoryRestore(docRef.current, next);
              lastLocalDocRef.current = designContentFingerprint(restored);
              docRef.current = restored;
              historyRef.current.reset(restored);
              onChange(restored);
              setDocsHistoryEpoch((n) => n + 1);
              exitHistoryMode();
            }}
          />
        ) : null}
      </div>,
      )}

      <WorkflowVariableBindDialog
        open={bindOpen}
        selectionPreview={bindPreview}
        suggestedKey={bindKey}
        layers={bindLayers}
        useFieldAlias={useFieldAlias}
        productLabel={autoLabels.variable}
        onCancel={() => {
          setBindOpen(false);
          setBindBlockId(null);
          setBindRange(null);
        }}
        onConfirm={(result) => {
          const targetId = bindBlockId || selectedBlock?.id || null;
          const target =
            (targetId &&
              activeBlocks.find((b) => b.id === targetId && b.type === "text")) ||
            (selectedBlock?.type === "text" ? selectedBlock : null);
          if (!target || target.type !== "text") {
            setBindOpen(false);
            setBindBlockId(null);
            setBindRange(null);
            return;
          }
          const key = result.key || bindKey;
          // Drop legacy {{tokens}} so binding works on the typed wording.
          const migrated = normalizeWorkflowContent(
            target.content,
            target.spans,
          );
          const content = migrated.content;
          let start = bindRange?.start ?? -1;
          let end = bindRange?.end ?? -1;
          // Validate stored range still matches the preview text.
          if (
            start >= 0 &&
            end > start &&
            end <= content.length &&
            content.slice(start, end) !== bindPreview &&
            bindPreview
          ) {
            start = -1;
            end = -1;
          }
          const raw = bindPreview.trim();
          if ((start < 0 || end <= start) && raw) {
            const first = content.indexOf(raw);
            const last = content.lastIndexOf(raw);
            if (first >= 0 && first === last) {
              start = first;
              end = first + raw.length;
            }
          }
          if (start < 0 || end <= start) {
            onToast("Could Not Locate Selected Text — highlight again");
            setBindOpen(false);
            setBindBlockId(null);
            setBindRange(null);
            return;
          }
          const bound = bindWorkflowVariableSpan(
            content,
            start,
            end,
            key,
            migrated.spans,
          );
          const nextSpans = rematchWorkflowSpans(bound.content, bound.spans);
          setBlocks(
            activeBlocks.map((b) =>
              b.id === target.id
                ? ({
                    ...b,
                    content: bound.content,
                    spans: nextSpans,
                  } as DesignBlock)
                : b,
            ),
          );
          setSelectedIds([target.id]);
          onBindWorkflowVariable?.({
            ...result,
            key,
            selectionText: bindPreview,
            blockId: target.id,
          });
          setBindOpen(false);
          setBindBlockId(null);
          setBindRange(null);
          onToast(`${autoLabels.variable} Added To Sheet`);
        }}
      />

      <SharedExportsSearchPane
        open={exportsSearchOpen}
        onClose={() => setExportsSearchOpen(false)}
        onPick={insertFromSharedExport}
        currentProjectId={projectId}
        localMaps={pickerMaps ?? embedMaps}
        localAssets={embedAssets}
        mapOverlays={props.mapOverlays}
        studyArea={props.studyArea}
        allowKinds={["map", "chart", "table"]}
        mapsFromBoardOnly
      />

      <UploadDialog
        open={mediaUploadOpen}
        projectId={projectId || ""}
        onClose={() => setMediaUploadOpen(false)}
        acceptKinds={["image"]}
        openAsTab={false}
        onToast={onToast}
        onUploaded={(entry) => {
          const targetId =
            (selectedBlock?.type === "asset-embed" &&
            isImageEmbed(selectedBlock)
              ? selectedBlock.id
              : null) ||
            editingAssetId ||
            selectedIds[0] ||
            null;
          if (targetId) {
            setBlocks((prev) =>
              prev.map((b) =>
                b.id === targetId &&
                b.type === "asset-embed" &&
                b.kind === "snapshot"
                  ? {
                      ...b,
                      uploadFileId: entry.id,
                      sourceBlockId: entry.id,
                      title: entry.filename,
                      placeholder: false,
                      placeholderHint: undefined,
                    }
                  : b,
              ),
            );
            setSelectedIds([targetId]);
            setEditingAssetId(targetId);
          }
          onToast("Image added — still in Uploads if you remove it from the page");
        }}
      />

      {saveTplOpen ? (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-zinc-900/30 p-4">
          <div className="w-full max-w-sm rounded-lg border border-zinc-200 bg-white p-4 shadow-xl">
            <div className="text-[13px] font-semibold text-zinc-900">
              Save As Template
            </div>
            <p className="mt-1 text-[11px] text-zinc-500">
              Static Template For Home → Templates. Separate From{" "}
              {autoLabels.create}.
            </p>
            <p className="mt-2 rounded-md bg-zinc-50 px-2 py-1.5 text-[10.5px] leading-snug text-zinc-600">
              {STATIC_TEMPLATE_PLATFORM_NOTE}
            </p>
            <label className="mt-3 block text-[11px] font-medium text-zinc-700">
              Name
              <input
                value={tplName}
                onChange={(e) => setTplName(e.target.value)}
                className="mt-1 w-full rounded border border-zinc-200 px-2 py-1.5 text-[12px] outline-none focus:border-[var(--accent)]"
              />
            </label>
            <label className="mt-2 block text-[11px] font-medium text-zinc-700">
              Description
              <textarea
                value={tplDesc}
                onChange={(e) => setTplDesc(e.target.value)}
                rows={3}
                className="mt-1 w-full rounded border border-zinc-200 px-2 py-1.5 text-[12px] outline-none focus:border-[var(--accent)]"
              />
            </label>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                className="rounded-md px-3 py-1.5 text-[11px] text-zinc-600 hover:bg-zinc-100"
                onClick={() => setSaveTplOpen(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn-accent"
                onClick={() => {
                  const meta = {
                    name: tplName.trim() || "Untitled Template",
                    description: tplDesc.trim(),
                  };
                  updateDoc({
                    ...doc,
                    templateMeta: {
                      name: meta.name,
                      description: meta.description,
                      isPublic: false,
                    },
                  });
                  onSaveStaticTemplate?.(meta);
                  setSaveTplOpen(false);
                }}
              >
                Save
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}