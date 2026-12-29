import { NextResponse } from "next/server";

import { apiFetchAuthed } from "@/lib/auth/server-api";

export async function GET(request: Request) {
  const query = new URL(request.url).search;
  const res = await apiFetchAuthed(`/templates${query}`);
  const data = await res.json().catch(() => ({ detail: "Failed" }));
  return NextResponse.json(data, { status: res.status });
}

export async function POST(request: Request) {
  const body = await request.json();
  const res = await apiFetchAuthed("/templates", {
    method: "POST",
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({ detail: "Failed" }));
  return NextResponse.json(data, { status: res.status });
}
