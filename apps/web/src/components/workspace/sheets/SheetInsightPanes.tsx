"use client";

import { maxOf, minOf } from "@/lib/array-stats";
import { useMemo, useState } from "react";

import { toNumber } from "@/lib/chart-model";
import {
  SHEET_STAT_GROUPS,
  computeSheetStat,
  type SheetStatMeasure,
} from "@/lib/sheet-visual-assets";
import type { SheetVizKind } from "@/components/workspace/sheets/SheetVizStudio";
import type { ChartStyle } from "@/lib/chart-model";
import type {
  SheetSelectionCell,
  SheetSelectionTarget,
  SheetStatAxes,
  SheetStatColumn,
  SheetStatRow,
} from "@/lib/sheets-selection";

export type SheetInsightModel = {
  rows: Record<string, unknown>[];
  selectedIndices: number[];
  numericFields: string[];
  textFields: string[];
  /** Column name as the sheet header shows it. */
  fieldLabel: (name: string) => string;
  designTabs: { id: string; title: string }[];
  statAxes?: SheetStatAxes | null;
  selection?: SheetSelectionTarget | null;
  onSaveStat: (
    measure: SheetStatMeasure,
    field: string,
    designTabId?: string,
  ) => void;
  onSaveChart: (
    viz: SheetVizKind,
    opts?: {
      designTabId?: string;
      field?: string;
      valueField?: string;
      style?: ChartStyle;
      rows?: Record<string, unknown>[];
      excludeBlank?: boolean;
    },
  ) => void;
};

function formatStat(value: number | string): string {
  if (typeof value === "string") return value;
  if (!Number.isFinite(value)) return "—";
  if (Number.isInteger(value)) return value.toLocaleString();
  return value.toLocaleString(undefined, { maximumFractionDigits: 2 });
}

const SERIES_COLORS = ["#7c6f9b", "#e08a78", "#3d9a8b", "#c8962e"];
const MAX_CHART_COLUMNS = 4;
const MAX_CHART_VALUES = 500;
const MAX_CATEGORIES = 12;

type ChartKind = "histogram" | "bars" | "scatter";

type StatPoint = { rowId: string; rowNumber: number; value: unknown };

type StatSeries = {
  letter: string;
  name: string;
  points: StatPoint[];
  numeric: number[];
  texts: string[];
  kind: "number" | "text" | "mixed" | "empty";
};

function filledPoints(points: StatPoint[]): StatPoint[] {
  return points.filter(
    (point) => point.value != null && String(point.value).trim() !== "",
  );
}

function seriesKind(points: StatPoint[]): StatSeries["kind"] {
  const filled = filledPoints(points);
  if (!filled.length) return "empty";
  const nums = filled.filter((point) => toNumber(point.value) != null);
  if (nums.length === filled.length) return "number";
  if (!nums.length) return "text";
  if (nums.length >= 4 && nums.length / filled.length >= 0.8) return "number";
  return "mixed";
}

function columnByLetter(
  axes: SheetStatAxes,
  letter: string,
): SheetStatColumn | null {
  const key = letter.trim().toUpperCase();
  return axes.columns.find((column) => column.letter.toUpperCase() === key) || null;
}

function rowByNumber(axes: SheetStatAxes, number: number): SheetStatRow | null {
  return axes.rows.find((row) => row.number === number) || null;
}

