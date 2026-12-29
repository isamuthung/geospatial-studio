"use client";

import { useEffect, useMemo, useState } from "react";
import { Upload } from "lucide-react";

import type { SourceFieldsMap } from "@/components/workspace/sheets/SheetFieldsEditor";
import {
  SHEET_PULL_ALL_CAP,
  SHEET_TABLE_UPLOAD_ROW_CAP,
  SHEET_UNIQUE_VALUES_CAP,
  sheetIsCoordinateField,
  sheetOutputFieldColumnLetter,
  guessSheetLookupColumns,
  orderedSheetOutputFields,
  sanitizeSheetLookupFieldName,
  type SheetFieldType,
  type SheetOutputField,
  type SheetPolygonMissMode,
  type SheetPolygonOverlapMode,
  type SheetPullMode,
  type SheetSession,
} from "@/lib/sheet-document";
import { sheetLocateFieldRejectReason } from "@/lib/sheet-materialize";
import { excelFileToCsvText, parseCsvText } from "@/lib/project-uploads";
import { fieldLabel } from "@/lib/field-labels";
import type { ProjectLayer } from "@/lib/projects";
import { isPolygonLayerKind } from "@/lib/symbology-schema";

/**
 * Settings for a Research or Operations job, shown under the job list.
 * Apply in the pane runs the existing fill / pull / match functions.
 */

const CONFIGURED_IN_PANE = new Set([
  "find-coordinates",
  "within-polygon",
  "within-city",
  "pull",
  "map-features",
  "from-table",
  "match-fields",
]);

export function sheetJobNeedsConfig(jobId: string): boolean {
  return CONFIGURED_IN_PANE.has(jobId);
}

export type SheetJobPayload =
  | { jobId: "find-coordinates"; fieldId: string }
  | {
      jobId: "within-polygon";
      layerId: string;
      field: string;
      name: string;
      overlapMode: SheetPolygonOverlapMode;
      missMode: SheetPolygonMissMode;
    }
  | { jobId: "within-city" }
  | { jobId: "square-footage"; unit: "ft2" | "m2" }
  | {
      jobId: "pull";
      layerId: string;
      field: string;
      mode: SheetPullMode;
      type: SheetFieldType;
      name: string;
    }
  | {
      jobId: "from-table";
      name: string;
      type: SheetFieldType;
      rowKeyFieldId: string;
      layerId: string;
      keyField: string;
      valueField: string;
      sourceUrl: string;
      upload: {
        filename: string;
        columns: string[];
        rows: Record<string, string>[];
      } | null;
    }
  | { jobId: "map-features"; layerId: string }
  | {
      jobId: "match-fields";
      sourceAKey: string;
      fieldA: string;
      sourceBKey: string;
      fieldB: string;
    };

export type SheetJobDraft = {
  ready: boolean;
  reason: string;
  payload: SheetJobPayload | null;
};

export type SheetJobConfigContext = {
  session: SheetSession;
  projectId?: string;
  clippedLayers: ProjectLayer[];
  fieldsBySource: SourceFieldsMap;
  loadingSources?: Set<string>;
  /** Current column, when it is a real field. */
  selectedFieldId: string | null;
  /** Set when that selection cannot be geocoded. */
  selectionReject: string | null;
};

const labelClass =
  "text-[11px] font-semibold tracking-wide text-zinc-400 uppercase";
const inputClass =
  "mt-0.5 w-full rounded border border-zinc-200 bg-white px-1.5 py-1 text-[12px] text-zinc-800 outline-none focus:border-zinc-400";

/** Fields under the names the layer shows, in alphabetical order. */
function fieldOptions(
  ctx: SheetJobConfigContext,
  layerId: string,
  names: string[],
): { id: string; label: string }[] {
  const aliases = ctx.clippedLayers.find((l) => l.id === layerId)?.field_aliases;
  return names
    .map((id) => ({ id, label: fieldLabel(id, aliases, { useAlias: true }) }))
    .sort((a, b) => a.label.localeCompare(b.label));
}

function layerLabel(layer: ProjectLayer): string {
  return layer.display_title || layer.catalog_layer_id || layer.id.slice(0, 8);
}

