import { NextResponse } from "next/server";

import { apiFetchAuthed } from "@/lib/auth/server-api";

type Ctx = { params: Promise<{ id: string; jobId: string }> };

export async function POST(request: Request, context: Ctx) {
  const { id, jobId } = await context.params;
  const body = await request.text();
  const res = await apiFetchAuthed(
    `/projects/${id}/services/microsoft-buildings/${jobId}/control`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
    },
  );
  const data = await res.json().catch(() => ({}));
  return NextResponse.json(data, { status: res.status });
}
