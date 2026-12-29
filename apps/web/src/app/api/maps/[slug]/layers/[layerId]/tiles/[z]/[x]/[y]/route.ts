import { NextResponse } from "next/server";

import { apiFetchAuthed } from "@/lib/auth/server-api";

type Ctx = {
  params: Promise<{
    slug: string;
    layerId: string;
    z: string;
    x: string;
    y: string;
  }>;
};

export async function GET(req: Request, ctx: Ctx) {
  const { slug, layerId, z, x, y } = await ctx.params;
  const tileY = y.replace(/\.mvt$/i, "");
  const query = new URL(req.url).search;
  const path = `/maps/${slug}/layers/${layerId}/tiles/${z}/${x}/${tileY}.mvt${query}`;
  const res = await apiFetchAuthed(path);
  if (res.status === 204) return new NextResponse(null, { status: 204 });
  const body = await res.arrayBuffer();
  const headers = new Headers();
  const type = res.headers.get("content-type");
  if (type) headers.set("content-type", type);
  return new NextResponse(body, { status: res.status, headers });
}
