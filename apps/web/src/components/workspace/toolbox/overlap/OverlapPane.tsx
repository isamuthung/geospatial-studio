"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowLeftRight, Columns3, Layers3, MousePointerClick, SlidersHorizontal } from "lucide-react";

import { AnalysisStepShell } from "@/components/workspace/toolbox/AnalysisStepShell";
import {
  ToolboxRunnerPane,
  ToolboxTextField,
  type ToolboxToolPaneProps,
} from "@/components/workspace/toolbox/ToolboxRunnerPane";
import { analysisRunFromResponse } from "@/lib/analysis-run";
import { toolboxGeometryTag } from "@/lib/toolbox/layers";
import type { ToolboxCreatedLayer } from "@/lib/toolbox/run-spatial";

type Family = "point" | "line" | "polygon" | "";

type MatchRow = {
  id: string;
  label: string;
  lines: readonly [string, string];
  inner: Family;
  boundary: Family;
  mode: "within" | "distance";
};

const MATCHES: MatchRow[] = [
  {
    id: "polygon-polygon",
    label: "Polygons Inside a Boundary",
    lines: ["Polygons", "Inside a Boundary"],
    inner: "polygon",
    boundary: "polygon",
    mode: "within",
  },
  {
    id: "point-polygon",
    label: "Points Inside a Boundary",
    lines: ["Points", "Inside a Boundary"],
    inner: "point",
    boundary: "polygon",
    mode: "within",
  },
  {
    id: "line-polygon",
    label: "Lines That Cross a Boundary",
    lines: ["Lines", "Cross a Boundary"],
    inner: "line",
    boundary: "polygon",
    mode: "within",
  },
  {
    id: "point-point",
    label: "Points Within a Distance",
    lines: ["Points", "Within a Distance"],
    inner: "point",
    boundary: "point",
    mode: "distance",
  },
];

/** Regular pointy hexagon, equal sides, centered in a square viewBox. */
const BOUNDARY = "M40 10 L65.98 25 L65.98 55 L40 70 L14.02 55 L14.02 25 Z";
const INNER_POLYGON = "M40 27 L51.26 33.5 L51.26 46.5 L40 53 L28.74 46.5 L28.74 33.5 Z";
const DIAGRAM_STROKE = "#a3a3a3";
const DIAGRAM_FILL = "#c8c8c8";

