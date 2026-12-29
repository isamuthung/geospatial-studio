"use client";

import { useEffect, useState } from "react";

import {
  ToolboxLayerField,
  ToolboxRunBody,
  ToolboxRunnerPane,
  useToolboxLayerPick,
  type ToolboxToolPaneProps,
} from "@/components/workspace/toolbox/ToolboxRunnerPane";
import { analysisRunFromResponse } from "@/lib/analysis-run";
import type { LayerFilterOp } from "@/lib/layer-filter";
import { toolboxInputLayers } from "@/lib/toolbox/layers";
import type { ToolboxCreatedLayer } from "@/lib/toolbox/run-spatial";
import { normalizeGeometryKind } from "@/lib/spatial-tools";

const FIELD =
  "mt-0.5 w-full rounded border-0 bg-zinc-100/80 px-1.5 py-1 text-[10px] text-zinc-800 outline-none focus:bg-white focus:ring-1 focus:ring-zinc-300";
const LABEL = "block text-[9px] font-medium text-zinc-500";

const OPS: { value: LayerFilterOp; label: string }[] = [
  { value: "eq", label: "=" },
  { value: "neq", label: "≠" },
  { value: "gt", label: ">" },
  { value: "gte", label: "≥" },
  { value: "lt", label: "<" },
  { value: "lte", label: "≤" },
  { value: "contains", label: "contains" },
];

const NAME_FIELDS = ["name", "title", "label", "park_name", "unit_name", "nameid"];

type Entry = { id: string; values: Record<string, string> };
type CheckRow = { featureId: string; label: string; empty: boolean };

function labelFor(entry: Entry, field: string): string {
  const raw = field ? entry.values[field] : "";
  return raw && raw.trim() ? raw.trim() : entry.id.slice(0, 8);
}

function preferField(fields: string[]): string {
  const lowered = new Map(fields.map((field) => [field.toLowerCase(), field]));
  for (const name of NAME_FIELDS) {
    const hit = lowered.get(name);
    if (hit) return hit;
  }
  return fields[0] || "";
}

function errorText(detail: unknown): string {
  if (typeof detail === "string" && detail.trim()) return detail;
  if (detail && typeof detail === "object" && "message" in detail) {
    const message = (detail as { message?: unknown }).message;
    if (typeof message === "string" && message.trim()) return message;
  }
  return "Clip failed";
}

function asCreated(raw: Record<string, unknown>): ToolboxCreatedLayer | null {
  if (typeof raw.id !== "string" || !raw.id) return null;
  const extent = Array.isArray(raw.extent)
    ? raw.extent.filter((value): value is number => typeof value === "number")
    : null;
  const count =
    typeof raw.featureCount === "number"
      ? raw.featureCount
      : typeof raw.feature_count === "number"
        ? raw.feature_count
        : undefined;
  return {
    id: raw.id,
    title: String(raw.title || raw.display_title || "Clip"),
    featureCount: count,
    feature_count: count,
    role: "clip",
    status: typeof raw.status === "string" ? raw.status : "clipped",
    display_title: String(raw.display_title || raw.title || "Clip"),
    catalog_layer_id:
      typeof raw.catalog_layer_id === "string" ? raw.catalog_layer_id : undefined,
    catalog_source_id:
      typeof raw.catalog_source_id === "string" ? raw.catalog_source_id : null,
    layer_key: typeof raw.layer_key === "string" ? raw.layer_key : null,
    sort_order: typeof raw.sort_order === "number" ? raw.sort_order : undefined,
    dimension: typeof raw.dimension === "string" ? raw.dimension : "derived",
    geometry_kind: typeof raw.geometry_kind === "string" ? raw.geometry_kind : null,
    coverage_kind:
      raw.coverage_kind === "raster" || raw.coverage_kind === "vector"
        ? raw.coverage_kind
        : null,
    extent: extent && extent.length === 4 ? extent : null,
  };
}

