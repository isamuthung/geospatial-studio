/** Study-area geometry helpers for drawn shapes (client-side). */

const MILES_TO_DEG_LAT = 1 / 69.0;

export const MAX_STUDY_AREA_SQ_MI = 314.16; // ~10 mi radius circle
/** Soft guidance only — painting is not capped; Continue is gated by area. */
export const MAX_HEX_COUNT = 48;

export type DrawnShape = "radius" | "square" | "rectangle" | "hexagons";

export type HexCell = { q: number; r: number };

export function degLngPerMile(lat: number) {
  return 1 / (69.0 * Math.cos((lat * Math.PI) / 180) || 0.01);
}

export function milesToDegLat(miles: number) {
  return miles * MILES_TO_DEG_LAT;
}

/** Circle approximated as 64-gon. */
export function circlePolygon(
  lng: number,
  lat: number,
  radiusMiles: number,
): GeoJSON.Polygon {
  const coords: [number, number][] = [];
  const dLat = radiusMiles * MILES_TO_DEG_LAT;
  const dLng = radiusMiles * degLngPerMile(lat);
  for (let i = 0; i <= 64; i++) {
    const t = (i / 64) * Math.PI * 2;
    coords.push([lng + dLng * Math.cos(t), lat + dLat * Math.sin(t)]);
  }
  return { type: "Polygon", coordinates: [coords] };
}

/** Axis-aligned square centered on point; sideMiles is full side length. */
export function squarePolygon(
  lng: number,
  lat: number,
  sideMiles: number,
): GeoJSON.Polygon {
  const half = sideMiles / 2;
  const dLat = half * MILES_TO_DEG_LAT;
  const dLng = half * degLngPerMile(lat);
  return {
    type: "Polygon",
    coordinates: [
      [
        [lng - dLng, lat - dLat],
        [lng + dLng, lat - dLat],
        [lng + dLng, lat + dLat],
        [lng - dLng, lat + dLat],
        [lng - dLng, lat - dLat],
      ],
    ],
  };
}

/** Axis-aligned rectangle; widthMiles × heightMiles. */
export function rectanglePolygon(
  lng: number,
  lat: number,
  widthMiles: number,
  heightMiles: number,
): GeoJSON.Polygon {
  const dLat = (heightMiles / 2) * MILES_TO_DEG_LAT;
  const dLng = (widthMiles / 2) * degLngPerMile(lat);
  return {
    type: "Polygon",
    coordinates: [
      [
        [lng - dLng, lat - dLat],
        [lng + dLng, lat - dLat],
        [lng + dLng, lat + dLat],
        [lng - dLng, lat + dLat],
        [lng - dLng, lat - dLat],
      ],
    ],
  };
}

/** Midpoints of rectangle edges in lng/lat (for drag handles). */
export function rectangleEdgePoints(
  lng: number,
  lat: number,
  widthMiles: number,
  heightMiles: number,
): Record<"n" | "s" | "e" | "w", [number, number]> {
  const dLat = (heightMiles / 2) * MILES_TO_DEG_LAT;
  const dLng = (widthMiles / 2) * degLngPerMile(lat);
  return {
    n: [lng, lat + dLat],
    s: [lng, lat - dLat],
    e: [lng + dLng, lat],
    w: [lng - dLng, lat],
  };
}

/** Shrink width×height so area ≤ max while keeping aspect ratio. */
export function clampRectToMaxArea(
  widthMiles: number,
  heightMiles: number,
  maxSqMi = MAX_STUDY_AREA_SQ_MI,
): { widthMiles: number; heightMiles: number } {
  const w = Math.max(0.5, widthMiles);
  const h = Math.max(0.5, heightMiles);
  const area = w * h;
  if (area <= maxSqMi) return { widthMiles: w, heightMiles: h };
  const scale = Math.sqrt(maxSqMi / area);
  return {
    widthMiles: Math.max(0.5, Math.round(w * scale * 10) / 10),
    heightMiles: Math.max(0.5, Math.round(h * scale * 10) / 10),
  };
}

