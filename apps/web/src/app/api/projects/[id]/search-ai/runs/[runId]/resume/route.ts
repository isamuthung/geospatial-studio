import { NextRequest, NextResponse } from "next/server";

import { apiFetchAuthed } from "@/lib/auth/server-api";

type Ctx = { params: Promise<{ id: string; runId: string }> };

/** POST /api/projects/:id/search-ai/runs/:runId/resume */
export async function POST(_request: NextRequest, ctx: Ctx) {
  const { id, runId } = await ctx.params;
  const response = await apiFetchAuthed(
    `/projects/${id}/search-ai/runs/${runId}/resume`,
    { method: "POST" },
  );
  const data = await response.json().catch(() => ({}));
  return NextResponse.json(data, { status: response.status });
}
