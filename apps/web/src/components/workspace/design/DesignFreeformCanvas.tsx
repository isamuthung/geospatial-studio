"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from "react";
import { Copy, GripVertical, Lock, LockOpen, Trash2 } from "lucide-react";
import { layoutFrameBlocks } from "@/lib/design-frame-layout";
import { applyEditableClickSelect } from "@/lib/design-word-select";
import { useNativeSpellcheck } from "@/lib/native-spellcheck";

import {
  createAnalysisEmbedBlock,
  createAssetEmbedBlock,
  createMapChromeBlock,
  createMapEmbedBlock,
  createShapeBlock,
  createTextBlock,
  DESIGN_PRESENTATION_FIT_MARGIN_X_PX,
  DESIGN_PRESENTATION_FIT_MARGIN_Y_PX,
  fitDesignZoom,
  MIN_BLOCK,
  PLACE_DEFAULTS,
  reorderDesignBlock,
  resolveDesignAssetSource,
  resolveDesignMapBlock,
  type DesignAssetEmbedKind,
  type DesignAssetEmbedBlock,
  type DesignBlock,
  type DesignDocument,
  type DesignFrame,
  type DesignMapChromeKind,
  type DesignShapeKind,
  type DesignSlide,
  type DesignTextRole,
} from "@/lib/design-document";
import type { FigureDerive, FigureMode } from "@/lib/design-figure";
import { DesignMapEmbedPreview } from "@/components/workspace/design/DesignMapEmbedPreview";
import { DesignLegendPreview } from "@/components/workspace/design/DesignLegendPreview";
import { DesignConfirmDialog } from "@/components/workspace/design/DesignConfirmDialog";
import { FigureOrImagePreview } from "@/components/workspace/design/FigureOrImagePreview";
import { PlaceholderFillMenu } from "@/components/workspace/design/PlaceholderFillMenu";
import {
  ShapeBlockPreview,
  SlideChromeOverlays,
} from "@/components/workspace/design/SlideChromeOverlays";
import { MapChromeRender } from "@/components/workspace/design/MapChromeRender";
import { frameCreditsText } from "@/lib/design-frame-source";
import { ChartRenderer } from "@/components/workspace/charts/ChartRenderer";
import { useChartRows } from "@/components/workspace/charts/useChartRows";
import { DesignTableGrid } from "@/components/workspace/design/DesignTableGrid";
import { cameraFromStudyArea } from "@/lib/design-map-camera";
import { buildChartFromRows } from "@/lib/chart-data";
import { correlationFieldPair } from "@/lib/chart-model";
import { resolveDesignChartRender } from "@/lib/design-embed-chart";
import { applyTableSelectionCriteria } from "@/lib/table-selection";
import type { ChartBlock, MapBlock, PlaceholderBlock, SavedMapView, TableBlock } from "@/lib/workspace-board";
import {
  listProjectUploads,
} from "@/lib/project-uploads";
import {
  clampFrameToInset,
  nearbyPeers,
  snapFrameWithGuides,
  SNAP_PEER_REFRESH_PX,
  type SnapGuide,
} from "@/lib/design-snap";
import {
  selectionRingClass,
  type LegendOptions,
} from "@/lib/design-map-chrome";
import {
  rematchWorkflowSpans,
  normalizeWorkflowContent,
  renderDesignTextNodes,
  type DynamicTextContext,
} from "@/lib/design-variables";
import {
  applyAspectLockedResize,
  hugLegendToFrame,
  legendFrameNeedsHug,
  MIN_LEGEND_BLOCK,
} from "@/lib/design-legend-resize";
import { fontStack, designFontSizeCssPx } from "@/lib/design-style";
import { useLatestRef } from "@/lib/use-latest-ref";
import {
  matchDeleteSelection,
} from "@/lib/workspace-keybinds";

export type PlaceKind =
  | { type: "text"; role: DesignTextRole }
  | {
      type: "map-embed";
      mapBlockId: string;
      camera?: { center: [number, number]; zoom: number } | null;
      sourceProjectId?: string | null;
      embedSnapshot?: { asset: unknown } | null;
    }
  | {
      type: "asset-embed";
      kind: DesignAssetEmbedKind;
      sourceBlockId?: string;
      title?: string;
      sourceProjectId?: string | null;
      embedSnapshot?: { asset: unknown } | null;
      /** Figure / Dynamic Text — seed from board figure or New Figure defaults. */
      figureMode?: FigureMode;
      figureDerive?: FigureDerive;
      variableLabel?: string;
      variableValue?: string;
    }
  | { type: "analysis-embed" }
  | { type: "map-chrome"; chrome: DesignMapChromeKind; mapBlockId: string }
  | { type: "shape"; shape: DesignShapeKind };

type ResizeEdge = "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw";

const RESIZE_HANDLES: { edge: ResizeEdge; cls: string; cursor: string }[] = [
  { edge: "n", cls: "left-1/2 top-0 -translate-x-1/2 -translate-y-1/2", cursor: "ns-resize" },
  { edge: "s", cls: "left-1/2 bottom-0 -translate-x-1/2 translate-y-1/2", cursor: "ns-resize" },
  { edge: "e", cls: "top-1/2 right-0 -translate-y-1/2 translate-x-1/2", cursor: "ew-resize" },
  { edge: "w", cls: "top-1/2 left-0 -translate-y-1/2 -translate-x-1/2", cursor: "ew-resize" },
  { edge: "ne", cls: "top-0 right-0 -translate-y-1/2 translate-x-1/2", cursor: "nesw-resize" },
  { edge: "nw", cls: "top-0 left-0 -translate-y-1/2 -translate-x-1/2", cursor: "nwse-resize" },
  { edge: "se", cls: "bottom-0 right-0 translate-y-1/2 translate-x-1/2", cursor: "nwse-resize" },
  { edge: "sw", cls: "bottom-0 left-0 translate-y-1/2 -translate-x-1/2", cursor: "nesw-resize" },
];

type Point = { x: number; y: number };

type DragState =
  | { kind: "marquee"; start: Point; current: Point }
  | { kind: "place"; start: Point; current: Point }
  | {
      kind: "move";
      ids: string[];
      startPointer: Point;
      startFrames: Record<string, DesignFrame>;
    }
  | {
      kind: "resize";
      id: string;
      edge: ResizeEdge;
      startPointer: Point;
      startFrame: DesignFrame;
      lockAspect?: boolean;
    }
  | {
      kind: "group-resize";
      ids: string[];
      edge: ResizeEdge;
      startPointer: Point;
      startFrames: Record<string, DesignFrame>;
      startBBox: DesignFrame;
    };

export type DesignFreeformCanvasProps = {
  doc: DesignDocument;
  blocks: DesignBlock[];
  dynamicCtx: DynamicTextContext;
  embedMaps: MapBlock[];
  embedAssets: PlaceholderBlock[];
  mapOverlays?: import("@/components/workspace/WorkspaceMapView").MapOverlay[];
  /** Live map UI — Design embeds mirror labels / crop. */
  showMapLabels?: boolean;
  hideOutsideStudyArea?: boolean;
  pageRef: RefObject<HTMLDivElement | null>;
  placeKind: PlaceKind | null;
  onCancelPlace: () => void;
  onPlace: (block: DesignBlock) => void;
  onChangeBlocks: (
    next: DesignBlock[] | ((prev: DesignBlock[]) => DesignBlock[]),
  ) => void;
  onToast: (msg: string) => void;
  mapAdjustId: string | null;
  onMapAdjustId: (id: string | null) => void;
  selectedIds: string[];
  onSelectedIds: (ids: string[]) => void;
  studyArea?: Record<string, unknown> | null;
  savedMapViews?: SavedMapView[];
  /** Workflow capture — hide selection chrome, keep content blocks. */
  exportModeForced?: boolean;
  /** Present / slideshow — hide editor chrome, no interaction. */
  presentMode?: boolean;
  /** Version History — view only, keep current zoom. */
  readOnly?: boolean;
  /** CSS-ease zoom changes (Presentation inspector open/close). */
  smoothZoom?: boolean;
  /**
   * Scale the page to stay fully visible in the current viewport (Presentation
   * inspector). Does not write `doc.view.zoom` — maps stay put.
   */
  containInViewport?: boolean;
  previewAssetRows?: Record<string, Record<string, unknown>[]>;
  /** Needed so chart embeds can load attributes when geojson isn't cached. */
  projectId?: string;
  /** Workflow preview row id — refit map embed when switching counties. */
  workflowCaptureKey?: string | null;
  workflowMapAutoFit?: boolean;
  /** Clipped layer geojson for Figure derived values. */
  geojsonByLayer?: Record<
    string,
    import("@/lib/layer-filter").FeatureCollection | undefined
  >;
  /** Active presentation slide chrome (bg / logo / banner). */
  slideChrome?: DesignSlide | null;
  /** Double-click figure/image opens the inspector. */
  onOpenAssetEdit?: (blockId: string) => void;
  /**
   * Editor uses array order for z-index (later = on top). Frame keeps auto
   * paint order (maps under content).
   */
  stackOrderMode?: "auto" | "stack";
  /** Project setting — browser spell check on text. Default true. */
  spellCheckEnabled?: boolean;
};

export function placeDefaultKey(kind: PlaceKind): string {
  if (kind.type === "text") return kind.role;
  if (kind.type === "map-chrome") return kind.chrome;
  if (kind.type === "asset-embed" && kind.kind === "stats") return "asset-embed-stats";
  if (kind.type === "asset-embed" && kind.kind === "variable") return "asset-embed-variable";
  if (kind.type === "shape") return `shape-${kind.shape}`;
  return kind.type;
}

export function buildPlacedBlock(kind: PlaceKind, frame: DesignFrame): DesignBlock {
  switch (kind.type) {
    case "text":
      return createTextBlock({ role: kind.role, frame });
    case "map-embed":
      return createMapEmbedBlock(kind.mapBlockId, frame, kind.camera, {
        sourceProjectId: kind.sourceProjectId,
        embedSnapshot: kind.embedSnapshot,
      });
    case "asset-embed": {
      const block = createAssetEmbedBlock(
        kind.kind,
        kind.sourceBlockId || `local-${kind.kind}`,
        frame,
        {
          ...(kind.title ? { title: kind.title } : {}),
          ...(kind.sourceProjectId != null
            ? { sourceProjectId: kind.sourceProjectId }
            : {}),
          ...(kind.embedSnapshot != null
            ? { embedSnapshot: kind.embedSnapshot }
            : {}),
          ...(kind.figureMode != null ? { figureMode: kind.figureMode } : {}),
          ...(kind.figureDerive != null
            ? { figureDerive: kind.figureDerive }
            : {}),
          ...(kind.variableLabel != null
            ? { variableLabel: kind.variableLabel }
            : {}),
          ...(kind.variableValue != null
            ? { variableValue: kind.variableValue }
            : {}),
        },
      );
      // Empty Media / Image frames are placeholders until an upload is bound.
      if (kind.kind === "snapshot" && !kind.sourceBlockId) {
        return {
          ...block,
          placeholder: true,
          placeholderHint: "Upload or pick an image",
          title: kind.title || "Media",
          sourceBlockId: "media-placeholder",
          uploadFileId: null,
        };
      }
      return block;
    }
    case "analysis-embed":
      return createAnalysisEmbedBlock(frame);
    case "map-chrome":
      return createMapChromeBlock(kind.chrome, kind.mapBlockId, frame);
    case "shape":
      return createShapeBlock(kind.shape, frame);
  }
}

