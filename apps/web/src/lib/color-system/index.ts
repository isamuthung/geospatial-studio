/** Unified platform color system — named swatches, palettes, user customs. */

export {
  NAMED_COLORS,
  findNamedColor,
  namedColor,
  namedHex,
  type NamedColor,
  type NamedColorId,
} from "@/lib/color-system/named-colors";

export {
  bivariateMatrixFromCorners,
  clampRampCount,
  expandBivariateMatrix,
  hexToRgb,
  liftHex,
  mixHex,
  resamplePalette,
  rgbToHex,
  sampleRamp,
  sequentialFromAnchors,
  shadeHex,
  tintHex,
  type RampInterpolation,
} from "@/lib/color-system/interpolate";

export {
  DEFAULT_STARRED_IDS,
  MAX_STARRED_PALETTES,
  PALETTE_FOLDERS,
  PLATFORM_DEFAULTS,
  PLATFORM_PALETTES,
  PLATFORM_RAMPS,
  bivariateColors,
  categoricalColors,
  defaultPalette,
  familyColors,
  featuredPalettes,
  interpolationFor,
  palettePreviewColors,
  platformAccentHex,
  platformPaletteById,
  platformPalettesOfKind,
  platformSimpleColors,
  registerPaletteResolver,
  sequentialColors,
  type ColorPalette,
  type PaletteKind,
  type PlatformRampRecord,
} from "@/lib/color-system/palettes";

export { canonicalPaletteId, LEGACY_PALETTE_IDS } from "@/lib/color-system/legacy-palette-ids";

export {
  allPalettes,
  deleteCustomPalette,
  effectiveStarredIds,
  findPalette,
  getPreferredPaletteId,
  hydrateCustomPalettesFromServer,
  isPaletteStarred,
  listCustomPalettes,
  newCustomPaletteId,
  persistCustomPalettesToServer,
  saveCustomPalette,
  setPreferredPaletteId,
  starPalette,
  starredPalettes,
  toggleStarPalette,
  unstarPalette,
  type CustomColorPalette,
} from "@/lib/color-system/user-palettes";
