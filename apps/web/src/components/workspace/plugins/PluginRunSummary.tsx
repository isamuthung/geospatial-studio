"use client";

import { Trash2 } from "lucide-react";
import { useState } from "react";

import type { PluginReportSummary, PluginResultsSite, PluginRunRemoval, PluginRunStatus } from "@/lib/plugin-config";
import { sharePluginSite } from "@/lib/plugin-config";
import { formatShare, skipReasonTable } from "@/lib/plugin-run-summary";

function when(value: string | null): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export function PluginRunList({
  runs,
  selectedId,
  onSelect,
  onDelete,
}: {
  runs: PluginRunStatus[];
  selectedId: string | null;
  onSelect: (run: PluginRunStatus) => void;
  onDelete: (run: PluginRunStatus) => void;
}) {
  if (!runs.length) {
    return <p className="text-[12px] text-[var(--pp-muted)]">No runs yet.</p>;
  }
  return (
    <ul className="max-h-full space-y-0.5 overflow-auto">
      {runs.map((run) => (
        <li key={run.id} className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => onSelect(run)}
            className={`flex min-w-0 flex-1 items-baseline justify-between gap-2 rounded px-2 py-1 text-left text-[12px] ${
              run.id === selectedId ? "bg-[var(--pp-hover)] text-[var(--pp-fg)]" : "text-[var(--pp-fg)] hover:bg-[var(--pp-hover)]"
            }`}
          >
            <span className="min-w-0 truncate">
              <span className="font-medium text-[var(--pp-fg)]">
                {run.runLabel?.trim() || when(run.finishedAt || run.startedAt) || run.id}
              </span>
              <span className="ml-1.5 capitalize text-[var(--pp-muted)]">{run.state}</span>
            </span>
            <span className="shrink-0 text-[var(--pp-muted)]">{when(run.finishedAt || run.startedAt)}</span>
          </button>
          <button
            type="button"
            aria-label={`Delete run from ${when(run.finishedAt || run.startedAt)}`}
            onClick={() => onDelete(run)}
            className="inline-flex size-7 shrink-0 items-center justify-center rounded text-[var(--pp-muted)] hover:bg-[var(--pp-hover)] hover:text-[var(--pp-fg)]"
          >
            <Trash2 className="size-3.5" strokeWidth={1.75} />
          </button>
        </li>
      ))}
    </ul>
  );
}

export function DeleteRunDialog({
  preview,
  deleteLayers,
  busy,
  onDeleteLayers,
  onCancel,
  onConfirm,
}: {
  preview: PluginRunRemoval | null;
  deleteLayers: boolean;
  busy: boolean;
  onDeleteLayers: (next: boolean) => void;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const count = preview?.resultLayerCount ?? 0;
  const maps = preview?.publishedMaps ?? [];
  return (
    <div className="absolute inset-0 z-30 flex items-center justify-center bg-zinc-900/25 p-6">
      <div
        role="alertdialog"
        aria-labelledby="delete-run-title"
        className="w-full max-w-md rounded-lg border border-[var(--pp-border)] bg-[var(--pp-card)] p-4 shadow-xl"
      >
        <h2 id="delete-run-title" className="text-[14px] font-semibold text-[var(--pp-fg)]">
          Delete this run?
        </h2>
        {preview ? (
          <div className="mt-2 space-y-2 text-[12px] leading-5 text-[var(--pp-fg)]">
            {preview.inProgress ? <p>This run is still in progress. It will be cancelled first.</p> : null}
            <p>This removes:</p>
            <ul className="list-disc space-y-0.5 pl-4">
              <li>the run record</li>
              <li>its job folder on disk ({preview.jobFolder})</li>
              <li>its stored bundle</li>
              <li>its hosted results page and any share links</li>
            </ul>
            <label className="flex items-start gap-2">
              <input
                type="checkbox"
                className="mt-0.5"
                checked={deleteLayers}
                onChange={(event) => onDeleteLayers(event.target.checked)}
              />
              <span>Also delete the {count} result layers this run created</span>
            </label>
            {deleteLayers && maps.length ? (
              <p className="text-[var(--pp-amber)]">
                These layers are on a published map: {maps.join(", ")}.
              </p>
            ) : null}
          </div>
        ) : (
          <p className="mt-2 text-[12px] text-[var(--pp-muted)]">Checking what this run stored…</p>
        )}
        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="h-8 rounded border border-[var(--pp-border)] bg-[var(--pp-card)] px-3 text-[12px] font-medium text-[var(--pp-fg)]"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!preview || busy}
            onClick={onConfirm}
            className="h-8 rounded bg-[var(--pp-fg)] px-3 text-[12px] font-medium text-[var(--pp-bg)] disabled:opacity-50"
          >
            Delete
          </button>
        </div>
      </div>
    </div>
  );
}

