import { NextRequest, NextResponse } from "next/server";

import { apiFetchAuthed } from "@/lib/auth/server-api";

export async function GET(request: NextRequest) {
  const archived = request.nextUrl.searchParams.get("archived") === "true";
  const groupId = request.nextUrl.searchParams.get("group_id");
  const qs = new URLSearchParams({ archived: String(archived) });
  if (groupId) qs.set("group_id", groupId);
  const res = await apiFetchAuthed(`/projects?${qs.toString()}`);
  const data = await res.json().catch(() => ({}));
  return NextResponse.json(data, { status: res.status });
}

export async function POST(request: NextRequest) {
  const body = await request.json();
  const res = await apiFetchAuthed("/projects", {
    method: "POST",
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  return NextResponse.json(data, { status: res.status });
}
