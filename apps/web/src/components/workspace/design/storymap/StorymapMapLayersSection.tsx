"use client";

import { useMemo, useState } from "react";
import { Eye, EyeOff, Palette } from "lucide-react";

import { SymbologyPanel } from "@/components/map/SymbologyPanel";
import type { MapOverlay } from "@/components/workspace/WorkspaceMapView";
import { inferFieldsFromGeoJson, type FeatureCollection } from "@/lib/layer-filter";
import {
  defaultLayerStyle,
  inferGeometryKind,
  type LayerStyleSpec,
} from "@/lib/symbology-schema";
import { resolveMapLayerStyles, stackFromMap } from "@/lib/workspace-actions";
import type { MapBlock } from "@/lib/workspace-board";
import { storymapEmbedVisibleLayerIds } from "@/lib/storymap-document";

const DEFAULT_SYM_GEOM = { x: 48, y: 88, w: 560, h: 580 };

type BindLayer = {
  id: string;
  title: string;
  fields: string[];
  fieldAliases?: Record<string, string> | null;
};

function layerTitle(
  projectLayerId: string,
  map: MapBlock,
  bindLayers: BindLayer[],
  overlays: MapOverlay[],
): string {
  const entry = stackFromMap(map).find(
    (e) => e.projectLayerId === projectLayerId,
  );
  const named = entry?.title?.trim();
  if (named && named.length > 1) return named;
  const bind = bindLayers.find((l) => l.id === projectLayerId);
  if (bind?.title?.trim()) return bind.title.trim();
  const ov = overlays.find(
    (o) =>
      o.projectLayerId === projectLayerId &&
      (!o.mapBlockId || o.mapBlockId === map.id),
  );
  if (ov?.title?.trim()) return ov.title.trim();
  return "Layer";
}

function styleForLayer(
  map: MapBlock,
  projectLayerId: string,
  geojson: FeatureCollection | undefined,
): LayerStyleSpec {
  const styles = resolveMapLayerStyles(map);
  const existing = styles[projectLayerId];
  if (existing) return existing;
  const geomType = geojson?.features?.[0]?.geometry?.type;
  return defaultLayerStyle(inferGeometryKind(geomType));
}

export function StorymapMapLayersSection({
  map,
  bindLayers = [],
  mapOverlays = [],
  geojsonByLayer = {},
  useFieldAlias = true,
  visibleLayerIds,
  onToggleLayer,
  onStyleChange,
}: {
  map: MapBlock | null | undefined;
  bindLayers?: BindLayer[];
  mapOverlays?: MapOverlay[];
  geojsonByLayer?: Record<string, FeatureCollection | undefined>;
  useFieldAlias?: boolean;
  /** Storymap insertion overlay; unset = all layers on. */
  visibleLayerIds?: string[] | null;
  onToggleLayer?: (projectLayerId: string) => void;
  onStyleChange?: (projectLayerId: string, style: LayerStyleSpec) => void;
}) {
  const [actingId, setActingId] = useState<string | null>(null);
  const [symGeom, setSymGeom] = useState(DEFAULT_SYM_GEOM);
  const stack = map ? stackFromMap(map) : [];
  const layerOptions = useMemo(
    () =>
      map
        ? stackFromMap(map).map((entry) => ({
            id: entry.projectLayerId,
            title: layerTitle(
              entry.projectLayerId,
              map,
              bindLayers,
              mapOverlays,
            ),
          }))
        : [],
    [map, bindLayers, mapOverlays],
  );

  if (!map) {
    return (
      <div className="mt-3 border-t border-zinc-200 pt-3">
        <p className="text-[11px] font-medium text-zinc-700">Layers</p>
        <p className="mt-1 text-[11px] text-zinc-500">
          Select a map to show or hide its layers and open symbology.
        </p>
      </div>
    );
  }

  const acting = actingId && stack.some((e) => e.projectLayerId === actingId)
    ? actingId
    : null;
  const shownIds = storymapEmbedVisibleLayerIds(
    visibleLayerIds,
    stack.map((e) => e.projectLayerId),
  );
  const geojson = acting ? geojsonByLayer[acting] : undefined;
  const bind = acting ? bindLayers.find((l) => l.id === acting) : undefined;
  const fields =
    (bind?.fields?.length ? bind.fields : inferFieldsFromGeoJson(geojson)) ||
    [];

  return (
    <div className="mt-3 border-t border-zinc-200 pt-3">
      <div className="mb-2 flex items-baseline justify-between gap-2">
        <p className="text-[11px] font-medium text-zinc-700">Layers</p>
        <span className="text-[11px] text-zinc-500 tabular-nums">
          {stack.length === 1 ? "1 layer" : `${stack.length} layers`}
        </span>
      </div>
      {stack.length === 0 ? (
        <p className="text-[11px] text-zinc-500">This map has no layers.</p>
      ) : (
        <ul className="space-y-0.5">
          {stack.map((entry) => {
            const id = entry.projectLayerId;
            const hidden = !shownIds.includes(id);
            const title = layerTitle(id, map, bindLayers, mapOverlays);
            const styling = acting === id;
            return (
              <li
                key={id}
                className={`flex min-w-0 items-center gap-0 rounded-md py-0.5 ${
                  styling ? "bg-teal-50" : ""
                }`}
              >
                <button
                  type="button"
                  title={hidden ? "Show layer" : "Hide layer"}
                  disabled={!onToggleLayer}
                  onClick={() => onToggleLayer?.(id)}
                  className="flex size-5 shrink-0 items-center justify-center rounded text-zinc-500 hover:bg-zinc-100 hover:text-zinc-800 disabled:opacity-40"
                >
                  {hidden ? (
                    <EyeOff className="size-3.5" strokeWidth={1.75} />
                  ) : (
                    <Eye className="size-3.5" strokeWidth={1.75} />
                  )}
                </button>
                <button
                  type="button"
                  title="Open symbology"
                  disabled={!onStyleChange}
                  onClick={() => {
                    if (styling) {
                      setActingId(null);
                      return;
                    }
                    setSymGeom({
                      x: Math.max(24, window.innerWidth - 600),
                      y: 88,
                      w: 560,
                      h: 580,
                    });
                    setActingId(id);
                  }}
                  className={`flex size-5 shrink-0 items-center justify-center rounded disabled:opacity-40 ${
                    styling
                      ? "bg-teal-700 text-white"
                      : "text-zinc-500 hover:bg-zinc-100 hover:text-zinc-800"
                  }`}
                >
                  <Palette className="size-3.5" strokeWidth={1.75} />
                </button>
                <span
                  className={`min-w-0 flex-1 truncate pl-1 text-[12px] ${
                    hidden ? "text-zinc-400" : "text-zinc-800"
                  }`}
                  title={title}
                >
                  {title}
                </span>
              </li>
            );
          })}
        </ul>
      )}
      {acting && onStyleChange ? (
        <SymbologyPanel
          key={acting}
          open
          placement="floating"
          geometry={symGeom}
          style={styleForLayer(map, acting, geojson)}
          layerTitle={layerTitle(acting, map, bindLayers, mapOverlays)}
          fields={fields}
          fieldAliases={bind?.fieldAliases || null}
          useFieldAlias={useFieldAlias}
          layers={layerOptions}
          actingLayerId={acting}
          onActingLayerChange={setActingId}
          onStyleChange={(next) => onStyleChange(acting, next)}
          onGeometryChange={setSymGeom}
          onClose={() => setActingId(null)}
          geojson={geojson || null}
        />
      ) : null}
    </div>
  );
}
