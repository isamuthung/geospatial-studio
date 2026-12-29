import { NextResponse } from "next/server";

import { apiFetchAuthed } from "@/lib/auth/server-api";

type Ctx = { params: Promise<{ slug: string }> };

export async function POST(req: Request, ctx: Ctx) {
  const { slug } = await ctx.params;
  const body = await req.json().catch(() => ({}));
  const res = await apiFetchAuthed(`/map-collections/${slug}/publish`, {
    method: "POST",
    body: JSON.stringify({
      document: body.document ?? body,
      projectId: body.projectId ?? null,
      projectName: body.projectName ?? null,
    }),
  });
  const data = await res.json().catch(() => ({ detail: "Publish failed" }));
  return NextResponse.json(data, { status: res.status });
}
