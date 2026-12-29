import { NextRequest, NextResponse } from "next/server";

import { apiFetchAuthed } from "@/lib/auth/server-api";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_request: NextRequest, context: Ctx) {
  const { id } = await context.params;
  const res = await apiFetchAuthed(`/projects/${id}/workspace`);
  const data = await res.json().catch(() => ({}));
  return NextResponse.json(data, { status: res.status });
}

export async function PUT(request: NextRequest, context: Ctx) {
  const { id } = await context.params;
  // Reloading aborts the body. That is not a corrupt save.
  const raw = await request.text();
  if (!raw.trim()) {
    return NextResponse.json(
      { detail: "Workspace save was interrupted." },
      { status: 400 },
    );
  }
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return NextResponse.json(
      { detail: "Workspace save was interrupted." },
      { status: 400 },
    );
  }
  const res = await apiFetchAuthed(`/projects/${id}/workspace`, {
    method: "PUT",
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  return NextResponse.json(data, { status: res.status });
}
