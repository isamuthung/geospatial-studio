export type ProjectLayer = {
  id: string;
  catalog_source_id: string | null;
  catalog_layer_id: string;
  layer_key: string | null;
  dimension: string | null;
  display_title: string;
  status: string;
  sort_order: number;
  error_message?: string | null;
  error_code?: string | null;
  feature_count?: number;
  clipped_at?: string | null;
  /** Catalog field used as the map-selection title. */
  display_field?: string | null;
  /** Source field name → alias. */
  field_aliases?: Record<string, string> | null;
  /** Source field name → catalog description. */
  field_descriptions?: Record<string, string> | null;
  /** Refresh interval &lt; 1 day. */
  is_live?: boolean;
  live_data_version?: number;
  /** Catalog liveData.lastRefreshedAt when is_live. */
  catalog_last_refreshed_at?: string | null;
  /** Curated bibliographic citation (catalog artifact.citation). */
  citation?: string | null;
  citation_title?: string | null;
  citation_publisher?: string | null;
  citation_url?: string | null;
  citation_year?: string | null;
  citation_license?: string | null;
  citation_accessed?: string | null;
  citation_version?: string | null;
  citation_note?: string | null;
  /** Dominant geometry: point | line | polygon | mixed. */
  geometry_kind?: string | null;
  /** Catalog coverage: vector (default), raster, or image. */
  coverage_kind?: string | null;
  /** Public ImageServer tile URL when coverage_kind is image. */
  image_tile_template?: string | null;
  /** tiles when the map draws catalog vector tiles instead of a copied clip. */
  display_mode?: string | null;
  /** Zoom where individual features replace the footprint. */
  tile_min_zoom?: number | null;
  /** [minLng, minLat, maxLng, maxLat] shown until the view is zoomed in. */
  extent?: number[] | null;
  /** Optional inspect card. Absent keeps the default field list. */
  card_template?: import("@/lib/feature-card-template").CardTemplate | null;
  /** Analysis / plug-in provenance (e.g. rasterKind, categories, units). */
  lineage?: Record<string, unknown> | null;
};

export function isRasterProjectLayer(
  layer?: Pick<ProjectLayer, "coverage_kind"> | null,
): boolean {
  return layer?.coverage_kind === "raster";
}

export function isImageProjectLayer(
  layer?: Pick<ProjectLayer, "coverage_kind"> | null,
): boolean {
  return layer?.coverage_kind === "image";
}

export type RasterRenderMode = "close" | "wide";

export type RasterRamp = "terrain" | "fuel-family";

export function rasterLayerTileTemplate(
  projectId: string,
  layerId: string,
  mode: RasterRenderMode = "close",
  ramp?: RasterRamp | null,
): string {
  // v=7 drops tiles cached before the web route forwarded `ramp`.
  const rampQuery =
    ramp === "terrain" || ramp === "fuel-family" ? `&ramp=${ramp}` : "";
  if (mode === "wide") {
    return `/api/projects/${projectId}/layers/${layerId}/raster/{z}/{x}/{y}?v=7&mode=wide${rampQuery}`;
  }
  return `/api/projects/${projectId}/layers/${layerId}/raster/{z}/{x}/{y}?v=7${rampQuery}`;
}

export function isViewportTileLayer(
  layer?: Pick<ProjectLayer, "display_mode"> | null,
): boolean {
  return layer?.display_mode === "tiles";
}

export function vectorLayerTileTemplate(
  projectId: string,
  layerId: string,
): string {
  // v=22: feature tiles carry the styled class field. A lower version is geometry only.
  return `/api/projects/${projectId}/layers/${layerId}/tiles/{z}/{x}/{y}.mvt?v=22`;
}

/** County-sized footprint drawn until the map is zoomed in far enough for tiles. */
export function extentFeatureCollection(
  extent: number[] | null | undefined,
): {
  type: "FeatureCollection";
  features: {
    type: "Feature";
    properties: Record<string, never>;
    geometry: { type: "Polygon"; coordinates: number[][][] };
  }[];
} {
  if (!extent || extent.length !== 4) {
    return { type: "FeatureCollection", features: [] };
  }
  const [minX, minY, maxX, maxY] = extent;
  if (![minX, minY, maxX, maxY].every((n) => Number.isFinite(n))) {
    return { type: "FeatureCollection", features: [] };
  }
  return {
    type: "FeatureCollection",
    features: [
      {
        type: "Feature",
        properties: {},
        geometry: {
          type: "Polygon",
          coordinates: [
            [
              [minX, minY],
              [maxX, minY],
              [maxX, maxY],
              [minX, maxY],
              [minX, minY],
            ],
          ],
        },
      },
    ],
  };
}

export type Project = {
  id: string;
  owner_id: string;
  name: string;
  description: string | null;
  archived_at: string | null;
  group_id?: string | null;
  group_name?: string | null;
  mode: string | null;
  boundary_type: string | null;
  /** Catalog study-boundary source id when boundary_type is catalog. */
  boundary_source_id?: string | null;
  /** US States pair only: detailed | fast. */
  county_name: string | null;
  county_fips: string | null;
  center_lat: number | null;
  center_lng: number | null;
  radius_km: number | null;
  radius_miles: number | null;
  /** Projected CRS for buffers and raster summaries. */
  analysis_srid?: number | null;
  analysis_crs_name?: string | null;
  analysis_crs_proj4?: string | null;
  analysis_crs_unit?: string | null;
  onboarding: Record<string, unknown> | null;
  study_area: Record<string, unknown> | null;
  study_area_display?: Record<string, unknown> | null;
  layers?: ProjectLayer[];
  layer_count?: number;
  /** Sum of layer feature_count — Home list uses this instead of hydrating layers. */
  feature_count_total?: number;
  shared?: boolean;
  shared_group_name?: string | null;
  collab_group_ids?: string[];
  /** Shared to a Groups room — presence / locks only then. */
  collaborative?: boolean;
  workspace_seeded?: boolean;
  created_at: string;
  updated_at: string;
};

export type ProjectGroup = {
  id: string;
  name: string;
  archived_at: string | null;
  project_count: number;
  created_at: string;
  updated_at: string;
};

export function formatDate(iso: string): string {
  try {
    // Always one line — avoid locale wrapping year onto a second row in narrow columns.
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    const months = [
      "Jan",
      "Feb",
      "Mar",
      "Apr",
      "May",
      "Jun",
      "Jul",
      "Aug",
      "Sep",
      "Oct",
      "Nov",
      "Dec",
    ];
    return `${months[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`;
  } catch {
    return iso;
  }
}

/** Human label for project.mode (bottom_up | top_down). */
export function formatProjectMode(mode: string | null | undefined): string {
  if (mode === "top_down") return "Top-Down Analysis";
  return "Study Area";
}
