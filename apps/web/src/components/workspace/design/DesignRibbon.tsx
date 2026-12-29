"use client";

import {
  useEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import {
  BarChart3,
  BookMarked,
  Clock,
  ChevronDown,
  Compass,
  Copyright,
  Download,
  FolderOpen,
  GitBranch,
  Image as ImageIcon,
  LayoutTemplate,
  List,
  Map as MapIcon,
  Maximize2,
  Minus,
  PencilRuler,
  Play,
  Plus,
  Ruler,
  Save,
  Search,
  Sparkles,
  SquareStack,
  Table2,
  Variable,
  X,
} from "lucide-react";

import {
  clampDesignPagePx,
  clampInset,
  DESIGN_PAGE_PRESETS,
  automationProductLabel,
  designFormatLabel,
  pxToSize,
  sizeToPx,
  stepDesignZoom,
  type DesignBlock,
  type DesignDocument,
  type DesignEditorAsset,
  type DesignExportResolution,
  type DesignFormat,
  type DesignPageSizeId,
  type DesignSizeUnit,
  type DesignViewState,
} from "@/lib/design-document";
import { designFileExportFormats } from "@/lib/design-deliverables";
import { MAP_CHROME_OPTIONS } from "@/lib/design-map-chrome";
import {
  exportDesignCanvas,
  exportFileBase,
  type DesignExportSource,
  type ExportFormat,
} from "@/lib/design-exporters";
import { registerServerExportArtifact } from "@/lib/export-library";
import { DYNAMIC_TEXT_HINTS } from "@/lib/design-variables";
import type { MapBlock, PlaceholderBlock } from "@/lib/workspace-board";
import type { PlaceKind } from "@/components/workspace/design/DesignFreeformCanvas";
import { IconBtn } from "@/components/workspace/WorkspaceChromeButtons";

type MenuId = "insert" | "map" | "text" | "view" | "export" | "layout" | null;

export type DesignRibbonProps = {
  doc: DesignDocument;
  /** Names the exported file. */
  tabTitle?: string;
  onChangeView: (patch: Partial<DesignViewState>) => void;
  onChangePageSize: (
    pageSizeId: DesignPageSizeId,
    dims?: { width: number; height: number },
  ) => void;
  placeKind: PlaceKind | null;
  onStartPlace: (kind: PlaceKind) => void;
  onCancelPlace: () => void;
  embedMaps: MapBlock[];
  embedAssets: PlaceholderBlock[];
  selectedBlock: DesignBlock | null;
  onInsertDynamicToken: (key: string) => void;
  onSaveTemplate: () => void;
  onCreateWorkflowTemplate: () => void;
  /** When Design is already bound, show Open Workflow instead of Create. */
  workflowBound?: boolean;
  onOpenWorkflow?: () => void;
  /** Drawn (non-county) study areas do not support Workflow. */
  workflowsUnavailable?: boolean;
  workflowsUnavailableReason?: string;
  /** Docs + workflow: highlight text → bind as Sheet column. */
  onMarkWorkflowVariable?: () => void;
  /** Lock page size (workflow-bound Frame) — dimensions stay fixed. */
  pageSizeLocked?: boolean;
  /** Clear canvas selection (hides text/map overlay ribbons). */
  onDismissSelection?: () => void;
  pageRef: RefObject<HTMLDivElement | null>;
  /**
   * Force zoom=1, wait for maps/fonts, return the page node to rasterize.
   * Required so PDF matches the Design preview (not the zoomed viewport).
   */
  onPrepareExport?: (ctx: {
    format: ExportFormat;
    resolution: DesignExportResolution;
    /** Presentation PDF — when false (default), skip Template Slides. */
    includeTemplateSlides?: boolean;
  }) => Promise<DesignExportSource | null>;
  onFinishExport?: () => void;
  onToast: (msg: string) => void;
  projectId?: string;
  hideGridSnap?: boolean;
  measurementSystem?: "metric" | "imperial";
  onOpenLayouts?: () => void;
  /** Presentation — open Slide Design inspector. */
  onOpenSlideDesign?: () => void;
  /** Fit page/slide into the current canvas viewport (accounts for side panes). */
  onFitToScreen?: () => void;
  /** Presentation slideshow mode. */
  onPresent?: () => void;
  /** Docs / Storymap: Shared Exports search (no Workflow on these formats). */
  onSearchExports?: () => void;
  /** Citations library pane (Docs text ribbon · canvas formats copy). */
  onOpenCitations?: () => void;
  /** When true, Open Citations looks pressed (pane is open). */
  citationsOpen?: boolean;
  /** Group Design History (clock). */
  onOpenHistory?: () => void;
  historyOpen?: boolean;
  /** Docs: open Editor tab for covers / diagrams. */
  onOpenEditor?: () => void;
  /** @deprecated Design ribbon no longer opens Hunt / Source AI. */
  onOpenDocsAi?: () => void;
  /** Open this Design tab’s folder in the Sources library. */
  onOpenDesignFolder?: () => void;
  /** Docs: saved Canvas pages listed under Insert → Canvas. */
  editorLibrary?: DesignEditorAsset[];
  /** Docs: insert a saved Canvas page from the collapsed Canvas menu. */
  onInsertEditorAsset?: (asset: DesignEditorAsset) => void;
  /** Editor: Save composition into the Docs insert library. */
  onSaveEditor?: () => void;
  /** Editor save busy / already saved hint. */
  editorSaveLabel?: string;
  /** Second row under the main ribbon (text style / map adjust) — visually attached. */
  contextSlot?: React.ReactNode;
};

function placeLabel(kind: PlaceKind, embedMaps: MapBlock[]): string {
  if (kind.type === "text") return kind.role.replace(/^\w/, (c) => c.toUpperCase());
  if (kind.type === "map-embed")
    return `Map · ${embedMaps.find((m) => m.id === kind.mapBlockId)?.title || "Map"}`;
  if (kind.type === "shape")
    return kind.shape.charAt(0).toUpperCase() + kind.shape.slice(1);
  if (kind.type === "asset-embed") return kind.title || kind.kind;
  if (kind.type === "analysis-embed") return "Analysis";
  return kind.chrome.replace(/-/g, " ").replace(/^\w/, (c) => c.toUpperCase());
}

export function DesignRibbon(props: DesignRibbonProps) {
  const {
    doc,
    tabTitle,
    onChangeView,
    onChangePageSize,
    placeKind,
    onStartPlace,
    onCancelPlace,
    embedMaps,
    embedAssets,
    selectedBlock,
    onInsertDynamicToken,
    onSaveTemplate,
    onCreateWorkflowTemplate,
    workflowBound,
    onOpenWorkflow,
    workflowsUnavailable = false,
    workflowsUnavailableReason,
    onMarkWorkflowVariable,
    pageSizeLocked = false,
    onDismissSelection,
    pageRef,
    onPrepareExport,
    onFinishExport,
    onToast,
    projectId,
    hideGridSnap,
    measurementSystem = "imperial",
    onOpenLayouts,
    onOpenSlideDesign,
    onFitToScreen,
    onPresent,
    onSearchExports,
    onOpenCitations,
    citationsOpen = false,
    onOpenHistory,
    historyOpen = false,
    onOpenEditor,
    onOpenDocsAi,
    onOpenDesignFolder,
    editorLibrary = [],
    onInsertEditorAsset,
    onSaveEditor,
    editorSaveLabel,
    contextSlot,
  } = props;

  const supportsWorkflow =
    doc.format === "frame" || doc.format === "presentation";
  const isEditor = doc.format === "editor";
  const hideTemplate = isEditor;
  const autoLabels = automationProductLabel(doc.format);

  const [openMenu, setOpenMenu] = useState<MenuId>(null);
  const [exportAnchorRect, setExportAnchorRect] = useState<DOMRect | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [sizeUnit, setSizeUnit] = useState<DesignSizeUnit>(
    measurementSystem === "metric" ? "cm" : "in",
  );
  const view = doc.view;
  const exportBtnRef = useRef<HTMLButtonElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const ribbonRowRef = useRef<HTMLDivElement>(null);
  const [ribbonCompact, setRibbonCompact] = useState(false);
  const customPageSize = doc.pageSizeId === "custom";
  /** Canvas keeps page size with zoom. Frame and Docs keep it on the right. */
  const sizeBesideZoom = isEditor;

  useEffect(() => {
    const id = window.setTimeout(() => {
      setSizeUnit(measurementSystem === "metric" ? "cm" : "in");
    }, 0);
    return () => window.clearTimeout(id);
  }, [measurementSystem]);

  useEffect(() => {
    const row = ribbonRowRef.current;
    if (!row) return;
    let timer = 0;
    const measure = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        const start = row.children[0] as HTMLElement | undefined;
        const middle = row.children[1]?.firstElementChild as HTMLElement | null;
        const end = row.children[2] as HTMLElement | undefined;
        if (!start || !middle || !end) return;
        const style = window.getComputedStyle(row);
        const pad =
          Number.parseFloat(style.paddingLeft) +
          Number.parseFloat(style.paddingRight);
        const gap = Number.parseFloat(style.columnGap) || 0;
        const needed =
          start.offsetWidth + middle.offsetWidth + end.offsetWidth + gap * 2;
        const spare = row.clientWidth - pad - needed;
        setRibbonCompact((prev) => {
          if (spare < -1) return true;
          // The three labeled actions add about 200px back. Stay compact
          // until there is room for them, or the row flickers.
          if (prev && spare < 280) return true;
          return false;
        });
      }, 0);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(row);
    return () => {
      observer.disconnect();
      window.clearTimeout(timer);
    };
  }, [customPageSize, doc.format, ribbonCompact, workflowBound, workflowsUnavailable]);

  useEffect(() => {
    if (selectedBlock?.type === "text" && openMenu === "text") return;
    function onDocClick(e: MouseEvent) {
      if (rootRef.current?.contains(e.target as Node)) return;
      setOpenMenu(null);
      setExpanded(null);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setOpenMenu(null);
        setExpanded(null);
      }
    }
    window.addEventListener("click", onDocClick);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("click", onDocClick);
      window.removeEventListener("keydown", onKey);
    };
  }, [openMenu, selectedBlock]);

  const embedTables = embedAssets.filter((a) => a.type === "table");
  const embedCharts = embedAssets.filter((a) => a.type === "chart");
  const embedFigures = embedAssets.filter((a) => a.type === "figure");

  function toggleMenu(id: MenuId) {
    setExpanded(null);
    const next = openMenu === id ? null : id;
    if (next === "export") {
      const el = exportBtnRef.current;
      setExportAnchorRect(el ? el.getBoundingClientRect() : null);
    }
    setOpenMenu(next);
    if (next) onDismissSelection?.();
  }

  function pickInsert(kind: PlaceKind) {
    onDismissSelection?.();
    onStartPlace(kind);
    setOpenMenu(null);
    setExpanded(null);
  }

  function defaultChromeMapId(): string {
    if (selectedBlock?.type === "map-embed" && selectedBlock.mapBlockId) {
      return selectedBlock.mapBlockId;
    }
    if (selectedBlock?.type === "map-chrome" && selectedBlock.mapBlockId) {
      return selectedBlock.mapBlockId;
    }
    return embedMaps[0]?.id || "";
  }

  function pickElement(chrome: PlaceKind & { type: "map-chrome" }) {
    onDismissSelection?.();
    if (!embedMaps.length) {
      onToast("Add A Map Block First");
      return;
    }
    onStartPlace({
      ...chrome,
      mapBlockId: chrome.mapBlockId || defaultChromeMapId(),
    });
    setOpenMenu(null);
    setExpanded(null);
  }

  async function runExport(
    format: "png" | "jpeg" | "pdf",
    resolution: DesignExportResolution,
    includeTemplateSlides = false,
  ) {
    try {
      const prepared: DesignExportSource | null =
        (await onPrepareExport?.({
          format,
          resolution,
          includeTemplateSlides,
        })) || pageRef.current;
      if (!prepared) {
        onToast("Export Failed — page not ready");
        return;
      }
      const exported = await exportDesignCanvas(prepared, {
        filenameBase: exportFileBase(tabTitle, designFormatLabel(doc.format)),
        format,
        resolution,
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
      onToast(`Exported ${format.toUpperCase()} At ${resolution}`);
    } catch {
      onToast("Export Failed");
    } finally {
      onFinishExport?.();
    }
    setOpenMenu(null);
  }

  const presets = DESIGN_PAGE_PRESETS.filter(
    (p) =>
      (p.format === doc.format ||
        (p.format === "any" &&
          (doc.format === "docs" || doc.format === "editor") &&
          (p.id === "letter" || p.id === "a4" || p.id === "custom")) ||
        ((doc.format === "frame" || doc.format === "editor") &&
          p.id === "custom")) &&
      (p.id !== "standard-4-3" || doc.pageSizeId === "standard-4-3"),
  );

  const pageSizeControls =
    doc.format === "presentation" ? null : (
        <>
        <select
          value={doc.pageSizeId}
          disabled={pageSizeLocked}
          onChange={(e) => {
            const id = e.target.value as DesignPageSizeId;
            if (id === "custom") {
              onChangePageSize("custom", {
                width: doc.pageWidth,
                height: doc.pageHeight,
              });
              return;
            }
            onChangePageSize(id);
          }}
          className="max-w-[9.5rem] shrink-0 truncate rounded border-0 bg-zinc-100/80 px-1.5 py-1 text-[10px] outline-none disabled:cursor-not-allowed disabled:opacity-55"
          title={
            pageSizeLocked
              ? `Page size is locked while this Design is bound to a ${autoLabels.product}`
              : "Page Size"
          }
        >
          {presets.map((p) => (
            <option key={p.id} value={p.id}>
              {p.id === "custom" ? "Custom" : p.label}
            </option>
          ))}
        </select>

        {doc.pageSizeId === "custom" ? (
          <div
            className={`flex shrink-0 items-center gap-1 rounded bg-zinc-100/80 px-1 py-0.5 ${
              pageSizeLocked ? "opacity-55" : ""
            }`}
          >
            <input
              type="number"
              disabled={pageSizeLocked}
              className="no-spin w-12 rounded border-0 bg-white px-1 py-0.5 text-[10px] outline-none disabled:cursor-not-allowed"
              title={`Width (${sizeUnit})`}
              value={pxToSize(doc.pageWidth, sizeUnit)}
              step={sizeUnit === "px" ? 1 : 0.01}
              onChange={(e) => {
                const w = clampDesignPagePx(
                  sizeToPx(Number(e.target.value) || 0, sizeUnit),
                );
                onChangePageSize("custom", {
                  width: w,
                  height: doc.pageHeight,
                });
              }}
            />
            <span className="text-[9px] text-zinc-400">×</span>
            <input
              type="number"
              disabled={pageSizeLocked}
              className="no-spin w-12 rounded border-0 bg-white px-1 py-0.5 text-[10px] outline-none disabled:cursor-not-allowed"
              title={`Height (${sizeUnit})`}
              value={pxToSize(doc.pageHeight, sizeUnit)}
              step={sizeUnit === "px" ? 1 : 0.01}
              onChange={(e) => {
                const h = clampDesignPagePx(
                  sizeToPx(Number(e.target.value) || 0, sizeUnit),
                );
                onChangePageSize("custom", {
                  width: doc.pageWidth,
                  height: h,
                });
              }}
            />
            <select
              value={sizeUnit}
              disabled={pageSizeLocked}
              onChange={(e) => setSizeUnit(e.target.value as DesignSizeUnit)}
              className="rounded border-0 bg-white px-0.5 py-0.5 text-[9px] outline-none disabled:cursor-not-allowed"
              title="Units"
            >
              <option value="px">px</option>
              <option value="in">in</option>
              <option value="cm">cm</option>
            </select>
          </div>
        ) : null}
        </>
    );

  return (
    <div
      ref={rootRef}
      data-design-chrome
      className="relative z-20 shrink-0 border-b border-zinc-200/80 bg-white"
    >
      {/* Primary ribbon row — one line. Zoom sits in the free space; labels drop when the row is short. */}
      <div
        ref={ribbonRowRef}
        className="relative flex flex-nowrap items-center gap-2 px-2 py-1.5"
      >
      <div className="flex shrink-0 items-center gap-1">
      <span className="mx-0.5" />

      {doc.format !== "docs" ? (
        <RibbonBtn active={openMenu === "text"} onClick={() => toggleMenu("text")}>
          Text
        </RibbonBtn>
      ) : null}
      <RibbonBtn active={openMenu === "insert"} onClick={() => toggleMenu("insert")}>
        Insert
      </RibbonBtn>
      {doc.format === "presentation" && onOpenLayouts ? (
        <RibbonBtn
          onClick={() => {
            onDismissSelection?.();
            setOpenMenu(null);
            onOpenLayouts();
          }}
          title="Slide layouts"
        >
          Layout
        </RibbonBtn>
      ) : null}
      {doc.format === "presentation" && onOpenSlideDesign ? (
        <RibbonBtn
          onClick={() => {
            onDismissSelection?.();
            setOpenMenu(null);
            onOpenSlideDesign();
          }}
          title="Background"
        >
          Slide
        </RibbonBtn>
      ) : null}
      {!isEditor ? (
        <RibbonBtn active={openMenu === "map"} onClick={() => toggleMenu("map")}>
          Map
        </RibbonBtn>
      ) : null}
      {doc.format !== "docs" ? (
        <RibbonBtn active={openMenu === "view"} onClick={() => toggleMenu("view")}>
          View
        </RibbonBtn>
      ) : null}
      {supportsWorkflow &&
      workflowBound &&
      onMarkWorkflowVariable &&
      !workflowsUnavailable ? (
        <>
          <span className="mx-1 h-4 w-px bg-zinc-200" />
          <button
            type="button"
            title={`Highlight text, then click to mark a ${autoLabels.variable}`}
            onMouseDown={(e) => {
              e.preventDefault();
            }}
            onClick={(e) => {
              e.stopPropagation();
              setOpenMenu(null);
              onMarkWorkflowVariable();
            }}
            className="inline-flex cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-[var(--accent)] hover:bg-[var(--accent-soft)]"
          >
            <Variable className="size-3.5" strokeWidth={1.75} />
            {autoLabels.variable}
          </button>
        </>
      ) : null}

      {placeKind ? (
        <span className="inline-flex items-center gap-1.5 rounded-md border border-[var(--accent-muted)]/50 bg-[var(--accent-soft)] px-2 py-1 text-[11px] font-medium text-[var(--accent)]">
          Placing · {placeLabel(placeKind, embedMaps)}
          <button
            type="button"
            className="cursor-pointer rounded-full hover:bg-white/60"
            onClick={onCancelPlace}
            aria-label="Cancel Place"
          >
            <X className="size-3" strokeWidth={2} />
          </button>
        </span>
      ) : null}
      </div>

      <div className="flex min-w-0 flex-1 items-center justify-center overflow-hidden">
        <div className="flex shrink-0 items-center gap-1">
          <div className="flex items-center gap-0.5 rounded bg-zinc-100/80 px-1 py-0.5">
          <button
            type="button"
            className="inline-flex size-5 cursor-pointer items-center justify-center rounded text-zinc-500 hover:bg-white"
            onClick={() => onChangeView({ zoom: stepDesignZoom(view.zoom, -1) })}
            aria-label="Zoom Out"
          >
            <Minus className="size-3" />
          </button>
          <button
            type="button"
            className="w-10 cursor-pointer text-center text-[10px] text-zinc-600 hover:text-[var(--accent)]"
            onClick={() => onChangeView({ zoom: 1 })}
            title="Reset Zoom"
          >
            {Math.round(view.zoom * 100)}%
          </button>
          <button
            type="button"
            className="inline-flex size-5 cursor-pointer items-center justify-center rounded text-zinc-500 hover:bg-white"
            onClick={() => onChangeView({ zoom: stepDesignZoom(view.zoom, 1) })}
            aria-label="Zoom In"
          >
            <Plus className="size-3" />
          </button>
          {onFitToScreen ? (
            <button
              type="button"
              className="inline-flex size-5 cursor-pointer items-center justify-center rounded text-zinc-500 hover:bg-white hover:text-[var(--accent)]"
              onClick={() => {
                onDismissSelection?.();
                onFitToScreen();
              }}
              title="Fit to screen"
              aria-label="Fit to screen"
            >
              <Maximize2 className="size-3" strokeWidth={2} />
            </button>
          ) : null}
          </div>
          {sizeBesideZoom ? pageSizeControls : null}
        </div>
      </div>

      <div className="flex shrink-0 items-center justify-end gap-0.5">
        {!sizeBesideZoom ? pageSizeControls : null}

        {onOpenHistory ? (
          <IconBtn
            title={historyOpen ? "Close History" : "History"}
            label="History"
            iconOnly={ribbonCompact}
            active={historyOpen}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              setOpenMenu(null);
              onDismissSelection?.();
              onOpenHistory();
            }}
          >
            <Clock className="size-3.5" strokeWidth={1.75} />
          </IconBtn>
        ) : null}
        {onOpenDesignFolder ? (
          <IconBtn
            title="Open this tab’s folder in Sources"
            label="Open Folder"
            iconOnly={ribbonCompact}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              setOpenMenu(null);
              onDismissSelection?.();
              onOpenDesignFolder();
            }}
          >
            <FolderOpen className="size-3.5" strokeWidth={1.75} />
          </IconBtn>
        ) : null}
        {onOpenCitations && doc.format !== "editor" ? (
          <IconBtn
            title={citationsOpen ? "Close Citations pane" : "Open Citations"}
            label="Citations"
            iconOnly={ribbonCompact}
            active={citationsOpen}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              setOpenMenu(null);
              onDismissSelection?.();
              onOpenCitations();
            }}
          >
            <BookMarked className="size-3.5" strokeWidth={1.75} />
          </IconBtn>
        ) : null}

        {doc.format === "presentation" && onPresent ? (
          <IconBtn
            title="Present (slideshow)"
            label="Present"
            showLabel={!ribbonCompact}
            iconOnly={ribbonCompact}
            onClick={() => {
              onDismissSelection?.();
              onPresent();
            }}
          >
            <Play className="size-3.5" strokeWidth={2} fill="currentColor" />
          </IconBtn>
        ) : null}

        {supportsWorkflow ? (
          workflowsUnavailable ? null : workflowBound ? (
            <IconBtn
              title={autoLabels.open}
              label={autoLabels.open}
              showLabel={!ribbonCompact}
              iconOnly={ribbonCompact}
              active
              onClick={() => {
                onDismissSelection?.();
                onOpenWorkflow?.();
              }}
            >
              <GitBranch className="size-3.5" strokeWidth={1.75} />
            </IconBtn>
          ) : (
            <IconBtn
              title={workflowsUnavailableReason || autoLabels.create}
              label={autoLabels.create}
              showLabel={!ribbonCompact}
              iconOnly={ribbonCompact}
              onClick={() => {
                onDismissSelection?.();
                onCreateWorkflowTemplate();
              }}
            >
              <GitBranch className="size-3.5" strokeWidth={1.75} />
            </IconBtn>
          )
        ) : null}

        {isEditor && onSaveEditor ? (
          <IconBtn
            title="Save"
            label={editorSaveLabel || "Save"}
            showLabel={!ribbonCompact}
            iconOnly={ribbonCompact}
            active
            onClick={() => {
              onDismissSelection?.();
              onSaveEditor();
            }}
          >
            <Save className="size-3.5" strokeWidth={1.75} />
          </IconBtn>
        ) : null}

        {!hideTemplate && doc.format !== "storymap" ? (
          <IconBtn
            title="Save As Template"
            label="Save As Template"
            showLabel={!ribbonCompact}
            iconOnly={ribbonCompact}
            onClick={() => {
              onDismissSelection?.();
              onSaveTemplate();
            }}
          >
            <LayoutTemplate className="size-3.5" strokeWidth={1.75} />
          </IconBtn>
        ) : null}

        <IconBtn
          ref={exportBtnRef}
          title="Export"
          label="Export"
          showLabel={!ribbonCompact}
          iconOnly={ribbonCompact}
          active={openMenu === "export"}
          onClick={() => toggleMenu("export")}
        >
          <Download className="size-3.5" strokeWidth={1.75} />
        </IconBtn>
      </div>

      {openMenu === "insert" ? (
        <Flyout onClose={() => setOpenMenu(null)}>
          <FlyTitle>Insert</FlyTitle>
          {doc.format === "docs" && (onOpenEditor || onInsertEditorAsset) ? (
            <ExpandItem
              label="Canvas"
              icon={<PencilRuler className="size-3.5" strokeWidth={1.75} />}
              open={expanded === "editor"}
              onToggle={() =>
                setExpanded(expanded === "editor" ? null : "editor")
              }
            >
              {onOpenEditor ? (
                <FlyItem
                  label="Open Canvas"
                  hint="Build a cover or diagram page"
                  icon={<Plus className="size-3.5" strokeWidth={1.75} />}
                  indent
                  onClick={() => {
                    setOpenMenu(null);
                    setExpanded(null);
                    onOpenEditor();
                  }}
                />
              ) : null}
              {editorLibrary.length ? (
                editorLibrary.map((asset) => (
                  <FlyItem
                    key={asset.id}
                    label={asset.name}
                    hint="Saved Canvas page"
                    icon={
                      <LayoutTemplate
                        className="size-3.5"
                        strokeWidth={1.75}
                      />
                    }
                    indent
                    onClick={() => {
                      setOpenMenu(null);
                      setExpanded(null);
                      onInsertEditorAsset?.(asset);
                    }}
                  />
                ))
              ) : (
                <p className="px-3.5 py-1 text-[10px] text-zinc-400">
                  No saved Canvas pages yet
                </p>
              )}
            </ExpandItem>
          ) : null}
          {doc.format === "docs" ? (
            <FlyItem
              label="Image"
              hint="Project upload"
              icon={<ImageIcon className="size-3.5" strokeWidth={1.75} />}
              onClick={() =>
                pickInsert({
                  type: "asset-embed",
                  kind: "snapshot",
                  title: "Image",
                })
              }
            />
          ) : null}
          {doc.format === "docs" && onSearchExports ? (
            <FlyItem
              label="Search From Exports"
              hint="Maps, charts, tables from projects you own"
              icon={<Search className="size-3.5" strokeWidth={1.75} />}
              onClick={() => {
                setOpenMenu(null);
                onSearchExports();
              }}
            />
          ) : null}
          {doc.format === "docs" ? <FlySep /> : null}
          {isEditor ? (
            <>
              <FlyItem
                label="Media"
                hint="Project image upload"
                icon={<ImageIcon className="size-3.5" strokeWidth={1.75} />}
                onClick={() =>
                  pickInsert({
                    type: "asset-embed",
                    kind: "snapshot",
                    title: "Media",
                  })
                }
              />
              <ExpandItem
                label="Shapes"
                icon={<SquareStack className="size-3.5" strokeWidth={1.75} />}
                open={expanded === "shapes"}
                onToggle={() =>
                  setExpanded(expanded === "shapes" ? null : "shapes")
                }
              >
                {(
                  [
                    ["rect", "Rectangle"],
                    ["ellipse", "Ellipse"],
                    ["triangle", "Triangle"],
                    ["line", "Line"],
                  ] as const
                ).map(([id, label]) => (
                  <FlyItem
                    key={id}
                    label={label}
                    indent
                    onClick={() => pickInsert({ type: "shape", shape: id })}
                  />
                ))}
              </ExpandItem>
              <FlySep />
              <ExpandItem
                label="Dynamic Text"
                icon={<Sparkles className="size-3.5" strokeWidth={1.75} />}
                arrow
                open={expanded === "dynamic"}
                onToggle={() =>
                  setExpanded(expanded === "dynamic" ? null : "dynamic")
                }
              >
                {DYNAMIC_TEXT_HINTS.map((h) => (
                  <FlyItem
                    key={h.key}
                    icon={<Sparkles className="size-3.5" />}
                    label={h.label}
                    hint={`{{${h.key}}}`}
                    indent
                    onClick={() => {
                      onInsertDynamicToken(h.key);
                      setOpenMenu(null);
                      setExpanded(null);
                    }}
                  />
                ))}
              </ExpandItem>
            </>
          ) : (
            <>
          <ExpandItem
            label="Chart"
            icon={<BarChart3 className="size-3.5" strokeWidth={1.75} />}
            open={expanded === "asset"}
            onToggle={() => setExpanded(expanded === "asset" ? null : "asset")}
          >
            {embedCharts.length ? (
              embedCharts.map((a) => (
                <FlyItem
                  key={a.id}
                  label={a.title}
                  indent
                  onClick={() =>
                    pickInsert({
                      type: "asset-embed",
                      kind: "chart",
                      sourceBlockId: a.id,
                      title: a.title,
                    })
                  }
                />
              ))
            ) : (
              <p className="px-3.5 py-1 text-[10px] text-zinc-400">No chart assets yet</p>
            )}
          </ExpandItem>
          <ExpandItem
            label="Table"
            icon={<Table2 className="size-3.5" strokeWidth={1.75} />}
            open={expanded === "table"}
            onToggle={() => setExpanded(expanded === "table" ? null : "table")}
          >
            {embedTables.length ? (
              embedTables.map((t) => (
                <FlyItem
                  key={t.id}
                  label={t.title}
                  indent
                  onClick={() =>
                    pickInsert({
                      type: "asset-embed",
                      kind: "table",
                      sourceBlockId: t.id,
                      title: t.title,
                    })
                  }
                />
              ))
            ) : (
              <p className="px-3.5 py-1 text-[10px] text-zinc-400">No table assets yet</p>
            )}
          </ExpandItem>
          <ExpandItem
            label="Figure"
            icon={<SquareStack className="size-3.5" strokeWidth={1.75} />}
            open={expanded === "figure"}
            onToggle={() =>
              setExpanded(expanded === "figure" ? null : "figure")
            }
          >
            <FlyItem
              label="New Figure"
              hint="KPI · same settings as the Figure pane"
              indent
              onClick={() =>
                pickInsert({
                  type: "asset-embed",
                  kind: "stats",
                  title: "Figure",
                  figureMode: "derived",
                  variableValue: "—",
                  figureDerive: {
                    kind: "aggregate",
                    aggregation: "count",
                    projectLayerId: "",
                    valueField: "",
                    displayField: null,
                    which: "max",
                  },
                })
              }
            />
            {embedFigures.length ? (
              embedFigures.map((a) => (
                <FlyItem
                  key={a.id}
                  label={a.title}
                  indent
                  onClick={() => {
                    const fig = a.type === "figure" ? a : null;
                    pickInsert({
                      type: "asset-embed",
                      kind: "stats",
                      sourceBlockId: a.id,
                      title: "Figure",
                      figureMode: "derived",
                      variableLabel: fig?.label || "",
                      variableValue: "—",
                      figureDerive: fig?.figureDerive,
                    });
                  }}
                />
              ))
            ) : (
              <p className="px-3.5 py-1 text-[10px] text-zinc-400">
                No board figures yet — Save as Figure from the attribute table
              </p>
            )}
          </ExpandItem>
          {doc.format !== "docs" ? (
            <>
              <FlySep />
              <FlyItem
                label="Image"
                hint="Project upload"
                icon={<ImageIcon className="size-3.5" strokeWidth={1.75} />}
                onClick={() =>
                  pickInsert({
                    type: "asset-embed",
                    kind: "snapshot",
                    title: "Image",
                  })
                }
              />
              <FlySep />
            </>
          ) : null}
          <ExpandItem
            label="Dynamic Text"
            icon={<Sparkles className="size-3.5" strokeWidth={1.75} />}
            arrow
            open={expanded === "dynamic"}
            onToggle={() => setExpanded(expanded === "dynamic" ? null : "dynamic")}
          >
            {DYNAMIC_TEXT_HINTS.map((h) => (
              <FlyItem
                key={h.key}
                icon={<Sparkles className="size-3.5" />}
                label={h.label}
                hint={`{{${h.key}}}`}
                indent
                onClick={() => {
                  onInsertDynamicToken(h.key);
                  setOpenMenu(null);
                  setExpanded(null);
                }}
              />
            ))}
          </ExpandItem>
            </>
          )}
        </Flyout>
      ) : null}

      {openMenu === "map" ? (
        <Flyout onClose={() => setOpenMenu(null)}>
          <FlyTitle>Map</FlyTitle>
          {embedMaps.length ? (
            embedMaps.map((m) => (
              <FlyItem
                key={m.id}
                label={m.title}
                icon={<MapIcon className="size-3.5" strokeWidth={1.75} />}
                onClick={() =>
                  pickInsert({ type: "map-embed", mapBlockId: m.id })
                }
              />
            ))
          ) : (
            <p className="px-3.5 py-1 text-[10px] text-zinc-400">
              No map blocks yet
            </p>
          )}
          <FlySep />
          <FlyTitle>Elements</FlyTitle>
          {MAP_CHROME_OPTIONS.map((o) =>
            embedMaps.length > 1 ? (
              <ExpandItem
                key={o.kind}
                label={o.label}
                icon={mapChromeIcon(o.kind)}
                open={expanded === `chrome-${o.kind}`}
                onToggle={() =>
                  setExpanded(
                    expanded === `chrome-${o.kind}` ? null : `chrome-${o.kind}`,
                  )
                }
              >
                {embedMaps.map((m) => (
                  <FlyItem
                    key={m.id}
                    label={m.title}
                    hint={o.hint}
                    indent
                    onClick={() =>
                      pickElement({
                        type: "map-chrome",
                        chrome: o.kind,
                        mapBlockId: m.id,
                      })
                    }
                  />
                ))}
              </ExpandItem>
            ) : (
              <FlyItem
                key={o.kind}
                label={o.label}
                hint={o.hint}
                icon={mapChromeIcon(o.kind)}
                onClick={() =>
                  pickElement({
                    type: "map-chrome",
                    chrome: o.kind,
                    mapBlockId: defaultChromeMapId(),
                  })
                }
              />
            ),
          )}
        </Flyout>
      ) : null}

      {openMenu === "text" && doc.format !== "docs" ? (
        <Flyout onClose={() => setOpenMenu(null)}>
          <FlyTitle>Text</FlyTitle>
          <FlyItem label="Title" onClick={() => pickInsert({ type: "text", role: "title" })} />
          <FlyItem label="Header 1" onClick={() => pickInsert({ type: "text", role: "heading" })} />
          <FlyItem label="Sub Header" onClick={() => pickInsert({ type: "text", role: "subheading" })} />
          <FlyItem label="Paragraph" onClick={() => pickInsert({ type: "text", role: "paragraph" })} />
        </Flyout>
      ) : null}

      {openMenu === "view" && doc.format !== "docs" ? (
        <Flyout onClose={() => setOpenMenu(null)}>
          <FlyTitle>Editor Guides</FlyTitle>
          {!hideGridSnap ? (
            <>
              <ToggleRow
                label="Gridlines"
                checked={view.showGrid}
                onChange={(v) => onChangeView({ showGrid: v })}
              />
              <ToggleRow label="Snap" checked={view.snap} onChange={(v) => onChangeView({ snap: v })} />
            </>
          ) : null}
          <ToggleRow
            label="Margins"
            checked={view.showMargins}
            onChange={(v) => onChangeView({ showMargins: v })}
          />
          <div className="flex items-center justify-between px-2.5 py-1.5 text-[11px] text-zinc-700">
            Inset
            <input
              type="number"
              min={0}
              max={160}
              step={4}
              value={view.inset}
              onChange={(e) => onChangeView({ inset: clampInset(Number(e.target.value) || 0) })}
              className="w-14 rounded border-0 bg-zinc-100/80 px-1.5 py-0.5 text-right"
            />
          </div>
          <div className="flex items-center justify-between px-2.5 py-1.5 text-[11px] text-zinc-700">
            Page Color
            <input
              type="color"
              value={view.pageColor}
              onChange={(e) => onChangeView({ pageColor: e.target.value })}
              className="size-5 cursor-pointer rounded border border-zinc-200"
            />
          </div>
        </Flyout>
      ) : null}

      {openMenu === "export"
        ? createPortal(
            <ExportPortalMenu
              format={doc.format}
              anchorRect={exportAnchorRect}
              onClose={() => setOpenMenu(null)}
              onRun={runExport}
            />,
            document.body,
          )
        : null}
      </div>
      {contextSlot ? (
        doc.format === "docs" ? (
          <div className="border-t border-zinc-100 bg-zinc-50/40">
            {contextSlot}
          </div>
        ) : (
          <div className="absolute inset-x-0 top-full z-30 border-b border-zinc-200/90 bg-white/95 shadow-sm backdrop-blur-[2px]">
            {contextSlot}
          </div>
        )
      ) : null}
    </div>
  );
}

