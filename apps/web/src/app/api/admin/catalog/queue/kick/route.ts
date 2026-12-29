import { NextResponse } from "next/server";

import { apiFetchAuthed } from "@/lib/auth/server-api";

export const dynamic = "force-dynamic";

export async function POST() {
  const response = await apiFetchAuthed("/admin/catalog/queue/kick", {
    method: "POST",
  });
  const data = await response.json().catch(() => ({}));
  return NextResponse.json(data, { status: response.status });
}