function isFillablePlaceholder(block: DesignBlock): boolean {
  if (block.type === "map-embed") {
    return Boolean(block.placeholder) || !block.mapBlockId;
  }
  if (block.type === "asset-embed") {
    if (block.placeholder) return true;
    // Empty Media frame (no upload bound yet).
    if (block.kind === "snapshot" && !block.uploadFileId) return true;
  }
  return false;
}

function rectFromPoints(a: Point, b: Point): DesignFrame {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y) };
}

function rectsIntersect(a: DesignFrame, b: DesignFrame): boolean {
  return (
    a.x < b.x + b.width &&
    a.x + a.width > b.x &&
    a.y < b.y + b.height &&
    a.y + a.height > b.y
  );
}

function bboxOf(frames: DesignFrame[]): DesignFrame {
  if (!frames.length) return { x: 0, y: 0, width: 0, height: 0 };
  const minX = Math.min(...frames.map((f) => f.x));
  const minY = Math.min(...frames.map((f) => f.y));
  const maxX = Math.max(...frames.map((f) => f.x + f.width));
  const maxY = Math.max(...frames.map((f) => f.y + f.height));
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

function applyEdgeResize(
  orig: DesignFrame,
  edge: ResizeEdge,
  dx: number,
  dy: number,
): DesignFrame {
  let { x, y, width, height } = orig;
  if (edge.includes("e")) width = orig.width + dx;
  if (edge.includes("s")) height = orig.height + dy;
  if (edge.includes("w")) {
    width = orig.width - dx;
    x = orig.x + dx;
  }
  if (edge.includes("n")) {
    height = orig.height - dy;
    y = orig.y + dy;
  }
  if (width < MIN_BLOCK.w) {
    if (edge.includes("w")) x = orig.x + orig.width - MIN_BLOCK.w;
    width = MIN_BLOCK.w;
  }
  if (height < MIN_BLOCK.h) {
    if (edge.includes("n")) y = orig.y + orig.height - MIN_BLOCK.h;
    height = MIN_BLOCK.h;
  }
  return { x, y, width, height };
}

export function DesignFreeformCanvas(props: DesignFreeformCanvasProps) {
  const {
    doc,
    blocks,
    dynamicCtx,
    embedMaps,
    embedAssets,
    mapOverlays = [],
    showMapLabels = true,
    hideOutsideStudyArea = false,
    pageRef,
    placeKind,
    onPlace,
    onChangeBlocks,
    onToast,
    mapAdjustId,
    onMapAdjustId,
    selectedIds,
    onSelectedIds,
    studyArea = null,
    savedMapViews = [],
    exportModeForced = false,
    presentMode = false,
    readOnly = false,
    smoothZoom = false,
    containInViewport = false,
    previewAssetRows = {},
    projectId,
    workflowCaptureKey = null,
    workflowMapAutoFit = false,
    geojsonByLayer = {},
    slideChrome = null,
    onOpenAssetEdit,
    stackOrderMode = "auto",
    spellCheckEnabled = true,
  } = props;

  const view = doc.view;
  const pageW = doc.pageWidth;
  const pageH = doc.pageHeight;
  const inset = view.inset;
  const zoom = exportModeForced ? 1 : view.zoom;
  const paintSelectedIds =
    exportModeForced || presentMode || readOnly ? [] : selectedIds;
  const chromeHidden = exportModeForced || presentMode || readOnly;

  const containerRef = useRef<HTMLDivElement>(null);
  const [viewportSize, setViewportSize] = useState({ w: 0, h: 0 });
  let containScale = 1;
  if (containInViewport && !presentMode && !exportModeForced) {
    if (viewportSize.w >= 32 && viewportSize.h >= 32) {
      const scaledW = pageW * zoom;
      const scaledH = pageH * zoom;
      const availW =
        viewportSize.w - DESIGN_PRESENTATION_FIT_MARGIN_X_PX * 2;
      const availH =
        viewportSize.h - DESIGN_PRESENTATION_FIT_MARGIN_Y_PX * 2;
      if (scaledW >= 8 && scaledH >= 8) {
        const next = Math.min(1, availW / scaledW, availH / scaledH);
        if (Number.isFinite(next) && next > 0) containScale = next;
      }
    }
  }
  let presentCover = 0;
  if (presentMode && viewportSize.w >= 32 && viewportSize.h >= 32) {
    presentCover = fitDesignZoom(
      pageW,
      pageH,
      viewportSize.w,
      viewportSize.h,
      { margin: 0, mode: "cover" },
    );
  }
  const displayZoom = presentCover || zoom * containScale;
  const [drag, setDrag] = useState<DragState | null>(null);
  const [liveFrames, setLiveFrames] = useState<Record<string, DesignFrame> | null>(null);
  const [guides, setGuides] = useState<SnapGuide[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editWordAt, setEditWordAt] = useState<{
    x: number;
    y: number;
  } | null>(null);
  const [pendingRemoveIds, setPendingRemoveIds] = useState<string[] | null>(null);
  const pendingRemoveIdsRef = useLatestRef(pendingRemoveIds);
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number; ids: string[] } | null>(null);
  const dragRef = useLatestRef(drag);
  /** True once a move drag exceeds the click-slop threshold. */
  const moveDraggedRef = useRef(false);
  const liveFramesRef = useLatestRef(liveFrames);
  const commitEditingTextRef = useRef<(id: string, content: string) => void>(
    () => {},
  );
  /** Cached peer frames for the active drag (refreshed sparingly). */
  const snapPeersRef = useRef<DesignFrame[]>([]);
  const snapPeerAnchorRef = useRef<Point | null>(null);

  const localPoint = useCallback(
    (clientX: number, clientY: number): Point => {
      const el = pageRef.current;
      if (!el) return { x: 0, y: 0 };
      const rect = el.getBoundingClientRect();
      return {
        x: (clientX - rect.left) / displayZoom,
        y: (clientY - rect.top) / displayZoom,
      };
    },
    [pageRef, displayZoom],
  );

  const paintBlocks =
    doc.format === "frame" ? layoutFrameBlocks(blocks, pageW, pageH) : blocks;
  const laidFrames =
    doc.format === "frame"
      ? Object.fromEntries(paintBlocks.map((block) => [block.id, block.frame]))
      : null;

  const frameOf = useCallback(
    (block: DesignBlock): DesignFrame =>
      liveFrames?.[block.id] ?? laidFrames?.[block.id] ?? block.frame,
    [liveFrames, laidFrames],
  );

  function commitFrames(next: Record<string, DesignFrame>) {
    onChangeBlocks((prev) =>
      prev.map((b) => {
        const frame = next[b.id];
        if (!frame) return b;
        return { ...b, frame };
      }),
    );
  }

  function endDrag() {
    const d = dragRef.current;
    dragRef.current = null;
    setDrag(null);
    setGuides([]);
    snapPeerAnchorRef.current = null;
    snapPeersRef.current = [];
    if (!d) return;
    const frames = liveFramesRef.current;
    if (d.kind === "move") {
      const dragged = moveDraggedRef.current;
      moveDraggedRef.current = false;
      if (dragged && frames) {
        commitFrames(frames);
      } else if (!dragged && d.ids.length === 1) {
        const id = d.ids[0]!;
        const b = blocks.find((x) => x.id === id);
        if (b?.type === "text") setEditingId(id);
      }
    } else if (d.kind === "resize" || d.kind === "group-resize") {
      if (frames) commitFrames(frames);
    }
    setLiveFrames(null);
  }

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    // Measure the scrollport (parent), not this board — board grows with zoom
    // and would otherwise inflate viewportSize in a feedback loop.
    const scrollport =
      (el.closest("[data-design-viewport]") as HTMLElement | null) ||
      el.parentElement;
    const measure = () => {
      if (presentMode) {
        setViewportSize({ w: window.innerWidth, h: window.innerHeight });
        return;
      }
      const target = scrollport || el;
      setViewportSize({ w: target.clientWidth, h: target.clientHeight });
    };
    const timer = window.setTimeout(measure, 0);
    const ro = new ResizeObserver(measure);
    ro.observe(scrollport || el);
    window.addEventListener("resize", measure);
    return () => {
      window.clearTimeout(timer);
      ro.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [presentMode]);

  useLayoutEffect(() => {
    if (!containInViewport) return;
    const el = containerRef.current;
    if (!el) return;
    const scrollport =
      (el.closest("[data-design-viewport]") as HTMLElement | null) ||
      el.parentElement;
    const target = scrollport || el;
    const w = target.clientWidth;
    const h = target.clientHeight;
    if (w === viewportSize.w && h === viewportSize.h) return;
    setViewportSize({ w, h });
  }, [containInViewport, viewportSize.w, viewportSize.h]);

  /** Keep the page centered in the scrollport when zoom or dock width changes. */
  useEffect(() => {
    if (presentMode || exportModeForced) return;
    const el = containerRef.current;
    const sp =
      (el?.closest("[data-design-viewport]") as HTMLElement | null) ||
      el?.parentElement;
    if (!sp || !viewportSize.w) return;
    const scaledW = pageW * (exportModeForced ? 1 : displayZoom);
    const scaledH = pageH * (exportModeForced ? 1 : displayZoom);
    const marginX = 48;
    const boardW = Math.max(viewportSize.w, Math.ceil(scaledW + marginX * 2));
    const pageLeft = Math.max(marginX, Math.round((boardW - scaledW) / 2));
    const pageTop =
      scaledH + 16 < viewportSize.h
        ? Math.max(16, Math.round((viewportSize.h - scaledH) / 2))
        : 32;
    const left = Math.max(0, pageLeft + scaledW / 2 - sp.clientWidth / 2);
    const top = Math.max(0, pageTop + scaledH / 2 - sp.clientHeight / 2);
    const t = window.setTimeout(() => {
      if (containInViewport) {
        sp.scrollLeft = 0;
        sp.scrollTop = 0;
        return;
      }
      sp.scrollLeft = left;
      sp.scrollTop = top;
    }, 0);
    return () => window.clearTimeout(t);
  }, [
    presentMode,
    exportModeForced,
    containInViewport,
    displayZoom,
    viewportSize.w,
    viewportSize.h,
    pageW,
    pageH,
  ]);

  useEffect(() => {
    if (!editingId) return;
    if (!selectedIds.includes(editingId)) {
      const editId = editingId;
      const el = document.querySelector(
        `[data-block-id="${editId}"] [data-editable]`,
      ) as HTMLElement | null;
      const id = window.setTimeout(() => {
        if (el) {
          commitEditingTextRef.current(editId, el.textContent || "");
        } else {
          setEditingId(null);
        }
      }, 0);
      return () => window.clearTimeout(id);
    }
  }, [selectedIds, editingId]);

  useEffect(() => {
    if (!editingId) return;
    const id = editingId;
    function onDocDown(e: PointerEvent) {
      const target = e.target as HTMLElement | null;
      // Style / ribbon chrome — keep editing so align etc. don't wipe in-progress text
      if (target?.closest("[data-design-chrome]")) return;
      const el = document.querySelector(`[data-block-id="${id}"]`);
      if (el && el.contains(e.target as Node)) return;
      const editable = el?.querySelector(
        "[data-editable]",
      ) as HTMLElement | null;
      if (editable) {
        commitEditingText(id, editable.textContent || "");
      } else {
        setEditingId(null);
      }
    }
    window.addEventListener("pointerdown", onDocDown, true);
    return () => window.removeEventListener("pointerdown", onDocDown, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- editingId-driven
  }, [editingId]);

  useEffect(() => {
    if (!ctxMenu) return;
    function onDocClick() {
      setCtxMenu(null);
    }
    window.addEventListener("click", onDocClick);
    return () => window.removeEventListener("click", onDocClick);
  }, [ctxMenu]);

  function selectOnly(id: string) {
    onSelectedIds([id]);
  }

  function toggleSelect(id: string) {
    if (selectedIds.includes(id)) onSelectedIds(selectedIds.filter((i) => i !== id));
    else onSelectedIds([...selectedIds, id]);
  }

  function onPageBackgroundDown(e: ReactPointerEvent) {
    if (readOnly || editingId) return;
    const pt = localPoint(e.clientX, e.clientY);
    const captureEl = containerRef.current || (e.currentTarget as HTMLElement);
    if (placeKind) {
      captureEl.setPointerCapture(e.pointerId);
      setDrag({ kind: "place", start: pt, current: pt });
      return;
    }
    captureEl.setPointerCapture(e.pointerId);
    setDrag({ kind: "marquee", start: pt, current: pt });
  }

  function onPageBackgroundMove(e: ReactPointerEvent) {
    const d = dragRef.current;
    if (!d) return;
    const pt = localPoint(e.clientX, e.clientY);
    if (d.kind === "marquee") setDrag({ ...d, current: pt });
    else if (d.kind === "place") setDrag({ ...d, current: pt });
  }

  function onPageBackgroundUp() {
    const d = dragRef.current;
    if (!d) return;
    if (d.kind === "marquee") {
      const rect = rectFromPoints(d.start, d.current);
      if (rect.width > 4 || rect.height > 4) {
        const hits = blocks.filter((b) => rectsIntersect(rect, b.frame)).map((b) => b.id);
        onSelectedIds(hits);
      } else {
        onSelectedIds([]);
      }
    } else if (d.kind === "place" && placeKind) {
      const rect = rectFromPoints(d.start, d.current);
      const key = placeDefaultKey(placeKind);
      const def = PLACE_DEFAULTS[key] || { w: 240, h: 120 };
      let frame: DesignFrame;
      if (rect.width < 8 && rect.height < 8) {
        frame = {
          x: d.start.x - def.w / 2,
          y: d.start.y - def.h / 2,
          width: def.w,
          height: def.h,
        };
      } else {
        frame = {
          x: rect.x,
          y: rect.y,
          width: Math.max(MIN_BLOCK.w, rect.width),
          height: Math.max(MIN_BLOCK.h, rect.height),
        };
      }
      frame = clampFrameToInset(frame, pageW, pageH, inset);
      let placed = buildPlacedBlock(placeKind, frame);
      if (placed.type === "map-embed") {
        const cam =
          (placeKind.type === "map-embed" && placeKind.camera) ||
          cameraFromStudyArea(studyArea, {
            width: frame.width,
            height: frame.height,
          });
        if (cam) placed = { ...placed, camera: cam };
      }
      onPlace(placed);
    }
    setDrag(null);
  }

  function refreshSnapPeers(excludeIds: string[], around: DesignFrame) {
    const all = blocks
      .filter((b) => !excludeIds.includes(b.id))
      .map((b) => b.frame);
    snapPeersRef.current = nearbyPeers(around, all);
    snapPeerAnchorRef.current = {
      x: around.x + around.width / 2,
      y: around.y + around.height / 2,
    };
  }

  function maybeRefreshSnapPeers(excludeIds: string[], around: DesignFrame) {
    const anchor = snapPeerAnchorRef.current;
    if (!anchor) {
      refreshSnapPeers(excludeIds, around);
      return;
    }
    const cx = around.x + around.width / 2;
    const cy = around.y + around.height / 2;
    if (Math.hypot(cx - anchor.x, cy - anchor.y) >= SNAP_PEER_REFRESH_PX) {
      refreshSnapPeers(excludeIds, around);
    }
  }

  function beginMove(ids: string[], e: ReactPointerEvent) {
    if (ids.some((id) => blocks.find((b) => b.id === id)?.locked)) {
      onToast("Unlock To Move");
      return;
    }
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const startFrames: Record<string, DesignFrame> = {};
    for (const id of ids) {
      const b = blocks.find((x) => x.id === id);
      if (b) startFrames[id] = b.frame;
    }
    moveDraggedRef.current = false;
    if (ids.length === 1 && startFrames[ids[0]!]) {
      refreshSnapPeers(ids, startFrames[ids[0]!]!);
    } else {
      snapPeersRef.current = [];
      snapPeerAnchorRef.current = null;
    }
    setDrag({
      kind: "move",
      ids,
      startPointer: localPoint(e.clientX, e.clientY),
      startFrames,
    });
  }

  function beginResize(id: string, edge: ResizeEdge, e: ReactPointerEvent) {
    const b = blocks.find((x) => x.id === id);
    if (!b) return;
    if (b.locked) {
      onToast("Unlock To Resize");
      return;
    }
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    refreshSnapPeers([id], b.frame);
    setDrag({
      kind: "resize",
      id,
      edge,
      startPointer: localPoint(e.clientX, e.clientY),
      startFrame: b.frame,
      lockAspect: b.type === "map-chrome" && b.chrome === "legend",
    });
  }

  function beginGroupResize(ids: string[], edge: ResizeEdge, e: ReactPointerEvent) {
    if (ids.some((id) => blocks.find((b) => b.id === id)?.locked)) {
      onToast("Unlock To Resize");
      return;
    }
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const startFrames: Record<string, DesignFrame> = {};
    for (const id of ids) {
      const b = blocks.find((x) => x.id === id);
      if (b) startFrames[id] = b.frame;
    }
    setDrag({
      kind: "group-resize",
      ids,
      edge,
      startPointer: localPoint(e.clientX, e.clientY),
      startFrames,
      startBBox: bboxOf(Object.values(startFrames)),
    });
  }

  function onDragMove(e: ReactPointerEvent) {
    const d = dragRef.current;
    if (!d) return;
    const pt = localPoint(e.clientX, e.clientY);

    if (d.kind === "move") {
      const dx = pt.x - d.startPointer.x;
      const dy = pt.y - d.startPointer.y;
      if (Math.hypot(dx, dy) > 4) moveDraggedRef.current = true;
      // Still in click-slop — don't commit a visual nudge yet.
      if (!moveDraggedRef.current) return;
      const next: Record<string, DesignFrame> = {};
      let allGuides: SnapGuide[] = [];
      if (d.ids.length === 1) {
        const id = d.ids[0]!;
        const raw = {
          ...d.startFrames[id]!,
          x: d.startFrames[id]!.x + dx,
          y: d.startFrames[id]!.y + dy,
        };
        maybeRefreshSnapPeers(d.ids, raw);
        const snapped = snapFrameWithGuides(raw, {
          enabled: view.snap,
          gridSize: view.gridSize,
          pageW,
          pageH,
          inset,
          peers: snapPeersRef.current,
          peersAreNearby: true,
        });
        next[id] = snapped.frame;
        allGuides = snapped.guides;
      } else {
        for (const id of d.ids) {
          const f = d.startFrames[id]!;
          next[id] = clampFrameToInset(
            { ...f, x: f.x + dx, y: f.y + dy },
            pageW,
            pageH,
            inset,
          );
        }
      }
      setLiveFrames(next);
      setGuides(allGuides);
      return;
    }

    if (d.kind === "resize") {
      const dx = pt.x - d.startPointer.x;
      const dy = pt.y - d.startPointer.y;
      const raw = d.lockAspect
        ? applyAspectLockedResize(
            d.startFrame,
            d.edge,
            dx,
            dy,
            MIN_LEGEND_BLOCK,
          )
        : applyEdgeResize(d.startFrame, d.edge, dx, dy);
      if (d.lockAspect) {
        setLiveFrames({ [d.id]: raw });
        setGuides([]);
        return;
      }
      maybeRefreshSnapPeers([d.id], raw);
      const snapped = snapFrameWithGuides(raw, {
        enabled: view.snap,
        gridSize: view.gridSize,
        pageW,
        pageH,
        inset,
        peers: snapPeersRef.current,
        peersAreNearby: true,
      });
      setLiveFrames({ [d.id]: snapped.frame });
      setGuides(snapped.guides);
      return;
    }

    if (d.kind === "group-resize") {
      const dx = pt.x - d.startPointer.x;
      const dy = pt.y - d.startPointer.y;
      const bbox = d.startBBox;
      const resized = applyEdgeResize(bbox, d.edge, dx, dy);
      const scaleX = bbox.width > 0 ? resized.width / bbox.width : 1;
      const scaleY = bbox.height > 0 ? resized.height / bbox.height : 1;
      const next: Record<string, DesignFrame> = {};
      for (const id of d.ids) {
        const f = d.startFrames[id]!;
        const relX = f.x - bbox.x;
        const relY = f.y - bbox.y;
        next[id] = clampFrameToInset(
          {
            x: resized.x + relX * scaleX,
            y: resized.y + relY * scaleY,
            width: Math.max(MIN_BLOCK.w, f.width * scaleX),
            height: Math.max(MIN_BLOCK.h, f.height * scaleY),
          },
          pageW,
          pageH,
          inset,
        );
      }
      setLiveFrames(next);
      return;
    }
  }

  function onBlockPointerDown(block: DesignBlock, e: ReactPointerEvent) {
    if (readOnly) return;
    if ((e.target as HTMLElement).closest("[data-no-select]")) return;
    if (placeKind) return;
    // While adjusting a map, let MapLibre receive the event — do not start frame drag.
    if (
      mapAdjustId &&
      block.id === mapAdjustId &&
      block.type === "map-embed" &&
      !(e.target as HTMLElement).closest("[data-map-hit-overlay]")
    ) {
      return;
    }
    e.stopPropagation();
    const isEditableTarget = (e.target as HTMLElement).closest("[data-editable]");
    if (isEditableTarget) return;

    const additive = e.shiftKey || e.metaKey || e.ctrlKey;
    const wasSelected = selectedIds.includes(block.id);

    if (additive) {
      toggleSelect(block.id);
      return;
    }

    if (block.type === "text") {
      if (!wasSelected) selectOnly(block.id);
      if (block.locked) return;
      beginMove([block.id], e);
      return;
    }

    /** Layout placeholders: select only — click opens the fill menu; use grips to resize. */
    if (isFillablePlaceholder(block)) {
      if (!wasSelected) selectOnly(block.id);
      return;
    }

    const moveIds =
      wasSelected && selectedIds.length > 1 ? selectedIds : [block.id];
    if (!wasSelected) selectOnly(block.id);
    if (block.locked) return;
    if (block.type === "map-embed" && block.asBackground) return;
    if (
      block.type === "asset-embed" &&
      block.kind === "snapshot" &&
      block.asBackground
    ) {
      return;
    }
    beginMove(moveIds, e);
  }

  function onBlockContextMenu(block: DesignBlock, e: ReactMouseEvent) {
    if (readOnly) return;
    e.preventDefault();
    e.stopPropagation();
    const ids = selectedIds.includes(block.id) && selectedIds.length > 1 ? selectedIds : [block.id];
    onSelectedIds(ids);
    setCtxMenu({ x: e.clientX, y: e.clientY, ids });
  }

  function duplicateIds(ids: string[]) {
    const copies: DesignBlock[] = [];
    const idMap = new Set(ids);
    for (const b of blocks) {
      if (!idMap.has(b.id)) continue;
      if (b.type === "map-embed" && b.asBackground) {
        const restored = b.frameBeforeBackground;
        const d = PLACE_DEFAULTS["map-embed"]!;
        copies.push({
          ...structuredClone(b),
          id: `${b.type}-${Math.random().toString(36).slice(2, 9)}`,
          asBackground: false,
          frameBeforeBackground: null,
          locked: false,
          frame: {
            x: (restored?.x ?? 80) + 16,
            y: (restored?.y ?? 120) + 16,
            width: restored?.width ?? d.w,
            height: restored?.height ?? d.h,
          },
        });
        continue;
      }
      if (
        b.type === "asset-embed" &&
        b.kind === "snapshot" &&
        b.asBackground
      ) {
        const restored = b.frameBeforeBackground;
        const d = PLACE_DEFAULTS["asset-embed"]!;
        copies.push({
          ...structuredClone(b),
          id: `${b.type}-${Math.random().toString(36).slice(2, 9)}`,
          asBackground: false,
          frameBeforeBackground: null,
          locked: false,
          frame: {
            x: (restored?.x ?? 80) + 16,
            y: (restored?.y ?? 120) + 16,
            width: restored?.width ?? d.w,
            height: restored?.height ?? d.h,
          },
        });
        continue;
      }
      copies.push({
        ...structuredClone(b),
        id: `${b.type}-${Math.random().toString(36).slice(2, 9)}`,
        frame: { ...b.frame, x: b.frame.x + 16, y: b.frame.y + 16 },
        ...(b.type === "map-embed" ||
        (b.type === "asset-embed" && b.kind === "snapshot")
          ? { asBackground: false, frameBeforeBackground: null }
          : {}),
      });
    }
    onChangeBlocks((prev) => [...prev, ...copies]);
    onSelectedIds(copies.map((c) => c.id));
    onToast(copies.length > 1 ? "Elements Duplicated" : "Element Duplicated");
  }

  function deleteIds(ids: string[]) {
    pendingRemoveIdsRef.current = ids;
    setPendingRemoveIds(ids);
  }

  function confirmDeleteIds() {
    const ids = pendingRemoveIdsRef.current;
    if (!ids?.length) return;
    pendingRemoveIdsRef.current = null;
    setPendingRemoveIds(null);
    onChangeBlocks((prev) => prev.filter((b) => !ids.includes(b.id)));
    onSelectedIds(selectedIds.filter((id) => !ids.includes(id)));
    onToast(ids.length > 1 ? "Elements Removed" : "Element Removed");
  }

  function editText(id: string, content: string) {
    onChangeBlocks((prev) =>
      prev.map((b) => {
        if (b.id !== id || b.type !== "text") return b;
        const prior = normalizeWorkflowContent(b.content, b.spans);
        const spans = rematchWorkflowSpans(content, prior.spans);
        return {
          ...b,
          content,
          spans,
          placeholder: content ? false : b.placeholder,
          placeholderHint: content ? undefined : b.placeholderHint,
        };
      }),
    );
  }

  function commitEditingText(id: string, content: string) {
    editText(id, content);
    setEditingId(null);
  }

  useEffect(() => {
    commitEditingTextRef.current = commitEditingText;
  });

  function onCanvasKeyDown(e: ReactKeyboardEvent) {
    const target = e.target as HTMLElement;
    if (target.closest("[data-editable]")) return;
    if (e.key === "Escape" && mapAdjustId) {
      e.preventDefault();
      onMapAdjustId(null);
      return;
    }
    if (!selectedIds.length) return;
    if (matchDeleteSelection(e.nativeEvent)) {
      e.preventDefault();
      deleteIds(selectedIds);
      return;
    }
    if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.key)) {
      if (mapAdjustId && selectedIds.includes(mapAdjustId)) return;
      e.preventDefault();
      const step = e.shiftKey ? 10 : 1;
      const dx = e.key === "ArrowLeft" ? -step : e.key === "ArrowRight" ? step : 0;
      const dy = e.key === "ArrowUp" ? -step : e.key === "ArrowDown" ? step : 0;
      onChangeBlocks((prev) =>
        prev.map((b) =>
          selectedIds.includes(b.id)
            ? {
                ...b,
                frame: clampFrameToInset(
                  { ...b.frame, x: b.frame.x + dx, y: b.frame.y + dy },
                  pageW,
                  pageH,
                  inset,
                ),
              }
            : b,
        ),
      );
      return;
    }
  }

  const marqueeRect = drag?.kind === "marquee" ? rectFromPoints(drag.start, drag.current) : null;
  const placeRect = drag?.kind === "place" ? rectFromPoints(drag.start, drag.current) : null;
  const selectedBlocks = blocks.filter((b) => paintSelectedIds.includes(b.id));
  const groupBBox = selectedBlocks.length > 1 ? bboxOf(selectedBlocks.map((b) => frameOf(b))) : null;

  /** Background maps/images under everything; Editor `stack` still keeps bg at bottom. */
  const paintOrder =
    stackOrderMode === "stack"
      ? [...paintBlocks]
          .map((block, index) => ({
            block,
            index,
            area: Math.max(1, block.frame.width * block.frame.height),
            isMap: block.type === "map-embed",
            isBackground:
              (block.type === "map-embed" && Boolean(block.asBackground)) ||
              (block.type === "asset-embed" &&
                block.kind === "snapshot" &&
                Boolean(block.asBackground)),
          }))
          .sort((a, b) => {
            if (a.isBackground !== b.isBackground)
              return a.isBackground ? -1 : 1;
            return a.index - b.index;
          })
      : [...paintBlocks]
          .map((block, index) => ({
            block,
            index,
            area: Math.max(1, block.frame.width * block.frame.height),
            isMap: block.type === "map-embed",
            isBackground:
              (block.type === "map-embed" && Boolean(block.asBackground)) ||
              (block.type === "asset-embed" &&
                block.kind === "snapshot" &&
                Boolean(block.asBackground)),
          }))
          .sort((a, b) => {
            if (a.isBackground !== b.isBackground)
              return a.isBackground ? -1 : 1;
            if (a.isMap !== b.isMap) return a.isMap ? -1 : 1;
            if (b.area !== a.area) return b.area - a.area;
            return a.index - b.index;
          });

  function onPasteboardDown(e: ReactPointerEvent) {
    if (readOnly || editingId) return;
    if ((e.target as HTMLElement).closest("[data-block-id]")) return;
    if ((e.target as HTMLElement).closest("[data-design-chrome]")) return;
    if ((e.target as HTMLElement).closest("[data-no-select]")) return;
    onPageBackgroundDown(e);
  }

  const pageTop = (() => {
    const scaledH = pageH * displayZoom;
    if (viewportSize.h <= 0) return presentMode ? 0 : 32;
    // Present: cover-fill, centered (may overflow / clip).
    if (presentMode) {
      return Math.round((viewportSize.h - scaledH) / 2);
    }
    if (scaledH + 16 < viewportSize.h) {
      return Math.max(16, Math.round((viewportSize.h - scaledH) / 2));
    }
    return 32;
  })();

  // In-flow board size so overflow-auto can pan both axes when zoomed.
  // Absolute+translate centering alone does not create left-side scroll range,
  // and opening the docked inspector shrinks the viewport further.
  const marginX = containInViewport
    ? DESIGN_PRESENTATION_FIT_MARGIN_X_PX
    : 48;
  const scaledW = pageW * displayZoom;
  const scaledH = pageH * displayZoom;
  const boardW = Math.max(
    viewportSize.w || 0,
    Math.ceil(scaledW + marginX * 2),
  );
  const boardH = Math.max(
    viewportSize.h || 0,
    Math.ceil(scaledH + pageTop + 48),
  );
  const pageLeft =
    viewportSize.w > 0
      ? Math.max(marginX, Math.round((boardW - scaledW) / 2))
      : marginX;

  return (
    <div
      ref={containerRef}
      tabIndex={0}
      onKeyDown={chromeHidden ? undefined : onCanvasKeyDown}
      className={`relative outline-none ${
        presentMode ? "h-full min-h-full w-full overflow-hidden" : ""
      }`}
      onPointerDown={chromeHidden ? undefined : onPasteboardDown}
      onPointerMove={chromeHidden ? undefined : onPageBackgroundMove}
      onPointerUp={chromeHidden ? undefined : onPageBackgroundUp}
      onPointerCancel={() => {
        setDrag(null);
        setLiveFrames(null);
        setGuides([]);
      }}
      style={{
        cursor: chromeHidden
          ? "default"
          : placeKind
            ? "crosshair"
            : drag?.kind === "marquee"
              ? "crosshair"
              : "default",
        background: presentMode ? "#000000" : undefined,
        ...(presentMode
          ? {}
          : {
              width: boardW,
              height: boardH,
              minWidth: "100%",
              minHeight: "100%",
            }),
      }}
    >
      {/* Page sits centered on an in-flow board so both axes scroll when zoomed */}
      <div
        className="pointer-events-none absolute origin-top-left"
        style={
          presentMode
            ? {
                top: pageTop,
                left: "50%",
                width: pageW * displayZoom,
                height: pageH * displayZoom,
                transform: "translateX(-50%)",
              }
            : {
                top: pageTop,
                left: pageLeft,
                width: pageW * displayZoom,
                height: pageH * displayZoom,
              }
        }
      >
        <div
          className={`absolute top-0 left-0 origin-top-left ${
            chromeHidden ? "pointer-events-none" : "pointer-events-auto"
          }`}
          style={{
            width: pageW,
            height: pageH,
            transform: `scale(${displayZoom})`,
          }}
        >
          <div
            ref={pageRef}
            data-design-page
            data-design-export-canvas
            className="relative bg-white"
            style={{
              width: pageW,
              height: pageH,
              background:
                slideChrome?.backgroundColor || view.pageColor || "#ffffff",
              cursor: placeKind ? "crosshair" : "default",
              boxShadow: "0 1px 3px rgba(0,0,0,0.06)",
            }}
          >
          <SlideChromeOverlays
            slide={slideChrome}
            pageW={pageW}
            pageH={pageH}
            layer="background"
          />
          {view.showGrid && !chromeHidden ? (
            <div
              data-export-hide
              className="pointer-events-none absolute inset-0"
              style={{
                backgroundImage:
                  "linear-gradient(to right, rgba(0,0,0,0.045) 1px, transparent 1px), linear-gradient(to bottom, rgba(0,0,0,0.045) 1px, transparent 1px)",
                backgroundSize: `${view.gridSize}px ${view.gridSize}px`,
              }}
              aria-hidden
            />
          ) : null}
          {view.showMargins && !chromeHidden ? (
            <div
              data-export-hide
              className="pointer-events-none absolute border border-dashed border-zinc-200/90"
              style={{ inset }}
              aria-hidden
            />
          ) : null}

          {blocks.length === 0 && !placeKind && !chromeHidden ? (
            <div
              data-export-hide
              className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-1 text-center"
            >
              <p className="text-[12px] font-medium text-zinc-400">Blank Canvas</p>
              <p className="max-w-[220px] text-[10.5px] text-zinc-400">
                Use Insert And Map To Place Charts, Text, And Legend…
              </p>
            </div>
          ) : null}

          {paintOrder.map(({ block }, paintIndex) => {
            const asBackground =
              (block.type === "map-embed" && Boolean(block.asBackground)) ||
              (block.type === "asset-embed" &&
                block.kind === "snapshot" &&
                Boolean(block.asBackground));
            const paintFrame = asBackground
              ? { x: 0, y: 0, width: pageW, height: pageH }
              : frameOf(block);
            return (
            <BlockView
              key={block.id}
              block={
                asBackground
                  ? { ...block, frame: paintFrame, locked: true }
                  : block
              }
              designBlocks={blocks}
              frame={paintFrame}
              frameTemplate={doc.format === "frame"}
              zIndex={paintIndex + 1}
              selected={paintSelectedIds.includes(block.id)}
              soleSelected={
                paintSelectedIds.length === 1 && paintSelectedIds[0] === block.id
              }
              editing={editingId === block.id}
              dynamicCtx={dynamicCtx}
              embedMaps={embedMaps}
              embedAssets={embedAssets}
              mapOverlays={mapOverlays}
              showMapLabels={showMapLabels}
              hideOutsideStudyArea={hideOutsideStudyArea}
              mapAdjustActive={mapAdjustId === block.id}
              onMapAdjustId={onMapAdjustId}
              studyArea={studyArea}
              savedMapViews={savedMapViews.filter(
                (v) => v.mapBlockId === (block.type === "map-embed" ? block.mapBlockId : ""),
              )}
              onApplyMapCamera={(camera) => {
                onChangeBlocks((prev) =>
                  prev.map((b) =>
                    b.id === block.id && b.type === "map-embed"
                      ? { ...b, camera }
                      : b,
                  ),
                );
              }}
              onToggleLock={() => {
                if (asBackground) return;
                onChangeBlocks((prev) =>
                  prev.map((b) =>
                    b.id === block.id ? { ...b, locked: !b.locked } : b,
                  ),
                );
              }}
              onPointerDown={(e) => onBlockPointerDown(block, e)}
              onContextMenu={(e) => onBlockContextMenu(block, e)}
              onStartMoveGrip={(e) =>
                beginMove(selectedIds.includes(block.id) && selectedIds.length > 1 ? selectedIds : [block.id], e)
              }
              onStartResize={(edge, e) => beginResize(block.id, edge, e)}
              onEnterEdit={(pt) => {
                setEditWordAt(pt || null);
                setEditingId(block.id);
              }}
              selectWordAt={editingId === block.id ? editWordAt : null}
              onOpenAssetEdit={() => onOpenAssetEdit?.(block.id)}
              onEditText={(content) => editText(block.id, content)}
              onPatchBlock={(patch) => {
                onChangeBlocks((prev) =>
                  prev.map((b) =>
                    b.id === block.id ? ({ ...b, ...patch } as DesignBlock) : b,
                  ),
                );
              }}
              onDragMove={onDragMove}
              onDragEnd={endDrag}
              previewAssetRows={previewAssetRows}
              projectId={projectId}
              workflowCaptureKey={workflowCaptureKey}
              workflowMapAutoFit={workflowMapAutoFit}
              geojsonByLayer={geojsonByLayer}
              spellCheckEnabled={spellCheckEnabled}
            />
            );
          })}

          <SlideChromeOverlays
            slide={slideChrome}
            pageW={pageW}
            pageH={pageH}
            layer="foreground"
          />

          {groupBBox ? (
            <div
              data-export-hide
              className="pointer-events-none absolute z-50 overflow-visible rounded border border-dashed border-[var(--accent)]"
              style={{ left: groupBBox.x, top: groupBBox.y, width: groupBBox.width, height: groupBBox.height }}
            >
              {RESIZE_HANDLES.filter((h) => ["nw", "ne", "sw", "se"].includes(h.edge)).map((h) => (
                <div
                  key={h.edge}
                  data-export-hide
                  data-no-select
                  className={`pointer-events-auto absolute z-30 size-3 rounded-sm border border-[var(--accent)] bg-white shadow-sm ${h.cls}`}
                  style={{ cursor: h.cursor }}
                  onPointerDown={(e) => beginGroupResize(selectedIds, h.edge, e)}
                  onPointerMove={onDragMove}
                  onPointerUp={endDrag}
                  onPointerCancel={endDrag}
                />
              ))}
            </div>
          ) : null}

          {guides.map((g, i) => (
            <div
              key={i}
              data-export-hide
              className="pointer-events-none absolute bg-[var(--accent)]/70"
              style={
                g.orientation === "v"
                  ? { left: g.pos, top: 0, width: 1, height: pageH }
                  : { top: g.pos, left: 0, height: 1, width: pageW }
              }
            />
          ))}

          {marqueeRect ? (
            <div
              data-export-hide
              className="pointer-events-none absolute border border-[var(--accent)] bg-[var(--accent)]/10"
              style={{
                left: marqueeRect.x,
                top: marqueeRect.y,
                width: marqueeRect.width,
                height: marqueeRect.height,
              }}
            />
          ) : null}

          {placeRect && (placeRect.width > 8 || placeRect.height > 8) ? (
            <div
              data-export-hide
              className="pointer-events-none absolute border-2 border-[var(--accent)] bg-[var(--accent)]/10"
              style={{
                left: placeRect.x,
                top: placeRect.y,
                width: placeRect.width,
                height: placeRect.height,
              }}
            />
          ) : null}
          </div>
        </div>
      </div>

      {ctxMenu ? (
        <div
          className="fixed z-[90] min-w-[10.5rem] rounded-md border border-zinc-200 bg-white py-1 text-[11px] shadow-lg"
          style={{ left: ctxMenu.x, top: ctxMenu.y }}
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            className="flex w-full cursor-pointer items-center gap-2 px-2.5 py-1.5 text-left text-zinc-700 hover:bg-zinc-50"
            onClick={() => {
              duplicateIds(ctxMenu.ids);
              setCtxMenu(null);
            }}
          >
            <Copy className="size-3.5 text-zinc-500" strokeWidth={1.75} />
            Duplicate
          </button>
          {stackOrderMode === "stack" && ctxMenu.ids.length === 1 ? (
            <>
              <button
                type="button"
                className="flex w-full cursor-pointer items-center px-2.5 py-1.5 text-left text-zinc-700 hover:bg-zinc-50"
                onClick={() => {
                  const id = ctxMenu.ids[0]!;
                  onChangeBlocks((prev) => reorderDesignBlock(prev, id, "up"));
                  setCtxMenu(null);
                }}
              >
                Move Up
              </button>
              <button
                type="button"
                className="flex w-full cursor-pointer items-center px-2.5 py-1.5 text-left text-zinc-700 hover:bg-zinc-50"
                onClick={() => {
                  const id = ctxMenu.ids[0]!;
                  onChangeBlocks((prev) => reorderDesignBlock(prev, id, "down"));
                  setCtxMenu(null);
                }}
              >
                Move Down
              </button>
              <button
                type="button"
                className="flex w-full cursor-pointer items-center px-2.5 py-1.5 text-left text-zinc-700 hover:bg-zinc-50"
                onClick={() => {
                  const id = ctxMenu.ids[0]!;
                  onChangeBlocks((prev) =>
                    reorderDesignBlock(prev, id, "front"),
                  );
                  setCtxMenu(null);
                }}
              >
                Bring to Front
              </button>
              <button
                type="button"
                className="flex w-full cursor-pointer items-center px-2.5 py-1.5 text-left text-zinc-700 hover:bg-zinc-50"
                onClick={() => {
                  const id = ctxMenu.ids[0]!;
                  onChangeBlocks((prev) =>
                    reorderDesignBlock(prev, id, "back"),
                  );
                  setCtxMenu(null);
                }}
              >
                Send to Back
              </button>
            </>
          ) : null}
          <button
            type="button"
            className="flex w-full cursor-pointer items-center gap-2 px-2.5 py-1.5 text-left text-red-600 hover:bg-red-50"
            onClick={() => {
              deleteIds(ctxMenu.ids);
              setCtxMenu(null);
            }}
          >
            <Trash2 className="size-3.5" strokeWidth={1.75} />
            Remove
          </button>
        </div>
      ) : null}

      <DesignConfirmDialog
        open={Boolean(pendingRemoveIds?.length)}
        title={
          pendingRemoveIds && pendingRemoveIds.length > 1
            ? "Remove Elements"
            : "Remove Element"
        }
        message="This removes it from the page."
        confirmLabel="Remove"
        onConfirm={confirmDeleteIds}
        onCancel={() => {
          pendingRemoveIdsRef.current = null;
          setPendingRemoveIds(null);
        }}
      />
    </div>
  );
}

