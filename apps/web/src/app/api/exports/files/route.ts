import { NextResponse } from "next/server";

import { apiFetchAuthed } from "@/lib/auth/server-api";

export async function POST(request: Request) {
  const contentType = request.headers.get("content-type") || "";
  const res = await apiFetchAuthed("/exports/files", {
    method: "POST",
    headers: { "Content-Type": contentType },
    body: await request.arrayBuffer(),
  });
  const data = await res.json().catch(() => ({ detail: "Upload failed" }));
  return NextResponse.json(data, { status: res.status });
}
