import Link from "next/link";
import type { ReactNode } from "react";

import { InstantNavLink } from "@/components/home/InstantNavLink";

export function EmptyState({
  title,
  actionLabel,
  actionHref,
}: {
  title: string;
  actionLabel?: string;
  actionHref?: string;
}) {
  return (
    <div className="flex min-h-[280px] flex-1 items-center justify-center rounded-lg border border-dashed border-zinc-300 bg-white px-6 py-12">
      <div className="text-center">
        <p className="text-sm font-medium text-zinc-500">{title}</p>
        {actionLabel && actionHref ? (
          <Link
            href={actionHref}
            className="mt-3 inline-flex rounded-md border border-zinc-300 bg-white px-3 py-1.5 text-xs font-medium text-zinc-900 hover:bg-zinc-50"
          >
            {actionLabel}
          </Link>
        ) : null}
      </div>
    </div>
  );
}

export function ComingSoon({
  title,
  blurb,
}: {
  title: string;
  blurb?: string;
}) {
  return (
    <div className="rounded-lg border border-dashed border-zinc-300 bg-white px-6 py-10 text-center">
      <p className="text-sm font-medium text-zinc-700">{title}</p>
      <p className="mt-1.5 text-xs text-zinc-500">
        {blurb || "Coming in a later section."}
      </p>
    </div>
  );
}

export function tabSlug(label: string): string {
  return label.toLowerCase().replace(/\s+/g, "-");
}

/**
 * Catalog-style underline ribbon.
 * Use `param` + `query` for nested ribbons (e.g. visibility + section).
 */
export function Subtabs({
  tabs,
  active,
  basePath,
  param = "tab",
  query = {},
  className = "",
  onTabClick,
}: {
  tabs: string[];
  active: string;
  basePath: string;
  /** Query key for this ribbon (default `tab`). */
  param?: string;
  /** Other query keys to preserve when switching. */
  query?: Record<string, string | undefined>;
  className?: string;
  /** Fires immediately on click so the body can swap before the URL updates. */
  onTabClick?: (slug: string) => void;
}) {
  const activeSlug = tabSlug(active);
  return (
    <div
      className={`mb-3 flex flex-wrap gap-1 border-b border-zinc-200 pb-0 ${className}`}
    >
      {tabs.map((tab) => {
        const slug = tabSlug(tab);
        const params = new URLSearchParams();
        for (const [k, v] of Object.entries(query)) {
          if (v) params.set(k, v);
        }
        params.set(param, slug);
        const href = `${basePath}?${params.toString()}`;
        const isActive = activeSlug === slug;
        return (
          <InstantNavLink
            key={tab}
            href={href}
            scroll={false}
            onClick={() => onTabClick?.(slug)}
            className={`-mb-px border-b-2 px-2.5 py-1.5 text-xs font-medium transition ${
              isActive
                ? "border-sky-600 text-zinc-900"
                : "border-transparent text-zinc-500 hover:text-zinc-800"
            }`}
          >
            {tab}
          </InstantNavLink>
        );
      })}
    </div>
  );
}

/** Button ribbon for pop-out panes (no URL change). */
export function PaneTabs({
  tabs,
  active,
  onChange,
  counts,
  className = "",
}: {
  tabs: readonly string[] | string[];
  active: string;
  onChange: (tab: string) => void;
  counts?: Record<string, number>;
  className?: string;
}) {
  const activeSlug = tabSlug(active);
  return (
    <div
      className={`mb-3 flex flex-wrap gap-1 border-b border-zinc-200 pb-0 ${className}`}
    >
      {tabs.map((tab) => {
        const isActive = activeSlug === tabSlug(tab);
        const count = counts?.[tab];
        return (
          <button
            key={tab}
            type="button"
            onClick={() => onChange(tab)}
            className={`-mb-px border-b-2 px-2.5 py-1.5 text-xs font-medium transition ${
              isActive
                ? "border-sky-600 text-zinc-900"
                : "border-transparent text-zinc-500 hover:text-zinc-800"
            }`}
          >
            {tab}
            {typeof count === "number" ? (
              <span className="ml-1 font-normal text-zinc-400">{count}</span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

export function HomePanelPlaceholder({
  className = "",
}: {
  className?: string;
}) {
  return (
    <div
      className={`w-full max-w-lg space-y-3 py-5 ${className}`}
      role="status"
      aria-live="polite"
      aria-busy="true"
      aria-label="Loading"
    >
      <div className="h-2.5 w-24 rounded-full bg-zinc-200" />
      <div className="h-8 w-full rounded-md bg-zinc-100" />
      <div className="space-y-2.5 rounded-md bg-zinc-100 px-3 py-3.5">
        <div className="h-2.5 w-full rounded-full bg-zinc-200" />
        <div className="h-2.5 w-[78%] rounded-full bg-zinc-200" />
        <div className="h-2.5 w-[52%] rounded-full bg-zinc-200" />
      </div>
    </div>
  );
}

export function HomeTableSpinner({
  label,
  className = "",
}: {
  label?: string;
  className?: string;
}) {
  return (
    <div className={className || undefined}>
      <HomePanelPlaceholder />
      {label ? <p className="text-xs text-zinc-500">{label}</p> : null}
    </div>
  );
}

export function PageHeader({
  title,
  actions,
}: {
  title: string;
  actions?: ReactNode;
}) {
  return (
    <div className="mb-4 flex items-start justify-between gap-3">
      <h1 className="text-xl font-semibold tracking-tight text-zinc-950">{title}</h1>
      {actions}
    </div>
  );
}

