import { stripPlatformCartoKey } from "@/lib/static-site-export/export-carto-key";

const DROP_KEYS = new Set([
  "keepLive",
  "authorization",
  "cookie",
  "cookies",
  "DATABASE_URL",
  "apiKey",
  "accessToken",
  "secret",
  "password",
]);

const SECRET_RE =
  /(?:sk-[a-zA-Z0-9]{16,}|AIza[0-9A-Za-z_-]{20,}|pk\.eyJ[a-zA-Z0-9._-]{20,})/g;

function rewriteString(s: string): string {
  return stripPlatformCartoKey(s)
    .replace(
      /\/api\/basemap\/satellite\/(\d+)\/(\d+)\/(\d+)\.(?:png|jpg|jpeg)/gi,
      "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/$1/$3/$2",
    )
    .replace(
      /\/api\/basemap\/terrain\/(\d+)\/(\d+)\/(\d+)/g,
      "https://services.arcgisonline.com/ArcGIS/rest/services/Elevation/World_Hillshade/MapServer/tile/$1/$3/$2",
    )
    .replace(
      /\/api\/basemap\/light_ref\/(\d+)\/(\d+)\/(\d+)/g,
      "https://services.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Reference/MapServer/tile/$1/$3/$2",
    )
    .replace(
      /\/api\/basemap\/dark_ref\/(\d+)\/(\d+)\/(\d+)/g,
      "https://services.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/$1/$3/$2",
    )
    .replace(
      /\/api\/basemap\/(?:light_all|light_nolabels)\/(\d+)\/(\d+)\/(\d+)/g,
      "https://services.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/$1/$3/$2",
    )
    .replace(
      /\/api\/basemap\/(?:dark_all|dark_nolabels)\/(\d+)\/(\d+)\/(\d+)/g,
      "https://services.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/$1/$3/$2",
    )
    .replace(
      /\/api\/basemap\/rastertiles\/voyager(?:_nolabels)?\/(\d+)\/(\d+)\/(\d+)/g,
      "https://services.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/$1/$3/$2",
    )
    .replace(
      /https?:\/\/[a-d]\.basemaps\.cartocdn\.com\/(?:rastertiles\/)?(?:light_all|light_nolabels|voyager|voyager_nolabels)\/(\d+)\/(\d+)\/(\d+)/gi,
      "https://services.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/$1/$3/$2",
    )
    .replace(
      /https?:\/\/[a-d]\.basemaps\.cartocdn\.com\/(?:dark_all|dark_nolabels)\/(\d+)\/(\d+)\/(\d+)/gi,
      "https://services.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/$1/$3/$2",
    )
    .replace(/\/api\/basemap-ofm/g, "https://tiles.openfreemap.org")
    .replace(SECRET_RE, "");
}

export function scrubForStaticExport(value: unknown): unknown {
  if (typeof value === "string") return rewriteString(value);
  if (typeof value !== "object" || value == null) return value;
  if (Array.isArray(value)) return value.map(scrubForStaticExport);
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (DROP_KEYS.has(k)) continue;
    if (/^(authorization|cookie|secret|password|api[_-]?key)$/i.test(k)) {
      continue;
    }
    out[k] = scrubForStaticExport(v);
  }
  return out;
}

export function jsonForScriptTag(value: unknown): string {
  return JSON.stringify(value).replace(/</g, "\\u003c");
}
