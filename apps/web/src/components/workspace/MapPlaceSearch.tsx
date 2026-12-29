"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2, Search } from "lucide-react";

import { MapChromeBtn } from "@/components/workspace/WorkspaceChromeButtons";
import { studyContainsLngLat } from "@/lib/references/study-mask";

type PlaceHit = {
  title: string;
  detail: string;
  lng: number;
  lat: number;
  zoom: number;
  area?: boolean;
  osmType?: string | null;
  osmId?: string | null;
};

type Props = {
  studyArea: unknown;
  density?: "compact" | "standard";
  onPick: (place: PlaceHit & {
    geometry?: { type: string; coordinates?: unknown } | null;
  }) => void;
  onClear: () => void;
};

function studyBBox(
  value: unknown,
): [number, number, number, number] | null {
  let west = Infinity;
  let south = Infinity;
  let east = -Infinity;
  let north = -Infinity;
  const walk = (node: unknown) => {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) {
      if (
        node.length >= 2 &&
        typeof node[0] === "number" &&
        typeof node[1] === "number"
      ) {
        west = Math.min(west, node[0]);
        east = Math.max(east, node[0]);
        south = Math.min(south, node[1]);
        north = Math.max(north, node[1]);
        return;
      }
      for (const child of node) walk(child);
      return;
    }
    const rec = node as {
      coordinates?: unknown;
      geometry?: unknown;
      features?: unknown;
    };
    if (rec.coordinates) walk(rec.coordinates);
    if (rec.geometry) walk(rec.geometry);
    if (rec.features) walk(rec.features);
  };
  walk(value);
  if (![west, south, east, north].every(Number.isFinite)) return null;
  return [west, south, east, north];
}

/** Address and place search for the map ribbon. Suggestions stay in the study area. */
const suggestionCache = new Map<string, PlaceHit[]>();

function cacheKey(q: string, boxKey: string): string {
  return `${q.toLowerCase()}|${boxKey}`;
}

function cachedSuggestions(q: string, boxKey: string): PlaceHit[] | null {
  const exact = suggestionCache.get(cacheKey(q, boxKey));
  if (exact) return exact;
  const needle = q.toLowerCase();
  let best: PlaceHit[] | null = null;
  let bestLen = -1;
  for (const [key, hits] of suggestionCache) {
    const [prefix, box] = key.split("|");
    if (box !== boxKey || !prefix || prefix.length >= needle.length) continue;
    if (!needle.startsWith(prefix) || prefix.length <= bestLen) continue;
    const matched = hits.filter((hit) =>
      `${hit.title} ${hit.detail}`.toLowerCase().includes(needle),
    );
    if (!matched.length) continue;
    best = matched;
    bestLen = prefix.length;
  }
  return best;
}