export function ClipPane(props: ToolboxToolPaneProps) {
  const targets = toolboxInputLayers(props.layers, "any");
  const polygons = toolboxInputLayers(props.layers, "polygon").filter(
    (layer) =>
      layer.coverageKind !== "raster" &&
      layer.coverageKind !== "image" &&
      normalizeGeometryKind(layer.geometryKind) === "polygon",
  );
  const [targetId, setTargetId] = useToolboxLayerPick(props.actingLayerId, targets);
  const [boundaryId, setBoundaryId] = useState("");
  const [mode, setMode] = useState<"entries" | "condition">("entries");
  const [entries, setEntries] = useState<Entry[]>([]);
  const [fields, setFields] = useState<string[]>([]);
  const [truncated, setTruncated] = useState(false);
  const [loadingEntries, setLoadingEntries] = useState(false);
  const [labelField, setLabelField] = useState("");
  const [conditionField, setConditionField] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [op, setOp] = useState<LayerFilterOp>("eq");
  const [value, setValue] = useState("");
  const [checks, setChecks] = useState<CheckRow[] | null>(null);
  const [checking, setChecking] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const boundaryChoices = polygons.filter((layer) => layer.id !== targetId);
  const boundary =
    boundaryChoices.find((layer) => layer.id === boundaryId) || null;
  const target = targets.find((layer) => layer.id === targetId) || null;
  const raster = target?.coverageKind === "raster";
  const activeBoundary = boundary ? boundaryId : "";

  useEffect(() => {
    let cancelled = false;
    const handle = window.setTimeout(() => {
      if (!activeBoundary) {
        setEntries([]);
        setFields([]);
        setTruncated(false);
        setPicked([]);
        setLoadingEntries(false);
        return;
      }
      setLoadingEntries(true);
      setEntries([]);
      setPicked([]);
      setChecks(null);
      void fetch(
        `/api/projects/${props.projectId}/layers/${activeBoundary}/attributes?limit=500`,
      )
        .then(async (res) => {
          const data = (await res.json().catch(() => ({}))) as {
            detail?: unknown;
            rows?: Record<string, unknown>[];
            fields?: unknown;
            truncated?: boolean;
            totalFeatures?: number;
          };
          if (cancelled) return;
          if (!res.ok) {
            setMessage(errorText(data.detail) || "Could not list polygons");
            setEntries([]);
            return;
          }
          const names = Array.isArray(data.fields)
            ? data.fields.filter(
                (field): field is string =>
                  typeof field === "string" && !field.startsWith("__"),
              )
            : [];
          const rows = Array.isArray(data.rows) ? data.rows : [];
          const field = preferField(names);
          const next = rows
            .map((row) => {
              const id = row.__feature_id ?? row.feature_id ?? row.id;
              if (id == null || String(id).trim() === "") return null;
              const values: Record<string, string> = {};
              for (const name of names) {
                const raw = row[name];
                if (raw != null && String(raw).trim()) values[name] = String(raw).trim();
              }
              return { id: String(id), values };
            })
            .filter((row): row is Entry => row !== null);
          const total =
            typeof data.totalFeatures === "number" ? data.totalFeatures : next.length;
          setFields(names);
          setLabelField(field);
          setConditionField(field);
          setEntries(next);
          setTruncated(data.truncated === true || next.length < total);
          if (next.length === 1 && data.truncated !== true && total <= 1) {
            setPicked([next[0].id]);
          }
          setMessage(null);
        })
        .catch(() => {
          if (!cancelled) setMessage("Could not list polygons");
        })
        .finally(() => {
          if (!cancelled) setLoadingEntries(false);
        });
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(handle);
    };
  }, [activeBoundary, props.projectId]);

  const conditionReady =
    mode === "condition" && Boolean(conditionField) && value.trim().length > 0;
  const entriesReady = mode === "entries" && picked.length > 0;
  const ready = Boolean(targetId && activeBoundary && (conditionReady || entriesReady));

  useEffect(() => {
    let cancelled = false;
    const handle = window.setTimeout(() => {
      if (!ready || !targetId || !activeBoundary) {
        setChecks(null);
        setChecking(false);
        return;
      }
      setChecking(true);
      const params =
        mode === "condition"
          ? {
              preview: true,
              mode,
              labelField,
              condition: {
                combine: "and" as const,
                rules: [{ field: conditionField, op, value: value.trim() }],
              },
            }
          : {
              preview: true,
              mode,
              labelField,
              featureIds: picked,
            };
      void fetch(`/api/projects/${props.projectId}/spatial/run`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tool: "clip",
          layerId: targetId,
          candidateLayerId: activeBoundary,
          params,
        }),
      })
        .then(async (res) => {
          const data = (await res.json().catch(() => ({}))) as {
            detail?: unknown;
            entries?: CheckRow[];
          };
          if (cancelled) return;
          if (!res.ok) {
            setChecks(null);
            setMessage(errorText(data.detail));
            return;
          }
          const list = Array.isArray(data.entries) ? data.entries : [];
          setChecks(list);
          setMessage(
            list.length === 0
              ? "No polygons matched."
              : list.some((row) => row.empty)
                ? "A polygon in this list has no target data."
                : null,
          );
        })
        .catch(() => {
          if (cancelled) return;
          setChecks(null);
          setMessage("Could not check those polygons");
        })
        .finally(() => {
          if (!cancelled) setChecking(false);
        });
    }, ready ? 350 : 0);
    return () => {
      cancelled = true;
      window.clearTimeout(handle);
    };
  }, [
    ready,
    mode,
    targetId,
    activeBoundary,
    labelField,
    conditionField,
    op,
    value,
    picked,
    props.projectId,
  ]);

  const clear = checks !== null && checks.length > 0 && checks.every((row) => !row.empty);
  const canRun = Boolean(ready && clear && !checking && !loadingEntries);
  const remaining = entries.filter((entry) => !picked.includes(entry.id));
  const onlyOne = entries.length === 1 && !truncated;

  function addPick(id: string) {
    if (!id || picked.includes(id)) return;
    setPicked((current) => [...current, id]);
    setMessage(null);
  }

  function runClip() {
    if (!canRun || !target || !boundary) return;
    const params =
      mode === "condition"
        ? {
            mode,
            labelField,
            condition: {
              combine: "and" as const,
              rules: [{ field: conditionField, op, value: value.trim() }],
            },
          }
        : { mode, labelField, featureIds: picked };
    props.onAnalysisStart?.({
      tool: "clip",
      titleA: target.title,
      titleB: boundary.title,
    });
    props.onClose();
    void fetch(`/api/projects/${props.projectId}/spatial/run`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        tool: "clip",
        layerId: target.id,
        candidateLayerId: boundary.id,
        params,
      }),
    })
      .then(async (res) => {
        const data = (await res.json().catch(() => ({}))) as {
          detail?: unknown;
          message?: string;
          run?: unknown;
          layer?: Record<string, unknown>;
        };
        if (!res.ok) {
          const failed = errorText(data.detail);
          props.onAnalysisFailed?.(failed);
          props.onToolResult(failed);
          return;
        }
        const created = data.layer ? asCreated(data.layer) : null;
        const record = analysisRunFromResponse(data, created);
        if (record && props.onAnalysisRecord) {
          props.onAnalysisRecord(record);
        } else if (created) {
          props.onLayerCreated?.(created);
        } else {
          const failed = data.message || "Clip did not add a layer";
          props.onAnalysisFailed?.(failed);
          props.onToolResult(failed);
          return;
        }
        props.onToolResult(data.message || (created ? `Added ${created.title}` : "Clip finished"));
      })
      .catch(() => {
        props.onAnalysisFailed?.("Clip failed");
        props.onToolResult("Clip failed");
      });
  }

  return (
    <ToolboxRunnerPane {...props} title="Clip">
      <ToolboxRunBody
        busy={false}
        canRun={canRun}
        message={message}
        runLabel="Clip"
        onRun={runClip}
      >
        <ToolboxLayerField
          label="Target"
          value={targetId}
          layers={targets.filter((layer) => layer.id !== activeBoundary)}
          emptyHint="Add a layer to clip."
          onChange={(id) => {
            setTargetId(id);
            props.onActingLayerChange(id || null);
            if (id && id === activeBoundary) setBoundaryId("");
            setChecks(null);
            setMessage(null);
          }}
        />
        <ToolboxLayerField
          label="Boundary"
          value={activeBoundary}
          layers={boundaryChoices}
          emptyHint="Add a polygon dataset to use as the boundary."
          onChange={(id) => {
            setBoundaryId(id);
            setLoadingEntries(Boolean(id));
            setEntries([]);
            setFields([]);
            setLabelField("");
            setConditionField("");
            setPicked([]);
            setChecks(null);
            setMessage(null);
          }}
        />
        {activeBoundary ? (
          <>
            <div className="flex gap-1">
              {(
                [
                  ["entries", "Pick Polygons"],
                  ["condition", "Match a Condition"],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    setMode(id);
                    setChecks(null);
                    setMessage(null);
                  }}
                  className={`rounded px-2 py-1 text-[10px] ${
                    mode === id
                      ? "bg-zinc-900 text-white"
                      : "bg-zinc-100 text-zinc-700 hover:bg-zinc-200"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            {loadingEntries ? (
              <p className="text-[10px] text-zinc-500">Loading polygons…</p>
            ) : null}
            {!loadingEntries && activeBoundary && entries.length === 0 && !message ? (
              <p className="text-[10px] text-zinc-500">That dataset has no polygons.</p>
            ) : null}
            {fields.length > 0 ? (
              <label className={LABEL}>
                Name Field
                <select
                  value={labelField}
                  onChange={(event) => setLabelField(event.target.value)}
                  className={FIELD}
                >
                  {fields.map((field) => (
                    <option key={field} value={field}>
                      {field}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
            {mode === "entries" ? (
              <div className="space-y-1">
                {onlyOne && entries[0] ? (
                  <label className={LABEL}>
                    Polygon
                    <select
                      value={picked[0] || entries[0].id}
                      onChange={(event) => {
                        const id = event.target.value;
                        setPicked(id ? [id] : []);
                        setChecks(null);
                        setMessage(null);
                      }}
                      className={FIELD}
                    >
                      {entries.map((entry) => (
                        <option key={entry.id} value={entry.id}>
                          {labelFor(entry, labelField)}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : (
                  <>
                    {picked.map((id) => {
                      const entry = entries.find((row) => row.id === id);
                      return (
                        <div
                          key={id}
                          className="flex items-center justify-between gap-2 rounded bg-zinc-50 px-1.5 py-1"
                        >
                          <span className="truncate text-[10px] text-zinc-800">
                            {entry ? labelFor(entry, labelField) : id.slice(0, 8)}
                          </span>
                          {entries.length > 1 ? (
                            <button
                              type="button"
                              className="text-[10px] text-zinc-500 hover:text-zinc-800"
                              onClick={() =>
                                setPicked((current) => current.filter((item) => item !== id))
                              }
                            >
                              Remove
                            </button>
                          ) : null}
                        </div>
                      );
                    })}
                    {remaining.length > 0 ? (
                      <label className={LABEL}>
                        {picked.length === 0 ? "Polygon" : "Add a Polygon"}
                        <select
                          value=""
                          onChange={(event) => addPick(event.target.value)}
                          className={FIELD}
                        >
                          <option value="">
                            {picked.length === 0 ? "Select a Polygon…" : "Add Another…"}
                          </option>
                          {remaining.map((entry) => (
                            <option key={entry.id} value={entry.id}>
                              {labelFor(entry, labelField)}
                            </option>
                          ))}
                        </select>
                      </label>
                    ) : null}
                  </>
                )}
                {truncated ? (
                  <p className="text-[10px] leading-snug text-zinc-500">
                    This list is the first 500 polygons. Match a Condition to use the rest.
                  </p>
                ) : null}
              </div>
            ) : (
              <div className="grid grid-cols-[1fr_auto] gap-1">
                <label className={LABEL}>
                  Field
                  <select
                    value={conditionField}
                    onChange={(event) => setConditionField(event.target.value)}
                    className={FIELD}
                  >
                    {fields.length === 0 ? <option value="">No fields</option> : null}
                    {fields.map((field) => (
                      <option key={field} value={field}>
                        {field}
                      </option>
                    ))}
                  </select>
                </label>
                <label className={LABEL}>
                  Is
                  <select
                    value={op}
                    onChange={(event) => setOp(event.target.value as LayerFilterOp)}
                    className={FIELD}
                  >
                    {OPS.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className={`${LABEL} col-span-2`}>
                  Value
                  <input
                    value={value}
                    onChange={(event) => setValue(event.target.value)}
                    className={FIELD}
                  />
                </label>
              </div>
            )}
            {checking ? (
              <p className="text-[10px] text-zinc-500">Checking each polygon…</p>
            ) : null}
            {checks && checks.length > 0 ? (
              <ul className="max-h-40 space-y-1 overflow-y-auto">
                {checks.map((row) => (
                  <li
                    key={row.featureId}
                    className={`rounded px-1.5 py-1 text-[10px] ${
                      row.empty ? "bg-amber-50 text-amber-900" : "bg-zinc-50 text-zinc-700"
                    }`}
                  >
                    <span className="font-medium">{row.label}</span>
                    {" · "}
                    {row.empty
                      ? raster
                        ? "No raster extent in this polygon"
                        : "No data in this polygon"
                      : raster
                        ? "Raster extent overlaps this polygon"
                        : "Data inside"}
                  </li>
                ))}
              </ul>
            ) : null}
          </>
        ) : null}
      </ToolboxRunBody>
    </ToolboxRunnerPane>
  );
}