function ExportPortalMenu({
  format,
  anchorRect,
  onClose,
  onRun,
}: {
  format: DesignFormat;
  anchorRect: DOMRect | null;
  onClose: () => void;
  onRun: (
    format: "png" | "jpeg" | "pdf",
    resolution: DesignExportResolution,
    includeTemplateSlides?: boolean,
  ) => void;
}) {
  const [resolution, setResolution] = useState<DesignExportResolution>("high");
  /** Presentation PDF — off by default so Template Slides stay out of the deliverable. */
  const [includeTemplateSlides, setIncludeTemplateSlides] = useState(false);
  const top = anchorRect ? anchorRect.bottom + 4 : 60;
  const left = anchorRect ? Math.max(8, anchorRect.right - 240) : 8;
  const fileFormats = designFileExportFormats(format);
  const isPresentation = format === "presentation";

  const formatLabels: Record<"pdf" | "png" | "jpeg", string> = {
    pdf: "PDF",
    png: "PNG Image",
    jpeg: "JPEG Image",
  };

  return (
    <>
      <button
        type="button"
        aria-label="Dismiss export menu"
        className="fixed inset-0 z-[95] cursor-default"
        onClick={onClose}
      />
      <div
        className="fixed z-[96] w-[240px] rounded-lg border border-zinc-200 bg-white py-1.5 shadow-xl"
        style={{ top, left }}
        onClick={(e) => e.stopPropagation()}
      >
        {!fileFormats.length ? (
          <p className="px-3 pb-2 text-[11px] font-medium text-[var(--accent)]">
            Use Publish For A Live Browser Storymap.
          </p>
        ) : (
          <>
            <p className="px-3 pt-0.5 pb-1 text-[9px] font-semibold tracking-wide text-zinc-400 uppercase">
              Resolution
            </p>
            {(
              [
                ["standard", "Standard", "Fast · screen"],
                ["high", "High", "Default · sharp"],
                ["print", "Print", "Slow · max detail"],
              ] as const
            ).map(([res, label, resHint]) => (
              <button
                key={res}
                type="button"
                className={`flex w-full cursor-pointer items-center justify-between px-3 py-1.5 text-left text-[11px] ${
                  resolution === res
                    ? "bg-[var(--accent-soft)] text-zinc-900"
                    : "text-zinc-700 hover:bg-zinc-50"
                }`}
                onClick={() => setResolution(res)}
              >
                <span className="font-medium">{label}</span>
                <span className="text-[10px] text-zinc-400">{resHint}</span>
              </button>
            ))}
            {isPresentation ? (
              <>
                <div className="my-1.5 border-t border-zinc-100" />
                <label className="flex cursor-pointer items-start gap-2 px-3 py-1.5 text-left hover:bg-zinc-50">
                  <input
                    type="checkbox"
                    className="mt-0.5 size-3 shrink-0 accent-[var(--accent)]"
                    checked={includeTemplateSlides}
                    onChange={(e) =>
                      setIncludeTemplateSlides(e.target.checked)
                    }
                  />
                  <span>
                    <span className="block text-[11px] font-medium text-zinc-800">
                      Include Template Slide(s)
                    </span>
                    <span className="block text-[10px] text-zinc-400">
                      Off by default · Workflow masters stay out of the PDF
                    </span>
                  </span>
                </label>
              </>
            ) : null}
            <div className="my-1.5 border-t border-zinc-100" />
            <p className="px-3 pt-0.5 pb-1 text-[9px] font-semibold tracking-wide text-zinc-400 uppercase">
              Download
            </p>
            {fileFormats.map((fmt) => (
              <button
                key={fmt}
                type="button"
                className="block w-full cursor-pointer px-3 py-1.5 text-left text-[11px] font-medium text-zinc-800 hover:bg-zinc-50"
                onClick={() =>
                  onRun(
                    fmt,
                    resolution,
                    isPresentation ? includeTemplateSlides : undefined,
                  )
                }
              >
                {formatLabels[fmt]}
              </button>
            ))}
          </>
        )}
      </div>
    </>
  );
}

