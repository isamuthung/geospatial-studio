import { detectSpatialFileKind } from "@/lib/spatial-upload";

export type SpatialContainerLayer = {
  name: string;
  geometry?: string;
  features?: number;
};

/** Layers inside a File Geodatabase or GeoPackage. Other files return none. */
export async function peekSpatialContainerLayers(
  file: File,
): Promise<SpatialContainerLayer[]> {
  const kind = detectSpatialFileKind(file.name);
  if (kind !== "filegdb" && kind !== "geopackage") return [];
  try {
    const payload = new FormData();
    payload.set("file", file);
    const res = await fetch("/api/catalog/spatial-file/layers", {
      method: "POST",
      body: payload,
    });
    if (!res.ok) {
      throw new Error("Could Not List Layers In That File");
    }
    const data = (await res.json().catch(() => ({}))) as { layers?: unknown };
    if (!Array.isArray(data.layers)) return [];
    const layers: SpatialContainerLayer[] = [];
    for (const item of data.layers) {
      if (!item || typeof item !== "object") continue;
      const row = item as {
        name?: unknown;
        geometry?: unknown;
        features?: unknown;
      };
      const name = typeof row.name === "string" ? row.name.trim() : "";
      if (!name) continue;
      layers.push({
        name,
        geometry: typeof row.geometry === "string" ? row.geometry : undefined,
        features: typeof row.features === "number" ? row.features : undefined,
      });
    }
    return layers;
  } catch {
    return [];
  }
}
