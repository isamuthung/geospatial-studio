import { NextRequest, NextResponse } from "next/server";

import { apiFetchAuthed } from "@/lib/auth/server-api";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: NextRequest, context: Context) {
  const { id } = await context.params;
  const body = await request.json();
  const response = await apiFetchAuthed(`/catalog/ai/runs/${id}/review`, {
    method: "POST",
    body: JSON.stringify(body),
  });
  if (response.status === 204) {
    return new NextResponse(null, { status: 204 });
  }
  const data = await response.json().catch(() => ({}));
  return NextResponse.json(data, { status: response.status });
}
