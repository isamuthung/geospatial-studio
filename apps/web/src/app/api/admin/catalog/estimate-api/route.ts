import { NextResponse } from "next/server";

import { apiFetchAuthed } from "@/lib/auth/server-api";

export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));
  const res = await apiFetchAuthed("/admin/catalog/estimate-api", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  return NextResponse.json(data, { status: res.status });
}
