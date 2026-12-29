"use client";

import { useMemo, useState, type ReactNode } from "react";

import { ChartRenderer } from "@/components/workspace/charts/ChartRenderer";
import type { SheetVizKind } from "@/components/workspace/sheets/SheetVizStudio";
import type { SheetInsightModel } from "@/components/workspace/sheets/SheetInsightPanes";
import { buildChartFromRows } from "@/lib/chart-data";
import {
  CHART_COLORS,
  defaultChartConfig,
  getStyleDefaults,
  type ChartConfig,
  type ChartStyle,
  type ChartType,
} from "@/lib/chart-model";

const CHARTS: { id: ChartType; label: string }[] = [
  { id: "bar", label: "Column" },
  { id: "line", label: "Line" },
  { id: "area", label: "Area" },
  { id: "pie", label: "Pie" },
  { id: "histogram", label: "Histogram" },
  { id: "scatter", label: "Scatter" },
];

const PALETTES: { id: string; colors: string[] }[] = [
  { id: "spectral", colors: CHART_COLORS },
  { id: "ink", colors: ["#3f3f46", "#7c6f9b", "#a1a1aa", "#52525b", "#d4d4d8", "#18181b"] },
  { id: "warm", colors: ["#e08a78", "#c8962e", "#7c6f9b", "#3d9a8b", "#b45309", "#9f1239"] },
];

type DataTab = "axes" | "rows";
type VisualTab = "chart" | "legend" | "labels";

function presetConfig(
  type: ChartType,
  numeric: string[],
  text: string[],
): { config: ChartConfig; reason: string } {
  const category = text[0] || "";
  const value = numeric[0] || "";
  if (type === "histogram") {
    if (!value) return { config: defaultChartConfig(type), reason: "Needs a number column" };
    return {
      config: defaultChartConfig(type, { xField: value, valueField: value }),
      reason: "",
    };
  }
  if (type === "scatter") {
    if (numeric.length < 2) {
      return { config: defaultChartConfig(type), reason: "Needs two number columns" };
    }
    return {
      config: defaultChartConfig(type, { xField: numeric[0], valueField: numeric[1] }),
      reason: "",
    };
  }
  if (!category && !value) {
    return { config: defaultChartConfig(type), reason: "Select a column" };
  }
  return {
    config: defaultChartConfig(type, {
      xField: category || value,
      valueField: value && value !== category ? value : "__count__",
    }),
    reason: "",
  };
}

/** A title that says what the chart shows, until someone types their own. */
function autoTitle(
  config: ChartConfig,
  fieldLabel: (name: string) => string,
): string {
  const x = fieldLabel(config.xField || "");
  const field = config.series?.[0]?.field || "__count__";
  if (config.chartType === "histogram") return x;
  const y = field === "__count__" ? "Count" : fieldLabel(field);
  return config.chartType === "scatter" ? `${y} and ${x}` : `${y} by ${x}`;
}

function poolRows(
  model: SheetInsightModel,
  scope: "all" | "selected",
): Record<string, unknown>[] {
  if (scope !== "selected" || !model.selectedIndices.length) return model.rows;
  const keep = new Set(model.selectedIndices);
  return model.rows.filter((_, index) => keep.has(index));
}

function LiveChart({
  rows,
  config,
  style,
  compact,
}: {
  rows: Record<string, unknown>[];
  config: ChartConfig;
  style: ChartStyle;
  compact?: boolean;
}) {
  const chart = useMemo(
    () => buildChartFromRows(rows, config.chartType, config, style),
    [rows, config, style],
  );
  if (chart.error) {
    return (
      <p className="flex h-full items-center justify-center px-2 text-center text-[10px] text-zinc-400">
        {chart.error}
      </p>
    );
  }
  return (
    <ChartRenderer
      chart={chart}
      style={style}
      width={compact ? 148 : 420}
      height={compact ? 78 : 240}
      hideChrome={Boolean(compact)}
    />
  );
}

function selectClass() {
  return "h-6 w-full rounded border border-zinc-200 bg-white px-1 text-[11px] text-zinc-800 outline-none focus:border-violet-400";
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="mb-2 block">
      <span className="mb-0.5 block text-[10px] font-medium text-zinc-500">{label}</span>
      {children}
    </label>
  );
}

