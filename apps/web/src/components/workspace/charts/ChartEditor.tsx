"use client";

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { createPortal } from "react-dom";
import { RotateCcw, X } from "lucide-react";

import { buildChartFromRows, rowsFromGeoJson } from "@/lib/chart-data";
import {
  CHART_TYPES,
  detectNumericFields,
  getStyleDefaults,
  DEFAULT_CHART_PALETTE_ID,
  type ChartConfig,
  type ChartStyle,
  type ChartType,
} from "@/lib/chart-model";
import { fetchLayerRows } from "@/lib/layer-rows";
import type { ChartBlock } from "@/lib/workspace-board";
import { ChartRenderer } from "@/components/workspace/charts/ChartRenderer";
import { PalettePicker } from "@/components/ui/PalettePicker";
import { fieldLabel } from "@/lib/field-labels";
import {
  categoricalColors,
  platformAccentHex,
} from "@/lib/color-system";

type Props = {
  open: boolean;
  block: ChartBlock;
  projectId: string;
  geojson?: { features?: { properties?: Record<string, unknown> | null }[] } | null;
  fields?: string[];
  fieldAliases?: Record<string, string> | null;
  useFieldAlias?: boolean;
  onChange: (patch: Partial<ChartBlock>) => void;
  onClose: () => void;
};

