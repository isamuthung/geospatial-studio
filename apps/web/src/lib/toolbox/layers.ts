/**
 * Layer lists for Toolbox panes. Same inputs Overlap Analysis receives.
 */

import {
  geometryRoleMatches,
  normalizeGeometryKind,
  type SpatialGeometry,
} from "@/lib/spatial-tools";

export type ToolboxLayerOption = {
  id: string;
  title: string;
  geometryKind?: string | null;
  fields?: string[];
  featureCount?: number;
  coverageKind?: string | null;
  /** tiles when the map draws this dataset as vector tiles. */
  displayMode?: string | null;
};

function isStudyAreaLayer(layer: ToolboxLayerOption): boolean {
  if (layer.id === "__study_area__") return true;
  const title = layer.title.trim().toLowerCase();
  return title === "study area" || title === "study-area";
}

export function toolboxInputLayers(
  layers: readonly ToolboxLayerOption[],
  role: SpatialGeometry | "any",
): ToolboxLayerOption[] {
  return layers.filter((layer) => {
    if (!layer.id || isStudyAreaLayer(layer)) return false;
    if (role === "any") return true;
    return geometryRoleMatches(role, layer.geometryKind);
  });
}

export function toolboxGeometryTag(
  layer: Pick<ToolboxLayerOption, "coverageKind" | "geometryKind"> | null | undefined,
): { label: string; className: string } | null {
  if (!layer) return null;
  if (layer.coverageKind === "raster") {
    return { label: "Raster", className: "bg-emerald-100 text-emerald-800" };
  }
  if (layer.coverageKind === "image") {
    return { label: "Image", className: "bg-sky-100 text-sky-900" };
  }
  const kind = normalizeGeometryKind(layer.geometryKind);
  if (kind === "point") return { label: "Points", className: "bg-sky-100 text-sky-800" };
  if (kind === "line") return { label: "Lines", className: "bg-amber-100 text-amber-900" };
  if (kind === "polygon") {
    return { label: "Polygons", className: "bg-violet-100 text-violet-800" };
  }
  return null;
}

export function layerMenuLabel(layer: ToolboxLayerOption): string {
  const kind = normalizeGeometryKind(layer.geometryKind);
  const tag =
    kind === "point"
      ? "Points"
      : kind === "line"
        ? "Lines"
        : kind === "polygon"
          ? "Polygons"
          : "";
  return tag ? `${layer.title} · ${tag}` : layer.title;
}

/**
 * `explicit === null` means the user has not chosen yet, so the acting layer
 * can fill the slot. An explicit string (including "") sticks.
 */
export function resolveToolboxLayerId(
  explicit: string | null,
  actingLayerId: string | null,
  options: readonly ToolboxLayerOption[],
): string {
  const ids = new Set(options.map((layer) => layer.id));
  if (explicit !== null) return ids.has(explicit) ? explicit : "";
  if (actingLayerId && ids.has(actingLayerId)) return actingLayerId;
  return "";
}
