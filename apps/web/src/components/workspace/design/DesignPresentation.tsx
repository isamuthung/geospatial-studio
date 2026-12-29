"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { ChevronLeft, ChevronRight, Plus, Trash2, LayoutTemplate } from "lucide-react";

import {
  activeDesignBlocks,
  activeDesignSlide,
  patchActiveBlocks,
  type DesignBlock,
  type DesignDocument,
} from "@/lib/design-document";
import { useLatestRef } from "@/lib/use-latest-ref";
import {
  buildPresentationLayoutBlocks,
  newSlideFromLayout,
  type PresentationLayoutId,
} from "@/lib/design-presentation-layouts";
import type { DynamicTextContext } from "@/lib/design-variables";
import type { MapBlock, PlaceholderBlock, SavedMapView } from "@/lib/workspace-board";
import { matchKeybind } from "@/lib/workspace-keybinds";
import { DesignFreeformCanvas, type PlaceKind } from "@/components/workspace/design/DesignFreeformCanvas";
import { PresentationLayoutPicker } from "@/components/workspace/design/PresentationLayoutPicker";
import { APP_LIMITS } from "@/lib/app-limits";

type Props = {
  doc: DesignDocument;
  dynamicCtx: DynamicTextContext;
  embedMaps: MapBlock[];
  embedAssets: PlaceholderBlock[];
  mapOverlays?: import("@/components/workspace/WorkspaceMapView").MapOverlay[];
  showMapLabels?: boolean;
  hideOutsideStudyArea?: boolean;
  pageRef: RefObject<HTMLDivElement | null>;
  placeKind: PlaceKind | null;
  onCancelPlace: () => void;
  onPlace: (block: DesignBlock) => void;
  onChangeDoc: (doc: DesignDocument) => void;
  /**
   * Prefer the parent's docRef-aware block updater (DesignWorkspaceTab.setBlocks).
   * Local stale closures overwrite StyleToolbar patches on text blur.
   */
  onChangeBlocks?: (
    next: DesignBlock[] | ((previous: DesignBlock[]) => DesignBlock[]),
  ) => void;
  onToast: (msg: string) => void;
  mapAdjustId: string | null;
  onMapAdjustId: (id: string | null) => void;
  selectedIds: string[];
  onSelectedIds: (ids: string[]) => void;
  studyArea?: Record<string, unknown> | null;
  savedMapViews?: SavedMapView[];
  /** slidesPerPresentation from effective policy (bootstrap default when omitted). */
  layoutPickerOpen?: boolean;
  onLayoutPickerOpenChange?: (open: boolean) => void;
  /** Style / inspector chrome over the canvas only. */
  chrome?: ReactNode;
  previewAssetRows?: Record<string, Record<string, unknown>[]>;
  projectId?: string;
  workflowCaptureKey?: string | null;
  workflowMapAutoFit?: boolean;
  exportModeForced?: boolean;
  geojsonByLayer?: Record<
    string,
    import("@/lib/layer-filter").FeatureCollection | undefined
  >;
  onOpenAssetEdit?: (blockId: string) => void;
  /** Slideshow — hide filmstrip, black stage, keyboard nav. */
  presentMode?: boolean;
  onExitPresent?: () => void;
  /** Ease page zoom while the inspector column width animates. */
  smoothZoom?: boolean;
  /** Keep the slide fully visible without writing `doc.view.zoom`. */
  containInViewport?: boolean;
  /** Project setting — browser spell check on text. Default true. */
  spellCheckEnabled?: boolean;
  /** Version History — view slides only. */
  readOnly?: boolean;
};

