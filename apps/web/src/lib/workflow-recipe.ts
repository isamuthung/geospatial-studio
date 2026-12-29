/**
 * Workflow recipe snapshot — deterministic blueprint captured at Create Workflow.
 * The template study area is the authoring surface; every Sheet row replays this recipe.
 */

import type { DesignBlock, DesignDocument } from "@/lib/design-document";
import { activeDesignBlocks } from "@/lib/design-document";
import type { DesignMapCamera } from "@/lib/design-map-camera";
import type { LayerCondition } from "@/lib/layer-filter";
import type { LayerStyleSpec } from "@/lib/symbology-schema";
import type {
  ChartBlock,
  LayerBlock,
  MapBlock,
  MapUiState,
  PlaceholderBlock,
  TableBlock,
  TableRowSelectionCriteria,
  WorkspaceSnapshot,
  WorkspaceTab,
} from "@/lib/workspace-board";
import { snapshotMapTabConditions } from "@/lib/workflow";
import { normalizeDesignLegendsForMaps } from "@/lib/design-legend-layout";

export type WorkflowAssetDataSource = {
  projectLayerId: string;
  categoryField?: string;
  valueField?: string;
  field?: string;
  chartType?: string;
  chartConfig?: ChartBlock["chartConfig"];
  tableColumnsCap?: number;
  /** Table rematerialization rule (from board TableBlock). */
  selectionCriteria?: TableRowSelectionCriteria;
  visibleFields?: string[];
};

/** Design embed → board asset lineage (what makes each chart/table special). */
export type WorkflowAssetBinding = {
  designBlockId: string;
  sourceBlockId: string;
  kind: "chart" | "table" | "correlation" | "snapshot" | "variable" | "stats";
  dataSource?: WorkflowAssetDataSource;
};

export type WorkflowMapEmbedBinding = {
  designBlockId: string;
  mapBlockId: string;
};

export type WorkflowRecipeSnapshot = {
  version: 1;
  capturedAt: string;
  designTabId: string;
  mapTabId: string;
  /** Frozen Design template (variable spans preserved). */
  designTemplate: DesignDocument;
  /** Spatial board recipe from the template map tab. */
  mapTab: {
    mapBlocks: MapBlock[];
    layerBlocks: LayerBlock[];
    otherBlocks: PlaceholderBlock[];
  };
  /** Map UI deltas replayed per row. */
  mapUi: Pick<
    MapUiState,
    | "layerStyles"
    | "stackOrder"
    | "blockOpacity"
    | "blockVisibility"
    | "showMapLabels"
    | "hideOutsideStudyArea"
    | "highlightedFeatureIndicesByLayer"
  >;
  symbologyByLayerKey: Record<string, LayerStyleSpec>;
  conditionsByBlockId: Record<string, LayerCondition>;
  conditionTargetsByBlockId: Record<string, string>;
  assetBindings: WorkflowAssetBinding[];
  mapEmbedBindings: WorkflowMapEmbedBinding[];
  /** All design + board block ids referenced by the recipe. */
  blockRefs: string[];
  /** Template row study area key — preserves map camera + layout for this row. */
  templateStudyAreaKey?: string | null;
  /** Frozen map-embed cameras from the template (Q-adjusted). */
  mapEmbedCamerasByBlockId?: Record<string, DesignMapCamera>;
};

function chartDataSource(block: ChartBlock): WorkflowAssetDataSource {
  return {
    projectLayerId: block.projectLayerId,
    categoryField: block.categoryField || block.field,
    valueField: block.valueField,
    field: block.field,
    chartType: block.chartType,
    chartConfig: block.chartConfig,
  };
}

function tableDataSource(block: TableBlock): WorkflowAssetDataSource {
  return {
    projectLayerId: block.projectLayerId,
    ...(block.selectionCriteria
      ? { selectionCriteria: block.selectionCriteria }
      : {}),
    ...(block.visibleFields?.length
      ? { visibleFields: block.visibleFields }
      : {}),
  };
}

