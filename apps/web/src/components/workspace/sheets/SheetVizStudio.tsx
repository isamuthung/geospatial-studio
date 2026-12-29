"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import { ChartRenderer } from "@/components/workspace/charts/ChartRenderer";
import { FloatingPaneWindow } from "@/components/workspace/FloatingPaneWindow";
import { buildChartFromRows, type BuiltChart } from "@/lib/chart-data";
import {
  DEFAULT_CHART_PALETTE_ID,
  defaultChartConfig,
  detectNumericFields,
  getStyleDefaults,
  type ChartStyle,
  type ChartType,
} from "@/lib/chart-model";
import { PalettePicker } from "@/components/ui/PalettePicker";
import { categoricalColors } from "@/lib/color-system";
import {
  computeSheetStat,
  newSheetVisualAssetId,
  type SheetStatMeasure,
  type SheetVisualAsset,
} from "@/lib/sheet-visual-assets";
import { useLatestRef } from "@/lib/use-latest-ref";
import type { FloatingPaneGeometry } from "@/lib/workspace-board";
import type { TableRowSelectionCriteria } from "@/lib/workspace-board";

export type { SheetStatMeasure };
export type SheetVizKind = "table" | ChartType;

export type SheetVizStudioOpen = {
  kind: "stats" | "visualize";
  measure?: SheetStatMeasure;
  scope?: "all" | "selected";
  viz?: SheetVizKind;
  assetId?: string;
};

type SheetOpt = { id: string; name: string };
type StudioPane = "data" | "style";
type StyleSection = "chart" | "legend" | "labels";

type Props = {
  open: SheetVizStudioOpen;
  onClose: () => void;
  sheets: SheetOpt[];
  activeSheetId: string;
  onSheetChange: (sheetId: string) => void;
  fields: string[];
  fieldLabel: (name: string) => string;
  rows: Record<string, unknown>[];
  selectedFieldNames: string[];
  selectedRowIndices: number[];
  asset?: SheetVisualAsset | null;
  onPinAsset?: (asset: SheetVisualAsset) => void;
  onExportChart?: (
    field: string,
    chartType: ChartType,
    valueField?: string,
    opts?: {
      excludeValues?: number[];
      excludeBlank?: boolean;
      snapshotRows?: Record<string, unknown>[];
      style?: ChartStyle;
    },
  ) => void;
  onSaveFigure?: (opts: {
    field: string;
    measure: SheetStatMeasure;
    scope: "all" | "selected";
    excludeValues?: number[];
    excludeBlank?: boolean;
  }) => void;
  onSaveTable?: (opts: {
    indices: number[];
    visibleFields: string[];
    rows: Record<string, unknown>[];
    selectionCriteria: TableRowSelectionCriteria;
  }) => void;
  onToast?: (msg: string) => void;
};

function formatStat(value: number | string): string {
  if (typeof value === "string") return value;
  if (!Number.isFinite(value)) return "—";
  if (Number.isInteger(value)) return String(value);
  return value.toFixed(2);
}

const VIZ_LABEL: Record<SheetVizKind, string> = {
  table: "Table",
  bar: "Bar",
  line: "Line",
  pie: "Pie",
  area: "Area",
  scatter: "Scatter",
  histogram: "Histogram",
};

const STAT_OPTIONS: { id: SheetStatMeasure; label: string }[] = [
  { id: "count", label: "Count" },
  { id: "sum", label: "Sum" },
  { id: "mean", label: "Mean" },
  { id: "median", label: "Median" },
  { id: "mode", label: "Mode" },
  { id: "min", label: "Min" },
  { id: "max", label: "Max" },
  { id: "range", label: "Range" },
  { id: "stdev", label: "Stdev" },
  { id: "variance", label: "Variance" },
  { id: "quartiles", label: "Quartiles" },
  { id: "unique", label: "Unique" },
  { id: "blanks", label: "Blanks" },
  { id: "filled_pct", label: "% filled" },
  { id: "most_common", label: "Most common" },
  { id: "avg_length", label: "Avg length" },
  { id: "count_by", label: "Count by" },
  { id: "sum_by", label: "Sum by" },
];