function mapChromeIcon(kind: string) {
  const cls = "size-3.5";
  if (kind === "legend") return <List className={cls} strokeWidth={1.75} />;
  if (kind === "north-arrow")
    return <Compass className={cls} strokeWidth={1.75} />;
  if (kind === "scale-bar") return <Ruler className={cls} strokeWidth={1.75} />;
  return <Copyright className={cls} strokeWidth={1.75} />;
}

function RibbonBtn({
  active,
  onClick,
  onMouseDown,
  children,
  title,
}: {
  active?: boolean;
  onClick: () => void;
  onMouseDown?: (e: ReactMouseEvent<HTMLButtonElement>) => void;
  children: ReactNode;
  title?: string;
}) {
  return (
    <button
      type="button"
      title={title}
      onMouseDown={onMouseDown}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      className={`inline-flex cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium ${
        active ? "bg-[var(--accent-soft)] text-[var(--accent)]" : "text-zinc-600 hover:bg-zinc-100"
      }`}
    >
      {children}
    </button>
  );
}

function Flyout({ children, onClose }: { children: ReactNode; onClose: () => void }) {
  return (
    <div
      className="absolute top-full left-2 z-40 mt-1 max-h-[70vh] w-56 overflow-y-auto rounded-md border border-zinc-200 bg-white py-1 shadow-lg"
      onClick={(e) => e.stopPropagation()}
    >
      {children}
    </div>
  );
}