export function DesignPresentation(props: Props) {
  const {
    doc,
    dynamicCtx,
    embedMaps,
    embedAssets,
    mapOverlays = [],
    showMapLabels = true,
    hideOutsideStudyArea = false,
    pageRef,
    placeKind,
    onCancelPlace,
    onPlace,
    onChangeDoc,
    onChangeBlocks: onChangeBlocksProp,
    onToast,
    mapAdjustId,
    onMapAdjustId,
    selectedIds,
    onSelectedIds,
    studyArea = null,
    savedMapViews = [],
    layoutPickerOpen: layoutPickerOpenProp,
    onLayoutPickerOpenChange,
    chrome,
    previewAssetRows = {},
    projectId,
    workflowCaptureKey = null,
    workflowMapAutoFit = false,
    exportModeForced = false,
    geojsonByLayer = {},
    onOpenAssetEdit,
    presentMode = false,
    onExitPresent,
    smoothZoom = false,
    containInViewport = false,
    spellCheckEnabled = true,
    readOnly = false,
  } = props;

  const [collapsed, setCollapsed] = useState(false);
  const [selectedSlideIds, setSelectedSlideIds] = useState<string[]>([]);
  const [layoutPickerLocal, setLayoutPickerLocal] = useState(false);
  const [layoutMode, setLayoutMode] = useState<"apply" | "new">("apply");
  const [dragSlideId, setDragSlideId] = useState<string | null>(null);
  const [dropEdge, setDropEdge] = useState<{
    id: string;
    edge: "before" | "after";
  } | null>(null);
  const anchorRef = useRef<string | null>(null);

  const layoutPickerOpen = layoutPickerOpenProp ?? layoutPickerLocal;
  function setLayoutPickerOpen(open: boolean) {
    if (onLayoutPickerOpenChange) onLayoutPickerOpenChange(open);
    else setLayoutPickerLocal(open);
  }

  const slides = doc.slides || [];
  const activeId = doc.activeSlideId || slides[0]?.id;
  const blocks = activeDesignBlocks(doc);
  const aspect = doc.pageHeight / Math.max(1, doc.pageWidth);
  const docRef = useLatestRef(doc);

  useEffect(() => {
    const id = window.setTimeout(() => {
      setSelectedSlideIds((prev) => {
        const next = prev.filter((sid) => slides.some((s) => s.id === sid));
        if (next.length) return next;
        return activeId ? [activeId] : [];
      });
    }, 0);
    return () => window.clearTimeout(id);
  }, [slides, activeId]);

  function setBlocks(
    next: DesignBlock[] | ((previous: DesignBlock[]) => DesignBlock[]),
  ) {
    if (onChangeBlocksProp) {
      onChangeBlocksProp(next);
      return;
    }
    // Fallback: resolve against latest doc, not a stale render closure.
    const prev = activeDesignBlocks(docRef.current);
    const resolved = typeof next === "function" ? next(prev) : next;
    onChangeDoc(patchActiveBlocks(docRef.current, resolved));
  }

  function selectSlide(
    id: string,
    e?: { shiftKey?: boolean; ctrlKey?: boolean; metaKey?: boolean },
  ) {
    const idx = slides.findIndex((s) => s.id === id);
    if (idx < 0) return;

    if (e?.shiftKey && anchorRef.current) {
      const a = slides.findIndex((s) => s.id === anchorRef.current);
      if (a >= 0) {
        const lo = Math.min(a, idx);
        const hi = Math.max(a, idx);
        setSelectedSlideIds(slides.slice(lo, hi + 1).map((s) => s.id));
        onChangeDoc({ ...doc, activeSlideId: id });
        onSelectedIds([]);
        return;
      }
    }

    if (e?.ctrlKey || e?.metaKey) {
      setSelectedSlideIds((prev) => {
        const has = prev.includes(id);
        const next = has ? prev.filter((x) => x !== id) : [...prev, id];
        return next.length ? next : [id];
      });
      anchorRef.current = id;
      onChangeDoc({ ...doc, activeSlideId: id });
      onSelectedIds([]);
      return;
    }

    setSelectedSlideIds([id]);
    anchorRef.current = id;
    onChangeDoc({ ...doc, activeSlideId: id });
    onSelectedIds([]);
  }

  function reorderSlides(fromIds: string[], targetId: string, edge: "before" | "after") {
    const moving = new Set(fromIds);
    const rest = slides.filter((s) => !moving.has(s.id));
    const targetIdx = rest.findIndex((s) => s.id === targetId);
    if (targetIdx < 0) return;
    const insertAt = edge === "before" ? targetIdx : targetIdx + 1;
    const order = slides.map((s) => s.id);
    const moved = slides
      .filter((s) => moving.has(s.id))
      .sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
    const next = [...rest.slice(0, insertAt), ...moved, ...rest.slice(insertAt)];
    onChangeDoc({ ...doc, slides: next });
  }

  function removeSlides(ids: string[]) {
    if (!ids.length || ids.length >= slides.length) {
      onToast("Keep at least one slide");
      return;
    }
    const remove = new Set(ids);
    const indices = ids
      .map((id) => slides.findIndex((s) => s.id === id))
      .filter((i) => i >= 0)
      .sort((a, b) => a - b);
    const next = slides.filter((s) => !remove.has(s.id));
    const pivot = indices[0] ?? 0;
    const beforeId = pivot > 0 ? slides[pivot - 1]?.id : null;
    const nextActive =
      beforeId && !remove.has(beforeId)
        ? beforeId
        : next[Math.min(pivot, Math.max(0, next.length - 1))]?.id ||
          next[0]?.id ||
          null;
    onChangeDoc({
      ...doc,
      slides: next,
      activeSlideId: nextActive,
    });
    setSelectedSlideIds(nextActive ? [nextActive] : []);
    anchorRef.current = nextActive;
  }

  function deleteSelectedSlides() {
    const ids = selectedSlideIds.length
      ? selectedSlideIds
      : activeId
        ? [activeId]
        : [];
    removeSlides(ids);
  }

  function addBlankSlide() {
    if (slides.length >= APP_LIMITS.slides) {
      onToast(`A presentation holds up to ${APP_LIMITS.slides} slides`);
      return;
    }
    const slide = newSlideFromLayout(
      "blank",
      doc.pageWidth,
      doc.pageHeight,
      `Slide ${slides.length + 1}`,
    );
    onChangeDoc({
      ...doc,
      slides: [...slides, slide],
      activeSlideId: slide.id,
    });
    setSelectedSlideIds([slide.id]);
    anchorRef.current = slide.id;
    onSelectedIds([]);
  }

  function applyLayout(layoutId: PresentationLayoutId) {
    if (layoutMode === "new") {
      if (slides.length >= APP_LIMITS.slides) {
        onToast(`A presentation holds up to ${APP_LIMITS.slides} slides`);
        return;
      }
      const slide = newSlideFromLayout(
        layoutId,
        doc.pageWidth,
        doc.pageHeight,
        `Slide ${slides.length + 1}`,
      );
      onChangeDoc({
        ...doc,
        slides: [...slides, slide],
        activeSlideId: slide.id,
      });
      setSelectedSlideIds([slide.id]);
      anchorRef.current = slide.id;
      onSelectedIds([]);
    } else {
      const id = activeId;
      if (!id) return;
      const blocksNext = buildPresentationLayoutBlocks(
        layoutId,
        doc.pageWidth,
        doc.pageHeight,
      );
      onChangeDoc({
        ...doc,
        slides: slides.map((s) =>
          s.id === id ? { ...s, blocks: blocksNext } : s,
        ),
      });
      onSelectedIds([]);
      onToast("Layout Applied");
    }
    setLayoutPickerOpen(false);
  }

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      if (
        target?.closest(
          "input, textarea, select, [contenteditable='true'], [data-editable]",
        )
      ) {
        return;
      }
      if (matchKeybind("newSlide", e)) {
        e.preventDefault();
        addBlankSlide();
        return;
      }
      if (
        (e.key === "Delete" || e.key === "Backspace") &&
        selectedSlideIds.length
      ) {
        const inStrip = target?.closest("[data-slide-strip]");
        if (inStrip) {
          e.preventDefault();
          deleteSelectedSlides();
        }
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, slides.length, selectedSlideIds]);

  useEffect(() => {
    function onOpen(e: Event) {
      const detail = (e as CustomEvent<{ mode?: "apply" | "new" }>).detail;
      setLayoutMode(detail?.mode === "new" ? "new" : "apply");
      setLayoutPickerOpen(true);
    }
    window.addEventListener("design-presentation-layouts", onOpen);
    return () =>
      window.removeEventListener("design-presentation-layouts", onOpen);
  }, []);

  useEffect(() => {
    if (!presentMode) return;
    function go(delta: number) {
      const idx = slides.findIndex((s) => s.id === activeId);
      if (idx < 0) return;
      const next = slides[idx + delta];
      if (!next) return;
      onChangeDoc({ ...doc, activeSlideId: next.id });
      setSelectedSlideIds([next.id]);
      onSelectedIds([]);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        onExitPresent?.();
        return;
      }
      if (
        e.key === "ArrowRight" ||
        e.key === "ArrowDown" ||
        e.key === "PageDown" ||
        e.key === " "
      ) {
        e.preventDefault();
        go(1);
        return;
      }
      if (
        e.key === "ArrowLeft" ||
        e.key === "ArrowUp" ||
        e.key === "PageUp" ||
        e.key === "Backspace"
      ) {
        e.preventDefault();
        go(-1);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [
    presentMode,
    slides,
    activeId,
    doc,
    onChangeDoc,
    onExitPresent,
    onSelectedIds,
  ]);

  /** Slightly compact thumbs (Google Slides–like filmstrip, not full-bleed wide). */
  const thumbWidth = 108;
  const thumbHeight = Math.round(thumbWidth * aspect);
  const groups = useMemo(() => ["Basic", "Map", "Data", "Media"] as const, []);

  return (
    <div
      className={`flex h-full min-h-0 flex-1 ${presentMode ? "bg-black" : ""}`}
    >
      {!presentMode ? (
      <div
        data-slide-strip
        tabIndex={0}
        className={`relative flex shrink-0 flex-col border-r border-[#dadce0] bg-[#f8f9fa] outline-none transition-all ${
          collapsed ? "w-8" : "w-[156px]"
        }`}
      >
        <button
          type="button"
          className="absolute top-1.5 left-1 z-10 flex size-6 cursor-pointer items-center justify-center rounded text-zinc-400 hover:bg-zinc-200/70 hover:text-zinc-700"
          onClick={() => setCollapsed(!collapsed)}
          title={collapsed ? "Expand Slides" : "Collapse Slides"}
        >
          {collapsed ? (
            <ChevronRight className="size-3.5" />
          ) : (
            <ChevronLeft className="size-3.5" />
          )}
        </button>
        {!collapsed ? (
          <div className="no-scrollbar flex-1 space-y-3.5 overflow-y-auto px-2.5 pt-9 pb-3">
            {slides.map((s, i) => {
              const selected = selectedSlideIds.includes(s.id);
              const showBefore =
                dropEdge?.id === s.id && dropEdge.edge === "before";
              const showAfter =
                dropEdge?.id === s.id && dropEdge.edge === "after";
              return (
                <div
                  key={s.id}
                  draggable={!readOnly}
                  onDragStart={(e) => {
                    if (readOnly) return;
                    const moving = selectedSlideIds.includes(s.id)
                      ? selectedSlideIds
                      : [s.id];
                    if (!selectedSlideIds.includes(s.id)) {
                      setSelectedSlideIds([s.id]);
                    }
                    setDragSlideId(s.id);
                    e.dataTransfer.effectAllowed = "move";
                    e.dataTransfer.setData("text/plain", moving.join(","));
                  }}
                  onDragEnd={() => {
                    setDragSlideId(null);
                    setDropEdge(null);
                  }}
                  onDragOver={(e) => {
                    if (!dragSlideId || dragSlideId === s.id) return;
                    if (
                      selectedSlideIds.includes(s.id) &&
                      selectedSlideIds.includes(dragSlideId)
                    )
                      return;
                    e.preventDefault();
                    const rect = (
                      e.currentTarget as HTMLElement
                    ).getBoundingClientRect();
                    const edge =
                      e.clientY < rect.top + rect.height / 2
                        ? "before"
                        : "after";
                    setDropEdge({ id: s.id, edge });
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    const raw =
                      e.dataTransfer.getData("text/plain") ||
                      selectedSlideIds.join(",");
                    const ids = raw.split(",").filter(Boolean);
                    if (dropEdge && ids.length) {
                      reorderSlides(ids, dropEdge.id, dropEdge.edge);
                    }
                    setDragSlideId(null);
                    setDropEdge(null);
                  }}
                  onClick={(e) =>
                    selectSlide(s.id, {
                      shiftKey: e.shiftKey,
                      ctrlKey: e.ctrlKey,
                      metaKey: e.metaKey,
                    })
                  }
                  className={`group relative flex cursor-pointer items-center gap-1.5 ${
                    dragSlideId === s.id ? "opacity-50" : ""
                  }`}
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
                  <span className="w-3.5 shrink-0 text-right text-[11px] tabular-nums text-[#5f6368]">
                    {i + 1}
                  </span>
                  <div className="relative shrink-0">
                    <div
                      className={`overflow-hidden rounded-[8px] bg-white ${
                        selected
                          ? "outline outline-[3px] outline-offset-0 outline-[var(--accent)]"
                          : "ring-1 ring-[#dadce0] group-hover:ring-[#bdc1c6]"
                      }`}
                      style={{ width: thumbWidth, height: thumbHeight }}
                    >
                      <SlideThumbPreview
                        blocks={s.blocks}
                        pageW={doc.pageWidth}
                        pageH={doc.pageHeight}
                        width={thumbWidth}
                        height={thumbHeight}
                        pageColor={doc.view.pageColor || "#ffffff"}
                      />
                    </div>
                    {s.isWorkflowTemplate ? (
                      <span
                        className="absolute bottom-1 left-1 max-w-[calc(100%-8px)] truncate rounded bg-[var(--accent)] px-1 py-px text-[6px] font-semibold tracking-wide text-white uppercase"
                        title="Template Slide"
                      >
                        TEMPLATE
                      </span>
                    ) : null}
                    {s.generatedFromWorkflow ? (
                      <span
                        className="absolute bottom-1 left-1 max-w-[90%] truncate rounded bg-zinc-800/80 px-1 py-px text-[8px] font-medium text-white"
                        title={s.generatedFromWorkflow.countyName}
                      >
                        {s.generatedFromWorkflow.countyName}
                      </span>
                    ) : null}
                    <div className={`absolute -top-1.5 -right-1.5 flex items-center gap-0.5 opacity-0 group-hover:opacity-100 ${readOnly ? "hidden" : ""}`}>
                      {!s.generatedFromWorkflow ? (
                        <button
                          type="button"
                          className={`flex size-5 cursor-pointer items-center justify-center rounded-full bg-white shadow ring-1 ring-zinc-200 ${
                            s.isWorkflowTemplate
                              ? "text-[var(--accent)]"
                              : "text-zinc-400 hover:text-[var(--accent)]"
                          }`}
                          title={
                            s.isWorkflowTemplate
                              ? "Unmark Template Slide"
                              : "Mark as Template Slide"
                          }
                          onClick={(e) => {
                            e.stopPropagation();
                            onChangeDoc({
                              ...doc,
                              slides: slides.map((slide) =>
                                slide.id === s.id
                                  ? {
                                      ...slide,
                                      isWorkflowTemplate: !slide.isWorkflowTemplate,
                                    }
                                  : slide,
                              ),
                            });
                          }}
                          aria-label="Toggle Template Slide"
                        >
                          <LayoutTemplate className="size-2.5" strokeWidth={2} />
                        </button>
                      ) : null}
                      {slides.length > 1 ? (
                        <button
                          type="button"
                          className="flex size-5 cursor-pointer items-center justify-center rounded-full bg-white text-zinc-400 shadow ring-1 ring-zinc-200 hover:text-red-500"
                          onClick={(e) => {
                            e.stopPropagation();
                            removeSlides([s.id]);
                          }}
                          aria-label="Remove Slide"
                        >
                          <Trash2 className="size-2.5" />
                        </button>
                      ) : null}
                    </div>
                  </div>
                </div>
              );
            })}
            {readOnly ? null : (
            <button
              type="button"
              className="ml-5 flex w-[108px] cursor-pointer items-center justify-center gap-1 rounded-[8px] border border-dashed border-[#dadce0] bg-white/80 py-2 text-[10.5px] text-[#5f6368] hover:border-[var(--accent)] hover:text-[var(--accent)]"
              onClick={addBlankSlide}
            >
              <Plus className="size-3" /> Add
            </button>
            )}
          </div>
        ) : null}
      </div>
      ) : null}

      <div className="relative min-h-0 min-w-0 flex-1">
        <div
          data-design-viewport
          className={`absolute inset-0 ${
            presentMode ? "overflow-hidden" : "no-scrollbar overflow-auto"
          }`}
          style={{
            paddingRight: presentMode ? 0 : undefined,
          }}
        >
          <DesignFreeformCanvas
            doc={doc}
            blocks={blocks}
            dynamicCtx={dynamicCtx}
            embedMaps={embedMaps}
            embedAssets={embedAssets}
            mapOverlays={mapOverlays}
            showMapLabels={showMapLabels}
            hideOutsideStudyArea={hideOutsideStudyArea}
            pageRef={pageRef}
            placeKind={presentMode || readOnly ? null : placeKind}
            onCancelPlace={onCancelPlace}
            onPlace={onPlace}
            onChangeBlocks={setBlocks}
            onToast={onToast}
            mapAdjustId={presentMode || readOnly ? null : mapAdjustId}
            onMapAdjustId={onMapAdjustId}
            selectedIds={presentMode || readOnly ? [] : selectedIds}
            readOnly={readOnly}
            onSelectedIds={onSelectedIds}
            studyArea={studyArea}
            savedMapViews={savedMapViews}
            previewAssetRows={previewAssetRows}
            projectId={projectId}
            workflowCaptureKey={workflowCaptureKey}
            workflowMapAutoFit={workflowMapAutoFit}
            exportModeForced={exportModeForced}
            presentMode={presentMode}
            smoothZoom={smoothZoom}
            containInViewport={containInViewport}
            geojsonByLayer={geojsonByLayer}
            slideChrome={activeDesignSlide(doc)}
            onOpenAssetEdit={onOpenAssetEdit}
            spellCheckEnabled={spellCheckEnabled}
          />
        </div>
        {!presentMode && !readOnly ? chrome : null}
      </div>

      {layoutPickerOpen && !presentMode && !readOnly ? (
        <PresentationLayoutPicker
          mode={layoutMode}
          groups={[...groups]}
          onPick={applyLayout}
          onClose={() => setLayoutPickerOpen(false)}
        />
      ) : null}
    </div>
  );
}

function SlideThumbPreview({
  blocks,
  pageW,
  pageH,
  width,
  height,
  pageColor,
}: {
  blocks: DesignBlock[];
  pageW: number;
  pageH: number;
  width: number;
  height: number;
  pageColor: string;
}) {
  const sx = width / pageW;
  const sy = height / pageH;
  return (
    <div className="relative h-full w-full" style={{ background: pageColor }}>
      {blocks.map((b) => {
        const f = b.frame;
        const style = {
          left: f.x * sx,
          top: f.y * sy,
          width: f.width * sx,
          height: f.height * sy,
        };
        if (b.type === "text") {
          return (
            <div key={b.id} className="absolute bg-zinc-200/80" style={style} />
          );
        }
        if (b.type === "map-embed") {
          return (
            <div
              key={b.id}
              className="absolute border border-emerald-200/80 bg-emerald-50/90"
              style={style}
            />
          );
        }
        if (b.type === "asset-embed" && (b.kind === "stats" || b.kind === "variable")) {
          return (
            <div
              key={b.id}
              className="absolute border border-violet-200/80 bg-violet-50/90"
              style={style}
            />
          );
        }
        if (b.type === "asset-embed" && b.kind === "snapshot") {
          return (
            <div
              key={b.id}
              className="absolute border border-amber-200/80 bg-amber-50/90"
              style={style}
            />
          );
        }
        if (b.type === "asset-embed" && b.kind === "chart") {
          return (
            <div
              key={b.id}
              className="absolute border border-sky-200/80 bg-sky-50/90"
              style={style}
            />
          );
        }
        return (
          <div
            key={b.id}
            className="absolute border border-zinc-200 bg-zinc-100/80"
            style={style}
          />
        );
      })}
    </div>
  );
}
