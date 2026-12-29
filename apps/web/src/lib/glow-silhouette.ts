/**
 * Glow as a rim on the outline.
 * A band is stroked around the combined edge, the polygon interior is cut
 * away, and that rim is blurred once. The middle of the shape stays the fill.
 * Overlaps stay one even edge.
 */

import type { Geometry } from "geojson";

import type { GlowSilhouetteStyle } from "@/lib/layer-symbology";

export type GlowLine = {
  coords: number[];
  minLng: number;
  minLat: number;
  maxLng: number;
  maxLat: number;
};

export type GlowShape = {
  rings: GlowLine[];
};

export type GlowPaths = {
  lines: GlowLine[];
  shapes: GlowShape[];
  points: number[];
};

export function emptyGlowPaths(): GlowPaths {
  return { lines: [], shapes: [], points: [] };
}

type GlowFeature = {
  id?: unknown;
  geometry?: Geometry | null;
};

export function pixelToleranceDegrees(zoom: number): number {
  const z = Number.isFinite(zoom) ? zoom : 3;
  const degPerPx = 360 / (256 * 2 ** z);
  const px = z < 8 ? 3.2 : z < 12 ? 2 : 1.15;
  return degPerPx * px;
}

/**
 * `spread` is how far the rim extends outside the boundary, in CSS pixels.
 * The stroke is centered, then the polygon interior is cut away, so only that
 * outside band remains. A short feather softens it. Closer zoom keeps the rim
 * and adds a little feather so joins stay smooth.
 */
export function glowFeather(
  zoom: number,
  spread: number,
  blur: number,
): { core: number; feather: number } {
  const t = Math.max(0, Math.min(1, (zoom - 5) / 11));
  const reach = Math.max(4, spread) * (1 - t * 0.08);
  return {
    core: reach * 2,
    feather: Math.max(3, Math.min(8, blur * (1 + t * 0.2))),
  };
}

function pushDecimated(
  out: number[],
  lng: number,
  lat: number,
  tol: number,
  cosLat: number,
) {
  if (!Number.isFinite(lng) || !Number.isFinite(lat)) return;
  const n = out.length;
  if (n < 2) {
    out.push(lng, lat);
    return;
  }
  const dx = (lng - out[n - 2]) / Math.max(cosLat, 0.2);
  const dy = lat - out[n - 1];
  if (dx * dx + dy * dy >= tol * tol) out.push(lng, lat);
}

function buildLine(coords: number[][], tol: number, close: boolean): GlowLine | null {
  if (!coords || coords.length < 2) return null;
  const flat: number[] = [];
  const lat0 = Number(coords[0]?.[1]);
  const cosLat = Math.cos(((Number.isFinite(lat0) ? lat0 : 0) * Math.PI) / 180);
  for (const pair of coords) {
    if (!pair) continue;
    pushDecimated(flat, Number(pair[0]), Number(pair[1]), tol, cosLat);
    if (flat.length > 20000) break;
  }
  if (flat.length < 4) return null;
  if (close) {
    const lng = flat[0];
    const lat = flat[1];
    const n = flat.length;
    if (flat[n - 2] !== lng || flat[n - 1] !== lat) flat.push(lng, lat);
  }
  let minLng = Infinity;
  let minLat = Infinity;
  let maxLng = -Infinity;
  let maxLat = -Infinity;
  for (let i = 0; i < flat.length; i += 2) {
    const lng = flat[i];
    const lat = flat[i + 1];
    if (lng < minLng) minLng = lng;
    if (lat < minLat) minLat = lat;
    if (lng > maxLng) maxLng = lng;
    if (lat > maxLat) maxLat = lat;
  }
  return { coords: flat, minLng, minLat, maxLng, maxLat };
}

function addLine(paths: GlowPaths, coords: number[][], tol: number) {
  const line = buildLine(coords, tol, false);
  if (line) paths.lines.push(line);
}

function addShape(paths: GlowPaths, rings: number[][][], tol: number) {
  const built: GlowLine[] = [];
  for (const ring of rings) {
    const line = buildLine(ring, tol, true);
    if (line) built.push(line);
  }
  if (built.length) paths.shapes.push({ rings: built });
}

function addPoint(paths: GlowPaths, pair: number[]) {
  const lng = Number(pair?.[0]);
  const lat = Number(pair?.[1]);
  if (!Number.isFinite(lng) || !Number.isFinite(lat)) return;
  paths.points.push(lng, lat);
}

function walk(paths: GlowPaths, geom: Geometry | null | undefined, tol: number) {
  if (!geom) return;
  switch (geom.type) {
    case "Point":
      addPoint(paths, geom.coordinates as number[]);
      return;
    case "MultiPoint":
      for (const pair of geom.coordinates) addPoint(paths, pair as number[]);
      return;
    case "LineString":
      addLine(paths, geom.coordinates as number[][], tol);
      return;
    case "MultiLineString":
      for (const line of geom.coordinates) addLine(paths, line as number[][], tol);
      return;
    case "Polygon":
      addShape(paths, geom.coordinates as number[][][], tol);
      return;
    case "MultiPolygon":
      for (const poly of geom.coordinates) addShape(paths, poly as number[][][], tol);
      return;
    case "GeometryCollection":
      for (const child of geom.geometries) walk(paths, child, tol);
      return;
    default:
      return;
  }
}

