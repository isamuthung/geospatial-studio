"use client";

import { useEffect, useMemo, useState } from "react";
import { Check, X } from "lucide-react";

import {
  slugifyWorkflowVariableKey,
  type WorkflowDerivedAggregation,
  type WorkflowVariableSource,
} from "@/lib/workflow";
import { DERIVED_AGG_OPTIONS } from "@/lib/workflow-derived";
import { fieldLabel } from "@/lib/field-labels";

type LayerOption = {
  id: string;
  title: string;
  fields: string[];
  fieldAliases?: Record<string, string> | null;
};

export type WorkflowVariableBindResult = {
  label: string;
  key: string;
  source: WorkflowVariableSource;
  metadataField?: string;
  derivedConfig?: {
    projectLayerId?: string;
    field?: string;
    nameField?: string;
    aggregation: WorkflowDerivedAggregation;
  };
  required?: boolean;
  prefillStudyArea?: boolean;
};

type Props = {
  open: boolean;
  selectionPreview: string;
  suggestedKey: string;
  layers: LayerOption[];
  /** Prefer catalog aliases in field pickers. Default true. */
  useFieldAlias?: boolean;
  /** Frame: Workflow Variable · Presentation: Script Variable */
  productLabel?: string;
  onCancel: () => void;
  onConfirm: (result: WorkflowVariableBindResult) => void;
};

type PresetId = "study-area" | "project-name" | "derived" | "manual";

function titleCase(raw: string): string {
  return raw
    .trim()
    .split(/[\s_-]+/)
    .filter(Boolean)
    .map((w) => w[0]!.toUpperCase() + w.slice(1))
    .join(" ");
}

const PRESETS: { id: PresetId; label: string; description: string }[] = [
  {
    id: "study-area",
    label: "Study Area Name",
    description:
      "Prefills with each row's study area — still editable per row on the Sheet.",
  },
  {
    id: "project-name",
    label: "Project Name",
    description: "Same value on every row, pulled from project metadata.",
  },
  {
    id: "derived",
    label: "Derived From Clipped Data",
    description: "Computed per study area from a clipped layer's attributes.",
  },
  {
    id: "manual",
    label: "Manual Sheet Column",
    description: "Blank column — type a value per row on the Sheet.",
  },
];

