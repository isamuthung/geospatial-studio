import { NextRequest, NextResponse } from "next/server";

import { apiFetchAuthed } from "@/lib/auth/server-api";

type Ctx = { params: Promise<{ id: string; tabId: string }> };

export async function GET(_request: NextRequest, context: Ctx) {
  const { id, tabId } = await context.params;
  const res = await apiFetchAuthed(
    `/projects/${id}/tabs/${encodeURIComponent(tabId)}/revisions`,
  );
  const data = await res.json().catch(() => []);
  return NextResponse.json(data, { status: res.status });
}

export async function POST(request: NextRequest, context: Ctx) {
  const { id, tabId } = await context.params;
  const body = await request.json();
  const res = await apiFetchAuthed(
    `/projects/${id}/tabs/${encodeURIComponent(tabId)}/revisions`,
    { method: "POST", body: JSON.stringify(body) },
  );
  const data = await res.json().catch(() => ({}));
  return NextResponse.json(data, { status: res.status });
}
