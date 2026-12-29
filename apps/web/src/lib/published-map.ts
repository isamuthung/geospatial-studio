/** Published standalone maps (`/m/{slug}`) and map collections (`/c/{slug}`). */

import type { MapOverlay } from "@/components/workspace/WorkspaceMapView";
import type { FeatureCollection } from "@/lib/layer-filter";
import type { MapBlock } from "@/lib/workspace-board";
import { stackFromMap } from "@/lib/workspace-actions";

export type PublishedShareVisibility = "private" | "unlisted" | "public";

export type PublishedShare = {
  visibility: PublishedShareVisibility;
  requireSiSignIn: boolean;
  showInSearch: boolean;
};

export type PublishedMetadataVisibility = {
  author?: boolean;
  created?: boolean;
  published?: boolean;
  dataModified?: boolean;
  project?: boolean;
  description?: boolean;
};

export type PublishedLegendPlacement = "pane" | "map" | "both" | "hidden";

export type PublishedViewerSettings = {
  paneSide?: "left" | "right";
  legendPlacement?: PublishedLegendPlacement;
  showZoom?: boolean;
  showRuler?: boolean;
  showCredits?: boolean;
  metadata?: PublishedMetadataVisibility;
};

export type PublishedOverlayInspect = {
  /** When false, map clicks on this layer do nothing. Default true. */
  enabled?: boolean;
  displayField?: string | null;
  fieldAliases?: Record<string, string>;
  /**
   * Ordered allowlist of attribute fields. Undefined = all non-internal fields.
   * Empty array = hide all attributes.
   */
  visibleFields?: string[];
  /** Known field names (from publish-time sample) for the manage UI. */
  allFields?: string[];
  /** Inspect card copied at publish. Absent keeps the default field list. */
  cardTemplate?: import("@/lib/feature-card-template").CardTemplate | null;
};

export type PublishedMapOverlay = {
  id: string;
  data: FeatureCollection;
  color?: string;
  visible?: boolean;
  projectLayerId?: string;
  mapBlockId?: string;
  style?: MapOverlay["style"];
  kind?: MapOverlay["kind"];
  /** Draw shapes from this zoom. The layer stays in the list at wider views. */
  vectorMinZoom?: number;
  /** Hide shapes at this zoom and closer. The layer stays in the list. */
  vectorMaxZoom?: number;
  /** XYZ MVT template when the layer is too large to embed. */
  vectorTiles?: string[];
  vectorGeometry?: MapOverlay["vectorGeometry"];
  tileMinZoom?: number;
  /** Tiles include attribute columns, so the layer style and card can use them. */
  vectorAttributes?: boolean;
  markerStyle?: MapOverlay["markerStyle"];
  /** Author-facing display name override. */
  title?: string;
  /** Optional layer description shown when expanded. */
  description?: string;
  inspect?: PublishedOverlayInspect;
};

export type PublishedMapDocument = {
  version: 1;
  title: string;
  description?: string;
  author?: string | null;
  sourceMapBlockId: string;
  mapBlock: MapBlock;
  overlays: PublishedMapOverlay[];
  studyArea?: Record<string, unknown> | null;
  showMapLabels?: boolean;
  hideOutsideStudyArea?: boolean;
  keepLive?: boolean;
  camera?: { center: [number, number]; zoom: number } | null;
  share: PublishedShare;
  viewer?: PublishedViewerSettings;
  capturedAt: string;
};

export type PublishedCollectionItem = {
  mapSlug: string;
  mapVersion?: number;
  title: string;
  sourceMapBlockId?: string;
};

/** Public Collection landing page layout. */
export type PublishedCollectionLayoutId = "list" | "cards" | "hero";

