import {
  Archive,
  FileDown,
  FolderKanban,
  LayoutTemplate,
  LibraryBig,
  Palette,
  MapPinned,
  PanelLeftClose,
  Puzzle,
  Settings,
  Waypoints,
  type LucideIcon,
} from "lucide-react";

import type { IconName } from "@/lib/home-nav";

const ICONS: Record<IconName, LucideIcon> = {
  projects: FolderKanban,
  archived: Archive,
  storymaps: MapPinned,
  catalog: LibraryBig,
  style: Palette,
  templates: LayoutTemplate,
  exports: FileDown,
  workflows: Waypoints,
  plugins: Puzzle,
  settings: Settings,
  collapse: PanelLeftClose,
};

export function NavIcon({
  name,
  className = "size-4",
}: {
  name: IconName;
  className?: string;
}) {
  const Icon = ICONS[name];
  return (
    <Icon
      aria-hidden="true"
      className={className}
      strokeWidth={1.75}
      absoluteStrokeWidth
    />
  );
}
