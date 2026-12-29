import { NextRequest, NextResponse } from "next/server";

import { apiFetchAuthed } from "@/lib/auth/server-api";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_request: NextRequest, context: Ctx) {
  const { id } = await context.params;
  const res = await apiFetchAuthed(`/admin/catalog/${id}`);
  const data = await res.json().catch(() => ({}));
  return NextResponse.json(data, { status: res.status });
}

export async function PUT(request: NextRequest, context: Ctx) {
  const { id } = await context.params;
  const body = await request.json();
  const res = await apiFetchAuthed(`/admin/catalog/${id}`, {
    method: "PUT",
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  return NextResponse.json(data, { status: res.status });
}

export async function PATCH(request: NextRequest, context: Ctx) {
  return PUT(request, context);
}

export async function DELETE(_request: NextRequest, context: Ctx) {
  const { id } = await context.params;
  const res = await apiFetchAuthed(`/admin/catalog/${id}`, { method: "DELETE" });
  if (res.status === 204) return new NextResponse(null, { status: 204 });
  const data = await res.json().catch(() => ({}));
  return NextResponse.json(data, { status: res.status });
}
