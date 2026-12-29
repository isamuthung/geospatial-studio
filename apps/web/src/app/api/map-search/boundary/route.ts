import { NextRequest, NextResponse } from "next/server";

/** Boundary polygon for an OpenStreetMap area (city, county, and similar). */

type GeoJsonGeometry = {
  type: string;
  coordinates?: unknown;
};

const cache = new Map<string, { at: number; geometry: GeoJsonGeometry | null }>();
const TTL_MS = 30 * 60 * 1000;

export async function GET(request: NextRequest) {
  const osmType = request.nextUrl.searchParams.get("osmType") || "";
  const osmId = request.nextUrl.searchParams.get("osmId") || "";
  if (!/^[NWR]$/.test(osmType) || !/^\d+$/.test(osmId)) {
    return NextResponse.json({ detail: "Unknown place" }, { status: 400 });
  }
  const key = `${osmType}${osmId}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) {
    return NextResponse.json({ geometry: hit.geometry });
  }

  const url = new URL("https://nominatim.openstreetmap.org/lookup");
  url.searchParams.set("osm_ids", key);
  url.searchParams.set("format", "json");
  url.searchParams.set("polygon_geojson", "1");
  // Small tolerance keeps the coastline on the shore. A coarser value cuts across bays.
  url.searchParams.set("polygon_threshold", "0.00005");

  try {
    const res = await fetch(url, {
      headers: {
        Accept: "application/json",
        "User-Agent": "SpatialIntelligence/1.0 (map place search)",
      },
      cache: "no-store",
    });
    if (!res.ok) {
      return NextResponse.json(
        { detail: "Place boundary is unavailable" },
        { status: 502 },
      );
    }
    const rows = (await res.json()) as { geojson?: GeoJsonGeometry }[];
    const geometry = rows?.[0]?.geojson;
    const usable =
      geometry &&
      (geometry.type === "Polygon" ||
        geometry.type === "MultiPolygon" ||
        geometry.type === "LineString" ||
        geometry.type === "MultiLineString")
        ? geometry
        : null;
    cache.set(key, { at: Date.now(), geometry: usable });
    return NextResponse.json({ geometry: usable });
  } catch {
    return NextResponse.json(
      { detail: "Place boundary is unavailable" },
      { status: 502 },
    );
  }
}
