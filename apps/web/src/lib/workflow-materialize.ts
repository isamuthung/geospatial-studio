/** Workflow row materialize request — county, project, or custom drawn geometry. */

import type { WorkflowStudyArea } from "@/lib/workflow";

export type WorkflowClipMode = "county" | "project" | "geometry";

export type WorkflowMaterializeBody = {
  study_area_key: string;
  layer_ids?: string[];
  clip_mode: WorkflowClipMode;
  county_name?: string;
  geometry?: GeoJSON.Geometry;
};

export function materializeBodyForStudyArea(
  sa: WorkflowStudyArea,
): Omit<WorkflowMaterializeBody, "layer_ids"> {
  if (sa.kind === "project") {
    return { study_area_key: sa.key, clip_mode: "project" };
  }
  if (sa.kind === "custom") {
    if (!sa.geometry) {
      throw new Error(
        `Study area "${sa.label}" is missing boundary geometry. Add or redraw the boundary before preparing.`,
      );
    }
    return {
      study_area_key: sa.key,
      clip_mode: "geometry",
      geometry: sa.geometry,
    };
  }
  return {
    study_area_key: sa.key,
    clip_mode: "county",
    county_name: sa.label,
  };
}

/** Extract a GeoJSON geometry from project study area display / raw geom. */
export function geometryFromStudyAreaDisplay(
  display: Record<string, unknown> | null | undefined,
): GeoJSON.Geometry | null {
  if (!display) return null;
  const t = display.type;
  if (t === "FeatureCollection") {
    const features = display.features as GeoJSON.Feature[] | undefined;
    const geom = features?.[0]?.geometry;
    return geom || null;
  }
  if (t === "Feature") {
    return ((display as unknown as GeoJSON.Feature).geometry || null) as GeoJSON.Geometry | null;
  }
  if (t === "Polygon" || t === "MultiPolygon") {
    return display as unknown as GeoJSON.Geometry;
  }
  return null;
}