const FONT_CHOICES = [
  { id: '"Inter", "Segoe UI", system-ui, sans-serif', label: "Sans" },
  { id: 'Georgia, "Times New Roman", serif', label: "Serif" },
  { id: "ui-monospace, Consolas, monospace", label: "Mono" },
];

const LABEL = "block text-[11px] font-medium text-zinc-800";
const INPUT =
  "mt-1 h-8 w-full rounded border border-zinc-200 bg-white px-2 text-[12px] text-zinc-900 outline-none placeholder:text-zinc-400 focus:border-zinc-500";

export function SheetVizStudio({
  open,
  onClose,
  sheets,
  activeSheetId,
  onSheetChange,
  fields,
  fieldLabel,
  rows,
  selectedFieldNames,
  selectedRowIndices,
  asset,
  onPinAsset,
  onExportChart,
  onSaveFigure,
  onSaveTable,
  onToast,
}: Props) {
  const numericFields = useMemo(() => detectNumericFields(rows), [rows]);
  const seedX = asset?.field || selectedFieldNames[0] || fields[0] || "";
  const seedY =
    asset?.valueField ||
    (selectedFieldNames[1] && selectedFieldNames[1] !== seedX
      ? selectedFieldNames[1]
      : numericFields.find((f) => f !== seedX) || "");

  const [geometry, setGeometry] = useState<FloatingPaneGeometry>({
    x: 72,
    y: 96,
    w: 920,
    h: 520,
  });
  const [pane, setPane] = useState<StudioPane>("data");
  const [styleSection, setStyleSection] = useState<StyleSection>("chart");
  const [measure, setMeasure] = useState<SheetStatMeasure>(
    asset?.measure || open.measure || "count",
  );
  const [scope, setScope] = useState<"all" | "selected">(
    asset?.scope || open.scope || "all",
  );
  const [viz, setViz] = useState<SheetVizKind>(
    (asset?.viz as SheetVizKind) || open.viz || "bar",
  );
  const [category, setCategory] = useState(seedX);
  const [valueField, setValueField] = useState(
    open.viz === "scatter" || open.viz === "histogram" || measure === "sum_by"
      ? seedY || seedX
      : selectedFieldNames[1] || "__count__",
  );
  const [groupField, setGroupField] = useState(
    asset?.groupField ||
      selectedFieldNames[1] ||
      fields.find((f) => f !== seedX) ||
      seedX,
  );
  const [excludeBlank, setExcludeBlank] = useState(Boolean(asset?.excludeBlank));
  const [groupSmallChoice, setGroupSmall] = useState<boolean | null>(null);
  const [visibleFields, setVisibleFields] = useState<string[]>(() =>
    asset?.visibleFields?.length
      ? asset.visibleFields
      : selectedFieldNames.length
        ? selectedFieldNames
        : fields.slice(0, 6),
  );
  const [title, setTitle] = useState(asset?.title || "");
  const [subtitle, setSubtitle] = useState(asset?.subtitle || "");
  const [aliases, setAliases] = useState<Record<string, string>>(
    asset?.columnAliases || {},
  );
  const [style, setStyle] = useState<ChartStyle>(() => ({
    ...getStyleDefaults(),
    ...(asset?.style || {}),
    legendPosition: asset?.style?.legendPosition || "bottom",
    paletteId: asset?.style?.paletteId || DEFAULT_CHART_PALETTE_ID,
  }));
  const [assetId] = useState(
    () => asset?.id || open.assetId || newSheetVisualAssetId(),
  );

  const pool =
    scope === "selected" && selectedRowIndices.length
      ? selectedRowIndices.map((i) => rows[i]).filter(Boolean)
      : rows;
  const analysisField = category || seedX;
  const displayName = (name: string) =>
    aliases[name]?.trim() || fieldLabel(name);

  const chartStyle: ChartStyle = {
    ...style,
    title: title || undefined,
    subtitle: subtitle || undefined,
    backgroundColor: style.transparent ? "transparent" : style.backgroundColor,
    paletteId: style.paletteId || DEFAULT_CHART_PALETTE_ID,
  };

  const statResult = useMemo(
    () =>
      computeSheetStat(pool, analysisField, measure, {
        excludeBlank,
        groupField,
        valueField: valueField === "__count__" ? undefined : valueField,
      }),
    [analysisField, excludeBlank, groupField, measure, pool, valueField],
  );

  const built = useMemo(() => {
    if (open.kind !== "visualize" || viz === "table") return null;
    const y =
      viz === "histogram"
        ? analysisField
        : valueField === "__count__"
          ? "__count__"
          : valueField;
    const config = defaultChartConfig(viz, {
      xField: analysisField,
      valueField: y,
    });
    config.groupSmallSlices = groupSmallChoice ?? viz === "pie";
    config.minSlicePercent = 1;
    const liveStyle: ChartStyle = {
      ...style,
      title: title || undefined,
      subtitle: subtitle || undefined,
      backgroundColor: style.transparent
        ? "transparent"
        : style.backgroundColor,
      paletteId: style.paletteId || DEFAULT_CHART_PALETTE_ID,
    };
    return buildChartFromRows(pool, viz, config, liveStyle, {
      fieldTitle: (name) => aliases[name]?.trim() || fieldLabel(name),
      excludeBlank,
    });
  }, [
    aliases,
    analysisField,
    excludeBlank,
    fieldLabel,
    groupSmallChoice,
    open.kind,
    pool,
    style,
    title,
    subtitle,
    valueField,
    viz,
  ]);

  const tablePreview = pool.slice(0, 8);
  const tableCols = visibleFields.filter((f) => fields.includes(f));

  function currentAsset(): SheetVisualAsset {
    const kind: SheetVisualAsset["kind"] =
      open.kind === "stats" ? "stats" : viz === "table" ? "table" : "chart";
    return {
      id: assetId,
      title:
        title.trim() ||
        (kind === "stats"
          ? `${STAT_OPTIONS.find((s) => s.id === measure)?.label || "Stat"} · ${displayName(analysisField)}`
          : `${VIZ_LABEL[viz]} · ${displayName(analysisField)}`),
      subtitle: subtitle.trim() || undefined,
      kind,
      measure: open.kind === "stats" ? measure : undefined,
      viz: open.kind === "visualize" ? viz : undefined,
      field: analysisField,
      valueField:
        valueField && valueField !== "__count__" ? valueField : undefined,
      groupField:
        measure === "count_by" || measure === "sum_by" ? groupField : undefined,
      scope,
      excludeBlank: excludeBlank || undefined,
      sheetId: activeSheetId,
      style: chartStyle,
      columnAliases: aliases,
      visibleFields: viz === "table" ? tableCols : undefined,
    };
  }

  const pinRef = useLatestRef(onPinAsset);
  const assetFnRef = useLatestRef(currentAsset);
  useEffect(() => {
    if (!pinRef.current || !analysisField) return;
    const t = window.setTimeout(() => {
      pinRef.current?.(assetFnRef.current());
    }, 400);
    return () => window.clearTimeout(t);
  }, [
    analysisField,
    assetFnRef,
    pinRef,
    aliases,
    chartStyle.legendVisible,
    chartStyle.legendPosition,
    chartStyle.paletteId,
    chartStyle.showPercents,
    excludeBlank,
    groupField,
    measure,
    scope,
    style,
    title,
    subtitle,
    valueField,
    viz,
    visibleFields,
    activeSheetId,
  ]);

  const showChartStyle = open.kind === "visualize" && viz !== "table";

  return (
    <FloatingPaneWindow
      title={open.kind === "stats" ? "Statistics" : "Visualize"}
      open
      geometry={geometry}
      onGeometryChange={setGeometry}
      onClose={onClose}
      paneId="sheets-viz-studio"
      minW={720}
      minH={400}
    >
      <div className="flex h-full min-h-0 flex-col">
        <div className="flex shrink-0 items-center gap-1 border-b border-zinc-200 px-2 py-1.5">
          {(["data", "style"] as const).map((id) => (
            <button
              key={id}
              type="button"
              onClick={() => setPane(id)}
              className={`min-w-[5.5rem] rounded-md px-3 py-1.5 text-[13px] font-semibold ${
                pane === id
                  ? "bg-zinc-900 text-white"
                  : "text-zinc-700 hover:bg-zinc-100"
              }`}
            >
              {id === "data" ? "Data" : "Style"}
            </button>
          ))}
        </div>

        <div className="flex min-h-0 flex-1">
          <div className="flex min-w-0 flex-1 flex-col bg-zinc-200 p-3">
            <div
              className={`flex min-h-0 flex-1 flex-col overflow-hidden rounded border border-zinc-300/80 ${
                style.transparent ? "bg-transparent" : "bg-white"
              }`}
            >
              {open.kind === "stats" ? (
                <div className="flex flex-1 flex-col items-center justify-center px-4 text-center">
                  {title ? (
                    <p className="text-[13px] font-semibold text-zinc-900">
                      {title}
                    </p>
                  ) : null}
                  {subtitle ? (
                    <p className="text-[11px] text-zinc-600">{subtitle}</p>
                  ) : null}
                  <p className="mt-1 text-[11px] font-semibold tracking-wide text-zinc-500 uppercase">
                    {STAT_OPTIONS.find((s) => s.id === measure)?.label} ·{" "}
                    {displayName(analysisField) || "Column"}
                  </p>
                  <p className="mt-1 whitespace-pre-line text-[28px] font-semibold leading-tight tabular-nums text-zinc-900">
                    {formatStat(statResult)}
                  </p>
                  <p className="mt-1 text-[12px] text-zinc-600">
                    {pool.length.toLocaleString()} row
                    {pool.length === 1 ? "" : "s"}
                  </p>
                </div>
              ) : viz === "table" ? (
                <div className="min-h-0 flex-1 overflow-auto">
                  {title || subtitle ? (
                    <div className="border-b border-zinc-100 px-2 py-1.5">
                      {title ? (
                        <p className="text-[13px] font-semibold text-zinc-900">
                          {title}
                        </p>
                      ) : null}
                      {subtitle ? (
                        <p className="text-[11px] text-zinc-600">{subtitle}</p>
                      ) : null}
                    </div>
                  ) : null}
                  <table className="w-full border-collapse text-[12px]">
                    <thead>
                      <tr className="bg-zinc-50 text-left text-[11px] font-semibold text-zinc-800">
                        {tableCols.map((f) => (
                          <th
                            key={f}
                            className="border-b border-zinc-200 px-2 py-1"
                          >
                            {displayName(f)}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {tablePreview.map((row, i) => (
                        <tr key={i} className="odd:bg-white even:bg-zinc-50/80">
                          {tableCols.map((f) => (
                            <td
                              key={f}
                              className="max-w-[9rem] truncate border-b border-zinc-100 px-2 py-1 text-zinc-900"
                            >
                              {row?.[f] == null ? "" : String(row[f])}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : built ? (
                <StudioChartFill chart={built} style={chartStyle} />
              ) : null}
            </div>
          </div>

          <aside className="flex w-[280px] shrink-0 flex-col overflow-hidden border-l border-zinc-200">
            <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto p-3">
              {pane === "data" ? (
                <DataPane
                  open={open}
                  sheets={sheets}
                  activeSheetId={activeSheetId}
                  onSheetChange={onSheetChange}
                  fields={fields}
                  fieldLabel={fieldLabel}
                  analysisField={analysisField}
                  setCategory={setCategory}
                  measure={measure}
                  setMeasure={setMeasure}
                  groupField={groupField}
                  setGroupField={setGroupField}
                  valueField={valueField}
                  setValueField={setValueField}
                  viz={viz}
                  setViz={setViz}
                  numericFields={numericFields}
                  scope={scope}
                  setScope={setScope}
                  excludeBlank={excludeBlank}
                  setExcludeBlank={setExcludeBlank}
                  groupSmall={groupSmallChoice ?? viz === "pie"}
                  setGroupSmall={setGroupSmall}
                  visibleFields={visibleFields}
                  setVisibleFields={setVisibleFields}
                />
              ) : (
                <StylePane
                  showChartStyle={showChartStyle}
                  styleSection={styleSection}
                  setStyleSection={setStyleSection}
                  title={title}
                  setTitle={setTitle}
                  subtitle={subtitle}
                  setSubtitle={setSubtitle}
                  style={style}
                  setStyle={setStyle}
                  built={built}
                  viz={viz}
                  openKind={open.kind}
                  analysisField={analysisField}
                  tableCols={tableCols}
                  aliases={aliases}
                  setAliases={setAliases}
                  fieldLabel={fieldLabel}
                />
              )}
            </div>

            <div className="shrink-0 border-t border-zinc-100 p-3">
              {open.kind === "stats" &&
              onSaveFigure &&
              (measure === "count" ||
                measure === "sum" ||
                measure === "mean" ||
                measure === "min" ||
                measure === "max") ? (
                <button
                  type="button"
                  className="w-full rounded bg-zinc-900 px-2.5 py-2 text-[12px] font-semibold text-white disabled:opacity-40"
                  disabled={!analysisField}
                  onClick={() => {
                    onPinAsset?.(currentAsset());
                    onSaveFigure({
                      field: analysisField,
                      measure,
                      scope,
                      excludeBlank: excludeBlank || undefined,
                    });
                  }}
                >
                  Save as Figure
                </button>
              ) : null}
              {open.kind === "visualize" && viz === "table" ? (
                <button
                  type="button"
                  className="w-full rounded bg-zinc-900 px-2.5 py-2 text-[12px] font-semibold text-white disabled:opacity-40"
                  disabled={!tableCols.length || !onSaveTable}
                  onClick={() => {
                    if (!onSaveTable || !tableCols.length) return;
                    onPinAsset?.(currentAsset());
                    const indices =
                      scope === "selected" && selectedRowIndices.length
                        ? selectedRowIndices
                        : pool.map((_, i) => i);
                    onSaveTable({
                      indices,
                      visibleFields: tableCols,
                      rows: pool.map((r) => {
                        const rec: Record<string, unknown> = {};
                        for (const f of tableCols) rec[f] = r?.[f];
                        return rec;
                      }),
                      selectionCriteria: {
                        mode: "manual",
                        sourceIndices: indices,
                      },
                    });
                  }}
                >
                  Save as Table
                </button>
              ) : null}
              {open.kind === "visualize" && viz !== "table" ? (
                <button
                  type="button"
                  className="w-full rounded bg-zinc-900 px-2.5 py-2 text-[12px] font-semibold text-white disabled:opacity-40"
                  disabled={!analysisField}
                  onClick={() => {
                    if (!analysisField || !onExportChart) return;
                    const measureField =
                      viz === "histogram" || valueField === "__count__"
                        ? undefined
                        : valueField;
                    if (
                      viz === "scatter" &&
                      (!measureField || measureField === analysisField)
                    ) {
                      onToast?.("Scatter needs two different numeric columns");
                      return;
                    }
                    onPinAsset?.(currentAsset());
                    onExportChart(analysisField, viz, measureField, {
                      excludeBlank: excludeBlank || undefined,
                      snapshotRows: pool,
                      style: chartStyle,
                    });
                  }}
                >
                  Save as Chart
                </button>
              ) : null}
            </div>
          </aside>
        </div>
      </div>
    </FloatingPaneWindow>
  );
}

function DataPane({
  open,
  sheets,
  activeSheetId,
  onSheetChange,
  fields,
  fieldLabel,
  analysisField,
  setCategory,
  measure,
  setMeasure,
  groupField,
  setGroupField,
  valueField,
  setValueField,
  viz,
  setViz,
  numericFields,
  scope,
  setScope,
  excludeBlank,
  setExcludeBlank,
  groupSmall,
  setGroupSmall,
  visibleFields,
  setVisibleFields,
}: {
  open: SheetVizStudioOpen;
  sheets: SheetOpt[];
  activeSheetId: string;
  onSheetChange: (id: string) => void;
  fields: string[];
  fieldLabel: (name: string) => string;
  analysisField: string;
  setCategory: (v: string) => void;
  measure: SheetStatMeasure;
  setMeasure: (v: SheetStatMeasure) => void;
  groupField: string;
  setGroupField: (v: string) => void;
  valueField: string;
  setValueField: (v: string) => void;
  viz: SheetVizKind;
  setViz: (v: SheetVizKind) => void;
  numericFields: string[];
  scope: "all" | "selected";
  setScope: (v: "all" | "selected") => void;
  excludeBlank: boolean;
  setExcludeBlank: (v: boolean) => void;
  groupSmall: boolean;
  setGroupSmall: (v: boolean) => void;
  visibleFields: string[];
  setVisibleFields: (fn: (cur: string[]) => string[]) => void;
}) {
  return (
    <>
      {sheets.length > 1 ? (
        <label className={LABEL}>
          Sheet
          <select
            value={activeSheetId}
            onChange={(e) => onSheetChange(e.target.value)}
            className={INPUT}
          >
            {sheets.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      <label className={LABEL}>
        Column
        <select
          value={analysisField}
          onChange={(e) => setCategory(e.target.value)}
          className={INPUT}
        >
          {!analysisField ? <option value="">Select a column</option> : null}
          {fields.map((f) => (
            <option key={f} value={f}>
              {fieldLabel(f)}
            </option>
          ))}
        </select>
      </label>
      {open.kind === "stats" ? (
        <>
          <label className={LABEL}>
            Measure
            <select
              value={measure}
              onChange={(e) => setMeasure(e.target.value as SheetStatMeasure)}
              className={INPUT}
            >
              {STAT_OPTIONS.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
          </label>
          {measure === "count_by" || measure === "sum_by" ? (
            <label className={LABEL}>
              Group by
              <select
                value={groupField}
                onChange={(e) => setGroupField(e.target.value)}
                className={INPUT}
              >
                {fields.map((f) => (
                  <option key={f} value={f}>
                    {fieldLabel(f)}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          {measure === "sum_by" ? (
            <label className={LABEL}>
              Sum field
              <select
                value={
                  valueField === "__count__"
                    ? numericFields[0] || analysisField
                    : valueField
                }
                onChange={(e) => setValueField(e.target.value)}
                className={INPUT}
              >
                {numericFields.map((f) => (
                  <option key={f} value={f}>
                    {fieldLabel(f)}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
        </>
      ) : (
        <>
          <label className={LABEL}>
            Type
            <select
              value={viz}
              onChange={(e) => setViz(e.target.value as SheetVizKind)}
              className={INPUT}
            >
              {(Object.keys(VIZ_LABEL) as SheetVizKind[]).map((k) => (
                <option key={k} value={k}>
                  {VIZ_LABEL[k]}
                </option>
              ))}
            </select>
          </label>
          {viz !== "table" && viz !== "histogram" ? (
            <label className={LABEL}>
              Measure / Y
              <select
                value={valueField}
                onChange={(e) => setValueField(e.target.value)}
                className={INPUT}
              >
                {viz !== "scatter" ? (
                  <option value="__count__">Count</option>
                ) : null}
                {(viz === "scatter" ? numericFields : fields).map((f) => (
                  <option key={f} value={f}>
                    {fieldLabel(f)}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          {viz === "pie" || viz === "bar" ? (
            <label className="flex items-center gap-2 text-[12px] text-zinc-800">
              <input
                type="checkbox"
                checked={groupSmall}
                onChange={(e) => setGroupSmall(e.target.checked)}
              />
              Fold under 1% into Other
            </label>
          ) : null}
          {viz === "table" ? (
            <div className="max-h-28 space-y-1 overflow-auto">
              {fields.slice(0, 12).map((f) => (
                <label
                  key={f}
                  className="flex items-center gap-1.5 text-[12px] text-zinc-800"
                >
                  <input
                    type="checkbox"
                    className="size-3.5 accent-[var(--accent)]"
                    checked={visibleFields.includes(f)}
                    onChange={(e) => {
                      setVisibleFields((cur) =>
                        e.target.checked
                          ? [...cur, f]
                          : cur.filter((x) => x !== f),
                      );
                    }}
                  />
                  {fieldLabel(f)}
                </label>
              ))}
            </div>
          ) : null}
        </>
      )}
      <label className={LABEL}>
        Scope
        <select
          value={scope}
          onChange={(e) => setScope(e.target.value as "all" | "selected")}
          className={INPUT}
        >
          <option value="all">All rows</option>
          <option value="selected">Selected rows</option>
        </select>
      </label>
      <label className="flex items-center gap-2 text-[12px] text-zinc-800">
        <input
          type="checkbox"
          checked={excludeBlank}
          onChange={(e) => setExcludeBlank(e.target.checked)}
        />
        Exclude blanks
      </label>
    </>
  );
}

function StylePane({
  showChartStyle,
  styleSection,
  setStyleSection,
  title,
  setTitle,
  subtitle,
  setSubtitle,
  style,
  setStyle,
  built,
  viz,
  openKind,
  analysisField,
  tableCols,
  aliases,
  setAliases,
  fieldLabel,
}: {
  showChartStyle: boolean;
  styleSection: StyleSection;
  setStyleSection: (v: StyleSection) => void;
  title: string;
  setTitle: (v: string) => void;
  subtitle: string;
  setSubtitle: (v: string) => void;
  style: ChartStyle;
  setStyle: (fn: (s: ChartStyle) => ChartStyle) => void;
  built: BuiltChart | null;
  viz: SheetVizKind;
  openKind: "stats" | "visualize";
  analysisField: string;
  tableCols: string[];
  aliases: Record<string, string>;
  setAliases: (fn: (cur: Record<string, string>) => Record<string, string>) => void;
  fieldLabel: (name: string) => string;
}) {
  const sections: StyleSection[] = showChartStyle
    ? ["chart", "legend", "labels"]
    : ["chart", "labels"];
  const active = sections.includes(styleSection) ? styleSection : "chart";
  return (
    <>
      <div className="flex rounded-md border border-zinc-200 p-0.5">
        {sections.map((id) => (
          <button
            key={id}
            type="button"
            onClick={() => setStyleSection(id)}
            className={`flex-1 rounded px-2 py-1.5 text-[12px] font-semibold capitalize ${
              active === id
                ? "bg-zinc-900 text-white"
                : "text-zinc-700 hover:bg-zinc-50"
            }`}
          >
            {id}
          </button>
        ))}
      </div>

      {active === "chart" ? (
        <>
          <label className={LABEL}>
            Title
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className={INPUT}
            />
          </label>
          <label className={LABEL}>
            Subtitle
            <input
              value={subtitle}
              onChange={(e) => setSubtitle(e.target.value)}
              className={INPUT}
            />
          </label>
          {showChartStyle ? (
            <div>
              <p className={LABEL}>Colors</p>
              <div className="mt-1">
                <PalettePicker
                  kind="categorical"
                  value={style.paletteId || DEFAULT_CHART_PALETTE_ID}
                  featuredLimit={4}
                  resolveColors={(p) => categoricalColors(p.id, 8)}
                  onChange={(id) =>
                    setStyle((s) => ({
                      ...s,
                      paletteId: id,
                      seriesColors: {},
                    }))
                  }
                />
              </div>
            </div>
          ) : null}
          <label className="flex items-center gap-2 text-[12px] text-zinc-800">
            <input
              type="checkbox"
              checked={Boolean(style.transparent)}
              onChange={(e) =>
                setStyle((s) => ({ ...s, transparent: e.target.checked }))
              }
            />
            Clear background
          </label>
        </>
      ) : null}

      {active === "legend" && showChartStyle ? (
        <>
          <label className={LABEL}>
            Position
            <select
              value={
                style.legendVisible === false
                  ? "off"
                  : style.legendPosition || "bottom"
              }
              onChange={(e) => {
                const v = e.target.value;
                setStyle((s) => ({
                  ...s,
                  legendVisible: v !== "off",
                  legendPosition:
                    v === "off"
                      ? s.legendPosition
                      : (v as ChartStyle["legendPosition"]),
                }));
              }}
              className={INPUT}
            >
              <option value="bottom">Bottom</option>
              <option value="top">Top</option>
              <option value="right">Right</option>
              <option value="off">Off</option>
            </select>
          </label>
          <label className={LABEL}>
            Legend size
            <select
              value={String(style.legendFontSize || 11)}
              onChange={(e) =>
                setStyle((s) => ({
                  ...s,
                  legendFontSize: Number(e.target.value),
                }))
              }
              className={INPUT}
            >
              {[9, 10, 11, 12, 14, 16].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
          {built && !built.error ? (
            <div>
              <p className={LABEL}>Items</p>
              <div className="mt-1 max-h-40 space-y-1 overflow-auto">
                {built.points.map((p) => {
                  const hidden = (style.hiddenCategories || []).includes(
                    p.label,
                  );
                  return (
                    <label
                      key={p.label}
                      className="flex items-center gap-2 text-[12px] text-zinc-800"
                    >
                      <input
                        type="checkbox"
                        checked={!hidden}
                        onChange={(e) => {
                          setStyle((s) => {
                            const cur = new Set(s.hiddenCategories || []);
                            if (e.target.checked) cur.delete(p.label);
                            else cur.add(p.label);
                            return { ...s, hiddenCategories: [...cur] };
                          });
                        }}
                      />
                      <span
                        className="size-2.5 shrink-0 rounded-sm"
                        style={{ background: p.color }}
                      />
                      <span className="min-w-0 truncate">{p.label}</span>
                    </label>
                  );
                })}
              </div>
            </div>
          ) : null}
        </>
      ) : null}

      {active === "labels" ? (
        <>
          <label className={LABEL}>
            Font
            <select
              value={style.fontFamily || FONT_CHOICES[0]!.id}
              onChange={(e) =>
                setStyle((s) => ({ ...s, fontFamily: e.target.value }))
              }
              className={INPUT}
            >
              {FONT_CHOICES.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.label}
                </option>
              ))}
            </select>
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className={LABEL}>
              Labels
              <select
                value={String(style.labelFontSize || 12)}
                onChange={(e) =>
                  setStyle((s) => ({
                    ...s,
                    labelFontSize: Number(e.target.value),
                  }))
                }
                className={INPUT}
              >
                {[9, 10, 11, 12, 14, 16, 18].map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
            <label className={LABEL}>
              Title
              <select
                value={String(style.titleFontSize || 13)}
                onChange={(e) =>
                  setStyle((s) => ({
                    ...s,
                    titleFontSize: Number(e.target.value),
                  }))
                }
                className={INPUT}
              >
                {[11, 12, 13, 14, 16, 18, 20].map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {showChartStyle ? (
            <label className="flex items-center gap-2 text-[12px] text-zinc-800">
              <input
                type="checkbox"
                checked={style.showPercents !== false}
                onChange={(e) =>
                  setStyle((s) => ({
                    ...s,
                    showPercents: e.target.checked,
                    showValueLabels: e.target.checked,
                  }))
                }
              />
              Percent and count labels
            </label>
          ) : null}
          {viz === "table" || openKind === "stats" ? (
            <div className="space-y-1">
              <p className={LABEL}>Display names</p>
              {(viz === "table" ? tableCols : [analysisField])
                .slice(0, 6)
                .map((f) => (
                  <input
                    key={f}
                    value={aliases[f] ?? ""}
                    onChange={(e) =>
                      setAliases((cur) => ({ ...cur, [f]: e.target.value }))
                    }
                    className={INPUT}
                  />
                ))}
            </div>
          ) : null}
        </>
      ) : null}
    </>
  );
}

function StudioChartFill({
  chart,
  style,
}: {
  chart: BuiltChart;
  style: ChartStyle;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 560, h: 380 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const r = el.getBoundingClientRect();
      setSize({
        w: Math.max(280, Math.floor(r.width)),
        h: Math.max(220, Math.floor(r.height)),
      });
    };
    const id = window.setTimeout(measure, 0);
    let pending = 0;
    const ro = new ResizeObserver(() => {
      window.clearTimeout(pending);
      pending = window.setTimeout(measure, 0);
    });
    ro.observe(el);
    return () => {
      window.clearTimeout(id);
      window.clearTimeout(pending);
      ro.disconnect();
    };
  }, []);
  if (chart.error) {
    return (
      <div className="flex flex-1 items-center justify-center p-3">
        <p className="max-w-xs text-center text-[12px] text-zinc-600">
          {chart.error}
        </p>
      </div>
    );
  }
  return (
    <div ref={ref} className="min-h-0 min-w-0 flex-1">
      <ChartRenderer
        chart={chart}
        style={style}
        width={size.w}
        height={size.h}
        className="h-full w-full"
      />
    </div>
  );
}