const actionClass =
  "inline-flex h-8 items-center rounded border border-[var(--pp-border)] bg-[var(--pp-card)] px-3 text-[12px] font-medium text-[var(--pp-fg)]";

function ResultsSiteActions({
  site,
  projectId,
  pluginId,
  runId,
}: {
  site: PluginResultsSite;
  projectId: string;
  pluginId: string;
  runId: string;
}) {
  const [link, setLink] = useState<string | null>(null);
  const [ask, setAsk] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const shareUrl = link ?? site.shareUrl;
  const downloadUrl = `/api/projects/${projectId}/plugins/${pluginId}/runs/${runId}/site`;

  async function createLink() {
    setBusy(true);
    setError(null);
    try {
      const created = await sharePluginSite(projectId, pluginId, runId, site.containsPropertyData);
      setLink(created.shareUrl);
      setAsk(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create the link");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <a className={actionClass} href={site.openUrl} target="_blank" rel="noreferrer">
          Open Results Map
        </a>
        <a className={actionClass} href={downloadUrl}>
          Download
        </a>
        {shareUrl ? null : (
          <button type="button" className={actionClass} onClick={() => (site.containsPropertyData ? setAsk(true) : void createLink())}>
            Share
          </button>
        )}
      </div>
      {ask ? (
        <div className="rounded border border-amber-300 bg-amber-50 p-3 text-[12px] text-amber-950">
          <p>
            This results map includes property-level data. Anyone with the unlisted link can open it. The link is
            not listed or searched.
          </p>
          <div className="mt-2 flex gap-2">
            <button type="button" className={actionClass} disabled={busy} onClick={() => void createLink()}>
              Create link
            </button>
            <button type="button" className={actionClass} onClick={() => setAsk(false)}>
              Cancel
            </button>
          </div>
        </div>
      ) : null}
      {shareUrl ? (
        <label className="block text-[12px] text-[var(--pp-muted)]">
          Unlisted link
          <input readOnly value={shareUrl} className="mt-1 w-full rounded border border-[var(--pp-border)] bg-[var(--pp-card)] px-2 py-1 text-[12px] text-[var(--pp-fg)]" />
        </label>
      ) : null}
      {error ? <p className="text-[12px] text-[var(--pp-fg)]">{error}</p> : null}
    </div>
  );
}

export function PastRunDetail({
  run,
  projectId,
  pluginId,
}: {
  run: PluginRunStatus;
  projectId: string;
  pluginId: string;
}) {
  const counts = run.report?.counts || {};
  const scored = counts.scored;
  const skipped = counts.skipped;
  const targets = counts.targets;
  return (
    <div className="space-y-3 text-[13px] text-[var(--pp-fg)]">
      {run.runLabel?.trim() ? (
        <p className="text-[12px] font-medium text-[var(--pp-fg)]">{run.runLabel.trim()}</p>
      ) : null}
      {run.resultsSite?.available ? (
        <ResultsSiteActions
          site={run.resultsSite}
          projectId={projectId}
          pluginId={pluginId}
          runId={run.id}
        />
      ) : null}
      {targets != null || scored != null || skipped != null ? (
        <p className="text-[12px]">
          {[
            targets != null ? `${Number(targets).toLocaleString()} targets` : null,
            scored != null ? `${Number(scored).toLocaleString()} scored` : null,
            skipped != null ? `${Number(skipped).toLocaleString()} skipped` : null,
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
      ) : null}
      {run.layers.length ? (
        <ul className="space-y-0.5 text-[12px]">
          {run.layers.map((layer) => (
            <li key={layer.id} className="flex justify-between gap-3">
              <span className="min-w-0 truncate">{layer.title}</span>
              <span className="shrink-0 tabular-nums text-[var(--pp-muted)]">
                {layer.kind === "raster" ? "raster" : `${layer.featureCount.toLocaleString()}`}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      {(run.report?.warnings || []).map((warning, index) => (
        <p key={`${warning.code}-${index}`} className="text-[12px]">
          {warning.message || warning.code}
        </p>
      ))}
    </div>
  );
}

export function PluginRunSummary({
  report,
  site,
  projectId,
  pluginId,
  runId,
}: {
  report: PluginReportSummary | null | undefined;
  site?: PluginResultsSite | null;
  projectId: string;
  pluginId: string;
  runId: string;
}) {
  if (!report && !site?.available) return null;
  const counts = Object.entries(report?.counts || {});
  const skips = skipReasonTable(report?.skipReasons, report?.counts);
  const skipShareIsHigh = skips.share != null && skips.share >= 0.2;
  const fields = report?.fields || [];
  const layers = [...new Set(fields.map((field) => field.layer))];
  const rasters = report?.rasters || [];
  return (
    <div className="space-y-2 border-t border-zinc-100 pt-2 text-[12px] text-zinc-800">
      {site?.available ? (
        <ResultsSiteActions site={site} projectId={projectId} pluginId={pluginId} runId={runId} />
      ) : null}
      {counts.length ? (
        <p>{counts.map(([name, value]) => `${name} ${Number(value).toLocaleString()}`).join(" · ")}</p>
      ) : null}
      {skips.rows.length ? (
        <div>
          <p className={skipShareIsHigh ? "font-medium text-amber-800" : "text-zinc-700"}>
            Skipped {skips.skipped.toLocaleString()}
            {skips.targets != null
              ? ` of ${skips.targets.toLocaleString()} (${formatShare(skips.share)})`
              : ""}
          </p>
          <table className="mt-1 w-full text-left">
            <thead>
              <tr className="text-[11px] text-[var(--pp-muted)]">
                <th className="py-0.5 font-medium">Reason</th>
                <th className="py-0.5 text-right font-medium">Count</th>
                <th className="py-0.5 text-right font-medium">Share</th>
              </tr>
            </thead>
            <tbody>
              {skips.rows.map((row) => (
                <tr key={row.reason} className="border-t border-zinc-100">
                  <td className="py-0.5 pr-2">{row.label}</td>
                  <td className="py-0.5 text-right tabular-nums">{row.count.toLocaleString()}</td>
                  <td className="py-0.5 text-right tabular-nums">{formatShare(row.share)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      {(report?.inputsMissing || []).length ? (
        <p className="text-zinc-600">Not used: {report?.inputsMissing.join(", ")}</p>
      ) : null}
      {(report?.warnings || []).map((warning, index) => (
        <p key={`${warning.code}-${index}`}>
          {warning.message || warning.code}
          {warning.count != null ? ` (${warning.count.toLocaleString()})` : ""}
        </p>
      ))}
      {report?.modelVersion ? <p>Model {report.modelVersion}</p> : null}
      {(report?.metrics || []).length ? (
        <ul>
          {(report?.metrics || []).map((metric) => (
            <li key={metric.name}>
              {metric.name}: {metric.value}
            </li>
          ))}
        </ul>
      ) : null}
      {rasters.length ? (
        <div>
          <p className="font-medium text-zinc-900">Rasters</p>
          <ul>
            {rasters.map((raster) => (
              <li key={raster.key}>
                {raster.key}
                {raster.band ? ` · ${raster.band}` : ""}
                {raster.units ? ` (${raster.units})` : ""}
                {raster.nodata != null ? ` · nodata ${raster.nodata}` : ""}
                {raster.description ? ` — ${raster.description}` : ""}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {layers.map((layer) => (
        <div key={layer}>
          <p className="font-medium text-zinc-900">{layer.replaceAll("_", " ")}</p>
          <ul>
            {fields
              .filter((field) => field.layer === layer)
              .map((field) => (
                <li key={`${layer}-${field.name}`}>
                  {field.name}
                  {field.units ? ` (${field.units})` : ""}
                  {field.description ? ` — ${field.description}` : ""}
                </li>
              ))}
          </ul>
        </div>
      ))}
      {(report?.styleNotes || []).map((note) => (
        <p key={note} className="text-zinc-600">
          {note}
        </p>
      ))}
    </div>
  );
}
