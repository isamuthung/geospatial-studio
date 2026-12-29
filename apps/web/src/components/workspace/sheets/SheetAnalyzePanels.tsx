"use client";

import { maxOf, minOf } from "@/lib/array-stats";
import { useMemo, useState } from "react";

import { ConditionBuilder } from "@/components/workspace/ConditionBuilder";
import {
  detectNumericFields,
  toNumber,
} from "@/lib/chart-model";
import type { LayerCondition } from "@/lib/layer-filter";
import { emptyCondition } from "@/lib/layer-filter";
import type { TableRowSelectionCriteria } from "@/lib/workspace-board";
import type { FeatureCollection } from "geojson";

export type SheetAnalyzePanel =
  | "stats"
  | "visualize"
  | "derive"
  | "move-row"
  | null;

type ChartType = "bar" | "line" | "pie" | "scatter" | "area" | "histogram";
type StatMeasure = "count" | "sum" | "mean" | "min" | "max";

type Props = {
  panel: SheetAnalyzePanel;
  fields: string[];
  fieldLabel: (name: string) => string;
  rows: Record<string, unknown>[];
  selectedFieldNames: string[];
  selectedRowIndices: number[];
  geojson?: FeatureCollection | null;
  onDerive?: (
    condition: LayerCondition,
    opts?: { includeFields?: string[] },
  ) => void;
  onExportChart?: (
    field: string,
    chartType: ChartType,
    valueField?: string,
    opts?: {
      excludeValues?: number[];
      excludeBlank?: boolean;
      snapshotRows?: Record<string, unknown>[];
    },
  ) => void;
  onSaveFigure?: (opts: {
    field: string;
    measure: StatMeasure;
    scope: "all" | "selected";
    excludeValues?: number[];
    excludeBlank?: boolean;
  }) => void;
  onMoveRowsToWorkspace?: (opts: {
    indices: number[];
    visibleFields: string[];
    rows: Record<string, unknown>[];
    selectionCriteria: TableRowSelectionCriteria;
  }) => void;
  onToast?: (msg: string) => void;
};

function formatStat(value: number | string): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return String(value);
  if (Number.isInteger(value)) return String(value);
  return value.toFixed(2);
}

