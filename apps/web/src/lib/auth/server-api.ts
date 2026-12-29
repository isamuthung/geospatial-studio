import { API_CONNECTION_DROPPED } from "@/lib/api-connection-error";
import { apiFetch } from "@/lib/auth/api";

function isUpstreamSocketDrop(err: unknown): boolean {
  const raw = err instanceof Error ? err.message : "";
  const lower = raw.toLowerCase();
  const name = err instanceof Error ? err.name.toLowerCase() : "";
  if (name.includes("abort")) return false;
  return (
    lower === "fetch failed" ||
    lower.includes("econnreset") ||
    lower.includes("socket") ||
    lower.includes("timed out") ||
    lower.includes("timeout")
  );
}

/** Server-side fetch to the API. A dropped read is tried once more. */
export async function apiFetchAuthed(
  path: string,
  init?: RequestInit,
): Promise<Response> {
  const method = (init?.method || "GET").toUpperCase();
  const attempts = method === "GET" || method === "HEAD" ? 2 : 1;
  let lastErr: unknown;
  for (let attempt = 0; attempt < attempts; attempt++) {
    try {
      return await apiFetch(path, init);
    } catch (err) {
      lastErr = err;
      if (init?.signal?.aborted || !isUpstreamSocketDrop(err)) break;
    }
  }

  const raw =
    lastErr instanceof Error ? lastErr.message : "Upstream API unreachable";
  const message = isUpstreamSocketDrop(lastErr) ? API_CONNECTION_DROPPED : raw;
  return new Response(JSON.stringify({ detail: message }), {
    status: 503,
    headers: { "Content-Type": "application/json" },
  });
}
