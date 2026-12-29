import { NextResponse } from "next/server";

import { apiFetchAuthed } from "@/lib/auth/server-api";

type Context = { params: Promise<{ id: string }> };

export async function POST(_request: Request, context: Context) {
  const { id } = await context.params;
  const response = await apiFetchAuthed(
    `/admin/catalog/${id}/ingest-prep/run`,
    { method: "POST" },
  );
  const data = await response.json().catch(() => ({}));
  return NextResponse.json(data, { status: response.status });
}
