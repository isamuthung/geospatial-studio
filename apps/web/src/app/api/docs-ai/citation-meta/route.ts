import { NextRequest, NextResponse } from "next/server";

import { apiFetchAuthed } from "@/lib/auth/server-api";

export const maxDuration = 30;

/** POST /api/docs-ai/citation-meta — author / year / site / title for a URL. */
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({}));
  const response = await apiFetchAuthed("/docs-ai/citation-meta", {
    method: "POST",
    body: JSON.stringify(body),
  });
  const data = await response.json().catch(() => ({}));
  return NextResponse.json(data, { status: response.status });
}
