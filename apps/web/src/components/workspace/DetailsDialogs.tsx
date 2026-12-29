"use client";

import { createPortal } from "react-dom";

import type { BoundaryStats } from "@/lib/geo-stats";
import { formatKm, formatKm2 } from "@/lib/geo-stats";

type StudyBoundaryDetailsProps = {
  open: boolean;
  stats: BoundaryStats | null;
  onClose: () => void;
};

export function StudyBoundaryDetailsDialog({
  open,
  stats,
  onClose,
}: StudyBoundaryDetailsProps) {
  if (!open || typeof document === "undefined") return null;
  // Portal to body — MapGroupCard (and other board cards) use transforms, which
  // would otherwise trap `fixed` and grey out only the card/half the viewport.
  return createPortal(
    <div
      className="fixed inset-0 z-[300] flex items-center justify-center bg-black/25 p-4"
      role="presentation"
      onPointerDown={(e) => {
        if (e.target !== e.currentTarget) return;
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="study-boundary-details-title"
        className="w-full max-w-sm rounded-lg border border-zinc-200 bg-white p-4 shadow-xl"
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-2">
          <h2
            id="study-boundary-details-title"
            className="text-base font-semibold text-zinc-950"
          >
            Study Boundary
          </h2>
          <button
            type="button"
            className="rounded p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
            onClick={onClose}
            aria-label="Close"
          >
            ✕
          </button>
        </div>
        {!stats ? (
          <p className="mt-3 text-sm text-zinc-500">
            No boundary geometry available.
          </p>
        ) : (
          <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2.5 text-xs text-zinc-700">
            <Stat label="Type" value={stats.geometryType} />
            <Stat label="Vertices" value={stats.vertices.toLocaleString()} />
            <Stat
              label={stats.areaKm2 != null ? "Perimeter" : "Length"}
              value={formatKm(stats.lengthKm)}
            />
            {stats.areaKm2 != null ? (
              <Stat label="Area" value={formatKm2(stats.areaKm2)} />
            ) : null}
            {stats.rings > 1 ? (
              <Stat label="Rings" value={String(stats.rings)} />
            ) : null}
            {stats.bbox ? (
              <div className="col-span-2">
                <dt className="text-[10px] font-medium tracking-wide text-zinc-400 uppercase">
                  Bounding box
                </dt>
                <dd className="mt-0.5 font-mono text-[10px] leading-relaxed text-zinc-600">
                  {stats.bbox.map((n) => n.toFixed(4)).join(", ")}
                </dd>
              </div>
            ) : null}
          </dl>
        )}
      </div>
    </div>,
    document.body,
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-[10px] font-medium tracking-wide text-zinc-400 uppercase">
        {label}
      </dt>
      <dd className="mt-0.5 font-medium text-zinc-800">{value}</dd>
    </div>
  );
}

type MapDetailsProps = {
  open: boolean;
  title: string;
  overlayCount: number;
  description?: string | null;
  hasStudyArea?: boolean;
  onClose: () => void;
};

export function MapDetailsDialog({
  open,
  title,
  overlayCount,
  description,
  hasStudyArea,
  onClose,
}: MapDetailsProps) {
  if (!open || typeof document === "undefined") return null;
  return createPortal(
    <div
      className="fixed inset-0 z-[300] flex items-center justify-center bg-black/25 p-4"
      role="presentation"
      onPointerDown={(e) => {
        if (e.target !== e.currentTarget) return;
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        className="w-full max-w-md rounded-lg border border-zinc-200 bg-white p-4 shadow-xl"
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-2">
          <h2 className="text-base font-semibold text-zinc-950">{title}</h2>
          <button
            type="button"
            className="rounded p-1 text-zinc-400 hover:bg-zinc-100"
            onClick={onClose}
            aria-label="Close"
          >
            ✕
          </button>
        </div>
        <p className="mt-2 text-sm text-zinc-600">
          {overlayCount} overlay layer{overlayCount === 1 ? "" : "s"}
        </p>
        {hasStudyArea ? (
          <span className="mt-2 inline-block rounded border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-[10px] font-medium text-emerald-800">
            Study Area Set
          </span>
        ) : (
          <span className="mt-2 inline-block rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-900">
            No study area
          </span>
        )}
        {description ? (
          <p className="mt-3 text-sm text-zinc-600">{description}</p>
        ) : (
          <p className="mt-3 text-sm text-zinc-400">
            Map group for clipped project layers drawn on the left map view.
          </p>
        )}
      </div>
    </div>,
    document.body,
  );
}