export function collectGlowPaths(features: GlowFeature[], zoom: number): GlowPaths {
  const paths = emptyGlowPaths();
  const tol = pixelToleranceDegrees(zoom);
  const seen = new Set<string>();
  for (const feature of features) {
    if (feature.id != null && feature.id !== "") {
      const key = String(feature.id);
      if (seen.has(key)) continue;
      seen.add(key);
    }
    walk(paths, feature.geometry, tol);
    if (paths.lines.length + paths.shapes.length > 8000) break;
  }
  return paths;
}

export function lineOutsideView(
  line: GlowLine,
  west: number,
  south: number,
  east: number,
  north: number,
): boolean {
  if (west > east) return false;
  return (
    line.maxLng < west ||
    line.minLng > east ||
    line.maxLat < south ||
    line.minLat > north
  );
}

export function drawGlowSilhouette(
  out: CanvasRenderingContext2D,
  mask: CanvasRenderingContext2D,
  paths: GlowPaths,
  project: (lng: number, lat: number) => { x: number; y: number } | null,
  style: GlowSilhouetteStyle,
  zoom: number,
  cssWidth: number,
  cssHeight: number,
  dpr: number,
  view?: { west: number; south: number; east: number; north: number },
) {
  const { core, feather } = glowFeather(zoom, style.spread, style.blur);
  const width = Math.max(1, Math.round(cssWidth * dpr));
  const height = Math.max(1, Math.round(cssHeight * dpr));
  const outCanvas = out.canvas;
  const maskCanvas = mask.canvas;
  if (outCanvas.width !== width || outCanvas.height !== height) {
    outCanvas.width = width;
    outCanvas.height = height;
  }
  if (maskCanvas.width !== width || maskCanvas.height !== height) {
    maskCanvas.width = width;
    maskCanvas.height = height;
  }
  mask.setTransform(dpr, 0, 0, dpr, 0, 0);
  mask.clearRect(0, 0, cssWidth, cssHeight);
  mask.lineCap = "round";
  mask.lineJoin = "round";
  mask.strokeStyle = "#fff";
  mask.fillStyle = "#fff";
  mask.lineWidth = core;
  const margin = feather + core + 8;
  const reach = core / 2;
  const trace = (into: Path2D, coords: number[]) => {
    let started = false;
    for (let i = 0; i < coords.length; i += 2) {
      const pt = project(coords[i], coords[i + 1]);
      if (!pt) continue;
      if (!started) {
        into.moveTo(pt.x, pt.y);
        started = true;
      } else {
        into.lineTo(pt.x, pt.y);
      }
    }
    return started;
  };
  if (style.lines) {
    const padLng = view ? Math.max(0.02, (view.east - view.west) * 0.08) : 0;
    const padLat = view ? Math.max(0.02, (view.north - view.south) * 0.08) : 0;
    const stroke = new Path2D();
    const visible = (line: GlowLine) =>
      !view ||
      !lineOutsideView(
        line,
        view.west - padLng,
        view.south - padLat,
        view.east + padLng,
        view.north + padLat,
      );
    for (const line of paths.lines) {
      if (!visible(line)) continue;
      trace(stroke, line.coords);
    }
    for (const shape of paths.shapes ?? []) {
      if (!shape.rings.some(visible)) continue;
      for (const ring of shape.rings) trace(stroke, ring.coords);
    }
    mask.stroke(stroke);
    mask.globalCompositeOperation = "destination-out";
    for (const shape of paths.shapes ?? []) {
      if (!shape.rings.some(visible)) continue;
      const fill = new Path2D();
      let any = false;
      for (const ring of shape.rings) {
        if (trace(fill, ring.coords)) any = true;
      }
      if (any) mask.fill(fill, "evenodd");
    }
    mask.globalCompositeOperation = "source-over";
  }
  if (style.points && paths.points.length) {
    const radius = style.pointRadius + reach;
    mask.beginPath();
    const kept: { x: number; y: number }[] = [];
    for (let i = 0; i < paths.points.length; i += 2) {
      const pt = project(paths.points[i], paths.points[i + 1]);
      if (!pt) continue;
      if (
        pt.x < -margin ||
        pt.y < -margin ||
        pt.x > cssWidth + margin ||
        pt.y > cssHeight + margin
      ) {
        continue;
      }
      kept.push(pt);
      mask.moveTo(pt.x + radius, pt.y);
      mask.arc(pt.x, pt.y, radius, 0, Math.PI * 2);
    }
    mask.fill();
    if (style.pointRadius > 0 && kept.length) {
      mask.globalCompositeOperation = "destination-out";
      mask.beginPath();
      for (const pt of kept) {
        mask.moveTo(pt.x + style.pointRadius, pt.y);
        mask.arc(pt.x, pt.y, style.pointRadius, 0, Math.PI * 2);
      }
      mask.fill();
      mask.globalCompositeOperation = "source-over";
    }
  }
  out.setTransform(dpr, 0, 0, dpr, 0, 0);
  out.clearRect(0, 0, cssWidth, cssHeight);
  out.save();
  out.filter = `blur(${feather}px)`;
  out.drawImage(maskCanvas, 0, 0, cssWidth, cssHeight);
  out.filter = "none";
  out.globalCompositeOperation = "source-in";
  out.globalAlpha = Math.max(0, Math.min(1, style.opacity));
  out.fillStyle = style.color || "#93c5fd";
  out.fillRect(0, 0, cssWidth, cssHeight);
  out.restore();
}
