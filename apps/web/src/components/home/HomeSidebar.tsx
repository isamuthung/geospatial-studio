"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";

import { InstantNavLink } from "@/components/home/InstantNavLink";
import { NavIcon } from "@/components/home/NavIcon";
import { HomeSettingsDialog } from "@/components/home/HomeSettingsDialog";
import type { AuthUser } from "@/lib/auth/api";
import { useHomeNavTransition } from "@/components/home/HomeNavTransition";
import { HOME_NAV, filterHomeNav, isNavActive } from "@/lib/home-nav";
import { usePluginsEnabled } from "@/lib/use-plugins-enabled";

type Props = {
  user: AuthUser;
};

export function HomeSidebar({ user }: Props) {
  const pathname = usePathname();
  const router = useRouter();
  const { pendingHref, begin } = useHomeNavTransition();
  const visualPath = pendingHref || pathname;
  const [collapsed, setCollapsed] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const pluginsOn = usePluginsEnabled();
  const items = useMemo(
    () => filterHomeNav(HOME_NAV, pluginsOn),
    [pluginsOn],
  );

  useEffect(() => {
    const hrefs = items.map((item) => item.href);
    const id = window.setTimeout(() => {
      for (const href of hrefs) void router.prefetch(href);
    }, 0);
    return () => window.clearTimeout(id);
  }, [router, items]);

  return (
    <aside
      className={`flex h-full min-h-0 shrink-0 flex-col overflow-hidden border-r border-zinc-200 bg-[#f7f8fa] transition-[width] ${
        collapsed ? "w-[56px]" : "w-[220px]"
      }`}
    >
      <div
        className={`flex h-11 shrink-0 items-center border-b border-zinc-200/80 ${
          collapsed
            ? "justify-center px-2"
            : "justify-between gap-1 px-2.5"
        }`}
      >
        {!collapsed ? (
          <Link
            href="/home"
            prefetch
            className="truncate text-[13px] font-semibold tracking-tight text-zinc-900"
          >
            Geospatial Intelligence
          </Link>
        ) : (
          <span className="sr-only">Geospatial Intelligence</span>
        )}
        <button
          type="button"
          onClick={() => setCollapsed((v) => !v)}
          title={collapsed ? "Expand Sidebar" : "Collapse Sidebar"}
          aria-label={collapsed ? "Expand Sidebar" : "Collapse Sidebar"}
          className={`rounded-md text-zinc-500 hover:bg-zinc-200/70 hover:text-zinc-800 ${
            collapsed
              ? "flex w-full items-center justify-center px-2 py-1.5"
              : "p-1"
          }`}
        >
          <NavIcon
            name="collapse"
            className={`size-[15px] ${collapsed ? "rotate-180" : ""}`}
          />
        </button>
      </div>

      <nav
        className="no-scrollbar min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-2 py-2 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden [&::-webkit-scrollbar]:h-0 [&::-webkit-scrollbar]:w-0"
        style={{ scrollbarWidth: "none" }}
      >
        <ul className="space-y-0.5">
          {items.map((item) => {
            const href = item.href;
            const active = isNavActive(visualPath, item.href);
            return (
              <li key={item.href}>
                <InstantNavLink
                  href={href}
                  title={item.label}
                  onClick={() => begin(href)}
                  className={`relative flex items-center gap-2 rounded-md px-2 py-1.5 text-[13px] transition ${
                    active
                      ? "bg-[#e8f0fa] font-medium text-zinc-900"
                      : "text-zinc-600 hover:bg-zinc-200/60 hover:text-zinc-900"
                  } ${collapsed ? "justify-center" : ""}`}
                >
                  <NavIcon name={item.icon} className="size-[15px] shrink-0 opacity-80" />
                  {!collapsed ? (
                    <span className="min-w-0 flex-1 truncate">{item.label}</span>
                  ) : null}
                </InstantNavLink>
              </li>
            );
          })}
        </ul>
      </nav>

      <div className="border-t border-zinc-200/80 px-2 py-2">
        <button
          type="button"
          title="Settings"
          onClick={() => setSettingsOpen(true)}
          className={`flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-[13px] text-zinc-600 transition hover:bg-zinc-200/60 hover:text-zinc-900 ${
            collapsed ? "justify-center" : ""
          }`}
        >
          <NavIcon name="settings" className="size-[15px] shrink-0 opacity-80" />
          {!collapsed ? <span>Settings</span> : null}
        </button>
      </div>
      {settingsOpen ? (
        <HomeSettingsDialog user={user} onClose={() => setSettingsOpen(false)} />
      ) : null}
    </aside>
  );
}
