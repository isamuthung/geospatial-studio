/** True when a point lies in the study-area polygon. Non-polygon geometry keeps the point. */

function ringContains(lng: number, lat: number, ring: unknown): boolean {
  if (!Array.isArray(ring) || ring.length < 3) return false;
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i];
    const b = ring[j];
    if (!Array.isArray(a) || !Array.isArray(b)) continue;
    const xi = Number(a[0]);
    const yi = Number(a[1]);
    const xj = Number(b[0]);
    const yj = Number(b[1]);
    if (![xi, yi, xj, yj].every(Number.isFinite)) continue;
    const crossed =
      yi > lat !== yj > lat &&
      lng < ((xj - xi) * (lat - yi)) / (yj - yi || Number.EPSILON) + xi;
    if (crossed) inside = !inside;
  }
  return inside;
}

function polygonContains(lng: number, lat: number, coords: unknown): boolean {
  if (!Array.isArray(coords) || !coords.length) return false;
  if (!ringContains(lng, lat, coords[0])) return false;
  for (let i = 1; i < coords.length; i += 1) {
    if (ringContains(lng, lat, coords[i])) return false;
  }
  return true;
}

export function studyContainsLngLat(
  lng: number,
  lat: number,
  study: unknown,
): boolean {
  let sawPolygon = false;
  let inside = false;
  const visit = (node: unknown) => {
    if (!node || typeof node !== "object" || inside) return;
    if (Array.isArray(node)) return;
    const rec = node as {
      type?: unknown;
      coordinates?: unknown;
      geometry?: unknown;
      features?: unknown;
      geometries?: unknown;
    };
    if (rec.type === "Polygon") {
      sawPolygon = true;
      if (polygonContains(lng, lat, rec.coordinates)) inside = true;
      return;
    }
    if (rec.type === "MultiPolygon" && Array.isArray(rec.coordinates)) {
      sawPolygon = true;
      for (const poly of rec.coordinates) {
        if (polygonContains(lng, lat, poly)) {
          inside = true;
          return;
        }
      }
      return;
    }
    if (rec.geometry) visit(rec.geometry);
    if (Array.isArray(rec.features)) {
      for (const feature of rec.features) visit(feature);
    }
    if (Array.isArray(rec.geometries)) {
      for (const geometry of rec.geometries) visit(geometry);
    }
  };
  visit(study);
  return sawPolygon ? inside : true;
}