function parseStatRange(
  raw: string,
  axes: SheetStatAxes,
): { cells: SheetSelectionCell[]; error: string } {
  const text = raw.trim().toUpperCase().replace(/\s+/g, "");
  if (!text) return { cells: [], error: "Type a range such as A2:A200" };
  const range = text.match(/^([A-Z]+)(\d+):([A-Z]+)(\d+)$/);
  const cell = text.match(/^([A-Z]+)(\d+)$/);
  const columns = text.match(/^([A-Z]+):([A-Z]+)$/);
  let colA = "";
  let colB = "";
  let rowA = 0;
  let rowB = 0;
  let wholeColumn = false;
  if (range) {
    colA = range[1]!;
    rowA = Number(range[2]);
    colB = range[3]!;
    rowB = Number(range[4]);
  } else if (cell) {
    colA = colB = cell[1]!;
    rowA = rowB = Number(cell[2]);
  } else if (columns) {
    colA = columns[1]!;
    colB = columns[2]!;
    wholeColumn = true;
  } else {
    return { cells: [], error: "Use a range such as A2:A200" };
  }
  const left = columnByLetter(axes, colA);
  const right = columnByLetter(axes, colB);
  if (!left || !right) return { cells: [], error: "That column is not on this sheet" };
  if (left.pad || right.pad) return { cells: [], error: "That column is empty" };
  const colLo = Math.min(
    axes.columns.findIndex((column) => column.id === left.id),
    axes.columns.findIndex((column) => column.id === right.id),
  );
  const colHi = Math.max(
    axes.columns.findIndex((column) => column.id === left.id),
    axes.columns.findIndex((column) => column.id === right.id),
  );
  const span = axes.columns.slice(colLo, colHi + 1).filter((column) => !column.pad);
  if (!span.length) return { cells: [], error: "That column is empty" };
  let rowSpan: SheetStatRow[] = [];
  if (wholeColumn) {
    rowSpan = axes.dataRows.map((row) => ({
      id: row.id,
      number: row.number,
      title: false,
      pad: false,
    }));
  } else {
    const lo = Math.min(rowA, rowB);
    const hi = Math.max(rowA, rowB);
    const start = rowByNumber(axes, lo);
    const end = rowByNumber(axes, hi);
    if (!start || !end) {
      return { cells: [], error: `Row ${!start ? lo : hi} is not loaded` };
    }
    if (start.pad || end.pad) {
      return { cells: [], error: `Row ${start.pad ? lo : hi} is not loaded` };
    }
    rowSpan = axes.rows.filter(
      (row) => row.number >= lo && row.number <= hi && !row.pad,
    );
  }
  if (!rowSpan.length) return { cells: [], error: "That range is empty" };
  const cells: SheetSelectionCell[] = [];
  for (const row of rowSpan) {
    for (const column of span) {
      cells.push({ rowId: row.id, fieldId: column.id });
    }
  }
  return { cells, error: "" };
}

function cellsForScope(
  scope: "all" | "selected",
  axes: SheetStatAxes,
  selection: SheetSelectionTarget | null,
  typed: { cells: SheetSelectionCell[]; error: string } | null,
): { cells: SheetSelectionCell[]; note: string } {
  const dataRows: SheetStatRow[] = axes.dataRows.map((row) => ({
    id: row.id,
    number: row.number,
    title: false,
    pad: false,
  }));
  const selectable = axes.columns.filter((column) => !column.pad && column.name);
  const realColumns = selectable.filter((column) => column.id !== "__status");
  const selectedColumnIds = (selection?.fieldIds || []).filter((id) =>
    selectable.some((column) => column.id === id),
  );
  const columnIds = selectedColumnIds.length
    ? selectable.filter((column) => selectedColumnIds.includes(column.id))
    : realColumns;
  if (scope === "all") {
    if (!selectedColumnIds.length && selection?.kind !== "sheet") {
      return { cells: [], note: "Select a column" };
    }
    if (!columnIds.length) return { cells: [], note: "Select a column" };
    const cells: SheetSelectionCell[] = [];
    for (const row of dataRows) {
      for (const column of columnIds) {
        cells.push({ rowId: row.id, fieldId: column.id });
      }
    }
    return { cells, note: "" };
  }
  if (typed?.error) return { cells: [], note: typed.error };
  if (typed?.cells.length) {
    const header = typed.cells.some((cell) =>
      axes.rows.some((row) => row.id === cell.rowId && row.title),
    );
    return {
      cells: typed.cells,
      note: header ? "Header left out of the figures" : "",
    };
  }
  if (selection?.cells?.length) {
    const header = selection.cells.some((cell) =>
      axes.rows.some((row) => row.id === cell.rowId && row.title),
    );
    return {
      cells: selection.cells,
      note: header ? "Header left out of the figures" : "",
    };
  }
  if (selection?.kind === "columns" && selectedColumnIds.length) {
    const cells: SheetSelectionCell[] = [];
    for (const row of dataRows) {
      for (const column of columnIds) cells.push({ rowId: row.id, fieldId: column.id });
    }
    return { cells, note: "" };
  }
  if (selection?.kind === "rows" && selection.rowIds.length) {
    const rows = dataRows.filter((row) => selection.rowIds.includes(row.id));
    const cells: SheetSelectionCell[] = [];
    for (const row of rows) {
      for (const column of realColumns) {
        cells.push({ rowId: row.id, fieldId: column.id });
      }
    }
    return { cells, note: "" };
  }
  if (selection?.kind === "sheet") {
    const cells: SheetSelectionCell[] = [];
    for (const row of dataRows) {
      for (const column of realColumns) {
        cells.push({ rowId: row.id, fieldId: column.id });
      }
    }
    return { cells, note: "" };
  }
  return { cells: [], note: "Select cells, such as A2:A200" };
}

