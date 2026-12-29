/** Lightweight GeoJSON boundary stats (no turf dependency). */

export type BoundaryStats = {
  geometryType: string;
  vertices: number;
  rings: number;
  /** Perimeter / path length in kilometers */
  lengthKm: number;
  /** Polygon area in km² (null for lines / points) */
  areaKm2: number | null;
  bbox: [number, number, number, number] | null;
};

const EARTH_R_KM = 6371.0088;

function asGeom(
  input: unknown,
): { type: string; coordinates: unknown } | null {
  if (!input || typeof input !== "object") return null;
  const g = input as Record<string, unknown>;
  if (typeof g.type === "string" && "coordinates" in g) {
    return { type: g.type, coordinates: g.coordinates };
  }
  if (g.type === "Feature" && g.geometry) return asGeom(g.geometry);
  if (g.type === "FeatureCollection" && Array.isArray(g.features)) {
    const first = g.features[0];
    return asGeom(first);
  }
  return null;
}

function haversineKm(
  lon1: number,
  lat1: number,
  lon2: number,
  lat2: number,
): number {
  const toRad = Math.PI / 180;
  const dLat = (lat2 - lat1) * toRad;
  const dLon = (lon2 - lon1) * toRad;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * toRad) * Math.cos(lat2 * toRad) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_R_KM * Math.asin(Math.min(1, Math.sqrt(a)));
}

function ringLengthKm(ring: number[][]): number {
  let sum = 0;
  for (let i = 1; i < ring.length; i++) {
    const a = ring[i - 1]!;
    const b = ring[i]!;
    if (a.length < 2 || b.length < 2) continue;
    sum += haversineKm(a[0]!, a[1]!, b[0]!, b[1]!);
  }
  return sum;
}

/** Spherical excess area for a closed lon/lat ring (km²). */
function ringAreaKm2(ring: number[][]): number {
  if (ring.length < 3) return 0;
  const toRad = Math.PI / 180;
  let total = 0;
  for (let i = 0; i < ring.length - 1; i++) {
    const a = ring[i]!;
    const b = ring[i + 1]!;
    if (a.length < 2 || b.length < 2) continue;
    total +=
      (b[0]! * toRad - a[0]! * toRad) *
      (2 + Math.sin(a[1]! * toRad) + Math.sin(b[1]! * toRad));
  }
  return Math.abs((total * EARTH_R_KM * EARTH_R_KM) / 2);
}

function walkCoords(
  coords: unknown,
  onPos: (lon: number, lat: number) => void,
): void {
  if (!Array.isArray(coords) || coords.length === 0) return;
  if (typeof coords[0] === "number") {
    onPos(coords[0] as number, coords[1] as number);
    return;
  }
  for (const c of coords) walkCoords(c, onPos);
}

function countRingVertices(ring: number[][]): number {
  if (ring.length < 2) return ring.length;
  const first = ring[0]!;
  const last = ring[ring.length - 1]!;
  const closed =
    first.length >= 2 &&
    last.length >= 2 &&
    first[0] === last[0] &&
    first[1] === last[1];
  return closed ? ring.length - 1 : ring.length;
}

function linePaths(coords: unknown): number[][][] {
  if (!Array.isArray(coords)) return [];
  if (typeof coords[0] === "number") return [[coords as unknown as number[]]];
  if (typeof coords[0]?.[0] === "number") return [coords as number[][]];
  return coords as number[][][];
}

export function computeBoundaryStats(input: unknown): BoundaryStats | null {
  const geom = asGeom(input);
  if (!geom) return null;

  let vertices = 0;
  let rings = 0;
  let lengthKm = 0;
  let areaKm2: number | null = null;
  let minLon = Infinity;
  let minLat = Infinity;
  let maxLon = -Infinity;
  let maxLat = -Infinity;

  walkCoords(geom.coordinates, (lon, lat) => {
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) return;
    minLon = Math.min(minLon, lon);
    minLat = Math.min(minLat, lat);
    maxLon = Math.max(maxLon, lon);
    maxLat = Math.max(maxLat, lat);
  });

  const type = geom.type;
  if (type === "Polygon") {
    const poly = geom.coordinates as number[][][];
    rings = poly.length;
    let area = 0;
    poly.forEach((ring, i) => {
      vertices += countRingVertices(ring);
      lengthKm += ringLengthKm(ring);
      const a = ringAreaKm2(ring);
      area += i === 0 ? a : -a;
    });
    areaKm2 = Math.abs(area);
  } else if (type === "MultiPolygon") {
    const multi = geom.coordinates as number[][][][];
    let area = 0;
    for (const poly of multi) {
      rings += poly.length;
      poly.forEach((ring, i) => {
        vertices += countRingVertices(ring);
        lengthKm += ringLengthKm(ring);
        const a = ringAreaKm2(ring);
        area += i === 0 ? a : -a;
      });
    }
    areaKm2 = Math.abs(area);
  } else if (type === "LineString" || type === "MultiLineString") {
    const paths = linePaths(geom.coordinates);
    rings = paths.length;
    for (const path of paths) {
      vertices += path.length;
      lengthKm += ringLengthKm(path);
    }
  } else if (type === "Point") {
    vertices = 1;
  } else if (type === "MultiPoint") {
    const pts = geom.coordinates as number[][];
    vertices = pts.length;
  } else {
    walkCoords(geom.coordinates, () => {
      vertices += 1;
    });
  }

  const bbox: BoundaryStats["bbox"] =
    Number.isFinite(minLon) && Number.isFinite(minLat)
      ? [minLon, minLat, maxLon, maxLat]
      : null;

  return {
    geometryType: type,
    vertices,
    rings,
    lengthKm,
    areaKm2,
    bbox,
  };
}

export function formatKm(n: number, digits = 2): string {
  if (n >= 100) return `${Math.round(n).toLocaleString()} km`;
  if (n >= 10) return `${n.toFixed(1)} km`;
  if (n >= 1) return `${n.toFixed(digits)} km`;
  return `${Math.round(n * 1000).toLocaleString()} m`;
}

export function formatKm2(n: number): string {
  if (n >= 100) return `${Math.round(n).toLocaleString()} km²`;
  if (n >= 1) return `${n.toFixed(2)} km²`;
  return `${Math.round(n * 1e6).toLocaleString()} m²`;
}