export type PublishedCollectionBranding = {
  layout?: PublishedCollectionLayoutId;
  /** Hex accent, e.g. #0f766e */
  accentColor?: string;
  /** Data URL or https URL for a wide banner. */
  bannerImageUrl?: string | null;
  /** Data URL or https URL for a square/wide logo. */
  logoImageUrl?: string | null;
  showAuthor?: boolean;
  showDates?: boolean;
  showMapCount?: boolean;
};

export type PublishedCollectionDocument = {
  version: 1;
  title: string;
  description?: string;
  /** Optional display author on the public lobby. */
  author?: string;
  items: PublishedCollectionItem[];
  share: PublishedShare;
  branding?: PublishedCollectionBranding;
  capturedAt: string;
};

export const DEFAULT_COLLECTION_BRANDING: Required<
  Omit<PublishedCollectionBranding, "bannerImageUrl" | "logoImageUrl" | "accentColor">
> &
  Pick<PublishedCollectionBranding, "accentColor" | "bannerImageUrl" | "logoImageUrl"> = {
  layout: "list",
  accentColor: "#0f766e",
  bannerImageUrl: null,
  logoImageUrl: null,
  showAuthor: true,
  showDates: true,
  showMapCount: true,
};

export function resolveCollectionBranding(
  branding?: PublishedCollectionBranding | null,
): typeof DEFAULT_COLLECTION_BRANDING {
  const layout =
    branding?.layout === "cards" || branding?.layout === "hero"
      ? branding.layout
      : "list";
  const accent =
    typeof branding?.accentColor === "string" &&
    /^#[0-9a-fA-F]{6}$/.test(branding.accentColor.trim())
      ? branding.accentColor.trim()
      : DEFAULT_COLLECTION_BRANDING.accentColor;
  return {
    layout,
    accentColor: accent,
    bannerImageUrl: branding?.bannerImageUrl || null,
    logoImageUrl: branding?.logoImageUrl || null,
    showAuthor: branding?.showAuthor !== false,
    showDates: branding?.showDates !== false,
    showMapCount: branding?.showMapCount !== false,
  };
}

/** Resize an image file to a JPEG/PNG data URL for Collection branding. */
export async function imageFileToBrandingDataUrl(
  file: File,
  opts: { maxWidth: number; maxHeight: number; quality?: number },
): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(
    1,
    opts.maxWidth / Math.max(1, bitmap.width),
    opts.maxHeight / Math.max(1, bitmap.height),
  );
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Could not process image");
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();
  const mime = file.type === "image/png" ? "image/png" : "image/jpeg";
  const dataUrl = canvas.toDataURL(mime, opts.quality ?? 0.82);
  if (dataUrl.length > 900_000) {
    throw new Error("Image is too large — try a smaller file");
  }
  return dataUrl;
}

export const DEFAULT_PUBLISHED_VIEWER: Required<
  Omit<PublishedViewerSettings, "metadata">
> & { metadata: Required<PublishedMetadataVisibility> } = {
  paneSide: "left",
  legendPlacement: "map",
  showZoom: true,
  showRuler: true,
  showCredits: true,
  metadata: {
    author: true,
    created: false,
    published: true,
    dataModified: true,
    project: false,
    description: true,
  },
};

export function resolvePublishedViewer(
  viewer?: PublishedViewerSettings | null,
): typeof DEFAULT_PUBLISHED_VIEWER {
  return {
    paneSide: viewer?.paneSide === "right" ? "right" : "left",
    legendPlacement: viewer?.legendPlacement || "map",
    showZoom: viewer?.showZoom !== false,
    showRuler: viewer?.showRuler !== false,
    showCredits: viewer?.showCredits !== false,
    metadata: {
      author: viewer?.metadata?.author !== false,
      created: viewer?.metadata?.created === true,
      published: viewer?.metadata?.published !== false,
      dataModified: viewer?.metadata?.dataModified !== false,
      project: viewer?.metadata?.project === true,
      description: viewer?.metadata?.description !== false,
    },
  };
}

