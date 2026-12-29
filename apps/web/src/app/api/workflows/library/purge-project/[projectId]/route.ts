import { NextResponse } from "next/server";

import { apiFetchAuthed } from "@/lib/auth/server-api";

type Params = { params: Promise<{ projectId: string }> };

export async function POST(_request: Request, { params }: Params) {
  const { projectId } = await params;
  const res = await apiFetchAuthed(
    `/workflows/library/purge-project/${encodeURIComponent(projectId)}`,
    { method: "POST" },
  );
  return new NextResponse(null, { status: res.status === 204 ? 204 : res.status });
}
