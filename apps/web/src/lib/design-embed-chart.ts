/** Merge Design asset-embed overrides onto board ChartBlock rendering. */

import type { DesignAssetEmbedBlock } from "@/lib/design-document";
import {
  correlationChartTitle,
  defaultChartConfig,
  getStyleDefaults,
  normalizeChartType,
  type ChartConfig,
  type ChartStyle,
  type ChartType,
  type CorrelationAssetMeta,
} from "@/lib/chart-model";
import { pearsonCorrelationFromRows } from "@/lib/correlation";
import type { LayerStyleSpec } from "@/lib/symbology-schema";
import type { ChartBlock } from "@/lib/workspace-board";
import { bivariatePresetById } from "@/lib/bivariate";

/** Prefer live map bivariate colors when the source layer is in bivariate mode. */
export function withLiveCorrelationColors(
  config: ChartConfig,
  layerStyle?: LayerStyleSpec | null,
): ChartConfig {
  const meta = config.meta;
  if (meta?.kind !== "correlation") return config;

  const mode = layerStyle?.renderMode || layerStyle?.mode;
  const g = layerStyle?.graduated;
  if (mode !== "bivariate" || !g) return config;

  const classesX = Math.min(
    5,
    Math.max(2, g.bivariateClassesX || meta.bivariateClassesX || 3),
  );
  const classesY = Math.min(
    5,
    Math.max(2, g.bivariateClassesY || meta.bivariateClassesY || 3),
  );
  const preset = bivariatePresetById(g.paletteId || "bivariate-cyan-purple");
  const colors =
    g.bivariateColors?.length === classesX * classesY
      ? g.bivariateColors
      : preset.colorsFor(classesX, classesY);

  const nextMeta: CorrelationAssetMeta = {
    ...meta,
    bivariateColors: colors,
    bivariateClassesX: classesX,
    bivariateClassesY: classesY,
  };
  return { ...config, meta: nextMeta };
}

/**
 * Recompute Pearson r / headline from the rows currently feeding the scatter
 * (e.g. clipped county tracts during a Workflow preview).
 */
export function withLiveCorrelationStats(
  config: ChartConfig,
  rows: Record<string, unknown>[] | null | undefined,
): ChartConfig {
  const meta = config.meta;
  if (meta?.kind !== "correlation") return config;
  if (!meta.fieldX || !meta.fieldY) return config;

  const result = pearsonCorrelationFromRows(rows, meta.fieldX, meta.fieldY);
  const nextMeta: CorrelationAssetMeta = {
    ...meta,
    r: result.r,
    n: result.n,
    strength: result.strength,
    direction: result.direction,
    headline: result.headline,
  };
  return { ...config, meta: nextMeta };
}

export function resolveDesignChartRender(
  board: ChartBlock | null | undefined,
  embed?: DesignAssetEmbedBlock | null,
  opts?: {
    layerStyle?: LayerStyleSpec | null;
    /** When set, correlation titles/stats refresh from these rows. */
    previewRows?: Record<string, unknown>[] | null;
  },
): {
  chartType: ChartType;
  config: ChartConfig;
  style: ChartStyle;
} {
  const boardType = normalizeChartType(
    board?.chartConfig?.chartType || board?.chartType || "bar",
  );
  const isCorrelation = board?.chartConfig?.meta?.kind === "correlation";
  // Correlation assets are always scatter. Prefer board type over stale embed
  // defaults (createAssetEmbedBlock used to force "bar").
  const chartType: ChartType = isCorrelation
    ? "scatter"
    : normalizeChartType(embed?.chartType || boardType);

  const baseConfig =
    board?.chartConfig ||
    defaultChartConfig(chartType, {
      xField: board?.categoryField || board?.field || "",
      valueField: board?.valueField,
    });
  let config = withLiveCorrelationColors(baseConfig, opts?.layerStyle);
  if (opts?.previewRows != null) {
    config = withLiveCorrelationStats(config, opts.previewRows);
  }

  const isLiveCorrelation = config.meta?.kind === "correlation";
  // Correlation titles are stats, not authoring — never freeze a saved
  // embed.chartTitle / board.style.title over live Pearson results.
  const correlationTitle = isLiveCorrelation
    ? correlationChartTitle(config.meta!)
    : null;

  const style: ChartStyle = {
    ...getStyleDefaults(),
    ...(board?.style || {}),
    legendVisible:
      embed?.showLegend ?? board?.style?.legendVisible ?? true,
    showValueLabels:
      embed?.showValueLabels ?? board?.style?.showValueLabels ?? true,
    xAxisTitle:
      embed?.showAxisTitles === false
        ? ""
        : embed?.xAxisTitle?.trim() || board?.style?.xAxisTitle,
    yAxisTitle:
      embed?.showAxisTitles === false
        ? ""
        : embed?.yAxisTitle?.trim() || board?.style?.yAxisTitle,
    title:
      embed?.showChartTitle === false
        ? ""
        : correlationTitle ||
          embed?.chartTitle?.trim() ||
          board?.style?.title?.trim() ||
          stripBoardChartTitle(board?.title),
    // Correlation points use bivariateColors from meta — don't override with
    // the embed's categorical seriesColors palette.
    palette:
      isCorrelation
        ? board?.style?.palette
        : embed?.seriesColors?.length
          ? embed.seriesColors
          : board?.style?.palette,
  };

  return { chartType, config, style };
}

/** "Chart · Power Plants…" → "Power Plants…" for centered Design titles. */
export function stripBoardChartTitle(title?: string | null): string {
  if (!title) return "";
  return title.replace(/^Chart\s*·\s*/i, "").trim();
}
