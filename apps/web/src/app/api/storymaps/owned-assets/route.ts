import { NextResponse } from "next/server";

import { apiFetchAuthed } from "@/lib/auth/server-api";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const qs = url.searchParams.toString();
  const res = await apiFetchAuthed(
    `/storymaps/owned-assets${qs ? `?${qs}` : ""}`,
  );
  const data = await res.json().catch(() => ({ assets: [] }));
  return NextResponse.json(data, { status: res.status });
}
