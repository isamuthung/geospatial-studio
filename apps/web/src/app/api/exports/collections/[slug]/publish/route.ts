import { NextResponse } from "next/server";

import { apiFetchAuthed } from "@/lib/auth/server-api";

type Ctx = { params: Promise<{ slug: string }> };

export async function POST(request: Request, context: Ctx) {
  const { slug } = await context.params;
  const body = await request.json().catch(() => ({}));
  const response = await apiFetchAuthed(
    `/exports/collections/${encodeURIComponent(slug)}/publish`,
    { method: "POST", body: JSON.stringify(body) },
  );
  const data = await response
    .json()
    .catch(() => ({ detail: "Collection publish failed" }));
  return NextResponse.json(data, { status: response.status });
}
