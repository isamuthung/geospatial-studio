import { NextResponse } from "next/server";

import { apiFetchAuthed } from "@/lib/auth/server-api";

type Ctx = { params: Promise<{ slug: string }> };

export async function GET(_req: Request, ctx: Ctx) {
  const { slug } = await ctx.params;
  const res = await apiFetchAuthed(`/map-collections/${slug}`);
  const data = await res.json().catch(() => ({ detail: "Not found" }));
  return NextResponse.json(data, { status: res.status });
}
