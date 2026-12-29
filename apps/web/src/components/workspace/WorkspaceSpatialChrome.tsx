"use client";

/**
 * Side chrome for spatial panes — kept separate so WorkspaceShell stays thinner.
 * Parent owns snapshot panes/mapUi state and passes handlers.
 * Docked-tab / attribute tab placements are rendered by the shell in the main panel.
 */

import { SheetInspectSpreadsheet } from "@/components/workspace/sheets/SheetInspectSpreadsheet";
import { BufferPane, BUFFER_TOOL_ID } from "@/components/workspace/toolbox/buffer";
import { CountPane, COUNT_TOOL_ID } from "@/components/workspace/toolbox/count";
import {
  RasterSummaryPane,
  RASTER_SUMMARY_TOOL_ID,
} from "@/components/workspace/toolbox/raster-summary";
import {
  DissolvePane,
  DISSOLVE_TOOL_ID,
} from "@/components/workspace/toolbox/dissolve";
import {
  CalculatePane,
  CALCULATE_TOOL_ID,
} from "@/components/workspace/toolbox/calculate";
import { ToolboxLibraryPane } from "@/components/workspace/toolbox/ToolboxLibraryPane";
import {
  OverlapPane,
  OVERLAP_ANALYSIS_TOOL_ID,
} from "@/components/workspace/toolbox/overlap";
import { ClipPane, CLIP_TOOL_ID } from "@/components/workspace/toolbox/clip";
import type { AnalysisRunPayload } from "@/lib/analysis-run";
import type { ToolboxToolPaneProps } from "@/components/workspace/toolbox/ToolboxRunnerPane";
import { isSheetToolboxJob } from "@/lib/toolbox/catalog";
import type { SheetGeometryMeasure } from "@/lib/toolbox/measure";
import {
  SymbologyPanel,
  type CorrelationActionPayload,
} from "@/components/map/SymbologyPanel";
import { FeatureInspectPopup } from "@/components/map/FeatureInspectPopup";
import type { CardTemplate } from "@/lib/feature-card-template";
import type { CSSProperties } from "react";
import type { Geometry, FeatureCollection as GeoJsonFC } from "geojson";
import type { LayerCondition, FeatureCollection } from "@/lib/layer-filter";
import type { ProjectLayer } from "@/lib/projects";
import {
  projectLayerIsSheetsAiDerived,
  type SheetSession,
} from "@/lib/sheet-document";
import type { LayerStyleSpec } from "@/lib/symbology-schema";
import {
  defaultLayerStyle,
  defaultSimpleForGeometry,
  styleGeometryFromLayerKind,
} from "@/lib/symbology-schema";
import type {
  AttributeTableState,
  FloatingPaneGeometry,
  PaneState,
  WorkspaceSnapshot,
} from "@/lib/workspace-board";

type LayerOpt = {
  id: string;
  title: string;
  geometryKind?: string | null;
  fields?: string[];
  coverageKind?: string | null;
};

