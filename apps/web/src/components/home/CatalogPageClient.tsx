"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";

import { CatalogManager } from "@/components/catalog/manage/CatalogManager";
import { HomeCatalogPanel } from "@/components/home/HomeCatalogPanel";
import { useHomeCatalogTab } from "@/components/home/HomeCatalogTab";
import { HomeTableSpinner } from "@/components/home/HomeChrome";
import type { CatalogSource } from "@/lib/catalog-types";

/** Library: every source, with adding and editing. */
function CatalogLibrary() {
  const [items, setItems] = useState<CatalogSource[] | null>(null);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/admin/catalog")
      .then(async (res) => {
        const data: unknown = res.ok ? await res.json() : null;
        if (cancelled) return;
        if (Array.isArray(data)) setItems(data as CatalogSource[]);
        else setError(true);
      })
      .catch(() => {
        if (!cancelled) setError(true);
      });
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  if (error) {
    return (
      <p className="py-6 text-sm text-zinc-600">
        The Catalog could not be loaded.{" "}
        <button
          type="button"
          className="font-medium text-zinc-900 underline"
          onClick={() => {
            setError(false);
            setAttempt((n) => n + 1);
          }}
        >
          Try Again
        </button>
      </p>
    );
  }
  if (!items) return <HomeTableSpinner />;
  return <CatalogManager initial={items} />;
}

export function CatalogPageClient() {
  const searchParams = useSearchParams();
  const { active } = useHomeCatalogTab(searchParams.get("tab"));
  // A tab stays mounted once opened, so a running import keeps its progress.
  const [seen, setSeen] = useState<ReadonlySet<string>>(() => new Set([active]));
  if (!seen.has(active)) setSeen(new Set([...seen, active]));

  return (
    <div>
      {seen.has("public") ? (
        <div className={active === "public" ? undefined : "hidden"}>
          <CatalogLibrary />
        </div>
      ) : null}
      {seen.has("private") ? (
        <div className={active === "private" ? undefined : "hidden"}>
          <HomeCatalogPanel scope="private" />
        </div>
      ) : null}
    </div>
  );
}