function buildSeries(
  cells: SheetSelectionCell[],
  axes: SheetStatAxes,
): { series: StatSeries[]; headerSkipped: boolean } {
  const order = new Map(axes.columns.map((column, index) => [column.id, index]));
  const rowMeta = new Map(axes.rows.map((row) => [row.id, row]));
  for (const row of axes.dataRows) {
    if (!rowMeta.has(row.id)) {
      rowMeta.set(row.id, {
        id: row.id,
        number: row.number,
        title: false,
        pad: false,
      });
    }
  }
  let headerSkipped = false;
  const grouped = new Map<string, StatPoint[]>();
  const sorted = [...cells].sort((a, b) => {
    const row = (rowMeta.get(a.rowId)?.number ?? 0) - (rowMeta.get(b.rowId)?.number ?? 0);
    if (row) return row;
    return (order.get(a.fieldId) ?? 0) - (order.get(b.fieldId) ?? 0);
  });
  for (const cell of sorted) {
    const row = rowMeta.get(cell.rowId);
    const column = axes.columns.find((item) => item.id === cell.fieldId);
    if (!row || !column || column.pad || row.pad) continue;
    if (row.title) {
      headerSkipped = true;
      continue;
    }
    const points = grouped.get(column.id) || [];
    points.push({
      rowId: row.id,
      rowNumber: row.number,
      value: axes.valueAt(row.id, column.id),
    });
    grouped.set(column.id, points);
  }
  const series: StatSeries[] = [];
  for (const column of axes.columns) {
    const points = grouped.get(column.id);
    if (!points?.length) continue;
    const numeric: number[] = [];
    const texts: string[] = [];
    for (const point of points) {
      const n = toNumber(point.value);
      if (n != null) numeric.push(n);
      else if (point.value != null && String(point.value).trim() !== "") {
        texts.push(String(point.value).trim());
      }
    }
    series.push({
      letter: column.letter,
      name: column.name,
      points,
      numeric,
      texts,
      kind: seriesKind(points),
    });
  }
  return { series, headerSkipped };
}

function chartOptions(series: StatSeries[]): { id: ChartKind; reason: string }[] {
  if (!series.length) return [];
  if (series.length > MAX_CHART_COLUMNS) return [];
  if (series.every((item) => item.points.length <= 1)) return [];
  const options: { id: ChartKind; reason: string }[] = [];
  const numeric = series.filter((item) => item.kind === "number");
  const total = series.reduce((sum, item) => sum + item.points.length, 0);
  if (
    numeric.length === series.length &&
    numeric.every((item) => item.numeric.length >= 4) &&
    total <= MAX_CHART_VALUES
  ) {
    options.push({ id: "histogram", reason: "" });
  }
  if (
    numeric.length === 2 &&
    series.length === 2 &&
    total <= MAX_CHART_VALUES
  ) {
    const [a, b] = series;
    let pairs = 0;
    const byRow = new Map(b!.points.map((point) => [point.rowId, point.value]));
    for (const point of a!.points) {
      if (toNumber(point.value) != null && toNumber(byRow.get(point.rowId)) != null) {
        pairs += 1;
      }
    }
    if (pairs >= 4) options.push({ id: "scatter", reason: "" });
  }
  if (series.length === 1 && series[0]!.kind === "text") {
    const unique = new Set(series[0]!.texts).size;
    if (series[0]!.texts.length >= 2 && unique >= 2 && unique <= MAX_CATEGORIES) {
      options.push({ id: "bars", reason: "" });
    }
  }
  return options;
}

function chartRefusal(series: StatSeries[]): string {
  if (!series.length) return "Select a column, or a range such as A2:A200";
  if (series.length > MAX_CHART_COLUMNS) return "More than four columns — figures only";
  if (series.every((item) => item.points.length <= 1)) {
    const rows = new Set(
      series.flatMap((item) => item.points.map((point) => point.rowNumber)),
    );
    const cells = series.reduce((sum, item) => sum + item.points.length, 0);
    if (rows.size <= 1 && cells <= 1) return "One cell — no spread";
    if (rows.size <= 1) return "One row — no spread";
  }
  if (series.some((item) => item.kind === "mixed")) return "Mixed numbers and text";
  const total = series.reduce((sum, item) => sum + item.points.length, 0);
  if (total > MAX_CHART_VALUES) return "Too many cells for a chart";
  if (series.every((item) => item.kind === "number") && series.some((item) => item.numeric.length < 4)) {
    return "Not enough numbers";
  }
  if (series.length === 1 && series[0]!.kind === "text" && new Set(series[0]!.texts).size > MAX_CATEGORIES) {
    return "Too many categories";
  }
  if (series.length > 1 && series.some((item) => item.kind === "text")) {
    return "Text in more than one column";
  }
  return "No chart for this selection";
}

