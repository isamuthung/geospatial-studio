import { NextResponse } from "next/server";

import { apiFetchAuthed } from "@/lib/auth/server-api";

async function userReply(res: Response, failed: string) {
  const data = await res.json().catch(() => ({}));
  return res.ok
    ? NextResponse.json({ user: data })
    : NextResponse.json({ detail: data.detail || failed }, { status: res.status });
}

export async function GET() {
  return userReply(await apiFetchAuthed("/auth/me"), "Could not load settings");
}

export async function PATCH(request: Request) {
  const body = await request.text();
  return userReply(
    await apiFetchAuthed("/auth/me", { method: "PATCH", body }),
    "Update failed",
  );
}
