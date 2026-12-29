import { NextResponse } from "next/server";

import { apiFetchAuthed } from "@/lib/auth/server-api";

export async function GET(request: Request) {
  const query = new URL(request.url).search;
  const res = await apiFetchAuthed(`/exports/library${query}`);
  const data = await res.json().catch(() => ({ detail: "Failed" }));
  return NextResponse.json(data, { status: res.status });
}
