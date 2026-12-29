"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { createPortal } from "react-dom";
import { PanelRight, PictureInPicture2, X } from "lucide-react";

import { InfoTip } from "@/components/ui/InfoTip";
import {
  FloatingPaneWindow,
  type FloatingPaneGeometry,
} from "@/components/workspace/FloatingPaneWindow";
import {
  automationProductLabel,
  designFormatLabel,
} from "@/lib/design-document";
import { touchWorkflow, type WorkflowDefinition } from "@/lib/workflow";
import { WorkflowScopePane } from "@/components/workspace/workflow/WorkflowScopePane";

export const DEFAULT_WORKFLOW_SCOPE_GEOM: FloatingPaneGeometry = {
  x: 64,
  y: 72,
  w: 420,
  h: 560,
};

export type WorkflowScopeMode = "floating" | "docked";

type Props = {
  open: boolean;
  geometry: FloatingPaneGeometry;
  onGeometryChange: (g: FloatingPaneGeometry) => void;
  mode?: WorkflowScopeMode;
  onModeChange?: (mode: WorkflowScopeMode) => void;
  workflow: WorkflowDefinition;
  projectId: string;
  projectName: string;
  countyDatasetCount?: number;
  counties: { name: string; fips?: string | null }[];
  countiesLoading?: boolean;
  sheetDirty: boolean;
  running: boolean;
  runMessage?: string | null;
  runLog?: string[];
  showRemindBanner: boolean;
  onDismissRemind: () => void;
  onChange: (next: WorkflowDefinition) => void;
  onSheetDirtyChange: (dirty: boolean) => void;
  onClose: () => void;
  onValidateAndRun: () => void;
  onExportPrepared?: () => void;
  onPublishCollection?: () => void;
  publishingCollection?: boolean;
  previewSession?: import("@/lib/workflow-prepare").WorkflowPreviewSession | null;
  onPreviewRow?: (rowId: string) => void;
  boundaryType?: string | null;
  projectStudyAreaDisplay?: Record<string, unknown> | null;
  onRemoveVariable?: (variableId: string) => void;
  /** Remeasure dock host when workspace layout (split/fullscreen) changes. */
  layoutKey?: string | number;
  presentationSlides?: { id: string; title: string; isWorkflowTemplate?: boolean }[];
  onSyncTemplateMarks?: (slideIds: string[]) => void;
};

const DOCK_MIN_W = 280;
const DOCK_MAX_W = 560;
const DOCK_DEFAULT_W = 340;
const SNAP_EDGE_PX = 56;

type HostBox = {
  top: number;
  left: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
};

function readCanvasHostEl(): HTMLElement | null {
  if (typeof document === "undefined") return null;
  return document.querySelector(
    "[data-design-canvas-host]",
  ) as HTMLElement | null;
}

function readCanvasHost(): HostBox | null {
  const el = readCanvasHostEl();
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return {
    top: r.top,
    left: r.left,
    right: r.right,
    bottom: r.bottom,
    width: r.width,
    height: r.height,
  };
}

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

/** Compact title row: editable Workflow / Script name + info. */
function ScopeChromeTitle({
  workflow,
  onChange,
  running,
}: {
  workflow: WorkflowDefinition;
  onChange: (next: WorkflowDefinition) => void;
  running?: boolean;
}) {
  const formatLabel = designFormatLabel(workflow.template.format);
  const autoLabels = automationProductLabel(workflow.template.format);
  const isPresentation = workflow.template.format === "presentation";
  return (
    <div
      className={`flex min-w-0 flex-1 items-center gap-1.5 ${
        running ? "pointer-events-none opacity-45 saturate-50" : ""
      }`}
    >
      <input
        value={workflow.name}
        onChange={(e) =>
          onChange(touchWorkflow({ ...workflow, name: e.target.value }))
        }
        onPointerDown={(e) => e.stopPropagation()}
        placeholder={`${autoLabels.product} name`}
        className="min-w-0 flex-1 truncate border-0 bg-transparent text-[12px] font-semibold text-zinc-800 outline-none placeholder:text-zinc-400"
        aria-label={`${autoLabels.product} name`}
      />
      <InfoTip
        align="right"
        wide
        label={`${autoLabels.product} summary`}
        text={
          isPresentation
            ? `Script · ${formatLabel} · ${plural(workflow.scope.studyAreas.length, "study area")} · ${plural(workflow.scope.variables.length, "Script Variable")}\n\nPrepare freezes the current Presentation look. Insert Into Deck copies Template Slides into this slidedeck for each study area — it does not export separate Frame-style files.\n\nConfigure Template Slides on the Export tab before Prepare.`
            : `Template: ${formatLabel} · ${plural(workflow.scope.studyAreas.length, "study area")} · ${plural(workflow.scope.variables.length, "Workflow Variable")}\n\nPrepare freezes the current map look into this Workflow.\n\nIf you change Map 1 later, open Workflow again (or Prepare) so the run picks up the new look.\n\nDuplicate a map first if you want to keep the old look for Design.`
        }
      />
    </div>
  );
}

