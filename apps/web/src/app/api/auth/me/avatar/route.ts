import { NextResponse } from "next/server";

import { type AuthUser } from "@/lib/auth/api";
import { apiFetchAuthed } from "@/lib/auth/server-api";

export async function POST(request: Request) {
  const form = await request.formData();
  const res = await apiFetchAuthed("/auth/me/avatar", {
    method: "POST",
    body: form,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    return NextResponse.json(
      { detail: (data as { detail?: string }).detail || "Upload failed" },
      { status: res.status },
    );
  }
  return NextResponse.json({ user: data as AuthUser });
}

export async function DELETE() {
  const res = await apiFetchAuthed("/auth/me/avatar", { method: "DELETE" });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    return NextResponse.json(
      { detail: (data as { detail?: string }).detail || "Remove failed" },
      { status: res.status },
    );
  }
  return NextResponse.json({ user: data as AuthUser });
}
