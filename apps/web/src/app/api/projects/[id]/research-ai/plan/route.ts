import { NextRequest, NextResponse } from "next/server";

import { apiFetchAuthed } from "@/lib/auth/server-api";

export const maxDuration = 60;

type Ctx = { params: Promise<{ id: string }> };

/** POST /api/projects/:id/research-ai/plan — decompose prompt into search facets. */
export async function POST(request: NextRequest, ctx: Ctx) {
  const { id } = await ctx.params;
  const body = await request.json().catch(() => ({}));
  const response = await apiFetchAuthed(`/projects/${id}/research-ai/plan`, {
    method: "POST",
    body: JSON.stringify(body),
  });
  const data = await response.json().catch(() => ({}));
  return NextResponse.json(data, { status: response.status });
}
