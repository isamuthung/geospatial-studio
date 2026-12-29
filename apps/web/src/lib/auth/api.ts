export function getApiBaseUrl(): string {
  const raw = (
    process.env.INTERNAL_API_URL ||
    process.env.API_URL ||
    process.env.NEXT_PUBLIC_API_URL ||
    "http://127.0.0.1:8000"
  ).replace(/\/$/, "");
  try {
    const url = new URL(raw);
    // Windows Node often tries ::1 for "localhost" first; uvicorn is IPv4-only.
    if (url.hostname === "localhost") {
      url.hostname = "127.0.0.1";
      return url.origin;
    }
  } catch {
    return raw;
  }
  return raw;
}

export type AuthUser = {
  id: string;
  email: string;
  display_name?: string | null;
  created_at: string;
  avatar_color?: string | null;
  avatar_image?: boolean;
  avatar_image_at?: string | null;
  preferences?: {
    colorPalettes?: {
      palettes?: unknown[];
      preferredIds?: Record<string, string>;
      starredIds?: string[];
    };
    workspaceViews?: Record<string, { activeTabId?: string }>;
    [key: string]: unknown;
  };
};

export async function apiFetch(path: string, init?: RequestInit): Promise<Response> {
  const base = getApiBaseUrl();
  const headers = new Headers(init?.headers);
  const method = (init?.method || "GET").toUpperCase();
  const isFormData =
    typeof FormData !== "undefined" && init?.body instanceof FormData;
  const isStream =
    typeof ReadableStream !== "undefined" &&
    init?.body instanceof ReadableStream;
  // Avoid forcing JSON Content-Type on GET/HEAD (some proxies mishandle it).
  if (
    !isFormData &&
    !isStream &&
    !headers.has("Content-Type") &&
    method !== "GET" &&
    method !== "HEAD"
  ) {
    headers.set("Content-Type", "application/json");
  }
  const options: RequestInit & { duplex?: "half" } = {
    ...init,
    headers,
    cache: "no-store",
  };
  if (isStream) options.duplex = "half";
  return fetch(`${base}${path}`, options);
}
