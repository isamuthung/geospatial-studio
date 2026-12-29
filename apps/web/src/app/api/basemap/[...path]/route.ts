import { NextRequest, NextResponse } from "next/server";


/**
 * Same-origin basemap tile proxy (keeps MapLibre canvases untainted for export).
 * Street styles are Esri Light Grey / Dark Grey canvas — no CARTO key or domain list.
 */

const ALLOWED_PREFIXES = [
  "light_all/",
  "light_nolabels/",
  "light_ref/",
  "dark_all/",
  "dark_nolabels/",
  "dark_ref/",
  "rastertiles/voyager/",
  "rastertiles/voyager_nolabels/",
  "terrain/",
  "satellite/",
] as const;

type EsriService =
  | "World_Imagery"
  | "Canvas/World_Light_Gray_Base"
  | "Canvas/World_Light_Gray_Reference"
  | "Canvas/World_Dark_Gray_Base"
  | "Canvas/World_Dark_Gray_Reference"
  | "Elevation/World_Hillshade";

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ path: string[] }> },
) {
  const { path } = await context.params;
  if (!path?.length) {
    return NextResponse.json({ detail: "Missing tile path" }, { status: 400 });
  }

  const decoded = path.join("/");
  if (!ALLOWED_PREFIXES.some((p) => decoded.startsWith(p))) {
    return NextResponse.json({ detail: "Tile path not allowed" }, { status: 400 });
  }
  if (decoded.includes("..") || decoded.includes("//")) {
    return NextResponse.json({ detail: "Invalid tile path" }, { status: 400 });
  }

  const upstream = upstreamTileUrl(decoded);
  if (!upstream) {
    return NextResponse.json({ detail: "Invalid tile path" }, { status: 400 });
  }

  try {
    const res = await fetch(upstream, {
      headers: {
        Accept: "image/png,image/jpeg,image/*",
        "User-Agent": "SpatialIntelligence/1.0",
      },
      next: { revalidate: 86400 },
    });
    if (!res.ok) {
      return NextResponse.json(
        { detail: `Upstream ${res.status}` },
        { status: 502 },
      );
    }
    const buf = await res.arrayBuffer();
    return new NextResponse(buf, {
      status: 200,
      headers: {
        "Content-Type": res.headers.get("Content-Type") || "image/jpeg",
        "Cache-Control": "public, max-age=86400, stale-while-revalidate=604800",
      },
    });
  } catch {
    return NextResponse.json({ detail: "Tile fetch failed" }, { status: 502 });
  }
}

function esriTile(service: EsriService, z: string, x: string, y: string): string {
  const host =
    service.startsWith("Canvas/") || service.startsWith("Elevation/")
      ? "https://services.arcgisonline.com"
      : "https://server.arcgisonline.com";
  return `${host}/ArcGIS/rest/services/${service}/MapServer/tile/${z}/${y}/${x}`;
}

function xyzFrom(path: string, prefix: string): [string, string, string] | null {
  const rest = path.slice(prefix.length);
  const m = rest.match(/^(\d+)\/(\d+)\/(\d+)/);
  if (!m) return null;
  return [m[1], m[2], m[3]];
}

function upstreamTileUrl(path: string): string | null {
  const pairs: [string, EsriService][] = [
    ["light_all/", "Canvas/World_Light_Gray_Base"],
    ["light_nolabels/", "Canvas/World_Light_Gray_Base"],
    ["light_ref/", "Canvas/World_Light_Gray_Reference"],
    ["dark_all/", "Canvas/World_Dark_Gray_Base"],
    ["dark_nolabels/", "Canvas/World_Dark_Gray_Base"],
    ["dark_ref/", "Canvas/World_Dark_Gray_Reference"],
    ["rastertiles/voyager/", "Canvas/World_Light_Gray_Base"],
    ["rastertiles/voyager_nolabels/", "Canvas/World_Light_Gray_Base"],
    ["terrain/", "Elevation/World_Hillshade"],
    ["satellite/", "World_Imagery"],
  ];
  for (const [prefix, service] of pairs) {
    if (!path.startsWith(prefix)) continue;
    const xyz = xyzFrom(path, prefix);
    if (!xyz) return null;
    const [z, x, y] = xyz;
    return esriTile(service, z, x, y);
  }
  return null;
}
