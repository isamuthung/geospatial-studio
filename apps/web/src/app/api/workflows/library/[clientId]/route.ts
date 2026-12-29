import { NextResponse } from "next/server";

import { apiFetchAuthed } from "@/lib/auth/server-api";

type Params = { params: Promise<{ clientId: string }> };

export async function PUT(request: Request, { params }: Params) {
  const { clientId } = await params;
  const body = await request.json();
  const res = await apiFetchAuthed(`/workflows/library/${encodeURIComponent(clientId)}`, {
    method: "PUT",
    body: JSON.stringify(body),
  });
  if (res.status === 204) {
    return new NextResponse(null, { status: 204 });
  }
  const data = await res.json().catch(() => ({ detail: "Failed" }));
  return NextResponse.json(data, { status: res.status });
}

export async function DELETE(_request: Request, { params }: Params) {
  const { clientId } = await params;
  const res = await apiFetchAuthed(`/workflows/library/${encodeURIComponent(clientId)}`, {
    method: "DELETE",
  });
  return new NextResponse(null, { status: res.status === 204 ? 204 : res.status });
}
