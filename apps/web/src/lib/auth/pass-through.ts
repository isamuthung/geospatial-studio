import { NextRequest, NextResponse } from "next/server";

import { apiFetchAuthed } from "@/lib/auth/server-api";

const KEEP_HEADERS = ["content-type", "cache-control", "etag", "vary"];

/**
 * Hand a large API answer to the browser without parsing it.
 * The browser's version tag goes along, so an unchanged layer is a short 304.
 *
 * Next.js compresses the answer. Don't set Content-Encoding here: recent
 * versions drop that header from route answers, so the browser would get
 * gzip bytes it can't read.
 */
export async function passThroughGet(
  request: NextRequest,
  path: string,
): Promise<NextResponse> {
  const tag = request.headers.get("if-none-match");
  const asked: Record<string, string> = {};
  if (tag) asked["If-None-Match"] = tag;
  const res = await apiFetchAuthed(`${path}${request.nextUrl.search}`, {
    headers: asked,
    signal: request.signal,
  });
  const headers = new Headers();
  for (const name of KEEP_HEADERS) {
    const value = res.headers.get(name);
    if (value) headers.set(name, value);
  }
  return new NextResponse(res.status === 304 ? null : res.body, {
    status: res.status,
    headers,
  });
}
