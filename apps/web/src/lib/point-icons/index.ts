export {
  PLAIN_POINT_ICON_ID,
  iconIdUsesBadge,
  isPlainPointIconId,
} from "@/lib/point-icon-kind";

export {
  DEFAULT_STARRED_POINT_IDS,
  GROUP_COLOR,
  PLATFORM_POINT_ICONS,
  POINT_FOLDERS,
  groupLabel,
  pointIconById,
  type PlatformPointIcon,
  type PointFolder,
} from "@/lib/point-icons/catalog";

export { PointGlyph, defaultPointColor, pointColor } from "@/lib/point-icons/glyphs";

export {
  MAX_STARRED_POINT_ICONS,
  allPlatformPointIcons,
  deleteCustomPointIcon,
  resolvePointIcon,
  saveCustomPointIcon,
  effectiveStarredPointIds,
  hydratePointIconsFromServer,
  isPointIconStarred,
  resetPointIconColor,
  setPointIconColor,
  starredPointIcons,
  toggleStarPointIcon,
} from "@/lib/point-icons/user-point-icons";
