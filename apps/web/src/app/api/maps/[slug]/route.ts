import { NextResponse } from "next/server";

import { apiFetchAuthed } from "@/lib/auth/server-api";

type Ctx = { params: Promise<{ slug: string }> };

export async function GET(req: Request, ctx: Ctx) {
  const { slug } = await ctx.params;
  const query = new URL(req.url).search;
  const res = await apiFetchAuthed(`/maps/${slug}${query}`);
  const data = await res.json().catch(() => ({ detail: "Not found" }));
  return NextResponse.json(data, { status: res.status });
}
