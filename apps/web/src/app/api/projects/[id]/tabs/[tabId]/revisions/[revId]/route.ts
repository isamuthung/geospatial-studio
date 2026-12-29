import { NextRequest, NextResponse } from "next/server";

import { apiFetchAuthed } from "@/lib/auth/server-api";

type Ctx = { params: Promise<{ id: string; tabId: string; revId: string }> };

export async function GET(_request: NextRequest, context: Ctx) {
  const { id, tabId, revId } = await context.params;
  const res = await apiFetchAuthed(
    `/projects/${id}/tabs/${encodeURIComponent(tabId)}/revisions/${revId}`,
  );
  const data = await res.json().catch(() => ({}));
  return NextResponse.json(data, { status: res.status });
}