function fieldOptionLabel(
  session: SheetSession,
  field: SheetOutputField,
): string {
  const letter = sheetOutputFieldColumnLetter(session, field.id);
  const title = field.alias || field.name;
  return letter ? `${letter} — ${title}` : title;
}

function sheetColumns(session: SheetSession): SheetOutputField[] {
  return orderedSheetOutputFields(session).filter(
    (field) => !sheetIsCoordinateField(field, session),
  );
}

function nameColumns(session: SheetSession): SheetOutputField[] {
  return orderedSheetOutputFields(session).filter(
    (field) => !sheetLocateFieldRejectReason(field, session),
  );
}

function usePublishDraft(
  draft: SheetJobDraft,
  onDraft: (draft: SheetJobDraft) => void,
) {
  useEffect(() => {
    const id = window.setTimeout(() => onDraft(draft), 0);
    return () => window.clearTimeout(id);
  }, [draft, onDraft]);
}

function useClippedLayerFields(
  projectId: string | undefined,
  layerId: string,
): { fields: string[]; loading: boolean } {
  const [fields, setFields] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    if (!projectId || !layerId) {
      const id = window.setTimeout(() => {
        setFields([]);
        setLoading(false);
      }, 0);
      return () => window.clearTimeout(id);
    }
    let cancelled = false;
    const id = window.setTimeout(() => {
      setLoading(true);
      void (async () => {
        try {
          const res = await fetch(
            `/api/projects/${projectId}/layers/${layerId}/attributes?limit=50`,
          );
          const data = (await res.json().catch(() => ({}))) as {
            fields?: string[];
          };
          if (cancelled) return;
          const names = Array.isArray(data.fields)
            ? data.fields.filter((name) => name && !name.startsWith("__"))
            : [];
          setFields(names);
        } catch {
          if (!cancelled) setFields([]);
        } finally {
          if (!cancelled) setLoading(false);
        }
      })();
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(id);
    };
  }, [projectId, layerId]);
  return { fields, loading };
}

function JobSelect({
  value,
  onChange,
  emptyLabel,
  options,
  disabled,
  label,
}: {
  value: string;
  onChange: (next: string) => void;
  emptyLabel: string;
  options: { id: string; label: string }[];
  disabled?: boolean;
  label: string;
}) {
  // A native list opens over everything, so the pane's edge cannot hide it.
  const known = options.some((option) => option.id === value);
  return (
    <select
      aria-label={label}
      disabled={disabled}
      value={known ? value : ""}
      onChange={(event) => onChange(event.target.value)}
      className={`${inputClass} disabled:opacity-40`}
    >
      {known ? null : (
        <option value="" disabled>
          {emptyLabel}
        </option>
      )}
      {options.map((option) => (
        <option key={option.id} value={option.id}>
          {option.label}
        </option>
      ))}
    </select>
  );
}

function FindCoordinatesConfig({
  ctx,
  onDraft,
}: {
  ctx: SheetJobConfigContext;
  onDraft: (draft: SheetJobDraft) => void;
}) {
  const [overrideId, setOverrideId] = useState<string | null>(null);
  const columns = nameColumns(ctx.session);
  const selectionIsName =
    Boolean(ctx.selectedFieldId) &&
    !ctx.selectionReject &&
    columns.some((field) => field.id === ctx.selectedFieldId);
  const fieldId =
    overrideId !== null
      ? overrideId
      : selectionIsName
        ? ctx.selectedFieldId || ""
        : "";
  const fieldOk = columns.some((field) => field.id === fieldId);
  const reason = fieldOk
    ? ""
    : ctx.selectionReject || "Select a name column.";
  useEffect(() => {
    const next: SheetJobDraft = fieldOk
      ? {
          ready: true,
          reason: "",
          payload: { jobId: "find-coordinates", fieldId },
        }
      : { ready: false, reason, payload: null };
    const id = window.setTimeout(() => onDraft(next), 0);
    return () => window.clearTimeout(id);
  }, [fieldOk, fieldId, reason, onDraft]);

  return (
    <div className="flex flex-col gap-2" data-sheet-job-config="find-coordinates">
      <label className="block">
        <span className={labelClass}>Name column</span>
        <JobSelect
          label="Name column"
          value={fieldOk ? fieldId : ""}
          emptyLabel="Select column"
          options={columns.map((field) => ({
            id: field.id,
            label: fieldOptionLabel(ctx.session, field),
          }))}
          onChange={setOverrideId}
        />
      </label>
      {reason ? (
        <p className="text-[11px] leading-snug text-zinc-500">{reason}</p>
      ) : null}
    </div>
  );
}

