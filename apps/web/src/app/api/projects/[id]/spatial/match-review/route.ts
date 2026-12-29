import { NextResponse } from "next/server";

import { apiFetchAuthed } from "@/lib/auth/server-api";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(req: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  const url = new URL(req.url);
  const qs = url.searchParams.toString();
  const res = await apiFetchAuthed(
    `/projects/${id}/spatial/match-review${qs ? `?${qs}` : ""}`,
  );
  const data = await res.json().catch(() => ({}));
  return NextResponse.json(data, { status: res.status });
}
