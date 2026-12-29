/**
 * Bake chart SVG and table HTML into the Storymap publication so the vanilla
 * zip viewer can paint them without React.
 */

import { buildChartFromRows, rowsFromGeoJson } from "@/lib/chart-data";
import { chartToSvgString } from "@/lib/chart-svg";
import type { DesignAssetEmbedBlock } from "@/lib/design-document";
import { resolveDesignChartRender } from "@/lib/design-embed-chart";
import type {
  StorymapBlock,
  StorymapDocument,
  StorymapPublishedBoard,
} from "@/lib/storymap-document";
import type { ChartBlock, TableBlock } from "@/lib/workspace-board";
import { tableToHtmlString } from "@/lib/static-site-export/table-html";

export type StorymapExportViz = {
  kind: "chart" | "table";
  html: string;
  title?: string;
  showTitle?: boolean;
};

const CHART_W = 624;
const CHART_H = 284;

function asChart(asset: unknown): ChartBlock | null {
  if (!asset || typeof asset !== "object") return null;
  const a = asset as { type?: string; chartType?: unknown };
  if (a.type === "chart" || a.chartType != null) return asset as ChartBlock;
  return null;
}

function asTable(asset: unknown): TableBlock | null {
  if (!asset || typeof asset !== "object") return null;
  const a = asset as { type?: string };
  if (a.type === "table") return asset as TableBlock;
  return null;
}

function assetById(
  board: StorymapPublishedBoard,
  id: string | null | undefined,
): unknown {
  if (!id) return null;
  return board.assets.find((a) => a.id === id) || null;
}

function overlayStyleForLayer(
  board: StorymapPublishedBoard,
  layerId: string | undefined,
) {
  if (!layerId) return null;
  return (
    board.overlays.find((ov) => ov.projectLayerId === layerId && ov.style)
      ?.style || null
  );
}

function chartRows(
  board: StorymapPublishedBoard,
  chart: ChartBlock,
  sourceId: string,
): Record<string, unknown>[] {
  const preview = board.previewAssetRows?.[sourceId];
  if (preview?.length) return preview;
  if (chart.snapshotRows?.length) return chart.snapshotRows;
  const gj = board.geojsonByLayer?.[chart.projectLayerId];
  if (gj?.features?.length) return rowsFromGeoJson(gj);
  return [];
}

function tableRows(
  board: StorymapPublishedBoard,
  table: TableBlock,
  sourceId: string,
): Record<string, unknown>[] {
  const preview = board.previewAssetRows?.[sourceId];
  if (preview?.length) return preview;
  if (table.snapshotRows?.length) return table.snapshotRows;
  const gj = board.geojsonByLayer?.[table.projectLayerId];
  if (gj?.features?.length) return rowsFromGeoJson(gj);
  return [];
}

function bakeChart(
  chart: ChartBlock,
  embed: DesignAssetEmbedBlock | null,
  board: StorymapPublishedBoard,
  sourceId: string,
): StorymapExportViz {
  const rows = chartRows(board, chart, sourceId);
  const { chartType, config, style } = resolveDesignChartRender(chart, embed, {
    layerStyle: overlayStyleForLayer(board, chart.projectLayerId),
    previewRows: rows,
  });
  const built = buildChartFromRows(rows, chartType, config, style);
  const svg = chartToSvgString({
    chart: built,
    style,
    width: CHART_W,
    height: CHART_H,
  });
  const showTitle = embed ? embed.showTitle !== false : true;
  const title =
    embed?.title ||
    (chart.chartConfig?.meta?.kind === "correlation"
      ? chart.chartConfig.meta.headline || chart.title
      : chart.title) ||
    "Chart";
  return { kind: "chart", html: svg, title, showTitle };
}

function bakeTable(
  table: TableBlock,
  embed: DesignAssetEmbedBlock | null,
  board: StorymapPublishedBoard,
  sourceId: string,
): StorymapExportViz {
  const rows = tableRows(board, table, sourceId);
  const html = tableToHtmlString({
    rows,
    embed,
    columnFields: table.visibleFields,
    layout: table.layout === "property" ? "property" : "grid",
    propertyOrientation: table.propertyOrientation,
  });
  const showTitle = embed?.showTitle !== false;
  return {
    kind: "table",
    html,
    title: embed?.title || table.title || "Table",
    showTitle,
  };
}

function embedForBlock(block: StorymapBlock): DesignAssetEmbedBlock | null {
  if (block.designEmbed?.type === "asset-embed") {
    return block.designEmbed;
  }
  return null;
}

function bakeBlock(
  block: StorymapBlock,
  board: StorymapPublishedBoard,
): StorymapExportViz | null {
  const design = embedForBlock(block);
  if (design?.kind === "chart" || block.kind === "chart") {
    const sourceId =
      design?.sourceBlockId ||
      (block.embedRef?.kind === "chart" ? block.embedRef.blockId : "") ||
      "";
    const chart = asChart(assetById(board, sourceId));
    if (!chart) return null;
    return bakeChart(chart, design?.kind === "chart" ? design : null, board, sourceId);
  }
  if (design?.kind === "table" || block.kind === "table") {
    const sourceId =
      design?.sourceBlockId ||
      (block.embedRef?.kind === "table" ? block.embedRef.blockId : "") ||
      "";
    const table = asTable(assetById(board, sourceId));
    if (!table) return null;
    return bakeTable(table, design?.kind === "table" ? design : null, board, sourceId);
  }
  return null;
}

export function bakeStorymapViz(
  doc: StorymapDocument,
  board: StorymapPublishedBoard,
): Record<string, StorymapExportViz> {
  const out: Record<string, StorymapExportViz> = {};
  for (const block of doc.blocks) {
    const baked = bakeBlock(block, board);
    if (baked) out[block.id] = baked;
  }
  return out;
}