/** Flat-top hexagon polygon around axial (q,r) with center + size (radius to vertex, miles). */
export function hexPolygon(
  originLng: number,
  originLat: number,
  q: number,
  r: number,
  sizeMiles: number,
): GeoJSON.Polygon {
  const sizeLat = sizeMiles * MILES_TO_DEG_LAT;
  const sizeLng = sizeMiles * degLngPerMile(originLat);
  const x = sizeLng * (1.5 * q);
  const y = sizeLat * ((Math.sqrt(3) / 2) * q + Math.sqrt(3) * r);
  const cx = originLng + x;
  const cy = originLat + y;
  const coords: [number, number][] = [];
  for (let i = 0; i < 6; i++) {
    const angle = (Math.PI / 180) * (60 * i);
    coords.push([cx + sizeLng * Math.cos(angle), cy + sizeLat * Math.sin(angle)]);
  }
  coords.push(coords[0]!);
  return { type: "Polygon", coordinates: [coords] };
}

export function hexesToMultiPolygon(
  originLng: number,
  originLat: number,
  cells: HexCell[],
  sizeMiles: number,
): GeoJSON.MultiPolygon | GeoJSON.Polygon | null {
  if (!cells.length) return null;
  const polys = cells.map((c) =>
    hexPolygon(originLng, originLat, c.q, c.r, sizeMiles).coordinates,
  );
  if (polys.length === 1) {
    return { type: "Polygon", coordinates: polys[0]! };
  }
  return { type: "MultiPolygon", coordinates: polys };
}

/** Convert map click to axial hex cell relative to origin. */
export function lngLatToHexCell(
  originLng: number,
  originLat: number,
  lng: number,
  lat: number,
  sizeMiles: number,
): HexCell {
  const sizeLat = sizeMiles * MILES_TO_DEG_LAT;
  const sizeLng = sizeMiles * degLngPerMile(originLat);
  const dx = (lng - originLng) / sizeLng;
  const dy = (lat - originLat) / sizeLat;
  const q = Math.round((2 / 3) * dx);
  const r = Math.round((-1 / 3) * dx + (Math.sqrt(3) / 3) * dy);
  return { q, r };
}

const HEX_DIRS: HexCell[] = [
  { q: 1, r: 0 },
  { q: 1, r: -1 },
  { q: 0, r: -1 },
  { q: -1, r: 0 },
  { q: -1, r: 1 },
  { q: 0, r: 1 },
];

export function hexNeighbors(cell: HexCell): HexCell[] {
  return HEX_DIRS.map((d) => ({ q: cell.q + d.q, r: cell.r + d.r }));
}

export function approxAreaSqMi(geom: GeoJSON.Geometry | null): number {
  if (!geom) return 0;
  const rings: [number, number][][] = [];
  if (geom.type === "Polygon") rings.push(...(geom.coordinates as [number, number][][]));
  else if (geom.type === "MultiPolygon") {
    for (const p of geom.coordinates) rings.push(...(p as [number, number][][]));
  } else return 0;
  let area = 0;
  for (const ring of rings) {
    if (ring.length < 3) continue;
    const lat0 = ring[0]![1];
    const mPerDegLat = 1609.344 * 69;
    const mPerDegLng = 1609.344 * 69 * Math.cos((lat0 * Math.PI) / 180);
    let a = 0;
    for (let i = 0; i < ring.length - 1; i++) {
      const [x1, y1] = ring[i]!;
      const [x2, y2] = ring[i + 1]!;
      a += x1 * mPerDegLng * y2 * mPerDegLat - x2 * mPerDegLng * y1 * mPerDegLat;
    }
    area += Math.abs(a) / 2;
  }
  return area / (1609.344 * 1609.344);
}

export function squareSideForMaxArea(maxSqMi = MAX_STUDY_AREA_SQ_MI): number {
  return Math.sqrt(maxSqMi);
}

export function cellKey(c: HexCell): string {
  return `${c.q},${c.r}`;
}

export function hasCell(cells: HexCell[], c: HexCell): boolean {
  return cells.some((x) => x.q === c.q && x.r === c.r);
}

export function isAdjacentToCluster(cells: HexCell[], cell: HexCell): boolean {
  if (!cells.length) return true;
  return cells.some((c) =>
    hexNeighbors(c).some((n) => n.q === cell.q && n.r === cell.r),
  );
}