function MatchDiagram({ id }: { id: string }) {
  const frame = "size-20 shrink-0";
  if (id === "polygon-polygon") {
    return (
      <svg viewBox="0 0 80 80" className={frame} aria-hidden>
        <path d={BOUNDARY} fill="none" stroke={DIAGRAM_STROKE} strokeWidth="2.25" strokeLinejoin="round" />
        <path d={INNER_POLYGON} fill={DIAGRAM_FILL} />
      </svg>
    );
  }
  if (id === "point-polygon") {
    return (
      <svg viewBox="0 0 80 80" className={frame} aria-hidden>
        <path d={BOUNDARY} fill="none" stroke={DIAGRAM_STROKE} strokeWidth="2.25" strokeLinejoin="round" />
        <circle cx="31" cy="36" r="5" fill={DIAGRAM_FILL} />
        <circle cx="49" cy="36" r="5" fill={DIAGRAM_FILL} />
        <circle cx="40" cy="50" r="5" fill={DIAGRAM_FILL} />
      </svg>
    );
  }
  if (id === "line-polygon") {
    return (
      <svg viewBox="0 0 80 80" className={frame} aria-hidden>
        <path d={BOUNDARY} fill="none" stroke={DIAGRAM_STROKE} strokeWidth="2.25" strokeLinejoin="round" />
        <path d="M12 56 L68 24" fill="none" stroke={DIAGRAM_STROKE} strokeWidth="3.5" strokeLinecap="round" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 80 80" className={frame} aria-hidden>
      <circle cx="14" cy="56" r="7" fill={DIAGRAM_FILL} />
      <circle cx="66" cy="56" r="7" fill={DIAGRAM_FILL} />
      <path
        d="M14 50 C14 35.64 25.64 24 40 24 C54.36 24 66 35.64 66 50"
        fill="none"
        stroke={DIAGRAM_STROKE}
        strokeWidth="2.25"
        strokeLinecap="round"
      />
    </svg>
  );
}

function SearchSelect({
  label,
  value,
  options,
  onChange,
  emptyHint,
  placeholder = "Search",
}: {
  label: string;
  value: string;
  options: readonly {
    id: string;
    label: string;
    tag?: { label: string; className: string } | null;
  }[];
  onChange: (id: string) => void;
  emptyHint?: string;
  placeholder?: string;
}) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [highlight, setHighlight] = useState(0);
  const [menuBox, setMenuBox] = useState<{
    top: number;
    left: number;
    width: number;
    maxHeight: number;
  } | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listId = `${label.replace(/\s+/g, "-").toLowerCase()}-options`;
  const selected = options.find((option) => option.id === value) ?? null;
  const needle = query.trim().toLowerCase();
  const shown = needle
    ? options.filter((option) => option.label.toLowerCase().includes(needle))
    : options;
  const cursor = shown.length
    ? Math.min(Math.max(highlight, 0), shown.length - 1)
    : 0;

  useEffect(() => {
    if (!open) return;
    const place = () => {
      const node = inputRef.current;
      if (!node) return;
      const rect = node.getBoundingClientRect();
      const gap = 4;
      const roomBelow = window.innerHeight - rect.bottom - gap - 8;
      const roomAbove = rect.top - gap - 8;
      const openUp = roomBelow < 120 && roomAbove > roomBelow;
      const maxHeight = Math.max(72, Math.min(160, openUp ? roomAbove : roomBelow));
      const top = openUp
        ? Math.max(8, rect.top - gap - maxHeight)
        : rect.bottom + gap;
      setMenuBox({ top, left: rect.left, width: rect.width, maxHeight });
    };
    const timer = window.setTimeout(place, 0);
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
    };
  }, [open]);

  if (options.length === 0 && emptyHint) {
    return (
      <div className="block text-[9px] font-medium text-zinc-500">
        {label}
        <span className="mt-0.5 block rounded bg-zinc-50 px-1.5 py-1 text-[10px] font-normal text-zinc-500">
          {emptyHint}
        </span>
      </div>
    );
  }

  return (
    <div className="relative block text-[9px] font-medium text-zinc-500">
      <span>{label}</span>
      <div className="relative mt-0.5">
      <input
        ref={inputRef}
        type="text"
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        autoComplete="off"
        value={open ? query : selected?.label ?? ""}
        placeholder={placeholder}
        onFocus={() => {
          setOpen(true);
          setQuery("");
          setHighlight(0);
        }}
        onBlur={() => {
          window.setTimeout(() => setOpen(false), 0);
        }}
        onChange={(event) => {
          setQuery(event.target.value);
          setOpen(true);
          setHighlight(0);
        }}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown") {
            event.preventDefault();
            setOpen(true);
            setHighlight((index) =>
              Math.min(Math.max(shown.length - 1, 0), index + 1),
            );
          } else if (event.key === "ArrowUp") {
            event.preventDefault();
            setHighlight((index) => Math.max(0, index - 1));
          } else if (event.key === "Enter" && open && shown[cursor]) {
            event.preventDefault();
            onChange(shown[cursor].id);
            setOpen(false);
            setQuery("");
          } else if (event.key === "Escape") {
            setOpen(false);
            setQuery("");
          }
        }}
        className="w-full rounded border-0 bg-zinc-100/80 py-1 pr-16 pl-1.5 text-[10px] font-normal text-zinc-800 outline-none focus:bg-white focus:ring-1 focus:ring-zinc-300"
      />
      {!open && selected?.tag ? (
        <span
          className={`pointer-events-none absolute top-1/2 right-1 -translate-y-1/2 rounded px-1.5 py-0.5 text-[8px] font-semibold tracking-wide ${selected.tag.className}`}
        >
          {selected.tag.label}
        </span>
      ) : null}
      </div>
      {open && menuBox
        ? createPortal(
        <ul
          id={listId}
          role="listbox"
          style={{
            position: "fixed",
            top: menuBox.top,
            left: menuBox.left,
            width: menuBox.width,
            maxHeight: menuBox.maxHeight,
            zIndex: 280,
          }}
          className="overflow-auto rounded bg-white shadow-lg ring-1 ring-zinc-200"
        >
          {shown.length === 0 ? (
            <li className="px-1.5 py-1 text-[10px] font-normal text-zinc-400">No matches</li>
          ) : (
            shown.map((option, index) => (
              <li key={option.id}>
                <button
                  type="button"
                  role="option"
                  aria-selected={option.id === value}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => {
                    onChange(option.id);
                    setOpen(false);
                    setQuery("");
                  }}
                  className={`flex w-full items-center gap-2 px-1.5 py-1 text-left text-[10px] font-normal ${
                    index === cursor || option.id === value
                      ? "bg-zinc-100 text-zinc-900"
                      : "text-zinc-700 hover:bg-zinc-50"
                  }`}
                >
                  <span className="min-w-0 flex-1 truncate">{option.label}</span>
                  {option.tag ? (
                    <span
                      className={`shrink-0 rounded px-1.5 py-0.5 text-[8px] font-semibold tracking-wide ${option.tag.className}`}
                    >
                      {option.tag.label}
                    </span>
                  ) : null}
                </button>
              </li>
            ))
          )}
        </ul>,
            document.body,
          )
        : null}
    </div>
  );
}