export function SheetVizGallery({
  model,
  onExpanded,
}: {
  model: SheetInsightModel;
  onExpanded?: (open: boolean) => void;
}) {
  const [picked, setPicked] = useState<SheetVizKind | null>(null);
  const [dataTab, setDataTab] = useState<DataTab>("axes");
  const [visualTab, setVisualTab] = useState<VisualTab>("chart");
  const [scope, setScope] = useState<"all" | "selected">("all");
  const [config, setConfig] = useState<ChartConfig | null>(null);
  const [style, setStyle] = useState<ChartStyle>(() => getStyleDefaults());

  function openChart(type: ChartType) {
    const preset = presetConfig(type, model.numericFields, model.textFields);
    if (preset.reason) return;
    setConfig(preset.config);
    setStyle({
      ...getStyleDefaults(),
      title: autoTitle(preset.config, model.fieldLabel),
      palette: PALETTES[0]!.colors,
    });
    setDataTab("axes");
    setVisualTab("chart");
    setPicked(type);
    onExpanded?.(true);
  }

  function changeConfig(next: ChartConfig) {
    if (config && style.title === autoTitle(config, model.fieldLabel)) {
      setStyle({ ...style, title: autoTitle(next, model.fieldLabel) });
    }
    setConfig(next);
  }

  function closeChart() {
    setPicked(null);
    setConfig(null);
    onExpanded?.(false);
  }

  const rows = poolRows(model, scope);
  const numberChoices = model.numericFields;
  const textChoices = model.textFields.length ? model.textFields : model.numericFields;
  const chartType = config?.chartType;

  if (picked === "table") {
    const fields = [...model.textFields, ...model.numericFields].slice(0, 6);
    const preview = rows.slice(0, 8);
    return (
      <div className="flex h-full min-h-0 flex-col">
        <GalleryHeader label="Table" onBack={closeChart} />
        <div className="min-h-0 flex-1 overflow-auto px-3 py-2 [scrollbar-width:none]">
          <table className="w-full border-collapse text-[10px]">
            <thead>
              <tr>
                {fields.map((field) => (
                  <th key={field} className="border-b border-zinc-200 px-1 py-1 text-left font-medium text-zinc-500">
                    {model.fieldLabel(field)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {preview.map((row, index) => (
                <tr key={index}>
                  {fields.map((field) => (
                    <td key={field} className="max-w-[8rem] truncate border-b border-zinc-100 px-1 py-0.5 text-zinc-800">
                      {String(row[field] ?? "")}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <InsertBar
          onInsert={(designTabId) =>
            model.onSaveChart("table", { designTabId, rows })
          }
          designTabs={model.designTabs}
        />
      </div>
    );
  }

  if (picked && config && chartType) {
    const valueField = config.series?.[0]?.field || "";
    return (
      <div className="flex h-full min-h-0 flex-col">
        <GalleryHeader
          label={CHARTS.find((item) => item.id === chartType)?.label || chartType}
          onBack={closeChart}
        />
        <div className="flex min-h-0 flex-1">
          <aside className="flex w-44 shrink-0 flex-col border-r border-zinc-100">
            <Subtabs
              tabs={[
                ["axes", "Axes"],
                ["rows", "Rows"],
              ]}
              active={dataTab}
              onPick={setDataTab}
            />
            <div className="min-h-0 flex-1 overflow-y-auto px-2 py-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {dataTab === "axes" ? (
                <AxesFields
                  type={chartType}
                  config={config}
                  numbers={numberChoices}
                  texts={textChoices}
                  fieldLabel={model.fieldLabel}
                  onChange={changeConfig}
                />
              ) : (
                <RowsFields
                  scope={scope}
                  selectedCount={model.selectedIndices.length}
                  excludeBlank={Boolean(config.excludeBlank)}
                  groupSmall={config.groupSmallSlices ?? chartType === "pie"}
                  onScope={setScope}
                  onBlank={(excludeBlank) => setConfig({ ...config, excludeBlank })}
                  onGroup={(groupSmallSlices) => setConfig({ ...config, groupSmallSlices })}
                  showGroup={chartType === "pie" || chartType === "bar"}
                />
              )}
            </div>
          </aside>
          <div className="flex min-w-0 flex-1 items-center justify-center bg-zinc-50/60 px-2">
            {scope === "selected" && !model.selectedIndices.length ? (
              <p className="px-4 text-center text-[11px] text-zinc-400">
                Select rows, or switch to All Rows
              </p>
            ) : (
              <LiveChart rows={rows} config={config} style={style} />
            )}
          </div>
          <aside className="flex w-44 shrink-0 flex-col border-l border-zinc-100">
            <Subtabs
              tabs={[
                ["chart", "Chart"],
                ["legend", "Legend"],
                ["labels", "Labels"],
              ]}
              active={visualTab}
              onPick={setVisualTab}
            />
            <div className="min-h-0 flex-1 overflow-y-auto px-2 py-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {visualTab === "chart" ? (
                <ChartFields style={style} onChange={setStyle} />
              ) : visualTab === "legend" ? (
                <LegendFields style={style} onChange={setStyle} />
              ) : (
                <LabelFields
                  style={style}
                  pie={chartType === "pie"}
                  onChange={setStyle}
                />
              )}
            </div>
          </aside>
        </div>
        <InsertBar
          onInsert={(designTabId) =>
            model.onSaveChart(chartType, {
              designTabId,
              field: config.xField,
              valueField: valueField && valueField !== "__count__" ? valueField : undefined,
              style,
              rows,
              excludeBlank: Boolean(config.excludeBlank),
            })
          }
          designTabs={model.designTabs}
        />
      </div>
    );
  }

  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-3 py-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      <div className="grid grid-cols-3 gap-2">
        {CHARTS.map((item) => {
          const preset = presetConfig(item.id, model.numericFields, model.textFields);
          const ready = !preset.reason;
          return (
            <button
              key={item.id}
              type="button"
              disabled={!ready}
              title={ready ? item.label : preset.reason}
              onClick={() => openChart(item.id)}
              className={`rounded border px-1 py-1 text-left ${
                ready
                  ? "border-zinc-200 bg-white hover:border-violet-400"
                  : "border-zinc-100 bg-zinc-50"
              }`}
            >
              <div className={`h-[4.5rem] overflow-hidden ${ready ? "" : "opacity-40"}`}>
                {ready ? (
                  <LiveChart
                    rows={model.rows}
                    config={preset.config}
                    style={{ ...getStyleDefaults(), legendVisible: false, gridlinesVisible: false }}
                    compact
                  />
                ) : (
                  <p className="flex h-full items-center justify-center px-1 text-center text-[10px] text-zinc-400">
                    {preset.reason}
                  </p>
                )}
              </div>
              <span className={`mt-1 block truncate text-[10px] ${ready ? "text-zinc-700" : "text-zinc-400"}`}>
                {ready ? item.label : `N/A · ${item.label}`}
              </span>
            </button>
          );
        })}
        <button
          type="button"
          disabled={!model.rows.length}
          onClick={() => {
            setPicked("table");
            onExpanded?.(true);
          }}
          className="rounded border border-zinc-200 bg-white px-1 py-1 text-left hover:border-violet-400 disabled:border-zinc-100 disabled:bg-zinc-50"
        >
          <div className="flex h-[4.5rem] flex-col justify-center gap-1 px-1">
            {model.rows.slice(0, 3).map((row, index) => (
              <span key={index} className="truncate text-[9px] text-zinc-500">
                {String(Object.values(row)[0] ?? "")}
              </span>
            ))}
          </div>
          <span className="mt-1 block truncate text-[10px] text-zinc-700">Table</span>
        </button>
      </div>
    </div>
  );
}

function GalleryHeader({ label, onBack }: { label: string; onBack: () => void }) {
  return (
    <div className="flex shrink-0 items-center gap-2 border-b border-zinc-100 px-3 py-1.5">
      <button
        type="button"
        onClick={onBack}
        className="rounded border border-zinc-200 px-2 py-0.5 text-[11px] text-zinc-600 hover:bg-zinc-50"
      >
        All charts
      </button>
      <p className="truncate text-[12px] font-semibold text-zinc-900">{label}</p>
    </div>
  );
}

function Subtabs<T extends string>({
  tabs,
  active,
  onPick,
}: {
  tabs: [T, string][];
  active: T;
  onPick: (id: T) => void;
}) {
  return (
    <div className="flex shrink-0 border-b border-zinc-100">
      {tabs.map(([id, label]) => (
        <button
          key={id}
          type="button"
          onClick={() => onPick(id)}
          className={`flex-1 px-1 py-1 text-[10px] ${
            active === id
              ? "border-b border-violet-500 font-semibold text-zinc-900"
              : "text-zinc-500"
          }`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

function AxesFields({
  type,
  config,
  numbers,
  texts,
  fieldLabel,
  onChange,
}: {
  type: ChartType;
  config: ChartConfig;
  numbers: string[];
  texts: string[];
  fieldLabel: (name: string) => string;
  onChange: (next: ChartConfig) => void;
}) {
  const value = config.series?.[0]?.field || "__count__";
  function setX(xField: string) {
    onChange({ ...config, xField, chartType: type });
  }
  function setValue(field: string) {
    onChange({
      ...config,
      chartType: type,
      series: [
        {
          field,
          label: field === "__count__" ? "Count" : field,
        },
      ],
    });
  }
  if (type === "histogram") {
    return (
      <Field label="Values">
        <select
          className={selectClass()}
          value={config.xField || ""}
          onChange={(e) => {
            const field = e.target.value;
            onChange({
              ...config,
              chartType: type,
              xField: field,
              series: [{ field, label: field }],
            });
          }}
        >
          {numbers.map((field) => (
            <option key={field} value={field}>{fieldLabel(field)}</option>
          ))}
        </select>
      </Field>
    );
  }
  if (type === "scatter") {
    return (
      <>
        <Field label="X">
          <select className={selectClass()} value={config.xField || ""} onChange={(e) => setX(e.target.value)}>
            {numbers.map((field) => (
              <option key={field} value={field}>{fieldLabel(field)}</option>
            ))}
          </select>
        </Field>
        <Field label="Y">
          <select className={selectClass()} value={value} onChange={(e) => setValue(e.target.value)}>
            {numbers.map((field) => (
              <option key={field} value={field}>{fieldLabel(field)}</option>
            ))}
          </select>
        </Field>
      </>
    );
  }
  return (
    <>
      <Field label={type === "pie" ? "Slices" : "Category"}>
        <select className={selectClass()} value={config.xField || ""} onChange={(e) => setX(e.target.value)}>
          {texts.map((field) => (
            <option key={field} value={field}>{fieldLabel(field)}</option>
          ))}
        </select>
      </Field>
      <Field label={type === "pie" ? "Size" : "Values"}>
        <select className={selectClass()} value={value} onChange={(e) => setValue(e.target.value)}>
          <option value="__count__">Count</option>
          {numbers.map((field) => (
            <option key={field} value={field}>{fieldLabel(field)}</option>
          ))}
        </select>
      </Field>
    </>
  );
}

function RowsFields({
  scope,
  selectedCount,
  excludeBlank,
  groupSmall,
  showGroup,
  onScope,
  onBlank,
  onGroup,
}: {
  scope: "all" | "selected";
  selectedCount: number;
  excludeBlank: boolean;
  groupSmall: boolean;
  showGroup: boolean;
  onScope: (scope: "all" | "selected") => void;
  onBlank: (value: boolean) => void;
  onGroup: (value: boolean) => void;
}) {
  return (
    <>
      <div className="mb-2 flex gap-1">
        {(
          [
            ["all", "All Rows"],
            ["selected", "Selected"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => onScope(id)}
            className={`rounded border px-1.5 py-0.5 text-[10px] ${
              scope === id
                ? "border-violet-400 bg-violet-50 text-zinc-900"
                : "border-zinc-200 text-zinc-500"
            }`}
          >
            {label}
          </button>
        ))}
      </div>
      {scope === "selected" ? (
        <p className="mb-2 text-[10px] text-zinc-500">
          {selectedCount ? `${selectedCount} rows` : "Nothing selected"}
        </p>
      ) : null}
      <label className="mb-1.5 flex items-center gap-1.5 text-[11px] text-zinc-700">
        <input
          type="checkbox"
          checked={excludeBlank}
          onChange={(e) => onBlank(e.target.checked)}
        />
        Skip blanks
      </label>
      {showGroup ? (
        <label className="flex items-center gap-1.5 text-[11px] text-zinc-700">
          <input
            type="checkbox"
            checked={groupSmall}
            onChange={(e) => onGroup(e.target.checked)}
          />
          Group small slices
        </label>
      ) : null}
    </>
  );
}

function ChartFields({
  style,
  onChange,
}: {
  style: ChartStyle;
  onChange: (next: ChartStyle) => void;
}) {
  return (
    <>
      <Field label="Title">
        <input
          className={selectClass()}
          value={style.title || ""}
          onChange={(e) => onChange({ ...style, title: e.target.value })}
        />
      </Field>
      <Field label="Subtitle">
        <input
          className={selectClass()}
          value={style.subtitle || ""}
          onChange={(e) => onChange({ ...style, subtitle: e.target.value })}
        />
      </Field>
      <Field label="Colors">
        <div className="flex gap-1">
          {PALETTES.map((palette) => (
            <button
              key={palette.id}
              type="button"
              title={palette.id}
              onClick={() => onChange({ ...style, palette: palette.colors })}
              className={`flex h-5 overflow-hidden rounded border ${
                style.palette?.[0] === palette.colors[0]
                  ? "border-violet-500"
                  : "border-zinc-200"
              }`}
            >
              {palette.colors.slice(0, 4).map((color) => (
                <span key={color} className="h-5 w-2" style={{ background: color }} />
              ))}
            </button>
          ))}
        </div>
      </Field>
      <label className="mb-1.5 flex items-center gap-1.5 text-[11px] text-zinc-700">
        <input
          type="checkbox"
          checked={style.gridlinesVisible !== false}
          onChange={(e) => onChange({ ...style, gridlinesVisible: e.target.checked })}
        />
        Gridlines
      </label>
      <label className="flex items-center gap-1.5 text-[11px] text-zinc-700">
        <input
          type="checkbox"
          checked={Boolean(style.showValueLabels)}
          onChange={(e) => onChange({ ...style, showValueLabels: e.target.checked })}
        />
        Value labels
      </label>
    </>
  );
}

function LegendFields({
  style,
  onChange,
}: {
  style: ChartStyle;
  onChange: (next: ChartStyle) => void;
}) {
  return (
    <>
      <label className="mb-2 flex items-center gap-1.5 text-[11px] text-zinc-700">
        <input
          type="checkbox"
          checked={style.legendVisible !== false}
          onChange={(e) => onChange({ ...style, legendVisible: e.target.checked })}
        />
        Show legend
      </label>
      <Field label="Position">
        <select
          className={selectClass()}
          value={style.legendPosition || "bottom"}
          onChange={(e) =>
            onChange({
              ...style,
              legendPosition: e.target.value as ChartStyle["legendPosition"],
            })
          }
        >
          <option value="top">Top</option>
          <option value="bottom">Bottom</option>
          <option value="right">Right</option>
        </select>
      </Field>
    </>
  );
}

function LabelFields({
  style,
  pie,
  onChange,
}: {
  style: ChartStyle;
  pie: boolean;
  onChange: (next: ChartStyle) => void;
}) {
  return (
    <>
      {pie ? null : (
        <>
          <Field label="X axis">
            <input
              className={selectClass()}
              value={style.xAxisTitle || ""}
              onChange={(e) => onChange({ ...style, xAxisTitle: e.target.value })}
            />
          </Field>
          <Field label="Y axis">
            <input
              className={selectClass()}
              value={style.yAxisTitle || ""}
              onChange={(e) => onChange({ ...style, yAxisTitle: e.target.value })}
            />
          </Field>
        </>
      )}
      {pie ? (
        <label className="flex items-center gap-1.5 text-[11px] text-zinc-700">
          <input
            type="checkbox"
            checked={style.showPercents !== false}
            onChange={(e) => onChange({ ...style, showPercents: e.target.checked })}
          />
          Percents
        </label>
      ) : null}
      <Field label="Title size">
        <input
          type="number"
          min={10}
          max={28}
          className={selectClass()}
          value={style.titleFontSize || 13}
          onChange={(e) =>
            onChange({ ...style, titleFontSize: Number(e.target.value) || 13 })
          }
        />
      </Field>
    </>
  );
}

function InsertBar({
  onInsert,
  designTabs,
}: {
  onInsert: (designTabId?: string) => void;
  designTabs: { id: string; title: string }[];
}) {
  return (
    <div className="flex shrink-0 flex-wrap items-center justify-end gap-1.5 border-t border-zinc-100 px-3 py-2">
      <button
        type="button"
        onClick={() => onInsert()}
        className="rounded-md bg-zinc-900 px-3 py-1 text-[12px] font-medium text-white"
      >
        Insert
      </button>
      {designTabs.map((tab) => (
        <button
          key={tab.id}
          type="button"
          onClick={() => onInsert(tab.id)}
          className="rounded-md border border-zinc-200 px-2 py-1 text-[11px] text-zinc-700 hover:bg-zinc-50"
        >
          {tab.title}
        </button>
      ))}
    </div>
  );
}
