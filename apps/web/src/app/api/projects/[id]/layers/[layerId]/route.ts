import { NextRequest, NextResponse } from "next/server";

import { apiFetchAuthed } from "@/lib/auth/server-api";

type Ctx = { params: Promise<{ id: string; layerId: string }> };

export async function PUT(request: NextRequest, context: Ctx) {
  const { id, layerId } = await context.params;
  const body = await request.text();
  const res = await apiFetchAuthed(
    `/projects/${id}/layers/${layerId}/card-template`,
    { method: "PUT", body },
  );
  const data = await res.json().catch(() => ({}));
  return NextResponse.json(data, { status: res.status });
}

export async function DELETE(_request: NextRequest, context: Ctx) {
  const { id, layerId } = await context.params;
  const res = await apiFetchAuthed(`/projects/${id}/layers/${layerId}`, {
    method: "DELETE",
  });
  if (res.status === 204) {
    return new NextResponse(null, { status: 204 });
  }
  const data = await res.json().catch(() => ({}));
  return NextResponse.json(data, { status: res.status });
}
