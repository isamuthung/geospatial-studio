import { NextRequest, NextResponse } from "next/server";

import { apiFetchAuthed } from "@/lib/auth/server-api";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_request: NextRequest, ctx: Ctx) {
  const { id } = await ctx.params;
  const res = await apiFetchAuthed(`/auth/avatars/${encodeURIComponent(id)}`);
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    return NextResponse.json(
      { detail: (data as { detail?: string }).detail || "Not found" },
      { status: res.status },
    );
  }
  const body = await res.arrayBuffer();
  return new NextResponse(body, {
    status: 200,
    headers: {
      "Content-Type": res.headers.get("content-type") || "image/png",
      "Cache-Control": "private, max-age=300",
    },
  });
}
