import { NextResponse } from "next/server";

import { apiFetchAuthed } from "@/lib/auth/server-api";

type Ctx = { params: Promise<{ id: string; jobId: string }> };

export async function GET(_request: Request, context: Ctx) {
  const { id, jobId } = await context.params;
  const res = await apiFetchAuthed(
    `/projects/${id}/services/microsoft-buildings/${jobId}`,
  );
  const data = await res.json().catch(() => ({}));
  return NextResponse.json(data, { status: res.status });
}