function recordsFor(series: StatSeries, extra?: StatSeries): Record<string, unknown>[] {
  if (!extra) {
    return series.points.map((point) => ({ [series.name]: point.value }));
  }
  const byRow = new Map(extra.points.map((point) => [point.rowId, point.value]));
  return series.points.map((point) => ({
    [series.name]: point.value,
    [extra.name]: byRow.get(point.rowId),
  }));
}

function StatChart({
  kind,
  series,
}: {
  kind: ChartKind;
  series: StatSeries[];
}) {
  if (kind === "bars") {
    const counts = new Map<string, number>();
    for (const text of series[0]?.texts || []) {
      counts.set(text, (counts.get(text) || 0) + 1);
    }
    const bars = [...counts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8);
    const max = Math.max(...bars.map((bar) => bar[1]), 1);
    return (
      <div className="flex h-full min-h-0 flex-col justify-center gap-1">
        {bars.map(([label, value]) => (
          <div key={label} className="flex items-center gap-1.5">
            <span className="w-16 truncate text-[10px] text-zinc-500">{label}</span>
            <span className="h-2 flex-1 overflow-hidden rounded-sm bg-zinc-100">
              <span
                className="block h-full rounded-sm"
                style={{
                  width: `${Math.max(6, (value / max) * 100)}%`,
                  background: SERIES_COLORS[0],
                }}
              />
            </span>
            <span className="w-6 text-right text-[10px] text-zinc-500">{value}</span>
          </div>
        ))}
      </div>
    );
  }
  if (kind === "scatter") {
    const [a, b] = series;
    const byRow = new Map((b?.points || []).map((point) => [point.rowId, point.value]));
    const pairs: { x: number; y: number }[] = [];
    for (const point of a?.points || []) {
      const x = toNumber(point.value);
      const y = toNumber(byRow.get(point.rowId));
      if (x == null || y == null) continue;
      pairs.push({ x, y });
    }
    const xs = pairs.map((pair) => pair.x);
    const ys = pairs.map((pair) => pair.y);
    const minX = minOf(xs);
    const maxX = maxOf(xs);
    const minY = minOf(ys);
    const maxY = maxOf(ys);
    const sx = (value: number) =>
      8 + ((value - minX) / (maxX - minX || 1)) * 120;
    const sy = (value: number) =>
      70 - ((value - minY) / (maxY - minY || 1)) * 58;
    return (
      <svg viewBox="0 0 136 78" className="h-full max-h-full w-full">
        {pairs.map((pair, index) => (
          <circle
            key={index}
            cx={sx(pair.x)}
            cy={sy(pair.y)}
            r="2.2"
            fill={SERIES_COLORS[0]}
          />
        ))}
      </svg>
    );
  }
  const nums = series.flatMap((item) => item.numeric);
  const min = minOf(nums);
  const max = maxOf(nums);
  const bins = 8;
  const width = max === min ? 1 : (max - min) / bins;
  const counts = series.map((item) => {
    const buckets = Array.from({ length: bins }, () => 0);
    for (const value of item.numeric) {
      const index = Math.min(bins - 1, Math.floor((value - min) / width));
      buckets[index] = (buckets[index] || 0) + 1;
    }
    return buckets;
  });
  const peak = Math.max(...counts.flat(), 1);
  const groupW = 128 / bins;
  const barW = Math.max(2, (groupW - 2) / series.length);
  return (
    <svg viewBox="0 0 136 78" className="h-full max-h-full w-full">
      {counts.map((buckets, seriesIndex) =>
        buckets.map((count, bin) => {
          const h = (count / peak) * 62;
          return (
            <rect
              key={`${seriesIndex}-${bin}`}
              x={6 + bin * groupW + seriesIndex * barW}
              y={70 - h}
              width={barW - 0.6}
              height={h}
              fill={SERIES_COLORS[seriesIndex % SERIES_COLORS.length]}
            />
          );
        }),
      )}
    </svg>
  );
}

