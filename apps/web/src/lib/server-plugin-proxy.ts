import { NextResponse } from "next/server";

import { apiFetchAuthed } from "@/lib/auth/server-api";

export async function proxyPlugin(path: string, init?: RequestInit) {
  const res = await apiFetchAuthed(path, init);
  if (res.status === 204 || res.status === 205) {
    return new NextResponse(null, { status: res.status });
  }
  const data = await res.json().catch(() => ({}));
  return NextResponse.json(data, { status: res.status });
}
