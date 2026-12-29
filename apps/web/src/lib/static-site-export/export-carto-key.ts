/**
 * User-supplied CARTO key for a static zip. Never the platform
 * NEXT_PUBLIC_CARTO_BASEMAP_API_KEY.
 */

export const CARTO_BASEMAP_KEY_URL = "https://carto.com/basemaps/apikey/";
export const CARTO_BASEMAP_DASHBOARD_URL = "https://dashboard.basemaps.carto.com/";
export const CARTO_BASEMAP_TERMS_URL = "https://carto.com/legal/basemap-terms/";

export type ExportCartoKeyResult =
  | { ok: true; key?: string }
  | { ok: false; reason: "short" | "platform" };

export function platformCartoBasemapKey(): string {
  return (process.env.NEXT_PUBLIC_CARTO_BASEMAP_API_KEY || "").trim();
}

export function normalizeExportCartoKey(
  raw?: string | null,
): ExportCartoKeyResult {
  const key = (raw || "").trim();
  if (!key) return { ok: true };
  if (key.length < 8) return { ok: false, reason: "short" };
  const platform = platformCartoBasemapKey();
  if (platform && key === platform) return { ok: false, reason: "platform" };
  return { ok: true, key };
}

export function stripPlatformCartoKey(text: string): string {
  const platform = platformCartoBasemapKey();
  if (!platform) return text;
  return text.split(platform).join("");
}
