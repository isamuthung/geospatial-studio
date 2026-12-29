"use client";

import { useEffect, useMemo, useState } from "react";

import type { CatalogSource } from "@/lib/catalog-types";
import {
  cachedBoundaryRegions,
  cachedOnboardingBoundaryCatalog,
  prefetchBoundaryRegions,
  prefetchOnboardingBoundaryCatalog,
  type BoundaryRegionOption,
} from "@/lib/onboarding-boundary-catalog";

export type BoundaryState =
  | { type: "county"; countyName: string }
  | {
      type: "catalog";
      sourceId: string;
      featureName: string;
    }
  | null;

type County = BoundaryRegionOption;

function countyListKey(c: County): string {
  const fips = (c.fips || c.countyNum || "").trim();
  if (fips) return `fips-${fips}`;
  const normalized = (c.name || "")
    .trim()
    .replace(/\s+County$/i, "")
    .toLowerCase();
  return `name-${normalized || "unknown"}`;
}

type Props = {
  boundary: BoundaryState;
  onBoundaryChange: (b: BoundaryState) => void;
};

export function StudyAreaStep({ boundary, onBoundaryChange }: Props) {
  const warm = cachedOnboardingBoundaryCatalog();
  const [boundarySources, setBoundarySources] = useState<CatalogSource[]>(
    () => warm?.sources ?? [],
  );
  const [privateSourceIds, setPrivateSourceIds] = useState<Set<string>>(
    () => new Set(warm?.privateSourceIds ?? []),
  );
  const [regions, setRegions] = useState<County[]>([]);
  const [regionsSourceId, setRegionsSourceId] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(
    () => warm?.error ?? null,
  );
  const [loading, setLoading] = useState(() => !warm);
  const [regionsLoading, setRegionsLoading] = useState(false);
  const [datasetQuery, setDatasetQuery] = useState("");
  const [regionQuery, setRegionQuery] = useState("");
  const [boundarySourceId, setBoundarySourceId] = useState<string | null>(
    boundary?.type === "catalog" ? boundary.sourceId : null,
  );

  useEffect(() => {
    let cancelled = false;
    const id = window.setTimeout(() => {
      void prefetchOnboardingBoundaryCatalog({ refresh: true }).then((result) => {
        if (cancelled) return;
        setLoading(false);
        setBoundarySources(result.sources);
        setPrivateSourceIds(new Set(result.privateSourceIds));
        setLoadError(result.error);
        if (
          boundary?.type === "catalog" &&
          result.sources.some((s) => s.id === boundary.sourceId)
        ) {
          setBoundarySourceId(boundary.sourceId);
        } else if (boundary?.type === "county") {
          const byTitle = result.sources.find((s) =>
            /count(y|ies)/i.test(s.displayTitle || ""),
          );
          const legacy = result.sources.find((s) => s.layerId === "LAY-L001");
          const pick = byTitle || legacy || result.sources[0];
          if (pick) setBoundarySourceId(pick.id);
        }
      });
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(id);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- load once on mount; prefetch is cached
  }, []);

  const listSourceId = useMemo(() => {
    if (!boundarySourceId) return null;
    return boundarySourceId;
  }, [boundarySourceId, boundarySources]);

  useEffect(() => {
    if (!listSourceId) return;
    const sourceId = listSourceId;
    const warm = cachedBoundaryRegions(sourceId);
    let cancelled = false;
    const id = window.setTimeout(() => {
      if (warm) {
        if (cancelled) return;
        setRegions(warm);
        setRegionsSourceId(sourceId);
        setRegionsLoading(false);
        setLoadError(null);
        return;
      }
      setRegionsLoading(true);
      setLoadError(null);
      void prefetchBoundaryRegions(sourceId).then((rows) => {
        if (cancelled) return;
        setRegionsLoading(false);
        if (!rows) {
          setRegions([]);
          setRegionsSourceId(sourceId);
          setLoadError("Could Not Load Regions For This Boundary Dataset.");
          return;
        }
        setRegions(rows);
        setRegionsSourceId(sourceId);
      });
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(id);
    };
  }, [listSourceId]);

  const regionsForSelection = useMemo(() => {
    if (!listSourceId) return [];
    if (regionsSourceId === listSourceId) return regions;
    return cachedBoundaryRegions(listSourceId) ?? [];
  }, [listSourceId, regionsSourceId, regions]);

  const showRegionsLoading = Boolean(
    listSourceId &&
      regionsForSelection.length === 0 &&
      (regionsLoading || regionsSourceId !== listSourceId),
  );

  const filteredBoundaryList = useMemo(() => {
    const q = datasetQuery.trim().toLowerCase();
    if (!q) return boundarySources;
    return boundarySources.filter((s) =>
      `${s.displayTitle} ${s.description || ""}`.toLowerCase().includes(q),
    );
  }, [boundarySources, datasetQuery]);

  const filteredRegions = useMemo(() => {
    const seen = new Set<string>();
    const deduped: County[] = [];
    for (const c of regionsForSelection) {
      if (!c.name?.trim()) continue;
      const key = countyListKey(c);
      if (seen.has(key)) continue;
      seen.add(key);
      deduped.push(c);
    }
    const q = regionQuery.trim().toLowerCase();
    if (!q) return deduped;
    return deduped.filter((c) => c.name.toLowerCase().includes(q));
  }, [regionsForSelection, regionQuery]);

  return (
    <div className="mx-auto flex h-full min-h-0 w-full max-w-4xl flex-1 flex-col overflow-hidden px-4 py-3 sm:py-4">
      <h1 className="shrink-0 text-center text-xl font-semibold tracking-tight text-zinc-950">
        Study Boundary
      </h1>
      <p className="mt-0.5 shrink-0 text-center text-xs text-zinc-500">
        Pick A Curated Dataset. Layers Clip To This Area.
      </p>

      <div className="mt-3 grid min-h-0 flex-1 basis-0 grid-rows-1 gap-2 overflow-hidden lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
        <div className="flex h-full min-h-0 flex-col overflow-hidden rounded-lg border border-zinc-200 bg-white p-2.5">
          <div className="relative shrink-0">
            <SearchGlyph />
            <input
              value={datasetQuery}
              onChange={(e) => setDatasetQuery(e.target.value)}
              placeholder="Search Boundary Datasets…"
              className="h-8 w-full rounded-md border border-zinc-200 bg-white py-1 pl-7 pr-2 text-xs outline-none focus:border-zinc-400"
            />
          </div>
          <ul className="no-scrollbar mt-2 min-h-0 flex-1 basis-0 space-y-1 overflow-y-auto">
            {loading ? (
              <li className="rounded-md border border-zinc-100 bg-zinc-50 px-2 py-1.5 text-[11px] text-zinc-400">
                Loading Boundary Catalog…
              </li>
            ) : filteredBoundaryList.length > 0 ? (
              filteredBoundaryList.map((s) => {
                const selected = boundarySourceId === s.id;
                const scope = privateSourceIds.has(s.id) ? "Private" : "Public";
                return (
                  <li key={s.id}>
                    <button
                      type="button"
                      onClick={() => {
                        setBoundarySourceId(s.id);
                        setRegionQuery("");
                        if (
                          boundary?.type === "catalog" &&
                          boundary.sourceId === s.id
                        ) {
                          return;
                        }
                        onBoundaryChange(null);
                      }}
                      className={`w-full rounded-md border px-2 py-1.5 text-left ${
                        selected
                          ? "border-zinc-800 bg-white text-zinc-950"
                          : "border-zinc-200 bg-white text-zinc-700 hover:border-zinc-300"
                      }`}
                    >
                      <span className="block truncate text-[11px] font-medium">
                        {s.displayTitle}
                      </span>
                      <span className="mt-0.5 block text-[10px] text-zinc-400">
                        {scope}
                        {s.featureCount
                          ? ` · ${s.featureCount.toLocaleString()} features`
                          : ""}
                      </span>
                    </button>
                  </li>
                );
              })
            ) : (
              <li className="rounded-md border border-dashed border-amber-200 bg-amber-50/80 px-2 py-1.5 text-[11px] leading-snug text-amber-950">
                {loadError ||
                  "No Study-Boundary Sources Are Ready. Mark A Polygon Source As Study Boundary In Catalog And Ingest It."}
              </li>
            )}
          </ul>
        </div>

        <div className="flex h-full min-h-0 flex-col overflow-hidden rounded-lg border border-zinc-200 bg-white p-2.5 shadow-sm">
          {!boundarySourceId ? (
            <div className="flex min-h-0 flex-1 items-center justify-center text-xs text-zinc-400">
              Select A Boundary Dataset
            </div>
          ) : showRegionsLoading ? (
            <p className="p-3 text-xs text-zinc-500">Loading Regions…</p>
          ) : loadError && regionsForSelection.length === 0 ? (
            <div className="rounded-md border border-amber-200 bg-amber-50 px-2.5 py-2 text-xs text-amber-900">
              {loadError}
            </div>
          ) : (
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
              <div className="relative shrink-0">
                <SearchGlyph />
                <input
                  value={regionQuery}
                  onChange={(e) => setRegionQuery(e.target.value)}
                  placeholder="Search Regions…"
                  className="h-8 w-full rounded-md border border-zinc-200 bg-white py-1 pl-7 pr-2 text-xs outline-none focus:border-zinc-400"
                />
              </div>
              <ul
                role="radiogroup"
                className="no-scrollbar mt-2 min-h-0 flex-1 space-y-0.5 overflow-y-auto"
              >
                {filteredRegions.map((c) => {
                  const selected =
                    (boundary?.type === "catalog" &&
                      boundary.sourceId === boundarySourceId &&
                      boundary.featureName.toLowerCase() ===
                        c.name.toLowerCase()) ||
                    (boundary?.type === "county" &&
                      boundary.countyName.toLowerCase() ===
                        c.name.toLowerCase());
                  return (
                    <li key={countyListKey(c)}>
                      <button
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => {
                          if (!boundarySourceId) return;
                          onBoundaryChange({
                            type: "catalog",
                            sourceId: boundarySourceId,
                            featureName: c.name,
                          });
                        }}
                        className="flex w-full cursor-pointer items-center gap-2 rounded-md px-1.5 py-1.5 text-left text-xs text-zinc-800 hover:bg-zinc-50"
                      >
                        <span
                          className={`flex size-3.5 shrink-0 items-center justify-center rounded-full border ${
                            selected
                              ? "border-zinc-900 bg-zinc-900"
                              : "border-zinc-300"
                          }`}
                          aria-hidden
                        >
                          {selected ? (
                            <span className="size-1 rounded-full bg-white" />
                          ) : null}
                        </span>
                        <span>{c.name}</span>
                      </button>
                    </li>
                  );
                })}
                {filteredRegions.length === 0 ? (
                  <li className="px-2 py-3 text-center text-[11px] text-zinc-400">
                    No Regions Match
                  </li>
                ) : null}
              </ul>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function SearchGlyph() {
  return (
    <svg
      viewBox="0 0 16 16"
      className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-zinc-400"
      fill="none"
      aria-hidden
    >
      <circle cx="7" cy="7" r="4.5" stroke="currentColor" strokeWidth="1.4" />
      <path
        d="M10.5 10.5 13.5 13.5"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
      />
    </svg>
  );
}
