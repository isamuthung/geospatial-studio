import { NextResponse } from "next/server";

import { apiFetchAuthed } from "@/lib/auth/server-api";

type Ctx = { params: Promise<{ id: string; layerId: string }> };

export async function POST(_req: Request, ctx: Ctx) {
  const { id, layerId } = await ctx.params;
  const res = await apiFetchAuthed(
    `/projects/${id}/layers/${layerId}/derive-step`,
    { method: "POST" },
  );
  const data = await res.json().catch(() => ({}));
  return NextResponse.json(data, { status: res.status });
}
