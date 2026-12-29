import { NextRequest, NextResponse } from "next/server";

import { apiFetchAuthed } from "@/lib/auth/server-api";

type Ctx = { params: Promise<{ id: string }> };

/** GET /api/projects/:id/usage — this project's burn + account remaining. */
export async function GET(_request: NextRequest, ctx: Ctx) {
  const { id } = await ctx.params;
  const res = await apiFetchAuthed(`/projects/${id}/usage`);
  const data = await res.json().catch(() => ({}));
  return NextResponse.json(data, { status: res.status });
}
