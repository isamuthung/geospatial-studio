import { NextResponse } from "next/server";

import { apiFetchAuthed } from "@/lib/auth/server-api";

export async function GET() {
  const res = await apiFetchAuthed("/storymaps/library");
  const data = await res.json().catch(() => ({ drafts: [], published: [] }));
  return NextResponse.json(data, { status: res.status });
}
