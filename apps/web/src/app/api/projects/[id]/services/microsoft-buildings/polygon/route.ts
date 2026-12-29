import { NextRequest, NextResponse } from "next/server";

import { apiFetchAuthed } from "@/lib/auth/server-api";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(request: NextRequest, context: Ctx) {
  const { id } = await context.params;
  const layerId = request.nextUrl.searchParams.get("layerId") || "";
  const offset = request.nextUrl.searchParams.get("offset") || "0";
  const res = await apiFetchAuthed(
    `/projects/${id}/services/microsoft-buildings/polygon?layerId=${encodeURIComponent(layerId)}&offset=${encodeURIComponent(offset)}`,
  );
  const data = await res.json().catch(() => ({}));
  return NextResponse.json(data, { status: res.status });
}
