/**
 * Map ↔ table focus modes (attribute tables, Sheets row focus).
 */
export type TableMapZoomMode = "fixed" | "dynamic";

export type MapFeatureDetailSelection = {
  properties: Record<string, unknown>;
  layerTitle?: string;
  projectLayerId?: string;
  displayField?: string | null;
  /** GeoJSON feature index for highlight (attribute tables). */
  featureIndex?: number | null;
  /** Stable id when available (match layers / GeoJSON feature id). */
  featureId?: string | null;
};

/** Default absolute zoom when dynamic table focus zooms the map. */
export const TABLE_DYNAMIC_ZOOM = 13;

/** West, south, east, north. */
export type LngLatBoundsTuple = [number, number, number, number];

/**
 * Envelope of a GeoJSON geometry. A point or a flat line is padded so
 * fitBounds has a real box to frame.
 */
export function boundsFromGeometry(
  geometry: { type?: string; coordinates?: unknown } | null | undefined,
): LngLatBoundsTuple | null {
  if (!geometry || geometry.coordinates == null) return null;
  let west = Infinity;
  let south = Infinity;
  let east = -Infinity;
  let north = -Infinity;
  const walk = (node: unknown) => {
    if (!Array.isArray(node) || node.length === 0) return;
    if (typeof node[0] === "number" && typeof node[1] === "number") {
      const x = node[0];
      const y = node[1];
      if (!Number.isFinite(x) || !Number.isFinite(y)) return;
      if (x < west) west = x;
      if (y < south) south = y;
      if (x > east) east = x;
      if (y > north) north = y;
      return;
    }
    for (const child of node) walk(child);
  };
  walk(geometry.coordinates);
  if (![west, south, east, north].every(Number.isFinite)) return null;
  const minSpan = 0.004;
  if (east - west < minSpan) {
    const mid = (east + west) / 2;
    west = mid - minSpan / 2;
    east = mid + minSpan / 2;
  }
  if (north - south < minSpan) {
    const mid = (north + south) / 2;
    south = mid - minSpan / 2;
    north = mid + minSpan / 2;
  }
  return [west, south, east, north];
}

export function featureCenterFromGeoJson(
  geojson: {
    features?: Array<{
      id?: string | number | null;
      geometry?: { type?: string; coordinates?: unknown } | null;
      properties?: Record<string, unknown> | null;
    }>;
  } | null | undefined,
  opts: { featureIndex?: number | null; featureId?: string | null },
): [number, number] | null {
  const features = geojson?.features || [];
  let f =
    typeof opts.featureIndex === "number" &&
    opts.featureIndex >= 0 &&
    opts.featureIndex < features.length
      ? features[opts.featureIndex]
      : null;
  if (!f && opts.featureId) {
    const want = String(opts.featureId);
    f =
      features.find((x) => {
        const fromProps = String(
          (x.properties as { __feature_id?: string } | null)?.__feature_id ??
            "",
        );
        if (fromProps && fromProps === want) return true;
        // Display-LOD GeoJSON uses top-level feature.id (attributes use __feature_id).
        if (x.id != null && String(x.id) === want) return true;
        return false;
      }) || null;
  }
  if (!f?.geometry) return null;
  const g = f.geometry;
  if (g.type === "Point" && Array.isArray(g.coordinates)) {
    const c = g.coordinates as number[];
    if (c.length >= 2) return [c[0]!, c[1]!];
  }
  if (g.type === "MultiPoint" && Array.isArray(g.coordinates)) {
    const first = (g.coordinates as number[][])[0];
    if (first && first.length >= 2) return [first[0]!, first[1]!];
  }
  // Lightweight centroid for polygons / lines — average of first ring / coords.
  const coords = g.coordinates as unknown;
  const flat: number[][] = [];
  const walk = (node: unknown) => {
    if (!Array.isArray(node) || node.length === 0) return;
    if (typeof node[0] === "number") {
      flat.push(node as number[]);
      return;
    }
    for (const child of node) walk(child);
  };
  walk(coords);
  if (!flat.length) return null;
  let sx = 0;
  let sy = 0;
  let n = 0;
  for (const c of flat) {
    if (c.length < 2) continue;
    sx += c[0]!;
    sy += c[1]!;
    n += 1;
  }
  if (!n) return null;
  return [sx / n, sy / n];
}