function BlockView({
  block,
  designBlocks,
  frame,
  zIndex,
  selected,
  soleSelected,
  editing,
  dynamicCtx,
  embedMaps,
  embedAssets,
  mapOverlays = [],
  showMapLabels = true,
  hideOutsideStudyArea = false,
  mapAdjustActive,
  onMapAdjustId,
  studyArea,
  onApplyMapCamera,
  onToggleLock,
  onPointerDown,
  onContextMenu,
  onStartMoveGrip,
  onStartResize,
  onEnterEdit,
  onOpenAssetEdit,
  onEditText,
  onPatchBlock,
  onDragMove,
  onDragEnd,
  previewAssetRows = {},
  projectId,
  workflowCaptureKey = null,
  workflowMapAutoFit = false,
  geojsonByLayer = {},
  spellCheckEnabled = true,
  selectWordAt = null,
  frameTemplate = false,
}: {
  block: DesignBlock;
  designBlocks: DesignBlock[];
  frame: DesignFrame;
  zIndex: number;
  selected: boolean;
  soleSelected: boolean;
  editing: boolean;
  dynamicCtx: DynamicTextContext;
  embedMaps: MapBlock[];
  embedAssets: PlaceholderBlock[];
  mapOverlays?: import("@/components/workspace/WorkspaceMapView").MapOverlay[];
  showMapLabels?: boolean;
  hideOutsideStudyArea?: boolean;
  mapAdjustActive: boolean;
  onMapAdjustId: (id: string | null) => void;
  studyArea: Record<string, unknown> | null;
  savedMapViews: SavedMapView[];
  onApplyMapCamera: (camera: { center: [number, number]; zoom: number }) => void;
  onToggleLock: () => void;
  onPointerDown: (e: ReactPointerEvent) => void;
  onContextMenu: (e: ReactMouseEvent) => void;
  onStartMoveGrip: (e: ReactPointerEvent) => void;
  onStartResize: (edge: ResizeEdge, e: ReactPointerEvent) => void;
  onEnterEdit: (pt?: { x: number; y: number }) => void;
  selectWordAt?: { x: number; y: number } | null;
  onOpenAssetEdit?: () => void;
  onEditText: (content: string) => void;
  onPatchBlock?: (patch: Partial<DesignBlock>) => void;
  onDragMove: (e: ReactPointerEvent) => void;
  onDragEnd: () => void;
  previewAssetRows?: Record<string, Record<string, unknown>[]>;
  projectId?: string;
  workflowCaptureKey?: string | null;
  workflowMapAutoFit?: boolean;
  geojsonByLayer?: Record<
    string,
    import("@/lib/layer-filter").FeatureCollection | undefined
  >;
  spellCheckEnabled?: boolean;
  frameTemplate?: boolean;
}) {
  const ringClass = selectionRingClass(
    block.type,
    block.type === "map-chrome" ? block.chrome : undefined,
  );
  const asBackground =
    (block.type === "map-embed" && Boolean(block.asBackground)) ||
    (block.type === "asset-embed" &&
      block.kind === "snapshot" &&
      Boolean(block.asBackground));
  const locked = Boolean(block.locked) || asBackground;

  // Selection chrome (lock / resize) sits half outside the frame — keep the
  // outer shell overflow-visible so handles aren't clipped. Clip visuals on
  // the inner content wrapper instead (legend, map embed, assets, etc.).
  const outerCursor =
    block.type === "text"
      ? editing
        ? "cursor-text"
        : locked
          ? "cursor-default"
          : "cursor-grab active:cursor-grabbing"
      : mapAdjustActive
        ? ""
        : "cursor-default";

  return (
    <div
      data-block-id={block.id}
      data-presence-focus={selected ? "1" : undefined}
      data-design-export-overlay={
        block.type !== "map-embed" ? "" : undefined
      }
      className={`absolute overflow-visible select-none ${!selected ? "hover:ring-1 hover:ring-zinc-300" : ""} ${outerCursor}`}
      style={{
        left: frame.x,
        top: frame.y,
        width: frame.width,
        height: frame.height,
        zIndex: selected ? Math.max(zIndex, 40) : zIndex,
        // While adjusting, pass pointer events through to MapLibre except chrome handles.
        pointerEvents: mapAdjustActive ? "none" : undefined,
      }}
      onPointerDown={mapAdjustActive ? undefined : onPointerDown}
      onPointerMove={mapAdjustActive ? undefined : onDragMove}
      onPointerUp={mapAdjustActive ? undefined : onDragEnd}
      onPointerCancel={mapAdjustActive ? undefined : onDragEnd}
      onContextMenu={onContextMenu}
      onKeyDown={(e) => {
        if (block.type === "text" && soleSelected && !editing && (e.key === "Enter" || e.key === " ")) {
          e.preventDefault();
          onEnterEdit();
        }
      }}
      onDoubleClick={(e) => {
        if (block.type === "text" && !editing) {
          e.stopPropagation();
          e.preventDefault();
          onEnterEdit({ x: e.clientX, y: e.clientY });
          return;
        }
        if (
          block.type === "asset-embed" &&
          (block.kind === "stats" ||
            block.kind === "variable" ||
            block.kind === "snapshot")
        ) {
          e.stopPropagation();
          e.preventDefault();
          onOpenAssetEdit?.();
        }
      }}
      tabIndex={-1}
    >
      <div
        className={`relative h-full w-full ${
          block.type === "text" || block.type === "map-chrome"
            ? "overflow-visible"
            : "overflow-hidden"
        }`}
        style={{ pointerEvents: mapAdjustActive ? "auto" : undefined }}
      >
        <BlockContent
          block={block}
          frame={frame}
          designBlocks={designBlocks}
          editing={editing}
          dynamicCtx={dynamicCtx}
          embedMaps={embedMaps}
          embedAssets={embedAssets}
          mapOverlays={mapOverlays}
          showMapLabels={showMapLabels}
          hideOutsideStudyArea={hideOutsideStudyArea}
          mapAdjustActive={mapAdjustActive}
          onMapAdjustId={onMapAdjustId}
          studyArea={studyArea}
          previewAssetRows={previewAssetRows}
          projectId={projectId}
          workflowCaptureKey={workflowCaptureKey}
          workflowMapAutoFit={workflowMapAutoFit}
          geojsonByLayer={geojsonByLayer}
          onCameraCommit={
            block.type === "map-embed" ? onApplyMapCamera : undefined
          }
          onEditText={onEditText}
          onPatchBlock={onPatchBlock}
          onOpenAssetEdit={onOpenAssetEdit}
          spellCheckEnabled={spellCheckEnabled}
          selectWordAt={selectWordAt}
          frameTemplate={frameTemplate}
        />
      </div>

      {/* Hit overlay: select / move the Design block — removed while adjusting. */}
      {block.type === "map-embed" &&
      !mapAdjustActive &&
      !isFillablePlaceholder(block) ? (
        <div
          data-map-hit-overlay
          className={`absolute inset-0 z-[1] ${
            locked ? "cursor-default" : "cursor-grab active:cursor-grabbing"
          }`}
          onPointerDown={onPointerDown}
          onPointerMove={onDragMove}
          onPointerUp={onDragEnd}
          onPointerCancel={onDragEnd}
          onContextMenu={onContextMenu}
        />
      ) : null}

      {selected ? (
        <div
          data-export-hide
          className={`pointer-events-none absolute inset-0 z-[2] ring-2 ring-offset-1 ${ringClass}`}
          aria-hidden
        />
      ) : null}

      {selected ? (
        <>
          {!asBackground && block.type !== "text" ? (
          <button
            type="button"
            data-export-hide
            data-no-select
            className={`absolute top-0 right-0 z-30 flex size-5 translate-x-1/2 -translate-y-1/2 cursor-pointer items-center justify-center rounded-sm border bg-white shadow-sm ${
              locked
                ? "border-[var(--accent)] text-[var(--accent)]"
                : "border-zinc-300 text-zinc-500 hover:border-zinc-400 hover:text-zinc-800"
            }`}
            style={{ pointerEvents: "auto" }}
            title={locked ? "Unlock position" : "Lock position"}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              onToggleLock();
            }}
          >
            {locked ? (
              <Lock className="size-2.5" strokeWidth={2} />
            ) : (
              <LockOpen className="size-2.5" strokeWidth={2} />
            )}
          </button>
          ) : null}
          {!locked ? (
            <>
              <div
                data-export-hide
                data-no-select
                className="absolute top-1/2 left-0 z-30 flex size-4 -translate-x-1/2 -translate-y-1/2 cursor-move items-center justify-center rounded-sm border border-[var(--accent)] bg-white text-[var(--accent)] shadow-sm"
                style={{ pointerEvents: "auto" }}
                onPointerDown={(e) => onStartMoveGrip(e)}
                onPointerMove={onDragMove}
                onPointerUp={onDragEnd}
                onPointerCancel={onDragEnd}
                title="Move"
              >
                <GripVertical className="size-3" strokeWidth={1.75} />
              </div>
              {RESIZE_HANDLES.map((h) => (
                <div
                  key={h.edge}
                  data-export-hide
                  data-no-select
                  className={`absolute z-30 size-3 rounded-sm border border-[var(--accent)] bg-white shadow-sm ${h.cls}`}
                  style={{ cursor: h.cursor, pointerEvents: "auto" }}
                  onPointerDown={(e) => onStartResize(h.edge, e)}
                  onPointerMove={onDragMove}
                  onPointerUp={onDragEnd}
                  onPointerCancel={onDragEnd}
                />
              ))}
            </>
          ) : null}
        </>
      ) : null}
    </div>
  );
}

