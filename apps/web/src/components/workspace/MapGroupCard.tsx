"use client";

import { useEffect, useRef, useState } from "react";
import {
  Check,
  ChevronDown,
  Copy,
  Eye,
  EyeOff,
  Grid3x3,
  GripVertical,
  Info,
  Loader2,
  LocateFixed,
  LogOut,
  Map as MapIcon,
  MapPin,
  MoreVertical,
  Palette,
  PanelRight,
  Pencil,
  FileJson,
  FileText,
  Globe,
  Image,
  ScrollText,
  Settings,
  Shuffle,
  Sigma,
  Table2,
  Trash2,
  Wrench,
  RefreshCw,
} from "lucide-react";

import { LiveBadge } from "@/components/catalog/LiveBadge";
import { LiveRefreshCaption } from "@/components/catalog/LiveRefreshCaption";
import { StudyBoundaryIcon } from "@/components/catalog/StudyBoundaryIcon";
import {
  BlockActionsMenu,
  type BlockMenuItem,
} from "@/components/workspace/BlockActionsMenu";
import { StudyBoundaryDetailsDialog } from "@/components/workspace/DetailsDialogs";
import { CoordinateInfoDialog } from "@/components/workspace/LayerCoordinateDialogs";
import { computeBoundaryStats } from "@/lib/geo-stats";
import { humanLayerMessage } from "@/lib/layer-lifecycle";
import { isImageProjectLayer, isRasterProjectLayer, isViewportTileLayer, type ProjectLayer } from "@/lib/projects";
import {
  footprintOnStack,
  softenFootprintFill,
  VIEWPORT_TILE_HUES,
  viewportTileStyleForPaint,
} from "@/lib/viewport-tiles";
import { mapUsesCarto } from "@/lib/map-block-settings";
import type { MapBlock } from "@/lib/workspace-board";
import { boardCardZIndex } from "@/lib/workspace-board";
import { BOARD_BLOCK_SELECTED } from "@/lib/board-viewport";
import { stackFromMap } from "@/lib/workspace-actions";

type Lod = "fast" | "detail" | "full";

/** Running percent for the layer whose save or clip request is open. Starts at 0. */
function layerPrepPercent(
  elapsedMs: number,
  phase: "adding" | "clipping",
): number {
  const seconds = Math.max(0, elapsedMs / 1000);
  const cap = phase === "adding" ? 35 : 92;
  const rate = phase === "adding" ? 1.4 : 0.35;
  return Math.round(cap * (1 - Math.exp(-seconds * rate)));
}

/**
 * Banner percent for this map: each layer in the batch has equal weight.
 * Finished layers are 100, the one in flight uses its running percent, and
 * layers still waiting are 0.
 */
function batchClipPercent(
  done: number,
  total: number,
  activePercent: number,
): number {
  const count = Math.max(1, total);
  const finished = Math.max(0, Math.min(done, count));
  const active = finished < count ? activePercent : 0;
  return Math.min(99, Math.round((finished * 100 + active) / count));
}

function RasterOpacityRow({
  title,
  opacity,
  onChange,
}: {
  title: string;
  opacity: number;
  onChange: (opacity: number) => void;
}) {
  const [open, setOpen] = useState(false);
  const pct = Math.round(Math.min(1, Math.max(0, opacity)) * 100);
  return (
    <div
      data-interactive
      className="flex min-w-0 flex-1 items-center gap-1"
      onPointerDown={(e) => e.stopPropagation()}
    >
      <button
        type="button"
        data-interactive
        aria-expanded={open}
        aria-label={open ? "Hide opacity" : "Show opacity"}
        onClick={() => setOpen((v) => !v)}
        className="inline-flex shrink-0 items-center gap-0.5 rounded py-0.5 pr-1 text-[9px] font-medium text-zinc-400 hover:bg-zinc-50 hover:text-zinc-600"
      >
        <ChevronDown
          className={`size-3 transition ${open ? "" : "-rotate-90"}`}
          strokeWidth={1.75}
        />
        Opacity
      </button>
      {open ? (
        <>
          <input
            type="range"
            min={0}
            max={100}
            step={1}
            value={pct}
            aria-label={`Opacity for ${title}`}
            onChange={(e) => onChange(Number(e.target.value) / 100)}
            className="h-2 w-16 cursor-pointer appearance-none bg-transparent [&::-moz-range-thumb]:h-2 [&::-moz-range-thumb]:w-2 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-0 [&::-moz-range-thumb]:bg-teal-800 [&::-moz-range-track]:h-0.5 [&::-moz-range-track]:rounded-full [&::-moz-range-track]:bg-zinc-200 [&::-webkit-slider-runnable-track]:h-0.5 [&::-webkit-slider-runnable-track]:rounded-full [&::-webkit-slider-runnable-track]:bg-zinc-200 [&::-webkit-slider-thumb]:mt-[-3px] [&::-webkit-slider-thumb]:h-2 [&::-webkit-slider-thumb]:w-2 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-teal-800"
          />
          <span className="w-6 shrink-0 text-right text-[9px] tabular-nums text-zinc-500">
            {pct}%
          </span>
        </>
      ) : null}
    </div>
  );
}

