/** Client-side CSV header peek + lat/lon column detection (mirrors API). */

const LAT_NAMES = new Set([
  "lat",
  "latitude",
  "y",
  "y_coord",
  "ycoord",
  "point_y",
  "pointy",
  "lat_dd",
  "latitude_dd",
  "latdd",
  "declat",
  "dec_lat",
]);

const LON_NAMES = new Set([
  "lon",
  "lng",
  "long",
  "longitude",
  "x",
  "x_coord",
  "xcoord",
  "point_x",
  "pointx",
  "lon_dd",
  "long_dd",
  "longitude_dd",
  "londd",
  "declon",
  "dec_lon",
  "declong",
]);

function normHeader(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

/** Parse a single CSV line respecting simple quoted fields. */
export function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          cur += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        cur += ch;
      }
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
      continue;
    }
    if (ch === ",") {
      out.push(cur.trim());
      cur = "";
      continue;
    }
    cur += ch;
  }
  out.push(cur.trim());
  return out.filter((c) => c.length > 0);
}

export function detectLatLonColumns(columns: string[]): {
  lat: string | null;
  lon: string | null;
} {
  const byNorm = new Map<string, string>();
  for (const col of columns) {
    const key = normHeader(col);
    if (key && !byNorm.has(key)) byNorm.set(key, col);
  }
  if (byNorm.has("latitude") && byNorm.has("longitude")) {
    return {
      lat: byNorm.get("latitude") || null,
      lon: byNorm.get("longitude") || null,
    };
  }
  if (byNorm.has("lat")) {
    const lon =
      byNorm.get("lon") || byNorm.get("lng") || byNorm.get("long") || null;
    if (lon) return { lat: byNorm.get("lat") || null, lon };
  }
  let lat: string | null = null;
  let lon: string | null = null;
  for (const name of LAT_NAMES) {
    if (byNorm.has(name)) {
      lat = byNorm.get(name) || null;
      break;
    }
  }
  for (const name of LON_NAMES) {
    if (byNorm.has(name)) {
      lon = byNorm.get(name) || null;
      break;
    }
  }
  return { lat, lon };
}

export const CSV_XY_DEGREE_WARNING =
  "Columns named x and y must be decimal degrees (WGS 84), not projected coordinates.";

export function csvXyDegreeWarning(
  latField: string | null | undefined,
  lonField: string | null | undefined,
): string | null {
  const lat = normHeader(latField || "");
  const lon = normHeader(lonField || "");
  if (lat === "x" && lon === "y") return CSV_XY_DEGREE_WARNING;
  if (lat === "y" && lon === "x") return CSV_XY_DEGREE_WARNING;
  return null;
}

export async function peekCsvFile(file: File): Promise<{
  columns: string[];
  suggestedLat: string | null;
  suggestedLon: string | null;
}> {
  const slice = file.slice(0, Math.min(file.size, 256_000));
  const text = await slice.text();
  const firstLine = text.split(/\r?\n/).find((line) => line.trim().length > 0);
  if (!firstLine) {
    throw new Error("CSV has no header row");
  }
  const columns = splitCsvLine(firstLine);
  if (!columns.length) {
    throw new Error("CSV has no usable column headers");
  }
  const { lat, lon } = detectLatLonColumns(columns);
  return { columns, suggestedLat: lat, suggestedLon: lon };
}
