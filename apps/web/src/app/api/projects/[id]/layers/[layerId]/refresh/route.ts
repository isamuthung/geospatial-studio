import { NextRequest, NextResponse } from "next/server";

import { apiFetchAuthed } from "@/lib/auth/server-api";

/** Live catalog refresh + re-clip can pull ArcGIS and rewrite the clip. */
export const maxDuration = 120;

type Ctx = { params: Promise<{ id: string; layerId: string }> };

export async function POST(_request: NextRequest, context: Ctx) {
  const { id, layerId } = await context.params;
  const res = await apiFetchAuthed(
    `/projects/${id}/layers/${layerId}/refresh`,
    { method: "POST" },
  );
  const data = await res.json().catch(() => ({}));
  return NextResponse.json(data, { status: res.status });
}