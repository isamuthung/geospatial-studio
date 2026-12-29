import { NextResponse } from "next/server";

import { apiFetchAuthed } from "@/lib/auth/server-api";

type Ctx = { params: Promise<{ id: string; pluginId: string; runId: string }> };

export async function GET(_request: Request, context: Ctx) {
  const { id, pluginId, runId } = await context.params;
  const res = await apiFetchAuthed(`/projects/${id}/plugins/${pluginId}/runs/${runId}/site`);
  if (!res.ok) {
    const data = await res.json().catch(() => ({ detail: "Could not download the bundle" }));
    return NextResponse.json(data, { status: res.status });
  }
  const headers = new Headers();
  const type = res.headers.get("content-type");
  if (type) headers.set("content-type", type);
  const disposition = res.headers.get("content-disposition");
  if (disposition) headers.set("content-disposition", disposition);
  return new NextResponse(res.body, { status: res.status, headers });
}
