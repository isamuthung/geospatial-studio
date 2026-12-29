/**
 * Recognize a pasted geospatial link before catalog ingest.
 * Numbered FeatureServer / vector MapServer layers are downloaded.
 * Image services, vector tiles, WMS, WMTS, and XYZ templates stay live.
 */

export type SpatialLinkDetection = {
  ok: boolean;
  kind: string;
  fetch: "download" | "live" | "file" | "none";
  coverage: "vector" | "raster" | "image" | "vector_tiles" | "table" | "unknown";
  label: string;
  message: string;
  ingestable: boolean;
  needsProbe: boolean;
};

const EMPTY: SpatialLinkDetection = {
  ok: false,
  kind: "empty",
  fetch: "none",
  coverage: "unknown",
  label: "Link",
  message: "Paste A Layer Link Or Drop A File",
  ingestable: false,
  needsProbe: false,
};

function reject(message: string, kind = "unknown"): SpatialLinkDetection {
  return {
    ok: false,
    kind,
    fetch: "none",
    coverage: "unknown",
    label: "Link",
    message,
    ingestable: false,
    needsProbe: false,
  };
}

function hit(partial: Omit<SpatialLinkDetection, "ok">): SpatialLinkDetection {
  return { ok: true, ...partial };
}

function arcgisService(pathname: string): { name: string; layer: string | null } | null {
  const parts = pathname.split("/").filter(Boolean);
  const names = new Set([
    "featureserver",
    "mapserver",
    "imageserver",
    "vectortileserver",
    "sceneserver",
    "wmsserver",
  ]);
  for (let i = parts.length - 1; i >= 0; i -= 1) {
    const name = parts[i].toLowerCase();
    if (!names.has(name)) continue;
    const next = parts[i + 1];
    const layer = next && /^\d+$/.test(next) ? next : null;
    return { name, layer };
  }
  return null;
}