function EditableTextBlock({
  initial,
  style,
  onCommit,
  spellCheckEnabled = true,
  selectWordAt = null,
}: {
  initial: string;
  style: CSSProperties;
  onCommit: (content: string) => void;
  spellCheckEnabled?: boolean;
  selectWordAt?: { x: number; y: number } | null;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useNativeSpellcheck(ref, spellCheckEnabled !== false);

  function selectAll() {
    const el = ref.current;
    if (!el) return;
    applyEditableClickSelect(el, { clientX: 0, clientY: 0, detail: 3 });
  }

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.textContent = initial;
    el.focus();
    if (selectWordAt) {
      applyEditableClickSelect(el, {
        clientX: selectWordAt.x,
        clientY: selectWordAt.y,
        detail: 2,
      });
    } else {
      selectAll();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- mount-only seed of the editable
  }, []);

  return (
    <div
      ref={ref}
      data-editable
      contentEditable
      spellCheck={spellCheckEnabled}
      lang="en-US"
      suppressContentEditableWarning
      className="w-full outline-none"
      style={{ ...style, overflow: "visible", height: "auto", minHeight: "100%" }}
      onPointerDown={(e) => {
        e.stopPropagation();
        if (e.detail >= 2) e.preventDefault();
      }}
      onMouseUp={(e) => {
        if (e.detail < 2) return;
        e.preventDefault();
        e.stopPropagation();
        applyEditableClickSelect(e.currentTarget, e);
      }}
      onClick={(e) => {
        if (e.detail < 2) return;
        e.preventDefault();
        e.stopPropagation();
        applyEditableClickSelect(e.currentTarget, e);
      }}
      onDoubleClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        applyEditableClickSelect(e.currentTarget, e);
      }}
      onKeyDown={(e) => {
        e.stopPropagation();
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "a") {
          e.preventDefault();
          selectAll();
        }
      }}
      onBlur={(e) => onCommit(e.currentTarget.textContent || "")}
    />
  );
}

