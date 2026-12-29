"use client";

import { Loader2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import {
  emptyLegend,
  valuesFor,
  type RasterLegend,
  type RasterPaletteRow,
} from "@/lib/raster-legend";

type ColorPayload = {
  palette?: RasterPaletteRow[];
  classCount?: number;
  paletteTruncated?: boolean;
  colorSource?: string;
  scope?: string;
  message?: string;
  legend?: RasterLegend;
  rasterKind?: string;
};

export function RasterLegendEditor({
  sourceId,
  projectId,
  projectLayerId,
  allowKindEdit = false,
}: {
  sourceId?: string | null;
  projectId?: string | null;
  projectLayerId?: string | null;
  allowKindEdit?: boolean;
}) {
  const [palette, setPalette] = useState<RasterPaletteRow[]>([]);
  const [legend, setLegend] = useState<RasterLegend>(emptyLegend());
  const [note, setNote] = useState<string | null>(null);
  const [classCount, setClassCount] = useState<number | null>(null);
  const [truncated, setTruncated] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState("");
  const [shown, setShown] = useState(80);
  const [rasterKind, setRasterKind] = useState<"categorical" | "continuous" | "">("");
  const [kindNote, setKindNote] = useState<string | null>(null);

  useEffect(() => {
    const url =
      projectId && projectLayerId
        ? `/api/projects/${projectId}/layers/${projectLayerId}/raster-colors`
        : sourceId
          ? `/api/catalog/sources/${sourceId}/raster-colors`
          : null;
    if (!url) {
      const id = window.setTimeout(() => {
        setLoading(false);
        setError("This raster is not linked to a catalog source.");
      }, 0);
      return () => window.clearTimeout(id);
    }
    let cancelled = false;
    const id = window.setTimeout(() => {
      setLoading(true);
      setError(null);
      void fetch(url)
        .then(async (res) => {
          const data = (await res.json().catch(() => ({}))) as ColorPayload & {
            detail?: string;
          };
          if (!res.ok) {
            throw new Error(
              typeof data.detail === "string"
                ? data.detail
                : "Could not read raster colors",
            );
          }
          return data;
        })
        .then((data) => {
          if (cancelled) return;
          setPalette(Array.isArray(data.palette) ? data.palette : []);
          setLegend(
            data.legend?.columns
              ? {
                  columns: data.legend.columns,
                  entries: data.legend.entries || {},
                  source: data.legend.source,
                  charts: data.legend.charts,
                }
              : emptyLegend(),
          );
          setNote(data.message || null);
          setClassCount(
            typeof data.classCount === "number" ? data.classCount : null,
          );
          setTruncated(Boolean(data.paletteTruncated));
          if (data.rasterKind === "continuous" || data.rasterKind === "categorical") {
            setRasterKind(data.rasterKind);
          }
        })
        .catch((err: unknown) => {
          if (cancelled) return;
          setPalette([]);
          setError(err instanceof Error ? err.message : "Could not read raster colors");
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(id);
    };
  }, [projectId, projectLayerId, sourceId]);

  const filtered = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return palette;
    return palette.filter((row) => {
      if (row.value.toLowerCase().includes(q)) return true;
      if (row.color.toLowerCase().includes(q)) return true;
      return valuesFor(legend, row.value).some((cell) =>
        cell.toLowerCase().includes(q),
      );
    });
  }, [filter, palette, legend]);

  const visible = filtered.slice(0, shown);
  const listedLabel =
    classCount == null
      ? null
      : classCount > palette.length
        ? `${palette.length.toLocaleString()} of ${classCount.toLocaleString()}`
        : `${palette.length.toLocaleString()} colors`;

  if (loading) {
    return (
      <div className="flex items-center gap-2 text-[12px] text-zinc-500">
        <Loader2 className="size-3.5 animate-spin" />
        Reading colors from the raster…
      </div>
    );
  }

  return (
    <div className="space-y-2">
      {error ? <p className="text-[11px] text-rose-700">{error}</p> : null}
      {allowKindEdit && sourceId ? (
        <label className="block text-[11px] text-zinc-600">
          Raster kind
          <select
            className="mt-1 w-full rounded-md border border-zinc-200 px-2 py-1.5 text-[12px]"
            value={rasterKind}
            onChange={(e) => {
              const next = e.target.value === "continuous" ? "continuous" : "categorical";
              setRasterKind(next);
              setKindNote(null);
              void fetch(`/api/catalog/sources/${sourceId}/raster-kind`, {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ rasterKind: next }),
              })
                .then(async (res) => {
                  if (!res.ok) {
                    const data = (await res.json().catch(() => ({}))) as { detail?: string };
                    setKindNote(data.detail || "Could not save raster kind");
                    return;
                  }
                  setKindNote("Saved. This does not rewrite the grid.");
                })
                .catch(() => setKindNote("Could not save raster kind"));
            }}
          >
            <option value="" disabled>
              Choose…
            </option>
            <option value="categorical">Categorical</option>
            <option value="continuous">Continuous</option>
          </select>
          {kindNote ? <p className="mt-1 text-[11px] text-zinc-500">{kindNote}</p> : null}
        </label>
      ) : null}

      <div className="flex items-center gap-2">
        <input
          value={filter}
          onChange={(e) => {
            setFilter(e.target.value);
            setShown(80);
          }}
          placeholder="Filter code, color, or name"
          className="min-w-0 flex-1 rounded-md border border-zinc-200 px-2 py-1.5 text-[12px] outline-none focus:border-zinc-400"
        />
        {listedLabel ? (
          <p className="shrink-0 text-[11px] tabular-nums text-zinc-400">
            {listedLabel}
            {truncated ? "+" : ""}
          </p>
        ) : null}
      </div>

      {palette.length === 0 ? (
        <p className="text-[12px] text-zinc-500">
          {note || "No colored cells were found."}
        </p>
      ) : (
        <div className="overflow-hidden rounded-md border border-zinc-200">
          <div className="no-scrollbar max-h-[420px] overflow-auto">
            <table className="w-full min-w-[520px] text-left text-[11px]">
              <thead className="sticky top-0 z-[1] bg-zinc-50 text-zinc-500">
                <tr>
                  <th className="whitespace-nowrap px-2 py-2 font-medium">Color</th>
                  <th className="whitespace-nowrap px-2 py-2 font-medium">Hex</th>
                  <th className="whitespace-nowrap px-2 py-2 font-medium">Code</th>
                  <th className="whitespace-nowrap px-2 py-2 font-medium">Share</th>
                  {legend.columns.map((column) => (
                    <th key={column} className="whitespace-nowrap px-2 py-2 font-medium">
                      {column}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {visible.map((row) => {
                  const cells = valuesFor(legend, row.value);
                  return (
                    <tr key={row.value} className="border-t border-zinc-100">
                      <td className="px-2 py-1.5">
                        <span
                          className="inline-block size-4 rounded-sm border border-zinc-200"
                          style={{ background: row.color }}
                        />
                      </td>
                      <td className="px-2 py-1.5 font-mono text-zinc-800">
                        {row.color.toUpperCase()}
                      </td>
                      <td className="px-2 py-1.5 font-mono text-zinc-600">{row.value}</td>
                      <td className="px-2 py-1.5 tabular-nums text-zinc-700">
                        {row.percent > 0 ? `${row.percent.toFixed(1)}%` : "<0.1%"}
                      </td>
                      {legend.columns.map((column, index) => (
                        <td key={`${row.value}-${column}`} className="whitespace-nowrap px-2 py-1.5 text-zinc-800">
                          {cells[index] || "—"}
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {shown < filtered.length ? (
            <button
              type="button"
              onClick={() => setShown((count) => count + 80)}
              className="w-full border-t border-zinc-100 px-2 py-2 text-[11px] font-medium text-zinc-600 hover:bg-zinc-50"
            >
              Show more ({(filtered.length - shown).toLocaleString()} left)
            </button>
          ) : null}
        </div>
      )}
    </div>
  );
}
