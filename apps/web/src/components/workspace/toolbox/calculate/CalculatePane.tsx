"use client";

import { maxOf, minOf } from "@/lib/array-stats";
import { useEffect, useMemo, useState, type ReactNode } from "react";

import {
  ToolboxLayerField,
  ToolboxRunBody,
  ToolboxRunnerPane,
  useToolboxLayerPick,
  type ToolboxToolPaneProps,
} from "@/components/workspace/toolbox/ToolboxRunnerPane";
import { toolboxInputLayers } from "@/lib/toolbox/layers";
import {
  areaDisplayUnits,
  convertArea,
  convertLength,
  formatMeasureNumber,
  formatMeasureValue,
  isAreaDisplayUnit,
  isLengthDisplayUnit,
  lengthDisplayUnits,
  measureUnitChip,
  suggestAreaUnit,
  suggestLengthUnit,
  type AreaDisplayUnit,
  type LengthDisplayUnit,
  type MeasureNumberFormat,
  type MeasureSystem,
  type SheetGeometryMeasure,
} from "@/lib/toolbox/measure";
import { normalizeGeometryKind } from "@/lib/spatial-tools";

type MeasureKind = "area" | "length" | "perimeter";
type DisplayUnit = AreaDisplayUnit | LengthDisplayUnit;

const FORMATS: { id: MeasureNumberFormat; label: string }[] = [
  { id: "number", label: "Number" },
  { id: "words", label: "Words" },
  { id: "scientific", label: "Scientific" },
];

type Entry = {
  id: string;
  values: Record<string, string>;
  squareFeet: number | null;
  squareMeters: number | null;
  lengthFeet: number | null;
  lengthMeters: number | null;
  perimeterFeet: number | null;
  perimeterMeters: number | null;
};

