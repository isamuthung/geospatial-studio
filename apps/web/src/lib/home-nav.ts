
export type NavItem = {
  label: string;
  href: string;
  icon: IconName;
};

export type IconName =
  | "projects"
  | "archived"
  | "catalog"
  | "style"
  | "templates"
  | "exports"
  | "workflows"
  | "plugins"
  | "storymaps"
  | "settings"
  | "collapse";

export const HOME_NAV: NavItem[] = [
  { label: "Projects", href: "/home", icon: "projects" },
  { label: "Exports", href: "/home/exports", icon: "exports" },
  { label: "Catalog", href: "/home/catalog", icon: "catalog" },
  { label: "Style", href: "/home/style", icon: "style" },
  { label: "Templates", href: "/home/templates", icon: "templates" },
  { label: "Workflows", href: "/home/workflows", icon: "workflows" },
  { label: "Plug-Ins", href: "/home/plugins", icon: "plugins" },
];

/** Plug-Ins stay out of the way until PLUGINS_ENABLED is set. */
export function filterHomeNav(items: NavItem[], pluginsOn = false): NavItem[] {
  return items.filter((item) => item.href !== "/home/plugins" || pluginsOn);
}

export function isNavActive(pathname: string, href: string): boolean {
  const path = pathname.split("?")[0];
  const dest = href.split("?")[0];
  if (dest === "/home") {
    return path === "/home" || path === "/home/new" || path === "/onboarding";
  }
  return path === dest || path.startsWith(`${dest}/`);
}

export { homeRouteChrome, homeRouteFrame } from "@/lib/home-section-chrome";
