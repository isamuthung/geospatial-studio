import { NextRequest, NextResponse } from "next/server";

import { apiFetchAuthed } from "@/lib/auth/server-api";

type Ctx = { params: Promise<{ id: string }> };

/** POST /api/projects/:id/search-ai/suggest-fields */
export async function POST(request: NextRequest, ctx: Ctx) {
  const { id } = await ctx.params;
  const body = await request.json().catch(() => ({}));
  const response = await apiFetchAuthed(
    `/projects/${id}/search-ai/suggest-fields`,
    {
      method: "POST",
      body: JSON.stringify(body),
    },
  );
  const data = await response.json().catch(() => ({}));
  return NextResponse.json(data, { status: response.status });
}
