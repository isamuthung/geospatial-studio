"use client";

import { useEffect, useState } from "react";

import type { ProjectLayer } from "@/lib/projects";

type NwsJob = {
  jobId: string;
  status: string;
  phase: string;
  message: string;
  startedAt?: string | null;
  layerId?: string | null;
  layerTitle?: string | null;
  rows?: number;
  points?: number;
  hours?: number;
  fetchedAt?: string | null;
  error?: string | null;
  layer?: ProjectLayer | null;
};

export function NwsForecastPane({
  projectId,
  onBack,
  onCompiled,
  refreshLayerId,
}: {
  projectId: string;
  onBack: () => void;
  onCompiled: (layer: ProjectLayer) => void;
  refreshLayerId?: string | null;
}) {
  const [spacingKm, setSpacingKm] = useState(5);
  const [title, setTitle] = useState("NWS Forecast");
  const [error, setError] = useState<string | null>(null);
  const [job, setJob] = useState<NwsJob | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!job || (job.status !== "queued" && job.status !== "running")) return;
    let cancelled = false;
    const tick = window.setInterval(async () => {
      const res = await fetch(
        `/api/projects/${projectId}/services/nws-forecast/${job.jobId}`,
      );
      const data = (await res.json().catch(() => null)) as NwsJob | null;
      if (cancelled || !data) return;
      setJob(data);
      if (data.status === "done" && data.layer) {
        onCompiled(data.layer);
        setBusy(false);
      } else if (data.status === "error") {
        setError(data.error || data.message || "The forecast failed.");
        setBusy(false);
      }
    }, 1200);
    return () => {
      cancelled = true;
      window.clearInterval(tick);
    };
  }, [job, job?.jobId, job?.status, onCompiled, projectId]);

  const start = async () => {
    setError(null);
    setBusy(true);
    setJob(null);
    const res = await fetch(`/api/projects/${projectId}/services/nws-forecast`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        spacingKm,
        maxPoints: 25,
        title: title.trim() || "NWS Forecast",
        refreshLayerId: refreshLayerId || null,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setBusy(false);
      setError(
        typeof data?.detail === "string"
          ? data.detail
          : "Could not start the NWS forecast.",
      );
      return;
    }
    setJob({
      jobId: data.jobId,
      status: "queued",
      phase: "queued",
      message: "Queued",
    });
  };

  return (
    <div className="flex h-full min-h-0 flex-col gap-4 p-4 text-sm text-zinc-800">
      <div className="flex items-center gap-2">
        <button
          type="button"
          className="rounded border border-zinc-300 px-2 py-1 text-xs"
          onClick={onBack}
        >
          Back
        </button>
        <h2 className="text-base font-semibold">NWS Forecast</h2>
      </div>
      <p className="text-xs leading-relaxed text-zinc-600">
        Samples the study-area centroid and a grid of points (default 5 km,
        max 25), deduplicates by NWS grid cell, and stores one row per point
        per hour for the next 48 hours from api.weather.gov.
      </p>
      <label className="flex flex-col gap-1 text-xs font-medium">
        Output name
        <input
          className="rounded border border-zinc-300 px-2 py-1.5 text-sm font-normal"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          disabled={busy}
        />
      </label>
      <label className="flex flex-col gap-1 text-xs font-medium">
        Grid spacing (km)
        <input
          type="number"
          min={0.5}
          max={50}
          step={0.5}
          className="rounded border border-zinc-300 px-2 py-1.5 text-sm font-normal"
          value={spacingKm}
          onChange={(e) => setSpacingKm(Number(e.target.value) || 5)}
          disabled={busy}
        />
      </label>
      {error ? (
        <p className="rounded border border-red-200 bg-red-50 px-2 py-1.5 text-xs text-red-700">
          {error}
        </p>
      ) : null}
      {job ? (
        <p className="rounded border border-zinc-200 bg-zinc-50 px-2 py-1.5 text-xs text-zinc-700">
          {job.message}
          {job.status === "done"
            ? ` · ${job.points ?? 0} points · ${job.hours ?? 48} h · ${job.rows ?? 0} rows`
            : ""}
        </p>
      ) : null}
      <button
        type="button"
        className="mt-auto rounded bg-zinc-900 px-3 py-2 text-sm font-medium text-white disabled:opacity-50"
        disabled={busy}
        onClick={() => void start()}
      >
        {busy
          ? "Fetching…"
          : refreshLayerId
            ? "Refresh Forecast"
            : "Fetch Forecast"}
      </button>
    </div>
  );
}
