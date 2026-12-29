"use client";

import * as React from "react";
import {
  ArrowLeftRight,
  ChevronDown,
  ChevronRight,
  GripVertical,
  Palette,
  Pencil,
  Trash2,
  Upload,
  X,
} from "lucide-react";

import {
  addSheetFindMetricPair,
  SHEET_FIND_DEFAULT_MISS_LABEL,
  addSheetLookupField,
  addSheetOutputField,
  addSheetSpatialWithinField,
  guessSheetLookupColumns,
  sanitizeSheetLookupFieldName,
  SHEET_SOURCE_HUES,
  SHEET_PULL_ALL_CAP,
  SHEET_UNIQUE_VALUES_CAP,
  sheetDefaultSourceKey,
  sheetIsCoordinateField,
  sheetIsCoordinateSourceField,
  sheetMatchPairIndexForSourceField,
  sheetMatchPairStyle,
  sheetSourceColor,
  coerceSheetFillValue,
  sheetOutputFieldColumnLetter,
  sheetColumnRef,
  isSheetFindMetricField,
  isSheetFindMetricSourceField,
  isSheetLookupField,
  isCrossSheetLookupField,
  isSheetSpatialWithinField,
  isSheetUniqueValuesField,
  orderSheetSourceFieldsForMatch,
  orderedSheetOutputFields,
  removeSheetOutputField,
  removeSheetSource,
  reorderSheetOutputField,
  seedSheetPulledValues,
  setSheetDefaultSource,
  setSheetFieldByMatchStatus,
  setSheetPrimaryField,
  setSheetSourceHue,
  setSheetSpatialWithinPolicy,
  type SheetFieldType,
  type SheetMatchStatusFill,
  type SheetOutputField,
  type SheetPolygonMissMode,
  type SheetPolygonOverlapMode,
  type SheetPullMode,
  type SheetSession,
  type SheetSource,
  type SheetSourceFieldMeta,
  type SheetSourceHue,
  updateSheetOutputField,
} from "@/lib/sheet-document";
import {
  pullSheetLayerColumn,
  sheetLocateFieldRejectReason,
  SHEET_FIND_TEST_ROWS,
  type SheetPreviewRow,
} from "@/lib/sheet-materialize";
import type { ProjectLayer } from "@/lib/projects";
import { excelFileToCsvText, parseCsvText } from "@/lib/project-uploads";
import { isPolygonLayerKind } from "@/lib/symbology-schema";
import { SheetMiniSheet } from "./SheetMiniSheet";

const TYPE_ICON: Record<SheetFieldType, string> = {
  string: "Aa",
  number: "#",
  boolean: "01",
  enum: "≡",
  geometry: "◇",
};

type FindMetricRule = Extract<
  NonNullable<SheetOutputField["valueRule"]>,
  { kind: "find_metric" }
>;

function mergeFindMetricRule(
  rule: SheetOutputField["valueRule"],
  patch: Partial<Omit<FindMetricRule, "kind">>,
): FindMetricRule {
  if (rule?.kind === "find_metric") {
    return { ...rule, ...patch, kind: "find_metric" };
  }
  return { kind: "find_metric", question: "", ...patch };
}

export type SourceFieldsMap = Record<string, SheetSourceFieldMeta[]>;

export type MatchFieldPick = { sourceKey: string; field: string };

type Props = {
  session: SheetSession;
  onChange: (next: SheetSession) => void;
  fieldsBySource: SourceFieldsMap;
  loadingSources?: Set<string>;
  selectedOutputIds: string[];
  onSelectOutput: (
    id: string,
    e?: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean },
  ) => void;
  previewRows?: SheetPreviewRow[];
  /** Selected source field name per source key (for Match Fields). */
  matchPicks?: Record<string, string>;
  onMatchPick?: (sourceKey: string, field: string) => void;
  /** After Fill Apply: switch to Spreadsheet and highlight the column. */
  onAfterFillApply?: (fieldId: string, mode?: "test" | "all") => void;
  clippedLayers?: ProjectLayer[];
  projectId?: string;
  /** Persist an uploaded CSV/Excel as a project table (no map card). */
  onImportLookupTable?: (payload: {
    title: string;
    featureCollection: {
      type: "FeatureCollection";
      features: {
        type: "Feature";
        geometry: null;
        properties: Record<string, string>;
      }[];
    };
    lineage: Record<string, unknown>;
  }) => Promise<{ layerId: string } | null>;
  onLocateFromNameField?: (fieldId: string) => void;
  onAddSourceLayer?: (layerId: string) => void;
  onMatchFields?: () => void;
  canConfirmMatch?: boolean;
  /** Page = two-pane control (legacy). Pane = recipe inspector only (pop-out). */
  layout?: "page" | "pane";
  onClose?: () => void;
  /** Which recipe form to show when opening from the Column menu. */
  initialRecipeTab?: RecipeTab;
};

export type RecipeTab =
  | "empty"
  | "pull"
  | "map"
  | "match"
  | "polygon"
  | "table"
  | "find"
  | "xy";

function recipeTabForField(
  session: SheetSession,
  field: SheetOutputField | undefined,
): RecipeTab {
  if (!field) return "empty";
  if (isSheetFindMetricField(field) || isSheetFindMetricSourceField(field))
    return "empty";
  if (isSheetLookupField(field) || isCrossSheetLookupField(field)) return "table";
  if (isSheetSpatialWithinField(field)) return "polygon";
  if (sheetIsCoordinateField(field, session)) return "xy";
  if (isSheetUniqueValuesField(session, field)) return "pull";
  if (
    field.sources.length >= 2 ||
    field.valueRule?.kind === "coalesce" ||
    field.valueRule?.kind === "by_match_status" ||
    field.valueRule?.kind === "ai_fuse_string"
  ) {
    return "match";
  }
  if (field.sources.length >= 1) return "map";
  return "empty";
}

function sheetFindLookupColumnId(
  field: SheetOutputField | undefined,
): string {
  if (
    !field ||
    isSheetFindMetricField(field) ||
    isSheetFindMetricSourceField(field)
  ) {
    return "";
  }
  return field.id;
}

function inspectSheetFindMetricField(
  session: SheetSession,
  selected: SheetOutputField | undefined,
): SheetOutputField | undefined {
  if (!selected) return undefined;
  if (isSheetFindMetricField(selected)) return selected;
  if (
    isSheetFindMetricSourceField(selected) &&
    selected.valueRule?.kind === "find_metric_source"
  ) {
    const answerFieldId = selected.valueRule.answerFieldId;
    return session.outputFields.find((f) => f.id === answerFieldId);
  }
  return undefined;
}

type FindAnswerKind = "string" | "number" | "true_false" | "yes_no";

const FIND_ANSWER_KIND_OPTIONS: { id: FindAnswerKind; label: string }[] = [
  { id: "string", label: "Text" },
  { id: "number", label: "Number" },
  { id: "true_false", label: "True / False" },
  { id: "yes_no", label: "Yes / No" },
];

function findAnswerKindFromField(field: SheetOutputField): FindAnswerKind {
  if (field.type === "number") return "number";
  if (field.type === "boolean") {
    return field.valueRule?.kind === "find_metric" &&
      field.valueRule.booleanFormat === "yes_no"
      ? "yes_no"
      : "true_false";
  }
  return "string";
}

