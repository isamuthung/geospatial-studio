/** Curated analysis CRS options. Storage stays EPSG:4326. The map stays Web Mercator. */

export type AnalysisCrsOption = {
  epsg: number;
  name: string;
  units: string;
};

export const ANALYSIS_CRS_OPTIONS: AnalysisCrsOption[] = [
  { epsg: 3310, name: "NAD83 / California Albers", units: "meters" },
  { epsg: 26911, name: "NAD83 / UTM zone 11N", units: "meters" },
  { epsg: 26910, name: "NAD83 / UTM zone 10N", units: "meters" },
  { epsg: 2229, name: "NAD83 / California zone 5 (US feet)", units: "US feet" },
  { epsg: 2227, name: "NAD83 / California zone 3 (US feet)", units: "US feet" },
  { epsg: 5070, name: "NAD83 / CONUS Albers", units: "meters" },
];

export const ANALYSIS_CRS_HELPER =
  "Used for buffers and raster summaries. Does not change how data is stored or displayed.";

export function analysisCrsLabel(epsg: number | null | undefined): string {
  const code = epsg || 3310;
  const known = ANALYSIS_CRS_OPTIONS.find((row) => row.epsg === code);
  if (!known) return `EPSG:${code}`;
  return `${known.epsg} · ${known.name}`;
}
