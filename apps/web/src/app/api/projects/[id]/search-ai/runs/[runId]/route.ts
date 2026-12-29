import { NextRequest, NextResponse } from "next/server";

import { apiFetchAuthed } from "@/lib/auth/server-api";

type Ctx = { params: Promise<{ id: string; runId: string }> };

/** GET /api/projects/:id/search-ai/runs/:runId */
export async function GET(_request: NextRequest, ctx: Ctx) {
  const { id, runId } = await ctx.params;
  const response = await apiFetchAuthed(
    `/projects/${id}/search-ai/runs/${runId}`,
  );
  const data = await response.json().catch(() => ({}));
  return NextResponse.json(data, { status: response.status });
}