type Props = {
  map: MapBlock;
  projectId: string;
  selected?: boolean;
  /** Parent draws a shared outline (map + attached results unit). */
  suppressSelectionRing?: boolean;
  /**
   * Flush left pane of an analysis block. A normal map never sets this.
   */
  analysisHost?: boolean;
  /** @deprecated Analysis blocks use analysisHost. Kept so old call sites compile. */
  coupleAttached?: boolean;
  /** Drives the left map view — visual only, does not raise z-index. */
  active?: boolean;
  dropTarget?: boolean;
  /** Board-drag hover over a stack row with Alt held — show Swap affordance. */
  swapTargetLayerId?: string | null;
  clipBusy: boolean;
  /** Batch progress for the map banner, e.g. "Adding 1 of 15 · 2%". */
  clipLabel?: string | null;
  /** Layers in this map's batch whose save or clip has already finished. */
  clipDone?: number | null;
  /** Layers in this map's batch, including the one in flight and those waiting. */
  clipTotal?: number | null;
  /** Whether the active row is still saving onto the project or already clipping. */
  clipPhase?: "adding" | "clipping" | null;
  /** The layer whose request is in flight. Waiting rows stay at 0%. */
  clipActiveLayerId?: string | null;
  /** Overlap (and other analysis) percent while the run is open on this block. */
  runPercent?: number | null;
  menuOpen: boolean;
  onToggleMenu: () => void;
  basemapOpen: boolean;
  onToggleBasemap: () => void;
  onToggleVisibility: (projectLayerId: string) => void;
  onBasemapChange: (name: string) => void;
  onReorderStack: (projectLayerId: string, where: "front" | "back") => void;
  onCycleStack: (where: "front" | "back") => void;
  onMoveStackLayer: (projectLayerId: string, toIndex: number) => void;
  onLayerOpacity: (projectLayerId: string, opacity: number) => void;
  layerOpacity: Record<string, number>;
  /** Close-Up unless this layer id is "wide" on this map card. */
  rasterRender?: Record<string, "close" | "wide">;
  onSetRasterRender?: (
    projectLayerId: string,
    mode: "close" | "wide",
  ) => void;
  onDeriveLayer: (projectLayerId: string, title: string) => void;
  onRemoveMap: () => void;
  onOpenTable: (projectLayerId: string, title: string) => void;
  onQuickAnalysis: (projectLayerId: string, title: string) => void;
  onRetryClip?: (projectLayerId: string) => void;
  onRefreshLive?: (projectLayerId: string) => void;
  refreshLiveBusyIds?: ReadonlySet<string>;
  onDuplicateMap: () => void;
  onPatchMap: (patch: Partial<MapBlock>) => void;
  /** Open the centered Publish Map pane. */
  onPublishMap: () => void;
  onExportGeoJson: () => void;
  onExportImage: (format: "png" | "pdf") => void;
  /** Commit a new map title (inline edit). */
  onRenameMap: (title: string) => void;
  stackMenuId: string | null;
  onStackMenu: (id: string) => void;
  onCloseStackMenu: () => void;
  onSymbology: (projectLayerId: string) => void;
  onAddMarker: (projectLayerId: string, title: string) => void;
  onToggleMarkers: (projectLayerId: string) => void;
  onEject: (projectLayerId: string, title: string) => void;
  /** Keep the layer on this map and add a separate layer card beside it. */
  onDuplicateLayer: (projectLayerId: string, title: string) => void;
  onRemoveFromStack: (projectLayerId: string) => void;
  onRenameLayer: (projectLayerId: string) => void;
  /** Open catalog Source Inspect for the original source. */
  onSourceMetadata: (projectLayerId: string) => void;
  onSetDisplayLod: (projectLayerId: string, lod: Lod) => void;
  /** Click the layer name to frame that layer in the map. */
  onFocusLayer?: (projectLayerId: string) => void;
  displayLodByLayer: Record<string, Lod>;
  showMapLabels: boolean;
  hideOutsideStudyArea: boolean;
  showStudyAreaBoundary: boolean;
  onToggleMapLabels: () => void;
  onToggleHideOutside: () => void;
  onToggleStudyAreaBoundary: () => void;
  hasStudyArea?: boolean;
  studyAreaGeom?: Record<string, unknown> | null;
  onToast?: (msg: string) => void;
  overlayStatus?: Record<string, "loading" | "ready" | "empty" | "error">;
  overlayErrors?: Record<string, string>;
  projectLayers?: ProjectLayer[];
  /** Visible large layers on the selected map whose detail tiles are still loading. */
  detailLoadingLayerIds?: ReadonlySet<string>;
};