export function SheetAnalyzePanels({
  panel,
  fields,
  fieldLabel,
  rows,
  selectedFieldNames,
  selectedRowIndices,
  geojson,
  onDerive,
  onExportChart,
  onSaveFigure,
  onMoveRowsToWorkspace,
  onToast,
}: Props) {
  const [statMeasure, setStatMeasure] = useState<StatMeasure>("count");
  const [statScope, setStatScope] = useState<"all" | "selected">("all");
  const [vizType, setVizType] = useState<ChartType>("bar");
  const [vizCategory, setVizCategory] = useState("");
  const [vizMeasure, setVizMeasure] = useState("__count__");
  const [excludeValues] = useState<number[]>([]);
  const [excludeBlank, setExcludeBlank] = useState(false);
  const [condition, setCondition] = useState(emptyCondition());
  const [deriveIncludeFields, setDeriveIncludeFields] = useState<Set<string>>(
    () => new Set(fields),
  );
  const [moveRowFields, setMoveRowFields] = useState<Set<string>>(
    () => new Set(fields),
  );

  const numericFields = useMemo(() => detectNumericFields(rows), [rows]);
  const analysisField =
    selectedFieldNames[0] || vizCategory || fields[0] || "";
  const pool =
    statScope === "selected" && selectedRowIndices.length
      ? selectedRowIndices.map((i) => rows[i]).filter(Boolean)
      : rows;

  const statResult = useMemo(() => {
    const field = analysisField;
    if (!field) return "—";
    const ban = new Set(excludeValues);
    const nums: number[] = [];
    let counted = 0;
    for (const r of pool) {
      if (!r) continue;
      const raw = r[field];
      if (excludeBlank && (raw == null || String(raw).trim() === "")) continue;
      if (statMeasure === "count") {
        counted += 1;
        continue;
      }
      const n = toNumber(raw);
      if (n == null || ban.has(n)) continue;
      nums.push(n);
    }
    if (statMeasure === "count") return counted;
    if (!nums.length) return "—";
    if (statMeasure === "sum") return nums.reduce((a, b) => a + b, 0);
    if (statMeasure === "mean")
      return nums.reduce((a, b) => a + b, 0) / nums.length;
    if (statMeasure === "min") return minOf(nums);
    return maxOf(nums);
  }, [
    analysisField,
    excludeBlank,
    excludeValues,
    pool,
    statMeasure,
  ]);

  if (!panel) return null;

  const inputClass =
    "mt-0.5 w-full rounded border border-zinc-200 bg-white px-1.5 py-1 text-[11px] outline-none focus:border-zinc-400";

  if (panel === "stats") {
    return (
      <div className="shrink-0 space-y-2 border-b border-zinc-200 bg-white px-3 py-2">
        <p className="text-[10px] font-semibold tracking-wide text-zinc-500 uppercase">
          Stats
        </p>
        <label className="block text-[10px] text-zinc-500">
          Field
          <select
            value={analysisField}
            onChange={(e) => setVizCategory(e.target.value)}
            className={inputClass}
          >
            {fields.map((f) => (
              <option key={f} value={f}>
                {fieldLabel(f)}
              </option>
            ))}
          </select>
        </label>
        <div className="flex gap-2">
          <label className="block min-w-0 flex-1 text-[10px] text-zinc-500">
            Measure
            <select
              value={statMeasure}
              onChange={(e) =>
                setStatMeasure(e.target.value as StatMeasure)
              }
              className={inputClass}
            >
              <option value="count">Count</option>
              <option value="sum">Sum</option>
              <option value="mean">Mean</option>
              <option value="min">Min</option>
              <option value="max">Max</option>
            </select>
          </label>
          <label className="block min-w-0 flex-1 text-[10px] text-zinc-500">
            Scope
            <select
              value={statScope}
              onChange={(e) =>
                setStatScope(e.target.value as "all" | "selected")
              }
              className={inputClass}
            >
              <option value="all">All rows</option>
              <option value="selected">Selected rows</option>
            </select>
          </label>
        </div>
        <p className="text-[16px] font-semibold tabular-nums text-zinc-900">
          {formatStat(statResult)}
        </p>
        <label className="flex items-center gap-1.5 text-[10px] text-zinc-600">
          <input
            type="checkbox"
            checked={excludeBlank}
            onChange={(e) => setExcludeBlank(e.target.checked)}
          />
          Exclude blanks
        </label>
        {onSaveFigure ? (
          <button
            type="button"
            className="rounded bg-zinc-900 px-2.5 py-1 text-[10px] font-semibold text-white"
            onClick={() => {
              if (!analysisField) return;
              onSaveFigure({
                field: analysisField,
                measure: statMeasure,
                scope: statScope,
                excludeValues: excludeValues.length ? excludeValues : undefined,
                excludeBlank: excludeBlank || undefined,
              });
            }}
          >
            Save as Figure
          </button>
        ) : null}
      </div>
    );
  }

  if (panel === "visualize") {
    const cat = vizCategory || analysisField;
    return (
      <div className="shrink-0 space-y-2 border-b border-zinc-200 bg-white px-3 py-2">
        <p className="text-[10px] font-semibold tracking-wide text-zinc-500 uppercase">
          Visualize
        </p>
        <label className="block text-[10px] text-zinc-500">
          Chart
          <select
            value={vizType}
            onChange={(e) => setVizType(e.target.value as ChartType)}
            className={inputClass}
          >
            <option value="bar">Bar</option>
            <option value="line">Line</option>
            <option value="pie">Pie</option>
            <option value="area">Area</option>
            <option value="scatter">Scatter</option>
            <option value="histogram">Histogram</option>
          </select>
        </label>
        <label className="block text-[10px] text-zinc-500">
          Category / X
          <select
            value={cat}
            onChange={(e) => setVizCategory(e.target.value)}
            className={inputClass}
          >
            {fields.map((f) => (
              <option key={f} value={f}>
                {fieldLabel(f)}
              </option>
            ))}
          </select>
        </label>
        {vizType !== "histogram" ? (
          <label className="block text-[10px] text-zinc-500">
            Measure / Y
            <select
              value={vizMeasure}
              onChange={(e) => setVizMeasure(e.target.value)}
              className={inputClass}
            >
              {vizType !== "scatter" ? (
                <option value="__count__">Count</option>
              ) : null}
              {(vizType === "scatter" ? numericFields : fields).map((f) => (
                <option key={f} value={f}>
                  {fieldLabel(f)}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <button
          type="button"
          className="rounded bg-zinc-900 px-2.5 py-1 text-[10px] font-semibold text-white disabled:opacity-40"
          disabled={!cat || !onExportChart}
          onClick={() => {
            if (!cat) return;
            if (!onExportChart) {
              onToast?.("Insert Layer first to chart this dataset");
              return;
            }
            const measure =
              vizMeasure === "__count__" ? undefined : vizMeasure;
            if (vizType === "scatter") {
              if (!measure || measure === cat) {
                onToast?.("Scatter needs two different numeric columns");
                return;
              }
            }
            onExportChart(cat, vizType, measure, {
              excludeValues: excludeValues.length ? excludeValues : undefined,
              excludeBlank: excludeBlank || undefined,
            });
          }}
        >
          Create chart
        </button>
      </div>
    );
  }

  if (panel === "derive" && onDerive) {
    return (
      <div className="shrink-0 space-y-2 border-b border-zinc-200 bg-white px-3 py-2">
        <p className="text-[10px] font-semibold tracking-wide text-zinc-500 uppercase">
          Filter &amp; Derive
        </p>
        <ConditionBuilder
          condition={condition}
          fields={fields}
          onChange={setCondition}
          features={geojson?.features}
        />
        <p className="text-[10px] font-semibold text-zinc-700">Columns to keep</p>
        <div className="no-scrollbar max-h-28 space-y-0.5 overflow-y-auto">
          {fields.map((f) => (
            <label
              key={f}
              className="flex items-center gap-2 rounded px-1 py-0.5 text-[10px] text-zinc-700"
            >
              <input
                type="checkbox"
                className="size-3 accent-[var(--accent)]"
                checked={deriveIncludeFields.has(f)}
                onChange={(e) => {
                  setDeriveIncludeFields((prev) => {
                    const next = new Set(prev);
                    if (e.target.checked) next.add(f);
                    else next.delete(f);
                    return next;
                  });
                }}
              />
              {fieldLabel(f)}
            </label>
          ))}
        </div>
        <button
          type="button"
          className="rounded bg-zinc-900 px-2.5 py-1 text-[10px] font-semibold text-white disabled:opacity-40"
          disabled={deriveIncludeFields.size < 1}
          onClick={() =>
            onDerive(condition, { includeFields: [...deriveIncludeFields] })
          }
        >
          Derive layer
        </button>
      </div>
    );
  }

  if (panel === "move-row" && onMoveRowsToWorkspace) {
    return (
      <div className="shrink-0 space-y-2 border-b border-zinc-200 bg-white px-3 py-2">
        <p className="text-[10px] font-semibold tracking-wide text-zinc-500 uppercase">
          Move Row to Workspace
        </p>
        <p className="text-[10px] text-zinc-500">
          {selectedRowIndices.length
            ? `${selectedRowIndices.length} row(s) selected`
            : "Select a row number first"}
        </p>
        <div className="no-scrollbar max-h-28 space-y-0.5 overflow-y-auto">
          {fields.map((f) => (
            <label
              key={f}
              className="flex items-center gap-2 rounded px-1 py-0.5 text-[10px] text-zinc-700"
            >
              <input
                type="checkbox"
                className="size-3 accent-[var(--accent)]"
                checked={moveRowFields.has(f)}
                onChange={(e) => {
                  setMoveRowFields((prev) => {
                    const next = new Set(prev);
                    if (e.target.checked) next.add(f);
                    else next.delete(f);
                    return next;
                  });
                }}
              />
              {fieldLabel(f)}
            </label>
          ))}
        </div>
        <button
          type="button"
          className="rounded bg-zinc-900 px-2.5 py-1 text-[10px] font-semibold text-white disabled:opacity-40"
          disabled={!selectedRowIndices.length || moveRowFields.size < 1}
          onClick={() => {
            const visibleFields = fields.filter((f) => moveRowFields.has(f));
            const moved = selectedRowIndices
              .map((i) => rows[i])
              .filter(Boolean) as Record<string, unknown>[];
            onMoveRowsToWorkspace({
              indices: selectedRowIndices,
              visibleFields,
              rows: moved,
              selectionCriteria: {
                mode: "manual",
                sourceIndices: selectedRowIndices,
              },
            });
          }}
        >
          Add to board
        </button>
      </div>
    );
  }

  return null;
}
