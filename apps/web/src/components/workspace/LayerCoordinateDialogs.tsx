"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

import { analysisCrsLabel } from "@/lib/analysis-crs";

type CoordinateInfo = {
  coverageKind?: string | null;
  sourceEpsg?: number | null;
  sourceCrs?: string | null;
  storedEpsg?: number | null;
  storedCrs?: string | null;
  datum?: string | null;
  pixelSize?: number[] | null;
  rasterKind?: string | null;
  analysisSrid?: number | null;
  distance?: number | null;
  units?: string | null;
  detail?: string;
};

function crsLine(code: number | null | undefined, name: string | null | undefined): string {
  if (!code) return "Unknown";
  return name ? `EPSG:${code} · ${name}` : `EPSG:${code}`;
}

export function CoordinateInfoDialog({
  projectId,
  layerId,
  title,
  onClose,
}: {
  projectId: string;
  layerId: string;
  title: string;
  onClose: () => void;
}) {
  const [info, setInfo] = useState<CoordinateInfo | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void fetch(
        `/api/projects/${projectId}/layers/${layerId}/coordinate-info`,
      )
        .then(async (res) => {
          const data = (await res.json().catch(() => ({}))) as CoordinateInfo;
          if (!res.ok) {
            throw new Error(data.detail || "Could not read coordinate info");
          }
          return data;
        })
        .then((data) => {
          if (!cancelled) setInfo(data);
        })
        .catch((err: unknown) => {
          if (!cancelled) {
            setError(err instanceof Error ? err.message : "Could not read coordinate info");
          }
        });
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [projectId, layerId]);

  const raster = info?.coverageKind === "raster";
  if (typeof document === "undefined") return null;
  return createPortal(
    <div
      className="fixed inset-0 z-[500] flex items-center justify-center bg-zinc-900/30 p-4 backdrop-blur-md"
      onMouseDown={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="coordinate-system-title"
        className="flex h-80 w-[min(28rem,calc(100vw-2rem))] flex-col overflow-hidden rounded-lg border border-zinc-200 bg-white shadow-xl"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-zinc-100 px-4 py-3">
          <div className="min-w-0">
            <p className="text-[11px] font-medium tracking-wide text-zinc-500 uppercase">
              Coordinate System
            </p>
            <h3 id="coordinate-system-title" className="truncate text-[14px] font-semibold text-zinc-900">
              {title}
            </h3>
          </div>
          <button type="button" className="text-zinc-400 hover:text-zinc-700" onClick={onClose}>
            ✕
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
          {error ? <p className="text-[12px] text-red-700">{error}</p> : null}
          {!info && !error ? <p className="text-[12px] text-zinc-500">Reading…</p> : null}
          {info ? (
            <dl className="space-y-2 text-[12px] text-zinc-700">
              <Row label="Original source" value={crsLine(info.sourceEpsg, info.sourceCrs)} />
              <Row label="Stored as" value={crsLine(info.storedEpsg, info.storedCrs)} />
              <Row label="Datum" value={info.datum || "—"} />
              {raster ? (
                <>
                  <Row
                    label="Pixel size"
                    value={
                      info.pixelSize && info.pixelSize.length === 2
                        ? `${info.pixelSize[0]}, ${info.pixelSize[1]}`
                        : "—"
                    }
                  />
                  <Row label="Raster kind" value={info.rasterKind || "—"} />
                </>
              ) : null}
              {info.analysisSrid ? (
                <Row
                  label="Made with"
                  value={`${analysisCrsLabel(info.analysisSrid)}${
                    info.distance != null ? ` · ${info.distance} ${info.units || ""}` : ""
                  }`}
                />
              ) : null}
            </dl>
          ) : null}
        </div>
      </div>
    </div>,
    document.body,
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-zinc-500">{label}</dt>
      <dd className="text-right text-zinc-800">{value}</dd>
    </div>
  );
}