/**
 * Workflow / Script pane — floating window or right-edge overlay dock.
 * Dock is portaled into the Design canvas host (under the ribbon), flush right.
 * Width is resizable; horizontal position is locked when docked.
 */
export function WorkflowScopeFloating({
  open,
  geometry,
  onGeometryChange,
  mode: modeProp,
  onModeChange,
  onClose,
  layoutKey,
  ...paneProps
}: Props) {
  const [modeLocal, setModeLocal] = useState<WorkflowScopeMode>("docked");
  const mode = modeProp ?? modeLocal;
  function setMode(next: WorkflowScopeMode) {
    if (onModeChange) onModeChange(next);
    else setModeLocal(next);
  }

  const [snapHint, setSnapHint] = useState(false);
  const [dockWidth, setDockWidth] = useState(DOCK_DEFAULT_W);
  const [host, setHost] = useState<HostBox | null>(null);
  const [hostEl, setHostEl] = useState<HTMLElement | null>(null);
  const didInitDock = useRef(false);

  const dragRef = useRef<{
    kind: "resize";
    ox: number;
    startW: number;
  } | null>(null);

  const measureHost = useCallback(() => {
    const el = readCanvasHostEl();
    setHostEl(el);
    setHost(readCanvasHost());
  }, []);

  // First open → dock under the Design ribbon (not a floating popup).
  useEffect(() => {
    if (!open || didInitDock.current) return;
    didInitDock.current = true;
    queueMicrotask(() => {
      const box = readCanvasHost();
      if (box) {
        setDockWidth(
          Math.min(
            DOCK_MAX_W,
            Math.max(DOCK_MIN_W, Math.min(DOCK_DEFAULT_W, box.width * 0.36)),
          ),
        );
        setHost(box);
        setHostEl(readCanvasHostEl());
      }
      setMode("docked");
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one-shot on open
  }, [open]);

  useEffect(() => {
    if (!open || mode !== "docked") {
      if (typeof document !== "undefined") {
        document.documentElement.style.removeProperty("--workflow-scope-dock-w");
      }
      return;
    }

    let ro: ResizeObserver | null = null;
    let observed: Element | null = null;
    let raf = 0;

    const measure = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        measureHost();
      });
    };

    const attach = () => {
      const el = readCanvasHostEl();
      if (!el) {
        measure();
        return;
      }
      if (el === observed) {
        measure();
        return;
      }
      ro?.disconnect();
      observed = el;
      ro = new ResizeObserver(() => measure());
      ro.observe(el);
      if (el.parentElement) {
        ro.observe(el.parentElement);
      }
      measure();
    };

    attach();
    const raf2 = requestAnimationFrame(() => {
      requestAnimationFrame(measure);
    });
    window.addEventListener("resize", measure);
    const poll = window.setInterval(attach, 2000);

    return () => {
      window.removeEventListener("resize", measure);
      window.clearInterval(poll);
      cancelAnimationFrame(raf);
      cancelAnimationFrame(raf2);
      ro?.disconnect();
    };
  }, [open, mode, measureHost, layoutKey]);

  useEffect(() => {
    if (!open || mode !== "docked") return;
    const w = Math.round(dockWidth);
    document.documentElement.style.setProperty(
      "--workflow-scope-dock-w",
      `${w}px`,
    );
    return () => {
      document.documentElement.style.removeProperty("--workflow-scope-dock-w");
    };
  }, [open, mode, dockWidth]);

  function dockRight() {
    const box = readCanvasHost();
    if (box) {
      setDockWidth(
        Math.min(
          DOCK_MAX_W,
          Math.max(DOCK_MIN_W, Math.min(DOCK_DEFAULT_W, box.width * 0.36)),
        ),
      );
      setHost(box);
      setHostEl(readCanvasHostEl());
    }
    setMode("docked");
    setSnapHint(false);
  }

  function popOut() {
    if (typeof window !== "undefined") {
      onGeometryChange({
        ...geometry,
        x: Math.max(24, window.innerWidth - geometry.w - 24),
        y: Math.max(72, (host?.top ?? 72) + 8),
      });
    }
    setMode("floating");
  }

  function onDockResizeDown(e: ReactPointerEvent) {
    e.preventDefault();
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    dragRef.current = {
      kind: "resize",
      ox: e.clientX,
      startW: dockWidth,
    };
  }

  function onDockPointerMove(e: ReactPointerEvent) {
    const d = dragRef.current;
    const box = host || readCanvasHost();
    if (!d || !box) return;
    const dx = e.clientX - d.ox;
    // Dragging the left edge: move right → narrower.
    const nextW = Math.min(
      DOCK_MAX_W,
      Math.max(DOCK_MIN_W, d.startW - dx),
    );
    const maxW = Math.max(DOCK_MIN_W, box.width - 48);
    setDockWidth(Math.min(nextW, maxW));
  }

  function onDockPointerUp() {
    dragRef.current = null;
  }

  if (!open) return null;

  if (mode === "docked") {
    // Portal into the canvas host so dock never covers the Design ribbon above it.
    if (!hostEl || !host || !(host.height > 0)) {
      return null;
    }
    const maxW = Math.max(DOCK_MIN_W, host.width - 48);
    const width = Math.min(dockWidth, maxW);

    return createPortal(
      <div
        data-workflow-scope="docked"
        className="pointer-events-auto absolute inset-y-0 right-0 z-[30] flex flex-col overflow-hidden border-l border-zinc-200/80 bg-white shadow-xl"
        style={{ width }}
        onPointerMove={onDockPointerMove}
        onPointerUp={onDockPointerUp}
        onPointerCancel={onDockPointerUp}
      >
        {/* Left-edge resize only — no horizontal drag of the panel. */}
        <div
          role="separator"
          aria-orientation="vertical"
          title="Drag to resize"
          className="absolute top-0 bottom-0 left-0 z-20 w-1.5 cursor-ew-resize hover:bg-[var(--accent)]/20"
          onPointerDown={onDockResizeDown}
        />

        <div
          className="flex shrink-0 items-center gap-1 bg-white px-2 py-1.5"
          style={{
            borderBottom:
              "1px solid color-mix(in srgb, var(--accent) 12%, transparent)",
          }}
        >
          <ScopeChromeTitle
            workflow={paneProps.workflow}
            onChange={paneProps.onChange}
            running={paneProps.running}
          />
          <button
            type="button"
            onClick={popOut}
            className="inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded text-zinc-500 hover:bg-[var(--accent-soft)] hover:text-[var(--accent)]"
            title="Pop out"
            aria-label="Pop out"
          >
            <PictureInPicture2 className="size-3.5" strokeWidth={1.75} />
          </button>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded text-zinc-400 hover:bg-zinc-100 hover:text-zinc-800"
            title="Close"
            aria-label="Close"
          >
            <X className="size-3.5" strokeWidth={1.75} />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-hidden">
          <WorkflowScopePane {...paneProps} onClose={onClose} />
        </div>
      </div>,
      hostEl,
    );
  }

  return (
    <>
      {snapHint ? (
        <div
          data-export-hide
          className="pointer-events-none fixed top-0 right-0 z-[69] flex h-full w-14 items-center justify-center bg-[var(--accent)]/10"
          aria-hidden
        >
          <div className="flex flex-col items-center gap-1 rounded-md bg-white/90 px-1.5 py-2 shadow-sm ring-1 ring-[var(--accent)]/30">
            <PanelRight
              className="size-3.5 text-[var(--accent)]"
              strokeWidth={1.75}
            />
            <span className="text-[8px] font-medium tracking-wide text-[var(--accent)] uppercase">
              Dock
            </span>
          </div>
        </div>
      ) : null}
      <FloatingPaneWindow
        title={
          <ScopeChromeTitle
            workflow={paneProps.workflow}
            onChange={paneProps.onChange}
            running={paneProps.running}
          />
        }
        open={open}
        geometry={geometry}
        onGeometryChange={(g) => {
          setSnapHint(false);
          onGeometryChange(g);
        }}
        onGeometryLive={(g) => {
          if (typeof window === "undefined") return;
          setSnapHint(g.x + g.w > window.innerWidth - SNAP_EDGE_PX);
        }}
        onClose={onClose}
        onDock={dockRight}
        snapDockEdge="right"
        docked={false}
        paneId="workflow-scope"
        minW={340}
        minH={420}
        headerEnd={
          <div className="flex items-center gap-0.5">
            <button
              type="button"
              onClick={dockRight}
              className="inline-flex size-6 cursor-pointer items-center justify-center rounded text-zinc-500 hover:bg-[var(--accent-soft)] hover:text-[var(--accent)]"
              title="Dock to right"
              aria-label="Dock to right"
            >
              <PanelRight className="size-3.5" strokeWidth={1.75} />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="inline-flex size-6 cursor-pointer items-center justify-center rounded text-zinc-400 hover:bg-zinc-100 hover:text-zinc-800"
              title="Close"
              aria-label="Close"
            >
              <X className="size-3.5" strokeWidth={1.75} />
            </button>
          </div>
        }
      >
        <WorkflowScopePane {...paneProps} onClose={onClose} />
      </FloatingPaneWindow>
    </>
  );
}
