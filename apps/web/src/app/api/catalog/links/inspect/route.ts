import { NextRequest, NextResponse } from "next/server";

import { apiFetchAuthed } from "@/lib/auth/server-api";

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({}));
  const res = await apiFetchAuthed("/catalog/links/inspect", {
    method: "POST",
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  return NextResponse.json(data, { status: res.status });
}
