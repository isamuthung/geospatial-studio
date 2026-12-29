import { NextRequest, NextResponse } from "next/server";

import { apiFetchAuthed } from "@/lib/auth/server-api";

export async function GET(request: NextRequest) {
  const archived = request.nextUrl.searchParams.get("archived") === "true";
  const res = await apiFetchAuthed(`/projects/groups?archived=${archived}`);
  const data = await res.json().catch(() => ({}));
  return NextResponse.json(data, { status: res.status });
}

export async function POST(request: NextRequest) {
  const body = await request.json();
  const res = await apiFetchAuthed("/projects/groups", {
    method: "POST",
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  return NextResponse.json(data, { status: res.status });
}
