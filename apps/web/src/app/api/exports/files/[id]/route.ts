import { NextResponse } from "next/server";

import { apiFetchAuthed } from "@/lib/auth/server-api";

type Ctx = { params: Promise<{ id: string }> };

export async function DELETE(_request: Request, context: Ctx) {
  const { id } = await context.params;
  const res = await apiFetchAuthed(`/exports/files/${id}`, {
    method: "DELETE",
  });
  if (res.status === 204) return new NextResponse(null, { status: 204 });
  const data = await res.json().catch(() => ({ detail: "Delete failed" }));
  return NextResponse.json(data, { status: res.status });
}
