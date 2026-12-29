import { NextRequest, NextResponse } from "next/server";

import { apiFetchAuthed } from "@/lib/auth/server-api";

/** Statewide polygon clips can run 10–20s; do not let the BFF drop at 30s. */
export const maxDuration = 120;

type Ctx = { params: Promise<{ id: string }> };

export async function POST(request: NextRequest, context: Ctx) {
  const { id } = await context.params;
  const body = await request.json();
  const res = await apiFetchAuthed(`/projects/${id}/layers/clip`, {
    method: "POST",
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  return NextResponse.json(data, { status: res.status });
}
