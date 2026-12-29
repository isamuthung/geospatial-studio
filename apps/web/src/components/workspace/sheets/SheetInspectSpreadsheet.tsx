"use client";

import { useEffect, useRef, useState } from "react";
import { AppWindow, X } from "lucide-react";

import { SheetWorkspaceTab } from "@/components/workspace/sheets/SheetWorkspaceTab";
import { FloatingPaneWindow } from "@/components/workspace/FloatingPaneWindow";
import {
  bindSheetOutputLayer,
  sheetInspectSessionFromLayer,
  ensureSheetLayerSheet,
  type SheetSession,
} from "@/lib/sheet-document";
import type { LayerCondition } from "@/lib/layer-filter";
import type { ProjectLayer } from "@/lib/projects";
import type {
  AttributeTablePlacement,
  FloatingPaneGeometry,
  TableRowSelectionCriteria,
} from "@/lib/workspace-board";
import type { FeatureCollection, Geometry } from "geojson";

type Props = {
  open: boolean;
  projectId: string;
  projectLayerId: string;
  title: string;
  placement: AttributeTablePlacement;
  geometry: FloatingPaneGeometry;
  projectLayers: ProjectLayer[];
  workspaceLayerIds?: string[];
  mapLayerIds?: string[];
  mapGeojsonByLayer?: Record<string, FeatureCollection | undefined>;
  useFieldAlias?: boolean;
  onPlacementChange: (p: AttributeTablePlacement) => void;
  onGeometryChange: (g: FloatingPaneGeometry) => void;
  onClose: () => void;
  onToast?: (msg: string) => void;
  onRowSelect: (indices: number[]) => void;
  onDerive?: (
    condition: LayerCondition,
    opts?: { includeFields?: string[] },
  ) => void;
  onDeriveLayer?: (sourceLayerId: string, sourceTitle: string) => void;
  onMoveToMap?: (projectLayerId: string, title: string) => void;
  onQuickSummary?: (projectLayerId: string, title: string) => void;
  onExportChart?: (
    field: string,
    chartType: "bar" | "line" | "pie" | "scatter" | "area" | "histogram",
    valueField?: string,
    opts?: {
      excludeValues?: number[];
      excludeBlank?: boolean;
      snapshotRows?: Record<string, unknown>[];
    },
  ) => void;
  onSaveFigure?: (opts: {
    field: string;
    measure: string;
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
  onForkToDatasetAi: (
    session: SheetSession,
    pending?: { rowId: string; fieldId: string; seed?: string },
  ) => void;
  /** Sheets derived layers write through; catalog clips still fork. */
  writeThroughLayer?: boolean;
  onSaveAsLayer?: (payload: {
    title: string;
    featureCollection: FeatureCollection<Geometry | null>;
    lineage: Record<string, unknown>;
    placeOnMap?: boolean;
    revealOnBoard?: boolean;
    existingLayerId?: string;
  }) => Promise<{ layerId: string } | null>;
  mapFeaturePick?: {
    token: number;
    projectLayerId: string;
    featureId: string | null;
    properties: Record<string, unknown>;
    lngLat: [number, number];
  } | null;
  onMapFeaturePickConsumed?: () => void;
  onEditValuesMapState?: (
    state: {
      data: FeatureCollection;
      focusedRowId: string | null;
      title: string;
    } | null,
  ) => void;
  onFocusRowOnMap?: (
    coords: { lng: number; lat: number; rowId: string },
    opts?: {
      zoom?: boolean;
      bounds?: [number, number, number, number];
    },
  ) => void;
  workbookSession?: SheetSession | null;
  onWorkbookChange?: (session: SheetSession) => void;
  onSheetRenamed?: (name: string) => void;
};

export function SheetInspectSpreadsheet({
  open,
  projectId,
  projectLayerId,
  title,
  placement,
  geometry,
  projectLayers,
  workspaceLayerIds,
  mapLayerIds,
  mapGeojsonByLayer,
  useFieldAlias,
  onPlacementChange,
  onGeometryChange,
  onClose,
  onToast,
  onRowSelect,
  onDerive,
  onDeriveLayer,
  onMoveToMap,
  onQuickSummary,
  onExportChart,
  onSaveFigure,
  onMoveRowsToWorkspace,
  onForkToDatasetAi,
  writeThroughLayer = false,
  onSaveAsLayer,
  mapFeaturePick,
  onMapFeaturePickConsumed,
  onEditValuesMapState,
  onFocusRowOnMap,
  workbookSession,
  onWorkbookChange,
  onSheetRenamed,
}: Props) {
  const [session, setSession] = useState<SheetSession>(() => {
    const base =
      workbookSession ||
      sheetInspectSessionFromLayer({ layerId: projectLayerId, title });
    return writeThroughLayer
      ? bindSheetOutputLayer(base, projectLayerId)
      : base;
  });
  const [writable, setWritable] = useState(writeThroughLayer);
  const [mapMode, setMapMode] = useState<"source" | "dataset">("source");
  const inspectLayerRef = useRef(projectLayerId);

  useEffect(() => {
    if (inspectLayerRef.current === projectLayerId) return;
    inspectLayerRef.current = projectLayerId;
    const timer = window.setTimeout(() => {
      setSession((cur) => {
        const next = writeThroughLayer
          ? bindSheetOutputLayer(
              ensureSheetLayerSheet(cur, {
                id: projectLayerId,
                title,
              }),
              projectLayerId,
            )
          : ensureSheetLayerSheet(cur, {
              id: projectLayerId,
              title,
            });
        onWorkbookChange?.(next);
        return next;
      });
    }, 0);
    return () => window.clearTimeout(timer);
  }, [projectLayerId, title, onWorkbookChange]);

  if (!open) return null;

  const body = (
    <SheetWorkspaceTab
      session={session}
      onChange={(next, opts) => {
        setSession(next);
        onWorkbookChange?.(next);
        // Schema seed / coerce uses history: false — keep inspect local.
        if (!writable && !writeThroughLayer && opts?.history !== false) {
          onForkToDatasetAi(next);
        }
      }}
      projectId={projectId}
      projectLayers={projectLayers}
      workspaceLayerIds={workspaceLayerIds}
      mapLayerIds={mapLayerIds}
      mapGeojsonByLayer={mapGeojsonByLayer}
      useFieldAlias={useFieldAlias}
      onToast={onToast}
      inspectBound
      writable={writable || writeThroughLayer}
      onSheetRenamed={onSheetRenamed}
      inspectLayerId={projectLayerId}
      mapMode={mapMode}
      onMapModeChange={setMapMode}
      onSaveAsLayer={writeThroughLayer ? onSaveAsLayer : undefined}
      hideInsertLayer
      onRequestWrite={(pending) => {
        if (writeThroughLayer) {
          setWritable(true);
          return;
        }
        setWritable(true);
        if (!pending?.seed) return;
        const next = {
          ...session,
          manualValues: {
            ...session.manualValues,
            [pending.rowId]: {
              ...(session.manualValues[pending.rowId] || {}),
              [pending.fieldId]: pending.seed,
            },
          },
        };
        setSession(next);
        onForkToDatasetAi(next, pending);
      }}
      onInspectRowSelect={onRowSelect}
      onExportChart={onExportChart}
      onDerive={onDerive}
      onDeriveLayer={onDeriveLayer}
      onMoveToMap={onMoveToMap}
      onQuickSummary={onQuickSummary}
      onSaveFigure={onSaveFigure}
      onMoveRowsToWorkspace={onMoveRowsToWorkspace}
      mapFeaturePick={mapFeaturePick}
      onMapFeaturePickConsumed={onMapFeaturePickConsumed}
      onEditValuesMapState={onEditValuesMapState}
      onFocusRowOnMap={onFocusRowOnMap}
    />
  );

  const headerEnd = (
    <div className="flex items-center gap-0.5">
      {placement === "float" || placement === "overlay" ? (
        <button
          type="button"
          title="Dock"
          aria-label="Dock"
          onClick={() => onPlacementChange("tab")}
          onPointerDown={(e) => e.stopPropagation()}
          className="inline-flex size-6 items-center justify-center rounded text-zinc-500 hover:bg-[var(--accent-soft)] hover:text-[var(--accent)]"
        >
          <AppWindow className="size-3.5" strokeWidth={1.75} />
        </button>
      ) : (
        <button
          type="button"
          title="Pop out"
          aria-label="Pop out"
          onClick={() => onPlacementChange("float")}
          onPointerDown={(e) => e.stopPropagation()}
          className="inline-flex size-6 items-center justify-center rounded text-zinc-500 hover:bg-[var(--accent-soft)] hover:text-[var(--accent)]"
        >
          <AppWindow className="size-3.5" strokeWidth={1.75} />
        </button>
      )}
      <button
        type="button"
        title="Close"
        aria-label="Close"
        onClick={onClose}
        onPointerDown={(e) => e.stopPropagation()}
        className="inline-flex size-6 items-center justify-center rounded text-zinc-400 hover:bg-zinc-100 hover:text-zinc-800"
      >
        <X className="size-3.5" strokeWidth={1.75} />
      </button>
    </div>
  );

  if (placement === "float" || placement === "overlay") {
    return (
      <FloatingPaneWindow
        title={title}
        open
        geometry={
          geometry.w < 800
            ? {
                ...geometry,
                w: Math.max(geometry.w, 900),
                h: Math.max(geometry.h, 540),
              }
            : geometry
        }
        onGeometryChange={onGeometryChange}
        onClose={onClose}
        paneId="attribute-table"
        headerEnd={headerEnd}
      >
        <div className="flex h-full min-h-0 flex-col overflow-hidden">
          {body}
        </div>
      </FloatingPaneWindow>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden bg-white">
      {body}
    </div>
  );
}
