import { NextRequest, NextResponse } from "next/server";

import { apiFetch } from "@/lib/auth/api";

type Ctx = { params: Promise<{ runId: string; token: string; path?: string[] }> };

const PASS = [
  "content-type",
  "content-length",
  "content-range",
  "accept-ranges",
  "content-security-policy",
  "x-frame-options",
  "x-content-type-options",
  "referrer-policy",
  "cross-origin-resource-policy",
  "cache-control",
  "access-control-allow-origin",
  "access-control-expose-headers",
];

function cors(): Headers {
  const headers = new Headers();
  headers.set("Access-Control-Allow-Origin", "*");
  headers.set("Access-Control-Allow-Methods", "GET, HEAD, OPTIONS");
  headers.set("Access-Control-Allow-Headers", "Range");
  headers.set("Access-Control-Expose-Headers", "Accept-Ranges, Content-Range, Content-Length, Content-Type");
  return headers;
}

export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: cors() });
}

async function proxy(req: NextRequest, context: Ctx) {
  const { runId, token, path } = await context.params;
  const tail = (path || []).map((part) => encodeURIComponent(part)).join("/");
  const upstream = `/plugin-results/${encodeURIComponent(runId)}/s/${encodeURIComponent(token)}${tail ? `/${tail}` : ""}`;
  const headers = new Headers();
  const range = req.headers.get("range");
  if (range) headers.set("range", range);
  const dest = req.headers.get("sec-fetch-dest");
  if (dest) headers.set("sec-fetch-dest", dest);
  headers.set("x-plugin-site-origin", req.nextUrl.origin);
  const res = await apiFetch(upstream, { method: req.method, headers, redirect: "manual" });
  if (res.status >= 300 && res.status < 400) {
    const location = res.headers.get("location");
    if (location) return NextResponse.redirect(new URL(location, req.url), res.status);
  }
  const out = cors();
  for (const name of PASS) {
    const value = res.headers.get(name);
    if (value) out.set(name, value);
  }
  return new NextResponse(req.method === "HEAD" ? null : res.body, { status: res.status, headers: out });
}

export function GET(req: NextRequest, context: Ctx) {
  return proxy(req, context);
}

export function HEAD(req: NextRequest, context: Ctx) {
  return proxy(req, context);
}