const CLASS_ORDER = ["very high", "high", "moderate", "medium", "low"];

type BoundaryPick = { layerId: string; combine: "and" | "or" };
type TransferPick = { key: string; layerId: string; field: string; dropped: string[] };
type LayerSample = {
  fields: string[];
  rows: Record<string, unknown>[];
  total: number;
};

function sortClassValues(values: string[]): string[] {
  return [...values].sort((a, b) => {
    const left = CLASS_ORDER.indexOf(a.toLowerCase());
    const right = CLASS_ORDER.indexOf(b.toLowerCase());
    if (left !== -1 || right !== -1) {
      return (left === -1 ? 99 : left) - (right === -1 ? 99 : right);
    }
    return a.localeCompare(b);
  });
}

function describeField(rows: Record<string, unknown>[], field: string): {
  kind: string;
  examples: string[];
  distinct: string[];
} {
  const distinct: string[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    const raw = row[field];
    if (raw == null || raw === "") continue;
    const text = String(raw);
    if (seen.has(text)) continue;
    seen.add(text);
    distinct.push(text);
    if (distinct.length > 24) break;
  }
  const probe = distinct.slice(0, 12);
  let kind = "Text";
  if (probe.length && probe.every((value) => /^-?\d+(\.\d+)?$/.test(value.trim()))) {
    kind = "Number";
  } else if (probe.length && probe.every((value) => /^(true|false|yes|no)$/i.test(value.trim()))) {
    kind = "Yes or no";
  } else if (probe.length && probe.every((value) => /^\d{4}-\d{2}-\d{2}/.test(value.trim()))) {
    kind = "Date";
  }
  return {
    kind,
    examples: distinct.slice(0, 3),
    distinct: distinct.length > 24 ? [] : sortClassValues(distinct),
  };
}

const OVERLAP_STEPS = [
  { id: "selection", label: "Selection", icon: MousePointerClick },
  { id: "datasets", label: "Datasets", icon: Layers3 },
  { id: "configure", label: "Configure", icon: SlidersHorizontal },
  { id: "columns", label: "Columns", icon: Columns3 },
] as const;

function familyOf(kind: string | null | undefined): Family {
  const value = (kind || "").toLowerCase();
  if (!value) return "";
  if (value.includes("point")) return "point";
  if (value.includes("line")) return "line";
  return "polygon";
}

function blurReason(row: MatchRow, inner: Family, boundary: Family): string | null {
  if (!inner || !boundary) return "Choose both datasets";
  if (row.inner === inner && row.boundary === boundary) return null;
  if (row.mode === "distance") return "Needs two point datasets";
  if (boundary !== "polygon") return "Needs a polygon boundary";
  return "Needs a different inner geometry";
}

function errorText(detail: unknown): string {
  if (typeof detail === "string" && detail.trim()) return detail;
  if (detail && typeof detail === "object" && "message" in detail) {
    const message = (detail as { message?: unknown }).message;
    if (typeof message === "string" && message.trim()) return message;
  }
  return "Overlap failed";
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
    title: String(raw.title || raw.display_title || "Overlap"),
    featureCount: count,
    feature_count: count,
    role: "overlap",
    status: typeof raw.status === "string" ? raw.status : "clipped",
    display_title: String(raw.display_title || raw.title || "Overlap"),
    catalog_layer_id:
      typeof raw.catalog_layer_id === "string" ? raw.catalog_layer_id : undefined,
    catalog_source_id:
      typeof raw.catalog_source_id === "string" ? raw.catalog_source_id : null,
    layer_key: typeof raw.layer_key === "string" ? raw.layer_key : null,
    sort_order: typeof raw.sort_order === "number" ? raw.sort_order : undefined,
    dimension: typeof raw.dimension === "string" ? raw.dimension : "derived",
    geometry_kind: typeof raw.geometry_kind === "string" ? raw.geometry_kind : null,
    display_mode: typeof raw.display_mode === "string" ? raw.display_mode : null,
    tile_min_zoom: typeof raw.tile_min_zoom === "number" ? raw.tile_min_zoom : null,
    extent: extent && extent.length === 4 ? extent : null,
  };
}

