import { apiFetchAuthed } from "@/lib/auth/server-api";

type Ctx = { params: Promise<{ path: string[] }> };

export async function GET(request: Request, context: Ctx) {
  const { path } = await context.params;
  const query = new URL(request.url).search;
  const upstreamPath = `/hosted-layers/${path
    .map(encodeURIComponent)
    .join("/")}${query}`;
  const response = await apiFetchAuthed(upstreamPath);
  const headers = new Headers();
  for (const name of [
    "content-type",
    "cache-control",
    "etag",
    "x-total-count",
  ]) {
    const value = response.headers.get(name);
    if (value) headers.set(name, value);
  }
  return new Response(response.body, { status: response.status, headers });
}