function collectDesignBindings(
  doc: DesignDocument,
  otherBlocks: PlaceholderBlock[],
): {
  assetBindings: WorkflowAssetBinding[];
  mapEmbedBindings: WorkflowMapEmbedBinding[];
  blockRefs: string[];
} {
  const byId = new Map(otherBlocks.map((b) => [b.id, b]));
  const assetBindings: WorkflowAssetBinding[] = [];
  const mapEmbedBindings: WorkflowMapEmbedBinding[] = [];
  const blockRefs: string[] = [];

  for (const block of activeDesignBlocks(doc)) {
    blockRefs.push(block.id);
    if (block.type === "map-embed") {
      mapEmbedBindings.push({
        designBlockId: block.id,
        mapBlockId: block.mapBlockId,
      });
      blockRefs.push(block.mapBlockId);
    }
    if (block.type === "asset-embed") {
      const src = byId.get(block.sourceBlockId);
      let dataSource: WorkflowAssetDataSource | undefined;
      if (src?.type === "chart") {
        dataSource = chartDataSource(src as ChartBlock);
      } else if (src?.type === "table") {
        dataSource = tableDataSource(src as TableBlock);
      }
      assetBindings.push({
        designBlockId: block.id,
        sourceBlockId: block.sourceBlockId,
        kind: block.kind,
        dataSource,
      });
      blockRefs.push(block.sourceBlockId);
    }
    if (block.type === "chart-embed") {
      assetBindings.push({
        designBlockId: block.id,
        sourceBlockId: block.chartBlockId,
        kind: "chart",
        dataSource: chartDataSource(
          (byId.get(block.chartBlockId) as ChartBlock) || {
            id: block.chartBlockId,
            type: "chart",
            title: "",
            projectLayerId: "",
            chartType: "bar",
            x: 0,
            y: 0,
            w: 0,
            h: 0,
          },
        ),
      });
      blockRefs.push(block.chartBlockId);
    }
    if (block.type === "table-embed") {
      assetBindings.push({
        designBlockId: block.id,
        sourceBlockId: block.tableBlockId,
        kind: "table",
        dataSource: tableDataSource(
          (byId.get(block.tableBlockId) as TableBlock) || {
            id: block.tableBlockId,
            type: "table",
            title: "",
            projectLayerId: "",
            x: 0,
            y: 0,
            w: 0,
            h: 0,
          },
        ),
      });
      blockRefs.push(block.tableBlockId);
    }
    if (block.type === "map-chrome") {
      blockRefs.push(block.mapBlockId);
    }
  }

  return {
    assetBindings,
    mapEmbedBindings,
    blockRefs: [...new Set(blockRefs)],
  };
}

/** Capture full workspace recipe from the template Design + Map tabs. */
export function snapshotWorkflowRecipe(opts: {
  snapshot: WorkspaceSnapshot;
  designTabId: string;
  mapTabId?: string | null;
  templateStudyAreaKey?: string | null;
}): WorkflowRecipeSnapshot | null {
  const designTab = opts.snapshot.tabs.find((t) => t.id === opts.designTabId);
  if (!designTab?.design) return null;

  const mapTab: WorkspaceTab | null =
    opts.snapshot.tabs.find((t) => t.id === opts.mapTabId) ||
    opts.snapshot.tabs.find((t) => t.type === "map") ||
    null;
  if (!mapTab) return null;

  const mapUi = opts.snapshot.mapUi || {
    layerStyles: {},
    highlightedFeatureIndicesByLayer: {},
  };
  const { conditionsByBlockId, conditionTargetsByBlockId } =
    snapshotMapTabConditions(mapTab.layerBlocks || []);

  const { assetBindings, mapEmbedBindings, blockRefs } = collectDesignBindings(
    designTab.design,
    mapTab.otherBlocks || [],
  );

  const mapEmbedCamerasByBlockId: Record<string, DesignMapCamera> = {};
  for (const block of activeDesignBlocks(designTab.design)) {
    if (block.type === "map-embed" && block.camera) {
      mapEmbedCamerasByBlockId[block.id] = {
        center: [block.camera.center[0], block.camera.center[1]],
        zoom: block.camera.zoom,
      };
    }
  }

  /** Merge styles without last-map-wins clobbering earlier map cards. */
  const symbologyByLayerKey: Record<string, LayerStyleSpec> = {
    ...(mapUi.layerStyles || {}),
  };
  for (const mb of mapTab.mapBlocks || []) {
    for (const [k, v] of Object.entries(mb.layerStyles || {})) {
      if (!symbologyByLayerKey[k]) symbologyByLayerKey[k] = v;
    }
  }

  return {
    version: 1,
    capturedAt: new Date().toISOString(),
    designTabId: designTab.id,
    mapTabId: mapTab.id,
    designTemplate: normalizeDesignLegendsForMaps(
      structuredClone(designTab.design),
      mapTab.mapBlocks || [],
    ),
    mapTab: {
      mapBlocks: structuredClone(mapTab.mapBlocks || []),
      layerBlocks: structuredClone(mapTab.layerBlocks || []),
      otherBlocks: structuredClone(mapTab.otherBlocks || []),
    },
    mapUi: {
      layerStyles: { ...symbologyByLayerKey },
      stackOrder: [...(mapUi.stackOrder || [])],
      blockOpacity: { ...(mapUi.blockOpacity || {}) },
      blockVisibility: { ...(mapUi.blockVisibility || {}) },
      showMapLabels: mapUi.showMapLabels !== false,
      hideOutsideStudyArea: Boolean(mapUi.hideOutsideStudyArea),
      highlightedFeatureIndicesByLayer: {
        ...(mapUi.highlightedFeatureIndicesByLayer || {}),
      },
    },
    symbologyByLayerKey,
    conditionsByBlockId,
    conditionTargetsByBlockId,
    assetBindings,
    mapEmbedBindings,
    blockRefs,
    templateStudyAreaKey: opts.templateStudyAreaKey ?? null,
    mapEmbedCamerasByBlockId,
  };
}
