export {
  DEFAULT_STARRED_POLYGON_IDS,
  PLATFORM_POLYGON_FILLS,
  POLYGON_FOLDERS,
  polygonFillById,
  polygonFolderLabel,
  seedTextureValueFills,
  TEXTURE_HUE_IDS,
  type FillPattern,
  type PlatformPolygonFill,
} from "@/lib/polygon-fills/catalog";

export { PolygonPreviewMap, PolygonSwatch } from "@/lib/polygon-fills/swatch";

export {
  MAX_STARRED_POLYGON_FILLS,
  allPlatformPolygonFills,
  deleteCustomPolygonFill,
  effectiveStarredPolygonIds,
  hydratePolygonFillsFromServer,
  isPolygonFillStarred,
  polygonFillColor,
  resetPolygonFillColor,
  resolvePolygonFill,
  saveCustomPolygonFill,
  setPolygonFillColor,
  starredPolygonFills,
  toggleStarPolygonFill,
} from "@/lib/polygon-fills/user-polygon-fills";