export function newPublishSlug(prefix: "map" | "mc"): string {
  return `${prefix}-${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Drop heavy GeoJSON from data overlays before POST — the API hydrates from
 * project layer clips. Marker overlays keep their filtered points (do not
 * rehydrate as full layers).
 */
export function slimPublishedMapDocumentForTransport(
  doc: PublishedMapDocument,
): PublishedMapDocument {
  return {
    ...doc,
    overlays: doc.overlays.map((ov) =>
      ov.kind === "markers"
        ? ov
        : {
            ...ov,
            data: { type: "FeatureCollection", features: [] },
          },
    ),
  };
}

export function buildPublishedMapDocument(opts: {
  title: string;
  description?: string;
  mapBlock: MapBlock;
  overlays: MapOverlay[];
  studyArea?: Record<string, unknown> | null;
  showMapLabels?: boolean;
  hideOutsideStudyArea?: boolean;
  keepLive?: boolean;
  share: PublishedShare;
  viewer?: PublishedViewerSettings;
  camera?: { center: [number, number]; zoom: number } | null;
  /** Per project-layer inspect metadata from the workspace. */
  layerInspectById?: Record<
    string,
    {
      displayField?: string | null;
      fieldAliases?: Record<string, string> | null;
      cardTemplate?: import("@/lib/feature-card-template").CardTemplate | null;
    }
  >;
}): PublishedMapDocument {
  const mapId = opts.mapBlock.id;
  const stack = stackFromMap(opts.mapBlock);
  const layerIds = new Set(stack.map((e) => e.projectLayerId));
  const overlays: PublishedMapOverlay[] = opts.overlays
    .filter((ov) => {
      if (ov.mapBlockId && ov.mapBlockId === mapId) return true;
      if (ov.projectLayerId && layerIds.has(ov.projectLayerId)) return true;
      return false;
    })
    .map((ov) => {
      const meta = ov.projectLayerId
        ? opts.layerInspectById?.[ov.projectLayerId]
        : undefined;
      const allFields = collectOverlayFields(ov.data);
      return {
        id: ov.id,
        data: ov.data,
        color: ov.color,
        visible: ov.visible,
        projectLayerId: ov.projectLayerId,
        mapBlockId: ov.mapBlockId || mapId,
        style: ov.style,
        kind: ov.kind,
        vectorMinZoom: ov.vectorMinZoom,
        vectorMaxZoom: ov.vectorMaxZoom,
        vectorTiles: ov.vectorTiles,
        vectorGeometry: ov.vectorGeometry,
        tileMinZoom: ov.tileMinZoom,
        vectorAttributes: ov.vectorAttributes,
        markerStyle: ov.markerStyle,
        title: ov.title,
        inspect: {
          enabled: ov.kind !== "markers",
          displayField: meta?.displayField ?? null,
          fieldAliases: meta?.fieldAliases || undefined,
          cardTemplate: meta?.cardTemplate || undefined,
          allFields,
          // Default: all fields visible
          visibleFields: allFields.length ? [...allFields] : undefined,
        },
      };
    });

  // Ensure every stack layer has a data overlay stub so the API can hydrate.
  // Marker overlays must not count as covering the layer.
  const covered = new Set(
    overlays
      .filter((ov) => ov.kind !== "markers")
      .map((ov) => ov.projectLayerId)
      .filter((id): id is string => Boolean(id)),
  );
  for (const entry of stack) {
    if (!entry.projectLayerId || covered.has(entry.projectLayerId)) continue;
    const meta = opts.layerInspectById?.[entry.projectLayerId];
    overlays.push({
      id: `pub-${entry.projectLayerId}`,
      data: { type: "FeatureCollection", features: [] },
      visible: entry.visible !== false,
      projectLayerId: entry.projectLayerId,
      mapBlockId: mapId,
      title: entry.title,
      inspect: {
        enabled: true,
        displayField: meta?.displayField ?? null,
        fieldAliases: meta?.fieldAliases || undefined,
        cardTemplate: meta?.cardTemplate || undefined,
        allFields: [],
        visibleFields: undefined,
      },
    });
  }

  const description = opts.description?.trim() || undefined;

  return {
    version: 1,
    title: opts.title.trim() || opts.mapBlock.title || "Map",
    description,
    sourceMapBlockId: opts.mapBlock.id,
    mapBlock: { ...opts.mapBlock },
    overlays,
    studyArea: opts.studyArea ?? null,
    showMapLabels: Boolean(opts.showMapLabels),
    hideOutsideStudyArea: Boolean(opts.hideOutsideStudyArea),
    keepLive: Boolean(opts.keepLive),
    camera: opts.camera ?? null,
    share: opts.share,
    viewer: opts.viewer || { ...DEFAULT_PUBLISHED_VIEWER },
    capturedAt: new Date().toISOString(),
  };
}

export function collectOverlayFields(
  data?: FeatureCollection | null,
  sample = 80,
): string[] {
  const keys = new Set<string>();
  const features = data?.features || [];
  for (const feature of features.slice(0, sample)) {
    const props = feature.properties;
    if (!props || typeof props !== "object") continue;
    for (const key of Object.keys(props)) {
      if (!key.startsWith("__")) keys.add(key);
    }
  }
  return [...keys].sort((a, b) => a.localeCompare(b));
}

/** Project feature properties through the author allowlist (ordered). */
export function filterPublishedProperties(
  properties: Record<string, unknown> | null | undefined,
  inspect?: PublishedOverlayInspect | null,
): Record<string, unknown> {
  const entries = Object.entries(properties || {}).filter(
    ([key]) => !key.startsWith("__"),
  );
  if (inspect?.enabled === false) return {};
  const visible = inspect?.visibleFields;
  if (visible === undefined) return Object.fromEntries(entries);
  if (!visible.length) return {};
  const lower = new Map(entries.map(([k, v]) => [k.toLowerCase(), [k, v] as const]));
  const out: Record<string, unknown> = {};
  for (const field of visible) {
    const hit =
      entries.find(([k]) => k === field) ||
      lower.get(field.toLowerCase());
    if (hit) out[hit[0]] = hit[1];
  }
  return out;
}

export function localAttrTableFromOverlay(
  overlay: PublishedMapOverlay,
): { fields: string[]; rows: Record<string, unknown>[]; totalFeatures: number } {
  const features = overlay.data?.features || [];
  const inspect = overlay.inspect;
  let fields =
    inspect?.visibleFields !== undefined
      ? [...inspect.visibleFields]
      : inspect?.allFields?.length
        ? [...inspect.allFields]
        : collectOverlayFields(overlay.data, features.length || 80);
  if (!fields.length) {
    fields = collectOverlayFields(overlay.data, features.length || 80);
  }
  const rows = features.map((feature, index) => ({
    ...filterPublishedProperties(
      (feature.properties || {}) as Record<string, unknown>,
      {
        ...inspect,
        visibleFields: fields,
      },
    ),
    __feature_index: index,
  }));
  return {
    fields,
    rows,
    totalFeatures: features.length,
  };
}

export function overlayDisplayTitle(
  overlay: Pick<PublishedMapOverlay, "title" | "projectLayerId" | "kind">,
  mapBlock: MapBlock | null | undefined,
  index: number,
): string {
  if (overlay.kind === "markers") {
    return overlay.title?.trim() || "Markers";
  }
  if (overlay.title?.trim()) return overlay.title.trim();
  if (overlay.projectLayerId && mapBlock) {
    const stackTitle = stackFromMap(mapBlock).find(
      (item) => item.projectLayerId === overlay.projectLayerId,
    )?.title;
    if (stackTitle?.trim()) return stackTitle.trim();
  }
  return overlay.projectLayerId || `Layer ${index + 1}`;
}