function WithinPolygonConfig({
  ctx,
  onDraft,
}: {
  ctx: SheetJobConfigContext;
  onDraft: (draft: SheetJobDraft) => void;
}) {
  const polygonLayers = ctx.clippedLayers.filter((layer) =>
    isPolygonLayerKind(layer.geometry_kind),
  );
  const polygonCount = polygonLayers.length;
  const [layerId, setLayerId] = useState(() => polygonLayers[0]?.id || "");
  const [field, setField] = useState("");
  const [name, setName] = useState("");
  const [overlapMode, setOverlapMode] =
    useState<SheetPolygonOverlapMode>("join");
  const [missMode, setMissMode] = useState<SheetPolygonMissMode>("label");
  const layerValue = polygonLayers.some((layer) => layer.id === layerId)
    ? layerId
    : "";
  const polyFields = useClippedLayerFields(ctx.projectId, layerValue);
  const fieldValue = polyFields.fields.includes(field) ? field : "";
  const fieldName = fieldValue
    ? fieldLabel(
        fieldValue,
        polygonLayers.find((layer) => layer.id === layerValue)?.field_aliases,
        { useAlias: true },
      )
    : "";
  const located =
    ctx.session.sources.length > 0 || sheetColumns(ctx.session).length > 0;
  const fieldsKey = polyFields.fields.join("|");
  const draft = useMemo<SheetJobDraft>(() => {
    if (!located) {
      return {
        ready: false,
        reason: "Within Polygon needs a column or a source to locate against.",
        payload: null,
      };
    }
    if (!polygonCount) {
      return {
        ready: false,
        reason: "No polygon layers.",
        payload: null,
      };
    }
    if (!layerValue) {
      return {
        ready: false,
        reason: "Pick a polygon layer.",
        payload: null,
      };
    }
    if (!fieldValue) {
      return {
        ready: false,
        reason: polyFields.loading
          ? "Loading fields…"
          : "Pick the field to copy.",
        payload: null,
      };
    }
    return {
      ready: true,
      reason: "",
      payload: {
        jobId: "within-polygon",
        layerId: layerValue,
        field: fieldValue,
        name: name.trim() || fieldName,
        overlapMode,
        missMode,
      },
    };
  }, [
    located,
    polygonCount,
    layerValue,
    fieldValue,
    name,
    fieldName,
    overlapMode,
    missMode,
    polyFields.loading,
    fieldsKey,
  ]);
  usePublishDraft(draft, onDraft);

  if (!located || !polygonCount) {
    return (
      <p className="text-[12px] leading-snug text-zinc-600">
        {draft.reason}
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-2" data-sheet-job-config="within-polygon">
      <label className="block">
        <span className={labelClass}>Column name</span>
        <input
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder={fieldName || "Name"}
          className={inputClass}
        />
      </label>
      <div>
        <span className={labelClass}>Polygon layer</span>
        <JobSelect
          label="Polygon layer"
          value={layerValue}
          emptyLabel="Select layer"
          options={polygonLayers.map((layer) => ({
            id: layer.id,
            label: layerLabel(layer),
          }))}
          onChange={(next) => {
            setLayerId(next);
            setField("");
          }}
        />
      </div>
      <div>
        <span className={labelClass}>Field to copy</span>
        <JobSelect
          label="Field to copy"
          value={fieldValue}
          emptyLabel={polyFields.loading ? "Loading…" : "Select Field"}
          options={fieldOptions(ctx, layerValue, polyFields.fields)}
          disabled={!layerValue || polyFields.loading}
          onChange={setField}
        />
      </div>
      <label className="block">
        <span className={labelClass}>Overlapping polygons</span>
        <select
          value={overlapMode}
          onChange={(event) =>
            setOverlapMode(event.target.value as SheetPolygonOverlapMode)
          }
          className={inputClass}
        >
          <option value="join">Join names (comma)</option>
          <option value="smallest">Smallest polygon</option>
          <option value="largest">Largest polygon</option>
          <option value="empty">Leave empty</option>
        </select>
      </label>
      <label className="block">
        <span className={labelClass}>Outside all polygons</span>
        <select
          value={missMode}
          onChange={(event) =>
            setMissMode(event.target.value as SheetPolygonMissMode)
          }
          className={inputClass}
        >
          <option value="label">Write “Not Applicable”</option>
          <option value="empty">Leave empty</option>
        </select>
      </label>
    </div>
  );
}

function WithinCityConfig({
  onDraft,
}: {
  ctx: SheetJobConfigContext;
  onDraft: (draft: SheetJobDraft) => void;
}) {
  const draft = useMemo<SheetJobDraft>(
    () => ({
      ready: true,
      reason: "",
      payload: { jobId: "within-city" },
    }),
    [],
  );
  usePublishDraft(draft, onDraft);
  return (
    <p
      className="text-[12px] leading-snug text-zinc-600"
      data-sheet-job-config="within-city"
    >
      Adds one City column from the study area. Each row is filled from the
      city polygon that contains it. Points outside every city are Not
      Applicable. Apply again reuses that City column.
    </p>
  );
}

function PullConfig({
  ctx,
  onDraft,
}: {
  ctx: SheetJobConfigContext;
  onDraft: (draft: SheetJobDraft) => void;
}) {
  const blank = ctx.session.sources.length === 0;
  const datasetCount = ctx.clippedLayers.length;
  const [layerId, setLayerId] = useState(
    () => ctx.clippedLayers[0]?.id || "",
  );
  const [field, setField] = useState("");
  const [name, setName] = useState("");
  const [mode, setMode] = useState<SheetPullMode>("unique");
  const [type, setType] = useState<SheetFieldType>("string");
  const layerValue = ctx.clippedLayers.some((layer) => layer.id === layerId)
    ? layerId
    : "";
  const uniqueFields = useClippedLayerFields(
    blank ? ctx.projectId : undefined,
    blank ? layerValue : "",
  );
  const fieldValue = uniqueFields.fields.includes(field) ? field : "";
  const fieldsKey = uniqueFields.fields.join("|");
  const draft = useMemo<SheetJobDraft>(() => {
    if (!blank) {
      return {
        ready: false,
        reason:
          "Pull from dataset is for a blank sheet. This sheet already has map sources — use Map features.",
        payload: null,
      };
    }
    if (!datasetCount) {
      return {
        ready: false,
        reason: "No clipped datasets.",
        payload: null,
      };
    }
    if (!layerValue) {
      return {
        ready: false,
        reason: "Pick a dataset.",
        payload: null,
      };
    }
    if (!fieldValue) {
      return {
        ready: false,
        reason: uniqueFields.loading ? "Loading fields…" : "Pick a column.",
        payload: null,
      };
    }
    return {
      ready: true,
      reason: "",
      payload: {
        jobId: "pull",
        layerId: layerValue,
        field: fieldValue,
        mode,
        type,
        name,
      },
    };
  }, [
    blank,
    datasetCount,
    layerValue,
    fieldValue,
    mode,
    type,
    name,
    uniqueFields.loading,
    fieldsKey,
  ]);
  usePublishDraft(draft, onDraft);

  if (!blank || !datasetCount) {
    return (
      <p className="text-[12px] leading-snug text-zinc-600">{draft.reason}</p>
    );
  }

  return (
    <div className="flex flex-col gap-2" data-sheet-job-config="pull">
      <div>
        <span className={labelClass}>Dataset</span>
        <JobSelect
          label="Dataset"
          value={layerValue}
          emptyLabel={
            ctx.clippedLayers.length ? "Select dataset" : "No clipped datasets"
          }
          options={ctx.clippedLayers.map((layer) => ({
            id: layer.id,
            label: layerLabel(layer),
          }))}
          onChange={(next) => {
            setLayerId(next);
            setField("");
          }}
        />
      </div>
      <div>
        <span className={labelClass}>Column</span>
        <JobSelect
          label="Column"
          value={fieldValue}
          emptyLabel={uniqueFields.loading ? "Loading…" : "Select column"}
          options={fieldOptions(ctx, layerValue, uniqueFields.fields)}
          disabled={!layerValue || uniqueFields.loading}
          onChange={(next) => {
            setField(next);
            setName((current) => current.trim() ? current : next);
          }}
        />
      </div>
      <fieldset>
        <legend className={labelClass}>Rows</legend>
        <label className="mt-1 flex cursor-pointer items-start gap-2 rounded px-1 py-1 hover:bg-zinc-50">
          <input
            type="radio"
            name="sheet-pull-mode"
            className="mt-0.5"
            checked={mode === "unique"}
            onChange={() => setMode("unique")}
          />
          <span className="text-[12px] leading-snug text-zinc-700">
            Unique names
            <span className="block text-[11px] text-zinc-500">
              One row per distinct value (cap {SHEET_UNIQUE_VALUES_CAP})
            </span>
          </span>
        </label>
        <label className="flex cursor-pointer items-start gap-2 rounded px-1 py-1 hover:bg-zinc-50">
          <input
            type="radio"
            name="sheet-pull-mode"
            className="mt-0.5"
            checked={mode === "all"}
            onChange={() => setMode("all")}
          />
          <span className="text-[12px] leading-snug text-zinc-700">
            Every feature
            <span className="block text-[11px] text-zinc-500">
              One row per polygon or point (cap {SHEET_PULL_ALL_CAP})
            </span>
          </span>
        </label>
      </fieldset>
      <label className="block">
        <span className={labelClass}>Type</span>
        <select
          value={type}
          onChange={(event) => setType(event.target.value as SheetFieldType)}
          className={inputClass}
        >
          <option value="string">Text</option>
          <option value="number">Number</option>
          <option value="boolean">Yes / No</option>
        </select>
      </label>
      <label className="block">
        <span className={labelClass}>New column name</span>
        <input
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="Utility"
          className={inputClass}
        />
      </label>
    </div>
  );
}

function MapFeaturesConfig({
  ctx,
  onDraft,
}: {
  ctx: SheetJobConfigContext;
  onDraft: (draft: SheetJobDraft) => void;
}) {
  const sourceIds = new Set(ctx.session.sources.map((source) => source.projectLayerId));
  const choices =
    ctx.session.sources.length === 0
      ? ctx.clippedLayers
      : ctx.clippedLayers.filter((layer) => !sourceIds.has(layer.id));
  const choiceCount = choices.length;
  const [layerId, setLayerId] = useState("");
  const layerValue = choices.some((layer) => layer.id === layerId)
    ? layerId
    : "";
  const sourceNote = ctx.session.sources
    .map((source) => source.title || source.key)
    .join(", ");
  const draft = useMemo<SheetJobDraft>(() => {
    if (!choiceCount) {
      return {
        ready: false,
        reason: "No layers available.",
        payload: null,
      };
    }
    if (!layerValue) {
      return {
        ready: false,
        reason: "Pick a layer to add as a source.",
        payload: null,
      };
    }
    return {
      ready: true,
      reason: "",
      payload: { jobId: "map-features", layerId: layerValue },
    };
  }, [choiceCount, layerValue]);
  usePublishDraft(draft, onDraft);

  return (
    <div className="flex flex-col gap-2" data-sheet-job-config="map-features">
      <p className="text-[12px] leading-snug text-zinc-600">
        Adds the layer as a source and seeds its columns on this sheet.
      </p>
      {sourceNote ? (
        <p className="text-[11px] text-zinc-500">On this sheet: {sourceNote}</p>
      ) : null}
      {choices.length ? (
        <div>
          <span className={labelClass}>Layer</span>
          <JobSelect
            label="Layer"
            value={layerValue}
            emptyLabel="Select layer"
            options={choices.map((layer) => ({
              id: layer.id,
              label: layerLabel(layer),
            }))}
            onChange={setLayerId}
          />
        </div>
      ) : null}
    </div>
  );
}

function MatchFieldsConfig({
  ctx,
  onDraft,
}: {
  ctx: SheetJobConfigContext;
  onDraft: (draft: SheetJobDraft) => void;
}) {
  const sourceA = ctx.session.sources[0];
  const sourceB = ctx.session.sources[1];
  const sourceAKey = sourceA?.key || "";
  const sourceBKey = sourceB?.key || "";
  const fieldsA = sourceAKey ? ctx.fieldsBySource[sourceAKey] || [] : [];
  const fieldsB = sourceBKey ? ctx.fieldsBySource[sourceBKey] || [] : [];
  const namesA = fieldsA.map((field) => field.name).join(",");
  const namesB = fieldsB.map((field) => field.name).join(",");
  const loadingA = Boolean(sourceAKey && ctx.loadingSources?.has(sourceAKey));
  const loadingB = Boolean(sourceBKey && ctx.loadingSources?.has(sourceBKey));
  const [fieldA, setFieldA] = useState("");
  const [fieldB, setFieldB] = useState("");
  const fieldAValue =
    fieldA && fieldsA.some((field) => field.name === fieldA) ? fieldA : "";
  const fieldBValue =
    fieldB && fieldsB.some((field) => field.name === fieldB) ? fieldB : "";
  const draft = useMemo<SheetJobDraft>(() => {
    if (!sourceAKey || !sourceBKey) {
      return {
        ready: false,
        reason: "Match fields needs two sources. Add them with Map features.",
        payload: null,
      };
    }
    if ((loadingA && !namesA) || (loadingB && !namesB)) {
      return { ready: false, reason: "Loading fields…", payload: null };
    }
    if (!namesA || !namesB) {
      return {
        ready: false,
        reason: "Those sources have no fields to match.",
        payload: null,
      };
    }
    if (!fieldAValue || !fieldBValue) {
      return {
        ready: false,
        reason: "Pick one field on each source.",
        payload: null,
      };
    }
    return {
      ready: true,
      reason: "",
      payload: {
        jobId: "match-fields",
        sourceAKey,
        fieldA: fieldAValue,
        sourceBKey,
        fieldB: fieldBValue,
      },
    };
  }, [
    sourceAKey,
    sourceBKey,
    namesA,
    namesB,
    loadingA,
    loadingB,
    fieldAValue,
    fieldBValue,
  ]);
  usePublishDraft(draft, onDraft);

  if (!sourceA || !sourceB) {
    return (
      <p className="text-[12px] leading-snug text-zinc-600">{draft.reason}</p>
    );
  }

  return (
    <div className="flex flex-col gap-2" data-sheet-job-config="match-fields">
      <p className="text-[12px] leading-snug text-zinc-600">
        Joins the first two sources on the fields you pick.
      </p>
      <div>
        <span className={labelClass}>
          {sourceA.key} · {sourceA.title || "Source A"}
        </span>
        <JobSelect
          label="Source A field"
          value={fieldAValue}
          emptyLabel={loadingA ? "Loading…" : "Select Field"}
          options={fieldsA.map((field) => ({
            id: field.name,
            label: field.alias || field.name,
          }))}
          disabled={loadingA && !fieldsA.length}
          onChange={setFieldA}
        />
      </div>
      <div>
        <span className={labelClass}>
          {sourceB.key} · {sourceB.title || "Source B"}
        </span>
        <JobSelect
          label="Source B field"
          value={fieldBValue}
          emptyLabel={loadingB ? "Loading…" : "Select Field"}
          options={fieldsB.map((field) => ({
            id: field.name,
            label: field.alias || field.name,
          }))}
          disabled={loadingB && !fieldsB.length}
          onChange={setFieldB}
        />
      </div>
    </div>
  );
}

function FromTableConfig({
  ctx,
  onDraft,
}: {
  ctx: SheetJobConfigContext;
  onDraft: (draft: SheetJobDraft) => void;
}) {
  const columns = sheetColumns(ctx.session);
  const defaultKey =
    ctx.session.primaryFieldId &&
    columns.some((field) => field.id === ctx.session.primaryFieldId)
      ? ctx.session.primaryFieldId
      : columns[0]?.id || "";
  const [keyOverride, setKeyOverride] = useState<string | null>(null);
  const rowKey = keyOverride ?? defaultKey;
  const rowKeyValue = columns.some((field) => field.id === rowKey)
    ? rowKey
    : "";
  const [name, setName] = useState("");
  const [type, setType] = useState<SheetFieldType>("number");
  const [layerId, setLayerId] = useState(() => {
    const sourceIds = new Set(
      ctx.session.sources.map((source) => source.projectLayerId),
    );
    return (
      ctx.clippedLayers.find((layer) => !sourceIds.has(layer.id))?.id ||
      ctx.clippedLayers[0]?.id ||
      ""
    );
  });
  const [keyField, setKeyField] = useState("");
  const [valueField, setValueField] = useState("");
  const [sourceUrl, setSourceUrl] = useState("");
  const [reading, setReading] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);
  const [upload, setUpload] = useState<{
    filename: string;
    columns: string[];
    rows: Record<string, string>[];
  } | null>(null);
  const layerValue =
    !upload && ctx.clippedLayers.some((layer) => layer.id === layerId)
      ? layerId
      : "";
  const tableFields = useClippedLayerFields(
    upload ? undefined : ctx.projectId,
    upload ? "" : layerValue,
  );
  const lookupFields = upload?.columns.length
    ? upload.columns
    : tableFields.fields;
  const lookupKey = lookupFields.join("|");
  const keyValue = lookupFields.includes(keyField) ? keyField : "";
  const valueValue = lookupFields.includes(valueField) ? valueField : "";
  const uploadKey = upload
    ? `${upload.filename}:${upload.columns.length}:${upload.rows.length}`
    : "";
  const draft = useMemo<SheetJobDraft>(() => {
    if (reading) {
      return { ready: false, reason: "Reading the file…", payload: null };
    }
    if (fileError) {
      return { ready: false, reason: fileError, payload: null };
    }
    if (!rowKeyValue) {
      return {
        ready: false,
        reason: "Pick the column on this sheet to match.",
        payload: null,
      };
    }
    const hasSource = Boolean(upload) || Boolean(layerValue);
    if (!hasSource) {
      return {
        ready: false,
        reason: "Upload a file or pick a dataset.",
        payload: null,
      };
    }
    if (tableFields.loading && !upload) {
      return { ready: false, reason: "Loading fields…", payload: null };
    }
    if (!keyValue || !valueValue) {
      return {
        ready: false,
        reason: "Pick the match key and the field to copy.",
        payload: null,
      };
    }
    return {
      ready: true,
      reason: "",
      payload: {
        jobId: "from-table",
        name,
        type,
        rowKeyFieldId: rowKeyValue,
        layerId: upload ? "" : layerValue,
        keyField: keyValue,
        valueField: valueValue,
        sourceUrl,
        upload,
      },
    };
  }, [
    reading,
    fileError,
    rowKeyValue,
    upload,
    layerValue,
    tableFields.loading,
    keyValue,
    valueValue,
    name,
    type,
    sourceUrl,
    lookupKey,
    uploadKey,
  ]);
  usePublishDraft(draft, onDraft);

  async function onFile(file: File) {
    setReading(true);
    setFileError(null);
    try {
      const lower = file.name.toLowerCase();
      const text =
        lower.endsWith(".xlsx") || lower.endsWith(".xls")
          ? await excelFileToCsvText(file)
          : await file.text();
      const parsed = parseCsvText(text);
      if (!parsed.columns.length || !parsed.rows.length) {
        setFileError("That file has no rows");
        setUpload(null);
        return;
      }
      const used = new Set<string>();
      const nextColumns = parsed.columns.map((column) =>
        sanitizeSheetLookupFieldName(column, used),
      );
      const rows = parsed.rows.slice(0, SHEET_TABLE_UPLOAD_ROW_CAP).map((row) => {
        const next: Record<string, string> = {};
        parsed.columns.forEach((orig, index) => {
          const key = nextColumns[index] || orig;
          next[key] = String(row[orig] ?? "");
        });
        return next;
      });
      const guess = guessSheetLookupColumns(nextColumns);
      setUpload({ filename: file.name, columns: nextColumns, rows });
      setLayerId("");
      setKeyField(guess.key);
      setValueField(guess.value);
      setName((current) =>
        current.trim() || !guess.value ? current : guess.value,
      );
    } catch (err) {
      setUpload(null);
      setFileError(err instanceof Error ? err.message : "Could not read that file");
    } finally {
      setReading(false);
    }
  }

  return (
    <div className="flex flex-col gap-2" data-sheet-job-config="from-table">
      <label className="block">
        <span className={labelClass}>Column name</span>
        <input
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="Average price"
          className={inputClass}
        />
      </label>
      <label className="block">
        <span className={labelClass}>Type</span>
        <select
          value={type}
          onChange={(event) => setType(event.target.value as SheetFieldType)}
          className={inputClass}
        >
          <option value="number">Number</option>
          <option value="string">Text</option>
          <option value="boolean">Yes / No</option>
        </select>
      </label>
      <div>
        <span className={labelClass}>This sheet key</span>
        <JobSelect
          label="This sheet key"
          value={rowKeyValue}
          emptyLabel="Select column"
          options={columns.map((field) => ({
            id: field.id,
            label: fieldOptionLabel(ctx.session, field),
          }))}
          onChange={setKeyOverride}
        />
      </div>
      <label className="flex cursor-pointer items-center gap-1.5 rounded border border-dashed border-zinc-300 bg-zinc-50 px-2 py-1.5 text-[11px] font-semibold text-zinc-700 hover:bg-zinc-100">
        <Upload className="size-3.5 shrink-0" strokeWidth={1.75} />
        {reading ? "Reading…" : upload ? upload.filename : "Upload CSV / Excel"}
        <input
          type="file"
          accept=".csv,.tsv,.xlsx,.xls,text/csv"
          className="sr-only"
          disabled={reading}
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) void onFile(file);
          }}
        />
      </label>
      {ctx.clippedLayers.length ? (
        <div>
          <span className={labelClass}>Or existing table</span>
          <JobSelect
            label="Existing table"
            value={layerValue}
            emptyLabel="Select dataset"
            options={ctx.clippedLayers.map((layer) => ({
              id: layer.id,
              label: layerLabel(layer),
            }))}
            onChange={(next) => {
              setUpload(null);
              setFileError(null);
              setLayerId(next);
              setKeyField("");
              setValueField("");
            }}
          />
        </div>
      ) : null}
      <div>
        <span className={labelClass}>Match key in file</span>
        <JobSelect
          label="Match key in file"
          value={keyValue}
          emptyLabel={
            tableFields.loading && !upload ? "Loading…" : "Select Field"
          }
          options={lookupFields.map((item) => ({ id: item, label: item }))}
          disabled={!lookupFields.length}
          onChange={setKeyField}
        />
      </div>
      <div>
        <span className={labelClass}>Field to copy</span>
        <JobSelect
          label="Field to copy"
          value={valueValue}
          emptyLabel={
            tableFields.loading && !upload ? "Loading…" : "Select Field"
          }
          options={lookupFields.map((item) => ({ id: item, label: item }))}
          disabled={!lookupFields.length}
          onChange={setValueField}
        />
      </div>
      <label className="block">
        <span className={labelClass}>Source URL</span>
        <input
          value={sourceUrl}
          onChange={(event) => setSourceUrl(event.target.value)}
          placeholder="https://www.eia.gov/… (optional)"
          className={inputClass}
        />
      </label>
    </div>
  );
}

export function SheetJobConfig({
  jobId,
  ctx,
  onDraft,
}: {
  jobId: string;
  ctx: SheetJobConfigContext;
  onDraft: (draft: SheetJobDraft) => void;
}) {
  if (jobId === "find-coordinates") {
    return <FindCoordinatesConfig ctx={ctx} onDraft={onDraft} />;
  }
  if (jobId === "within-polygon") {
    return <WithinPolygonConfig ctx={ctx} onDraft={onDraft} />;
  }
  if (jobId === "within-city") {
    return <WithinCityConfig ctx={ctx} onDraft={onDraft} />;
  }
  if (jobId === "pull") {
    return <PullConfig ctx={ctx} onDraft={onDraft} />;
  }
  if (jobId === "map-features") {
    return <MapFeaturesConfig ctx={ctx} onDraft={onDraft} />;
  }
  if (jobId === "from-table") {
    return <FromTableConfig ctx={ctx} onDraft={onDraft} />;
  }
  if (jobId === "match-fields") {
    return <MatchFieldsConfig ctx={ctx} onDraft={onDraft} />;
  }
  return null;
}
