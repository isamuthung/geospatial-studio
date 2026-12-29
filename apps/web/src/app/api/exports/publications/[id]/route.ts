import { NextResponse } from "next/server";

import { apiFetchAuthed } from "@/lib/auth/server-api";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_request: Request, context: Ctx) {
  const { id } = await context.params;
  const res = await apiFetchAuthed(`/exports/publications/${id}`);
  const data = await res.json().catch(() => ({ detail: "Failed" }));
  return NextResponse.json(data, { status: res.status });
}

export async function PATCH(request: Request, context: Ctx) {
  const { id } = await context.params;
  const body = await request.json().catch(() => ({}));
  const res = await apiFetchAuthed(`/exports/publications/${id}`, {
    method: "PATCH",
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({ detail: "Update failed" }));
  return NextResponse.json(data, { status: res.status });
}

export async function DELETE(_request: Request, context: Ctx) {
  const { id } = await context.params;
  const res = await apiFetchAuthed(`/exports/publications/${id}`, {
    method: "DELETE",
  });
  if (res.status === 204) return new NextResponse(null, { status: 204 });
  const data = await res.json().catch(() => ({ detail: "Delete failed" }));
  return NextResponse.json(data, { status: res.status });
}
