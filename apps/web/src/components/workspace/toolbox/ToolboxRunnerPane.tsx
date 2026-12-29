"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronLeft, Loader2, PanelTop, X } from "lucide-react";

import {
  FloatingPaneWindow,
  type FloatingPaneGeometry,
} from "@/components/workspace/FloatingPaneWindow";
import {
  resolveToolboxLayerId,
  toolboxGeometryTag,
  type ToolboxLayerOption,
} from "@/lib/toolbox/layers";
import {
  deliverToolboxLayers,
  runToolboxQuestion,
  type ToolboxCreatedLayer,
} from "@/lib/toolbox/run-spatial";
import type { AnalysisRunPayload } from "@/lib/analysis-run";
import type { SpatialQuestionRun } from "@/lib/spatial-tools";

const FIELD =
  "mt-0.5 w-full rounded border-0 bg-zinc-100/80 px-1.5 py-1 text-[10px] text-zinc-800 outline-none focus:bg-white focus:ring-1 focus:ring-zinc-300";
const LABEL = "block text-[9px] font-medium text-zinc-500";

export type ToolboxToolPaneProps = {
  open: boolean;
  placement: "closed" | "floating" | "docked-tab";
  geometry: FloatingPaneGeometry;
  layers: ToolboxLayerOption[];
  actingLayerId: string | null;
  projectId: string;
  onGeometryChange: (g: FloatingPaneGeometry) => void;
  onClose: () => void;
  onUndock: () => void;
  onBack: () => void;
  onActingLayerChange: (id: string | null) => void;
  onToolResult: (msg: string) => void;
  onLayerCreated?: (layer: ToolboxCreatedLayer) => void;
  onLayersCreated?: (layers: ToolboxCreatedLayer[]) => void;
  onAnalysisRecord?: (run: AnalysisRunPayload) => void;
  /** Opens the analysis block and closes this pane before the request returns. */
  onAnalysisStart?: (input: {
    tool: string;
    titleA: string;
    titleB: string;
  }) => void;
  onAnalysisFailed?: (message: string) => void;
  /** Writes one measure column at A on the layer's attribute sheet. */
  onMeasure?: (
    layerId: string,
    spec: import("@/lib/toolbox/measure").SheetGeometryMeasure,
    format: import("@/lib/toolbox/measure").MeasureNumberFormat,
  ) => void;
};

export function useToolboxLayerPick(
  actingLayerId: string | null,
  options: readonly ToolboxLayerOption[],
): [string, (id: string) => void] {
  const [explicit, setExplicit] = useState<string | null>(null);
  const value = resolveToolboxLayerId(explicit, actingLayerId, options);
  return [value, setExplicit];
}

export function useToolboxRun(
  pane: Pick<
    ToolboxToolPaneProps,
    "projectId" | "onToolResult" | "onLayerCreated" | "onLayersCreated"
  >,
) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const inFlight = useRef(false);

  async function run(question: SpatialQuestionRun) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setMessage(null);
    try {
      const outcome = await runToolboxQuestion(pane.projectId, question);
      if (outcome.ok) {
        deliverToolboxLayers(outcome.layers, pane);
      }
      setMessage(outcome.message);
      pane.onToolResult(outcome.message);
    } catch {
      const failed = "Tool request failed";
      setMessage(failed);
      pane.onToolResult(failed);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return { busy, message, run };
}

function PaneHeading({
  title,
  onBack,
  buttonClass,
  className = "",
}: {
  title: string;
  onBack: () => void;
  buttonClass: string;
  className?: string;
}) {
  return (
    <span className={`flex min-w-0 items-center gap-1.5 ${className}`}>
      <button
        type="button"
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          onBack();
        }}
        title="Back to Toolbox"
        aria-label="Back to Toolbox"
        className={buttonClass}
      >
        <ChevronLeft className="size-3.5" strokeWidth={1.75} />
      </button>
      <span className="truncate">{title}</span>
    </span>
  );
}

export function ToolboxRunnerPane({
  open,
  placement,
  geometry,
  title,
  onGeometryChange,
  onClose,
  onUndock,
  onBack,
  children,
}: ToolboxToolPaneProps & { title: string; children: ReactNode }) {
  if (!open || placement === "closed") return null;

  if (placement === "docked-tab") {
    return (
      <div className="flex h-full min-h-0 flex-col bg-white text-zinc-800">
        <div className="flex h-8 shrink-0 items-center justify-between gap-1 border-b border-zinc-100 px-2">
          <PaneHeading
            title={title}
            onBack={onBack}
            className="flex-1"
            buttonClass="inline-flex size-6 shrink-0 items-center justify-center rounded text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
          />
          <div className="flex items-center gap-0.5">
            <button
              type="button"
              onClick={onUndock}
              title="Pop out"
              aria-label={`Pop out ${title}`}
              className="inline-flex size-6 items-center justify-center rounded text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
            >
              <PanelTop className="size-3.5" strokeWidth={1.75} />
            </button>
            <button
              type="button"
              onClick={onClose}
              title="Close"
              aria-label={`Close ${title}`}
              className="inline-flex size-6 items-center justify-center rounded text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
            >
              <X className="size-3.5" strokeWidth={1.75} />
            </button>
          </div>
        </div>
        <div className="min-h-0 flex-1">{children}</div>
      </div>
    );
  }

  return (
    <FloatingPaneWindow
      title={
        <PaneHeading
          title={title}
          onBack={onBack}
          buttonClass="inline-flex size-5 shrink-0 items-center justify-center rounded text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
        />
      }
      open
      geometry={geometry}
      onGeometryChange={onGeometryChange}
      onClose={onClose}
      paneId="spatial-tools"
    >
      {children}
    </FloatingPaneWindow>
  );
}