function BlockContent({
  block,
  frame,
  designBlocks = [],
  editing,
  dynamicCtx,
  embedMaps,
  embedAssets,
  mapOverlays = [],
  showMapLabels = true,
  hideOutsideStudyArea = false,
  mapAdjustActive,
  studyArea,
  onCameraCommit,
  onEditText,
  onPatchBlock,
  onOpenAssetEdit,
  previewAssetRows = {},
  projectId,
  workflowCaptureKey = null,
  workflowMapAutoFit = false,
  geojsonByLayer = {},
  spellCheckEnabled = true,
  selectWordAt = null,
  frameTemplate = false,
}: {
  block: DesignBlock;
  frame: DesignFrame;
  designBlocks?: DesignBlock[];
  editing: boolean;
  dynamicCtx: DynamicTextContext;
  embedMaps: MapBlock[];
  embedAssets: PlaceholderBlock[];
  mapOverlays?: import("@/components/workspace/WorkspaceMapView").MapOverlay[];
  showMapLabels?: boolean;
  hideOutsideStudyArea?: boolean;
  mapAdjustActive: boolean;
  onMapAdjustId: (id: string | null) => void;
  studyArea?: Record<string, unknown> | null;
  onCameraCommit?: (camera: { center: [number, number]; zoom: number }) => void;
  onEditText: (content: string) => void;
  onPatchBlock?: (patch: Partial<DesignBlock>) => void;
  onOpenAssetEdit?: () => void;
  previewAssetRows?: Record<string, Record<string, unknown>[]>;
  projectId?: string;
  workflowCaptureKey?: string | null;
  workflowMapAutoFit?: boolean;
  geojsonByLayer?: Record<
    string,
    import("@/lib/layer-filter").FeatureCollection | undefined
  >;
  spellCheckEnabled?: boolean;
  selectWordAt?: { x: number; y: number } | null;
  frameTemplate?: boolean;
}) {
  if (block.type === "text") {
    const vAlign = block.verticalAlign ?? "top";
    const justifyContent =
      vAlign === "middle" ? "center" : vAlign === "bottom" ? "flex-end" : "flex-start";
    const textStyle: CSSProperties = {
      fontFamily: fontStack(block.fontFamily),
      fontSize: designFontSizeCssPx(block.fontSize, 14),
      fontWeight: block.fontWeight ?? 400,
      fontStyle: block.fontStyle ?? "normal",
      textDecoration: block.underline ? "underline" : "none",
      color: block.color ?? "#18181b",
      textAlign: block.align ?? "left",
      lineHeight: block.lineHeight ?? 1.3,
      paddingLeft: block.indent ? block.indent * 16 : undefined,
      background: block.background ?? undefined,
      border: block.border ?? undefined,
      whiteSpace: "pre-wrap",
      overflow:
        block.role === "title" || block.role === "heading" ? "hidden" : "visible",
      width: "100%",
    };
    const boxStyle: CSSProperties = {
      ...textStyle,
      display: "flex",
      flexDirection: "column",
      justifyContent,
      /** Stretch full width so textAlign (not flex alignItems) controls left/center/right. */
      alignItems: "stretch",
      width: "100%",
      height: "100%",
    };
    const normalized = normalizeWorkflowContent(block.content, block.spans);
    if (editing) {
      return (
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            justifyContent,
            alignItems: "stretch",
            width: "100%",
            height: "100%",
          }}
        >
          <EditableTextBlock
            key={`${block.id}-edit`}
            initial={normalized.content}
            style={textStyle}
            onCommit={onEditText}
            spellCheckEnabled={spellCheckEnabled}
            selectWordAt={selectWordAt}
          />
        </div>
      );
    }
    const placeholderByRole: Record<string, string> = {
      title: "Click to add title",
      heading: "Click to add title",
      subheading: "Click to add subtitle",
      paragraph: "Click to add text",
      caption: "Click to add caption",
    };
    if (!normalized.content) {
      return (
        <div
          className="h-full w-full border border-dashed border-zinc-300/80 bg-zinc-50/40 px-2 text-zinc-400"
          style={{
            ...boxStyle,
            color: undefined,
            background: undefined,
            border: undefined,
          }}
        >
          {block.placeholderHint ||
            placeholderByRole[block.role] ||
            "Click to add text"}
        </div>
      );
    }
    return (
      <div style={boxStyle}>
        {renderDesignTextNodes(normalized.content, {
          spans: normalized.spans,
          ctx: dynamicCtx,
        })}
      </div>
    );
  }

  if (block.type === "map-embed") {
    if (block.placeholder || !block.mapBlockId) {
      return (
        <MapPlaceholderFill
          hint={block.placeholderHint || "Click to add map"}
          embedMaps={embedMaps}
          studyArea={studyArea}
          frame={block.frame}
          onFill={(patch) => onPatchBlock?.(patch)}
        />
      );
    }
    const mapBlock =
      (resolveDesignMapBlock(block, embedMaps) as MapBlock | null) || null;
    return (
      <div className="relative h-full w-full overflow-hidden bg-zinc-100">
        <DesignMapEmbedPreview
          key={workflowCaptureKey || block.id}
          mapBlock={mapBlock}
          camera={block.camera}
          studyArea={studyArea}
          overlays={mapOverlays}
          showLabels={showMapLabels}
          hideOutsideStudyArea={hideOutsideStudyArea}
          interactive={mapAdjustActive}
          onCameraCommit={onCameraCommit}
          captureSessionKey={workflowCaptureKey}
          autoFitStudyArea={workflowMapAutoFit}
          className="absolute inset-0 h-full w-full"
        />
      </div>
    );
  }

  if (block.type === "asset-embed") {
    return (
      <AssetEmbedPreview
        block={block}
        embedAssets={embedAssets}
        dynamicCtx={dynamicCtx}
        previewAssetRows={previewAssetRows}
        projectId={projectId}
        geojsonByLayer={geojsonByLayer}
        mapOverlays={mapOverlays}
        onPatchBlock={onPatchBlock}
        onOpenAssetEdit={onOpenAssetEdit}
      />
    );
  }

  if (block.type === "shape") {
    return <ShapeBlockPreview block={block} />;
  }

  if (block.type === "analysis-embed") {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center gap-0.5 rounded border border-zinc-200 bg-white text-[10.5px] text-zinc-400">
        <span className="font-medium text-zinc-500">{block.label || "Analysis"}</span>
        <span>Result summary embed</span>
      </div>
    );
  }

  if (block.type === "map-chrome") {
    const mapEmbed = designBlocks.find(
      (b) =>
        b.type === "map-embed" &&
        b.mapBlockId === block.mapBlockId,
    );
    const mapBlock =
      (mapEmbed && mapEmbed.type === "map-embed"
        ? (resolveDesignMapBlock(mapEmbed, embedMaps) as MapBlock | null)
        : embedMaps.find((m) => m.id === block.mapBlockId)) || null;
    const camera =
      mapEmbed && mapEmbed.type === "map-embed" ? mapEmbed.camera : null;
    if (block.chrome === "legend") {
      const legendOptions = (block.chromeOptions || {}) as Partial<LegendOptions>;
      const liveResize =
        frame.width !== block.frame.width || frame.height !== block.frame.height;
      return (
        <DesignLegendPreview
          mapBlock={mapBlock}
          mapTitle={mapBlock?.title}
          variant={block.variant}
          options={legendOptions}
          overlays={mapOverlays}
          projectId={projectId}
          scaleToFrame
          hugGrow={frameTemplate}
          onVisualSize={(width, height) => {
            if (liveResize) return;
            const next = hugLegendToFrame(block.frame, width, height, {
              grow: frameTemplate,
            });
            if (!next) return;
            if (!legendFrameNeedsHug(block.frame, next.width, next.height)) {
              return;
            }
            onPatchBlock?.({
              frame: { ...block.frame, width: next.width, height: next.height },
            });
          }}
        />
      );
    }
    const chromeOptions = block.chromeOptions || {};
    const creditsText =
      frameTemplate && block.chrome === "credits"
        ? frameCreditsText(
            (chromeOptions as { text?: string }).text,
            mapOverlays
              .filter(
                (ov) =>
                  ov.mapBlockId === block.mapBlockId &&
                  ov.visible !== false &&
                  ov.kind !== "markers",
              )
              .map((ov) => ov.sourceLine),
          )
        : null;
    return (
      <MapChromeRender
        kind={block.chrome}
        variant={block.variant}
        options={
          creditsText != null ? { ...chromeOptions, text: creditsText } : chromeOptions
        }
        mapTitle={mapBlock?.title}
        camera={camera}
        frameWidth={block.frame.width}
      />
    );
  }

  return (
    <div className="flex h-full w-full items-center justify-center rounded border border-zinc-200 bg-white text-[10px] text-zinc-400">
      {block.type}
    </div>
  );
}

