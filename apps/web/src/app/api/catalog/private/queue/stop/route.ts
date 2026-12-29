import { NextResponse } from "next/server";

import { apiFetchAuthed } from "@/lib/auth/server-api";

export async function POST() {
  const response = await apiFetchAuthed("/catalog/private/queue/stop", {
    method: "POST",
  });
  const data = await response.json().catch(() => ({}));
  return NextResponse.json(data, { status: response.status });
}