function FlyTitle({ children }: { children: ReactNode }) {
  return (
    <p className="px-2.5 pt-1 pb-0.5 text-[9px] font-semibold tracking-wide text-zinc-400 uppercase">
      {children}
    </p>
  );
}

function FlySep() {
  return <div className="my-1 border-t border-zinc-100" />;
}

function FlyItem({
  label,
  onClick,
  icon,
  hint,
  indent,
}: {
  label: string;
  onClick: () => void;
  icon?: ReactNode;
  hint?: string;
  indent?: boolean;
}) {
  return (
    <button
      type="button"
      title={hint}
      onClick={onClick}
      className={`flex w-full cursor-pointer items-center gap-2 py-1.5 text-left text-[11px] text-zinc-700 hover:bg-zinc-50 ${
        indent ? "pl-6 pr-2.5" : "px-2.5"
      }`}
    >
      {icon ? (
        <span className="inline-flex shrink-0 text-zinc-500">{icon}</span>
      ) : null}
      <span className="min-w-0 flex-1 truncate">{label}</span>
    </button>
  );
}

function ExpandItem({
  label,
  open,
  onToggle,
  children,
  arrow = true,
  icon,
}: {
  label: string;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
  arrow?: boolean;
  icon?: ReactNode;
}) {
  return (
    <div>
      <button
        type="button"
        onClick={onToggle}
        className="flex w-full cursor-pointer items-center gap-2 px-2.5 py-1.5 text-left text-[11px] text-zinc-700 hover:bg-zinc-50"
      >
        {icon ? (
          <span className="inline-flex shrink-0 text-zinc-500">{icon}</span>
        ) : null}
        <span className="min-w-0 flex-1 truncate">{label}</span>
        {arrow ? (
          <ChevronDown className={`size-3 text-zinc-400 transition-transform ${open ? "rotate-180" : ""}`} />
        ) : null}
      </button>
      {open ? <div className="bg-zinc-50/60 py-0.5">{children}</div> : null}
    </div>
  );
}

function ToggleRow({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <label className="flex cursor-pointer items-center justify-between px-2.5 py-1.5 text-[11px] text-zinc-700 hover:bg-zinc-50">
      {label}
      <input
        type="checkbox"
        className="accent-check"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
    </label>
  );
}
