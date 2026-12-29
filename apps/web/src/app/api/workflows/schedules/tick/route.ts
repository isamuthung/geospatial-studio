import { NextResponse } from "next/server";

import { apiFetchAuthed } from "@/lib/auth/server-api";

export async function POST() {
  const res = await apiFetchAuthed("/workflows/schedules/tick", {
    method: "POST",
  });
  const data = await res.json().catch(() => ({ detail: "Failed" }));
  return NextResponse.json(data, { status: res.status });
}
