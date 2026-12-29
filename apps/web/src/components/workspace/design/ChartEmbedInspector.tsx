"use client";

import { ExternalLink } from "lucide-react";
import type { ReactNode } from "react";

import type { DesignAssetEmbedBlock } from "@/lib/design-document";
import { ACCENT_CHART_PALETTE } from "@/lib/design-style";
import {
  PLATFORM_DEFAULTS,
  categoricalColors,
} from "@/lib/color-system";
import { PalettePicker } from "@/components/ui/PalettePicker";
import {
  DesignInspectorShell,
  type DesignInspectorMode,
} from "@/components/workspace/design/DesignInspectorShell";

type Props = {
  block: DesignAssetEmbedBlock;
  onChange: (patch: Partial<DesignAssetEmbedBlock>) => void;
  onClose: () => void;
  onToast: (msg: string) => void;
  mode: DesignInspectorMode;
  onModeChange: (mode: DesignInspectorMode) => void;
  additionalControls?: ReactNode;
  layout?: "overlay" | "push";
  allowFloating?: boolean;
};

const CHART_TYPES: NonNullable<DesignAssetEmbedBlock["chartType"]>[] = [
  "bar",
  "line",
  "pie",
  "scatter",
  "area",
  "histogram",
];

export function ChartEmbedInspector({
  block,
  onChange,
  onClose,
  onToast,
  mode,
  onModeChange,
  additionalControls,
  layout = "overlay",
  allowFloating = true,
}: Props) {
  const colors = block.seriesColors?.length
    ? block.seriesColors
    : ACCENT_CHART_PALETTE;

  function setColor(i: number, color: string) {
    const next = [...colors];
    next[i] = color;
    onChange({ seriesColors: next });
  }

  return (
    <DesignInspectorShell
      title="Chart Options"
      mode={mode}
      onModeChange={onModeChange}
      onClose={onClose}
      layout={layout}
      allowFloating={allowFloating}
    >
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <span className="text-[10.5px] text-zinc-500">
            Show Chart Title
          </span>
          <input
            type="checkbox"
            className="accent-check"
            checked={block.showChartTitle ?? true}
            onChange={(e) => onChange({ showChartTitle: e.target.checked })}
          />
        </div>
        {block.showChartTitle !== false ? (
          <label className="block">
            <span className="mb-1 block text-[10.5px] text-zinc-500">
              Chart Title
            </span>
            <input
              value={block.chartTitle ?? ""}
              placeholder="Centered title (defaults to source name)"
              onChange={(e) => onChange({ chartTitle: e.target.value })}
              className="w-full rounded border-0 bg-zinc-100/80 px-1.5 py-1 text-[10.5px] outline-none"
            />
          </label>
        ) : null}

        <div className="flex items-center justify-between">
          <span className="text-[10.5px] text-zinc-500">Chart Type</span>
          <select
            value={block.chartType || "bar"}
            onChange={(e) =>
              onChange({
                chartType: e.target.value as DesignAssetEmbedBlock["chartType"],
              })
            }
            className="w-32 rounded border-0 bg-zinc-100/80 px-1.5 py-1 text-[10.5px] outline-none"
          >
            {CHART_TYPES.map((t) => (
              <option key={t} value={t}>
                {t.charAt(0).toUpperCase() + t.slice(1)}
              </option>
            ))}
          </select>
        </div>

        <div>
          <p className="mb-1 text-[10.5px] text-zinc-500">Palette</p>
          <PalettePicker
            kind="categorical"
            value={PLATFORM_DEFAULTS.categorical}
            featuredLimit={3}
            resolveColors={(p) =>
              categoricalColors(p.id, Math.max(colors.length, 8))
            }
            onChange={(_id, next) => onChange({ seriesColors: next })}
          />
          <p className="mt-2 mb-1 text-[10.5px] text-zinc-500">Series Colors</p>
          <div className="flex flex-wrap gap-1">
            {colors.map((c, i) => (
              <input
                key={i}
                type="color"
                value={c}
                onChange={(e) => setColor(i, e.target.value)}
                className="size-5 cursor-pointer rounded border border-zinc-200"
                title={`Series ${i + 1}`}
              />
            ))}
          </div>
        </div>

        <div className="flex items-center justify-between">
          <span className="text-[10.5px] text-zinc-500">Value Labels</span>
          <input
            type="checkbox"
            className="accent-check"
            checked={block.showValueLabels ?? true}
            onChange={(e) => onChange({ showValueLabels: e.target.checked })}
            title="Bar / line value labels (Design defaults on)"
          />
        </div>
        <div className="flex items-center justify-between">
          <span className="text-[10.5px] text-zinc-500">Axis Titles</span>
          <input
            type="checkbox"
            className="accent-check"
            checked={block.showAxisTitles ?? true}
            onChange={(e) => onChange({ showAxisTitles: e.target.checked })}
          />
        </div>
        {block.showAxisTitles !== false ? (
          <div className="grid grid-cols-2 gap-2">
            <label className="block">
              <span className="mb-1 block text-[10.5px] text-zinc-500">
                X-Axis Label
              </span>
              <input
                value={block.xAxisTitle ?? ""}
                placeholder="Use source"
                onChange={(e) => onChange({ xAxisTitle: e.target.value })}
                className="w-full rounded border-0 bg-zinc-100/80 px-1.5 py-1 text-[10.5px] outline-none"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-[10.5px] text-zinc-500">
                Y-Axis Label
              </span>
              <input
                value={block.yAxisTitle ?? ""}
                placeholder="Use source"
                onChange={(e) => onChange({ yAxisTitle: e.target.value })}
                className="w-full rounded border-0 bg-zinc-100/80 px-1.5 py-1 text-[10.5px] outline-none"
              />
            </label>
          </div>
        ) : null}
        <div className="flex items-center justify-between">
          <span className="text-[10.5px] text-zinc-500">Legend</span>
          <input
            type="checkbox"
            className="accent-check"
            checked={block.showLegend ?? true}
            onChange={(e) => onChange({ showLegend: e.target.checked })}
          />
        </div>

        <button
          type="button"
          className="flex w-full cursor-pointer items-center justify-center gap-1 rounded border border-zinc-200 py-1.5 text-[10.5px] font-medium text-zinc-600 hover:bg-zinc-50"
          onClick={() => onToast("Opens The Source Chart On Its Map Board")}
        >
          <ExternalLink className="size-3" strokeWidth={1.75} />
          Edit On Board
        </button>
        {additionalControls}
      </div>
    </DesignInspectorShell>
  );
}
