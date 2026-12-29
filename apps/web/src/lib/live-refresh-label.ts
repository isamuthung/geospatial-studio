/** Human label for catalog liveData.lastRefreshedAt (ISO). */

export function formatLastRefreshed(iso: string | null | undefined): string | null {
  if (!iso || !String(iso).trim()) return null;
  const raw = String(iso).trim();
  const cleaned = raw.endsWith("Z") ? raw.replace("Z", "+00:00") : raw;
  const when = new Date(cleaned);
  if (Number.isNaN(when.getTime())) return null;
  const deltaMs = Date.now() - when.getTime();
  const mins = Math.floor(deltaMs / 60_000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} hr ago`;
  return when.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}