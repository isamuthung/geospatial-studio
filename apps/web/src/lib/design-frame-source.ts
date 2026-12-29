/** Frame source line from a project layer's citation. */

const BASEMAP_CREDITS = new Set([
  "© OpenFreeMap · © OpenStreetMap",
  "© CARTO · © OpenStreetMap",
]);

export function isBasemapCredit(text: string | null | undefined): boolean {
  const trimmed = (text || "").replace(/\s+/g, " ").trim();
  return !trimmed || BASEMAP_CREDITS.has(trimmed);
}

export function frameLayerSourceLine(layer: {
  citation_publisher?: string | null;
  citation_year?: number | string | null;
  citation_title?: string | null;
  citation_url?: string | null;
  display_title?: string | null;
}): string | null {
  const publisher = (layer.citation_publisher || "").trim();
  const title = (layer.citation_title || layer.display_title || "").trim();
  const year =
    layer.citation_year == null ? "" : String(layer.citation_year).trim();
  const url = (layer.citation_url || "").trim();
  if (!publisher && !title && !url) return null;
  const who = publisher || "Unknown";
  const when = year ? ` (${year})` : "";
  const name = title ? ` ${title}.` : "";
  const link = url ? ` ${url}` : "";
  return `Source: ${who}${when}.${name}${link}`.replace(/\s+/g, " ").trim();
}

/** Keep an authored source. Replace an empty line or the basemap credit. */
export function frameCreditsText(
  stored: string | null | undefined,
  sourceLines: Array<string | null | undefined>,
): string {
  const custom = (stored || "").replace(/\s+/g, " ").trim();
  if (!isBasemapCredit(custom)) return custom;
  const lines = [
    ...new Set(
      sourceLines.map((line) => (line || "").trim()).filter((line) => line),
    ),
  ];
  if (lines.length) return lines.join(" ");
  return custom || "© OpenFreeMap · © OpenStreetMap";
}