function asNumber(raw: unknown): number | null {
  if (typeof raw === "number" && Number.isFinite(raw)) return raw;
  if (typeof raw === "string" && raw.trim()) {
    const parsed = Number(raw);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function specFor(kind: MeasureKind, unit: DisplayUnit): SheetGeometryMeasure | null {
  if (kind === "area" && isAreaDisplayUnit(unit)) return { kind: "area", unit };
  if (kind === "perimeter" && isLengthDisplayUnit(unit)) return { kind: "perimeter", unit };
  if (kind === "length" && isLengthDisplayUnit(unit)) return { kind: "length", unit };
  return null;
}

function reading(entry: Entry, spec: SheetGeometryMeasure): number | null {
  if (spec.kind === "area") return convertArea(entry.squareFeet, entry.squareMeters, spec.unit);
  if (spec.kind === "perimeter") {
    return convertLength(entry.perimeterFeet, entry.perimeterMeters, spec.unit);
  }
  return convertLength(entry.lengthFeet, entry.lengthMeters, spec.unit);
}

function basePair(entry: Entry, kind: MeasureKind): [number | null, number | null] {
  if (kind === "area") return [entry.squareFeet, entry.squareMeters];
  if (kind === "perimeter") return [entry.perimeterFeet, entry.perimeterMeters];
  return [entry.lengthFeet, entry.lengthMeters];
}

function median(values: number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const upper = sorted[mid];
  if (upper == null) return null;
  if (sorted.length % 2) return upper;
  const lower = sorted[mid - 1];
  return lower == null ? upper : (lower + upper) / 2;
}

function OptionRow({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="grid grid-cols-[4.25rem_1fr] items-center gap-1.5 border-b border-zinc-100 py-1 last:border-b-0">
      <span className="text-[9px] font-medium text-zinc-500">{label}</span>
      <div className="flex flex-wrap gap-0.5">{children}</div>
    </div>
  );
}

function Chip({
  on,
  label,
  onClick,
}: {
  on: boolean;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded px-1.5 py-0.5 text-[10px] ${
        on ? "bg-zinc-900 text-white" : "bg-zinc-100 text-zinc-700 hover:bg-zinc-200"
      }`}
    >
      {label}
    </button>
  );
}

export function CalculatePane(props: ToolboxToolPaneProps) {
  const options = toolboxInputLayers(props.layers, "any").filter(
    (layer) =>
      layer.coverageKind !== "raster" &&
      layer.coverageKind !== "image" &&
      normalizeGeometryKind(layer.geometryKind) !== "point",
  );
  const [layerId, setLayerId] = useToolboxLayerPick(props.actingLayerId, options);
  const [kindPick, setKindPick] = useState<MeasureKind | null>(null);
  const [system, setSystem] = useState<MeasureSystem>("imperial");
  const [pinned, setPinned] = useState<string | null>(null);
  const [format, setFormat] = useState<MeasureNumberFormat>("number");
  const [fieldPick, setFieldPick] = useState("");
  const [query, setQuery] = useState("");
  const [suggestOpen, setSuggestOpen] = useState(false);
  const [uniques, setUniques] = useState<string[]>([]);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [fields, setFields] = useState<string[]>([]);
  const [totalFeatures, setTotalFeatures] = useState(0);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const layer = options.find((item) => item.id === layerId) || null;
  const geometry = normalizeGeometryKind(layer?.geometryKind);
  const kinds: MeasureKind[] =
    geometry === "polygon" ? ["area", "perimeter"] : geometry === "line" ? ["length"] : [];
  const kind = kinds.includes(kindPick as MeasureKind) ? (kindPick as MeasureKind) : kinds[0];
  const units: DisplayUnit[] = kind === "area"
    ? areaDisplayUnits(system)
    : kind
      ? lengthDisplayUnits(system)
      : [];
  const sampleBases = useMemo(() => {
    if (!kind) return [];
    return entries.flatMap((entry) => {
      const [feet] = basePair(entry, kind);
      return feet == null ? [] : [feet];
    });
  }, [entries, kind]);
  const mid = median(sampleBases);
  const suggested: DisplayUnit | null = !kind
    ? null
    : kind === "area"
      ? suggestAreaUnit(mid, null, system)
      : suggestLengthUnit(mid, null, system);
  const unit =
    pinned && units.some((item) => item === pinned) ? (pinned as DisplayUnit) : suggested;
  const spec = kind && unit ? specFor(kind, unit) : null;
  const values = useMemo(() => {
    if (!spec) return [];
    return entries.flatMap((entry) => {
      const value = reading(entry, spec);
      return value == null ? [] : [value];
    });
  }, [entries, spec]);
  const labelField = fields.includes(fieldPick) ? fieldPick : fields[0] || "";

  useEffect(() => {
    let cancelled = false;
    const handle = window.setTimeout(() => {
      if (!layerId) {
        setEntries([]);
        setFields([]);
        setTotalFeatures(0);
        setUniques([]);
        setLoading(false);
        return;
      }
      setLoading(true);
      setEntries([]);
      setUniques([]);
      setTotalFeatures(0);
      setQuery("");
      setSuggestOpen(false);
      void fetch(
        `/api/projects/${props.projectId}/layers/${layerId}/attributes?limit=2000&measure=area`,
      )
        .then(async (res) => {
          const data = (await res.json().catch(() => ({}))) as {
            rows?: Record<string, unknown>[];
            fields?: unknown;
            totalFeatures?: unknown;
          };
          if (cancelled) return;
          if (!res.ok) {
            setEntries([]);
            setFields([]);
            setTotalFeatures(0);
            setMessage("Could not read that dataset");
            return;
          }
          const names = Array.isArray(data.fields)
            ? data.fields.filter(
                (field): field is string =>
                  typeof field === "string" && !field.startsWith("__"),
              )
            : [];
          const rows = Array.isArray(data.rows) ? data.rows : [];
          const next = rows.flatMap((row) => {
            const id = row.__feature_id ?? row.feature_id ?? row.id;
            if (id == null || String(id).trim() === "") return [];
            const bag: Record<string, string> = {};
            for (const name of names) {
              const raw = row[name];
              if (raw != null && String(raw).trim()) bag[name] = String(raw).trim();
            }
            return [
              {
                id: String(id),
                values: bag,
                squareFeet: asNumber(row.__square_feet),
                squareMeters: asNumber(row.__square_meters),
                lengthFeet: asNumber(row.__length_feet),
                lengthMeters: asNumber(row.__length_meters),
                perimeterFeet: asNumber(row.__perimeter_feet),
                perimeterMeters: asNumber(row.__perimeter_meters),
              },
            ];
          });
          setFields(names);
          setFieldPick(names[0] || "");
          setEntries(next);
          setTotalFeatures(
            typeof data.totalFeatures === "number" && data.totalFeatures > 0
              ? data.totalFeatures
              : next.length,
          );
          setMessage(null);
        })
        .catch(() => {
          if (!cancelled) setMessage("Could not read that dataset");
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(handle);
    };
  }, [layerId, props.projectId]);

  useEffect(() => {
    if (!layerId || !labelField) {
      const clear = window.setTimeout(() => setUniques([]), 0);
      return () => window.clearTimeout(clear);
    }
    let cancelled = false;
    const handle = window.setTimeout(() => {
      void fetch(`/api/projects/${props.projectId}/clean-ai/unique-values`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ layerId, field: labelField, mode: "unique" }),
      })
        .then(async (res) => {
          const data = (await res.json().catch(() => ({}))) as { values?: unknown };
          if (cancelled || !res.ok || !Array.isArray(data.values)) return;
          setUniques(
            data.values
              .map((value) => String(value ?? "").trim())
              .filter(Boolean),
          );
        })
        .catch(() => {
          if (!cancelled) setUniques([]);
        });
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(handle);
    };
  }, [layerId, labelField, props.projectId]);

  const bars = useMemo(() => {
    if (!values.length) return [];
    const min = minOf(values);
    const max = maxOf(values);
    if (min === max) {
      return [{ label: formatMeasureNumber(min, format), count: values.length, share: 1 }];
    }
    const count = 6;
    const width = (max - min) / count;
    const buckets = Array.from({ length: count }, (_, index) => ({
      start: min + index * width,
      count: 0,
    }));
    for (const value of values) {
      const index = Math.min(count - 1, Math.floor((value - min) / width));
      const bucket = buckets[index];
      if (bucket) bucket.count += 1;
    }
    const peak = Math.max(...buckets.map((bucket) => bucket.count), 1);
    return buckets.map((bucket) => ({
      label: formatMeasureNumber(bucket.start, format),
      count: bucket.count,
      share: bucket.count / peak,
    }));
  }, [values, format]);

  const entryCount =
    totalFeatures > 0
      ? totalFeatures
      : typeof layer?.featureCount === "number" && layer.featureCount > 0
        ? layer.featureCount
        : entries.length;
  const localUniques = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const entry of entries) {
      const text = labelField ? entry.values[labelField] || "" : "";
      if (!text) continue;
      const fold = text.toLowerCase();
      if (seen.has(fold)) continue;
      seen.add(fold);
      out.push(text);
    }
    out.sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
    return out;
  }, [entries, labelField]);
  const suggestionSource = uniques.length ? uniques : localUniques;
  const needle = query.trim().toLowerCase();
  const suggestions = suggestionSource
    .filter((value) => !needle || value.toLowerCase().includes(needle))
    .slice(0, 40);
  const matches = spec
    ? entries.filter((entry) => {
        if (!needle) return entries.length === 1;
        const text = labelField ? entry.values[labelField] || "" : Object.values(entry.values).join(" ");
        return text.toLowerCase().includes(needle);
      })
    : [];

  return (
    <ToolboxRunnerPane {...props} title="Calculate">
      <ToolboxRunBody
        busy={false}
        canRun={Boolean(layerId && spec)}
        message={message}
        runLabel="Add Column"
        onRun={() => {
          if (!layerId || !spec) return;
          props.onMeasure?.(layerId, spec, format);
        }}
      >
        <ToolboxLayerField
          label="Dataset"
          value={layerId}
          layers={options}
          emptyHint="Add a line or polygon dataset."
          onChange={(id) => {
            setLayerId(id);
            props.onActingLayerChange(id || null);
            setKindPick(null);
            setPinned(null);
            setQuery("");
            setSuggestOpen(false);
            setUniques([]);
            setMessage(null);
          }}
        />
        {entryCount > 0 ? (
          <p className="text-[10px] text-zinc-500">
            {entryCount.toLocaleString()} {entryCount === 1 ? "entry" : "entries"}
          </p>
        ) : null}
        {spec ? (
          <div className="rounded border border-zinc-100 px-1.5">
            {kinds.length > 1 ? (
              <OptionRow label="Measure">
                {kinds.map((item) => (
                  <Chip
                    key={item}
                    on={kind === item}
                    label={item === "area" ? "Area" : "Perimeter"}
                    onClick={() => {
                      setKindPick(item);
                      setPinned(null);
                    }}
                  />
                ))}
              </OptionRow>
            ) : (
              <OptionRow label="Measure">
                <Chip on label={kind === "area" ? "Area" : kind === "perimeter" ? "Perimeter" : "Length"} onClick={() => undefined} />
              </OptionRow>
            )}
            <OptionRow label="System">
              {(["imperial", "metric"] as const).map((id) => (
                <Chip
                  key={id}
                  on={system === id}
                  label={id === "imperial" ? "Imperial" : "Metric"}
                  onClick={() => {
                    setSystem(id);
                    setPinned(null);
                  }}
                />
              ))}
            </OptionRow>
            <OptionRow label="Unit">
              {units.map((id) => (
                <Chip
                  key={id}
                  on={unit === id}
                  label={measureUnitChip(id)}
                  onClick={() => setPinned(id)}
                />
              ))}
            </OptionRow>
            <OptionRow label="Format">
              {FORMATS.map((item) => (
                <Chip
                  key={item.id}
                  on={format === item.id}
                  label={item.label}
                  onClick={() => setFormat(item.id)}
                />
              ))}
            </OptionRow>
          </div>
        ) : null}
        {loading ? <p className="text-[10px] text-zinc-500">Reading the dataset…</p> : null}
        {spec && !loading && bars.length > 0 ? (
          <div className="space-y-1">
            <p className="text-[9px] font-medium text-zinc-500">Distribution</p>
            <div className="flex h-16 items-end gap-1">
              {bars.map((bar) => (
                <div key={bar.label} className="flex min-w-0 flex-1 flex-col items-center gap-0.5">
                  <div className="flex h-12 w-full items-end">
                    <div
                      className="w-full rounded-sm bg-zinc-800"
                      style={{ height: `${Math.max(8, bar.share * 100)}%` }}
                      title={`${bar.count}`}
                    />
                  </div>
                  <span className="w-full truncate text-center text-[8px] text-zinc-500">{bar.label}</span>
                </div>
              ))}
            </div>
          </div>
        ) : null}
        {spec && !loading && entries.length > 0 ? (
          <div className="space-y-1">
            <p className="text-[9px] font-medium text-zinc-500">Find an entry</p>
            {fields.length > 1 ? (
              <select
                value={labelField}
                onChange={(event) => {
                  setFieldPick(event.target.value);
                  setQuery("");
                  setSuggestOpen(false);
                  setUniques([]);
                }}
                className="w-full rounded border-0 bg-zinc-100/80 px-1.5 py-1 text-[10px] text-zinc-800 outline-none focus:bg-white focus:ring-1 focus:ring-zinc-300"
              >
                {fields.map((field) => (
                  <option key={field} value={field}>
                    {field}
                  </option>
                ))}
              </select>
            ) : null}
            {entries.length > 1 ? (
              <div className="relative">
                <input
                  value={query}
                  onChange={(event) => {
                    setQuery(event.target.value);
                    setSuggestOpen(true);
                  }}
                  onFocus={() => setSuggestOpen(true)}
                  onBlur={() => setSuggestOpen(false)}
                  placeholder={labelField ? `Search ${labelField}` : "Search"}
                  className="w-full rounded border-0 bg-zinc-100/80 px-1.5 py-1 text-[10px] text-zinc-800 outline-none focus:bg-white focus:ring-1 focus:ring-zinc-300"
                />
                {suggestOpen && suggestions.length > 0 ? (
                  <ul className="mt-0.5 max-h-32 overflow-y-auto rounded border border-zinc-200 bg-white py-0.5">
                    {suggestions.map((value) => (
                      <li key={value}>
                        <button
                          type="button"
                          onMouseDown={(event) => event.preventDefault()}
                          onClick={() => {
                            setQuery(value);
                            setSuggestOpen(false);
                          }}
                          className="block w-full truncate px-1.5 py-1 text-left text-[10px] text-zinc-800 hover:bg-zinc-100"
                        >
                          {value}
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            ) : null}
            {!suggestOpen ? (
            <ul className="max-h-28 space-y-0.5 overflow-y-auto">
              {matches.slice(0, 8).map((entry) => {
                const value = reading(entry, spec);
                const name = (labelField && entry.values[labelField]) || entry.id.slice(0, 8);
                return (
                  <li key={entry.id} className="flex items-baseline justify-between gap-2 text-[10px] text-zinc-800">
                    <span className="min-w-0 truncate">{name}</span>
                    <span className="shrink-0 text-zinc-500">
                      {value == null ? "—" : formatMeasureValue(value, spec, format)}
                    </span>
                  </li>
                );
              })}
            </ul>
            ) : null}
          </div>
        ) : null}
      </ToolboxRunBody>
    </ToolboxRunnerPane>
  );
}
