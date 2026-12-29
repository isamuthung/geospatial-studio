import { NextResponse } from "next/server";

import { apiFetchAuthed } from "@/lib/auth/server-api";

type Ctx = { params: Promise<{ id: string; layerId: string }> };

export async function GET(_request: Request, context: Ctx) {
  const { id, layerId } = await context.params;
  const res = await apiFetchAuthed(
    `/projects/${id}/layers/${layerId}/coordinate-info`,
  );
  const data = await res.json().catch(() => ({}));
  return NextResponse.json(data, { status: res.status });
}
