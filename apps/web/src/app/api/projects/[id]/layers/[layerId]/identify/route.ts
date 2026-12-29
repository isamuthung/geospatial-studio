import { NextRequest, NextResponse } from "next/server";

import { apiFetchAuthed } from "@/lib/auth/server-api";

type Ctx = { params: Promise<{ id: string; layerId: string }> };

export async function GET(request: NextRequest, context: Ctx) {
  const { id, layerId } = await context.params;
  const qs = request.nextUrl.search;
  const res = await apiFetchAuthed(
    `/projects/${id}/layers/${layerId}/identify${qs}`,
  );
  const data = await res.json().catch(() => ({}));
  return NextResponse.json(data, { status: res.status });
}
