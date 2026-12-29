import { NextResponse } from "next/server";

type OpenverseImage = {
  id?: unknown;
  title?: unknown;
  url?: unknown;
  thumbnail?: unknown;
  creator?: unknown;
  foreign_landing_url?: unknown;
  license?: unknown;
  license_url?: unknown;
  attribution?: unknown;
  width?: unknown;
  height?: unknown;
};

type TokenCache = { accessToken: string; expiresAtMs: number };
let tokenCache: TokenCache | null = null;

const OPENVERSE_UA =
  "GeospatialIntelligence/1.0";

/**
 * Openverse OAuth — required on many hosted IPs (Cloudflare blocks anonymous
 * server traffic). Register once, then set OPENVERSE_CLIENT_ID + SECRET.
 * https://api.openverse.org/v1/auth_tokens/register/
 */
async function openverseAccessToken(): Promise<string | null> {
  const clientId = process.env.OPENVERSE_CLIENT_ID?.trim();
  const clientSecret = process.env.OPENVERSE_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) return null;

  const now = Date.now();
  if (tokenCache && tokenCache.expiresAtMs > now + 30_000) {
    return tokenCache.accessToken;
  }

  const body = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    grant_type: "client_credentials",
  });
  const response = await fetch("https://api.openverse.org/v1/auth_tokens/token/", {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/x-www-form-urlencoded",
      "User-Agent": OPENVERSE_UA,
    },
    body,
    cache: "no-store",
  });
  if (!response.ok) return null;
  const json = (await response.json()) as {
    access_token?: string;
    expires_in?: number;
  };
  if (!json.access_token) return null;
  const expiresInSec =
    typeof json.expires_in === "number" && json.expires_in > 60
      ? json.expires_in
      : 3600;
  tokenCache = {
    accessToken: json.access_token,
    expiresAtMs: now + expiresInSec * 1000,
  };
  return json.access_token;
}

function normalizeLicense(raw: unknown): "cc0" | "pdm" | null {
  const s = String(raw || "")
    .trim()
    .toLowerCase();
  if (s === "cc0" || s.startsWith("cc0")) return "cc0";
  if (s === "pdm" || s.includes("publicdomain") || s.includes("public domain"))
    return "pdm";
  return null;
}

export async function GET(request: Request) {
  const query = new URL(request.url).searchParams.get("q")?.trim().slice(0, 80);
  if (!query) return NextResponse.json({ images: [] });

  const params = new URLSearchParams({
    q: query,
    license: "cc0,pdm",
    page_size: "24",
    mature: "false",
  });

  const hasCreds = Boolean(
    process.env.OPENVERSE_CLIENT_ID?.trim() &&
      process.env.OPENVERSE_CLIENT_SECRET?.trim(),
  );

  try {
    const token = await openverseAccessToken();
    // Prefer authenticated requests on hosted deploys. Anonymous often gets
    // Cloudflare 401/403 from datacenter IPs even for light traffic.
    const headers: Record<string, string> = {
      Accept: "application/json",
      "User-Agent": OPENVERSE_UA,
    };
    if (token) headers.Authorization = `Bearer ${token}`;

    const response = await fetch(
      `https://api.openverse.org/v1/images/?${params}`,
      {
        headers,
        cache: "no-store",
      },
    );
    if (!response.ok) {
      let detail: string;
      if (response.status === 401 || response.status === 403) {
        detail = hasCreds
          ? "Openverse rejected the request. Check OPENVERSE_CLIENT_ID / OPENVERSE_CLIENT_SECRET."
          : "Openverse blocked anonymous server requests from this host. Register an Openverse API app and set OPENVERSE_CLIENT_ID + OPENVERSE_CLIENT_SECRET (see .env.example).";
      } else if (response.status === 429) {
        detail =
          "Openverse rate limit reached. Wait a minute, or use registered API credentials.";
      } else {
        detail = `Openverse returned HTTP ${response.status}.`;
      }
      return NextResponse.json(
        { images: [], error: detail },
        { status: 502 },
      );
    }

    const payload = (await response.json()) as { results?: OpenverseImage[] };
    const images = (payload.results || []).flatMap((image) => {
      const license = normalizeLicense(image.license);
      const id =
        typeof image.id === "string"
          ? image.id
          : typeof image.id === "number"
            ? String(image.id)
            : "";
      const url = typeof image.url === "string" ? image.url : "";
      const thumbnail =
        typeof image.thumbnail === "string" &&
        image.thumbnail.startsWith("https://")
          ? image.thumbnail
          : url;
      if (
        !license ||
        !id ||
        !url.startsWith("https://") ||
        !thumbnail.startsWith("https://")
      ) {
        return [];
      }
      return [
        {
          id,
          title:
            typeof image.title === "string" && image.title.trim()
              ? image.title
              : "Untitled image",
          url,
          thumbnail,
          creator:
            typeof image.creator === "string"
              ? image.creator
              : "Unknown creator",
          sourceUrl:
            typeof image.foreign_landing_url === "string"
              ? image.foreign_landing_url
              : null,
          license,
          licenseUrl:
            typeof image.license_url === "string" ? image.license_url : null,
          attribution:
            typeof image.attribution === "string" ? image.attribution : null,
          width: typeof image.width === "number" ? image.width : null,
          height: typeof image.height === "number" ? image.height : null,
        },
      ];
    });

    return NextResponse.json(
      { images },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return NextResponse.json(
      {
        images: [],
        error:
          "Could not reach Openverse. Check outbound HTTPS from this host.",
      },
      { status: 502 },
    );
  }
}