type Props = {
  projectId: string;
  panes: NonNullable<WorkspaceSnapshot["panes"]>;
  attributeTables: AttributeTableState[];
  mapUiStyles: Record<string, LayerStyleSpec>;
  actingSymbologyLayerId: string | null;
  symbologyFields: string[];
  /** Catalog aliases for the acting symbology layer. */
  symbologyFieldAliases?: Record<string, string> | null;
  /** Prefer aliases in field pickers / tables. Default true. */
  useFieldAlias?: boolean;
  cardTemplate?: CardTemplate | null;
  cardTemplateSaving?: boolean;
  onCardTemplateChange?: (template: CardTemplate | null) => void;
  /** Aliases keyed by project layer id — for attribute tables. */
  fieldAliasesByLayer?: Record<string, Record<string, string>>;
  spatialLayers: LayerOpt[];
  geojsonByLayer: Record<string, FeatureCollection | undefined>;
  featureInspect: {
    open: boolean;
    properties: Record<string, unknown> | null;
    layerTitle?: string;
    displayField?: string | null;
    fieldAliases?: Record<string, string> | null;
    cardTemplate?: CardTemplate | null;
  };
  toast?: string | null;
  /**
   * Floating map chrome (Quick Analysis siblings: symbology,
   * attribute tables, feature inspect). Off when the Map tab is not the
   * active surface so panes do not linger over Storymap / Dataset AI / Research AI.
   */
  floatingEnabled?: boolean;
  /**
   * Toolbox stays on the Map tab and on a Sheets tab. Other floating chrome
   * still follows `floatingEnabled`.
   */
  toolsEnabled?: boolean;
  /** When set, render only this docked pane full-bleed (shell main panel). */
  dockedFocus?: "symbology" | "spatial-tools" | "attribute-table" | null;
  dockedAttributeTableId?: string | null;
  onPanesChange: (
    panes:
      | NonNullable<WorkspaceSnapshot["panes"]>
      | ((
          prev: NonNullable<WorkspaceSnapshot["panes"]>,
        ) => NonNullable<WorkspaceSnapshot["panes"]>),
  ) => void;
  onAttributeTablesChange: (tables: AttributeTableState[]) => void;
  onStyleChange: (layerId: string, style: LayerStyleSpec) => void;
  onRowSelect: (layerId: string, indices: number[]) => void;
  onDerive: (
    layerId: string,
    title: string,
    condition: LayerCondition,
    opts?: { includeFields?: string[] },
  ) => void;
  onDeriveLayer?: (sourceLayerId: string, sourceTitle: string) => void;
  onMoveToMap?: (projectLayerId: string, title: string) => void;
  onQuickSummary?: (projectLayerId: string, title: string) => void;
  onSpatialResult: (msg: string) => void;
  onMeasure?: (
    layerId: string,
    spec: SheetGeometryMeasure,
    format: import("@/lib/toolbox/measure").MeasureNumberFormat,
  ) => void;
  /** A Toolbox row that configures a sheet job. */
  onSheetJob?: (jobId: string) => void;
  onAnalysisRecord?: (run: AnalysisRunPayload) => void;
  /** Opens the analysis block as soon as Run is clicked. */
  onAnalysisStart?: (input: {
    tool: string;
    titleA: string;
    titleB: string;
  }) => void;
  onAnalysisFailed?: (message: string) => void;
  onSpatialLayerCreated: (layer: {
    id: string;
    title: string;
    featureCount?: number;
  }) => void;
  onSpatialLayersCreated?: (
    layers: {
      id: string;
      title: string;
      featureCount?: number;
      role?: string;
      status?: string;
      display_title?: string;
      catalog_layer_id?: string;
      catalog_source_id?: string | null;
      layer_key?: string | null;
      sort_order?: number;
      dimension?: string;
    }[],
    opts?: { openOnNewMap?: boolean },
  ) => void;
  onMatchAnalysisComplete?: (payload: {
    layers: {
      id: string;
      title: string;
      featureCount?: number;
      role?: string;
      status?: string;
      display_title?: string;
      catalog_layer_id?: string;
      catalog_source_id?: string | null;
      layer_key?: string | null;
      sort_order?: number;
      dimension?: string;
    }[];
    statistics?: Record<string, number | string>;
    lineage?: Record<string, unknown>;
    openOnNewMap: boolean;
  }) => void;
  onSpatialSelection?: (layerId: string, featureIds?: string[]) => void;
  onSpatialOpenTable?: (layerId: string, title: string) => void;
  onSpatialFigure?: (
    stats: Record<string, number | string>,
    title: string,
  ) => void;
  onFeatureInspectClose: () => void;
  featureInspectStyle?: CSSProperties;
  onViewAllAttributes?: () => void;
  onAddTableFromFeature?: () => void;
  /** Docked attribute table ↔ map detail pane. */
  onAttributeActiveRowDetail?: (
    tableId: string,
    layerId: string,
    layerTitle: string,
    detail: {
      index: number;
      properties: Record<string, unknown>;
      featureId: string | null;
    } | null,
  ) => void;
  attributeTableZoomMode?: (
    table: import("@/lib/workspace-board").AttributeTableState,
  ) => import("@/lib/map-table-focus").TableMapZoomMode;
  onAttributeTableZoomModeChange?: (
    tableId: string,
    mode: import("@/lib/map-table-focus").TableMapZoomMode,
  ) => void;
  attributeTableNavRef?: import("react").Ref<
    import("@/components/workspace/AttributeTablePanel").AttributeTablePanelHandle | null
  >;
  onAttributeTableNavStateChange?: (state: {
    canSelectPrev: boolean;
    canSelectNext: boolean;
  }) => void;
  onChartFromTable?: (
    layerId: string,
    field: string,
    title: string,
    chartType?: import("@/lib/chart-model").ChartType,
    valueField?: string,
    opts?: { excludeValues?: number[]; excludeBlank?: boolean },
  ) => void;
  onSaveFigureFromTable?: (
    layerId: string,
    title: string,
    opts: {
      field: string;
      measure: string;
      scope: "all" | "selected";
      excludeValues?: number[];
      excludeBlank?: boolean;
    },
  ) => void;
  onExtractFromTable?: (layerId: string, title: string, indices: number[]) => void;
  onAddTableAsset?: (layerId: string, title: string) => void;
  onMoveRowsToWorkspace?: (
    layerId: string,
    title: string,
    opts: {
      indices: number[];
      visibleFields: string[];
      rows: Record<string, unknown>[];
      selectionCriteria: import("@/lib/workspace-board").TableRowSelectionCriteria;
    },
  ) => void;
  onQuickAnalysis?: (layerId: string, title: string) => void;
  onToast?: (msg: string) => void;
  projectLayers?: ProjectLayer[];
  workspaceLayerIds?: string[];
  mapLayerIds?: string[];
  onForkInspectToDatasetAi?: (
    session: SheetSession,
    pending?: { rowId: string; fieldId: string; seed?: string },
    tableId?: string,
  ) => void;
  onInspectEditValuesMapState?: (
    state: {
      data: import("geojson").FeatureCollection;
      focusedRowId: string | null;
      title: string;
    } | null,
  ) => void;
  inspectMapFeaturePick?: {
    token: number;
    projectLayerId: string;
    featureId: string | null;
    properties: Record<string, unknown>;
    lngLat: [number, number];
  } | null;
  onInspectMapFeaturePickConsumed?: () => void;
  onInspectFocusRowOnMap?: (
    coords: { lng: number; lat: number; rowId: string },
    opts?: {
      zoom?: boolean;
      bounds?: [number, number, number, number];
    },
  ) => void;
  onDockSymbology?: () => void;
  onDockSpatialTools?: () => void;
  /** Prefer over patchPane close — clears docked leftover tabs too. */
  onCloseSpatialTools?: () => void;
  onDockAttributeTable?: (tableId: string) => void;
  onLinkedMapRename?: (mapBlockId: string, title: string) => void;
  onLinkedLayerRename?: (layerId: string, title: string) => void;
  onSaveAsLayer?: (payload: {
    title: string;
    featureCollection: GeoJsonFC<Geometry | null>;
    lineage: Record<string, unknown>;
    placeOnMap?: boolean;
    revealOnBoard?: boolean;
    existingLayerId?: string;
  }) => Promise<{ layerId: string } | null>;
  onSendCorrelationToDesign?: (payload: CorrelationActionPayload) => void;
};

