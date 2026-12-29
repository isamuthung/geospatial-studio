import { NextRequest, NextResponse } from "next/server";

import { apiFetchAuthed } from "@/lib/auth/server-api";

export async function POST(request: NextRequest) {
  const limit = request.nextUrl.searchParams.get("limit") || "20";
  const res = await apiFetchAuthed(
    `/admin/catalog/live-refresh?limit=${encodeURIComponent(limit)}`,
    { method: "POST" },
  );
  const data = await res.json().catch(() => ({}));
  return NextResponse.json(data, { status: res.status });
}