function FindAnswerKindPicker({
  value,
  onChange,
}: {
  value: FindAnswerKind;
  onChange: (next: FindAnswerKind) => void;
}) {
  return (
    <div className="mt-0.5 flex flex-wrap gap-0.5">
      {FIND_ANSWER_KIND_OPTIONS.map((opt) => {
        const active = value === opt.id;
        return (
          <button
            key={opt.id}
            type="button"
            onClick={() => onChange(opt.id)}
            className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
              active
                ? "bg-zinc-900 text-white"
                : "bg-zinc-100 text-zinc-600 hover:bg-zinc-200"
            }`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

function FindRunButtons({
  disabled,
  onTest,
  onRun,
}: {
  disabled?: boolean;
  onTest: () => void;
  onRun: () => void;
}) {
  return (
    <div className="mt-3 flex justify-end gap-1.5">
      <button
        type="button"
        disabled={disabled}
        className="rounded border border-zinc-200 bg-white px-2.5 py-1 text-[12px] font-semibold text-zinc-700 disabled:opacity-40"
        onClick={onTest}
      >
        Test {SHEET_FIND_TEST_ROWS}
      </button>
      <button
        type="button"
        disabled={disabled}
        className="rounded bg-[var(--accent)] px-2.5 py-1 text-[12px] font-semibold text-white disabled:opacity-40"
        onClick={onRun}
      >
        Run
      </button>
    </div>
  );
}

type DragPayload = {
  sourceKey: string;
  field: string;
  alias?: string;
  description?: string;
  type?: SheetFieldType;
};

function parseDrag(e: React.DragEvent): DragPayload | null {
  try {
    const raw =
      e.dataTransfer.getData("application/x-sheets-field") ||
      e.dataTransfer.getData("text/plain");
    if (!raw) return null;
    const o = JSON.parse(raw) as DragPayload;
    if (!o?.sourceKey || !o?.field) return null;
    return o;
  } catch {
    return null;
  }
}

function TypeBadge({ type }: { type: SheetFieldType }) {
  return (
    <span
      title={type}
      className="inline-flex size-5 shrink-0 items-center justify-center rounded bg-zinc-100 text-[10px] font-bold tracking-tight text-zinc-500"
    >
      {TYPE_ICON[type] || "?"}
    </span>
  );
}

function looksBinaryFillValue(raw: string, fieldType: SheetFieldType): boolean {
  if (fieldType === "boolean") return true;
  const lower = raw.trim().toLowerCase();
  return (
    lower === "true" ||
    lower === "false" ||
    lower === "yes" ||
    lower === "no"
  );
}

/** Prefer Title Case True/False for binary fill values. */
function titleCaseTrueFalse(raw: string): "True" | "False" | null {
  const lower = raw.trim().toLowerCase();
  if (lower === "true" || lower === "yes" || lower === "1") return "True";
  if (lower === "false" || lower === "no" || lower === "0") return "False";
  return null;
}

function binaryComplementValue(
  value: string | number | boolean,
  rawDraft: string,
): string | number | boolean {
  if (typeof value === "boolean") return value ? "False" : "True";
  const tf = titleCaseTrueFalse(String(value)) || titleCaseTrueFalse(rawDraft);
  if (tf === "True") return "False";
  if (tf === "False") return "True";
  const t = rawDraft.trim();
  const lower = t.toLowerCase();
  if (lower === "yes") return t[0] === "Y" ? "No" : "no";
  if (lower === "no") return t[0] === "N" ? "Yes" : "yes";
  return "False";
}

const hideScroll =
  "[scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden";

function FieldBlock({
  alias,
  name,
  description,
  type,
  editable,
  selected,
  role,
  coverage,
  matchBarColor,
  onSelect,
  onEditSave,
  onRemove,
  draggable,
  onDragStart,
  dropTarget,
  onDropPayload,
  reorderId,
  onReorder,
  valueRule,
  sourceCount = 0,
  isOutputField = false,
  fillByOrigin,
  onFillByOriginChange,
  fillFromFieldOptions,
  onFillFromField,
  onAfterFillApply,
  onFindQuestionChange,
  uniqueValues,
  onSpatialWithinPolicyChange,
  startExpanded = false,
}: {
  alias: string;
  name: string;
  description?: string;
  type: SheetFieldType;
  editable?: boolean;
  selected?: boolean;
  role?: "primary" | "geometry" | null;
  coverage?: { filled: number; total: number } | null;
  /** Thin left bar color (match trio or lat/lon per-source). */
  matchBarColor?: string | null;
  onSelect?: (e: {
    shiftKey: boolean;
    ctrlKey: boolean;
    metaKey: boolean;
  }) => void;
  onEditSave?: (next: {
    name: string;
    alias: string;
    description: string;
  }) => void;
  onRemove?: () => void;
  /** Drag source field onto New Dataset (copy/map). */
  draggable?: boolean;
  onDragStart?: (e: React.DragEvent) => void;
  dropTarget?: boolean;
  onDropPayload?: (p: DragPayload) => void;
  /** When set, grip reorders within New Dataset. */
  reorderId?: string;
  onReorder?: (fromId: string, toId: string) => void;
  valueRule?: SheetOutputField["valueRule"];
  /** Mapped source count — 0 means a custom / fill-only column. */
  sourceCount?: number;
  /** When true, may show the emerald Custom tag (New Dataset only). */
  isOutputField?: boolean;
  /** Match-linked fill: labels for Match / Only A / Only B. */
  fillByOrigin?: {
    matchedLabel: string;
    onlyALabel: string;
    onlyBLabel: string;
  } | null;
  onFillByOriginChange?: (
    next: {
      when: SheetMatchStatusFill[];
      value: string | number | boolean;
      otherwise: string | number | boolean | null;
    } | null,
  ) => void;
  /** Source fields available for “From field” fill. */
  fillFromFieldOptions?: {
    sources: { key: string; title: string }[];
    fieldsBySource: SourceFieldsMap;
  } | null;
  onFillFromField?: (sourceKey: string, field: string) => void;
  /** After Apply: parent can switch to Spreadsheet + highlight. */
  onAfterFillApply?: () => void;
  onFindQuestionChange?: (question: string) => void;
  uniqueValues?: boolean;
  onSpatialWithinPolicyChange?: (patch: {
    overlapMode?: SheetPolygonOverlapMode;
    missMode?: SheetPolygonMissMode;
  }) => void;
  startExpanded?: boolean;
}) {
  const [expanded, setExpanded] = React.useState(startExpanded);
  const [editing, setEditing] = React.useState(false);
  /** Single label writes to both alias and name. */
  const [draftLabel, setDraftLabel] = React.useState(alias.trim() || name);
  const [draftDesc, setDraftDesc] = React.useState(description || "");
  const labelInputRef = React.useRef<HTMLInputElement | null>(null);
  const byOrigin =
    valueRule?.kind === "by_match_status" ? valueRule : null;
  const findMetric =
    valueRule?.kind === "find_metric" ? valueRule : null;
  const spatialWithin =
    valueRule?.kind === "spatial_within" ? valueRule : null;
  const lookup = valueRule?.kind === "lookup" ? valueRule : null;
  /** Custom badge only on New Dataset output fields — never on source columns. */
  const showFindTag = Boolean(isOutputField) && Boolean(findMetric);
  const showPolygonTag = Boolean(isOutputField) && Boolean(spatialWithin);
  const showTableTag = Boolean(isOutputField) && Boolean(lookup);
  const showUniqueTag = Boolean(isOutputField) && Boolean(uniqueValues);
  const showCustomTag =
    Boolean(isOutputField) &&
    !findMetric &&
    !spatialWithin &&
    !lookup &&
    !uniqueValues &&
    (Boolean(byOrigin) ||
      valueRule?.kind === "constant" ||
      valueRule?.kind === "manual" ||
      sourceCount === 0);
  const [fillMode, setFillMode] = React.useState<"by_origin" | "from_field">(
    byOrigin || fillByOrigin ? "by_origin" : "from_field",
  );
  const [draftWhen, setDraftWhen] = React.useState<SheetMatchStatusFill[]>(
    byOrigin?.when?.length ? [...byOrigin.when] : ["matched", "only_a"],
  );
  const [draftValue, setDraftValue] = React.useState(() => {
    if (byOrigin != null) {
      const tf = titleCaseTrueFalse(String(byOrigin.value));
      return tf || String(byOrigin.value);
    }
    return "True";
  });
  const [draftOtherwise, setDraftOtherwise] = React.useState(
    byOrigin?.otherwise != null && byOrigin.otherwise !== ""
      ? titleCaseTrueFalse(String(byOrigin.otherwise)) ||
          String(byOrigin.otherwise)
      : "",
  );
  const [fromSourceKey, setFromSourceKey] = React.useState(
    fillFromFieldOptions?.sources[0]?.key || "A",
  );
  const [fromFieldName, setFromFieldName] = React.useState("");

  React.useEffect(() => {
    const t = window.setTimeout(() => {
      if (valueRule?.kind === "by_match_status") {
        setFillMode("by_origin");
        setDraftWhen([...valueRule.when]);
        const v = titleCaseTrueFalse(String(valueRule.value));
        setDraftValue(v || String(valueRule.value));
        setDraftOtherwise(
          valueRule.otherwise != null && valueRule.otherwise !== ""
            ? titleCaseTrueFalse(String(valueRule.otherwise)) ||
                String(valueRule.otherwise)
            : "",
        );
      }
    }, 0);
    return () => window.clearTimeout(t);
  }, [valueRule]);

  const showGrip = Boolean(
    (draggable && onDragStart) || (reorderId && onReorder),
  );
  const showFill = Boolean(
    editable &&
      !findMetric &&
      ((fillByOrigin && onFillByOriginChange) ||
        (fillFromFieldOptions && onFillFromField)),
  );

  function toggleWhen(status: SheetMatchStatusFill) {
    setDraftWhen((prev) =>
      prev.includes(status)
        ? prev.filter((x) => x !== status)
        : [...prev, status],
    );
  }

  const binaryFill = looksBinaryFillValue(draftValue, type);
  const otherOriginsLabel = binaryFill
    ? String(
        binaryComplementValue(
          titleCaseTrueFalse(draftValue) || draftValue,
          draftValue || "True",
        ),
      )
    : null;

  const fromFields =
    fillFromFieldOptions?.fieldsBySource[fromSourceKey] || [];

  function applyFillByOrigin() {
    if (!onFillByOriginChange) return;
    if (draftWhen.length === 0) return;
    if (binaryFill) {
      const value = titleCaseTrueFalse(draftValue) || "True";
      onFillByOriginChange({
        when: draftWhen,
        value,
        otherwise: value === "True" ? "False" : "True",
      });
    } else {
      const otherwiseRaw = draftOtherwise.trim();
      onFillByOriginChange({
        when: draftWhen,
        value: coerceSheetFillValue(draftValue, type),
        otherwise:
          otherwiseRaw === ""
            ? null
            : coerceSheetFillValue(otherwiseRaw, type),
      });
    }
    onAfterFillApply?.();
  }

  function applyFillFromField() {
    if (!onFillFromField || !fromFieldName) return;
    onFillFromField(fromSourceKey, fromFieldName);
    onAfterFillApply?.();
  }

  const displayAlias = alias.trim() || name.trim() || "Untitled field";
  const displayDesc = (description || "").trim();

  let roleClass = "border-zinc-200 bg-white";
  if (selected) {
    roleClass = "border-[var(--accent)] bg-white ring-1 ring-[var(--accent)]";
  }

  function beginEdit(e: React.MouseEvent) {
    e.stopPropagation();
    setDraftLabel(alias.trim() || name);
    setDraftDesc(description || "");
    setEditing(true);
    setExpanded(true);
    window.setTimeout(() => {
      labelInputRef.current?.focus();
      labelInputRef.current?.select();
    }, 0);
  }

  function commitEdit() {
    if (!onEditSave) return;
    const label = draftLabel.trim() || name;
    onEditSave({
      name: label,
      alias: label,
      description: draftDesc,
    });
    setEditing(false);
  }

  function handleDragOver(e: React.DragEvent) {
    if (!dropTarget && !onReorder) return;
    e.preventDefault();
    const types = Array.from(e.dataTransfer.types);
    if (types.includes("application/x-sheets-reorder")) {
      e.dataTransfer.dropEffect = "move";
    } else {
      e.dataTransfer.dropEffect = "copy";
    }
  }

  function handleDrop(e: React.DragEvent) {
    e.preventDefault();
    e.stopPropagation();
    const fromReorder = e.dataTransfer.getData(
      "application/x-sheets-reorder",
    );
    if (fromReorder && reorderId && onReorder) {
      onReorder(fromReorder, reorderId);
      return;
    }
    if (dropTarget) {
      const p = parseDrag(e);
      if (p) onDropPayload?.(p);
    }
  }

  return (
    <div
      role={onSelect && !editing ? "button" : undefined}
      tabIndex={onSelect && !editing ? 0 : undefined}
      onClick={(e) => {
        if (editing) return;
        onSelect?.({
          shiftKey: e.shiftKey,
          ctrlKey: e.ctrlKey,
          metaKey: e.metaKey,
        });
      }}
      onKeyDown={(e) => {
        if (editing) {
          if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            setEditing(false);
          }
          return;
        }
        if (!onSelect) return;
        const tag = (e.target as HTMLElement).tagName;
        if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onSelect({
            shiftKey: e.shiftKey,
            ctrlKey: e.ctrlKey,
            metaKey: e.metaKey,
          });
        }
      }}
      onDragOver={
        dropTarget || onReorder ? handleDragOver : undefined
      }
      onDrop={dropTarget || onReorder ? handleDrop : undefined}
      className={`relative shrink-0 overflow-hidden rounded-md border px-1.5 py-0.5 text-left transition-colors ${
        onSelect && !editing ? "cursor-pointer" : ""
      } ${roleClass}`}
    >
      {matchBarColor ? (
        <span
          className="absolute inset-y-0 left-0 w-0.5"
          style={{ backgroundColor: matchBarColor }}
          aria-hidden
        />
      ) : null}
      <div className={`flex items-center gap-1 ${matchBarColor ? "pl-1" : ""}`}>
        {showGrip ? (
          <span
            draggable
            title={
              reorderId
                ? "Drag to reorder"
                : "Drag to New Dataset"
            }
            onClick={(e) => e.stopPropagation()}
            onDragStart={(e) => {
              e.stopPropagation();
              if (reorderId && onReorder) {
                e.dataTransfer.setData(
                  "application/x-sheets-reorder",
                  reorderId,
                );
                e.dataTransfer.effectAllowed = "move";
                return;
              }
              onDragStart?.(e);
            }}
            className="inline-flex shrink-0 cursor-grab active:cursor-grabbing"
          >
            <GripVertical
              className="size-3 text-zinc-300"
              strokeWidth={1.75}
            />
          </span>
        ) : null}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            if (editing) return;
            setExpanded((v) => !v);
          }}
          className="inline-flex size-5 shrink-0 items-center justify-center rounded text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
          title={expanded ? "Collapse" : "Expand"}
        >
          {expanded || editing ? (
            <ChevronDown className="size-3" strokeWidth={1.75} />
          ) : (
            <ChevronRight className="size-3" strokeWidth={1.75} />
          )}
        </button>
        <TypeBadge type={type} />
        {editing && onEditSave ? (
          <input
            ref={labelInputRef}
            value={draftLabel}
            onChange={(e) => setDraftLabel(e.target.value)}
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === "Enter") {
                e.preventDefault();
                commitEdit();
              }
            }}
            placeholder="Field name"
            className="min-w-0 flex-1 rounded border border-zinc-200 bg-white px-1.5 py-0.5 text-[13px] font-medium text-zinc-800 outline-none focus:border-[var(--accent)]"
          />
        ) : (
          <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-zinc-800">
            {displayAlias}
          </span>
        )}
        {role === "primary" ? (
          <span className="shrink-0 rounded bg-red-100 px-1 py-px text-[8px] font-bold tracking-wide text-red-700">
            Primary
          </span>
        ) : null}
        {role === "geometry" ? (
          <span className="shrink-0 rounded bg-emerald-100 px-1 py-px text-[8px] font-bold tracking-wide text-emerald-800">
            Geom
          </span>
        ) : null}
        {showFindTag ? (
          <span
            className="shrink-0 rounded bg-sky-100 px-1 py-px text-[8px] font-bold tracking-wide text-sky-800 normal-case"
            title="Find Metric"
          >
            Find
          </span>
        ) : null}
        {showPolygonTag ? (
          <span
            className="shrink-0 rounded bg-amber-100 px-1 py-px text-[8px] font-bold tracking-wide text-amber-800 normal-case"
            title="From Polygon"
          >
            Polygon
          </span>
        ) : null}
        {showTableTag ? (
          <span
            className="shrink-0 rounded bg-violet-100 px-1 py-px text-[8px] font-bold tracking-wide text-violet-800 normal-case"
            title="From Table"
          >
            Table
          </span>
        ) : null}
        {showUniqueTag ? (
          <span
            className="shrink-0 rounded bg-teal-100 px-1 py-px text-[8px] font-bold tracking-wide text-teal-800 normal-case"
            title="Pull From Dataset"
          >
            Unique
          </span>
        ) : null}
        {showCustomTag ? (
          <span
            className="shrink-0 rounded bg-emerald-100 px-1 py-px text-[8px] font-bold tracking-wide text-emerald-800 normal-case"
            title="Custom Column"
          >
            Custom
          </span>
        ) : null}
        {editable && !editing ? (
          <button
            type="button"
            title="Rename"
            onClick={beginEdit}
            className="inline-flex size-5 shrink-0 items-center justify-center rounded text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
          >
            <Pencil className="size-3" strokeWidth={1.75} />
          </button>
        ) : null}
        {onRemove && !editing ? (
          <button
            type="button"
            title="Remove"
            onClick={(e) => {
              e.stopPropagation();
              onRemove();
            }}
            className="inline-flex size-5 shrink-0 items-center justify-center rounded text-zinc-400 hover:bg-red-50 hover:text-red-600"
          >
            <Trash2 className="size-3" strokeWidth={1.75} />
          </button>
        ) : null}
      </div>

      {expanded || editing ? (
        <div
          className={`mt-1 space-y-1.5 border-t border-zinc-100 pt-1.5 ${
            matchBarColor ? "pl-1" : ""
          }`}
          onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => e.stopPropagation()}
        >
          {editing && onEditSave ? (
            <>
              <textarea
                value={draftDesc}
                onChange={(e) => setDraftDesc(e.target.value)}
                placeholder="Description"
                rows={2}
                className="w-full resize-y rounded border border-zinc-200 bg-white px-1.5 py-1 text-[10px] leading-snug text-zinc-700 outline-none focus:border-[var(--accent)]"
              />
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={commitEdit}
                  className="rounded bg-[var(--accent)] px-2.5 py-0.5 text-[9px] font-semibold text-white hover:opacity-90"
                >
                  Save
                </button>
              </div>
            </>
          ) : (
            <>
              <p className="text-[10px] leading-snug text-zinc-500">
                {displayDesc || (
                  <span className="italic text-zinc-400">No description</span>
                )}
              </p>
              {findMetric ? (
                <label className="block space-y-0.5">
                  <span className="text-[9px] font-semibold tracking-wide text-sky-800 uppercase">
                    Find question
                  </span>
                  <textarea
                    value={findMetric.question}
                    readOnly={!onFindQuestionChange}
                    onChange={(e) => onFindQuestionChange?.(e.target.value)}
                    rows={2}
                    className="w-full resize-y rounded border border-zinc-200 bg-white px-1.5 py-1 text-[10px] leading-snug text-zinc-700 outline-none focus:border-[var(--accent)]"
                  />
                </label>
              ) : null}
              {spatialWithin ? (
                <div className="space-y-1.5">
                  <p className="text-[10px] leading-snug text-amber-800">
                    From polygon field{" "}
                    <span className="font-semibold">{spatialWithin.nameField}</span>
                    . Overlaps write both names (comma). Outside writes Not
                    Applicable.
                  </p>
                  {onSpatialWithinPolicyChange ? (
                    <PolygonFillPolicyFields
                      overlapMode={spatialWithin.overlapMode || "join"}
                      missMode={spatialWithin.missMode || "label"}
                      onChange={onSpatialWithinPolicyChange}
                    />
                  ) : null}
                </div>
              ) : null}
              {lookup ? (
                <p className="text-[10px] leading-snug text-violet-800">
                  From table field{" "}
                  <span className="font-semibold">{lookup.lookupValueField}</span>
                  {" "}via{" "}
                  <span className="font-semibold">{lookup.lookupKeyField}</span>
                  {lookup.sourceTitle ? (
                    <>
                      {" "}({lookup.sourceTitle})
                    </>
                  ) : null}
                  . Fills on Spreadsheet.
                </p>
              ) : null}
              {coverage && coverage.total > 0 ? (
                <p className="text-[9px] font-medium text-zinc-500">
                  {coverage.filled}/{coverage.total} with value
                  {coverage.filled < coverage.total
                    ? ` · ${coverage.total - coverage.filled} empty`
                    : ""}
                </p>
              ) : null}
            </>
          )}
          {showFill ? (
            <div className="space-y-1.5 rounded-md border border-[var(--accent)]/25 bg-[var(--accent-soft)]/70 px-1.5 py-1.5">
              <p className="text-[9px] font-semibold uppercase tracking-wide text-[var(--accent)]">
                Fill
              </p>
              <div className="flex flex-wrap gap-1">
                {fillByOrigin && onFillByOriginChange ? (
                  <button
                    type="button"
                    onClick={() => setFillMode("by_origin")}
                    className={`rounded px-1.5 py-0.5 text-[9px] font-medium ${
                      fillMode === "by_origin"
                        ? "bg-[var(--accent-soft)] text-[var(--accent)] ring-1 ring-[var(--accent)]/40"
                        : "bg-white/80 text-zinc-600 ring-1 ring-zinc-200/80 hover:bg-white"
                    }`}
                  >
                    By origin
                  </button>
                ) : null}
                {fillFromFieldOptions && onFillFromField ? (
                  <button
                    type="button"
                    onClick={() => setFillMode("from_field")}
                    className={`rounded px-1.5 py-0.5 text-[9px] font-medium ${
                      fillMode === "from_field"
                        ? "bg-[var(--accent-soft)] text-[var(--accent)] ring-1 ring-[var(--accent)]/40"
                        : "bg-white/80 text-zinc-600 ring-1 ring-zinc-200/80 hover:bg-white"
                    }`}
                  >
                    From field
                  </button>
                ) : null}
              </div>

              {fillMode === "by_origin" && fillByOrigin && onFillByOriginChange ? (
                <div className="space-y-1.5">
                  <p className="text-[9px] text-zinc-600">
                    Set a fixed value for Match / Only-A / Only-B rows.
                  </p>
                  {(
                    [
                      ["matched", fillByOrigin.matchedLabel],
                      ["only_a", fillByOrigin.onlyALabel],
                      ["only_b", fillByOrigin.onlyBLabel],
                    ] as const
                  ).map(([status, label]) => (
                    <label
                      key={status}
                      className="flex cursor-pointer items-center gap-1.5 text-[10px] text-zinc-700"
                    >
                      <input
                        type="checkbox"
                        checked={draftWhen.includes(status)}
                        onChange={() => toggleWhen(status)}
                        className="size-3 accent-[var(--accent)]"
                      />
                      {label}
                    </label>
                  ))}
                  <label className="block space-y-0.5">
                    <span className="text-[9px] font-medium text-zinc-600">
                      Value
                    </span>
                    <input
                      value={draftValue}
                      onChange={(e) => setDraftValue(e.target.value)}
                      placeholder="True"
                      className="w-full rounded border border-[var(--accent)]/25 bg-white px-1.5 py-0.5 text-[10px] text-zinc-800 outline-none focus:border-[var(--accent)]"
                    />
                  </label>
                  {binaryFill && otherOriginsLabel ? (
                    <p className="text-[9px] leading-snug text-[var(--accent)]">
                      Other origins get{" "}
                      <span className="font-semibold">{otherOriginsLabel}</span>
                    </p>
                  ) : (
                    <label className="block space-y-0.5">
                      <span className="text-[9px] font-medium text-zinc-600">
                        Otherwise (optional)
                      </span>
                      <input
                        value={draftOtherwise}
                        onChange={(e) => setDraftOtherwise(e.target.value)}
                        placeholder="Leave blank"
                        className="w-full rounded border border-[var(--accent)]/25 bg-white px-1.5 py-0.5 text-[10px] text-zinc-800 outline-none focus:border-[var(--accent)]"
                      />
                    </label>
                  )}
                  <div className="flex items-center justify-between gap-2">
                    {byOrigin ? (
                      <button
                        type="button"
                        onClick={() => {
                          onFillByOriginChange(null);
                        }}
                        className="text-[9px] font-medium text-zinc-500 hover:text-zinc-700"
                      >
                        Clear
                      </button>
                    ) : (
                      <span />
                    )}
                    <button
                      type="button"
                      disabled={draftWhen.length === 0 || !draftValue.trim()}
                      onClick={applyFillByOrigin}
                      className="rounded bg-[var(--accent-soft)] px-2.5 py-0.5 text-[9px] font-semibold text-[var(--accent)] ring-1 ring-[var(--accent)]/35 hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      Apply
                    </button>
                  </div>
                </div>
              ) : null}

              {fillMode === "from_field" &&
              fillFromFieldOptions &&
              onFillFromField ? (
                <div className="space-y-1.5">
                  <p className="text-[9px] text-zinc-600">
                    Copy values from a source-layer field into this column.
                  </p>
                  <label className="block space-y-0.5">
                    <span className="text-[9px] font-medium text-zinc-600">
                      Source
                    </span>
                    <select
                      value={fromSourceKey}
                      onChange={(e) => {
                        setFromSourceKey(e.target.value);
                        setFromFieldName("");
                      }}
                      className="w-full rounded border border-[var(--accent)]/25 bg-white px-1.5 py-0.5 text-[10px] text-zinc-800 outline-none focus:border-[var(--accent)]"
                    >
                      {fillFromFieldOptions.sources.map((s) => (
                        <option key={s.key} value={s.key}>
                          {s.title}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block space-y-0.5">
                    <span className="text-[9px] font-medium text-zinc-600">
                      Field
                    </span>
                    <select
                      value={fromFieldName}
                      onChange={(e) => setFromFieldName(e.target.value)}
                      className="w-full rounded border border-[var(--accent)]/25 bg-white px-1.5 py-0.5 text-[10px] text-zinc-800 outline-none focus:border-[var(--accent)]"
                    >
                      <option value="">Select Field…</option>
                      {fromFields.map((ff) => (
                        <option key={ff.name} value={ff.name}>
                          {ff.alias || ff.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <div className="flex justify-end">
                    <button
                      type="button"
                      disabled={!fromFieldName}
                      onClick={applyFillFromField}
                      className="rounded bg-[var(--accent-soft)] px-2.5 py-0.5 text-[9px] font-semibold text-[var(--accent)] ring-1 ring-[var(--accent)]/35 hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      Apply
                    </button>
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function SourceColumn({
  source,
  fields,
  loading,
  session,
  onChange,
  selectedField,
  onPickField,
}: {
  source: SheetSource;
  fields: SheetSourceFieldMeta[];
  loading?: boolean;
  session: SheetSession;
  onChange: (next: SheetSession) => void;
  selectedField?: string | null;
  onPickField?: (field: string) => void;
}) {
  const [hueOpen, setHueOpen] = React.useState(false);
  const colors = sheetSourceColor(source);
  const ordered = orderSheetSourceFieldsForMatch(
    session,
    source.key,
    fields,
  );
  const defaultKey = sheetDefaultSourceKey(session);
  const showDefaultChrome =
    session.sources.length >= 2 &&
    session.join.kind !== "none" &&
    defaultKey === source.key;

  React.useEffect(() => {
    if (!hueOpen) return;
    const onDown = (e: PointerEvent) => {
      const t = e.target;
      if (t instanceof Element && t.closest(`[data-source-hue="${source.key}"]`)) {
        return;
      }
      setHueOpen(false);
    };
    window.addEventListener("pointerdown", onDown, true);
    return () => window.removeEventListener("pointerdown", onDown, true);
  }, [hueOpen, source.key]);

  return (
    <div
      className="flex min-h-0 min-w-[10rem] flex-1 flex-col overflow-hidden rounded-lg border bg-white"
      style={{ borderColor: colors.barColor }}
    >
      <div className="relative flex shrink-0 items-center gap-1 border-b border-zinc-100 bg-white px-1.5 py-1">
        <span className="min-w-0 flex-1 truncate text-[12px] font-semibold leading-none text-zinc-700">
          {source.title}
        </span>
        {showDefaultChrome ? (
          <div
            className="inline-flex h-5 shrink-0 items-center gap-0 rounded bg-rose-100 pl-1 text-rose-800"
            title="Default Source"
          >
            <span className="text-[7px] font-bold leading-none tracking-wide uppercase">
              Default
            </span>
            <button
              type="button"
              title="Next Source"
              aria-label="Move default to the next layer"
              onClick={() => {
                const keys = session.sources.map((src) => src.key);
                const idx = keys.indexOf(defaultKey);
                const nextKey = keys[(idx + 1 + keys.length) % keys.length];
                if (!nextKey || nextKey === defaultKey) return;
                onChange(setSheetDefaultSource(session, nextKey));
              }}
              className="inline-flex size-5 shrink-0 items-center justify-center rounded text-rose-700 hover:bg-rose-200/70 hover:text-rose-900"
            >
              <ArrowLeftRight className="size-3" strokeWidth={2.25} />
            </button>
          </div>
        ) : null}
        <div className="relative" data-source-hue={source.key}>
          <button
            type="button"
            title="Color"
            aria-label={`Change color for ${source.title}`}
            onClick={() => setHueOpen((v) => !v)}
            className="inline-flex size-6 shrink-0 items-center justify-center rounded text-zinc-500 hover:bg-zinc-50 hover:text-zinc-800"
          >
            <Palette
              className="size-3"
              strokeWidth={1.75}
              style={{ color: colors.barColor }}
            />
          </button>
          {hueOpen ? (
            <div className="absolute top-full right-0 z-30 mt-1 flex gap-1 rounded border border-zinc-200 bg-white p-1.5 shadow-lg">
              {SHEET_SOURCE_HUES.map((hue) => {
                const swatch = sheetSourceColor({
                  key: source.key,
                  projectLayerId: source.projectLayerId,
                  title: source.title,
                  hue,
                });
                const active = colors.hue === hue;
                return (
                  <button
                    key={hue}
                    type="button"
                    title={hue}
                    onClick={() => {
                      onChange(
                        setSheetSourceHue(
                          session,
                          source.key,
                          hue as SheetSourceHue,
                        ),
                      );
                      setHueOpen(false);
                    }}
                    className={`size-4 rounded-sm ${swatch.keyBadge} ${
                      active
                        ? "ring-2 ring-zinc-800 ring-offset-1"
                        : "hover:ring-2 hover:ring-zinc-300"
                    }`}
                  />
                );
              })}
            </div>
          ) : null}
        </div>
        {session.sources.length > 1 ? (
          <button
            type="button"
            title="Remove"
            aria-label={`Remove ${source.title}`}
            onClick={() => onChange(removeSheetSource(session, source.key))}
            className="inline-flex size-6 shrink-0 items-center justify-center rounded text-zinc-400 hover:bg-red-50 hover:text-red-600"
          >
            <Trash2 className="size-3" strokeWidth={1.75} />
          </button>
        ) : null}
      </div>
      <div className={`flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto p-1 ${hideScroll}`}>
        {loading ? (
          <p className="px-1 py-4 text-center text-[10px] text-zinc-400">
            Loading…
          </p>
        ) : !ordered.length ? (
          <p className="px-1 py-4 text-center text-[10px] text-zinc-400">
            No fields
          </p>
        ) : (
          ordered.map((f) => {
            const pairIdx = sheetMatchPairIndexForSourceField(
              session,
              source.key,
              f.name,
            );
            const isPick = selectedField === f.name;
            const isCoord = sheetIsCoordinateSourceField(f);
            const barColor = isCoord
              ? colors.barColor
              : pairIdx >= 0
                ? sheetMatchPairStyle(pairIdx).barColor
                : null;
            return (
              <FieldBlock
                key={f.name}
                alias={f.alias || ""}
                name={f.name}
                description={f.description}
                type={f.type || "string"}
                matchBarColor={barColor}
                selected={isPick}
                draggable
                onSelect={
                  onPickField ? () => onPickField(f.name) : undefined
                }
                onDragStart={(e) => {
                  const payload: DragPayload = {
                    sourceKey: source.key,
                    field: f.name,
                    alias: f.alias,
                    description: f.description,
                    type: f.type || "string",
                  };
                  e.dataTransfer.setData(
                    "application/x-sheets-field",
                    JSON.stringify(payload),
                  );
                  e.dataTransfer.setData(
                    "text/plain",
                    JSON.stringify(payload),
                  );
                  e.dataTransfer.effectAllowed = "copy";
                }}
              />
            );
          })
        )}
      </div>
    </div>
  );
}

function layerLabel(l: ProjectLayer): string {
  return l.display_title || l.catalog_layer_id || l.id.slice(0, 8);
}

function HiddenScrollbarSelect({
  value,
  onChange,
  emptyLabel,
  options,
  disabled,
}: {
  value: string;
  onChange: (next: string) => void;
  emptyLabel: string;
  options: { id: string; label: string }[];
  disabled?: boolean;
}) {
  const [open, setOpen] = React.useState(false);
  const rootRef = React.useRef<HTMLDivElement | null>(null);
  const chosen = options.find((o) => o.id === value)?.label;

  React.useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => {
      const root = rootRef.current;
      const t = e.target;
      if (root && t instanceof Node && root.contains(t)) return;
      setOpen(false);
    };
    const timer = window.setTimeout(() => {
      document.addEventListener("pointerdown", close, true);
    }, 0);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("pointerdown", close, true);
    };
  }, [open]);

  function pick(next: string, e: React.PointerEvent) {
    e.preventDefault();
    e.stopPropagation();
    onChange(next);
    setOpen(false);
  }

  return (
    <div
      ref={rootRef}
      className="relative"
      onPointerDown={(e) => e.stopPropagation()}
    >
      <button
        type="button"
        disabled={disabled}
        className="mt-0.5 flex w-full items-center justify-between gap-1 rounded border border-zinc-200 bg-white px-1.5 py-1 text-left text-[12px] outline-none focus:border-zinc-400 disabled:opacity-40"
        aria-expanded={open}
        aria-haspopup="listbox"
        onPointerDown={(e) => {
          e.preventDefault();
          e.stopPropagation();
          if (disabled) return;
          setOpen((v) => !v);
        }}
      >
        <span
          className={`min-w-0 truncate ${
            chosen ? "text-zinc-800" : "text-zinc-400"
          }`}
        >
          {chosen || emptyLabel}
        </span>
      </button>
      {open ? (
        <ul
          role="listbox"
          className="no-scrollbar absolute top-full right-0 left-0 z-50 mt-0.5 max-h-44 overflow-y-auto rounded-md bg-white py-0.5 shadow-lg ring-1 ring-zinc-200/90"
        >
          {options.length ? (
            options.map((o) => {
              const active = o.id === value;
              return (
                <li key={o.id}>
                  <button
                    type="button"
                    role="option"
                    aria-selected={active}
                    className={`block w-full truncate px-1.5 py-1 text-left text-[12px] ${
                      active
                        ? "bg-[var(--accent)] text-white"
                        : "bg-white text-zinc-800 hover:bg-zinc-100"
                    }`}
                    onPointerDown={(e) => pick(o.id, e)}
                  >
                    {o.label}
                  </button>
                </li>
              );
            })
          ) : (
            <li className="px-1.5 py-1 text-[12px] text-zinc-400">{emptyLabel}</li>
          )}
        </ul>
      ) : null}
    </div>
  );
}

function PolygonFillPolicyFields({
  overlapMode,
  missMode,
  onChange,
}: {
  overlapMode: SheetPolygonOverlapMode;
  missMode: SheetPolygonMissMode;
  onChange: (patch: {
    overlapMode?: SheetPolygonOverlapMode;
    missMode?: SheetPolygonMissMode;
  }) => void;
}) {
  const labelClass =
    "text-[11px] font-semibold tracking-wide text-zinc-400 uppercase";
  const inputClass =
    "mt-0.5 w-full rounded border border-zinc-200 bg-white px-1.5 py-1 text-[12px] outline-none focus:border-zinc-400";
  return (
    <div className="space-y-2">
      <label className="block">
        <span className={labelClass}>Overlapping polygons</span>
        <select
          value={overlapMode}
          onChange={(e) =>
            onChange({
              overlapMode: e.target.value as SheetPolygonOverlapMode,
            })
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
          onChange={(e) =>
            onChange({
              missMode: e.target.value as SheetPolygonMissMode,
            })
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

function useClippedLayerFields(
  projectId: string | undefined,
  layerId: string,
): { fields: string[]; loading: boolean } {
  const [fields, setFields] = React.useState<string[]>([]);
  const [loading, setLoading] = React.useState(false);
  React.useEffect(() => {
    if (!projectId || !layerId) {
      const t = window.setTimeout(() => setFields([]), 0);
      return () => window.clearTimeout(t);
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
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
            ? data.fields.filter((n) => n && !n.startsWith("__"))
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
      window.clearTimeout(timer);
    };
  }, [projectId, layerId]);
  return { fields, loading };
}

export function SheetFieldsEditor({
  session,
  onChange,
  fieldsBySource,
  loadingSources,
  selectedOutputIds,
  onSelectOutput,
  matchPicks = {},
  onMatchPick,
  onAfterFillApply,
  clippedLayers = [],
  projectId,
  onImportLookupTable,
  onLocateFromNameField,
  onAddSourceLayer,
  onMatchFields,
  canConfirmMatch,
  layout = "page",
  onClose,
  initialRecipeTab = "empty",
}: Props) {
  const [recipeTab, setRecipeTab] = React.useState<RecipeTab>(
    initialRecipeTab,
  );
  const [emptyName, setEmptyName] = React.useState("");
  const [emptyType, setEmptyType] = React.useState<SheetFieldType>("string");
  const [findName, setFindName] = React.useState("");
  const [findType, setFindType] = React.useState<SheetFieldType>("number");
  const [findQuestion, setFindQuestion] = React.useState("");
  const [findAnswerKind, setFindAnswerKind] =
    React.useState<FindAnswerKind>("string");
  const [findMissChoice, setFindMissChoice] = React.useState<
    "empty" | "not_found" | "unknown" | "custom"
  >("not_found");
  const [findMissCustom, setFindMissCustom] = React.useState("");
  const [findSourceUrl, setFindSourceUrl] = React.useState("");
  const [findBusy, setFindBusy] = React.useState(false);
  const [findError, setFindError] = React.useState<string | null>(null);
  const [findUpload, setFindUpload] = React.useState<{
    filename: string;
    columns: string[];
    rows: Record<string, string>[];
  } | null>(null);
  const [polyName, setPolyName] = React.useState("");
  const [polyLayerId, setPolyLayerId] = React.useState("");
  const [polyField, setPolyField] = React.useState("");
  const [polyOverlapMode, setPolyOverlapMode] =
    React.useState<SheetPolygonOverlapMode>("join");
  const [polyMissMode, setPolyMissMode] =
    React.useState<SheetPolygonMissMode>("label");
  const [tableName, setTableName] = React.useState("");
  const [tableLayerId, setTableLayerId] = React.useState("");
  const [tableKeyField, setTableKeyField] = React.useState("");
  const [tableValueField, setTableValueField] = React.useState("");
  const [tableRowKeyFieldId, setTableRowKeyFieldId] = React.useState("");
  const [uniqueName, setUniqueName] = React.useState("");
  const [uniqueLayerId, setUniqueLayerId] = React.useState("");
  const [uniqueField, setUniqueField] = React.useState("");
  const [uniqueBusy, setUniqueBusy] = React.useState(false);
  const [uniqueError, setUniqueError] = React.useState<string | null>(null);
  const [pullMode, setPullMode] = React.useState<SheetPullMode>("unique");
  const [pullType, setPullType] = React.useState<SheetFieldType>("string");
  const [locateFieldId, setLocateFieldId] = React.useState("");
  const polygonLayers = clippedLayers.filter((l) =>
    isPolygonLayerKind(l.geometry_kind),
  );
  const polyLayerValue = polygonLayers.some((l) => l.id === polyLayerId)
    ? polyLayerId
    : "";
  const polyFields = useClippedLayerFields(projectId, polyLayerValue);
  const tableFields = useClippedLayerFields(projectId, tableLayerId);
  const uniqueFields = useClippedLayerFields(projectId, uniqueLayerId);
  const findLookupFields = findUpload?.columns.length
    ? findUpload.columns
    : tableFields.fields;

  const ordered = orderedSheetOutputFields(session);
  const selectedFieldId =
    selectedOutputIds[selectedOutputIds.length - 1] ?? null;
  const selectedField = ordered.find((f) => f.id === selectedFieldId);
  React.useEffect(() => {
    if (!selectedField) return;
    const tab = recipeTabForField(session, selectedField);
    const emptyName = selectedField.alias || selectedField.name;
    const emptyType =
      selectedField.type === "number" || selectedField.type === "boolean"
        ? selectedField.type
        : "string";
    const id = window.setTimeout(() => {
      if (
        initialRecipeTab === "find" &&
        !isSheetFindMetricField(selectedField) &&
        !isSheetFindMetricSourceField(selectedField)
      ) {
        return;
      }
      setRecipeTab(tab);
      if (tab === "empty") {
        setEmptyName(emptyName);
        setEmptyType(emptyType);
      }
    }, 0);
    return () => window.clearTimeout(id);
    // Only follow header selection — not every session mutation.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedFieldId]);
  React.useEffect(() => {
    if (initialRecipeTab !== "find") return;
    const selectedId = selectedOutputIds[selectedOutputIds.length - 1];
    const selectedCol = session.outputFields.find((f) => f.id === selectedId);
    if (
      !selectedCol ||
      isSheetFindMetricField(selectedCol) ||
      isSheetFindMetricSourceField(selectedCol)
    ) {
      return;
    }
    const id = window.setTimeout(() => setTableRowKeyFieldId(selectedCol.id), 0);
    return () => window.clearTimeout(id);
    // Opening Find should keep the sheet column that was already selected.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialRecipeTab]);
  const nameColumns = ordered.filter(
    (f) => !sheetIsCoordinateField(f, session),
  );
  const locateNameColumns = ordered.filter(
    (f) => !sheetLocateFieldRejectReason(f, session),
  );
  function outputFieldOptionLabel(
    forSession: SheetSession,
    f: SheetOutputField,
  ) {
    const letter = sheetOutputFieldColumnLetter(forSession, f.id);
    const title = f.alias || f.name;
    return letter ? `${letter} — ${title}` : title;
  }
  const unusedLayers = clippedLayers.filter(
    (l) => !session.sources.some((s) => s.projectLayerId === l.id),
  );
  const addSourceLayers =
    session.sources.length === 0 ? clippedLayers : unusedLayers;
  const pullAvailable = session.sources.length === 0;
  const matchAvailable = session.sources.length >= 2;
  const polygonAvailable =
    session.sources.length > 0 || nameColumns.length > 0;
  const coordinatesAvailable = locateNameColumns.length > 0;

  function inspectTab(tab: RecipeTab) {
    setRecipeTab(tab);
  }
  const allowMatchPick = session.sources.length >= 2 && Boolean(onMatchPick);
  const sourceA = session.sources.find((s) => s.key === "A") || session.sources[0];
  const sourceB =
    session.sources.find((s) => s.key === "B") ||
    session.sources.find((s) => s.key !== sourceA?.key) ||
    null;
  const fillByOrigin =
    session.join.kind === "match_analysis"
      ? {
          matchedLabel: "Match (both layers)",
          onlyALabel: `${sourceA?.title || "Layer A"} only`,
          onlyBLabel: `${sourceB?.title || "Layer B"} only`,
        }
      : null;

  function seedPullForm() {
    const first = clippedLayers[0];
    setUniqueName("");
    setUniqueLayerId(first?.id || "");
    setUniqueField("");
    setUniqueError(null);
    setPullMode("unique");
    setPullType("string");
  }

  function seedTableForm() {
    const sourceIds = new Set(session.sources.map((s) => s.projectLayerId));
    const first =
      clippedLayers.find((l) => !sourceIds.has(l.id)) || clippedLayers[0];
    const keyField =
      session.primaryFieldId ||
      session.outputFields.find((f) => !sheetIsCoordinateField(f, session))
        ?.id ||
      "";
    setTableName("");
    setTableLayerId(first?.id || "");
    setTableKeyField("");
    setTableValueField("");
    setTableRowKeyFieldId(keyField);
    setFindSourceUrl("");
    setFindBusy(false);
    setFindError(null);
    setFindUpload(null);
  }

  function seedPolygonForm() {
    const sourceIds = new Set(session.sources.map((s) => s.projectLayerId));
    const first =
      clippedLayers.find((l) => !sourceIds.has(l.id)) ||
      polygonLayers[0] ||
      clippedLayers[0];
    setPolyName("");
    setPolyLayerId(first?.id || "");
    setPolyField("");
    setPolyOverlapMode("join");
    setPolyMissMode("label");
  }

  function seedLocateForm() {
    const first = locateNameColumns[0]?.id || "";
    setLocateFieldId(first);
  }

  React.useEffect(() => {
    const id = window.setTimeout(() => {
      if (initialRecipeTab === "pull") seedPullForm();
      if (initialRecipeTab === "table") seedTableForm();
      if (initialRecipeTab === "polygon") seedPolygonForm();
      if (initialRecipeTab === "xy") seedLocateForm();
      if (initialRecipeTab === "find") setFindError(null);
    }, 0);
    return () => window.clearTimeout(id);
    // Seed once per pane open (parent remounts via key).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function onFindFile(file: File) {
    setFindBusy(true);
    setFindError(null);
    try {
      const lower = file.name.toLowerCase();
      const text =
        lower.endsWith(".xlsx") || lower.endsWith(".xls")
          ? await excelFileToCsvText(file)
          : await file.text();
      const parsed = parseCsvText(text);
      if (!parsed.columns.length || !parsed.rows.length) {
        setFindError("That file has no rows");
        setFindUpload(null);
        return;
      }
      const used = new Set<string>();
      const columns = parsed.columns.map((c) =>
        sanitizeSheetLookupFieldName(c, used),
      );
      const rows = parsed.rows.slice(0, 8000).map((row) => {
        const next: Record<string, string> = {};
        parsed.columns.forEach((orig, i) => {
          const key = columns[i] || orig;
          next[key] = String(row[orig] ?? "");
        });
        return next;
      });
      const guess = guessSheetLookupColumns(columns);
      setFindUpload({ filename: file.name, columns, rows });
      setTableLayerId("");
      setTableKeyField(guess.key);
      setTableValueField(guess.value);
      if (!findName.trim() && guess.value) setFindName(guess.value);
    } catch (err) {
      setFindUpload(null);
      setFindError(
        err instanceof Error ? err.message : "Could not read that file",
      );
    } finally {
      setFindBusy(false);
    }
  }

  async function addFindFromTable() {
    if (!tableRowKeyFieldId || !tableKeyField || !tableValueField) return;
    setFindBusy(true);
    setFindError(null);
    try {
      let layerId = tableLayerId;
      let sourceTitle = findUpload?.filename || "";
      if (findUpload) {
        if (!onImportLookupTable) {
          setFindError("Could not save that table to the project");
          return;
        }
        const title =
          findUpload.filename.replace(/\.[^.]+$/, "").trim() || "Lookup table";
        const result = await onImportLookupTable({
          title,
          featureCollection: {
            type: "FeatureCollection",
            features: findUpload.rows.map((row) => ({
              type: "Feature" as const,
              geometry: null,
              properties: Object.fromEntries(
                findUpload.columns.map((c) => [c, String(row[c] ?? "")]),
              ),
            })),
          },
          lineage: {
            lookupTable: true,
            sourceFile: findUpload.filename,
            ...(findSourceUrl.trim()
              ? { sourceUrl: findSourceUrl.trim() }
              : {}),
          },
        });
        if (!result?.layerId) {
          setFindError("Could not save that table to the project");
          return;
        }
        layerId = result.layerId;
        sourceTitle = findUpload.filename;
      }
      if (!layerId) {
        setFindError("Upload a table or pick an existing dataset");
        return;
      }
      const colName = findName.trim() || tableValueField;
      const next = addSheetLookupField(session, {
        name: colName,
        alias: colName,
        type: findType,
        lookupLayerId: layerId,
        lookupKeyField: tableKeyField,
        lookupValueField: tableValueField,
        rowKeyFieldId: tableRowKeyFieldId,
        sourceTitle: sourceTitle || undefined,
        sourceUrl: findSourceUrl.trim() || undefined,
      });
      if (next === session) {
        setFindError("Could not add that column");
        return;
      }
      onChange(next);
      const last = next.outputFields[next.outputFields.length - 1];
      if (last) {
        onSelectOutput(last.id);
      }
    } catch (err) {
      setFindError(
        err instanceof Error ? err.message : "Could not add that column",
      );
    } finally {
      setFindBusy(false);
    }
  }

  function addFindMetricColumn(mode: "test" | "all" = "all") {
    const question = findQuestion.trim();
    if (!question) {
      setFindError("Write a question to look up for each name");
      return;
    }
    const identityId =
      tableRowKeyFieldId || sheetFindLookupColumnId(selectedField);
    if (!identityId) {
      setFindError("Select a column on the sheet first (the names to look up)");
      return;
    }
    const missMode = findMissChoice === "empty" ? "empty" : "label";
    const missLabel =
      findMissChoice === "unknown"
        ? "Unknown"
        : findMissChoice === "custom"
          ? findMissCustom.trim() || SHEET_FIND_DEFAULT_MISS_LABEL
          : SHEET_FIND_DEFAULT_MISS_LABEL;
    const type =
      findAnswerKind === "number"
        ? "number"
        : findAnswerKind === "string"
          ? "string"
          : "boolean";
    const next = addSheetFindMetricPair(session, {
      identityFieldId: identityId,
      question,
      name: findName.trim() || undefined,
      type,
      missMode,
      missLabel,
      booleanFormat: findAnswerKind === "yes_no" ? "yes_no" : "true_false",
    });
    if (next === session) {
      setFindError("Could not add those columns");
      return;
    }
    onChange(next);
    const answer = [...next.outputFields]
      .reverse()
      .find(isSheetFindMetricField);
    if (answer) {
      onSelectOutput(answer.id);
      onAfterFillApply?.(answer.id, mode);
    }
    setFindError(null);
  }

  async function runPullFromDataset() {
    if (!projectId || !uniqueLayerId || !uniqueField) return;
    setUniqueBusy(true);
    setUniqueError(null);
    try {
      const pulled = await pullSheetLayerColumn(
        projectId,
        uniqueLayerId,
        uniqueField,
        pullMode,
      );
      if (!pulled.values.length) {
        setUniqueError(
          pullMode === "all"
            ? "That column is empty on this dataset"
            : "No distinct names in that column",
        );
        return;
      }
      const next = seedSheetPulledValues(session, {
        name: uniqueName.trim() || uniqueField,
        alias: uniqueName.trim() || uniqueField,
        layerId: uniqueLayerId,
        field: uniqueField,
        values: pulled.values,
        mode: pullMode,
        type: pullType,
      });
      if (next === session) {
        setUniqueError("Could not add that column");
        return;
    }
    onChange(next);
      const last = next.outputFields[next.outputFields.length - 1];
      if (last) {
        onSelectOutput(last.id);
      }
    } catch (err) {
      setUniqueError(
        err instanceof Error ? err.message : "Could not pull that column",
      );
    } finally {
      setUniqueBusy(false);
    }
  }

  function addEmptyColumn() {
    const label = emptyName.trim() || "field";
    const next = addSheetOutputField(session, {
      name: label,
      alias: label,
      type: emptyType,
      sources: [],
    });
    onChange(next);
      const last = next.outputFields[next.outputFields.length - 1];
      if (last) onSelectOutput(last.id);
    setEmptyName("");
  }

  function saveSelectedEmptyColumn() {
    if (!selectedField) return;
    const label = emptyName.trim() || selectedField.alias || selectedField.name;
    onChange(
      updateSheetOutputField(session, selectedField.id, {
        name: label,
        alias: label,
        type: emptyType,
      }),
    );
  }

  function removeSelectedColumns() {
    const targets = selectedOutputIds.length ? selectedOutputIds : [];
    let next = session;
    for (const id of targets) {
      next = removeSheetOutputField(next, id);
    }
    if (next !== session) onChange(next);
  }

  const recipeTabs: { id: RecipeTab; label: string; hidden: boolean }[] = [
    { id: "empty", label: "Empty", hidden: false },
    { id: "pull", label: "Pull", hidden: !pullAvailable },
    { id: "map", label: "Map", hidden: false },
    { id: "match", label: "Match", hidden: !matchAvailable },
    { id: "polygon", label: "Polygon", hidden: !polygonAvailable },
    { id: "table", label: "Table", hidden: false },
    { id: "xy", label: "XY", hidden: !coordinatesAvailable },
  ];
  const inspectingEmpty =
    Boolean(selectedField) &&
    recipeTab === "empty" &&
    recipeTabForField(session, selectedField) === "empty";
  const inspectingFindField =
    recipeTab === "find"
      ? inspectSheetFindMetricField(session, selectedField)
      : undefined;
  const inspectingFind =
    inspectingFindField?.valueRule?.kind === "find_metric";
  const inspectingTable =
    selectedField &&
    recipeTab === "table" &&
    (isSheetLookupField(selectedField) ||
      isCrossSheetLookupField(selectedField));
  const inspectingPolygon =
    selectedField &&
    recipeTab === "polygon" &&
    isSheetSpatialWithinField(selectedField);
  const inputClass =
    "mt-0.5 w-full rounded border border-zinc-200 bg-white px-1.5 py-1 text-[12px] outline-none focus:border-zinc-400";
  const labelClass =
    "text-[11px] font-semibold tracking-wide text-zinc-400 uppercase";

  return (
    <div
      className={`flex h-full min-h-0 flex-1 overflow-hidden bg-[#f8f9fb] ${
        layout === "pane" ? "flex-col bg-white" : ""
      }`}
    >
      {layout === "pane" ? (
        <div className="flex shrink-0 items-center gap-2 border-b border-zinc-200 px-2.5 py-1.5">
          <p className="min-w-0 flex-1 truncate text-[12px] font-semibold text-zinc-800">
            {recipeTab === "find"
              ? "Find Metric"
              : recipeTab === "polygon" && !inspectingPolygon
              ? "From Polygon"
              : recipeTab === "xy"
                ? "New column"
                : selectedField
                  ? selectedField.alias || selectedField.name
                  : "New column"}
          </p>
          {onClose ? (
            <button
              type="button"
              title="Close"
              aria-label="Close column recipe"
              onClick={onClose}
              className="inline-flex size-6 items-center justify-center rounded text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
            >
              <X className="size-3.5" strokeWidth={1.75} />
            </button>
          ) : null}
        </div>
      ) : null}
      <aside
        className={`flex shrink-0 flex-col border-zinc-200 bg-white ${
          layout === "pane"
            ? "min-h-0 w-full flex-1 border-0"
            : "w-[280px] border-r"
        }`}
      >
        {recipeTab === "polygon" || recipeTab === "find" ? null : (
        <nav className="flex flex-wrap gap-0.5 border-b border-zinc-100 p-1.5">
          {recipeTabs.map((tab) => {
            if (tab.hidden && recipeTab !== tab.id) return null;
            const active = recipeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  inspectTab(tab.id);
                  if (tab.id === "pull") seedPullForm();
                  if (tab.id === "table") seedTableForm();
                  if (tab.id === "polygon") seedPolygonForm();
                  if (tab.id === "xy") seedLocateForm();
                  if (tab.id === "find") {
                    setFindError(null);
                    const selectedId =
                      selectedOutputIds[selectedOutputIds.length - 1];
                    const selectedCol = ordered.find((f) => f.id === selectedId);
                    const keyField = sheetFindLookupColumnId(selectedCol);
                    if (keyField) setTableRowKeyFieldId(keyField);
                  }
                }}
                className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                  active
                    ? "bg-zinc-900 text-white"
                    : "bg-zinc-100 text-zinc-600 hover:bg-zinc-200"
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </nav>
        )}
        <div className={`min-h-0 flex-1 overflow-y-auto p-2.5 ${hideScroll}`}>
          {recipeTab === "empty" ? (
            <div>
              <p className="text-[13px] font-semibold text-zinc-800">
                Empty column
              </p>
              <p className="mt-1 text-[11px] leading-snug text-zinc-500">
                Add a blank field. Fill values later in Spreadsheet.
              </p>
              <label className="mt-3 block">
                <span className={labelClass}>Name</span>
                <input
                  value={
                    inspectingEmpty
                      ? emptyName || selectedField?.alias || selectedField?.name || ""
                      : emptyName
                  }
                  onChange={(e) => setEmptyName(e.target.value)}
                  placeholder="Utility"
                  className={inputClass}
                />
              </label>
              <label className="mt-2 block">
                <span className={labelClass}>Type</span>
                <select
                  value={inspectingEmpty ? selectedField?.type || emptyType : emptyType}
                  onChange={(e) =>
                    setEmptyType(e.target.value as SheetFieldType)
                  }
                  className={inputClass}
                >
                  <option value="string">Text</option>
                  <option value="number">Number</option>
                  <option value="boolean">Yes / No</option>
                </select>
              </label>
              <div className="mt-3 flex justify-end">
                <button
                  type="button"
                  className="rounded bg-[var(--accent)] px-2.5 py-1 text-[12px] font-semibold text-white"
                  onClick={
                    inspectingEmpty ? saveSelectedEmptyColumn : addEmptyColumn
                  }
                >
                  {inspectingEmpty ? "Save" : "Add"}
                </button>
              </div>
            </div>
          ) : null}

          {recipeTab === "pull" ? (
            pullAvailable ? (
              <div>
                <p className="text-[13px] font-semibold text-zinc-800">
                  Pull From Dataset
                </p>
                <p className="mt-1 text-[11px] leading-snug text-zinc-500">
                  Copy one column from a clipped dataset. Does not add that
                  layer as a source.
                </p>
                <label className="mt-3 block">
                  <span className={labelClass}>Dataset</span>
                  <div className="mt-0.5">
                    <HiddenScrollbarSelect
                      value={uniqueLayerId}
                      emptyLabel={
                        clippedLayers.length
                          ? "Select dataset"
                          : "No clipped datasets"
                      }
                      options={clippedLayers.map((l) => ({
                        id: l.id,
                        label: layerLabel(l),
                      }))}
                      onChange={(next) => {
                        setUniqueLayerId(next);
                        setUniqueField("");
                        setUniqueError(null);
                      }}
                    />
                  </div>
                </label>
                <div className="mt-2">
                  <span className={labelClass}>Column</span>
                  <HiddenScrollbarSelect
                    value={uniqueField}
                    emptyLabel={
                      uniqueFields.loading ? "Loading…" : "Select column"
                    }
                    options={uniqueFields.fields.map((n) => ({
                      id: n,
                      label: n,
                    }))}
                    disabled={!uniqueLayerId || uniqueFields.loading}
                    onChange={(next) => {
                      setUniqueField(next);
                      setUniqueError(null);
                      if (!uniqueName.trim()) setUniqueName(next);
                    }}
                  />
                </div>
                <fieldset className="mt-3">
                  <legend className={labelClass}>Rows</legend>
                  <label className="mt-1 flex cursor-pointer items-start gap-2 rounded px-1 py-1 hover:bg-zinc-50">
                    <input
                      type="radio"
                      name="pull-mode"
                      className="mt-0.5"
                      checked={pullMode === "unique"}
                      onChange={() => setPullMode("unique")}
                    />
                    <span className="text-[12px] leading-snug text-zinc-700">
                      Unique names
                      <span className="block text-[11px] text-zinc-500">
                        One row per distinct value (cap{" "}
                        {SHEET_UNIQUE_VALUES_CAP})
                      </span>
                    </span>
                  </label>
                  <label className="flex cursor-pointer items-start gap-2 rounded px-1 py-1 hover:bg-zinc-50">
                    <input
                      type="radio"
                      name="pull-mode"
                      className="mt-0.5"
                      checked={pullMode === "all"}
                      onChange={() => setPullMode("all")}
                    />
                    <span className="text-[12px] leading-snug text-zinc-700">
                      Every feature
                      <span className="block text-[11px] text-zinc-500">
                        One row per polygon or point (cap {SHEET_PULL_ALL_CAP})
                      </span>
                    </span>
                  </label>
                </fieldset>
                <label className="mt-2 block">
                  <span className={labelClass}>Type</span>
                  <select
                    value={pullType}
                    onChange={(e) =>
                      setPullType(e.target.value as SheetFieldType)
                    }
                    className={inputClass}
                  >
                    <option value="string">Text</option>
                    <option value="number">Number</option>
                    <option value="boolean">Yes / No</option>
                  </select>
                </label>
                <label className="mt-2 block">
                  <span className={labelClass}>New column name</span>
                  <input
                    value={uniqueName}
                    onChange={(e) => setUniqueName(e.target.value)}
                    placeholder="Utility"
                    className={inputClass}
                  />
                </label>
                {uniqueError ? (
                  <p className="mt-2 text-[12px] leading-snug text-red-600">
                    {uniqueError}
                  </p>
                ) : null}
                <div className="mt-3 flex justify-end">
                  <button
                    type="button"
                    disabled={
                      !uniqueLayerId || !uniqueField || uniqueBusy || !projectId
                    }
                    className="rounded bg-[var(--accent)] px-2.5 py-1 text-[12px] font-semibold text-white disabled:opacity-40"
                    onClick={() => void runPullFromDataset()}
                  >
                    {uniqueBusy ? "Pulling…" : "Pull"}
                  </button>
                </div>
              </div>
            ) : (
              <p className="text-[11px] leading-snug text-zinc-500">
                Pull From Dataset is for a blank workbook. This sheet already
                has map sources — use From Map Features instead.
              </p>
            )
          ) : null}

          {recipeTab === "map" ? (
            <div className="flex min-h-0 flex-col gap-2">
              <p className="text-[13px] font-semibold text-zinc-800">
                From Map Features
              </p>
              <p className="text-[11px] leading-snug text-zinc-500">
                Add a clipped layer as source A/B. Union-seeds passthrough
                columns on this sheet.
              </p>
              {session.sources.length ? (
                <div className="flex max-h-[14rem] flex-col gap-1.5 overflow-y-auto">
        {session.sources.map((s) => (
          <SourceColumn
            key={s.key}
            source={s}
            fields={fieldsBySource[s.key] || []}
            loading={loadingSources?.has(s.key)}
            session={session}
            onChange={onChange}
            selectedField={matchPicks[s.key] || null}
            onPickField={
              allowMatchPick
                ? (field) => onMatchPick?.(s.key, field)
                : undefined
            }
          />
        ))}
      </div>
              ) : (
                <p className="text-[11px] leading-snug text-zinc-400">
                  No sources yet. Pick a clipped layer below.
                </p>
              )}
              <div>
                <span className={labelClass}>Add source</span>
                <div className="mt-1 space-y-0.5">
                  {addSourceLayers.map((l) => (
                <button
                      key={l.id}
                  type="button"
                      disabled={!onAddSourceLayer}
                      onClick={() => onAddSourceLayer?.(l.id)}
                      className="block w-full truncate rounded px-1.5 py-1 text-left text-[11px] text-zinc-700 hover:bg-zinc-50 disabled:opacity-40"
                    >
                      {layerLabel(l)}
                </button>
                  ))}
                  {!addSourceLayers.length ? (
                    <p className="text-[11px] text-zinc-400">
                      No layers available
                    </p>
                  ) : null}
                </div>
              </div>
            </div>
          ) : null}

          {recipeTab === "match" ? (
            matchAvailable ? (
              <div className="flex min-h-0 flex-col gap-2">
                <p className="text-[13px] font-semibold text-zinc-800">
                  Match / Merge
                </p>
                <p className="text-[11px] leading-snug text-zinc-500">
                  Select one field in each source, then Match Fields. Fill By
                  origin on the selected mini-sheet column.
                </p>
                <div className="flex max-h-[12rem] flex-col gap-1.5 overflow-y-auto">
                  {session.sources.map((s) => (
                    <SourceColumn
                      key={s.key}
                      source={s}
                      fields={fieldsBySource[s.key] || []}
                      loading={loadingSources?.has(s.key)}
                      session={session}
                      onChange={onChange}
                      selectedField={matchPicks[s.key] || null}
                      onPickField={
                        allowMatchPick
                          ? (field) => onMatchPick?.(s.key, field)
                          : undefined
                      }
                    />
                  ))}
          </div>
          <button
            type="button"
                  disabled={!canConfirmMatch || !onMatchFields}
                  onClick={() => onMatchFields?.()}
                  className="rounded bg-[var(--accent)] px-2.5 py-1 text-[12px] font-semibold text-white disabled:opacity-40"
                >
                  Match Fields
          </button>
                {selectedField ? (
                <FieldBlock
                    startExpanded
                    alias={selectedField.alias}
                    name={selectedField.name}
                    description={selectedField.description}
                    type={selectedField.type}
                  editable
                    selected
                  isOutputField
                    valueRule={selectedField.valueRule}
                    sourceCount={selectedField.sources.length}
                    uniqueValues={isSheetUniqueValuesField(
                      session,
                      selectedField,
                    )}
                  fillByOrigin={fillByOrigin}
                  fillFromFieldOptions={{
                    sources: session.sources.map((s) => ({
                      key: s.key,
                      title: s.title,
                    })),
                    fieldsBySource,
                  }}
                  onFillFromField={(sourceKey, fieldName) => {
                    const meta = (fieldsBySource[sourceKey] || []).find(
                      (m) => m.name === fieldName,
                    );
                    onChange(
                        updateSheetOutputField(session, selectedField.id, {
                        sources: [{ sourceKey, field: fieldName }],
                        valueRule: { kind: "passthrough" },
                          type: meta?.type || selectedField.type,
                          alias:
                            selectedField.alias || meta?.alias || fieldName,
                      }),
                    );
                  }}
                  onFillByOriginChange={
                    fillByOrigin
                      ? (next) => {
                          onChange(
                              setSheetFieldByMatchStatus(
                                session,
                                selectedField.id,
                                next,
                              ),
                          );
                        }
                      : undefined
                  }
                  onAfterFillApply={
                    onAfterFillApply
                        ? () => onAfterFillApply(selectedField.id)
                      : undefined
                  }
                    onEditSave={(next) =>
                      onChange(
                        updateSheetOutputField(session, selectedField.id, {
                          name: next.name,
                          alias: next.alias,
                          description: next.description,
                        }),
                      )
                    }
                  />
                ) : (
                  <p className="text-[11px] text-zinc-400">
                    Select a mini-sheet column to fill By origin / From field.
                  </p>
                )}
              </div>
            ) : (
              <p className="text-[11px] leading-snug text-zinc-500">
                Match / Merge needs two or more sources. Add them in From Map
                Features.
              </p>
            )
          ) : null}

          {recipeTab === "polygon" ? (
            polygonAvailable ? (
              inspectingPolygon && selectedField?.valueRule?.kind === "spatial_within" ? (
                <div className="space-y-2">
                    <PolygonFillPolicyFields
                      overlapMode={selectedField.valueRule.overlapMode || "join"}
                      missMode={selectedField.valueRule.missMode || "label"}
                      onChange={(patch) =>
                        onChange(
                          setSheetSpatialWithinPolicy(
                            session,
                            selectedField.id,
                            patch,
                          ),
                        )
                      }
                    />
                </div>
              ) : (
                <div className="space-y-2">
                  <label className="block">
                    <span className={labelClass}>Column name</span>
                    <input
                      value={polyName}
                      onChange={(e) => setPolyName(e.target.value)}
                      placeholder="Name"
                      className={inputClass}
                    />
                  </label>
                  <div>
                    <span className={labelClass}>Polygon layer</span>
                    <HiddenScrollbarSelect
                      value={polyLayerValue}
                      emptyLabel={
                        polygonLayers.length
                          ? "Select layer"
                          : "No polygon layers"
                      }
                      options={polygonLayers.map((l) => ({
                        id: l.id,
                        label: layerLabel(l),
                      }))}
                      onChange={(next) => {
                        setPolyLayerId(next);
                        setPolyField("");
                      }}
                    />
                  </div>
                  <div>
                    <span className={labelClass}>Field to copy</span>
                    <HiddenScrollbarSelect
                      value={polyField}
                      emptyLabel={
                        polyFields.loading ? "Loading…" : "Select Field"
                      }
                      options={polyFields.fields.map((n) => ({
                        id: n,
                        label: n,
                      }))}
                      disabled={!polyLayerValue || polyFields.loading}
                      onChange={setPolyField}
                    />
                  </div>
                    <PolygonFillPolicyFields
                      overlapMode={polyOverlapMode}
                      missMode={polyMissMode}
                      onChange={(patch) => {
                        if (patch.overlapMode)
                          setPolyOverlapMode(patch.overlapMode);
                        if (patch.missMode) setPolyMissMode(patch.missMode);
                      }}
                    />
                  <div className="flex justify-end">
                    <button
                      type="button"
                      disabled={!polyLayerValue || !polyField}
                      className="rounded bg-[var(--accent)] px-2.5 py-1 text-[12px] font-semibold text-white disabled:opacity-40"
                      onClick={() => {
                        const picked = polygonLayers.find(
                          (l) => l.id === polyLayerValue,
                        );
                        const next = addSheetSpatialWithinField(session, {
                          name: polyName.trim() || polyField,
                          alias: polyName.trim() || polyField,
                          polygonLayerId: polyLayerValue,
                          nameField: polyField,
                          catalogLayerId: picked?.catalog_layer_id || undefined,
                          overlapMode: polyOverlapMode,
                          missMode: polyMissMode,
                        });
                        if (next === session) return;
                        onChange(next);
                        const last =
                          next.outputFields[next.outputFields.length - 1];
                        if (last) {
                          onSelectOutput(last.id);
                          onAfterFillApply?.(last.id);
                        }
                      }}
                    >
                      Add
                    </button>
                  </div>
                </div>
              )
            ) : (
              <p className="text-[11px] leading-snug text-zinc-500">
                From Polygon needs a source or at least one sheet column to
                locate against.
              </p>
            )
          ) : null}

          {recipeTab === "table" ? (
            inspectingTable && selectedField?.valueRule?.kind === "lookup" ? (
              <div>
                <p className="text-[13px] font-semibold text-zinc-800">
                  From Table
                </p>
                <p className="mt-1 text-[11px] leading-snug text-violet-800">
                  Copies{" "}
                  <span className="font-semibold">
                    {selectedField.valueRule.lookupValueField}
                  </span>{" "}
                  by matching{" "}
                  <span className="font-semibold">
                    {selectedField.valueRule.lookupKeyField}
                  </span>
                  . The sheet fills that column.
                </p>
              </div>
            ) : inspectingTable &&
              selectedField?.valueRule?.kind === "sheet_lookup" ? (
              <div>
                <p className="text-[13px] font-semibold text-zinc-800">
                  Sheet lookup
                </p>
                <p className="mt-1 text-[11px] leading-snug text-violet-800">
                  Copies{" "}
                  <span className="font-semibold">
                    {sheetColumnRef(
                      session,
                      selectedField.valueRule.valueFieldId,
                      selectedField.valueRule.sheetId,
                    ) || "the return column"}
                  </span>{" "}
                  by matching this sheet{" "}
                  <span className="font-semibold">
                    {sheetOutputFieldColumnLetter(
                      session,
                      selectedField.valueRule.rowKeyFieldId,
                    ) || "key"}
                  </span>{" "}
                  to{" "}
                  <span className="font-semibold">
                    {sheetColumnRef(
                      session,
                      selectedField.valueRule.keyFieldId,
                      selectedField.valueRule.sheetId,
                    ) || "the other sheet"}
                  </span>
                  .{" "}
                  {selectedField.valueRule.aggregate === "average"
                    ? "Several matches become the Average."
                    : selectedField.valueRule.aggregate === "join"
                      ? "Several matches are joined with commas."
                      : "Several matches keep the first value."}{" "}
                  The sheet fills that column. New sheet-to-sheet columns are
                  Operations → Cross Reference.
                </p>
              </div>
            ) : (
              <div>
                <p className="text-[13px] font-semibold text-zinc-800">
                  From Table
                </p>
                <p className="mt-1 text-[11px] leading-snug text-zinc-500">
                  Upload a CSV / Excel file or pick a clipped layer, then copy a
                  field onto matching names on this sheet. Sheet-to-sheet is
                  Operations → Cross Reference.
                </p>
                <label className="mt-3 block">
                  <span className={labelClass}>Column name</span>
                  <input
                    value={findName || tableName}
                    onChange={(e) => {
                      setFindName(e.target.value);
                      setTableName(e.target.value);
                    }}
                    placeholder="Average price"
                    className={inputClass}
                  />
                </label>
                <label className="mt-2 block">
                  <span className={labelClass}>Type</span>
                  <select
                    value={findType}
                    onChange={(e) =>
                      setFindType(e.target.value as SheetFieldType)
                    }
                    className={inputClass}
                  >
                    <option value="number">Number</option>
                    <option value="string">Text</option>
                    <option value="boolean">Yes / No</option>
                  </select>
                </label>
                <label className="mt-2 block">
                  <span className={labelClass}>This sheet key</span>
                  <select
                    value={tableRowKeyFieldId}
                    onChange={(e) => setTableRowKeyFieldId(e.target.value)}
                    className={inputClass}
                  >
                    <option value="">Select column</option>
                    {nameColumns.map((f) => (
                      <option key={f.id} value={f.id}>
                        {outputFieldOptionLabel(session, f)}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="mt-2 flex cursor-pointer items-center gap-1.5 rounded border border-dashed border-zinc-300 bg-zinc-50 px-2 py-1.5 text-[11px] font-semibold text-zinc-700 hover:bg-zinc-100">
                  <Upload
                    className="size-3.5 shrink-0"
                    strokeWidth={1.75}
                  />
                  {findBusy
                    ? "Reading…"
                    : findUpload
                      ? findUpload.filename
                      : "Upload CSV / Excel"}
                  <input
                    type="file"
                    accept=".csv,.tsv,.xlsx,.xls,text/csv"
                    className="sr-only"
                    disabled={findBusy}
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = "";
                      if (file) void onFindFile(file);
                    }}
                  />
                </label>
                {clippedLayers.length ? (
                  <div className="mt-2">
                    <span className={labelClass}>Or existing table</span>
                    <HiddenScrollbarSelect
                      value={findUpload ? "" : tableLayerId}
                      emptyLabel="Select dataset"
                      options={clippedLayers.map((l) => ({
                        id: l.id,
                        label: layerLabel(l),
                      }))}
                      onChange={(next) => {
                        setFindUpload(null);
                        setTableLayerId(next);
                        setTableKeyField("");
                        setTableValueField("");
                      }}
                    />
                  </div>
                ) : null}
                <label className="mt-2 block">
                  <span className={labelClass}>Match key in file</span>
                  <select
                    value={tableKeyField}
                    onChange={(e) => setTableKeyField(e.target.value)}
                    disabled={!findLookupFields.length}
                    className={`${inputClass} disabled:opacity-40`}
                  >
                    <option value="">
                      {tableFields.loading && !findUpload
                        ? "Loading…"
                        : "Select Field"}
                    </option>
                    {findLookupFields.map((n) => (
                      <option key={n} value={n}>
                        {n}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="mt-2 block">
                  <span className={labelClass}>Field to copy</span>
                  <select
                    value={tableValueField}
                    onChange={(e) => setTableValueField(e.target.value)}
                    disabled={!findLookupFields.length}
                    className={`${inputClass} disabled:opacity-40`}
                  >
                    <option value="">
                      {tableFields.loading && !findUpload
                        ? "Loading…"
                        : "Select Field"}
                    </option>
                    {findLookupFields.map((n) => (
                      <option key={n} value={n}>
                        {n}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="mt-2 block">
                  <span className={labelClass}>Source URL</span>
                  <input
                    value={findSourceUrl}
                    onChange={(e) => setFindSourceUrl(e.target.value)}
                    placeholder="https://www.eia.gov/… (optional)"
                    className={inputClass}
                  />
                </label>
                {findError ? (
                  <p className="mt-2 text-[11px] font-medium text-rose-600">
                    {findError}
                  </p>
                ) : null}
                <div className="mt-3 flex justify-end">
                  <button
                    type="button"
                    disabled={
                      findBusy ||
                      !tableRowKeyFieldId ||
                      !tableKeyField ||
                      !tableValueField ||
                      (!findUpload && !tableLayerId)
                    }
                    className="rounded bg-[var(--accent)] px-2.5 py-1 text-[12px] font-semibold text-white disabled:opacity-40"
                    onClick={() => void addFindFromTable()}
                  >
                    {findBusy ? "Adding…" : "Add"}
                  </button>
                </div>
              </div>
            )
          ) : null}

          {recipeTab === "find" ? (
            inspectingFind &&
            inspectingFindField?.valueRule?.kind === "find_metric" ? (
              <div>
                <p className="text-[11px] leading-snug text-zinc-500">
                  One question per name. Answer and Source sit beside the lookup
                  column.
                </p>
                <label className="mt-3 block">
                  <span className={labelClass}>Lookup column</span>
                  <select
                    value={inspectingFindField.valueRule.identityFieldId || ""}
                    onChange={(e) => {
                      const identityFieldId = e.target.value;
                      const next = updateSheetOutputField(
                        session,
                        inspectingFindField.id,
                        {
                          valueRule: mergeFindMetricRule(
                            inspectingFindField.valueRule,
                            { identityFieldId },
                          ),
                        },
                      );
                      onChange({
                        ...next,
                        findIdentityFieldId:
                          identityFieldId || next.findIdentityFieldId,
                      });
                    }}
                    className={inputClass}
                  >
                    <option value="">Select a column</option>
                    {nameColumns.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.alias || f.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="mt-2 block">
                  <span className={labelClass}>Question</span>
                  <textarea
                    value={inspectingFindField.valueRule.question}
                    rows={3}
                    onChange={(e) => {
                      const q = e.target.value.slice(0, 280);
                      if (!q.trim()) return;
                      onChange(
                        updateSheetOutputField(
                          session,
                          inspectingFindField.id,
                          {
                            valueRule: mergeFindMetricRule(
                              inspectingFindField.valueRule,
                              { question: q },
                            ),
                          },
                        ),
                      );
                    }}
                    className={inputClass}
                  />
                </label>
                <label className="mt-2 block">
                  <span className={labelClass}>Answer type</span>
                  <FindAnswerKindPicker
                    value={findAnswerKindFromField(inspectingFindField)}
                    onChange={(kind) => {
                      const type: SheetFieldType =
                        kind === "number"
                          ? "number"
                          : kind === "string"
                            ? "string"
                            : "boolean";
                      onChange(
                        updateSheetOutputField(
                          session,
                          inspectingFindField.id,
                          {
                            type,
                            valueRule: mergeFindMetricRule(
                              inspectingFindField.valueRule,
                              {
                                booleanFormat:
                                  type === "boolean"
                                    ? kind === "yes_no"
                                      ? "yes_no"
                                      : "true_false"
                                    : undefined,
                              },
                            ),
                          },
                        ),
                      );
                    }}
                  />
                </label>
                <label className="mt-2 block">
                  <span className={labelClass}>If not found</span>
                  <select
                    value={
                      inspectingFindField.valueRule.missMode === "empty"
                        ? "empty"
                        : (inspectingFindField.valueRule.missLabel || "").trim() ===
                            "Unknown"
                          ? "unknown"
                          : inspectingFindField.valueRule.missMode === "label" &&
                              inspectingFindField.valueRule.missLabel !==
                                undefined &&
                              inspectingFindField.valueRule.missLabel.trim() !==
                                SHEET_FIND_DEFAULT_MISS_LABEL
                            ? "custom"
                            : "not_found"
                    }
                    onChange={(e) => {
                      const choice = e.target.value as
                        | "empty"
                        | "not_found"
                        | "unknown"
                        | "custom";
                      onChange(
                        updateSheetOutputField(
                          session,
                          inspectingFindField.id,
                          {
                            valueRule: mergeFindMetricRule(
                              inspectingFindField.valueRule,
                              {
                                missMode: choice === "empty" ? "empty" : "label",
                                missLabel:
                                  choice === "unknown"
                                    ? "Unknown"
                                    : choice === "custom"
                                      ? ""
                                      : SHEET_FIND_DEFAULT_MISS_LABEL,
                              },
                            ),
                          },
                        ),
                      );
                    }}
                    className={inputClass}
                  >
                    <option value="empty">Leave empty</option>
                    <option value="not_found">Write “Not found”</option>
                    <option value="unknown">Write “Unknown”</option>
                    <option value="custom">Custom label</option>
                  </select>
                </label>
                {inspectingFindField.valueRule.missMode !== "empty" &&
                inspectingFindField.valueRule.missLabel !== undefined &&
                inspectingFindField.valueRule.missLabel.trim() !== "Unknown" &&
                inspectingFindField.valueRule.missLabel.trim() !==
                  SHEET_FIND_DEFAULT_MISS_LABEL ? (
                  <label className="mt-2 block">
                    <span className={labelClass}>Custom label</span>
                    <input
                      value={inspectingFindField.valueRule.missLabel || ""}
                      onChange={(e) => {
                        onChange(
                          updateSheetOutputField(
                            session,
                            inspectingFindField.id,
                            {
                              valueRule: mergeFindMetricRule(
                                inspectingFindField.valueRule,
                                {
                                  missMode: "label",
                                  missLabel: e.target.value.slice(0, 80),
                                },
                              ),
                            },
                          ),
                        );
                      }}
                      placeholder="Not found"
                      className={inputClass}
                    />
                  </label>
                ) : null}
                <FindRunButtons
                  onTest={() =>
                    onAfterFillApply?.(inspectingFindField.id, "test")
                  }
                  onRun={() =>
                    onAfterFillApply?.(inspectingFindField.id, "all")
                  }
                />
              </div>
            ) : (
              <div>
                <p className="text-[11px] leading-snug text-zinc-500">
                  For each name in that column, look up one question online.
                  Test 5 or Run inserts Answer and Source beside it.
                </p>
                <label className="mt-3 block">
                  <span className={labelClass}>Lookup column</span>
                  <select
                    value={
                      tableRowKeyFieldId ||
                      sheetFindLookupColumnId(selectedField)
                    }
                    onChange={(e) => setTableRowKeyFieldId(e.target.value)}
                    className={inputClass}
                  >
                    <option value="">Select a column first</option>
                    {nameColumns.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.alias || f.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="mt-2 block">
                  <span className={labelClass}>Question</span>
                  <textarea
                    value={findQuestion}
                    onChange={(e) => setFindQuestion(e.target.value)}
                    rows={3}
                    placeholder="Does this wastewater treatment facility have an anaerobic digester?"
                    className={inputClass}
                  />
                </label>
                <label className="mt-2 block">
                  <span className={labelClass}>Answer type</span>
                  <FindAnswerKindPicker
                    value={findAnswerKind}
                    onChange={setFindAnswerKind}
                  />
                </label>
                <label className="mt-2 block">
                  <span className={labelClass}>Answer column name</span>
                  <input
                    value={findName}
                    onChange={(e) => setFindName(e.target.value)}
                    placeholder="Anaerobic digester"
                    className={inputClass}
                  />
                </label>
                <label className="mt-2 block">
                  <span className={labelClass}>If not found</span>
                  <select
                    value={findMissChoice}
                    onChange={(e) =>
                      setFindMissChoice(
                        e.target.value as
                          | "empty"
                          | "not_found"
                          | "unknown"
                          | "custom",
                      )
                    }
                    className={inputClass}
                  >
                    <option value="empty">Leave empty</option>
                    <option value="not_found">Write “Not found”</option>
                    <option value="unknown">Write “Unknown”</option>
                    <option value="custom">Custom label</option>
                  </select>
                </label>
                {findMissChoice === "custom" ? (
                  <label className="mt-2 block">
                    <span className={labelClass}>Custom label</span>
                    <input
                      value={findMissCustom}
                      onChange={(e) => setFindMissCustom(e.target.value)}
                      placeholder="Not found"
                      className={inputClass}
                    />
                  </label>
                ) : null}
                {findError ? (
                  <p className="mt-2 text-[11px] font-medium text-rose-600">
                    {findError}
                  </p>
                ) : null}
                <FindRunButtons
                  disabled={
                    !findQuestion.trim() ||
                    !(
                      tableRowKeyFieldId ||
                      sheetFindLookupColumnId(selectedField)
                    )
                  }
                  onTest={() => addFindMetricColumn("test")}
                  onRun={() => addFindMetricColumn("all")}
                />
              </div>
            )
          ) : null}

          {recipeTab === "xy" ? (
            coordinatesAvailable ? (
              <div>
                <p className="text-[13px] font-semibold text-zinc-800">
                  Coordinates
                </p>
                <p className="mt-1 text-[11px] leading-snug text-zinc-500">
                  Geocode a name or address column into Latitude, Longitude,
                  and Address on the far right (Places, then Nominatim). Cap
                  80. Same as Toolbox → Find Coordinates.
                </p>
                <label className="mt-3 block">
                  <span className={labelClass}>Name / address column</span>
                  <select
                    value={locateFieldId}
                    onChange={(e) => setLocateFieldId(e.target.value)}
                    className={inputClass}
                  >
                    <option value="">Select column</option>
                    {locateNameColumns.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.alias || f.name}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="mt-3 flex justify-end">
                  <button
                    type="button"
                    disabled={!locateFieldId || !onLocateFromNameField}
                    className="rounded bg-[var(--accent)] px-2.5 py-1 text-[12px] font-semibold text-white disabled:opacity-40"
                    onClick={() => {
                      if (!locateFieldId) return;
                      onLocateFromNameField?.(locateFieldId);
                    }}
                  >
                    Locate
                  </button>
                </div>
              </div>
            ) : (
              <p className="text-[11px] leading-snug text-zinc-500">
                Coordinates needs a name or address column on this sheet.
              </p>
            )
          ) : null}
        </div>
      </aside>

      {layout === "pane" ? null : (
      <SheetMiniSheet
        session={session}
        selectedIds={selectedOutputIds}
        onSelect={(id, e) => {
          onSelectOutput(id, e);
          const field = session.outputFields.find((f) => f.id === id);
          inspectTab(recipeTabForField(session, field));
          if (field && recipeTabForField(session, field) === "empty") {
            setEmptyName(field.alias || field.name);
            setEmptyType(
              field.type === "number" || field.type === "boolean"
                ? field.type
                : "string",
            );
          }
        }}
        onReorder={(fromId, toId) =>
          onChange(reorderSheetOutputField(session, fromId, toId))
        }
        onRemoveSelected={removeSelectedColumns}
        onPadColumn={() => inspectTab("empty")}
      />
      )}
    </div>
  );
}
