/** FastAPI / BFF `detail` may be a string, validation list, or error object. */
export function apiDetailMessage(detail: unknown, fallback: string): string {
  if (typeof detail === "string" && detail.trim()) return detail.trim();
  if (detail && typeof detail === "object") {
    const rec = detail as { message?: unknown; detail?: unknown; code?: unknown };
    if (typeof rec.message === "string" && rec.message.trim()) {
      return rec.message.trim();
    }
    if (typeof rec.detail === "string" && rec.detail.trim()) {
      return rec.detail.trim();
    }
  }
  if (Array.isArray(detail)) {
    const joined = detail
      .map((d) =>
        typeof d === "object" && d && "msg" in d
          ? String((d as { msg?: string }).msg || "")
          : typeof d === "string"
            ? d
            : "",
      )
      .filter(Boolean)
      .join("; ");
    if (joined) return joined;
  }
  return fallback;
}

/** Read `detail` off a JSON error body. */
export function readApiDetail(data: unknown, fallback: string): string {
  if (data && typeof data === "object" && "detail" in data) {
    return apiDetailMessage((data as { detail: unknown }).detail, fallback);
  }
  return fallback;
}