export function MapPlaceSearch({
  studyArea,
  density = "compact",
  onPick,
  onClear,
}: Props) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<PlaceHit[]>([]);
  const [loading, setLoading] = useState(false);
  const [note, setNote] = useState("");
  const [expanded, setExpanded] = useState(false);
  const [suggestOpen, setSuggestOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const suppressQuery = useRef<string | null>(null);
  const box = studyBBox(studyArea);
  const boxKey = box ? box.map((n) => n.toFixed(2)).join(",") : "";

  useEffect(() => {
    if (!expanded) return;
    const id = window.setTimeout(() => inputRef.current?.focus(), 0);
    return () => window.clearTimeout(id);
  }, [expanded]);

  useEffect(() => {
    const q = query.trim();
    if (!expanded || q.length < 1 || suppressQuery.current === q) {
      const id = window.setTimeout(() => {
        setLoading(false);
        if (suppressQuery.current === q || q.length < 1) {
          setResults([]);
          setNote("");
        }
      }, 0);
      return () => window.clearTimeout(id);
    }
    const remembered = cachedSuggestions(q, boxKey);
    const ctrl = new AbortController();
    const id = window.setTimeout(() => {
      if (remembered) {
        setResults(remembered);
        setNote("");
        setLoading(false);
      } else {
        setLoading(true);
      }
      const params = new URLSearchParams({ q });
      if (boxKey) {
        const [west, south, east, north] = boxKey.split(",");
        params.set("west", west);
        params.set("south", south);
        params.set("east", east);
        params.set("north", north);
      }
      void (async () => {
        try {
          const res = await fetch(`/api/map-search?${params}`, {
            signal: ctrl.signal,
          });
          const data = (await res.json().catch(() => null)) as {
            results?: PlaceHit[];
            detail?: string;
          } | null;
          if (suppressQuery.current === q) return;
          if (!res.ok || !data?.results) {
            if (!remembered) {
              setResults([]);
              setNote(data?.detail || "Place search is unavailable");
            }
            return;
          }
          const inside = studyArea
            ? data.results.filter((hit) =>
                studyContainsLngLat(hit.lng, hit.lat, studyArea),
              )
            : data.results;
          const shown = inside.length ? inside : data.results;
          suggestionCache.set(cacheKey(q, boxKey), shown);
          setResults(shown);
          setNote(shown.length ? "" : "No matches");
        } catch (err) {
          if (err instanceof DOMException && err.name === "AbortError") return;
          if (!remembered) {
            setResults([]);
            setNote("Place search is unavailable");
          }
        } finally {
          if (!ctrl.signal.aborted) setLoading(false);
        }
      })();
    }, remembered ? 40 : 80);
    return () => {
      window.clearTimeout(id);
      ctrl.abort();
    };
  }, [query, boxKey, expanded, studyArea]);

  function placeLabel(hit: PlaceHit): string {
    return hit.detail ? `${hit.title}, ${hit.detail}` : hit.title;
  }

  function choose(hit: PlaceHit) {
    const label = placeLabel(hit);
    suppressQuery.current = label;
    setQuery(label);
    setSuggestOpen(false);
    setResults([]);
    void (async () => {
      let geometry: { type: string; coordinates?: unknown } | null = null;
      if (hit.area && hit.osmType && hit.osmId) {
        try {
          const res = await fetch(
            `/api/map-search/boundary?osmType=${hit.osmType}&osmId=${hit.osmId}`,
          );
          const data = (await res.json().catch(() => null)) as {
            geometry?: { type: string; coordinates?: unknown } | null;
          } | null;
          if (res.ok && data?.geometry) geometry = data.geometry;
        } catch {
          geometry = null;
        }
      }
      onPick({ ...hit, geometry });
    })();
  }

  return (
    <div className="relative">
      {expanded ? (
        <div
          className="absolute right-full top-0 z-50 mr-2 w-56"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
        >
          <Search
            className="pointer-events-none absolute left-2 top-2 size-3.5 text-zinc-400"
            strokeWidth={1.75}
          />
          {loading ? (
            <Loader2 className="absolute right-2 top-2 size-3.5 animate-spin text-zinc-400" />
          ) : null}
          <input
            ref={inputRef}
            value={query}
            placeholder="Search Address"
            aria-label="Search Address"
            className="h-8 w-full rounded-lg border border-zinc-200 bg-white pl-7 pr-7 text-[12px] text-zinc-900 shadow-md outline-none placeholder:text-zinc-400 focus:border-zinc-400"
            onChange={(e) => {
              const next = e.target.value;
              suppressQuery.current = null;
              setQuery(next);
              setSuggestOpen(next.trim().length > 0);
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.preventDefault();
                if (suggestOpen) setSuggestOpen(false);
                else {
                  setExpanded(false);
                  onClear();
                }
                return;
              }
              if (e.key === "Enter" && results[0]) {
                e.preventDefault();
                choose(results[0]);
              }
            }}
          />
          {suggestOpen ? (
            <div className="absolute left-0 right-0 top-full mt-1 overflow-hidden rounded-lg border border-zinc-200 bg-white shadow-md">
              {results.length ? (
                <ul>
                  {results.map((hit) => (
                    <li key={`${hit.lng},${hit.lat},${hit.title}`}>
                      <button
                        type="button"
                        className="block w-full px-2.5 py-1.5 text-left hover:bg-zinc-50"
                        onClick={() => choose(hit)}
                      >
                        <span className="block truncate text-[12px] font-medium text-zinc-900">
                          {hit.title}
                        </span>
                        {hit.detail ? (
                          <span className="block truncate text-[10px] text-zinc-500">
                            {hit.detail}
                          </span>
                        ) : null}
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="px-2.5 py-2 text-[11px] text-zinc-500">
                  {loading ? "Searching..." : note || "No matches"}
                </p>
              )}
            </div>
          ) : null}
        </div>
      ) : null}
      <MapChromeBtn
        title={expanded ? "Hide search" : "Search"}
        density={density}
        active={expanded}
        onClick={() => {
          setExpanded((open) => {
            if (open) {
              setSuggestOpen(false);
              onClear();
            }
            return !open;
          });
        }}
      >
        <Search className="size-3.5" strokeWidth={1.75} />
      </MapChromeBtn>
    </div>
  );
}
