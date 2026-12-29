import { NextRequest, NextResponse } from "next/server";

import { apiFetchAuthed } from "@/lib/auth/server-api";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(request: NextRequest, context: Ctx) {
  const { id } = await context.params;
  const limit = request.nextUrl.searchParams.get("limit") || "5";
  const res = await apiFetchAuthed(
    `/admin/catalog/${id}/preview?limit=${encodeURIComponent(limit)}`,
  );
  const data = await res.json().catch(() => ({}));
  return NextResponse.json(data, { status: res.status });
}
