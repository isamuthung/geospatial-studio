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

export async function GET(request: NextRequest, ctx: Ctx) {
  const { id, layerId, z, x, y } = await ctx.params;
  const tile = y.replace(/\.mvt$/i, "");
  const detail = request.nextUrl.searchParams.get("detail");
  const focus = request.nextUrl.searchParams.get("focus");
  const squares = request.nextUrl.searchParams.get("squares");
  const attr = request.nextUrl.searchParams.get("attr");
  const params = new URLSearchParams();
  if (detail === "1" || detail === "true") params.set("detail", "true");
  if (focus === "1" || focus === "true") params.set("focus", "true");
  if (squares === "1" || squares === "true") params.set("squares", "true");
  // The class field has to reach the tile SQL or every feature paints the plain fill.
  if (attr && /^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(attr)) params.set("attr", attr);
  const query = params.size ? `?${params.toString()}` : "";
  // An empty tile the map reads as "nothing here, try again soon". A slow or
  // dropped upstream (connection reset, tile build timeout) renders as this
  // instead of a console "Failed to fetch (0)", and the map retries on move.
  const emptyTile = () =>
    new NextResponse(null, {
      status: 204,
      headers: { "Cache-Control": "private, max-age=15" },
    });

  // Cap the wait so one slow tile never hangs the connection. The build keeps
  // going server-side and lands in the cache for the next request.
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 25_000);
  let res: Response;
  try {
    res = await apiFetchAuthed(
      `/projects/${id}/layers/${layerId}/tiles/${z}/${x}/${tile}.mvt${query}`,
      { signal: ctl.signal },
    );
  } catch {
    return emptyTile();
  } finally {
    clearTimeout(timer);
  }
  if (res.status === 204 || res.status >= 500) {
    return emptyTile();
  }
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    return NextResponse.json(
      { detail: (data as { detail?: string }).detail || "Tile failed" },
      { status: res.status },
    );
  }
  const body = await res.arrayBuffer();
  return new NextResponse(body, {
    status: 200,
    headers: {
      "Content-Type":
        res.headers.get("content-type") ||
        "application/vnd.mapbox-vector-tile",
      "Cache-Control":
        res.headers.get("cache-control") || "private, max-age=3600",
    },
  });
}