function canonicalRange(
  axes: SheetStatAxes,
  selection: SheetSelectionTarget | null,
): string {
  if (!selection || selection.kind === "none") return "";
  if (selection.kind === "cells" && selection.label.includes(":")) return selection.label;
  if (selection.kind === "cells" && selection.cells?.length === 1) return selection.label;
  const columns = axes.columns.filter(
    (column) =>
      !column.pad &&
      (!selection.fieldIds.length || selection.fieldIds.includes(column.id)),
  );
  const rows =
    selection.kind === "rows" && selection.rowIds.length
      ? axes.dataRows.filter((row) => selection.rowIds.includes(row.id))
      : axes.dataRows;
  if (!columns.length || !rows.length) return selection.label;
  const start = `${columns[0]!.letter}${rows[0]!.number}`;
  const end = `${columns[columns.length - 1]!.letter}${rows[rows.length - 1]!.number}`;
  return start === end ? start : `${start}:${end}`;
}

export function SheetStatDashboard({ model }: { model: SheetInsightModel }) {
  const [scope, setScope] = useState<"all" | "selected">("all");
  const [picked, setPicked] = useState<SheetStatMeasure | null>(null);
  const [chart, setChart] = useState<ChartKind | null>(null);
  const [draft, setDraft] = useState<{ key: string; text: string } | null>(null);
  const axes = model.statAxes;
  const selection = model.selection ?? null;
  const selectionKey = `${selection?.kind || "none"}:${selection?.label || ""}`;
  const userTyped = Boolean(draft && draft.key === selectionKey);
  const rangeText = userTyped
    ? draft!.text
    : axes
      ? canonicalRange(axes, selection)
      : "";
  const typed =
    scope === "selected" && userTyped && axes
      ? parseStatRange(rangeText, axes)
      : null;
  const scoped = axes
    ? cellsForScope(scope, axes, selection, typed)
    : { cells: [], note: "Select a column" };
  const built = axes
    ? buildSeries(scoped.cells, axes)
    : { series: [], headerSkipped: false };
  const series = built.series;
  const primary = series[0] || null;
  const textSeries = series.find((item) => item.kind === "text") || null;
  const numberSeries = series.find((item) => item.kind === "number") || null;
  const options = chartOptions(series);
  const activeChart = options.some((option) => option.id === chart)
    ? chart
    : options[0]?.id || null;
  const note = [scoped.note, built.headerSkipped ? "Header left out of the figures" : ""]
    .filter(Boolean)
    .filter((item, index, list) => list.indexOf(item) === index)
    .join(" · ");

  const cards = primary
    ? SHEET_STAT_GROUPS.flatMap((group) =>
        group.items.map((item) => {
          const needsNumber = item.need === "numeric" || item.id === "sum_by";
          const needsText = item.id === "avg_length";
          const fieldSeries = needsNumber
            ? numberSeries
            : textSeries || primary;
          const applicable =
            fieldSeries != null &&
            fieldSeries.kind !== "empty" &&
            (needsNumber ? fieldSeries.kind === "number" : true) &&
            (needsText ? fieldSeries.kind !== "number" : true) &&
            (item.id === "sum_by" ? Boolean(textSeries && numberSeries) : true);
          const field = fieldSeries?.name || "";
          let value = "—";
          if (applicable && fieldSeries) {
            const rows = recordsFor(
              item.id === "sum_by" && textSeries ? textSeries : fieldSeries,
              item.id === "sum_by" ? numberSeries || undefined : undefined,
            );
            const statField =
              item.id === "count_by" && textSeries ? textSeries.name : field;
            value = formatStat(
              computeSheetStat(rows, statField, item.id, {
                groupField: textSeries?.name,
                valueField: numberSeries?.name,
              }),
            );
          }
          return { ...item, applicable, field: field || primary.name, value };
        }),
      )
    : [];
  const shown = cards.filter((card) => card.applicable);
  const hidden = cards.filter((card) => !card.applicable).map((card) => card.label);
  const selected =
    shown.find((card) => card.id === picked) || shown[0] || null;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 items-center gap-1.5 px-3 pt-2">
        {(
          [
            ["all", "All Rows"],
            ["selected", "Selected"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setScope(id)}
            className={`rounded border px-2 py-0.5 text-[10px] ${
              scope === id
                ? "border-violet-400 bg-violet-50 text-zinc-900"
                : "border-zinc-200 text-zinc-500"
            }`}
          >
            {label}
          </button>
        ))}
        {scope === "selected" ? (
          <input
            value={rangeText}
            aria-label="Selected range"
            placeholder="A2:A200"
            onChange={(event) =>
              setDraft({ key: selectionKey, text: event.target.value })
            }
            className={`h-6 min-w-0 flex-1 rounded border px-1.5 font-mono text-[11px] text-zinc-800 outline-none ${
              typed?.error
                ? "border-red-300 focus:border-red-400"
                : "border-zinc-200 focus:border-violet-400"
            }`}
          />
        ) : (
          <p className="min-w-0 flex-1 truncate text-[11px] text-zinc-500">
            {primary
              ? series.map((item) => item.letter).join(", ")
              : "Select a column"}
          </p>
        )}
      </div>
      {note ? (
        <p className="shrink-0 truncate px-3 pt-1 text-[10px] text-zinc-500">{note}</p>
      ) : null}
      <div className="flex min-h-0 flex-1 gap-2 px-3 py-2">
        <div className="w-36 shrink-0 overflow-y-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {shown.map((card) => (
            <button
              key={card.id}
              type="button"
              onClick={() => setPicked(card.id)}
              className={`flex w-full items-baseline justify-between gap-2 border-b border-zinc-100 px-1 py-0.5 text-left ${
                selected?.id === card.id ? "bg-violet-50" : "hover:bg-zinc-50"
              }`}
            >
              <span className="truncate text-[10px] text-zinc-500">{card.label}</span>
              <span className="truncate text-[11px] font-semibold text-zinc-900">
                {card.value}
              </span>
            </button>
          ))}
          {hidden.length ? (
            <p className="px-1 pt-1 text-[10px] leading-snug text-zinc-400">
              {hidden.join(", ")} do not apply
            </p>
          ) : null}
          {!shown.length ? (
            <p className="px-1 text-[10px] text-zinc-400">
              {note || "Nothing to summarize"}
            </p>
          ) : null}
        </div>
        <div className="flex min-w-0 flex-1 flex-col">
          {activeChart ? (
            <>
              <div className="mb-1 flex flex-wrap gap-1">
                {options.map((option) => (
                  <button
                    key={option.id}
                    type="button"
                    onClick={() => setChart(option.id)}
                    className={`rounded border px-1.5 py-0.5 text-[10px] capitalize ${
                      activeChart === option.id
                        ? "border-violet-400 bg-violet-50 text-zinc-900"
                        : "border-zinc-200 text-zinc-500"
                    }`}
                  >
                    {option.id}
                  </button>
                ))}
                {series.length > 1 ? (
                  <span className="ml-auto flex items-center gap-1">
                    {series.map((item, index) => (
                      <span
                        key={item.letter}
                        className="inline-flex items-center gap-0.5 text-[10px] text-zinc-500"
                      >
                        <span
                          className="inline-block size-1.5 rounded-sm"
                          style={{
                            background:
                              SERIES_COLORS[index % SERIES_COLORS.length],
                          }}
                        />
                        {item.letter}
                      </span>
                    ))}
                  </span>
                ) : null}
              </div>
              <div className="min-h-0 flex-1">
                <StatChart kind={activeChart} series={series} />
              </div>
            </>
          ) : (
            <div className="flex h-full items-center justify-center px-3 text-center text-[11px] text-zinc-400">
              {chartRefusal(series)}
            </div>
          )}
        </div>
      </div>
      <div className="flex shrink-0 flex-wrap items-center justify-end gap-1.5 border-t border-zinc-100 px-3 py-2">
        <button
          type="button"
          disabled={!selected?.field}
          onClick={() =>
            selected?.field && model.onSaveStat(selected.id, selected.field)
          }
          className="rounded-md bg-zinc-900 px-3 py-1 text-[12px] font-medium text-white disabled:bg-zinc-100 disabled:text-zinc-400"
        >
          Save
        </button>
        {model.designTabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            disabled={!selected?.field}
            onClick={() =>
              selected?.field &&
              model.onSaveStat(selected.id, selected.field, tab.id)
            }
            className="rounded-md border border-zinc-200 px-2 py-1 text-[11px] text-zinc-700 hover:bg-zinc-50 disabled:text-zinc-300"
          >
            {tab.title}
          </button>
        ))}
      </div>
    </div>
  );
}