export function detectSpatialLink(raw: string): SpatialLinkDetection {
  const value = raw.trim();
  if (!value) return EMPTY;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return reject("That Link Is Not A Valid Web Address");
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    return reject("The Link Must Start With https://");
  }
  const path = url.pathname.replace(/\/+$/, "");
  const itemId = url.searchParams.get("id");
  if (/\/home\/item\.html$/i.test(path) && itemId) {
    return hit({
      kind: "agol_item",
      fetch: "live",
      coverage: "unknown",
      label: "ArcGIS Item",
      message:
        "ArcGIS Online item page. If it points at an ImageServer, Save & Ingest stores it as a live raster. Feature layers still need the FeatureServer/0 link.",
      ingestable: true,
      needsProbe: true,
    });
  }
  const service = arcgisService(path);
  if (service?.name === "imageserver") {
    return hit({
      kind: "image_service",
      fetch: "live",
      coverage: "image",
      label: "Image",
      message:
        "ArcGIS ImageServer. A photograph is saved as Image and drawn on the map. A class grid is saved as Raster. The pixels stay on the service.",
      ingestable: true,
      needsProbe: true,
    });
  }
  if (service?.name === "vectortileserver") {
    return hit({
      kind: "vector_tiles",
      fetch: "live",
      coverage: "vector_tiles",
      label: "Vector Tiles",
      message:
        "ArcGIS vector tiles. Tiles and style are fetched while you pan and zoom. They are not copied into the catalog as features.",
      ingestable: false,
      needsProbe: true,
    });
  }
  if (service?.name === "sceneserver") {
    return hit({
      kind: "scene_service",
      fetch: "live",
      coverage: "unknown",
      label: "Scene",
      message:
        "ArcGIS scene service. It is a live 3D service, not a feature layer to download.",
      ingestable: false,
      needsProbe: true,
    });
  }
  if (service?.name === "wmsserver") {
    return hit({
      kind: "wms",
      fetch: "live",
      coverage: "raster",
      label: "WMS",
      message:
        "ArcGIS WMS. Map images are fetched as you zoom. The features are not downloaded.",
      ingestable: false,
      needsProbe: false,
    });
  }
  if (service?.name === "featureserver") {
    if (service.layer) {
      return hit({
        kind: "vector_layer",
        fetch: "download",
        coverage: "vector",
        label: "FeatureServer",
        message:
          "ArcGIS feature layer. Features are downloaded into the catalog, then clipped to a study area.",
        ingestable: true,
        needsProbe: true,
      });
    }
    return hit({
      kind: "feature_service",
      fetch: "download",
      coverage: "vector",
      label: "FeatureServer",
      message:
        "This is a FeatureServer root. Paste a layer link that ends in FeatureServer/0 (or another layer number) to ingest features.",
      ingestable: false,
      needsProbe: true,
    });
  }
  if (service?.name === "mapserver") {
    if (service.layer) {
      return hit({
        kind: "map_layer",
        fetch: "download",
        coverage: "vector",
        label: "MapServer",
        message:
          "ArcGIS map layer. Vector layers are downloaded. A raster-only layer is kept as a live image and is not ingested as features.",
        ingestable: true,
        needsProbe: true,
      });
    }
    return hit({
      kind: "map_service",
      fetch: "live",
      coverage: "unknown",
      label: "MapServer",
      message:
        "This is a MapServer root. Paste a layer link that ends in MapServer/0 (or another layer number).",
      ingestable: false,
      needsProbe: true,
    });
  }
  if (/\.(geojson)(\?|$)/i.test(path) || /f=geojson/i.test(url.search)) {
    return hit({
      kind: "geojson",
      fetch: "file",
      coverage: "vector",
      label: "GeoJSON",
      message:
        "GeoJSON link. Upload the file, or paste a FeatureServer or MapServer layer to ingest through the catalog.",
      ingestable: false,
      needsProbe: false,
    });
  }
  if (/\.(tif|tiff)(\?|$)/i.test(path)) {
    return hit({
      kind: "geotiff",
      fetch: "file",
      coverage: "raster",
      label: "GeoTIFF",
      message:
        "Remote GeoTIFF. Upload the file to ingest it as raster coverage. A link is not fetched as tiles.",
      ingestable: false,
      needsProbe: false,
    });
  }
  if (/\.csv(\?|$)/i.test(path)) {
    return hit({
      kind: "csv",
      fetch: "file",
      coverage: "table",
      label: "CSV",
      message: "CSV link. Upload the file and choose the latitude and longitude columns.",
      ingestable: false,
      needsProbe: false,
    });
  }
  const query = `${url.pathname} ${url.search}`.toLowerCase();
  if (/service=wms\b|\bwms\b/.test(query) && /request=getcapabilities|\/wms\b/.test(query)) {
    return hit({
      kind: "wms",
      fetch: "live",
      coverage: "raster",
      label: "WMS",
      message: "WMS. Map images are fetched as you zoom. Features are not downloaded.",
      ingestable: false,
      needsProbe: false,
    });
  }
  if (/wmts|service=wmts/.test(query)) {
    return hit({
      kind: "wmts",
      fetch: "live",
      coverage: "raster",
      label: "WMTS",
      message: "WMTS tile service. Tiles are fetched as you zoom. They are not downloaded as features.",
      ingestable: false,
      needsProbe: false,
    });
  }
  if (/\{z\}/i.test(value) && /\{x\}/i.test(value) && /\{y\}/i.test(value)) {
    return hit({
      kind: "xyz",
      fetch: "live",
      coverage: "raster",
      label: "XYZ Tiles",
      message:
        "XYZ tile template. Tiles are fetched as you zoom. They are not downloaded into the catalog.",
      ingestable: false,
      needsProbe: false,
    });
  }
  return reject(
    "Paste An ArcGIS FeatureServer, MapServer, ImageServer, Or Vector Tile Link, Or A WMS, WMTS, Or XYZ Template",
  );
}

export function spatialLinkIngestBlock(raw: string): string | null {
  const found = detectSpatialLink(raw);
  if (!found.ok || found.ingestable) return null;
  return found.message;
}

export function detectionFromInspect(data: unknown): SpatialLinkDetection | null {
  if (!data || typeof data !== "object") return null;
  const row = data as Partial<SpatialLinkDetection>;
  if (typeof row.kind !== "string" || typeof row.message !== "string") return null;
  return {
    ok: Boolean(row.ok),
    kind: row.kind,
    fetch:
      row.fetch === "download" || row.fetch === "live" || row.fetch === "file"
        ? row.fetch
        : "none",
    coverage:
      row.coverage === "vector" ||
      row.coverage === "raster" ||
      row.coverage === "image" ||
      row.coverage === "vector_tiles" ||
      row.coverage === "table"
        ? row.coverage
        : "unknown",
    label: typeof row.label === "string" ? row.label : "Link",
    message: row.message,
    ingestable: Boolean(row.ingestable),
    needsProbe: false,
  };
}
