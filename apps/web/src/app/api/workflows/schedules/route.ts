import { NextResponse } from "next/server";

import { apiFetchAuthed } from "@/lib/auth/server-api";

export async function GET() {
  const res = await apiFetchAuthed("/workflows/schedules");
  const data = await res.json().catch(() => ({ detail: "Failed" }));
  return NextResponse.json(data, { status: res.status });
}