function MapPlaceholderFill({
  hint,
  embedMaps,
  studyArea,
  frame,
  onFill,
}: {
  hint: string;
  embedMaps: MapBlock[];
  studyArea?: Record<string, unknown> | null;
  frame: DesignFrame;
  onFill: (patch: Partial<DesignBlock>) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div
      className="relative flex h-full w-full cursor-pointer flex-col items-center justify-center gap-1 border border-dashed border-emerald-300/80 bg-emerald-50/40 text-[11px] text-emerald-700/70"
      onClick={(e) => {
        e.stopPropagation();
        setOpen(true);
      }}
    >
      <span className="font-medium">Map</span>
      <span>{hint}</span>
      <PlaceholderFillMenu
        open={open}
        onClose={() => setOpen(false)}
        title="Choose Map"
        emptyLabel="No map blocks on the board yet. Add a map on the Map tab first."
        options={embedMaps.map((m) => ({
          id: m.id,
          label: m.title || "Map",
        }))}
        onPick={(id) => {
          const camera =
            cameraFromStudyArea(studyArea || null, {
              width: frame.width,
              height: frame.height,
            }) || null;
          onFill({
            mapBlockId: id,
            placeholder: false,
            placeholderHint: undefined,
            camera,
          } as Partial<DesignBlock>);
        }}
      />
    </div>
  );
}

