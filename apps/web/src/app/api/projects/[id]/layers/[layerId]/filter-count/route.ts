import { NextRequest, NextResponse } from "next/server";

import { apiFetchAuthed } from "@/lib/auth/server-api";

type Ctx = { params: Promise<{ id: string; layerId: string }> };

export async function POST(request: NextRequest, context: Ctx) {
  const { id, layerId } = await context.params;
  const body = await request.text();
  const res = await apiFetchAuthed(
    `/projects/${id}/layers/${layerId}/filter-count`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
    },
  );
  const data = await res.json().catch(() => ({}));
  return NextResponse.json(data, { status: res.status });
}