export function MapGroupCard({
  map,
  projectId,
  selected,
  suppressSelectionRing = false,
  analysisHost = false,
  coupleAttached = false,
  active = false,
  dropTarget,
  swapTargetLayerId = null,
  clipBusy,
  clipLabel = null,
  clipDone = null,
  clipTotal = null,
  clipPhase = null,
  clipActiveLayerId = null,
  runPercent = null,
  menuOpen,
  onToggleMenu,
  basemapOpen,
  onToggleBasemap,
  onToggleVisibility,
  onBasemapChange,
  onReorderStack: _onReorderStack,
  onCycleStack: _onCycleStack,
  onMoveStackLayer,
  onLayerOpacity,
  layerOpacity,
  rasterRender = {},
  onSetRasterRender,
  onDeriveLayer,
  onRemoveMap,
  onOpenTable,
  onQuickAnalysis,
  onRetryClip,
  onRefreshLive,
  refreshLiveBusyIds,
  onDuplicateMap,
  onPatchMap,
  onPublishMap,
  onExportGeoJson,
  onExportImage,
  onRenameMap,
  stackMenuId,
  onStackMenu,
  onCloseStackMenu,
  onSymbology,
  onAddMarker,
  onToggleMarkers,
  onEject,
  onDuplicateLayer,
  onRemoveFromStack,
  onRenameLayer,
  onSourceMetadata,
  onSetDisplayLod,
  onFocusLayer,
  displayLodByLayer,
  showMapLabels,
  hideOutsideStudyArea,
  showStudyAreaBoundary,
  onToggleMapLabels,
  onToggleHideOutside,
  onToggleStudyAreaBoundary,
  hasStudyArea,
  studyAreaGeom = null,
  onToast,
  overlayStatus = {},
  overlayErrors = {},
  projectLayers = [],
}: Props) {
  void _onReorderStack;
  void _onCycleStack;
  const stack = stackFromMap(map);
  const tileLayerIds = new Set(
    projectLayers
      .filter((layer) => isViewportTileLayer(layer) && !isRasterProjectLayer(layer))
      .map((layer) => layer.id),
  );
  /** Study Area · Boundary footer — collapsed by default. */
  const [studyAreaOpen, setStudyAreaOpen] = useState(false);
  const [hueMenuId, setHueMenuId] = useState<string | null>(null);
  const [boundaryDetailsOpen, setBoundaryDetailsOpen] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [titleDraft, setTitleDraft] = useState(map.title);
  const titleInputRef = useRef<HTMLInputElement>(null);
  const [coordLayer, setCoordLayer] = useState<{ id: string; title: string } | null>(
    null,
  );
  const [dragId, setDragId] = useState<string | null>(null);
  const [dropIndicator, setDropIndicator] = useState<{
    index: number;
    edge: "before" | "after";
  } | null>(null);
  const dragIdRef = useRef<string | null>(null);
  const dropIndicatorRef = useRef<{
    index: number;
    edge: "before" | "after";
  } | null>(null);

  const raised =
    menuOpen ||
    Boolean(stackMenuId?.startsWith(`${map.id}::`)) ||
    studyAreaOpen ||
    Boolean(dragId);
  void basemapOpen;
  void onToggleBasemap;
  void onBasemapChange;
  useEffect(() => {
    if (!renaming) return;
    const el = titleInputRef.current;
    if (!el) return;
    el.focus();
    el.select();
  }, [renaming]);

  function commitRename() {
    const next = titleDraft.trim();
    setRenaming(false);
    if (!next || next === map.title) {
      setTitleDraft(map.title);
      return;
    }
    onRenameMap(next);
  }

  function cancelRename() {
    setTitleDraft(map.title);
    setRenaming(false);
  }

  useEffect(() => {
    dragIdRef.current = dragId;
  }, [dragId]);

  useEffect(() => {
    dropIndicatorRef.current = dropIndicator;
  }, [dropIndicator]);

  useEffect(() => {
    if (!dragId) return;
    function finishDrag() {
      const id = dragIdRef.current;
      const indicator = dropIndicatorRef.current;
      if (id && indicator) {
        const fromIndex = stack.findIndex((e) => e.projectLayerId === id);
        if (fromIndex >= 0) {
          let toIndex =
            indicator.edge === "before" ? indicator.index : indicator.index + 1;
          if (fromIndex < toIndex) toIndex -= 1;
          if (toIndex !== fromIndex) {
            onMoveStackLayer(id, toIndex);
          }
        }
      }
      setDragId(null);
      setDropIndicator(null);
    }
    function onUp() {
      finishDrag();
    }
    function onCancel() {
      setDragId(null);
      setDropIndicator(null);
    }
    document.addEventListener("pointerup", onUp);
    document.addEventListener("pointercancel", onCancel);
    return () => {
      document.removeEventListener("pointerup", onUp);
      document.removeEventListener("pointercancel", onCancel);
    };
  }, [dragId, onMoveStackLayer, stack]);

  function overlayMenuItems(
    projectLayerId: string,
    title: string,
    status: string | undefined,
  ): BlockMenuItem[] {
    const hasData =
      status === "ready" ||
      Boolean(projectLayers.find((l) => l.id === projectLayerId)?.feature_count);
    const pl = projectLayers.find((l) => l.id === projectLayerId);
    const raster = isRasterProjectLayer(pl);
    const sourceId = pl?.catalog_source_id || null;
    const lod = displayLodByLayer[projectLayerId] || "fast";
    const large = isViewportTileLayer(pl);
    const items: BlockMenuItem[] = raster
      ? [
          {
            label: "Render",
            icon: <Grid3x3 className="size-3.5" />,
            keepOpen: true,
            onClick: () => undefined,
            submenu: [
              {
                label: "Close-Up (most accurate)",
                icon:
                  (rasterRender[projectLayerId] || "close") !== "wide" ? (
                    <Check className="size-3.5" />
                  ) : undefined,
                onClick: () => onSetRasterRender?.(projectLayerId, "close"),
              },
              {
                label: "Wide View",
                icon:
                  rasterRender[projectLayerId] === "wide" ? (
                    <Check className="size-3.5" />
                  ) : undefined,
                onClick: () => onSetRasterRender?.(projectLayerId, "wide"),
              },
            ],
          },
        ]
      : [
      {
        label: "Symbology",
        icon: <Palette className="size-3.5" />,
        onClick: () => onSymbology(projectLayerId),
      },
      {
        label: "Attribute Table",
        icon: <Table2 className="size-3.5" />,
        disabled: !hasData,
        disabledReason: "Clip layer to study area first",
        onClick: () => onOpenTable(projectLayerId, title),
      },
    ];
    if (!raster && large) {
      items.push({
        label: "Map Detail",
        icon: <PanelRight className="size-3.5" />,
        keepOpen: true,
        onClick: () => undefined,
        submenu: [
          {
            label: "Detailed",
            icon:
              lod === "detail" || lod === "full" ? (
                <Check className="size-3.5" />
              ) : undefined,
            onClick: () => onSetDisplayLod(projectLayerId, "detail"),
          },
          {
            label: "Fast",
            icon:
              lod === "fast" ? <Check className="size-3.5" /> : undefined,
            onClick: () => onSetDisplayLod(projectLayerId, "fast"),
          },
        ],
      });
    }
    if (!raster) {
      items.push({
        label: "Add Marker",
        icon: <MapPin className="size-3.5" />,
        disabled: !hasData,
        disabledReason: "Clip layer to study area first",
        onClick: () => onAddMarker(projectLayerId, title),
      });
    }
    items.push({
      label: "Metadata",
      icon: <ScrollText className="size-3.5" />,
      onClick: () => onSourceMetadata(projectLayerId),
    });
    items.push({
      label: "Coordinate System",
      icon: <LocateFixed className="size-3.5" />,
      onClick: () => {
        onCloseStackMenu();
        setCoordLayer({ id: projectLayerId, title });
      },
    });
    return [
      ...items,
      {
        label: "Quick Analysis",
        icon: <Sigma className="size-3.5" />,
        disabled: raster ? false : !hasData,
        disabledReason: raster ? undefined : "Clip layer to study area first",
        onClick: () => onQuickAnalysis(projectLayerId, title),
      },
      ...(raster
        ? []
        : [
            {
              label: "Derive",
              icon: <Shuffle className="size-3.5" />,
              section: "transforms" as const,
              disabled: !hasData,
              disabledReason: "Clip Layer First To Derive",
              onClick: () => onDeriveLayer(projectLayerId, title),
            } satisfies BlockMenuItem,
          ]),
      {
        label: "Eject",
        icon: <LogOut className="size-3.5" />,
        section: "transforms",
        onClick: () => onEject(projectLayerId, title),
      },
      {
        label: "Rename",
        icon: <Pencil className="size-3.5" />,
        section: "transforms",
        onClick: () => onRenameLayer(projectLayerId),
      },
      {
        label: "Duplicate",
        icon: <Copy className="size-3.5" />,
        section: "transforms",
        onClick: () => onDuplicateLayer(projectLayerId, title),
      },
      {
        label: "Delete",
        icon: <Trash2 className="size-3.5" />,
        section: "destructive",
        danger: true,
        onClick: () => onRemoveFromStack(projectLayerId),
      },
    ];
  }

  // Opacity row depends on projectLayers coverage_kind; wait for client mount so
  // SSR and the first paint agree (avoids RasterOpacityRow hydration mismatch).
  const [stackChromeReady, setStackChromeReady] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setStackChromeReady(true), 0);
    return () => window.clearTimeout(timer);
  }, []);

  const [rowPrep, setRowPrep] = useState<{
    id: string;
    phase: "adding" | "clipping";
    started: number;
    now: number;
  } | null>(null);
  useEffect(() => {
    if (!clipActiveLayerId) return;
    const id = clipActiveLayerId;
    const phase = clipPhase === "adding" ? "adding" : "clipping";
    const started = performance.now();
    let interval = 0;
    const kick = window.setTimeout(() => {
      const tick = () =>
        setRowPrep({ id, phase, started, now: performance.now() });
      tick();
      interval = window.setInterval(tick, 80);
    }, 0);
    return () => {
      window.clearTimeout(kick);
      window.clearInterval(interval);
    };
  }, [clipActiveLayerId, clipPhase]);

  const activePrepPercent =
    rowPrep && clipActiveLayerId && rowPrep.id === clipActiveLayerId
      ? layerPrepPercent(rowPrep.now - rowPrep.started, rowPrep.phase)
      : 0;
  const batchBanner =
    clipDone != null && clipTotal != null
      ? (() => {
          const total = Math.max(1, clipTotal);
          const done = Math.max(0, clipDone);
          const phase = clipPhase === "adding" ? "Adding" : "Clipping";
          const current = Math.min(clipTotal, done + 1);
          const pct = batchClipPercent(done, total, activePrepPercent);
          return `${phase} ${current} of ${clipTotal} · ${pct}%`;
        })()
      : null;

  function statusChip(
    status: string | undefined,
    errText?: string | null,
  ): { label: string; tone: string } | null {
    if (status === "loading") {
      return {
        label: "Clipping…",
        tone: "border-zinc-200 bg-zinc-50 text-zinc-500",
      };
    }
    if (status === "error") {
      return {
        label: /timed out/i.test(errText || "") ? "Timed out" : "Error",
        tone: "border-red-200 bg-red-50 text-red-800",
      };
    }
    if (status === "empty") {
      return {
        label: "No Features",
        tone: "border-amber-200 bg-amber-50 text-amber-900",
      };
    }
    // Ready layers are already on the map — no chip needed.
    return null;
  }

  // When couple-attached, parent shell owns position, outer border, shadow, and
  // selection chrome — this half is only the left pane (seam on the right).
  const embedded = analysisHost || coupleAttached;

  return (
    <div
      data-map-card={map.id}
      {...(embedded ? {} : { "data-board-block": map.id })}
      className={`${
        analysisHost ? "h-full min-h-0 min-w-0 flex-1" : "w-[420px] shrink-0"
      } bg-white ${
        embedded
          ? `relative rounded-none shadow-none ${
              analysisHost
                ? "flex h-full min-h-0 flex-col overflow-visible"
                : "border-r border-zinc-200"
            }`
          : `absolute rounded-lg border shadow-sm ${
              dropTarget
                ? "border-[var(--accent)] bg-[var(--accent-soft)] ring-1 ring-[var(--accent)]"
                : selected && !suppressSelectionRing
                  ? BOARD_BLOCK_SELECTED
                  : active && !suppressSelectionRing
                    ? "border-[var(--accent)]/70"
                    : "border-zinc-300 hover:border-zinc-400"
            }`
      } ${
        embedded && dropTarget ? "bg-[var(--accent-soft)]" : ""
      }`}
      style={
        embedded
          ? undefined
          : {
              left: map.x,
              top: map.y,
              zIndex: boardCardZIndex(
                map.z,
                raised || selected || active,
              ),
            }
      }
    >
      <div className="flex shrink-0 cursor-grab items-center gap-0.5 px-2 py-1.5 active:cursor-grabbing">
        <span className="flex size-6 shrink-0 items-center justify-center text-zinc-400">
          {analysisHost ? (
            <Wrench className="size-3.5" strokeWidth={1.75} />
          ) : (
            <MapIcon className="size-3.5" strokeWidth={1.75} />
          )}
        </span>
        {renaming ? (
          <input
            ref={titleInputRef}
            data-interactive
            value={titleDraft}
            onChange={(e) => setTitleDraft(e.target.value)}
            onBlur={commitRename}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (
                (e.ctrlKey || e.metaKey) &&
                !e.altKey &&
                (e.code === "KeyA" || e.key === "a" || e.key === "A")
              ) {
                e.preventDefault();
                e.currentTarget.select();
                return;
              }
              if (e.key === "Enter") {
                e.preventDefault();
                commitRename();
              } else if (e.key === "Escape") {
                e.preventDefault();
                cancelRename();
              }
            }}
            onKeyUp={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
            className="min-w-0 flex-1 select-text rounded border border-[var(--accent)] bg-white px-1 py-0.5 text-[12px] font-semibold text-zinc-900 outline-none ring-1 ring-[var(--accent)]/30"
            style={{ userSelect: "text", WebkitUserSelect: "text" }}
            aria-label="Map name"
          />
        ) : (
          <p
            title={map.title}
            onDoubleClick={(e) => {
              e.stopPropagation();
              setTitleDraft(map.title);
              setRenaming(true);
            }}
            className="min-w-0 flex-1 truncate px-0.5 text-[12px] font-semibold text-zinc-900"
          >
            {map.title}
          </p>
        )}
        <button
          type="button"
          data-interactive
          onClick={(e) => {
            e.stopPropagation();
            setTitleDraft(map.title);
            setRenaming(true);
          }}
          className="inline-flex size-6 shrink-0 items-center justify-center rounded text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
          title="Rename"
        >
          <Pencil className="size-3.5" strokeWidth={1.75} />
        </button>
        {analysisHost ? (
          <span className="shrink-0 px-0.5 text-[9px] font-medium tracking-wide text-zinc-400 uppercase">
            Analysis
          </span>
        ) : coupleAttached ? null : (
          <span className="shrink-0 px-0.5 text-[9px] font-medium tracking-wide text-zinc-400 uppercase">
            Map
          </span>
        )}
        <div className="relative shrink-0" data-map-overflow-menu>
          <button
            type="button"
            data-interactive
            data-block-menu-btn
            disabled={analysisHost && runPercent != null}
            onClick={onToggleMenu}
            className={`inline-flex size-6 items-center justify-center rounded text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 disabled:pointer-events-none disabled:opacity-40`}
            title={
              analysisHost && runPercent != null
                ? "Available when the layer is ready"
                : "Map actions"
            }
          >
            <MoreVertical className="size-3.5" strokeWidth={1.75} />
          </button>
          <BlockActionsMenu
            open={menuOpen && !(analysisHost && runPercent != null)}
            onClose={onToggleMenu}
            items={[
              {
                label: "Settings",
                icon: <Settings className="size-3.5" strokeWidth={1.75} />,
                keepOpen: true,
                onClick: () => undefined,
                flyout: (
                  <MapBlockSettingsFlyout
                    map={map}
                    onPatch={onPatchMap}
                  />
                ),
              },
              {
                label: "Export",
                icon: <FileJson className="size-3.5" strokeWidth={1.75} />,
                keepOpen: true,
                onClick: () => undefined,
                submenu: [
                  {
                    label: "GeoJSON File",
                    icon: <FileJson className="size-3.5" strokeWidth={1.75} />,
                    onClick: onExportGeoJson,
                  },
                  {
                    label: "PNG",
                    icon: <Image className="size-3.5" strokeWidth={1.75} />,
                    onClick: () => onExportImage("png"),
                  },
                  {
                    label: "PDF",
                    icon: <FileText className="size-3.5" strokeWidth={1.75} />,
                    onClick: () => onExportImage("pdf"),
                  },
                ],
              },
              {
                label: "Publish Map",
                icon: <Globe className="size-3.5" strokeWidth={1.75} />,
                onClick: onPublishMap,
              },
              {
                label: "Duplicate",
                icon: <Copy className="size-3.5" strokeWidth={1.75} />,
                section: "destructive",
                onClick: onDuplicateMap,
              },
              {
                label: "Delete",
                icon: <Trash2 className="size-3.5" strokeWidth={1.75} />,
                section: "destructive",
                danger: true,
                onClick: onRemoveMap,
              },
            ]}
            onToast={onToast}
          />
        </div>
      </div>

      {runPercent != null ? (
        <div className="flex shrink-0 items-center gap-1.5 border-t border-[var(--accent-muted)]/30 bg-[var(--accent-soft)] px-3 py-1.5 text-[10px] text-[var(--accent)]">
          <Loader2 className="size-3 animate-spin" />
          Running · {runPercent}%
        </div>
      ) : batchBanner ||
      clipLabel ||
      (clipBusy &&
        (dropTarget ||
          stack.some((s) => overlayStatus[s.projectLayerId] === "loading"))) ? (
        <div className="flex shrink-0 items-center gap-1.5 border-t border-[var(--accent-muted)]/30 bg-[var(--accent-soft)] px-3 py-1.5 text-[10px] text-[var(--accent)]">
          <Loader2 className="size-3 animate-spin" />
          {batchBanner || clipLabel || "Clipping to study area…"}
        </div>
      ) : null}

      <div
        className={`border-t border-zinc-100 ${
          analysisHost ? "min-h-0 flex-1 overflow-y-auto" : ""
        }`}
        {...(analysisHost ? { "data-analysis-scroll": "" } : {})}
      >
        {stack.length === 0 ? (
          analysisHost ? (
            runPercent != null ? (
              <p className="px-3 py-3 text-center text-[10px] text-zinc-400">
                Processing...
              </p>
            ) : null
          ) : (
            <p className="px-3 py-3 text-center text-[10px] text-zinc-400">
              Add Layers to Get Started...
            </p>
          )
        ) : (
          <ul className="divide-y divide-zinc-100">
            {stack.map((s, index) => {
              const menuOpenRow =
                stackMenuId === `${map.id}::${s.projectLayerId}`;
              const status = overlayStatus[s.projectLayerId];
              const pl = projectLayers.find((l) => l.id === s.projectLayerId);
              const title =
                (s.title && s.title.trim().length > 1 ? s.title.trim() : "") ||
                (pl?.display_title && pl.display_title.trim()) ||
                pl?.catalog_layer_id ||
                "Layer";
              const err = humanLayerMessage(
                overlayErrors[s.projectLayerId] || pl?.error_message || null,
              );
              const chip = statusChip(status, err);
              const inBatch = Boolean(clipLabel || clipActiveLayerId);
              const activeRow = clipActiveLayerId === s.projectLayerId;
              const ownPct =
                activeRow && rowPrep && rowPrep.id === s.projectLayerId
                  ? layerPrepPercent(rowPrep.now - rowPrep.started, rowPrep.phase)
                  : 0;
              const pctLabel =
                status === "loading" && inBatch
                  ? `${activeRow ? ownPct : 0}%`
                  : null;
              const spinThisRow = activeRow;
              const showBefore =
                dragId &&
                dropIndicator?.index === index &&
                dropIndicator.edge === "before";
              const showAfter =
                dragId &&
                dropIndicator?.index === index &&
                dropIndicator.edge === "after";
              const isDragging = dragId === s.projectLayerId;

              return (
                <li
                  key={s.projectLayerId}
                  className={`relative ${isDragging ? "opacity-50" : ""}`}
                  onPointerEnter={(e) => {
                    if (!dragId || dragId === s.projectLayerId) return;
                    const rect = (
                      e.currentTarget as HTMLElement
                    ).getBoundingClientRect();
                    const edge =
                      e.clientY < rect.top + rect.height / 2
                        ? "before"
                        : "after";
                    setDropIndicator({ index, edge });
                  }}
                  onPointerMove={(e) => {
                    if (!dragId || dragId === s.projectLayerId) return;
                    const rect = (
                      e.currentTarget as HTMLElement
                    ).getBoundingClientRect();
                    const edge =
                      e.clientY < rect.top + rect.height / 2
                        ? "before"
                        : "after";
                    setDropIndicator({ index, edge });
                  }}
                >
                  {showBefore ? (
                    <div
                      className="pointer-events-none absolute inset-x-0 top-0 z-10 h-0.5 bg-[var(--accent)]"
                      aria-hidden
                    />
                  ) : null}
                  {showAfter ? (
                    <div
                      className="pointer-events-none absolute inset-x-0 bottom-0 z-10 h-0.5 bg-[var(--accent)]"
                      aria-hidden
                    />
                  ) : null}
                  <div
                    data-stack-layer={s.projectLayerId}
                    className={`flex items-center gap-1 px-2 py-1.5 ${
                      swapTargetLayerId === s.projectLayerId
                        ? "ring-1 ring-inset ring-[var(--accent)]"
                        : tileLayerIds.has(s.projectLayerId)
                          ? ""
                          : "hover:bg-zinc-50"
                    }`}
                    style={(() => {
                      const paint = footprintOnStack(
                        stack,
                        s.projectLayerId,
                        tileLayerIds,
                        map.layerStyles?.[s.projectLayerId],
                      );
                      if (!paint) return undefined;
                      return { backgroundColor: softenFootprintFill(paint.fill) };
                    })()}
                  >
                    {swapTargetLayerId === s.projectLayerId ? (
                      <span className="absolute right-2 top-1 z-10 rounded bg-[var(--accent)] px-1.5 py-0.5 text-[9px] font-semibold text-white">
                        Alt · Swap
                      </span>
                    ) : null}
                    <button
                      type="button"
                      data-interactive
                      title="Drag to reorder"
                      className="flex size-5 shrink-0 cursor-grab items-center justify-center rounded text-zinc-400 hover:bg-zinc-100 hover:text-zinc-600 active:cursor-grabbing"
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        e.preventDefault();
                        setDragId(s.projectLayerId);
                        setDropIndicator({ index, edge: "before" });
                      }}
                    >
                      <GripVertical className="size-3.5" strokeWidth={1.75} />
                    </button>
                    <span
                      title={err || "Show this layer"}
                      className="min-w-0 flex-1 cursor-pointer text-left"
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        onFocusLayer?.(s.projectLayerId);
                      }}
                    >
                      <span className="line-clamp-2 text-[11px] font-semibold leading-snug text-zinc-900">
                        {title}
                      </span>
                    </span>
                    <div className="flex shrink-0 items-center gap-1">
                      <span
                        className="inline-flex max-w-[5.5rem] shrink-0 flex-col items-center justify-center gap-0.5"
                        aria-hidden={pl?.is_live ? undefined : true}
                      >
                        {pl?.is_live ? <LiveBadge /> : null}
                        {pl?.is_live ? (
                          <LiveRefreshCaption
                            at={pl.catalog_last_refreshed_at}
                            className="text-center leading-tight"
                          />
                        ) : null}
                      </span>
                      {pl?.is_live && onRefreshLive ? (
                        <button
                          type="button"
                          data-interactive
                          title="Pull latest live data and re-clip"
                          disabled={refreshLiveBusyIds?.has(s.projectLayerId)}
                          className="flex size-6 shrink-0 items-center justify-center rounded text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 disabled:opacity-50"
                          onClick={(e) => {
                            e.stopPropagation();
                            onRefreshLive(s.projectLayerId);
                          }}
                        >
                          {refreshLiveBusyIds?.has(s.projectLayerId) ? (
                            <Loader2 className="size-3.5 animate-spin" />
                          ) : (
                            <RefreshCw className="size-3.5" strokeWidth={1.75} />
                          )}
                        </button>
                      ) : null}
                      {(() => {
                        const mk = map.layerMarkers?.[s.projectLayerId];
                        const hasMarkers = Boolean(mk?.rules?.length);
                        if (!hasMarkers) {
                          return (
                            <span
                              className="size-6 shrink-0"
                              aria-hidden
                            />
                          );
                        }
                        const markersOn = mk!.visible !== false;
                        return (
                          <button
                            type="button"
                            data-interactive
                            title={
                              markersOn ? "Hide markers" : "Show markers"
                            }
                            onClick={(e) => {
                              e.stopPropagation();
                              onToggleMarkers(s.projectLayerId);
                            }}
                            className={`flex size-6 shrink-0 items-center justify-center rounded ${
                              markersOn
                                ? "text-[var(--accent)] hover:bg-[var(--accent-soft)]"
                                : "text-zinc-300 hover:bg-zinc-100 hover:text-zinc-500"
                            }`}
                          >
                            <MapPin className="size-3.5" strokeWidth={1.75} />
                          </button>
                        );
                      })()}
                      {chip ? (
                        <span
                          title={
                            err ||
                            (status === "empty"
                              ? "No features intersect the study area"
                              : pctLabel || chip.label)
                          }
                          className={`inline-flex shrink-0 items-center gap-0.5 rounded border px-1 py-0.5 text-[8px] font-semibold ${chip.tone}`}
                        >
                          {status === "loading" && spinThisRow ? (
                            <Loader2 className="size-2.5 animate-spin" />
                          ) : null}
                          {pctLabel || chip.label}
                        </span>
                      ) : null}
                      {(() => {
                        const paint = footprintOnStack(
                          stack,
                          s.projectLayerId,
                          tileLayerIds,
                          map.layerStyles?.[s.projectLayerId],
                        );
                        if (!paint) return null;
                        const open = hueMenuId === s.projectLayerId;
                        return (
                          <div className="relative">
                            <button
                              type="button"
                              data-interactive
                              title="Footprint color"
                              onClick={(e) => {
                                e.stopPropagation();
                                setHueMenuId(open ? null : s.projectLayerId);
                              }}
                              className="flex size-6 shrink-0 items-center justify-center rounded hover:bg-black/5"
                            >
                              <span
                                className="size-3 rounded-sm"
                                style={{
                                  backgroundColor: paint.fill,
                                  boxShadow: `inset 0 0 0 1px ${paint.stroke}`,
                                }}
                              />
                            </button>
                            {open ? (
                              <div
                                data-interactive
                                className="absolute right-0 bottom-full z-30 mb-1 flex gap-1.5 rounded border border-zinc-200 bg-white p-1.5 shadow-sm"
                                onPointerDown={(e) => e.stopPropagation()}
                              >
                                {VIEWPORT_TILE_HUES.slice(0, 5).map((hue) => {
                                  const selected =
                                    hue.fill.toLowerCase() === paint.fill.toLowerCase();
                                  return (
                                    <button
                                      key={hue.fill}
                                      type="button"
                                      data-interactive
                                      title="Use this color"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        onPatchMap({
                                          layerStyles: {
                                            ...(map.layerStyles || {}),
                                            [s.projectLayerId]: viewportTileStyleForPaint(
                                              pl?.geometry_kind,
                                              hue,
                                            ),
                                          },
                                        });
                                        setHueMenuId(null);
                                      }}
                                      className={`size-4 rounded-sm ${selected ? "ring-1 ring-zinc-700 ring-offset-1" : ""}`}
                                      style={{
                                        backgroundColor: hue.fill,
                                        boxShadow: `inset 0 0 0 1px ${hue.stroke}`,
                                      }}
                                    />
                                  );
                                })}
                              </div>
                            ) : null}
                          </div>
                        );
                      })()}
                      <button
                        type="button"
                        data-interactive
                        title={s.visible === false ? "Show layer" : "Hide layer"}
                        disabled={status === "loading"}
                        onClick={(e) => {
                          e.stopPropagation();
                          onToggleVisibility(s.projectLayerId);
                        }}
                        className={`flex size-6 shrink-0 items-center justify-center rounded disabled:opacity-40 ${
                          s.visible === false
                            ? "text-zinc-300 hover:bg-zinc-100 hover:text-zinc-500"
                            : "text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
                        }`}
                      >
                        {s.visible === false ? (
                          <EyeOff className="size-3.5" strokeWidth={1.75} />
                        ) : (
                          <Eye className="size-3.5" strokeWidth={1.75} />
                        )}
                      </button>
                      <div className="relative" data-stack-menu>
                        <button
                          type="button"
                          data-interactive
                          data-stack-menu-btn
                          title="Layer actions"
                          onClick={() => {
                            onStackMenu(s.projectLayerId);
                          }}
                          disabled={status === "loading"}
                          className="flex size-6 shrink-0 items-center justify-center rounded text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 disabled:opacity-40"
                        >
                          <MoreVertical
                            className="size-3.5"
                            strokeWidth={1.75}
                          />
                        </button>
                        <BlockActionsMenu
                          open={menuOpenRow}
                          onClose={onCloseStackMenu}
                          items={overlayMenuItems(
                            s.projectLayerId,
                            title,
                            status,
                          )}
                          onToast={onToast}
                        />
                      </div>
                    </div>
                  </div>
                  {stackChromeReady &&
                  (isRasterProjectLayer(pl) || isImageProjectLayer(pl)) ? (
                    <div className="flex items-center gap-1 px-2 pb-1">
                      <span
                        title="Raster"
                        className="flex size-5 shrink-0 items-center justify-center"
                      >
                        <span className="flex size-3.5 items-center justify-center rounded-sm bg-teal-50 text-teal-800">
                          <Grid3x3 className="size-2" strokeWidth={1.75} />
                        </span>
                      </span>
                      <RasterOpacityRow
                        title={title}
                        opacity={layerOpacity[s.projectLayerId] ?? 0.85}
                        onChange={(next) => onLayerOpacity(s.projectLayerId, next)}
                      />
                    </div>
                  ) : null}
                  {err && (status === "error" || status === "empty") ? (
                    <p
                      className={`px-2 pb-1 text-[9px] leading-snug ${
                        status === "empty" ? "text-amber-800" : "text-red-700"
                      }`}
                    >
                      {err}
                      {onRetryClip ? (
                        <button
                          type="button"
                          data-interactive
                          className="ml-1 text-[var(--accent)] underline"
                          onClick={() => onRetryClip(s.projectLayerId)}
                        >
                          Retry
                        </button>
                      ) : null}
                    </p>
                  ) : status === "empty" && onRetryClip ? (
                    <p className="px-2 pb-1 text-[9px] leading-snug text-amber-800">
                      No features in the study area
                      <button
                        type="button"
                        data-interactive
                        className="ml-1 text-[var(--accent)] underline"
                        onClick={() => onRetryClip(s.projectLayerId)}
                      >
                        Retry clip
                      </button>
                    </p>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className={`shrink-0 border-t border-zinc-100 ${analysisHost ? "relative" : ""}`}>
        <div data-interactive>
          <div className="flex w-full items-center gap-0.5 px-1.5 py-1">
            <button
              type="button"
              data-interactive
              onClick={() => setStudyAreaOpen((v) => !v)}
              className="flex min-w-0 flex-1 items-center gap-1.5 rounded px-1 py-0.5 text-[11px] font-medium text-zinc-600 hover:bg-zinc-50"
              aria-expanded={studyAreaOpen}
            >
              <StudyBoundaryIcon className="size-3.5 shrink-0 text-zinc-400" />
              <span className="min-w-0 flex-1 truncate text-left">
                {hasStudyArea ? "Study Area · Boundary" : "Map options"}
              </span>
            </button>
            {hasStudyArea ? (
              <>
                <button
                  type="button"
                  data-interactive
                  title="Symbology"
                  aria-label="Symbology"
                  onClick={(e) => {
                    e.stopPropagation();
                    onSymbology("__study_area__");
                  }}
                  className="inline-flex size-6 shrink-0 items-center justify-center rounded text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
                >
                  <Palette className="size-3.5" strokeWidth={1.75} />
                </button>
                <button
                  type="button"
                  data-interactive
                  title="Boundary Details"
                  aria-label="Boundary Details"
                  onClick={(e) => {
                    e.stopPropagation();
                    setBoundaryDetailsOpen(true);
                  }}
                  className="inline-flex size-6 shrink-0 items-center justify-center rounded text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
                >
                  <Info className="size-3.5" strokeWidth={1.75} />
                </button>
              </>
            ) : null}
            <button
              type="button"
              data-interactive
              onClick={() => setStudyAreaOpen((v) => !v)}
              className="inline-flex size-6 shrink-0 items-center justify-center rounded text-zinc-400 hover:bg-zinc-100 hover:text-zinc-600"
              aria-label={studyAreaOpen ? "Collapse" : "Expand"}
            >
              <ChevronDown
                className={`size-3.5 transition ${
                  studyAreaOpen && !analysisHost ? "rotate-180" : ""
                }`}
                strokeWidth={1.75}
              />
            </button>
          </div>
          {studyAreaOpen ? (
            <div
              className={
                analysisHost
                  ? "absolute top-full right-0 left-0 z-40 space-y-1 border border-t-0 border-zinc-200 bg-white px-2.5 py-1.5 shadow-lg"
                  : "space-y-1 border-t border-zinc-100 px-2.5 py-1.5"
              }
            >
              <label className="flex items-center gap-2 text-[11px] text-zinc-600">
                <input
                  type="checkbox"
                  checked={showMapLabels}
                  onChange={onToggleMapLabels}
                  className="accent-[var(--accent)]"
                />
                Show Map Labels
              </label>
              {hasStudyArea ? (
                <>
                  <label className="flex items-center gap-2 text-[11px] text-zinc-600">
                    <input
                      type="checkbox"
                      checked={hideOutsideStudyArea}
                      onChange={onToggleHideOutside}
                      className="accent-[var(--accent)]"
                    />
                    Hide Outside Study Area
                  </label>
                  <label className="flex items-center gap-2 text-[11px] text-zinc-600">
                    <input
                      type="checkbox"
                      checked={showStudyAreaBoundary !== false}
                      onChange={onToggleStudyAreaBoundary}
                      className="accent-[var(--accent)]"
                    />
                    Show Boundary
                  </label>
                </>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>

      <StudyBoundaryDetailsDialog
        open={boundaryDetailsOpen}
        stats={
          boundaryDetailsOpen ? computeBoundaryStats(studyAreaGeom) : null
        }
        onClose={() => setBoundaryDetailsOpen(false)}
      />
      {coordLayer ? (
        <CoordinateInfoDialog
          projectId={projectId}
          layerId={coordLayer.id}
          title={coordLayer.title}
          onClose={() => setCoordLayer(null)}
        />
      ) : null}
    </div>
  );
}

function MapBlockSettingsFlyout({
  map,
  onPatch,
}: {
  map: MapBlock;
  onPatch: (patch: Partial<MapBlock>) => void;
}) {
  const cartoOn = mapUsesCarto(map);

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[10px] font-medium tracking-wide text-zinc-500 uppercase">
            CARTO
          </p>
          <p className="mt-0.5 text-[10px] leading-snug text-zinc-400">
            {cartoOn ? "Keyed vector basemap" : "OpenFreeMap (free)"}
          </p>
        </div>
        <button
          type="button"
          data-interactive
          role="switch"
          aria-checked={cartoOn}
          onClick={() => onPatch({ useCarto: !cartoOn })}
          className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${
            cartoOn ? "bg-zinc-900" : "bg-zinc-300"
          }`}
        >
          <span
            className={`absolute top-0.5 size-4 rounded-full bg-white shadow transition-transform ${
              cartoOn ? "left-4" : "left-0.5"
            }`}
          />
        </button>
      </div>
    </div>
  );
}
