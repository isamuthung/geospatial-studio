import { NextRequest, NextResponse } from "next/server";

import { apiFetchAuthed } from "@/lib/auth/server-api";

/** Stream the browser multipart body to FastAPI without buffering it in Next. */
export async function proxyCatalogIngestUpload(
  request: NextRequest,
  upstreamPath: string,
): Promise<NextResponse> {
  const contentType = request.headers.get("content-type") || "";
  const response = await apiFetchAuthed(upstreamPath, {
    method: "POST",
    body: request.body,
    headers: contentType ? { "Content-Type": contentType } : {},
  });
  const data = await response.json().catch(() => ({}));
  return NextResponse.json(data, { status: response.status });
}
