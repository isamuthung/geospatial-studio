/** True only when the API says plug-ins are offered. The web has no separate flag. */
export function pluginsEnabledFromAvailability(body: unknown): boolean {
  if (!body || typeof body !== "object") return false;
  return (body as { enabled?: unknown }).enabled === true;
}