/** Axial hex distance. */
export function hexDistance(a: HexCell, b: HexCell): number {
  return (
    (Math.abs(a.q - b.q) +
      Math.abs(a.q + a.r - b.q - b.r) +
      Math.abs(a.r - b.r)) /
    2
  );
}

/** True when every cell is reachable from every other via neighbor edges. */
export function hexesAreConnected(cells: HexCell[]): boolean {
  if (cells.length <= 1) return true;
  const keySet = new Set(cells.map(cellKey));
  const start = cells[0]!;
  const seen = new Set<string>([cellKey(start)]);
  const queue: HexCell[] = [start];
  while (queue.length) {
    const cur = queue.shift()!;
    for (const n of hexNeighbors(cur)) {
      const k = cellKey(n);
      if (!keySet.has(k) || seen.has(k)) continue;
      seen.add(k);
      queue.push(n);
    }
  }
  return seen.size === cells.length;
}

/** Whether removing `cell` leaves a connected (or empty) cluster. */
export function canRemoveHex(cells: HexCell[], cell: HexCell): boolean {
  if (!hasCell(cells, cell)) return false;
  const next = cells.filter((c) => !(c.q === cell.q && c.r === cell.r));
  return hexesAreConnected(next);
}

const DRAWN_BOUNDARY_TYPES = new Set([
  "radius",
  "square",
  "rectangle",
  "hexagons",
  "polygon",
]);

/** True for freehand / shape study areas (Workflow not supported). Dataset boundaries (`county`, `catalog`) return false. */
export function isDrawnBoundaryType(boundaryType: string | null | undefined): boolean {
  if (!boundaryType) return false;
  return DRAWN_BOUNDARY_TYPES.has(boundaryType);
}

/** Short label for drawn boundary types (Design / Workflow unavailable banner). */
export function drawnBoundaryReasonLabel(
  boundaryType: string | null | undefined,
): string {
  const labels: Record<string, string> = {
    radius: "Radius Study Area",
    square: "Square Study Area",
    rectangle: "Rectangle Study Area",
    hexagons: "Hex Paint Study Area",
    polygon: "Drawn Study Area",
  };
  return labels[boundaryType || ""] || "Drawn Study Area";
}

/** Signed area in longitude/latitude. Positive is counter-clockwise. */
function ringSignedArea(ring: number[][]): number {
  let sum = 0;
  for (let i = 0; i < ring.length - 1; i++) {
    const x1 = ring[i]?.[0] ?? 0;
    const y1 = ring[i]?.[1] ?? 0;
    const x2 = ring[i + 1]?.[0] ?? 0;
    const y2 = ring[i + 1]?.[1] ?? 0;
    sum += x1 * y2 - x2 * y1;
  }
  return sum;
}

/**
 * Study-area rings for the hide-outside mask.
 * The world shell is counter-clockwise, so each hole must be clockwise.
 * A counter-clockwise hole is filled instead, and the basemap under the
 * study area disappears until the layer paints on top.
 */
export function studyAreaMaskHoles(node: unknown): number[][][] {
  return studyAreaOuterRings(node).map((ring) =>
    ringSignedArea(ring) > 0 ? [...ring].reverse() : ring,
  );
}

/** Outer rings from a Polygon / MultiPolygon / Feature / FeatureCollection. */
export function studyAreaOuterRings(node: unknown): number[][][] {
  if (!node || typeof node !== "object") return [];
  const n = node as Record<string, unknown>;
  if (n.type === "FeatureCollection" && Array.isArray(n.features)) {
    return n.features.flatMap((f) => studyAreaOuterRings(f));
  }
  if (n.type === "Feature") return studyAreaOuterRings(n.geometry);
  if (n.type === "GeometryCollection" && Array.isArray(n.geometries)) {
    return n.geometries.flatMap((g) => studyAreaOuterRings(g));
  }
  if (n.type === "Polygon" && Array.isArray(n.coordinates)) {
    const ring = n.coordinates[0];
    return Array.isArray(ring) ? [ring as number[][]] : [];
  }
  if (n.type === "MultiPolygon" && Array.isArray(n.coordinates)) {
    const out: number[][][] = [];
    for (const poly of n.coordinates) {
      const ring = Array.isArray(poly) ? poly[0] : null;
      if (Array.isArray(ring)) out.push(ring as number[][]);
    }
    return out;
  }
  return [];
}
