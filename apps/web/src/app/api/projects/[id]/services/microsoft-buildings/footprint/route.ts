import { NextRequest, NextResponse } from "next/server";

import { apiFetchAuthed } from "@/lib/auth/server-api";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(request: NextRequest, context: Ctx) {
  const { id } = await context.params;
  const layerId = request.nextUrl.searchParams.get("layerId") || "";
  const res = await apiFetchAuthed(
    `/projects/${id}/services/microsoft-buildings/footprint?layerId=${encodeURIComponent(layerId)}`,
  );
  const data = await res.json().catch(() => ({ type: "FeatureCollection", features: [] }));
  return NextResponse.json(data, { status: res.status });
}
