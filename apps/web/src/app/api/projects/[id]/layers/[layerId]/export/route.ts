import { NextRequest, NextResponse } from "next/server";

import { apiFetchAuthed } from "@/lib/auth/server-api";

type Ctx = { params: Promise<{ id: string; layerId: string }> };

export async function POST(request: NextRequest, context: Ctx) {
  const { id, layerId } = await context.params;
  const body = await request.text();
  const res = await apiFetchAuthed(`/projects/${id}/layers/${layerId}/export`, {
    method: "POST",
    body,
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    return NextResponse.json(data, { status: res.status });
  }
  const bytes = await res.arrayBuffer();
  const headers = new Headers();
  const type = res.headers.get("content-type");
  const disposition = res.headers.get("content-disposition");
  if (type) headers.set("content-type", type);
  if (disposition) headers.set("content-disposition", disposition);
  return new NextResponse(bytes, { status: res.status, headers });
}
