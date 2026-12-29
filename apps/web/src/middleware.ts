import { NextRequest, NextResponse } from "next/server";

/**
 * There is no sign-in, so this decides who may use the app:
 *
 * - only addresses this install knows (this computer, or the host in WEB_URL)
 * - only this app's own pages may change anything, never another web site
 * - with APP_PASSWORD set, only people who have the password
 */
function hostName(value: string): string {
  try {
    return new URL(value.includes("://") ? value : `http://${value}`).hostname;
  } catch {
    return "";
  }
}

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

function refuse(message: string, status: number, headers?: HeadersInit) {
  return new NextResponse(message, { status, headers });
}

function samePassword(given: string, wanted: string): boolean {
  let diff = given.length ^ wanted.length;
  for (let i = 0; i < given.length; i += 1) {
    diff |= given.charCodeAt(i) ^ wanted.charCodeAt(i % wanted.length);
  }
  return diff === 0;
}

function givenPassword(request: NextRequest): string {
  const [scheme, value] = (request.headers.get("authorization") || "").split(" ");
  if (scheme?.toLowerCase() !== "basic" || !value) return "";
  try {
    const decoded = atob(value);
    return decoded.slice(decoded.indexOf(":") + 1);
  } catch {
    return "";
  }
}

export function middleware(request: NextRequest) {
  const host = request.headers.get("host") || "";
  const known = hostName(process.env.WEB_URL || "");
  const name = hostName(host);
  if (!LOCAL_HOSTS.has(name) && (!known || name !== known)) {
    return refuse(
      `This install does not answer to ${name || "that address"}. Set WEB_URL in .env to the address you use.`,
      421,
    );
  }

  if (request.method !== "GET" && request.method !== "HEAD") {
    const origin = request.headers.get("origin");
    const site = request.headers.get("sec-fetch-site");
    if (
      (origin && origin.replace(/^https?:\/\//, "") !== host) ||
      site === "cross-site"
    ) {
      return refuse("Requests from other web sites are refused.", 403);
    }
  }

  const password = process.env.APP_PASSWORD || "";
  if (password && !samePassword(givenPassword(request), password)) {
    return refuse("Password required.", 401, {
      "WWW-Authenticate": 'Basic realm="Geospatial Intelligence", charset="UTF-8"',
    });
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|icon.svg).*)"],
};