/** Compact dialog to bind a highlighted Design selection to a Workflow Variable / Sheet column. */
export function WorkflowVariableBindDialog({
  open,
  selectionPreview,
  suggestedKey,
  layers,
  useFieldAlias = true,
  productLabel = "Workflow Variable",
  onCancel,
  onConfirm,
}: Props) {
  const [preset, setPreset] = useState<PresetId>("study-area");
  const [label, setLabel] = useState("");
  const [required, setRequired] = useState(false);
  const [layerId, setLayerId] = useState("");
  const [field, setField] = useState("");
  const [nameField, setNameField] = useState("");
  const [aggregation, setAggregation] =
    useState<WorkflowDerivedAggregation>("highest-name");

  useEffect(() => {
    if (!open) return;
    const id = window.setTimeout(() => {
      setPreset("study-area");
      setLabel(titleCase(suggestedKey || "value"));
      setRequired(false);
      setLayerId(layers[0]?.id || "");
      setField("");
      setNameField("");
      setAggregation("highest-name");
    }, 0);
    return () => window.clearTimeout(id);
  }, [open, suggestedKey, layers]);

  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onCancel();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onCancel]);

  const activeLayer = layers.find((l) => l.id === layerId) || null;
  const key = useMemo(
    () => slugifyWorkflowVariableKey(label || suggestedKey),
    [label, suggestedKey],
  );
  const needsName = aggregation === "highest-name" || aggregation === "lowest-name";

  if (!open) return null;

  function choosePreset(id: PresetId) {
    setPreset(id);
    // Keep the designer's selection as the column label; only fill blanks.
    if (id === "study-area" && !label.trim()) setLabel("Study Area Name");
    if (id === "project-name" && !label.trim()) setLabel("Project Name");
  }

  const canConfirm =
    label.trim().length > 0 &&
    (preset !== "derived" || Boolean(layerId && field));

  function confirm() {
    if (!canConfirm) return;
    const trimmed = label.trim();
    if (preset === "study-area") {
      onConfirm({
        label: trimmed,
        key,
        // Manual + study-area prefill: editable sheet cells, filled from each row's area.
        source: "manual",
        metadataField: "study-area",
        required,
        prefillStudyArea: true,
      });
      return;
    }
    if (preset === "project-name") {
      onConfirm({
        label: trimmed,
        key,
        source: "metadata",
        metadataField: "project-name",
        required,
      });
      return;
    }
    if (preset === "derived") {
      onConfirm({
        label: trimmed,
        key,
        source: "derived",
        required,
        derivedConfig: {
          projectLayerId: layerId || undefined,
          field: field || undefined,
          nameField: needsName ? nameField || field || undefined : undefined,
          aggregation,
        },
      });
      return;
    }
    onConfirm({ label: trimmed, key, source: "manual", required });
  }

  const fieldCls =
    "mt-1 w-full rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-[11px] text-zinc-900 outline-none focus:border-zinc-400 focus:ring-1 focus:ring-[var(--accent-ring)]";
  const selectCls =
    "mt-0.5 w-full cursor-pointer rounded border border-zinc-200 bg-white px-2 py-1 text-[10px] outline-none focus:border-zinc-400";
  const smallLabel = "text-[9px] font-medium text-zinc-500";

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/30 p-4">
      <div className="flex w-full max-w-[420px] flex-col overflow-hidden rounded-xl border border-zinc-200/80 bg-white shadow-2xl">
        <div className="flex shrink-0 items-center justify-between border-b border-zinc-100 px-4 py-2.5">
          <h2 className="text-[13px] font-semibold tracking-tight text-zinc-900">
            {productLabel}
          </h2>
          <button
            type="button"
            onClick={onCancel}
            className="cursor-pointer rounded p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
            aria-label="Close"
          >
            <X className="size-3.5" strokeWidth={1.75} />
          </button>
        </div>

        <div className="no-scrollbar flex max-h-[min(560px,80vh)] min-h-0 flex-col gap-3 overflow-y-auto px-4 py-3">
          {selectionPreview.trim() ? (
            <div className="rounded-lg bg-zinc-50 px-2.5 py-1.5">
              <p className="text-[9px] font-medium tracking-wide text-zinc-400 uppercase">
                Selected Text
              </p>
              <p className="mt-0.5 truncate text-[11px] text-zinc-700 italic">
                “{selectionPreview.trim()}”
              </p>
            </div>
          ) : null}

          <label className="block">
            <span className={smallLabel}>Column Label</span>
            <input
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="e.g. Median Home Value"
              className={fieldCls}
            />
            <span
              className="mt-1 inline-block rounded bg-zinc-100 px-1.5 py-0.5 font-mono text-[9px] text-zinc-500"
              title="Sheet column key"
            >
              key: {key}
            </span>
          </label>

          <div>
            <p className={`${smallLabel} mb-1.5`}>Fill From</p>
            <div className="space-y-1.5">
              {PRESETS.map((p) => {
                const active = preset === p.id;
                return (
                  <div
                    key={p.id}
                    className={`overflow-hidden rounded-lg border transition ${
                      active
                        ? "border-[var(--accent)] bg-[var(--accent-soft)]"
                        : "border-zinc-200"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => choosePreset(p.id)}
                      className="flex w-full cursor-pointer items-start gap-1.5 px-2.5 py-1.5 text-left"
                    >
                      <span
                        className={`mt-0.5 flex size-3.5 shrink-0 items-center justify-center rounded-full border ${
                          active
                            ? "border-[var(--accent)] bg-[var(--accent)]"
                            : "border-zinc-300 bg-white"
                        }`}
                      >
                        {active ? (
                          <Check className="size-2.5 text-white" strokeWidth={3} />
                        ) : null}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span
                          className={`block text-[11px] font-medium ${
                            active ? "text-[var(--accent)]" : "text-zinc-800"
                          }`}
                        >
                          {p.label}
                        </span>
                        <span className="mt-0.5 block text-[10px] leading-snug text-zinc-500">
                          {p.description}
                        </span>
                      </span>
                    </button>

                    {p.id === "derived" && active ? (
                      <div className="space-y-1.5 border-t border-[var(--accent)]/20 bg-white px-2.5 py-2 pl-[2.1rem]">
                        <label className="block">
                          <span className={smallLabel}>Layer</span>
                          <select
                            value={layerId}
                            onChange={(e) => {
                              setLayerId(e.target.value);
                              setField("");
                              setNameField("");
                            }}
                            className={selectCls}
                          >
                            <option value="">Select layer…</option>
                            {layers.map((l) => (
                              <option key={l.id} value={l.id}>
                                {l.title}
                              </option>
                            ))}
                          </select>
                        </label>
                        <div className="grid grid-cols-2 gap-1.5">
                          <label className="block">
                            <span className={smallLabel}>Aggregation</span>
                            <select
                              value={aggregation}
                              onChange={(e) =>
                                setAggregation(
                                  e.target.value as WorkflowDerivedAggregation,
                                )
                              }
                              className={selectCls}
                            >
                              {DERIVED_AGG_OPTIONS.map((o) => (
                                <option key={o.id} value={o.id}>
                                  {o.label}
                                </option>
                              ))}
                            </select>
                          </label>
                          <label className="block">
                            <span className={smallLabel}>Value Field</span>
                            <select
                              value={field}
                              disabled={!activeLayer}
                              onChange={(e) => setField(e.target.value)}
                              className={`${selectCls} disabled:opacity-50`}
                            >
                              <option value="">Select Field…</option>
                              {(activeLayer?.fields || []).map((f) => (
                                <option key={f} value={f}>
                                  {fieldLabel(f, activeLayer?.fieldAliases, {
                                    useAlias: useFieldAlias,
                                  })}
                                </option>
                              ))}
                            </select>
                          </label>
                        </div>
                        {needsName ? (
                          <label className="block">
                            <span className={smallLabel}>Name Field</span>
                            <select
                              value={nameField}
                              disabled={!activeLayer}
                              onChange={(e) => setNameField(e.target.value)}
                              className={`${selectCls} disabled:opacity-50`}
                            >
                              <option value="">Same as value field</option>
                              {(activeLayer?.fields || []).map((f) => (
                                <option key={f} value={f}>
                                  {fieldLabel(f, activeLayer?.fieldAliases, {
                                    useAlias: useFieldAlias,
                                  })}
                                </option>
                              ))}
                            </select>
                          </label>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </div>

          <label className="flex cursor-pointer items-center gap-1.5">
            <input
              type="checkbox"
              checked={required}
              onChange={(e) => setRequired(e.target.checked)}
              className="size-3 cursor-pointer accent-[var(--accent)]"
            />
            <span className="text-[10px] font-medium text-zinc-600">
              Required On Every Row
            </span>
          </label>
        </div>

        <div className="flex shrink-0 items-center justify-end gap-1.5 border-t border-zinc-100 px-4 py-2.5">
          <button
            type="button"
            onClick={onCancel}
            className="cursor-pointer rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-[11px] font-medium text-zinc-800 hover:bg-zinc-50"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!canConfirm}
            onClick={confirm}
            className="cursor-pointer rounded-lg px-3 py-1.5 text-[11px] font-medium text-white disabled:cursor-not-allowed disabled:opacity-40"
            style={{ background: "var(--accent-gradient)" }}
          >
            Add To Sheet
          </button>
        </div>
      </div>
    </div>
  );
}
