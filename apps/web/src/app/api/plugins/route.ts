import { NextResponse } from "next/server";

import { apiFetchAuthed } from "@/lib/auth/server-api";

/** GET /api/plugins — catalog plus this user's connection status. No secrets. */
export async function POST(request: Request) {
  const body = await request.text();
  const res = await apiFetchAuthed("/plugins", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body,
  });
  const data = await res.json().catch(() => ({}));
  return NextResponse.json(data, { status: res.status });
}

export async function GET() {
  const res = await apiFetchAuthed("/plugins");
  const data = await res.json().catch(() => ({}));
  return NextResponse.json(data, { status: res.status });
}