export function ChartEditor({
  open,
  block,
  projectId,
  geojson,
  fields: fieldsProp,
  fieldAliases,
  useFieldAlias = true,
  onChange,
  onClose,
}: Props) {
  const [tab, setTab] = useState<"setup" | "customize">("setup");
  const [rows, setRows] = useState<Record<string, unknown>[]>([]);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const dragRef = useRef<{
    ox: number;
    oy: number;
    px: number;
    py: number;
  } | null>(null);
  const style = { ...getStyleDefaults(), ...(block.style || {}) };
  const chartType = (block.chartConfig?.chartType ||
    (block.chartType === "categorical" ? "bar" : block.chartType) ||
    "bar") as ChartType;
  const config: ChartConfig = block.chartConfig || {
    chartType,
    xField: block.categoryField || block.field || "",
    series: [
      {
        field: block.valueField || "__count__",
        label: block.valueField ? block.valueField : "Count",
      },
    ],
    useRow1AsHeaders: true,
    useColAAsLabels: true,
    switchRowsCols: false,
    minSlicePercent: 1,
  };

  useEffect(() => {
    if (!open) {
      queueMicrotask(() => setPos(null));
      return;
    }
    if (geojson?.features?.length) {
      queueMicrotask(() => setRows(rowsFromGeoJson(geojson)));
      return;
    }
    let cancelled = false;
    (async () => {
      const all = await fetchLayerRows(projectId, block.projectLayerId).catch(() => []);
      if (cancelled) return;
      setRows(all);
    })();
    return () => {
      cancelled = true;
    };
  }, [open, projectId, block.projectLayerId, geojson]);

  const fields = useMemo(() => {
    if (fieldsProp?.length) return fieldsProp;
    if (!rows.length) return [];
    return Object.keys(rows[0]!);
  }, [fieldsProp, rows]);

  const numericFields = useMemo(() => detectNumericFields(rows), [rows]);

  const built = useMemo(() => {
    const titleOf = (name: string) =>
      fieldLabel(name, fieldAliases, { useAlias: useFieldAlias });
    return buildChartFromRows(rows, chartType, config, style, {
      fieldTitle: titleOf,
    });
  }, [rows, chartType, config, style, fieldAliases, useFieldAlias]);

  if (!open) return null;

  function patchConfig(patch: Partial<ChartConfig>) {
    const next = { ...config, ...patch, chartType: patch.chartType || chartType };
    onChange({
      chartConfig: next,
      chartType: next.chartType,
      categoryField: next.xField,
      field: next.xField,
      valueField: next.series?.[0]?.field,
    });
  }

  function patchStyle(patch: Partial<ChartStyle>) {
    onChange({ style: { ...style, ...patch } });
  }

  function onHeaderDown(e: ReactPointerEvent) {
    if ((e.target as HTMLElement).closest("button")) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const el = e.currentTarget.parentElement;
    const rect = el?.getBoundingClientRect();
    const startX =
      pos?.x ??
      (rect
        ? Math.max(8, rect.left)
        : Math.max(8, (window.innerWidth - 512) / 2));
    const startY =
      pos?.y ??
      (rect ? Math.max(8, rect.top) : Math.max(8, window.innerHeight * 0.12));
    dragRef.current = { ox: e.clientX, oy: e.clientY, px: startX, py: startY };
    if (!pos) setPos({ x: startX, y: startY });
  }
  function onHeaderMove(e: ReactPointerEvent) {
    const d = dragRef.current;
    if (!d) return;
    const maxX = Math.max(8, window.innerWidth - 320);
    const maxY = Math.max(8, window.innerHeight - 120);
    setPos({
      x: Math.min(maxX, Math.max(8, d.px + (e.clientX - d.ox))),
      y: Math.min(maxY, Math.max(8, d.py + (e.clientY - d.oy))),
    });
  }
  function onHeaderUp() {
    dragRef.current = null;
  }

  // Portaled to document.body so fixed positioning escapes the board transform
  // stacking context (same pattern as BlockActionsMenu).
  return createPortal(
    <div
      data-interactive
      data-chart-editor
      className="fixed z-[200] flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-lg border border-zinc-200 bg-white shadow-xl"
      style={
        pos
          ? { left: pos.x, top: pos.y }
          : { left: "50%", top: "12%", transform: "translateX(-50%)" }
      }
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
    >
        <div
          className="flex cursor-grab items-center gap-2 border-b border-zinc-100 px-3 py-2 active:cursor-grabbing"
          onPointerDown={onHeaderDown}
          onPointerMove={onHeaderMove}
          onPointerUp={onHeaderUp}
          onPointerCancel={onHeaderUp}
        >
          <p className="min-w-0 flex-1 truncate text-[12px] font-semibold text-zinc-800">
            Edit Chart · {block.title}
          </p>
          <button
            type="button"
            className="rounded p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
            onClick={onClose}
          >
            <X className="size-3.5" strokeWidth={1.75} />
          </button>
        </div>

        <div className="flex border-b border-zinc-100 text-[11px]">
          {(["setup", "customize"] as const).map((id) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`flex-1 px-3 py-1.5 font-medium capitalize ${
                tab === id
                  ? "border-b-2 border-[var(--accent)] text-[var(--accent)]"
                  : "text-zinc-500 hover:text-zinc-800"
              }`}
            >
              {id}
            </button>
          ))}
        </div>

        <div className="no-scrollbar min-h-0 flex-1 space-y-2.5 overflow-y-auto px-3 py-2.5">
          {tab === "setup" ? (
            <>
              <label className="block text-[9px] font-medium text-zinc-500">
                Chart type
                <select
                  value={chartType}
                  onChange={(e) =>
                    patchConfig({ chartType: e.target.value as ChartType })
                  }
                  className="mt-0.5 w-full rounded border-0 bg-zinc-100/80 px-1.5 py-1 text-[10px] text-zinc-800 outline-none"
                >
                  {CHART_TYPES.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block text-[9px] font-medium text-zinc-500">
                {chartType === "scatter" ? "X (numeric)" : "X-axis / Category"}
                <select
                  value={config.xField || ""}
                  onChange={(e) => patchConfig({ xField: e.target.value })}
                  className="mt-0.5 w-full rounded border-0 bg-zinc-100/80 px-1.5 py-1 text-[10px] text-zinc-800 outline-none"
                >
                  <option value="">Auto</option>
                  {(chartType === "scatter" || chartType === "histogram"
                    ? numericFields
                    : fields
                  ).map((f) => (
                    <option key={f} value={f}>
                      {fieldLabel(f, fieldAliases, { useAlias: useFieldAlias })}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block text-[9px] font-medium text-zinc-500">
                {chartType === "scatter" ? "Y (numeric)" : "Series / Measure"}
                <select
                  value={config.series?.[0]?.field || "__count__"}
                  onChange={(e) =>
                    patchConfig({
                      series: [
                        {
                          field: e.target.value,
                          label:
                            e.target.value === "__count__"
                              ? "Count"
                              : fieldLabel(e.target.value, fieldAliases, {
                                  useAlias: useFieldAlias,
                                }),
                        },
                      ],
                    })
                  }
                  className="mt-0.5 w-full rounded border-0 bg-zinc-100/80 px-1.5 py-1 text-[10px] text-zinc-800 outline-none"
                >
                  {chartType !== "scatter" && chartType !== "histogram" ? (
                    <option value="__count__">Count</option>
                  ) : null}
                  {(chartType === "scatter" ||
                  chartType === "histogram" ||
                  chartType === "bar" ||
                  chartType === "line" ||
                  chartType === "area"
                    ? numericFields.length
                      ? numericFields
                      : fields
                    : fields
                  ).map((f) => (
                    <option key={f} value={f}>
                      {fieldLabel(f, fieldAliases, { useAlias: useFieldAlias })}
                    </option>
                  ))}
                </select>
              </label>

              {(chartType === "pie" || chartType === "bar") && (
                <label className="flex items-center gap-2 text-[10px] text-zinc-600">
                  <input
                    type="checkbox"
                    className="accent-check"
                    checked={config.groupSmallSlices ?? chartType === "pie"}
                    onChange={(e) =>
                      patchConfig({ groupSmallSlices: e.target.checked })
                    }
                  />
                  Group slices under
                  <input
                    type="number"
                    min={0.5}
                    max={20}
                    step={0.5}
                    value={config.minSlicePercent ?? 1}
                    onChange={(e) =>
                      patchConfig({
                        minSlicePercent: Number(e.target.value) || 1,
                      })
                    }
                    className="w-12 rounded border-0 bg-zinc-100/80 px-1 py-0.5 text-[10px]"
                  />
                  % as Other
                </label>
              )}

              <label className="flex items-center gap-2 text-[10px] text-zinc-600">
                <input
                  type="checkbox"
                  className="accent-check"
                  checked={config.useRow1AsHeaders !== false}
                  onChange={(e) =>
                    patchConfig({ useRow1AsHeaders: e.target.checked })
                  }
                />
                Use row 1 as headers
              </label>
              <label className="flex items-center gap-2 text-[10px] text-zinc-600">
                <input
                  type="checkbox"
                  className="accent-check"
                  checked={config.useColAAsLabels !== false}
                  onChange={(e) =>
                    patchConfig({ useColAAsLabels: e.target.checked })
                  }
                />
                Use column A as labels
              </label>
              <label className="flex items-center gap-2 text-[10px] text-zinc-600">
                <input
                  type="checkbox"
                  className="accent-check"
                  checked={Boolean(config.switchRowsCols)}
                  onChange={(e) =>
                    patchConfig({ switchRowsCols: e.target.checked })
                  }
                />
                Switch rows/columns
              </label>
            </>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-1.5">
                <input
                  type="number"
                  min={8}
                  max={24}
                  title="Label size"
                  value={style.labelFontSize ?? 10}
                  onChange={(e) =>
                    patchStyle({ labelFontSize: Number(e.target.value) || 10 })
                  }
                  className="w-12 rounded border-0 bg-zinc-100/80 px-1.5 py-1 text-[10px]"
                />
                <button
                  type="button"
                  className={`rounded px-1.5 py-1 text-[10px] font-bold ${
                    style.labelBold ? "bg-[var(--accent-soft)] text-[var(--accent)]" : "bg-zinc-100"
                  }`}
                  onClick={() => patchStyle({ labelBold: !style.labelBold })}
                >
                  B
                </button>
                <button
                  type="button"
                  className={`rounded px-1.5 py-1 text-[10px] italic ${
                    style.labelItalic
                      ? "bg-[var(--accent-soft)] text-[var(--accent)]"
                      : "bg-zinc-100"
                  }`}
                  onClick={() => patchStyle({ labelItalic: !style.labelItalic })}
                >
                  I
                </button>
                <label className="flex items-center gap-1 text-[9px] text-zinc-500">
                  BG
                  <input
                    type="color"
                    value={style.backgroundColor || "#ffffff"}
                    onChange={(e) =>
                      patchStyle({ backgroundColor: e.target.value })
                    }
                    className="h-5 w-7 cursor-pointer border-0 bg-transparent p-0"
                  />
                </label>
                <label className="flex items-center gap-1 text-[9px] text-zinc-500">
                  Border
                  <input
                    type="color"
                    value={style.borderColor || "#e5e7eb"}
                    onChange={(e) =>
                      patchStyle({ borderColor: e.target.value })
                    }
                    className="h-5 w-7 cursor-pointer border-0 bg-transparent p-0"
                  />
                </label>
              </div>

              <label className="block text-[9px] font-medium text-zinc-500">
                Title
                <input
                  value={style.title || ""}
                  onChange={(e) => patchStyle({ title: e.target.value })}
                  className="mt-0.5 w-full rounded border-0 bg-zinc-100/80 px-1.5 py-1 text-[10px]"
                />
              </label>
              <div className="grid grid-cols-2 gap-1.5">
                <label className="block text-[9px] font-medium text-zinc-500">
                  X-axis label
                  <input
                    value={style.xAxisTitle || ""}
                    placeholder="Auto"
                    onChange={(e) => patchStyle({ xAxisTitle: e.target.value })}
                    className="mt-0.5 w-full rounded border-0 bg-zinc-100/80 px-1.5 py-1 text-[10px]"
                  />
                </label>
                <label className="block text-[9px] font-medium text-zinc-500">
                  Y-axis label
                  <input
                    value={style.yAxisTitle || ""}
                    placeholder="Auto"
                    onChange={(e) => patchStyle({ yAxisTitle: e.target.value })}
                    className="mt-0.5 w-full rounded border-0 bg-zinc-100/80 px-1.5 py-1 text-[10px]"
                  />
                </label>
              </div>

              <label className="flex items-center gap-2 text-[10px] text-zinc-600">
                <input
                  type="checkbox"
                  className="accent-check"
                  checked={style.showValueLabels !== false}
                  onChange={(e) =>
                    patchStyle({ showValueLabels: e.target.checked })
                  }
                />
                Show value labels
              </label>

              {chartType !== "scatter" ? (
                <div className="space-y-1.5">
                  <p className="text-[9px] font-medium text-zinc-500">
                    Palette
                  </p>
                  <PalettePicker
                    kind="categorical"
                    value={style.paletteId || DEFAULT_CHART_PALETTE_ID}
                    featuredLimit={3}
                    resolveColors={(p) =>
                      categoricalColors(p.id, Math.max(8, built.points.length))
                    }
                    onChange={(id, colors) => {
                      const next: Record<string, string> = {};
                      built.points.forEach((p, i) => {
                        next[p.label] = colors[i % colors.length]!;
                      });
                      patchStyle({ seriesColors: next, paletteId: id });
                    }}
                  />
                  <p className="text-[9px] font-medium text-zinc-500">
                    Entry Colors
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {built.points.slice(0, 12).map((p) => (
                      <label
                        key={p.label}
                        className="flex items-center gap-1 text-[9px] text-zinc-600"
                      >
                        <input
                          type="color"
                          value={
                            style.seriesColors?.[p.label] ||
                            p.color ||
                            platformAccentHex()
                          }
                          onChange={(e) =>
                            patchStyle({
                              seriesColors: {
                                ...(style.seriesColors || {}),
                                [p.label]: e.target.value,
                              },
                            })
                          }
                          className="h-5 w-6 cursor-pointer border-0 bg-transparent p-0"
                        />
                        {p.label.length > 10
                          ? `${p.label.slice(0, 9)}…`
                          : p.label}
                      </label>
                    ))}
                  </div>
                </div>
              ) : (
                <label className="flex items-center gap-2 text-[10px] text-zinc-600">
                  Point Color
                  <input
                    type="color"
                    value={
                      style.seriesColors?.points || platformAccentHex()
                    }
                    onChange={(e) =>
                      patchStyle({
                        seriesColors: {
                          ...(style.seriesColors || {}),
                          points: e.target.value,
                        },
                      })
                    }
                    className="h-5 w-7 cursor-pointer border-0 bg-transparent p-0"
                  />
                </label>
              )}

              <label className="flex items-center gap-2 text-[10px] text-zinc-600">
                <input
                  type="checkbox"
                  className="accent-check"
                  checked={style.legendVisible !== false}
                  onChange={(e) =>
                    patchStyle({ legendVisible: e.target.checked })
                  }
                />
                Legend
                <select
                  value={style.legendPosition || "bottom"}
                  onChange={(e) =>
                    patchStyle({
                      legendPosition: e.target.value as ChartStyle["legendPosition"],
                    })
                  }
                  className="rounded border-0 bg-zinc-100/80 px-1 py-0.5 text-[10px]"
                >
                  <option value="top">Top</option>
                  <option value="bottom">Bottom</option>
                  <option value="right">Right</option>
                </select>
              </label>
              <label className="flex items-center gap-2 text-[10px] text-zinc-600">
                <input
                  type="checkbox"
                  className="accent-check"
                  checked={style.gridlinesVisible !== false}
                  onChange={(e) =>
                    patchStyle({ gridlinesVisible: e.target.checked })
                  }
                />
                Gridlines
              </label>
              <label className="flex items-center gap-2 text-[10px] text-zinc-600">
                <input
                  type="checkbox"
                  className="accent-check"
                  checked={style.ticksVisible !== false}
                  onChange={(e) =>
                    patchStyle({ ticksVisible: e.target.checked })
                  }
                />
                Ticks
              </label>

              <button
                type="button"
                className="inline-flex items-center gap-1 rounded px-2 py-1 text-[10px] text-zinc-600 hover:bg-zinc-100"
                onClick={() =>
                  onChange({
                    style: getStyleDefaults(),
                    chartConfig: {
                      ...config,
                      groupSmallSlices: undefined,
                      minSlicePercent: 1,
                      useRow1AsHeaders: true,
                      useColAAsLabels: true,
                      switchRowsCols: false,
                    },
                  })
                }
              >
                <RotateCcw className="size-3" strokeWidth={1.75} />
                Reset to defaults
              </button>
            </>
          )}

          <div className="rounded border border-zinc-100 bg-zinc-50/50 p-2">
            <ChartRenderer
              chart={built}
              style={style}
              width={chartType === "pie" ? 520 : 440}
              height={chartType === "pie" ? 280 : 200}
            />
          </div>
        </div>
    </div>,
    document.body,
  );
}
