import {
  CARTO_BASEMAP_DASHBOARD_URL,
  CARTO_BASEMAP_KEY_URL,
} from "@/lib/static-site-export/export-carto-key";
import { PUBLIC_BASEMAP_ATTRIBUTION } from "@/lib/static-site-export/public-basemaps";

/** Cover titles may wrap with newlines — each line must be an ATX heading. */
export function readmeH1(title: string): string {
  const lines = String(title || "")
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*#+\s*/, "").trim())
    .filter(Boolean);
  if (!lines.length) return "# Storymap";
  return lines.map((line) => `# ${line}`).join("\n");
}

export function staticExportReadme(
  kind: "storymap" | "map",
  title: string,
  basemap?: { provider?: string; cartoApiKey?: string },
): string {
  const what =
    kind === "storymap"
      ? "This folder is a snapshot of a Storymap Preview — the finished narrative, maps (full attributes on click), charts, tables, figures in \`media/\`, and sources. It is not the Geospatial Intelligence editor and does not stay in sync with later edits."
      : "This folder is a snapshot of a published map — layers and the basemap as they looked when you downloaded. It is not a live catalog connection.";
  const maps =
    basemap?.provider === "carto" && basemap.cartoApiKey
      ? `Light Grey and Dark Grey use **your** CARTO basemap key (in \`data/publication.json\`). Terrain and satellite stay Esri. Restrict that key to your GitHub Pages / site domain at ${CARTO_BASEMAP_DASHBOARD_URL}. Anyone with this zip can see the key — rotate it if the zip is public. This is not Geospatial Intelligence’s platform key.`
      : `Basemaps are free public tiles (${PUBLIC_BASEMAP_ATTRIBUTION}). There is no CARTO, MapTiler, or Mapbox key in this zip. To use CARTO later, request your own key at ${CARTO_BASEMAP_KEY_URL} and put it on \`basemap.cartoApiKey\` in \`data/publication.json\`.`;
  return `${readmeH1(title)}

${what}

## Open it

1. **On your computer:** in this folder run \`npx serve\` (or any static file server), then open the URL it prints. Double-clicking \`index.html\` may work; a local server is more reliable for maps.
2. **GitHub Pages:** upload this folder (or put it in \`/docs\`) and enable Pages.
3. **Cloudflare Pages:** upload the folder as a static project.

## Maps

${maps}

## What is not included

Geospatial Intelligence login, the editor, live data refresh, analysis jobs, or any project secrets.
`;
}

export const STATIC_EXPORT_GITIGNORE = `# Optional: your own tile token later — never commit secrets
.env
.env.*
`;
