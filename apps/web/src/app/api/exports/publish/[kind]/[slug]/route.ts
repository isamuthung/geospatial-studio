import { NextResponse } from "next/server";

import { apiFetchAuthed } from "@/lib/auth/server-api";

type Ctx = { params: Promise<{ kind: string; slug: string }> };

export async function POST(request: Request, context: Ctx) {
  const { kind, slug } = await context.params;
  const body = await request.json().catch(() => ({}));
  const res = await apiFetchAuthed(
    `/exports/publications/${encodeURIComponent(kind)}/${encodeURIComponent(slug)}/publish`,
    { method: "POST", body: JSON.stringify(body) },
  );
  const data = await res.json().catch(() => ({ detail: "Publish failed" }));
  return NextResponse.json(data, { status: res.status });
}
