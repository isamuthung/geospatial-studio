import { NextResponse } from "next/server";

import { apiFetchAuthed } from "@/lib/auth/server-api";

export async function GET() {
  const res = await apiFetchAuthed("/catalog/counties");
  const data = await res.json().catch(() => ({}));
  return NextResponse.json(data, { status: res.status });
}
