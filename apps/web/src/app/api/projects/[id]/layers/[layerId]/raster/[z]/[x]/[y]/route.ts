import { NextRequest, NextResponse } from "next/server";

import { apiFetchAuthed } from "@/lib/auth/server-api";

type Ctx = {
  params: Promise<{
    id: string;
    layerId: string;
    z: string;
    x: string;
    y: string;
  }>;
};

// 1×1 transparent PNG. A raster source has to decode an image; an empty
// body or a JSON error becomes "Failed to fetch" in the map overlay.
const TRANSPARENT_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==",
  "base64",
);

function emptyRasterTile() {
  return new NextResponse(TRANSPARENT_PNG, {
    status: 200,
    headers: {
      "Content-Type": "image/png",
      "Cache-Control": "private, max-age=15",
    },
  });
}

export async function GET(request: NextRequest, ctx: Ctx) {
  const { id, layerId, z, x, y } = await ctx.params;
  const tile = y.replace(/\.png$/i, "");
  const mode = request.nextUrl.searchParams.get("mode");
  const ramp = request.nextUrl.searchParams.get("ramp");
  const params = new URLSearchParams();
  if (mode === "wide") params.set("mode", "wide");
  if (ramp === "terrain" || ramp === "fuel-family") params.set("ramp", ramp);
  const qs = params.toString();
  const query = qs ? `?${qs}` : "";
  // Same cap as vector tiles. A slow or dropped upstream answers as a
  // transparent image, and the map asks again after the short cache.
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 25_000);
  let res: Response;
  try {
    res = await apiFetchAuthed(
      `/projects/${id}/layers/${layerId}/raster/${z}/${x}/${tile}${query}`,
      { signal: ctl.signal },
    );
  } catch {
    return emptyRasterTile();
  } finally {
    clearTimeout(timer);
  }
  if (res.status === 204 || res.status >= 500) {
    return emptyRasterTile();
  }
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    return NextResponse.json(
      { detail: (data as { detail?: string }).detail || "Tile failed" },
      { status: res.status },
    );
  }
  let body: ArrayBuffer;
  try {
    body = await res.arrayBuffer();
  } catch {
    return emptyRasterTile();
  }
  if (body.byteLength < 8) return emptyRasterTile();
  return new NextResponse(body, {
    status: 200,
    headers: {
      "Content-Type": res.headers.get("content-type") || "image/png",
      "Cache-Control":
        res.headers.get("cache-control") || "private, max-age=3600",
    },
  });
}
