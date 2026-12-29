import { NextResponse } from "next/server";

import { apiFetchAuthed } from "@/lib/auth/server-api";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_request: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  const res = await apiFetchAuthed(`/exports/library/${id}/content`);
  const data = await res.json().catch(() => ({ detail: "Failed" }));
  return NextResponse.json(data, { status: res.status });
}
