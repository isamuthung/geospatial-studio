import { NextRequest, NextResponse } from "next/server";

import { apiFetchAuthed } from "@/lib/auth/server-api";

type Ctx = { params: Promise<{ id: string; layerId: string }> };

export async function POST(request: NextRequest, ctx: Ctx) {
  const { id, layerId } = await ctx.params;
  const body = await request.json().catch(() => ({}));
  const res = await apiFetchAuthed(
    `/projects/${id}/layers/${layerId}/raster-summary`,
    {
      method: "POST",
      body: JSON.stringify(body),
    },
  );
  const data = await res.json().catch(() => ({}));
  return NextResponse.json(data, { status: res.status });
}
