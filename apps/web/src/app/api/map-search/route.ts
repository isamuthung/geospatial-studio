import { NextRequest, NextResponse } from "next/server";

/** OpenStreetMap Photon suggestions. CARTO basemap tiles do not geocode. */

type PhotonProps = {
  name?: string;
  street?: string;
  housenumber?: string;
  city?: string;
  state?: string;
  county?: string;
  country?: string;
  osm_id?: number | string;
  osm_type?: string;
  osm_key?: string;
  osm_value?: string;
};

type PhotonFeature = {
  geometry?: { coordinates?: [number, number] };
  properties?: PhotonProps;
};

const cache = new Map<string, { at: number; results: PlaceHit[] }>();
const TTL_MS = 5 * 60 * 1000;

export type PlaceHit = {
  title: string;
  detail: string;
  lng: number;
  lat: number;
  zoom: number;
  /** City, county, and other areas can draw a boundary. */
  area: boolean;
  osmType: string | null;
  osmId: string | null;
};

const AREA_VALUES = new Set([
  "city",
  "town",
  "village",
  "hamlet",
  "suburb",
  "neighbourhood",
  "quarter",
  "municipality",
  "county",
  "state",
  "borough",
  "district",
  "administrative",
  "region",
]);

function placeIsArea(key: string | undefined, value: string | undefined): boolean {
  if (key === "boundary") return true;
  return Boolean(value && AREA_VALUES.has(value));
}

function zoomFor(key: string | undefined, value: string | undefined): number {
  if (value === "house" || key === "building") return 16;
  if (key === "highway" || value === "street") return 15;
  if (value === "neighbourhood" || value === "suburb" || value === "quarter") {
    return 14;
  }
  if (value === "village" || value === "hamlet") return 13;
  if (value === "city" || value === "town") return 12;
  if (value === "county") return 9;
  return 14;
}

function present(feature: PhotonFeature): PlaceHit | null {
  const coords = feature.geometry?.coordinates;
  const props = feature.properties || {};
  if (!coords || coords.length < 2) return null;
  const [lng, lat] = coords;
  if (!Number.isFinite(lng) || !Number.isFinite(lat)) return null;
  const street = [props.housenumber, props.street].filter(Boolean).join(" ");
  const title = props.name || street || props.city || props.county || "Place";
  const detail = [
    props.name && street ? street : "",
    props.city && props.city !== title ? props.city : "",
    props.state || "",
  ]
    .filter(Boolean)
    .join(", ");
  const osmType = props.osm_type === "R" || props.osm_type === "W" || props.osm_type === "N"
    ? props.osm_type
    : null;
  const osmId =
    props.osm_id != null && String(props.osm_id).trim()
      ? String(props.osm_id)
      : null;
  return {
    title,
    detail,
    lng,
    lat,
    zoom: zoomFor(props.osm_key, props.osm_value),
    area: placeIsArea(props.osm_key, props.osm_value),
    osmType,
    osmId,
  };
}

export async function GET(request: NextRequest) {
  const q = request.nextUrl.searchParams.get("q")?.trim() || "";
  if (q.length < 1) {
    return NextResponse.json({ results: [] });
  }
  if (q.length > 120) {
    return NextResponse.json({ detail: "Query is too long" }, { status: 400 });
  }
  const west = Number(request.nextUrl.searchParams.get("west"));
  const south = Number(request.nextUrl.searchParams.get("south"));
  const east = Number(request.nextUrl.searchParams.get("east"));
  const north = Number(request.nextUrl.searchParams.get("north"));
  const hasBox = [west, south, east, north].every((n) => Number.isFinite(n));
  const spanOk =
    hasBox && east > west && north > south && east - west < 4 && north - south < 4;
  const biasLat = hasBox ? (south + north) / 2 : null;
  const biasLng = hasBox ? (west + east) / 2 : null;
  const key = [
    q.toLowerCase(),
    biasLat == null ? "" : biasLat.toFixed(2),
    biasLng == null ? "" : biasLng.toFixed(2),
    spanOk ? "box" : "",
  ].join("|");
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) {
    return NextResponse.json({ results: hit.results });
  }

  const url = new URL("https://photon.komoot.io/api/");
  url.searchParams.set("q", q);
  url.searchParams.set("limit", "6");
  url.searchParams.set("lang", "en");
  if (biasLat != null && biasLng != null) {
    url.searchParams.set("lat", String(biasLat));
    url.searchParams.set("lon", String(biasLng));
  }
  if (spanOk) {
    url.searchParams.set("bbox", `${west},${south},${east},${north}`);
  }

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
        { detail: "Place search is unavailable" },
        { status: 502 },
      );
    }
    const body = (await res.json()) as { features?: PhotonFeature[] };
    const seen = new Set<string>();
    const results = (body.features || [])
      .map(present)
      .filter((row): row is PlaceHit => {
        if (!row) return false;
        const key = `${row.title}|${row.lng.toFixed(4)}|${row.lat.toFixed(4)}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
    cache.set(key, { at: Date.now(), results });
    if (cache.size > 200) {
      const oldest = cache.keys().next().value;
      if (oldest) cache.delete(oldest);
    }
    return NextResponse.json({ results });
  } catch {
    return NextResponse.json(
      { detail: "Place search is unavailable" },
      { status: 502 },
    );
  }
}
