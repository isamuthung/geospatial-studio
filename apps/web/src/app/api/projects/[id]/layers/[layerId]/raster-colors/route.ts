import { NextRequest, NextResponse } from "next/server";

import { apiFetchAuthed } from "@/lib/auth/server-api";

type Ctx = { params: Promise<{ id: string; layerId: string }> };

export async function GET(_request: NextRequest, context: Ctx) {
  const { id, layerId } = await context.params;
  const res = await apiFetchAuthed(
    `/projects/${id}/layers/${layerId}/raster-colors`,
  );
  const data = await res.json().catch(() => ({}));
  return NextResponse.json(data, { status: res.status });
}
