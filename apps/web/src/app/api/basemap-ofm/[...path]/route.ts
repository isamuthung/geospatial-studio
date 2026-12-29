import { NextRequest, NextResponse } from "next/server";

/**
 * Same-origin OpenFreeMap proxy (vector Positron / Dark).
 * Workspace maps load tiles.openfreemap.org directly; this route remains
 * for any leftover /api/basemap-ofm URLs and optional same-origin snapshots.
 */

const UPSTREAM = "https://tiles.openfreemap.org";

function requestOrigin(request: NextRequest): string {
  const proto =
    request.headers.get("x-forwarded-proto") ||
    request.nextUrl.protocol.replace(":", "") ||
    "http";
  const host =
    request.headers.get("x-forwarded-host") ||
    request.headers.get("host") ||
    request.nextUrl.host;
  return `${proto}://${host}`;
}

function allowed(path: string): boolean {
  if (!path || path.includes("..") || path.includes("//")) return false;
  if (path === "styles/positron" || path === "styles/dark") return true;
  if (path === "planet" || path.startsWith("planet/")) return true;
  if (path.startsWith("fonts/")) return true;
  if (path.startsWith("sprites/")) return true;
  if (path.startsWith("natural_earth/")) return true;
  return false;
}

function contentType(path: string, upstream: string | null): string {
  const fromUpstream = upstream?.split(";")[0]?.trim();
  if (path.startsWith("planet/") && path.endsWith(".pbf")) {
    return "application/vnd.mapbox-vector-tile";
  }
  if (path.startsWith("fonts/") && path.endsWith(".pbf")) {
    return fromUpstream || "application/x-protobuf";
  }
  if (path.endsWith(".png")) return fromUpstream || "image/png";
  if (path.endsWith(".json") || path === "planet" || path.startsWith("styles/")) {
    return "application/json";
  }
  return fromUpstream || "application/octet-stream";
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> },
) {
  const { path } = await context.params;
  const decoded = (path || []).join("/");
  if (!allowed(decoded)) {
    return NextResponse.json({ detail: "Tile path not allowed" }, { status: 400 });
  }

  try {
    const res = await fetch(`${UPSTREAM}/${decoded}`, {
      headers: {
        Accept: "*/*",
        "User-Agent": "SpatialIntelligence/1.0",
      },
      next: { revalidate: decoded === "planet" || decoded.startsWith("styles/") ? 3600 : 86400 },
    });
    if (!res.ok) {
      return NextResponse.json(
        { detail: `Upstream ${res.status}` },
        { status: 502 },
      );
    }
    const type = contentType(decoded, res.headers.get("Content-Type"));
    if (type.includes("json")) {
      const local = `${requestOrigin(request)}/api/basemap-ofm`;
      const text = (await res.text()).replaceAll(UPSTREAM, local);
      return new NextResponse(text, {
        status: 200,
        headers: {
          "Content-Type": "application/json",
          "Cache-Control": "private, no-store",
        },
      });
    }
    const buf = await res.arrayBuffer();
    return new NextResponse(buf, {
      status: 200,
      headers: {
        "Content-Type": type,
        "Cache-Control": "public, max-age=86400, stale-while-revalidate=604800",
      },
    });
  } catch {
    return NextResponse.json({ detail: "Tile fetch failed" }, { status: 502 });
  }
}
