/**
 * Shared Toolbox run client.
 * Same request as Overlap Analysis: POST /api/projects/{id}/spatial/run
 * (question payload + legacy tool fields via questionToLegacyPayload).
 */

import {
  questionToLegacyPayload,
  type SpatialQuestionRun,
} from "@/lib/spatial-tools";

export type ToolboxCreatedLayer = {
  id: string;
  title: string;
  featureCount?: number;
  role?: string;
  status?: string;
  display_title?: string;
  catalog_layer_id?: string;
  catalog_source_id?: string | null;
  layer_key?: string | null;
  sort_order?: number;
  dimension?: string;
  geometry_kind?: string | null;
  coverage_kind?: string | null;
  display_mode?: string | null;
  tile_min_zoom?: number | null;
  extent?: number[] | null;
  feature_count?: number;
};

export type ToolboxRunOutcome =
  | { ok: true; message: string; layers: ToolboxCreatedLayer[] }
  | { ok: false; message: string };

type RawLayer = ToolboxCreatedLayer & {
  feature_count?: number;
  title?: string;
};

function formatSpatialError(detail: unknown): string {
  if (typeof detail === "string" && detail.trim()) return detail;
  if (Array.isArray(detail)) {
    const parts = detail
      .map((item) => {
        if (typeof item === "string") return item;
        if (item && typeof item === "object" && "msg" in item) {
          return String((item as { msg?: unknown }).msg || "");
        }
        return "";
      })
      .filter(Boolean);
    if (parts.length) return parts.join("; ");
  }
  if (detail && typeof detail === "object" && "message" in detail) {
    const msg = (detail as { message?: unknown }).message;
    if (typeof msg === "string" && msg.trim()) return msg;
  }
  return "Tool failed";
}

function normalizeCreatedLayer(raw: RawLayer | null | undefined): ToolboxCreatedLayer | null {
  if (!raw?.id) return null;
  return {
    id: raw.id,
    title: raw.title || raw.display_title || "Derived layer",
    featureCount: raw.featureCount ?? raw.feature_count,
    role: raw.role,
    status: raw.status,
    display_title: raw.display_title,
    catalog_layer_id: raw.catalog_layer_id,
    catalog_source_id: raw.catalog_source_id,
    layer_key: raw.layer_key,
    sort_order: raw.sort_order,
    dimension: raw.dimension,
  };
}

export async function runToolboxQuestion(
  projectId: string,
  question: SpatialQuestionRun,
): Promise<ToolboxRunOutcome> {
  const legacy = questionToLegacyPayload(question);
  if (!legacy) {
    return { ok: false, message: "This tool is not ready to run." };
  }

  const requestBody = {
    ...question,
    tool: legacy.tool,
    layerId: legacy.layerId,
    candidateLayerId: legacy.candidateLayerId,
    params: legacy.params,
  };

  try {
    const res = await fetch(`/api/projects/${projectId}/spatial/run`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(requestBody),
    });
    const json = (await res.json().catch(() => ({}))) as {
      detail?: unknown;
      message?: string;
      layer?: RawLayer;
      layers?: RawLayer[];
    };
    if (!res.ok) {
      return { ok: false, message: formatSpatialError(json.detail) };
    }

    const fromList = Array.isArray(json.layers)
      ? json.layers
          .map((layer) => normalizeCreatedLayer(layer))
          .filter((layer): layer is ToolboxCreatedLayer => layer != null)
      : [];
    const layers =
      fromList.length > 0
        ? fromList
        : (() => {
            const one = normalizeCreatedLayer(json.layer);
            return one ? [one] : [];
          })();

    return {
      ok: true,
      message: json.message || "Tool completed",
      layers,
    };
  } catch {
    return { ok: false, message: "Tool request failed" };
  }
}

/** Publish a new dataset on the current map. Does not open an Overlap map. */
export function deliverToolboxLayers(
  layers: ToolboxCreatedLayer[],
  handlers: {
    onLayerCreated?: (layer: ToolboxCreatedLayer) => void;
    onLayersCreated?: (layers: ToolboxCreatedLayer[]) => void;
  },
) {
  if (layers.length === 1 && handlers.onLayerCreated) {
    handlers.onLayerCreated(layers[0]);
    return;
  }
  if (layers.length > 0 && handlers.onLayersCreated) {
    handlers.onLayersCreated(layers);
  }
}