function AssetPlaceholderFill({
  kind,
  label,
  hint,
  options,
  emptyLabel,
  onPick,
  onConfigure,
}: {
  kind: string;
  label: string;
  hint: string;
  options: { id: string; label: string }[];
  emptyLabel: string;
  onPick: (id: string) => void;
  /** For figure / empty image — open inspector instead of a list. */
  onConfigure?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const needsPicker = kind === "chart" || kind === "table" || kind === "snapshot";

  return (
    <div
      className="relative flex h-full w-full cursor-pointer flex-col items-center justify-center gap-1 border border-dashed border-zinc-300 bg-zinc-50/50 text-[11px] text-zinc-400"
      onClick={(e) => {
        e.stopPropagation();
        if (needsPicker) setOpen(true);
        else onConfigure?.();
      }}
    >
      <span className="font-medium text-zinc-500">{label}</span>
      <span>{hint}</span>
      {needsPicker ? (
        <PlaceholderFillMenu
          open={open}
          onClose={() => setOpen(false)}
          title={`Choose ${label}`}
          emptyLabel={emptyLabel}
          options={options}
          onPick={onPick}
          footer={
            kind === "snapshot" && onConfigure ? (
              <button
                type="button"
                className="mt-0.5 w-full border-t border-zinc-100 px-2.5 py-1.5 text-left text-[11px] text-[var(--accent)] hover:bg-zinc-50"
                onClick={(e) => {
                  e.stopPropagation();
                  setOpen(false);
                  onConfigure();
                }}
              >
                Open image settings…
              </button>
            ) : null
          }
        />
      ) : null}
    </div>
  );
}

function AssetEmbedPreview({
  block,
  embedAssets,
  dynamicCtx,
  previewAssetRows = {},
  projectId,
  geojsonByLayer = {},
  mapOverlays = [],
  onPatchBlock,
  onOpenAssetEdit,
}: {
  block: Extract<DesignBlock, { type: "asset-embed" }>;
  embedAssets: PlaceholderBlock[];
  dynamicCtx: DynamicTextContext;
  previewAssetRows?: Record<string, Record<string, unknown>[]>;
  projectId?: string;
  geojsonByLayer?: Record<
    string,
    import("@/lib/layer-filter").FeatureCollection | undefined
  >;
  mapOverlays?: import("@/components/workspace/WorkspaceMapView").MapOverlay[];
  onPatchBlock?: (patch: Partial<DesignBlock>) => void;
  onOpenAssetEdit?: () => void;
}) {
  const source = resolveDesignAssetSource(block, embedAssets) as
    | PlaceholderBlock
    | null
    | undefined;
  const chartSource =
    source && source.type === "chart" ? (source as ChartBlock) : null;
  const tableSource =
    source && source.type === "table" ? (source as TableBlock) : null;
  const figureSource =
    source && source.type === "figure" ? source : null;
  const correlationMeta =
    chartSource?.chartConfig?.meta?.kind === "correlation"
      ? chartSource.chartConfig.meta
      : null;
  const title =
    block.title ||
    (correlationMeta ? correlationFieldPair(correlationMeta) : null) ||
    (source && "title" in source ? source.title : undefined) ||
    block.kind;
  const kindLabel: Record<DesignAssetEmbedKind, string> = {
    chart: "Chart",
    table: "Table",
    snapshot: "Image",
    variable: "Figure",
    stats: "Figure",
  };

  const previewRows =
    (block.sourceBlockId && previewAssetRows[block.sourceBlockId]) || null;

  if (block.placeholder) {
    const label =
      block.kind === "stats" || block.kind === "variable"
        ? "Figure"
        : block.kind === "snapshot"
          ? "Image"
          : kindLabel[block.kind];
    const charts = embedAssets.filter((a) => a.type === "chart");
    const tables = embedAssets.filter((a) => a.type === "table");
    const images = projectId
      ? listProjectUploads(projectId).filter((e) => e.kind === "image")
      : [];

    if (block.kind === "chart") {
      return (
        <AssetPlaceholderFill
          kind="chart"
          label={label}
          hint={block.placeholderHint || "Click to add chart"}
          emptyLabel="No chart assets on the board yet. Save a chart from Quick Analysis or the Attribute Table first."
          options={charts.map((a) => ({
            id: a.id,
            label: a.title || "Chart",
          }))}
          onPick={(id) => {
            const a = charts.find((c) => c.id === id);
            const chart = a && a.type === "chart" ? (a as ChartBlock) : null;
            const isCorr = chart?.chartConfig?.meta?.kind === "correlation";
            onPatchBlock?.({
              sourceBlockId: id,
              title: a && "title" in a ? a.title : block.title,
              chartType: isCorr
                ? "scatter"
                : chart?.chartConfig?.chartType ||
                  chart?.chartType ||
                  undefined,
              showLegend: isCorr ? false : block.showLegend,
              placeholder: false,
              placeholderHint: undefined,
            } as Partial<DesignBlock>);
          }}
        />
      );
    }
    if (block.kind === "table") {
      return (
        <AssetPlaceholderFill
          kind="table"
          label={label}
          hint={block.placeholderHint || "Click to add table"}
          emptyLabel="No table assets on the board yet."
          options={tables.map((a) => ({
            id: a.id,
            label: a.title || "Table",
          }))}
          onPick={(id) => {
            const a = tables.find((t) => t.id === id);
            onPatchBlock?.({
              sourceBlockId: id,
              title: a && "title" in a ? a.title : block.title,
              placeholder: false,
              placeholderHint: undefined,
            } as Partial<DesignBlock>);
          }}
        />
      );
    }
    if (block.kind === "snapshot") {
      return (
        <AssetPlaceholderFill
          kind="snapshot"
          label={label}
          hint={block.placeholderHint || "Upload or pick an image"}
          emptyLabel="Upload an image (PNG, JPEG, WebP, GIF), then pick it here."
          options={images.map((img) => ({
            id: img.id,
            label: img.filename || "Image",
          }))}
          onConfigure={onOpenAssetEdit}
          onPick={(id) => {
            const img = images.find((i) => i.id === id);
            onPatchBlock?.({
              sourceBlockId: id,
              uploadFileId: id,
              title: img?.filename || "Media",
              placeholder: false,
              placeholderHint: undefined,
            } as Partial<DesignBlock>);
          }}
        />
      );
    }
    return (
      <AssetPlaceholderFill
        kind={block.kind}
        label={label}
        hint={block.placeholderHint || `Click to add ${label.toLowerCase()}`}
        emptyLabel=""
        options={[]}
        onPick={() => {}}
        onConfigure={() => {
          onPatchBlock?.({
            placeholder: false,
            placeholderHint: undefined,
          } as Partial<DesignBlock>);
          onOpenAssetEdit?.();
        }}
      />
    );
  }

  // Empty Media frame without placeholder flag — still show dashed fill UI.
  if (
    block.kind === "snapshot" &&
    !block.uploadFileId &&
    !block.placeholder
  ) {
    const images = projectId
      ? listProjectUploads(projectId).filter((e) => e.kind === "image")
      : [];
    return (
      <AssetPlaceholderFill
        kind="snapshot"
        label="Media"
        hint="Upload or pick an image"
        emptyLabel="Upload an image, then pick it here."
        options={images.map((img) => ({
          id: img.id,
          label: img.filename || "Image",
        }))}
        onConfigure={onOpenAssetEdit}
        onPick={(id) => {
          const img = images.find((i) => i.id === id);
          onPatchBlock?.({
            sourceBlockId: id,
            uploadFileId: id,
            title: img?.filename || "Media",
            placeholder: false,
            placeholderHint: undefined,
          } as Partial<DesignBlock>);
        }}
      />
    );
  }

  if (
    block.kind === "stats" ||
    block.kind === "variable" ||
    block.kind === "snapshot"
  ) {
    return (
      <div className="h-full w-full overflow-hidden rounded border border-zinc-200 bg-white">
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
    <div className="flex h-full w-full flex-col overflow-hidden rounded border border-zinc-200 bg-white">
      {/* Tables keep a label strip; charts use the centered ChartRenderer title. */}
      {block.showTitle !== false && block.kind === "table" ? (
        <div className="flex items-center gap-1 border-b border-zinc-100 px-2 py-1 text-[10px] font-medium text-zinc-600">
          <span className="truncate">{title}</span>
        </div>
      ) : null}
      <div className="flex flex-1 items-center justify-center overflow-hidden p-1.5">
        {block.kind === "chart" && chartSource ? (
          <DesignLiveChart
            block={chartSource}
            embed={block}
            frameW={block.frame.width}
            frameH={block.frame.height}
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
            {(block.seriesColors || ["#7c6bc7", "#0ea5e9", "#10b981", "#f59e0b"]).map((c, i) => (
              <div
                key={i}
                className="flex-1 rounded-t-sm"
                style={{ height: `${30 + ((i * 17) % 55)}%`, background: c }}
              />
            ))}
          </div>
        ) : block.kind === "table" ? (
          tableSource ? (
            <DesignLiveTableFromLayer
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
            <div className="w-full space-y-1">
              {[0, 1, 2].map((i) => (
                <div key={i} className="h-2 w-full rounded-sm bg-zinc-100" style={{ opacity: 1 - i * 0.2 }} />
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

function DesignLiveChart({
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
  embed?: DesignAssetEmbedBlock | null;
  frameW: number;
  frameH: number;
  previewRows?: Record<string, unknown>[] | null;
  projectId?: string;
  geojson?: import("@/lib/layer-filter").FeatureCollection | undefined;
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
    // Always recompute correlation from the same rows the scatter uses
    // (preview rows, clipped geojson, or attributes fetch).
    previewRows: rows,
  });
  const built = buildChartFromRows(rows, chartType, config, style);

  return (
    <div
      className="contents"
      data-design-asset-ready={ready ? "1" : "0"}
    >
      <ChartRenderer
        chart={built}
        style={style}
        loading={!ready && !rows.length}
        width={Math.max(120, frameW - 8)}
        height={Math.max(80, frameH - 8)}
      />
    </div>
  );
}

function DesignLiveTableFromLayer({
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
  geojson?: import("@/lib/layer-filter").FeatureCollection | undefined;
  previewRows?: Record<string, unknown>[] | null;
  snapshotRows?: Record<string, unknown>[] | null;
  selectionCriteria?: import("@/lib/workspace-board").TableRowSelectionCriteria;
  visibleFields?: string[];
  layout?: import("@/lib/workspace-board").TableLayout;
  propertyOrientation?: import("@/lib/workspace-board").TablePropertyOrientation;
  embed?: DesignAssetEmbedBlock | null;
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
