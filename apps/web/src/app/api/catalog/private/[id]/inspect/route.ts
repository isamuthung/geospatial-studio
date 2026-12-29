import { NextRequest, NextResponse } from "next/server";

import { apiFetchAuthed } from "@/lib/auth/server-api";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(request: NextRequest, ctx: Ctx) {
  const { id } = await ctx.params;
  const limit = request.nextUrl.searchParams.get("limit") || "200";
  const res = await apiFetchAuthed(
    `/catalog/private/${id}/inspect?limit=${encodeURIComponent(limit)}`,
  );
  const data = await res.json().catch(() => ({}));
  return NextResponse.json(data, { status: res.status });
}