export function ToolboxRunBody({
  intro,
  note,
  children,
  busy,
  canRun,
  onRun,
  message,
  runLabel = "Run",
}: {
  intro?: string;
  note?: string;
  children: ReactNode;
  busy: boolean;
  canRun: boolean;
  onRun: () => void;
  message: string | null;
  runLabel?: string;
}) {
  return (
    <form
      className="flex h-full min-h-0 flex-col bg-white text-[10px] text-zinc-800"
      onSubmit={(event) => {
        event.preventDefault();
        if (busy || !canRun) return;
        onRun();
      }}
    >
      <div className="no-scrollbar min-h-0 flex-1 space-y-2.5 overflow-y-auto px-2.5 py-2.5">
        {intro ? (
        <p className="text-[10px] leading-snug text-zinc-500">{intro}</p>
      ) : null}
        {children}
        {note ? (
          <p className="text-[10px] leading-snug text-zinc-400">{note}</p>
        ) : null}
      </div>
      <div className="shrink-0 space-y-1.5 border-t border-zinc-100 px-2.5 py-2">
        {message ? (
          <p className="text-[10px] leading-snug text-zinc-600">{message}</p>
        ) : null}
        <button
          type="submit"
          disabled={busy || !canRun}
          className="inline-flex w-full cursor-pointer items-center justify-center gap-1 rounded bg-zinc-900 px-2.5 py-1.5 text-[10px] font-medium text-white hover:bg-zinc-800 disabled:cursor-default disabled:opacity-50"
        >
          {busy ? <Loader2 className="size-3 animate-spin" /> : null}
          {busy ? "Running…" : runLabel}
        </button>
      </div>
    </form>
  );
}

function GeometryKindTag({
  tag,
}: {
  tag: { label: string; className: string };
}) {
  return (
    <span
      className={`shrink-0 rounded px-1.5 py-0.5 text-[8px] font-semibold tracking-wide ${tag.className}`}
    >
      {tag.label}
    </span>
  );
}

export function ToolboxLayerField({
  label,
  value,
  layers,
  onChange,
  emptyHint,
}: {
  label: string;
  value: string;
  layers: readonly ToolboxLayerOption[];
  onChange: (id: string) => void;
  emptyHint: string;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const selected = layers.find((layer) => layer.id === value) || null;
  const selectedTag = toolboxGeometryTag(selected);

  useEffect(() => {
    if (!open) return;
    const onDoc = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open]);

  return (
    <div ref={rootRef} className={LABEL}>
      {label}
      {layers.length === 0 ? (
        <span className="mt-0.5 block rounded bg-zinc-50 px-1.5 py-1 text-[10px] font-normal text-zinc-500">
          {emptyHint}
        </span>
      ) : (
        <>
          <button
            type="button"
            aria-haspopup="listbox"
            aria-expanded={open}
            onClick={() => setOpen((current) => !current)}
            onKeyDown={(event) => {
              if (event.key === "Escape") setOpen(false);
            }}
            className={`${FIELD} flex items-center justify-between gap-2 text-left`}
          >
            <span className={`min-w-0 flex-1 truncate ${selected ? "text-zinc-800" : "text-zinc-400"}`}>
              {selected?.title || "Choose a dataset"}
            </span>
            {selectedTag ? <GeometryKindTag tag={selectedTag} /> : null}
            <span className="shrink-0 text-[9px] text-zinc-400">▾</span>
          </button>
          {open ? (
            <ul
              role="listbox"
              className="mt-1 max-h-40 overflow-y-auto rounded bg-white py-0.5 ring-1 ring-zinc-200"
            >
              {layers.map((layer) => {
                const tag = toolboxGeometryTag(layer);
                const active = layer.id === value;
                return (
                  <li key={layer.id}>
                    <button
                      type="button"
                      role="option"
                      aria-selected={active}
                      onClick={() => {
                        onChange(layer.id);
                        setOpen(false);
                      }}
                      className={`flex w-full items-center gap-2 px-1.5 py-1 text-left hover:bg-zinc-50 ${
                        active ? "bg-zinc-100" : ""
                      }`}
                    >
                      <span className="min-w-0 flex-1 truncate text-[10px] font-normal text-zinc-800">
                        {layer.title}
                      </span>
                      {tag ? <GeometryKindTag tag={tag} /> : null}
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : null}
        </>
      )}
    </div>
  );
}

export function ToolboxTextField({
  label,
  value,
  onChange,
  placeholder,
  invalid,
  inputMode,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  invalid?: boolean;
  inputMode?: "decimal" | "text";
}) {
  return (
    <label className={LABEL}>
      {label}
      <input
        type="text"
        inputMode={inputMode}
        autoComplete="off"
        value={value}
        placeholder={placeholder}
        aria-invalid={invalid || undefined}
        onChange={(event) => onChange(event.target.value)}
        className={FIELD}
      />
    </label>
  );
}

export function ToolboxSelect({
  label,
  value,
  onChange,
  children,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  children: ReactNode;
}) {
  return (
    <label className={LABEL}>
      {label}
      <select
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className={FIELD}
      >
        {children}
      </select>
    </label>
  );
}