export function OverlapPane(props: ToolboxToolPaneProps) {
  const vectors = props.layers.filter(
    (layer) => layer.coverageKind !== "raster" && layer.coverageKind !== "image",
  );
  const [matchPick, setMatchPick] = useState<string | null>(null);
  const match = MATCHES.find((row) => row.id === matchPick) ?? null;
  const innerPool = match
    ? vectors.filter((layer) => familyOf(layer.geometryKind) === match.inner)
    : [];
  const boundaryPool = match
    ? vectors.filter((layer) => familyOf(layer.geometryKind) === match.boundary)
    : [];
  const rankedInner = [...innerPool].sort(
    (a, b) => (b.featureCount || 0) - (a.featureCount || 0),
  );
  const suggestedInner = rankedInner[0]?.id || "";
  const suggestedBoundary =
    boundaryPool.find((layer) => layer.id !== suggestedInner)?.id || "";
  const [innerPick, setInnerPick] = useState<string | null>(null);
  const [boundaryEdits, setBoundaryEdits] = useState<BoundaryPick[] | null>(null);
  const innerId = innerPool.some((layer) => layer.id === innerPick)
    ? innerPick || ""
    : suggestedInner;
  const boundaryRows: BoundaryPick[] = (
    match?.mode === "distance"
      ? [{ layerId: boundaryEdits?.[0]?.layerId || suggestedBoundary, combine: "and" as const }]
      : boundaryEdits ?? [{ layerId: suggestedBoundary, combine: "and" as const }]
  ).map((row) => ({
    combine: row.combine,
    layerId:
      row.layerId &&
      row.layerId !== innerId &&
      boundaryPool.some((layer) => layer.id === row.layerId)
        ? row.layerId
        : "",
  }));
  const inner = innerPool.find((layer) => layer.id === innerId);
  const primaryBoundary = boundaryPool.find((layer) => layer.id === boundaryRows[0]?.layerId);
  const innerFamily = familyOf(inner?.geometryKind);
  const boundaryFamily = familyOf(primaryBoundary?.geometryKind);
  const active =
    match && blurReason(match, innerFamily, boundaryFamily) === null
      ? match
      : null;
  const boundaryIds = boundaryRows.map((row) => row.layerId).filter(Boolean);
  const duplicateBoundary = new Set(boundaryIds).size !== boundaryIds.length;
  const withinBlocked =
    match?.mode === "within" &&
    boundaryRows.some((row) => {
      const layer = boundaryPool.find((item) => item.id === row.layerId);
      return (layer?.featureCount || 0) >= 30_000 || layer?.displayMode === "tiles";
    });
  const innerHeavy =
    (inner?.featureCount || 0) >= 30_000 || inner?.displayMode === "tiles";

  const [chooseFields, setChooseFields] = useState(false);
  const [excluded, setExcluded] = useState<string[]>([]);
  const [fieldQuery, setFieldQuery] = useState("");
  const [samples, setSamples] = useState<Record<string, LayerSample>>({});
  const [transfers, setTransfers] = useState<TransferPick[]>([]);
  const [distance, setDistance] = useState("100");
  const [units, setUnits] = useState("meters");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [step, setStep] = useState(0);
  const sampleKey = [innerId, ...boundaryIds].filter(Boolean).join("|");

  useEffect(() => {
    const ids = sampleKey.split("|").filter(Boolean);
    if (!ids.length) return;
    const ac = new AbortController();
    const timer = window.setTimeout(() => {
      void Promise.all(
        ids.map(async (id) => {
          const res = await fetch(
            `/api/projects/${props.projectId}/layers/${id}/attributes?limit=200`,
            { signal: ac.signal },
          );
          if (!res.ok) return null;
          const data = (await res.json()) as {
            fields?: unknown;
            rows?: Record<string, unknown>[];
            totalFeatures?: number;
          };
          const fields = Array.isArray(data.fields)
            ? data.fields.filter(
                (field): field is string =>
                  typeof field === "string" && !field.startsWith("__"),
              )
            : [];
          const rows = Array.isArray(data.rows) ? data.rows : [];
          const total =
            typeof data.totalFeatures === "number" ? data.totalFeatures : rows.length;
          return [id, { fields, rows, total }] as const;
        }),
      )
        .then((pairs) => {
          if (ac.signal.aborted) return;
          setSamples((current) => {
            const next = { ...current };
            for (const pair of pairs) {
              if (!pair) continue;
              next[pair[0]] = pair[1];
            }
            return next;
          });
        })
        .catch(() => {
          /* A removed layer 404s. The list no longer offers it. */
        });
    }, 0);
    return () => {
      window.clearTimeout(timer);
      ac.abort();
    };
  }, [sampleKey, props.projectId]);

  const innerFields = samples[innerId]?.fields ?? [];
  const keptFields = chooseFields
    ? innerFields.filter((field) => !excluded.includes(field))
    : innerFields;
  const shownFields = innerFields.filter((field) =>
    field.toLowerCase().includes(fieldQuery.trim().toLowerCase()),
  );
  const distanceNumber = Number(distance);
  const distanceOk =
    match?.mode !== "distance" ||
    (Number.isFinite(distanceNumber) && distanceNumber > 0);
  const addedTransfers = transfers.filter((row) => row.layerId && row.field);
  const transferIncomplete = transfers.some(
    (row) => Boolean(row.layerId || row.field) && !(row.layerId && row.field),
  );
  function valueChoices(row: TransferPick): string[] {
    const sample = samples[row.layerId];
    if (!sample || !row.field) return [];
    const covered = sample.rows.length >= sample.total || sample.total <= sample.rows.length;
    if (!covered) return [];
    return describeField(sample.rows, row.field).distinct;
  }
  const valuesOk = transfers.every((row) => {
    const choices = valueChoices(row);
    if (!choices.length) return true;
    return choices.some((value) => !row.dropped.includes(value));
  });
  const fieldsOk =
    !chooseFields || keptFields.length > 0 || addedTransfers.length > 0;
  const datasetsReady = Boolean(
    innerId &&
      boundaryRows.length > 0 &&
      boundaryRows.every((row) => row.layerId) &&
      !duplicateBoundary &&
      active &&
      !withinBlocked,
  );
  const canRun = Boolean(datasetsReady && distanceOk && fieldsOk && valuesOk && !transferIncomplete);
  const canAdvance =
    step === 0
      ? match != null
      : step === 1
        ? datasetsReady
        : step === 2
          ? distanceOk && valuesOk
          : canRun;

  const keptForName = chooseFields ? keptFields : innerFields;
  const usedNames = new Set(keptForName);
  const addedNames = addedTransfers.map((row) => {
    let name = usedNames.has(row.field) ? `${row.field}_boundary` : row.field;
    if (usedNames.has(name)) {
      let suffix = 2;
      while (usedNames.has(`${row.field}_${suffix}`)) suffix += 1;
      name = `${row.field}_${suffix}`;
    }
    usedNames.add(name.slice(0, 80));
    return name.slice(0, 80);
  });
  const outputColumns = [...addedNames, ...keptForName.filter((field) => !addedNames.includes(field))];
  const boundaryLabel = boundaryRows
    .map((row, index) => {
      const title = boundaryPool.find((layer) => layer.id === row.layerId)?.title || "";
      if (!title) return "";
      if (index === 0) return title;
      return `${row.combine === "or" ? "or" : "and"} ${title}`;
    })
    .filter(Boolean)
    .join(" ");

  function editBoundaries(next: BoundaryPick[]) {
    setBoundaryEdits(next);
  }

  function runOverlap() {
    if (!canRun || !active || !inner || !boundaryRows[0]?.layerId) return;
    const dropped = excluded.filter((name) => innerFields.includes(name));
    const keepFields = chooseFields && dropped.length > 0 ? keptFields : null;
    const columns = addedTransfers.map((row) => {
      const choices = valueChoices(row);
      const selected = choices.filter((value) => !row.dropped.includes(value));
      return {
        layerId: row.layerId,
        field: row.field,
        values: choices.length && selected.length < choices.length ? selected : null,
      };
    });
    props.onAnalysisStart?.({
      tool: "overlap_keep",
      titleA: inner.title,
      titleB: boundaryLabel || primaryBoundary?.title || "Boundary",
    });
    props.onClose();
    void fetch(`/api/projects/${props.projectId}/spatial/run`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        tool: "overlap_keep",
        layerId: innerId,
        candidateLayerId: boundaryRows[0].layerId,
        params: {
          mode: active.mode,
          distance: distanceNumber,
          units,
          keepFields,
          columns,
          partners: boundaryRows.slice(1).map((row) => ({
            layerId: row.layerId,
            combine: row.combine,
          })),
        },
      }),
    })
      .then(async (res) => {
        const data = (await res.json().catch(() => ({}))) as {
          detail?: unknown;
          message?: string;
          run?: unknown;
          layer?: Record<string, unknown>;
          layers?: Record<string, unknown>[];
          attributes?: { fields?: unknown; rows?: unknown };
        };
        if (!res.ok) {
          const failed = errorText(data.detail);
          props.onAnalysisFailed?.(failed);
          props.onToolResult(failed);
          return;
        }
        const raw = data.layer || data.layers?.[0];
        const created = raw ? asCreated(raw) : null;
        const record = analysisRunFromResponse(data, created);
        if (record && props.onAnalysisRecord) {
          props.onAnalysisRecord(record);
        } else if (created) {
          props.onLayerCreated?.(created);
        } else {
          const failed = data.message || "No features matched. No layer was added.";
          props.onAnalysisFailed?.(failed);
          props.onToolResult(failed);
          return;
        }
        props.onToolResult(data.message || (created ? `Added ${created.title}` : "Analysis finished"));
      })
      .catch(() => {
        props.onAnalysisFailed?.("Overlap failed");
        props.onToolResult("Overlap failed");
      });
  }

  return (
    <ToolboxRunnerPane {...props} title="Overlap">
      <AnalysisStepShell
        steps={OVERLAP_STEPS}
        step={step}
        onStep={setStep}
        canAdvance={canAdvance}
        busy={busy}
        message={message}
        onRun={runOverlap}
        numbered={false}
      >
        {step === 0 ? (
          <div className="grid w-full grid-cols-2 items-stretch gap-2">
            {MATCHES.map((row) => {
              const picked = row.id === matchPick;
              return (
                <button
                  key={row.id}
                  type="button"
                  aria-pressed={picked}
                  onClick={() => setMatchPick(row.id)}
                  className={`flex min-h-40 flex-col items-center justify-center gap-2 rounded-md border px-2 py-3 text-center ${
                    picked
                      ? "border-zinc-400 bg-zinc-50 text-zinc-600"
                      : "border-zinc-200 bg-white text-zinc-500 hover:border-zinc-300"
                  }`}
                >
                  <MatchDiagram id={row.id} />
                  <span className="flex flex-col gap-0.5 text-[11px] font-medium leading-snug">
                    <span>{row.lines[0]}</span>
                    <span>{row.lines[1]}</span>
                  </span>
                </button>
              );
            })}
          </div>
        ) : null}

        {step === 1 ? (
          <div className="space-y-2">
            <SearchSelect
              label="Target dataset"
              value={innerId}
              options={innerPool.map((layer) => ({
                id: layer.id,
                label: layer.title,
                tag: toolboxGeometryTag(layer),
              }))}
              emptyHint="No dataset with this geometry is on the project."
              onChange={(id) => {
                setInnerPick(id);
                setBoundaryEdits((current) =>
                  (current ?? boundaryRows).map((row) =>
                    row.layerId === id ? { ...row, layerId: "" } : row,
                  ),
                );
              }}
            />
            {match != null && match.inner === match.boundary && boundaryRows.length === 1 ? (
              <button
                type="button"
                className="inline-flex items-center gap-1 text-[10px] text-zinc-500 hover:text-zinc-800"
                onClick={() => {
                  const first = boundaryRows[0]?.layerId || "";
                  setInnerPick(first);
                  editBoundaries([{ layerId: innerId, combine: "and" }]);
                }}
              >
                <ArrowLeftRight className="size-3" strokeWidth={1.75} />
                Swap
              </button>
            ) : null}
            {boundaryRows.map((row, index) => {
              const taken = new Set(
                boundaryRows.filter((_, other) => other !== index).map((item) => item.layerId),
              );
              return (
                <div key={`${index}-${row.combine}`} className="space-y-1">
                  {index > 0 ? (
                    <div className="flex items-center gap-1">
                      {(["and", "or"] as const).map((combine) => (
                        <button
                          key={combine}
                          type="button"
                          onClick={() =>
                            editBoundaries(
                              boundaryRows.map((item, itemIndex) =>
                                itemIndex === index ? { ...item, combine } : item,
                              ),
                            )
                          }
                          className={`h-6 rounded px-2 text-[10px] font-medium ${
                            row.combine === combine
                              ? "bg-zinc-900 text-white"
                              : "bg-zinc-100 text-zinc-600 hover:bg-zinc-200"
                          }`}
                        >
                          {combine === "and" ? "And" : "Or"}
                        </button>
                      ))}
                      <button
                        type="button"
                        className="ml-auto text-[10px] text-zinc-500 hover:text-zinc-800"
                        onClick={() =>
                          editBoundaries(boundaryRows.filter((_, itemIndex) => itemIndex !== index))
                        }
                      >
                        Remove
                      </button>
                    </div>
                  ) : null}
                  <SearchSelect
                    label={index === 0 ? "Boundary" : "Also overlap"}
                    value={row.layerId}
                    placeholder="Search datasets"
                    options={boundaryPool
                      .filter((layer) => layer.id !== innerId && !taken.has(layer.id))
                      .map((layer) => ({
                        id: layer.id,
                        label: layer.title,
                        tag: toolboxGeometryTag(layer),
                      }))}
                    emptyHint="No dataset with this geometry is on the project."
                    onChange={(id) =>
                      editBoundaries(
                        boundaryRows.map((item, itemIndex) =>
                          itemIndex === index ? { ...item, layerId: id } : item,
                        ),
                      )
                    }
                  />
                </div>
              );
            })}
            {match?.mode === "within" ? (
              <button
                type="button"
                onClick={() =>
                  editBoundaries([...boundaryRows, { layerId: "", combine: "and" }])
                }
                className="text-[10px] font-medium text-zinc-600 hover:text-zinc-900"
              >
                Add Boundary
              </button>
            ) : null}
            <p className="text-[10px] leading-snug text-zinc-500">
              And keeps a feature only when it falls in every boundary so far. Or keeps it when it falls in either side.
            </p>
            {duplicateBoundary ? (
              <p className="text-[10px] text-zinc-500">Each boundary can be chosen once.</p>
            ) : null}
            {innerId && primaryBoundary && !active ? (
              <p className="text-[10px] text-zinc-500">
                These datasets do not fit {match?.label}. Go back and pick another match, or swap them.
              </p>
            ) : null}
            {withinBlocked ? (
              <p className="text-[10px] text-zinc-500">
                That boundary is too large. Swap so the large dataset is the target.
              </p>
            ) : null}
          </div>
        ) : null}

        {step === 2 ? (
          <div className="flex h-full min-h-0 flex-col gap-1.5">
            {match?.mode === "distance" ? (
              <div className="grid shrink-0 grid-cols-[1fr_7rem] gap-1.5">
                <ToolboxTextField
                  label="Distance"
                  value={distance}
                  inputMode="decimal"
                  invalid={!distanceOk}
                  onChange={setDistance}
                />
                <SearchSelect
                  label="Units"
                  value={units}
                  onChange={setUnits}
                  options={[
                    { id: "meters", label: "Meters" },
                    { id: "kilometers", label: "Kilometers" },
                    { id: "feet", label: "Feet" },
                    { id: "miles", label: "Miles" },
                  ]}
                />
              </div>
            ) : (
              <p className="shrink-0 text-[10px] leading-snug text-zinc-500">
                Features that fall in the boundaries are kept whole. Choose which target fields stay.
              </p>
            )}
            {innerHeavy ? (
              <p className="shrink-0 text-[10px] leading-snug text-zinc-400">
                This target dataset is large. The result draws as tiles and does not copy every row.
              </p>
            ) : null}
            <label className="flex shrink-0 items-center gap-1.5 text-[10px] text-zinc-700">
              <input
                type="checkbox"
                checked={chooseFields}
                onChange={(event) => setChooseFields(event.target.checked)}
              />
              Choose fields
            </label>
            {chooseFields ? (
              <div className="flex min-h-0 flex-1 flex-col gap-1">
                <div className="flex shrink-0 items-center gap-3">
                  <button
                    type="button"
                    className="text-[10px] font-medium text-zinc-600 hover:text-zinc-900"
                    onClick={() => setExcluded([])}
                  >
                    Select All
                  </button>
                  <button
                    type="button"
                    className="text-[10px] font-medium text-zinc-600 hover:text-zinc-900"
                    onClick={() => setExcluded([...innerFields])}
                  >
                    Unselect All
                  </button>
                </div>
                <input
                  type="text"
                  value={fieldQuery}
                  placeholder="Find a field"
                  onChange={(event) => setFieldQuery(event.target.value)}
                  className="w-full shrink-0 rounded border-0 bg-zinc-100/80 px-1.5 py-1 text-[10px] text-zinc-800 outline-none focus:bg-white focus:ring-1 focus:ring-zinc-300"
                />
                <ul className="min-h-0 flex-1 space-y-0.5 overflow-auto">
                  {shownFields.map((field) => (
                    <li key={field}>
                      <label className="flex items-center gap-1.5 text-[10px] text-zinc-700">
                        <input
                          type="checkbox"
                          checked={!excluded.includes(field)}
                          onChange={(event) => {
                            setExcluded((current) =>
                              event.target.checked
                                ? current.filter((name) => name !== field)
                                : [...current, field],
                            );
                          }}
                        />
                        <span className="truncate">{field}</span>
                      </label>
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <p className="text-[10px] text-zinc-500">Every field from the target dataset is kept.</p>
            )}
          </div>
        ) : null}

        {step === 3 ? (
          <div className="flex h-full min-h-0 flex-col gap-2">
            <p className="shrink-0 text-[10px] leading-snug text-zinc-500">
              These columns are what the new dataset will have.
            </p>
            {outputColumns.length ? (
              <ul className="max-h-24 shrink-0 space-y-0.5 overflow-auto">
                {outputColumns.map((field) => (
                  <li key={field} className="truncate text-[10px] text-zinc-800">
                    {field}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="shrink-0 text-[10px] text-zinc-500">Fields from the target dataset appear here.</p>
            )}
            <div className="min-h-0 flex-1 space-y-2 overflow-auto">
              {transfers.map((row, index) => {
                const sample = samples[row.layerId];
                const info = row.field && sample ? describeField(sample.rows, row.field) : null;
                const choices = valueChoices(row);
                const sourceTitle =
                  boundaryPool.find((layer) => layer.id === row.layerId)?.title || "";
                const several = boundaryRows.filter((item) => item.layerId).length > 1 || transfers.length > 1;
                return (
                  <div key={row.key} className="space-y-1 rounded bg-zinc-50 px-1.5 py-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[9px] font-medium text-zinc-500">Added field</span>
                      <button
                        type="button"
                        className="text-[10px] text-zinc-500 hover:text-zinc-800"
                        onClick={() =>
                          setTransfers((current) => current.filter((item) => item.key !== row.key))
                        }
                      >
                        Remove
                      </button>
                    </div>
                    <SearchSelect
                      label="From dataset"
                      value={row.layerId}
                      placeholder="Choose a boundary"
                      options={boundaryRows
                        .filter((item) => item.layerId)
                        .map((item) => {
                          const layer = boundaryPool.find((candidate) => candidate.id === item.layerId);
                          return { id: item.layerId, label: layer?.title || item.layerId };
                        })}
                      onChange={(layerId) =>
                        setTransfers((current) =>
                          current.map((item, itemIndex) =>
                            itemIndex === index
                              ? { ...item, layerId, field: "", dropped: [] }
                              : item,
                          ),
                        )
                      }
                    />
                    <SearchSelect
                      label="Field"
                      value={row.field}
                      placeholder="Choose a field"
                      options={(sample?.fields ?? []).map((field) => ({ id: field, label: field }))}
                      emptyHint={
                        row.layerId
                          ? sample
                            ? "This dataset has no fields in the sample."
                            : undefined
                          : "Choose a dataset first."
                      }
                      onChange={(field) =>
                        setTransfers((current) =>
                          current.map((item, itemIndex) =>
                            itemIndex === index ? { ...item, field, dropped: [] } : item,
                          ),
                        )
                      }
                    />
                    {info && sourceTitle ? (
                      <p className="text-[10px] leading-snug text-zinc-500">
                        {info.kind} from {sourceTitle}
                        {info.examples.length
                          ? `. Sample values: ${info.examples.join(", ")}.`
                          : ". No values in this sample."}{" "}
                        If a feature misses this boundary, the column stays blank. When several polygons match, a higher class wins, then the larger overlap.
                      </p>
                    ) : (
                      <p className="text-[10px] leading-snug text-zinc-500">
                        Nothing is copied until you choose a boundary and a field.
                      </p>
                    )}
                    {choices.length ? (
                      <div className="space-y-1">
                        <div className="flex items-center gap-3">
                          <button
                            type="button"
                            className="text-[10px] font-medium text-zinc-600 hover:text-zinc-900"
                            onClick={() =>
                              setTransfers((current) =>
                                current.map((item, itemIndex) =>
                                  itemIndex === index ? { ...item, dropped: [] } : item,
                                ),
                              )
                            }
                          >
                            Select All
                          </button>
                          <button
                            type="button"
                            className="text-[10px] font-medium text-zinc-600 hover:text-zinc-900"
                            onClick={() =>
                              setTransfers((current) =>
                                current.map((item, itemIndex) =>
                                  itemIndex === index ? { ...item, dropped: [...choices] } : item,
                                ),
                              )
                            }
                          >
                            Unselect All
                          </button>
                        </div>
                        <ul className="space-y-0.5">
                          {choices.map((value) => (
                            <li key={value}>
                              <label className="flex items-center gap-1.5 text-[10px] text-zinc-700">
                                <input
                                  type="checkbox"
                                  checked={!row.dropped.includes(value)}
                                  onChange={(event) => {
                                    setTransfers((current) =>
                                      current.map((item, itemIndex) => {
                                        if (itemIndex !== index) return item;
                                        return {
                                          ...item,
                                          dropped: event.target.checked
                                            ? item.dropped.filter((name) => name !== value)
                                            : [...item.dropped, value],
                                        };
                                      }),
                                    );
                                  }}
                                />
                                <span className="truncate">{value}</span>
                              </label>
                            </li>
                          ))}
                        </ul>
                        <p className="text-[10px] leading-snug text-zinc-400">
                          {several
                            ? "Unchecked values are left blank on this column."
                            : "Unchecked values are left out of the result."}
                        </p>
                      </div>
                    ) : row.field && info && info.examples.length > 0 ? (
                      <p className="text-[10px] text-zinc-500">
                        Too many values to list. The column copies the one each feature falls in, or stays blank.
                      </p>
                    ) : null}
                  </div>
                );
              })}
            </div>
            <button
              type="button"
              onClick={() =>
                setTransfers((current) => [
                  ...current,
                  {
                    key: `${Date.now().toString(36)}-${current.length}`,
                    layerId: "",
                    field: "",
                    dropped: [],
                  },
                ])
              }
              className="inline-flex h-7 w-16 shrink-0 items-center justify-center rounded border border-zinc-200 bg-white text-[10px] font-medium text-zinc-700 hover:bg-zinc-50"
            >
              Add
            </button>
          </div>
        ) : null}
      </AnalysisStepShell>
    </ToolboxRunnerPane>
  );
}
