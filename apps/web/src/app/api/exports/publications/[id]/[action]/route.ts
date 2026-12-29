import { NextResponse } from "next/server";

import { apiFetchAuthed } from "@/lib/auth/server-api";

type Ctx = { params: Promise<{ id: string; action: string }> };

const ACTIONS = new Set(["offline", "restore", "rotate-link"]);

export async function POST(_request: Request, context: Ctx) {
  const { id, action } = await context.params;
  if (!ACTIONS.has(action)) {
    return NextResponse.json({ detail: "Unknown action" }, { status: 404 });
  }
  const res = await apiFetchAuthed(
    `/exports/publications/${id}/${action}`,
    { method: "POST" },
  );
  const data = await res.json().catch(() => ({ detail: "Action failed" }));
  return NextResponse.json(data, { status: res.status });
}