export function WorkspaceSpatialChrome(props: Props) {
  const {
    projectId,
    panes,
    attributeTables,
    mapUiStyles,
    actingSymbologyLayerId,
    symbologyFields,
    symbologyFieldAliases = null,
    useFieldAlias = true,
    cardTemplate = null,
    cardTemplateSaving = false,
    onCardTemplateChange,
    fieldAliasesByLayer = {},
    spatialLayers,
    geojsonByLayer,
    featureInspect,
    toast: _toast,
    floatingEnabled = true,
    toolsEnabled,
    dockedFocus = null,
    dockedAttributeTableId = null,
    onPanesChange,
    onAttributeTablesChange,
    onStyleChange,
    onRowSelect,
    onDerive,
    onDeriveLayer,
    onMoveToMap,
    onQuickSummary,
    onSpatialResult,
    onMeasure,
    onSheetJob,
    onAnalysisRecord,
    onAnalysisStart,
    onAnalysisFailed,
    onSpatialLayerCreated,
    onSpatialLayersCreated,
    onFeatureInspectClose,
    featureInspectStyle,
    onViewAllAttributes,
    onAddTableFromFeature,
    onAttributeActiveRowDetail,
    attributeTableZoomMode,
    onAttributeTableZoomModeChange,
    attributeTableNavRef,
    onAttributeTableNavStateChange,
    onChartFromTable,
    onSaveFigureFromTable,
    onExtractFromTable,
    onAddTableAsset,
    onMoveRowsToWorkspace,
    onQuickAnalysis,
    onToast,
    projectLayers = [],
    workspaceLayerIds,
    mapLayerIds,
    onForkInspectToDatasetAi,
    onLinkedLayerRename,
    onSaveAsLayer,
    onInspectEditValuesMapState,
    inspectMapFeaturePick = null,
    onInspectMapFeaturePickConsumed,
    onInspectFocusRowOnMap,
    onDockSpatialTools,
    onCloseSpatialTools,
    onDockAttributeTable,
    onSendCorrelationToDesign,
  } = props;

  function patchPane(
    key: "symbology" | "spatial-tools",
    patch: Partial<PaneState>,
  ) {
    // Functional merge — never rebuild from render-time `panes`. A stale
    // spread after close (e.g. jobDraft persist on unmount) was reopening
    // Toolbox with placement: "floating".
    onPanesChange((prev) => ({
      ...prev,
      [key]: { ...prev[key], ...patch },
    }));
  }

  const actingKind =
    spatialLayers.find((l) => l.id === actingSymbologyLayerId)?.geometryKind ||
    null;
  const symStyle =
    (actingSymbologyLayerId && mapUiStyles[actingSymbologyLayerId]) ||
    defaultLayerStyle(styleGeometryFromLayerKind(actingKind));

  function selectSymbologyLayer(id: string | null) {
    patchPane("symbology", { actingLayerId: id });
    if (!id) return;
    const kind =
      spatialLayers.find((l) => l.id === id)?.geometryKind || null;
    const geom =
      id === "__study_area__"
        ? "boundary"
        : styleGeometryFromLayerKind(kind);
    const existing = mapUiStyles[id];
    if (!existing) {
      onStyleChange(id, defaultLayerStyle(geom));
      return;
    }
    if (existing.geometry !== geom) {
      onStyleChange(id, {
        ...existing,
        mode: "simple",
        geometry: geom,
        simple: defaultSimpleForGeometry(geom),
      });
    }
  }

  const showFloating = floatingEnabled && !dockedFocus;
  const showTools = (toolsEnabled ?? floatingEnabled) && !dockedFocus;
  const showDockedSym =
    dockedFocus === "symbology" && panes.symbology.placement === "docked-tab";
  const showDockedTools =
    dockedFocus === "spatial-tools" &&
    panes["spatial-tools"].placement === "docked-tab";
  const showDockedAttr = dockedFocus === "attribute-table";

  function renderInspectSpreadsheet(
    t: AttributeTableState,
    placement: AttributeTableState["placement"],
  ) {
    return (
      <SheetInspectSpreadsheet
        key={t.id}
        open
        projectId={projectId}
        projectLayerId={t.projectLayerId}
        title={t.title}
        placement={placement}
        geometry={
          t.geometry ||
          ({ x: 100, y: 80, w: 720, h: 420 } as FloatingPaneGeometry)
        }
        projectLayers={projectLayers}
        workspaceLayerIds={workspaceLayerIds}
        mapLayerIds={mapLayerIds}
        mapGeojsonByLayer={
          geojsonByLayer as Record<
            string,
            import("geojson").FeatureCollection | undefined
          >
        }
        useFieldAlias={useFieldAlias}
        onPlacementChange={(p) => {
          if (p === "tab" && onDockAttributeTable) {
            onDockAttributeTable(t.id);
            return;
          }
          onAttributeTablesChange(
            attributeTables.map((x) =>
              x.id === t.id ? { ...x, placement: p } : x,
            ),
          );
        }}
        onGeometryChange={(g) =>
          onAttributeTablesChange(
            attributeTables.map((x) =>
              x.id === t.id ? { ...x, geometry: g } : x,
            ),
          )
        }
        onClose={() =>
          onAttributeTablesChange(
            attributeTables.filter((x) => x.id !== t.id),
          )
        }
        onToast={onToast}
        onRowSelect={(indices) => onRowSelect(t.projectLayerId, indices)}
        onDerive={(c, opts) => onDerive(t.projectLayerId, t.title, c, opts)}
        onExportChart={
          onChartFromTable
            ? (field, chartType, valueField, opts) =>
                onChartFromTable(
                  t.projectLayerId,
                  field,
                  t.title,
                  chartType,
                  valueField,
                  opts,
                )
            : undefined
        }
        onSaveFigure={
          onSaveFigureFromTable
            ? (opts) => onSaveFigureFromTable(t.projectLayerId, t.title, opts)
            : undefined
        }
        onMoveRowsToWorkspace={
          onMoveRowsToWorkspace
            ? (opts) =>
                onMoveRowsToWorkspace(t.projectLayerId, t.title, opts)
            : undefined
        }
        onForkToDatasetAi={(session, pending) =>
          onForkInspectToDatasetAi?.(session, pending, t.id)
        }
        writeThroughLayer={projectLayerIsSheetsAiDerived(
          projectLayers.find((l) => l.id === t.projectLayerId),
        )}
        onSaveAsLayer={onSaveAsLayer}
        onEditValuesMapState={onInspectEditValuesMapState}
        mapFeaturePick={inspectMapFeaturePick}
        onMapFeaturePickConsumed={onInspectMapFeaturePickConsumed}
        onFocusRowOnMap={onInspectFocusRowOnMap}
        onDeriveLayer={onDeriveLayer}
        onMoveToMap={onMoveToMap}
        onQuickSummary={onQuickSummary}
        workbookSession={t.cleanAi}
        onWorkbookChange={(session) =>
          onAttributeTablesChange(
            attributeTables.map((x) =>
              x.id === t.id ? { ...x, cleanAi: session } : x,
            ),
          )
        }
        onSheetRenamed={(name) => {
          onLinkedLayerRename?.(t.projectLayerId, name);
        }}
      />
    );
  }

  return (
    <>
      {(showFloating &&
        (panes.symbology.placement === "floating" ||
          panes.symbology.placement === "docked-tab")) ||
      showDockedSym ? (
        <SymbologyPanel
          open
          placement="floating"
          geometry={panes.symbology.geometry}
          style={symStyle}
          layerTitle={
            spatialLayers.find((l) => l.id === actingSymbologyLayerId)?.title
          }
          fields={symbologyFields}
          fieldAliases={symbologyFieldAliases}
          useFieldAlias={useFieldAlias}
          cardTemplate={cardTemplate}
          cardTemplateSaving={cardTemplateSaving}
          onCardTemplateChange={onCardTemplateChange}
          layers={spatialLayers}
          actingLayerId={actingSymbologyLayerId}
          onActingLayerChange={selectSymbologyLayer}
          onStyleChange={(s) => {
            if (actingSymbologyLayerId) onStyleChange(actingSymbologyLayerId, s);
          }}
          onGeometryChange={(g) => patchPane("symbology", { geometry: g })}
          onClose={() => patchPane("symbology", { placement: "closed" })}
          geojson={
            actingSymbologyLayerId
              ? geojsonByLayer[actingSymbologyLayerId]
              : undefined
          }
          onSendCorrelationToDesign={onSendCorrelationToDesign}
        />
      ) : null}

      {(showTools && panes["spatial-tools"].placement === "floating") ||
      showDockedTools
        ? (() => {
            const tools = panes["spatial-tools"];
            const activeToolId = tools.activeToolId || null;
            const showLibrary = !showDockedTools && !activeToolId;
            const closeTools = () =>
              onCloseSpatialTools
                ? onCloseSpatialTools()
                : patchPane("spatial-tools", {
                    placement: "closed",
                    activeToolId: null,
                  });
            const pickTool = (id: string) => {
              if (isSheetToolboxJob(id)) {
                onSheetJob?.(id);
                return;
              }
              patchPane("spatial-tools", { activeToolId: id });
            };
            if (showLibrary) {
              return (
                <ToolboxLibraryPane
                  open
                  geometry={tools.geometry}
                  onGeometryChange={(g) =>
                    patchPane("spatial-tools", {
                      geometry: g,
                      geometryPlaced: true,
                    })
                  }
                  onClose={closeTools}
                  onSelectTool={pickTool}
                />
              );
            }
            const placement = showDockedTools
              ? ("docked-tab" as const)
              : ("floating" as const);
            const toolPane: ToolboxToolPaneProps = {
              open: true,
              placement,
              geometry: tools.geometry,
              layers: spatialLayers,
              actingLayerId: tools.actingLayerId || null,
              projectId,
              onGeometryChange: (g) =>
                patchPane("spatial-tools", {
                  geometry: g,
                  geometryPlaced: true,
                }),
              onClose: closeTools,
              onUndock: () =>
                patchPane("spatial-tools", { placement: "floating" }),
              onBack: () =>
                patchPane("spatial-tools", { activeToolId: null }),
              onActingLayerChange: (id) =>
                patchPane("spatial-tools", { actingLayerId: id }),
              onToolResult: onSpatialResult,
              onLayerCreated: onSpatialLayerCreated,
              onLayersCreated: onSpatialLayersCreated,
              onAnalysisRecord,
              onAnalysisStart,
              onAnalysisFailed,
              onMeasure,
            };
            if (activeToolId === BUFFER_TOOL_ID) {
              return <BufferPane {...toolPane} />;
            }
            if (activeToolId === DISSOLVE_TOOL_ID) {
              return <DissolvePane {...toolPane} />;
            }
            if (activeToolId === CALCULATE_TOOL_ID) {
              return <CalculatePane {...toolPane} />;
            }
            if (activeToolId === COUNT_TOOL_ID) {
              return <CountPane {...toolPane} />;
            }
            if (activeToolId === RASTER_SUMMARY_TOOL_ID) {
              return <RasterSummaryPane {...toolPane} />;
            }
            if (activeToolId === OVERLAP_ANALYSIS_TOOL_ID) {
              return <OverlapPane {...toolPane} />;
            }
            if (activeToolId === CLIP_TOOL_ID) {
              return <ClipPane {...toolPane} />;
            }
            return (
              <ToolboxLibraryPane
                open
                geometry={tools.geometry}
                onGeometryChange={(g) =>
                  patchPane("spatial-tools", {
                    geometry: g,
                    geometryPlaced: true,
                  })
                }
                onClose={closeTools}
                onSelectTool={pickTool}
              />
            );
          })()
        : null}

      {attributeTables.map((t) => {
        const isTab = t.placement === "tab";
        if (showFloating && (t.placement === "overlay" || t.placement === "float")) {
          return renderInspectSpreadsheet(t, t.placement);
        }
        if (
          showDockedAttr &&
          isTab &&
          (!dockedAttributeTableId || t.id === dockedAttributeTableId)
        ) {
          return renderInspectSpreadsheet(t, "tab");
        }
        return null;
      })}

      {showFloating ? (
        <FeatureInspectPopup
          open={featureInspect.open}
          properties={featureInspect.properties}
          layerTitle={featureInspect.layerTitle}
          displayField={featureInspect.displayField}
          fieldAliases={featureInspect.fieldAliases}
          useFieldAlias={useFieldAlias}
          cardTemplate={featureInspect.cardTemplate}
          onClose={onFeatureInspectClose}
          onViewAllAttributes={onViewAllAttributes}
          onAddTable={onAddTableFromFeature}
          style={featureInspectStyle}
        />
      ) : null}
    </>
  );
}
