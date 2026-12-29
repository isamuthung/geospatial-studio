import { NextRequest, NextResponse } from "next/server";

import { apiFetchAuthed } from "@/lib/auth/server-api";

/** POST /api/docs-ai/recommend — AI Candidate recommendations for a folder topic. */
export async function POST(request: NextRequest) {
  const body = await request.json();
  const response = await apiFetchAuthed("/docs-ai/recommend", {
    method: "POST",
    body: JSON.stringify(body),
  });
  const data = await response.json().catch(() => ({}));
  return NextResponse.json(data, { status: response.status });
}
