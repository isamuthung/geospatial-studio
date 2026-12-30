"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ArrowLeftRight, Plus, RotateCcw } from "lucide-react";

import type { CorrelationResult } from "@/lib/correlation";
import { fieldLabel } from "@/lib/field-labels";
import { CardTemplateEditor } from "@/components/map/CardTemplateEditor";
import type { CardTemplate } from "@/lib/feature-card-template";
import type { LayerStyleSpec, SymbologyRenderMode } from "@/lib/symbology-schema";
import {
  DEFAULT_SIZE_MAX,
  DEFAULT_SIZE_MIN,
  parseSizeBreaks,
  sizesPointsByValue,
  suggestSizeBreaks,
} from "@/lib/point-size-by-value";
import {
  MIN_POINT_ICON_RADIUS,
  PLAIN_POINT_ICON_ID,
  applyOpacityToStyle,
  defaultLayerStyle,
  defaultSimpleForGeometry,
  effectivePointFillColor,
  effectiveStyleIconId,
  geometryKindLabel,
  iconIdUsesBadge,
  isPlainPointIconId,
  opacityFromStyle,
  pointIconBackground,
  resolvePointIconColors,
  styleGeometryFromLayerKind,
} from "@/lib/symbology-schema";
import { patternNeedsImage } from "@/lib/polygon-fills/map-pattern";
import {
  bivariatePresetById,
  defaultBivariateColors,
  quantileBreaks,
  type BivariatePaletteId,
} from "@/lib/bivariate";
import { isNumericColumn, toNumber } from "@/lib/chart-model";
import {
  assignDistinctColors,
  breaksFromClassBounds,
  classBoundsOverlapFlags,
  equalBreaks,
  equalDecimalClassBounds,
  equalIntegerClassBounds,
  filterExcludedValues,
  GRADUATED_CLASS_MAX,
  GRADUATED_CLASS_MIN,
  graduatedClassBounds,
  graduatedRangeLabels,
  suggestExcludeValues,
  suggestCategoricalField,
  uniqueFieldValues,
  resolveCategoricalColors,
  seedCategoricalValueStyles,
  glowIsAvailable,
} from "@/lib/layer-symbology";
import { BivariateCorrelationPanel } from "@/components/map/BivariateCorrelationPanel";
import { PalettePicker } from "@/components/ui/PalettePicker";
import {
  PointIconPicker,
  PolygonFillPicker,
} from "@/components/ui/StyleCatalogPicker";
import { pointColor, type PlatformPointIcon } from "@/lib/point-icons";
import {
  polygonFillColor,
  seedTextureValueFills,
} from "@/lib/polygon-fills";
import {
  FloatingPaneWindow,
  type FloatingPaneGeometry,
} from "@/components/workspace/FloatingPaneWindow";
import {
  PLATFORM_DEFAULTS,
  familyColors,
  findPalette,
  interpolationFor,
  platformAccentHex,
  sequentialColors,
} from "@/lib/color-system";

type LayerOption = {
  id: string;
  title: string;
  geometryKind?: string | null;
};

export type CorrelationActionPayload = CorrelationResult & {
  fieldX: string;
  fieldY: string;
  layerId: string;
  bivariateColors?: string[];
  bivariateClassesX?: number;
  bivariateClassesY?: number;
};

type GeojsonLike = {
  features?: { properties?: Record<string, unknown> | null }[];
};

type Props = {
  open: boolean;
  placement: "closed" | "floating" | "docked-tab" | "inline";
  geometry: FloatingPaneGeometry;
  style: LayerStyleSpec;
  layerTitle?: string;
  fields: string[];
  /** Catalog aliases keyed by raw field name. */
  fieldAliases?: Record<string, string> | null;
  /** When false, show raw field names. Default true. */
  useFieldAlias?: boolean;
  layers?: LayerOption[];
  actingLayerId?: string | null;
  onActingLayerChange?: (id: string | null) => void;
  onStyleChange: (s: LayerStyleSpec) => void;
  onGeometryChange: (g: FloatingPaneGeometry) => void;
  onClose: () => void;
  onDock?: () => void;
  geojson?: GeojsonLike | null;
  onSendCorrelationToDesign?: (payload: CorrelationActionPayload) => void;
  cardTemplate?: CardTemplate | null;
  cardTemplateSaving?: boolean;
  onCardTemplateChange?: (template: CardTemplate | null) => void;
};

const FIELD_CLASS =
  "no-spin mt-0.5 h-6 w-full rounded border-0 bg-zinc-100/80 px-1.5 text-[11px] text-zinc-800 outline-none transition focus:bg-white focus:ring-1 focus:ring-[var(--accent-ring)]";

const FIELD_CLASS_INLINE =
  "no-spin w-full rounded border-0 bg-zinc-100/80 px-2 py-1.5 text-[12px] text-zinc-800 outline-none transition focus:bg-white focus:ring-1 focus:ring-[var(--accent-ring)]";

const LABEL_CLASS = "block text-[11px] font-medium text-zinc-500";

type CategoricalSettings = NonNullable<LayerStyleSpec["categorical"]>;

function sizeSettings(cat?: Partial<CategoricalSettings>): Partial<CategoricalSettings> {
  return {
    sizeField: cat?.sizeField,
    sizeBreaks: cat?.sizeBreaks,
    sizeMin: cat?.sizeMin,
    sizeMax: cat?.sizeMax,
    sizeTitle: cat?.sizeTitle,
  };
}

/** Outline, opacity and size apply to every category, which each keep their own copy. */
function spreadToCategories(prev: LayerStyleSpec, next: LayerStyleSpec): LayerStyleSpec {
  const cat = next.categorical;
  if (cat?.assignment !== "custom" || !cat.valueStyles) return next;
  const keys = [
    "fillOpacity",
    "strokeColor",
    "strokeWidth",
    "strokeOpacity",
    "strokeEnabled",
    "radius",
  ] as const;
  const changed = Object.fromEntries(
    keys
      .filter((key) => next.simple[key] !== prev.simple[key])
      .map((key) => [key, next.simple[key]]),
  );
  if (!Object.keys(changed).length) return next;
  return {
    ...next,
    categorical: {
      ...cat,
      valueStyles: Object.fromEntries(
        Object.entries(cat.valueStyles).map(([name, st]) => [name, { ...st, ...changed }]),
      ),
    },
  };
}

/** Points colored by category can also be sized by a number. */
function SizeByControls({
  cat,
  fields,
  features,
  fieldAliases,
  useFieldAlias,
  onChange,
}: {
  cat?: CategoricalSettings;
  fields: string[];
  features?: { properties?: Record<string, unknown> | null }[] | null;
  fieldAliases?: Record<string, string> | null;
  useFieldAlias?: boolean;
  onChange: (patch: Partial<CategoricalSettings>) => void;
}) {
  const valuesOf = (field: string) =>
    (features || []).flatMap((f) => {
      const raw = f.properties?.[field];
      const n = raw == null || raw === "" || typeof raw === "boolean" ? NaN : Number(raw);
      return Number.isFinite(n) ? [n] : [];
    });
  const numberFields = useMemo(
    () =>
      fields.filter((field) =>
        (features || []).some((f) => typeof f.properties?.[field] === "number"),
      ),
    [fields, features],
  );
  const field = cat?.sizeField || "";
  const min = cat?.sizeMin ?? DEFAULT_SIZE_MIN;
  const max = cat?.sizeMax ?? DEFAULT_SIZE_MAX;
  if (!field && !numberFields.length) return null;
  return (
    <div className="col-span-2 grid grid-cols-2 items-start gap-x-4 gap-y-2">
      <div className={LABEL_CLASS}>
        <div className="flex items-center justify-between">
          Size By
          {field ? (
            <button
              type="button"
              className="text-[10px] text-zinc-500 hover:text-zinc-800"
              onClick={() => onChange({ sizeField: undefined, sizeBreaks: undefined, sizeTitle: undefined })}
            >
              Clear
            </button>
          ) : null}
        </div>
        <FieldSelect
          value={field}
          fields={numberFields}
          fieldAliases={fieldAliases}
          useFieldAlias={useFieldAlias}
          emptyLabel="One Size"
          onChange={(next) =>
            onChange({
              sizeField: next,
              sizeBreaks: suggestSizeBreaks(valuesOf(next)),
              sizeTitle: undefined,
            })
          }
        />
      </div>
      {field ? (
        <>
          <label className={LABEL_CLASS}>
            Size Classes
            <input
              key={`${field}:${cat?.sizeBreaks?.join()}`}
              defaultValue={cat?.sizeBreaks?.join(", ")}
              placeholder="10, 50, 200"
              title="Numbers where the next size starts"
              onBlur={(e) => {
                const sizeBreaks = parseSizeBreaks(e.target.value);
                if (sizeBreaks.length && sizeBreaks.join() !== cat?.sizeBreaks?.join()) {
                  onChange({ sizeBreaks });
                }
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") e.currentTarget.blur();
              }}
              className={FIELD_CLASS}
            />
          </label>
          <FieldRow label="Smallest" hint={`${min}`}>
            <input
              type="range"
              min={1}
              max={12}
              step={0.5}
              value={min}
              aria-label="Smallest dot"
              onChange={(e) => {
                const sizeMin = Number(e.target.value);
                onChange({ sizeMin, sizeMax: Math.max(max, sizeMin) });
              }}
              className="accent-range accent-range-fill w-full cursor-pointer"
            />
          </FieldRow>
          <FieldRow label="Largest" hint={`${max}`}>
            <input
              type="range"
              min={2}
              max={30}
              step={0.5}
              value={max}
              aria-label="Largest dot"
              onChange={(e) => {
                const sizeMax = Number(e.target.value);
                onChange({ sizeMax, sizeMin: Math.min(min, sizeMax) });
              }}
              className="accent-range accent-range-fill w-full cursor-pointer"
            />
          </FieldRow>
          <label className={`col-span-2 ${LABEL_CLASS}`}>
            Size Legend Title
            <input
              value={cat?.sizeTitle ?? ""}
              placeholder={fieldLabel(field, fieldAliases, { useAlias: useFieldAlias })}
              onChange={(e) => onChange({ sizeTitle: e.target.value })}
              className={FIELD_CLASS}
            />
          </label>
        </>
      ) : null}
    </div>
  );
}

function FieldSelect({
  value,
  fields,
  fieldAliases = null,
  useFieldAlias = true,
  onChange,
  emptyLabel = "Select Field…",
}: {
  value: string;
  fields: string[];
  fieldAliases?: Record<string, string> | null;
  useFieldAlias?: boolean;
  onChange: (field: string) => void;
  emptyLabel?: string;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const shown = value
    ? fieldLabel(value, fieldAliases, { useAlias: useFieldAlias })
    : emptyLabel;

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      const node = e.target as Node | null;
      if (node && rootRef.current?.contains(node)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div
      ref={rootRef}
      className="relative"
      onPointerDown={(e) => e.stopPropagation()}
    >
      <button
        type="button"
        className={`${FIELD_CLASS} flex items-center justify-between gap-1 text-left`}
        aria-expanded={open}
        aria-haspopup="listbox"
        onClick={() => setOpen((v) => !v)}
      >
        <span className="min-w-0 truncate">{shown}</span>
      </button>
      {open ? (
        <ul
          role="listbox"
          className="no-scrollbar absolute top-full right-0 left-0 z-[80] mt-0.5 max-h-44 overflow-y-auto rounded-md bg-white py-0.5 shadow-lg ring-1 ring-zinc-200/90"
        >
          {fields.map((f) => {
            const active = f === value;
            return (
              <li key={f}>
                <button
                  type="button"
                  role="option"
                  aria-selected={active}
                  className={`block w-full truncate px-1.5 py-1 text-left text-[10px] ${
                    active
                      ? "bg-[var(--accent)] text-white"
                      : "text-zinc-800 hover:bg-zinc-100"
                  }`}
                  onClick={() => {
                    onChange(f);
                    setOpen(false);
                  }}
                >
                  {fieldLabel(f, fieldAliases, { useAlias: useFieldAlias })}
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}

function CategoryIncludeList({
  names,
  excluded,
  colors,
  custom,
  onExcludedChange,
  onColorChange,
  labelFor,
  onLabelChange,
  onSaveLabels,
  labelsDirty = false,
}: {
  names: string[];
  excluded: string[];
  colors: Record<string, string>;
  custom: boolean;
  onExcludedChange: (next: string[]) => void;
  onColorChange: (name: string, color: string) => void;
  labelFor: (name: string) => string;
  onLabelChange: (name: string, value: string) => void;
  onSaveLabels: () => void;
  labelsDirty?: boolean;
}) {
  const [menu, setMenu] = useState(false);
  const skip = new Set(excluded.map((value) => value.trim().toLowerCase()));
  const included = (name: string) => !skip.has(name.trim().toLowerCase());
  const setOne = (name: string, on: boolean) => {
    if (on) {
      onExcludedChange(
        excluded.filter((value) => value.trim().toLowerCase() !== name.trim().toLowerCase()),
      );
      return;
    }
    if (included(name)) onExcludedChange([...excluded, name]);
  };
  return (
    <div className="col-span-2 overflow-hidden rounded-md border border-zinc-200 bg-zinc-50/60">
      <div className="flex items-center justify-between px-1.5 pt-1">
        {labelsDirty ? (
          <button
            type="button"
            onClick={onSaveLabels}
            className="rounded bg-zinc-900 px-2 py-0.5 text-[10px] font-medium text-white"
          >
            Save
          </button>
        ) : (
          <span />
        )}
        <div className="relative">
          <button
            type="button"
            className="rounded px-1.5 py-0.5 text-[10px] font-medium text-zinc-600 hover:bg-white"
            onClick={() => setMenu((open) => !open)}
          >
            Include
          </button>
          {menu ? (
            <ul className="absolute right-0 z-20 mt-0.5 w-28 rounded-md bg-white py-0.5 shadow-lg ring-1 ring-zinc-200">
              <li>
                <button
                  type="button"
                  className="block w-full px-2 py-1 text-left text-[10px] text-zinc-700 hover:bg-zinc-50"
                  onClick={() => {
                    onExcludedChange([]);
                    setMenu(false);
                  }}
                >
                  Select All
                </button>
              </li>
              <li>
                <button
                  type="button"
                  className="block w-full px-2 py-1 text-left text-[10px] text-zinc-700 hover:bg-zinc-50"
                  onClick={() => {
                    onExcludedChange(names);
                    setMenu(false);
                  }}
                >
                  Unselect All
                </button>
              </li>
            </ul>
          ) : null}
        </div>
      </div>
      <ul className="no-scrollbar max-h-52 space-y-0.5 overflow-y-auto px-1.5 py-1">
        {names.map((name) => {
          const on = included(name);
          return (
            <li
              key={name}
              className={`flex items-center gap-1.5 py-0.5 ${on ? "" : "opacity-40"}`}
            >
              <input
                type="checkbox"
                className="accent-check size-3.5 shrink-0"
                checked={on}
                aria-label={`Include ${name}`}
                onChange={(e) => setOne(name, e.target.checked)}
              />
              {custom && on ? (
                <ColorSwatch
                  value={colors[name] || "#d4d4d8"}
                  ariaLabel={`${name} color`}
                  showHex={false}
                  boxClass="h-5 w-5 shrink-0 cursor-pointer appearance-none rounded-sm border border-zinc-200/80 bg-transparent p-0 [&::-moz-color-swatch]:rounded-sm [&::-moz-color-swatch]:border-0 [&::-webkit-color-swatch-wrapper]:p-0 [&::-webkit-color-swatch]:rounded-sm [&::-webkit-color-swatch]:border-none"
                  onChange={(color) => onColorChange(name, color)}
                />
              ) : (
                <span
                  className="size-4 shrink-0 rounded-sm border border-zinc-200/80"
                  style={{
                    background: on ? colors[name] || "#d4d4d8" : "#e4e4e7",
                  }}
                />
              )}
              <input
                value={labelFor(name)}
                aria-label={`Label for ${name}`}
                onChange={(e) => onLabelChange(name, e.target.value)}
                className="min-w-0 flex-1 rounded border border-transparent bg-transparent px-1 py-0.5 text-[10px] text-zinc-800 outline-none focus:border-zinc-200 focus:bg-white"
              />
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function ClassCountInput({
  value,
  onCommit,
  disabled = false,
}: {
  value: number;
  onCommit: (n: number) => void;
  disabled?: boolean;
}) {
  const [focused, setFocused] = useState(false);
  const [draft, setDraft] = useState("");
  const shown = focused ? draft : String(value);
  return (
    <input
      type="text"
      inputMode="numeric"
      pattern="[0-9]*"
      aria-label="Classes"
      disabled={disabled}
      value={shown}
      onFocus={() => {
        setFocused(true);
        setDraft(String(value));
      }}
      onChange={(e) => {
        setDraft(e.target.value.replace(/[^\d]/g, "").slice(0, 2));
      }}
      onBlur={() => {
        setFocused(false);
        if (!draft) return;
        const n = Number.parseInt(draft, 10);
        if (!Number.isFinite(n)) return;
        onCommit(
          Math.min(GRADUATED_CLASS_MAX, Math.max(GRADUATED_CLASS_MIN, n)),
        );
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
      }}
      className={FIELD_CLASS}
    />
  );
}

/** Fixed label column so toggles / inputs / sliders share one vertical edge. */
const ROW_LABEL =
  "w-[4.5rem] shrink-0 text-[10px] font-medium leading-none text-zinc-500";

const ROW = "flex min-h-6 items-center gap-1.5";

const COLOR_SWATCH =
  "h-5 w-9 shrink-0 cursor-pointer appearance-none rounded-sm border border-zinc-200/80 bg-transparent p-0 [&::-moz-color-swatch]:rounded-sm [&::-moz-color-swatch]:border-0 [&::-webkit-color-swatch-wrapper]:p-0 [&::-webkit-color-swatch]:rounded-sm [&::-webkit-color-swatch]:border-none";
const COLOR_SWATCH_LG =
  "h-7 w-12 shrink-0 cursor-pointer appearance-none rounded-sm border border-zinc-200/80 bg-transparent p-0 [&::-moz-color-swatch]:rounded-sm [&::-moz-color-swatch]:border-0 [&::-webkit-color-swatch-wrapper]:p-0 [&::-webkit-color-swatch]:rounded-sm [&::-webkit-color-swatch]:border-none";

function FieldRow({
  label,
  hint,
  children,
  className = "",
  tight = false,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
  className?: string;
  /** Sit the control against the label instead of a fixed label column. */
  tight?: boolean;
}) {
  return (
    <div className={`${ROW} ${className}`}>
      <span className={tight ? "shrink-0 text-[10px] font-medium leading-none text-zinc-500" : ROW_LABEL}>
        {label}
        {hint ? (
          <span className="ml-1 font-normal text-zinc-400">{hint}</span>
        ) : null}
      </span>
      <div className={tight ? "shrink-0" : "min-w-0 flex-1"}>{children}</div>
    </div>
  );
}

const BIVARIATE_DISABLED_TITLE =
  "Bivariate requires a polygon layer with numeric fields";

const SYMBOLOGY_HELP = `Render methods
• Simple — one style for every feature
• Graduated — color or size by a numeric field, split into classes
• Distinct Hues — a different shade per unique name (or other field). Family auto-colors from one continuous hue; Custom maps each unique value’s fill and outline. Polygons can add a texture on top of that color.
• Graduated polygons — each class keeps its color, and can add its own texture tinted with that color. Points add an icon. Lines use the color as the stroke.
• Bivariate — two numeric fields on polygons (color matrix)

Graduated classification
• Jenks — natural breaks (clusters similar values)
• Quantile — equal feature count per class
• Equal — equal-width value ranges
• Defined — you set the breaks
• StdDev — classes around the mean`;

function ensureGraduated(
  g: LayerStyleSpec["graduated"] | undefined,
): NonNullable<LayerStyleSpec["graduated"]> {
  return (
    g || {
      field: "",
      method: "equal",
      classes: 5,
      channel: "color",
      palette: sequentialColors(PLATFORM_DEFAULTS.sequential, 5),
      paletteId: PLATFORM_DEFAULTS.sequential,
    }
  );
}

function fieldValues(
  geojson: GeojsonLike | null | undefined,
  field: string,
  excludeValues?: number[] | null,
): number[] {
  if (!field || !geojson?.features?.length) return [];
  const out: number[] = [];
  for (const f of geojson.features) {
    const n = toNumber(f.properties?.[field]);
    if (n != null) out.push(n);
  }
  return filterExcludedValues(out, excludeValues);
}

type DraftBound = { lo: string; hi: string };

function boundsToDraft(bounds: { lo: number; hi: number }[]): DraftBound[] {
  return bounds.map((b) => ({
    lo: Number.isFinite(b.lo) ? String(b.lo) : "",
    hi: Number.isFinite(b.hi) ? String(b.hi) : "",
  }));
}

/** Blank max means the class is that one value, not a range. */
function normalizeDraftBound(
  d: DraftBound,
): { lo: number; hi: number } | null {
  const loText = String(d.lo).trim();
  if (!loText) return null;
  const lo = Number(loText);
  if (!Number.isFinite(lo)) return null;
  const hiText = String(d.hi).trim();
  if (!hiText) return { lo, hi: lo };
  const hi = Number(hiText);
  if (!Number.isFinite(hi)) return null;
  return { lo, hi };
}

function parseDraftBounds(
  draft: DraftBound[],
): { lo: number; hi: number }[] | null {
  const out: { lo: number; hi: number }[] = [];
  for (const d of draft) {
    const parsed = normalizeDraftBound(d);
    if (!parsed) return null;
    out.push(parsed);
  }
  return out;
}

function draftOverlapFlags(draft: DraftBound[]): boolean[] {
  const parsed = draft.map(normalizeDraftBound);
  const flags = classBoundsOverlapFlags(
    parsed.map((b) => b ?? { lo: Number.NaN, hi: Number.NaN }),
  );
  return flags.map((flag, i) => {
    const loText = String(draft[i]?.lo ?? "").trim();
    if (!loText) return false;
    return parsed[i] == null || flag;
  });
}

function ReversePaletteButton({
  pressed,
  onClick,
}: {
  pressed: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      title="Reverse the color order"
      aria-label="Reverse colors"
      aria-pressed={pressed}
      onClick={onClick}
      className={`inline-flex h-6 cursor-pointer items-center gap-1 rounded px-1.5 text-[10px] font-medium transition ${
        pressed
          ? "bg-[var(--accent-soft)] text-[var(--accent)]"
          : "text-zinc-500 hover:bg-zinc-100 hover:text-zinc-800"
      }`}
    >
      <ArrowLeftRight className="size-3" strokeWidth={1.75} />
      Reverse
    </button>
  );
}

export function SymbologyPanel({
  open,
  placement,
  geometry,
  style,
  layerTitle,
  fields,
  fieldAliases = null,
  useFieldAlias = true,
  layers = [],
  actingLayerId = null,
  onActingLayerChange,
  onStyleChange,
  onGeometryChange,
  onClose,
  onDock,
  geojson = null,
  onSendCorrelationToDesign,
  cardTemplate = null,
  cardTemplateSaving = false,
  onCardTemplateChange,
}: Props) {
  const [showCard, setShowCard] = useState(false);
  const s = style || defaultLayerStyle();
  const [draftBounds, setDraftBounds] = useState<DraftBound[] | null>(null);
  const [excludeDraft, setExcludeDraft] = useState("");
  const labelScope = `${actingLayerId || ""}:${s.mode}`;
  const [labelDraftScope, setLabelDraftScope] = useState(labelScope);
  const [labelDrafts, setLabelDrafts] = useState<Record<string, string> | null>(
    null,
  );
  if (labelDraftScope !== labelScope) {
    setLabelDraftScope(labelScope);
    setLabelDrafts(null);
  }
  const acting =
    layers.find((l) => l.id === actingLayerId) ||
    (layerTitle ? { id: actingLayerId || "", title: layerTitle } : null);
  const detectedKind = acting?.geometryKind
    ? styleGeometryFromLayerKind(acting.geometryKind)
    : null;
  const isStrokeGeom = s.geometry === "line" || s.geometry === "boundary";
  const pointSym = pointSymbolKind(s.simple);
  const bivariateAllowed = s.geometry === "fill";
  const typeLabel = geometryKindLabel(s.geometry);
  const datasetName = (acting?.title || layerTitle || "Layer").trim() || "Layer";

  const graduated = ensureGraduated(s.graduated);
  const graduatedSample = (geojson?.features || [])
    .slice(0, 80)
    .map((feature) => feature.properties || {});
  const graduatedFieldIsText = Boolean(
    graduated.field &&
      graduatedSample.length &&
      !isNumericColumn(graduatedSample, graduated.field),
  );
  const categoryNames = graduatedFieldIsText
    ? uniqueFieldValues(
        geojson?.features,
        graduated.field || "",
        GRADUATED_CLASS_MAX,
      ).values
    : [];
  const excludeValues = (graduated.excludeValues || []).filter((n) =>
    Number.isFinite(n),
  );
  const classCount = categoryNames.length
    ? Math.min(GRADUATED_CLASS_MAX, categoryNames.length)
    : Math.min(
        GRADUATED_CLASS_MAX,
        Math.max(GRADUATED_CLASS_MIN, graduated.classes || 5),
      );
  const rampForCount = sequentialColors(
    graduated.paletteId || PLATFORM_DEFAULTS.sequential,
    classCount,
    GRADUATED_CLASS_MAX,
  );
  const orientedRamp = graduated.reversed
    ? [...rampForCount].reverse()
    : rampForCount;
  const palette = (
    graduated.palette?.length ? graduated.palette : orientedRamp
  ).slice(0, classCount);
  while (palette.length < classCount) {
    palette.push(orientedRamp[palette.length % orientedRamp.length]!);
  }
  const storedLabel = (index: number, fallback: string) => {
    const stored = graduated.labels;
    if (stored && index < stored.length && stored[index] != null) {
      return stored[index];
    }
    return fallback;
  };
  const classLabels = categoryNames.length
    ? categoryNames.map((name, i) => storedLabel(i, name))
    : Array.from({ length: classCount }, (_, i) => {
    const ranges = graduatedRangeLabels(
      fieldValues(geojson, graduated.field || "", excludeValues),
      classCount,
      graduated.breaks,
    );
    return storedLabel(i, ranges[i] || `Class ${i + 1}`);
  });
  const catField = s.categorical?.field || "";
  const catPaletteId =
    s.categorical?.paletteId || PLATFORM_DEFAULTS.sequential;
  const catAssignment =
    s.categorical?.assignment === "custom" ? "custom" : "family";
  const uniqueCat = uniqueFieldValues(geojson?.features, catField);
  const liveCatColors = resolveCategoricalColors(s, geojson?.features);
  const patchGraduated = (
    patch: Partial<NonNullable<LayerStyleSpec["graduated"]>>,
  ) => {
    onStyleChange({
      ...s,
      graduated: { ...ensureGraduated(s.graduated), ...patch },
    });
  };

  const recomputeGraduatedClasses = (
    field: string,
    classes: number,
    extra: Partial<NonNullable<LayerStyleSpec["graduated"]>> = {},
  ) => {
    const excludes =
      extra.excludeValues !== undefined
        ? extra.excludeValues || []
        : excludeValues;
    const vals = fieldValues(geojson, field, excludes);
    const sampleRows = (geojson?.features || [])
      .slice(0, 80)
      .map((feature) => feature.properties || {});
    const textField =
      Boolean(field) &&
      sampleRows.length > 0 &&
      !isNumericColumn(sampleRows, field);
    const names = textField
      ? uniqueFieldValues(geojson?.features, field, GRADUATED_CLASS_MAX).values
      : [];
    const numeric = !textField && vals.length > 0;
    const method = (extra.method || graduated.method || "equal") as NonNullable<
      LayerStyleSpec["graduated"]
    >["method"];
    const count = names.length ? names.length : classes;
    let classBounds: { lo: number; hi: number }[] | undefined;
    let breaks: number[] | undefined;
    if (numeric) {
      if (method === "equal") {
        classBounds = equalIntegerClassBounds(vals, classes);
        breaks = breaksFromClassBounds(classBounds, "exclusive");
      } else if (method === "quantile") {
        breaks = quantileBreaks(vals, classes);
        classBounds = equalDecimalClassBounds(vals, classes, breaks);
      } else {
        // jenks / stddev / defined — fall back to equal decimal until implemented
        breaks = equalBreaks(vals, classes);
        classBounds = equalDecimalClassBounds(vals, classes, breaks);
      }
    }
    const autoLabels = names.length
      ? names
      : numeric
        ? graduatedRangeLabels(vals, classes, breaks, {
            classBounds,
            wholeNumbers: method === "equal",
          })
        : Array.from({ length: classes }, (_, i) => `Class ${i + 1}`);
    const sameField = field === (graduated.field || "");
    const prior = sameField ? graduated.labels : undefined;
    const labels = Array.from({ length: count }, (_, i) =>
      prior && i < prior.length && prior[i] != null
        ? prior[i]
        : autoLabels[i] || `Class ${i + 1}`,
    );
    const reversed =
      extra.reversed !== undefined
        ? Boolean(extra.reversed)
        : Boolean(graduated.reversed);
    const paletteId =
      extra.paletteId ||
      graduated.paletteId ||
      PLATFORM_DEFAULTS.sequential;
    let palette = extra.palette;
    if (!palette) {
      palette = sequentialColors(paletteId, count, GRADUATED_CLASS_MAX);
      if (reversed) palette = [...palette].reverse();
    }
    setDraftBounds(null);
    patchGraduated({
      ...extra,
      palette,
      paletteId,
      reversed,
      field,
      classes: count,
      method,
      channel: names.length ? "color" : extra.channel || graduated.channel,
      breaks: names.length ? undefined : breaks,
      classBounds: names.length ? undefined : classBounds,
      valueClasses: names.length ? names : undefined,
      labels,
      excludeValues: excludes.length ? excludes : undefined,
      classFills: (extra.classFills !== undefined
        ? extra.classFills
        : graduated.classFills
      )?.slice(0, count),
    });
  };

  const classBounds = (() => {
    const stored = graduated.classBounds;
    if (stored?.length === classCount) return stored;
    const vals = fieldValues(geojson, graduated.field || "", excludeValues);
    if (!vals.length) {
      return Array.from({ length: classCount }, (_, i) => ({
        lo: i,
        hi: i + 1,
      }));
    }
    if ((graduated.method || "equal") === "equal") {
      return equalIntegerClassBounds(vals, classCount);
    }
    return graduatedClassBounds(vals, classCount, graduated.breaks, stored);
  })();

  const editingBounds = draftBounds ?? boundsToDraft(classBounds);
  const overlapFlags = draftOverlapFlags(editingBounds);
  const parsedDraft = parseDraftBounds(editingBounds);
  const boundsDirty = draftBounds != null;
  const canSaveBounds =
    boundsDirty &&
    parsedDraft != null &&
    parsedDraft.length === classCount &&
    !overlapFlags.some(Boolean);

  const setDraftBound = (index: number, edge: "lo" | "hi", raw: string) => {
    setDraftBounds((prev) => {
      const base = prev ?? boundsToDraft(classBounds);
      return base.map((b, i) =>
        i === index ? { ...b, [edge]: raw } : { ...b },
      );
    });
  };

  const saveClassBounds = () => {
    if (!parsedDraft || overlapFlags.some(Boolean)) return;
    const breaks = breaksFromClassBounds(
      parsedDraft,
      (graduated.method || "equal") === "equal" ? "exclusive" : "shared",
    );
    patchGraduated({
      method: "defined",
      classBounds: parsedDraft,
      breaks,
    });
    setDraftBounds(null);
  };

  const categoryKey = categoryNames.join("\0");
  useEffect(() => {
    if (s.mode !== "graduated" || !graduated.field || !categoryNames.length) {
      return;
    }
    const stored = graduated.valueClasses || [];
    if (
      stored.length === categoryNames.length &&
      categoryNames.every((name, i) => stored[i] === name)
    ) {
      return;
    }
    const field = graduated.field;
    const count = categoryNames.length;
    const timer = window.setTimeout(() => {
      recomputeGraduatedClasses(field, count);
    }, 0);
    return () => window.clearTimeout(timer);
    // categoryKey stands in for the value list; recompute reads the live layer.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.mode, graduated.field, categoryKey, graduated.valueClasses]);

  // Persist integer equal bounds once so the map paint matches the class inputs.
  useEffect(() => {
    if (s.mode !== "graduated") return;
    if ((graduated.method || "equal") !== "equal") return;
    if (!graduated.field) return;
    if (graduated.valueClasses?.length || graduatedFieldIsText) return;
    if (graduated.classBounds?.length === classCount) return;
    const vals = fieldValues(geojson, graduated.field, excludeValues);
    if (!vals.length) return;
    const field = graduated.field;
    queueMicrotask(() =>
      recomputeGraduatedClasses(field, classCount, { method: "equal" }),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one-shot sync when bounds missing
  }, [
    s.mode,
    graduated.method,
    graduated.field,
    graduated.classBounds?.length,
    classCount,
    geojson,
  ]);

  // Drop local draft when committed classification inputs change from outside.
  const committedBoundsKey = `${graduated.field}|${graduated.method}|${classCount}|${excludeValues.join(",")}|${JSON.stringify(graduated.classBounds ?? null)}`;
  const [draftSyncKey, setDraftSyncKey] = useState(committedBoundsKey);
  if (draftSyncKey !== committedBoundsKey) {
    setDraftSyncKey(committedBoundsKey);
    if (draftBounds !== null) setDraftBounds(null);
  }

  const setExcludeValues = (next: number[]) => {
    const unique = [...new Set(next.filter((n) => Number.isFinite(n)))].sort(
      (a, b) => a - b,
    );
    recomputeGraduatedClasses(graduated.field || "", classCount, {
      excludeValues: unique,
      method: (graduated.method || "equal") === "defined"
        ? "equal"
        : graduated.method,
    });
  };

  const addExcludeValue = () => {
    const n = Number(excludeDraft.trim());
    if (!Number.isFinite(n)) return;
    if (excludeValues.includes(n)) {
      setExcludeDraft("");
      return;
    }
    setExcludeValues([...excludeValues, n]);
    setExcludeDraft("");
  };

  const rememberLabel = (key: string, value: string) => {
    setLabelDrafts((prev) => ({ ...(prev || {}), [key]: value }));
  };
  const commitClassLabel = (index: number, value: string) => {
    patchGraduated({
      labels: Array.from({ length: classCount }, (_, i) => {
        if (i === index) return value;
        const key = `g:${i}`;
        if (labelDrafts && key in labelDrafts) return labelDrafts[key]!;
        return graduated.labels?.[i] || "";
      }),
    });
    setLabelDrafts((prev) => {
      if (!prev || !(`g:${index}` in prev)) return prev;
      const next = { ...prev };
      delete next[`g:${index}`];
      return Object.keys(next).length ? next : null;
    });
  };
  const labelText = (key: string, committed: string) =>
    labelDrafts && key in labelDrafts ? labelDrafts[key]! : committed;
  const saveLabelDrafts = () => {
    const drafts = labelDrafts;
    if (!drafts) return;
    if (s.mode === "bivariate") {
      patchGraduated({
        ...(drafts.bx != null ? { bivariateLabelX: drafts.bx } : {}),
        ...(drafts.by != null ? { bivariateLabelY: drafts.by } : {}),
      });
    } else if (s.mode === "categorical") {
      const legendLabels = { ...(s.categorical?.legendLabels || {}) };
      for (const [key, value] of Object.entries(drafts)) {
        if (key.startsWith("c:")) legendLabels[key.slice(2)] = value;
      }
      applyCategorical({ legendLabels });
    } else if (s.mode === "graduated") {
      patchGraduated({
        labels: Array.from({ length: classCount }, (_, i) => {
          const key = `g:${i}`;
          return key in drafts ? drafts[key]! : graduated.labels?.[i] || "";
        }),
      });
    } else {
      patchGraduated({
        labels: [drafts["s:0"] ?? graduated.labels?.[0] ?? ""],
      });
    }
    setLabelDrafts(null);
  };

  const bx = Math.min(5, Math.max(2, graduated.bivariateClassesX || 3));
  const by = Math.min(5, Math.max(2, graduated.bivariateClassesY || 3));
  const fieldX = graduated.field || "";
  const fieldY = graduated.field2 || "";
  const bivariatePaletteId = (graduated.paletteId ||
    PLATFORM_DEFAULTS.bivariate) as BivariatePaletteId;
  const bivariateColors =
    graduated.bivariateColors?.length === bx * by
      ? graduated.bivariateColors
      : defaultBivariateColors(bx, by, bivariatePaletteId);

  const applyBivariate = (
    patch: Partial<NonNullable<LayerStyleSpec["graduated"]>> = {},
  ) => {
    const base = { ...ensureGraduated(s.graduated), ...patch };
    const classesX = Math.min(5, Math.max(2, base.bivariateClassesX || 3));
    const classesY = Math.min(5, Math.max(2, base.bivariateClassesY || 3));
    const paletteId = (base.paletteId ||
      PLATFORM_DEFAULTS.bivariate) as BivariatePaletteId;
    const colors =
      patch.bivariateColors?.length === classesX * classesY
        ? patch.bivariateColors
        : base.bivariateColors?.length === classesX * classesY &&
            !patch.bivariateClassesX &&
            !patch.bivariateClassesY &&
            !patch.paletteId
          ? base.bivariateColors
          : defaultBivariateColors(classesX, classesY, paletteId);

    let edgesX = base.bivariateEdgesX;
    let breaksY = base.bivariateBreaksY ?? base.bivariateEdgesY;
    let breaks = base.breaks;
    const fx = base.field || "";
    const fy = base.field2 || "";
    if (geojson && fx && fy) {
      edgesX = quantileBreaks(fieldValues(geojson, fx), classesX);
      breaksY = quantileBreaks(fieldValues(geojson, fy), classesY);
      breaks = edgesX;
    }

    onStyleChange({
      ...s,
      mode: "bivariate",
      renderMode: "bivariate",
      graduated: {
        ...base,
        channel: "color",
        method: "quantile",
        classes: classesX,
        bivariateClassesX: classesX,
        bivariateClassesY: classesY,
        paletteId,
        bivariateColors: colors,
        bivariateEdgesX: edgesX,
        bivariateEdgesY: breaksY,
        bivariateBreaksY: breaksY,
        breaks,
      },
      simple: {
        ...s.simple,
        fillOpacity: s.simple.fillOpacity ?? 0.5,
        ...(s.mode !== "bivariate" ? { strokeEnabled: true as const } : {}),
      },
    });
  };

  const applyBivariatePreset = (id: BivariatePaletteId) => {
    const preset = bivariatePresetById(id);
    applyBivariate({
      paletteId: id,
      bivariateColors: preset.colorsFor(bx, by),
    });
  };

  const applyCategorical = (
    patch: Partial<NonNullable<LayerStyleSpec["categorical"]>>,
  ) => {
    const paletteId =
      patch.paletteId !== undefined ? patch.paletteId : catPaletteId;
    const reversed =
      patch.reversed !== undefined
        ? Boolean(patch.reversed)
        : Boolean(s.categorical?.reversed);
    let field = patch.field !== undefined ? patch.field : catField;
    if (patch.field === undefined && !field && patch.paletteId !== undefined) {
      field = suggestCategoricalField(fields, geojson?.features);
    }
    const unique =
      field === catField
        ? uniqueCat
        : uniqueFieldValues(geojson?.features, field);
    const ramp = familyColors(paletteId, 5);
    const familyFill =
      ramp[Math.min(2, ramp.length - 1)] ||
      ramp[0] ||
      s.simple.fillColor ||
      platformAccentHex();
    const assignment =
      patch.assignment ??
      (s.categorical?.assignment === "custom" ? "custom" : "family");
    const fillKind =
      s.geometry === "fill"
        ? (patch.fillKind ??
          (s.categorical?.fillKind === "texture" ? "texture" : "color"))
        : "color";
    let valueFills =
      patch.valueFills !== undefined
        ? patch.valueFills
        : { ...(s.categorical?.valueFills || {}) };
    const familyRetint =
      fillKind !== "texture" &&
      assignment !== "custom" &&
      (patch.paletteId !== undefined ||
        patch.field !== undefined ||
        patch.reversed !== undefined ||
        patch.assignment === "family");
    let colors =
      patch.colors !== undefined
        ? patch.colors
        : familyRetint && field
          ? assignDistinctColors(unique.values, paletteId, reversed)
          : { ...(s.categorical?.colors || {}) };
    let valueStyles =
      patch.valueStyles !== undefined
        ? patch.valueStyles
        : { ...(s.categorical?.valueStyles || {}) };
    if (fillKind === "texture" && field) {
      const needsSeed =
        patch.fillKind === "texture" ||
        unique.values.some((name) => !valueFills[name]);
      if (needsSeed) valueFills = seedTextureValueFills(unique.values, valueFills);
    }
    if (fillKind !== "texture" && assignment === "custom" && field) {
      if (!Object.keys(colors).length) {
        colors = assignDistinctColors(unique.values, paletteId, reversed);
      }
      if (
        patch.assignment === "custom" ||
        patch.field !== undefined ||
        unique.values.some((name) => !valueStyles[name])
      ) {
        valueStyles = seedCategoricalValueStyles(
          unique.values,
          { ...assignDistinctColors(unique.values, paletteId, reversed), ...colors },
          s.simple,
          valueStyles,
        );
        colors = {
          ...colors,
          ...Object.fromEntries(
            unique.values.map((name) => [
              name,
              valueStyles[name]?.fillColor ||
                colors[name] ||
                familyFill,
            ]),
          ),
        };
      }
    }
    onStyleChange({
      ...s,
      mode: "categorical",
      renderMode: "categorical",
      simple:
        !field && patch.paletteId !== undefined
          ? { ...s.simple, fillColor: familyFill }
          : s.simple,
      categorical: {
        field,
        paletteId,
        reversed,
        colors,
        assignment,
        fillKind,
        valueFills: fillKind === "texture" ? valueFills : s.categorical?.valueFills,
        valueStyles,
        defaultColor:
          patch.defaultColor ||
          (familyRetint ? familyFill : s.categorical?.defaultColor) ||
          s.simple.fillColor ||
          platformAccentHex(),
        legendTitle:
          patch.legendTitle !== undefined
            ? patch.legendTitle
            : s.categorical?.legendTitle,
        legendTitleHidden:
          patch.legendTitleHidden !== undefined
            ? patch.legendTitleHidden
            : s.categorical?.legendTitleHidden,
        legendHidden:
          patch.legendHidden !== undefined
            ? patch.legendHidden
            : s.categorical?.legendHidden,
        legendLabels:
          patch.legendLabels !== undefined
            ? patch.legendLabels
            : s.categorical?.legendLabels,
        excludedValues:
          patch.excludedValues !== undefined
            ? patch.excludedValues
            : s.categorical?.excludedValues,
        ...sizeSettings({ ...s.categorical, ...patch }),
      },
    });
  };

  const enterMode = (mode: SymbologyRenderMode) => {
    if (mode === "bivariate") {
      if (!bivariateAllowed) return;
      applyBivariate({
        bivariateClassesX: graduated.bivariateClassesX || 3,
        bivariateClassesY: graduated.bivariateClassesY || 3,
        paletteId: graduated.paletteId || PLATFORM_DEFAULTS.bivariate,
      });
      return;
    }
    if (mode === "categorical") {
      const field =
        catField ||
        graduated.field ||
        suggestCategoricalField(fields, geojson?.features);
      const paletteId = catPaletteId;
      const unique = uniqueFieldValues(geojson?.features, field);
      const ramp = familyColors(paletteId, 5);
      const familyFill =
        ramp[Math.min(2, ramp.length - 1)] ||
        ramp[0] ||
        s.simple.fillColor ||
        platformAccentHex();
      onStyleChange({
        ...s,
        mode,
        renderMode: mode,
        simple: field ? s.simple : { ...s.simple, fillColor: familyFill },
        categorical: {
          field,
          paletteId,
          assignment: s.categorical?.assignment === "custom" ? "custom" : "family",
          valueStyles: s.categorical?.valueStyles,
          colors:
            s.categorical?.fillKind === "texture"
              ? s.categorical.colors || {}
              : s.categorical?.assignment === "custom" && s.categorical.colors
                ? s.categorical.colors
                : field
                  ? assignDistinctColors(unique.values, paletteId)
                  : {},
          fillKind:
            s.geometry === "fill" && s.categorical?.fillKind === "texture"
              ? "texture"
              : "color",
          valueFills: s.categorical?.valueFills,
          defaultColor:
            s.categorical?.defaultColor ||
            familyFill ||
            s.simple.fillColor ||
            platformAccentHex(),
          legendHidden: s.categorical?.legendHidden,
          ...sizeSettings(s.categorical),
        },
      });
      return;
    }
    onStyleChange({
      ...s,
      mode,
      renderMode: mode,
      graduated:
        mode === "graduated"
          ? {
              ...ensureGraduated(s.graduated),
              classes: s.graduated?.classes || 5,
              paletteId:
                s.graduated?.paletteId || PLATFORM_DEFAULTS.sequential,
              palette: s.graduated?.palette?.length
                ? s.graduated.palette
                : sequentialColors(
                    s.graduated?.paletteId || PLATFORM_DEFAULTS.sequential,
                    s.graduated?.classes || 5,
                    GRADUATED_CLASS_MAX,
                  ),
            }
          : s.graduated,
    });
  };

  const catColorsKey = uniqueCat.values.join("\0");
  useEffect(() => {
    if (s.mode !== "categorical" || !catField || !uniqueCat.values.length) {
      return;
    }
    if (catAssignment === "custom") {
      const missing = uniqueCat.values.some(
        (name) => !s.categorical?.valueStyles?.[name],
      );
      if (!missing) return;
      const timer = window.setTimeout(() => {
        applyCategorical({ assignment: "custom" });
      }, 0);
      return () => window.clearTimeout(timer);
    }
    const stored = s.categorical?.colors || {};
    const expected = assignDistinctColors(
      uniqueCat.values,
      catPaletteId,
      Boolean(s.categorical?.reversed),
    );
    const stale = uniqueCat.values.some((v) => stored[v] !== expected[v]);
    if (!stale) return;
    const timer = window.setTimeout(() => {
      applyCategorical({
        field: catField,
        paletteId: catPaletteId,
        colors: expected,
      });
    }, 0);
    return () => window.clearTimeout(timer);
  }, [
    s.mode,
    catAssignment,
    catField,
    catPaletteId,
    catColorsKey,
    s.categorical?.reversed,
  ]);

  const correlationPayload = (result: CorrelationResult): CorrelationActionPayload => ({
    ...result,
    fieldX,
    fieldY,
    layerId: actingLayerId || "",
    bivariateColors,
    bivariateClassesX: bx,
    bivariateClassesY: by,
  });

  const styleControls = (
    <div className="grid grid-cols-2 items-start gap-x-4 gap-y-2">
      <div className="col-span-2 flex flex-wrap items-center gap-1">
        <select
          value={s.mode === "bivariate" && !bivariateAllowed ? "simple" : s.mode}
          onChange={(e) => enterMode(e.target.value as SymbologyRenderMode)}
          className="h-6 w-[13rem] max-w-full cursor-pointer rounded border-0 bg-zinc-100/80 px-1.5 text-[11px] text-zinc-800 outline-none focus:ring-1 focus:ring-[var(--accent-ring)]"
          title={!bivariateAllowed ? BIVARIATE_DISABLED_TITLE : "Render"}
          aria-label="Render"
        >
          <option value="simple">Simple</option>
          <option value="graduated">Graduated</option>
          <option value="categorical">Distinct Hues</option>
          <option
            value="bivariate"
            disabled={!bivariateAllowed}
            title={!bivariateAllowed ? BIVARIATE_DISABLED_TITLE : undefined}
          >
            Bivariate
          </option>
        </select>
        {s.mode === "graduated" && !graduatedFieldIsText ? (
          <select
            value={graduated.method || "equal"}
            onChange={(e) => {
              const method = e.target.value as NonNullable<
                LayerStyleSpec["graduated"]
              >["method"];
              recomputeGraduatedClasses(graduated.field || "", classCount, {
                method,
              });
            }}
            className="h-6 max-w-[5.5rem] cursor-pointer rounded border-0 bg-zinc-100/80 px-1.5 text-[11px] text-zinc-800 outline-none focus:ring-1 focus:ring-[var(--accent-ring)]"
            title="Classification Method"
            aria-label="Method"
          >
            <option value="jenks">Jenks</option>
            <option value="quantile">Quantile</option>
            <option value="equal">Equal</option>
            <option value="defined">Defined</option>
            <option value="stddev">Std Dev</option>
          </select>
        ) : null}
        {!detectedKind ? (
          <select
            value={s.geometry}
            onChange={(e) => {
              const g = e.target.value as LayerStyleSpec["geometry"];
              onStyleChange({
                ...s,
                mode: "simple",
                renderMode: "simple",
                geometry: g,
                simple: defaultSimpleForGeometry(g),
                graduated: {
                  ...ensureGraduated(s.graduated),
                  channel: g === "circle" ? "radius" : "color",
                },
              });
            }}
            className="h-6 max-w-[5.5rem] cursor-pointer rounded border-0 bg-zinc-100/80 px-1.5 text-[11px] text-zinc-800 outline-none focus:ring-1 focus:ring-[var(--accent-ring)]"
            aria-label="Geometry"
          >
            <option value="circle">Point</option>
            <option value="line">Line</option>
            <option value="fill">Polygon</option>
            <option value="boundary">Boundary</option>
          </select>
        ) : null}
        {detectedKind && detectedKind !== s.geometry ? (
          <button
            type="button"
            className="cursor-pointer text-[10px] font-medium text-[var(--accent)] underline"
            onClick={() =>
              onStyleChange({
                ...s,
                mode: "simple",
                renderMode: "simple",
                geometry: detectedKind,
                simple: defaultSimpleForGeometry(detectedKind),
              })
            }
          >
            Use Detected
          </button>
        ) : null}
        <button
          type="button"
          title="Reset Style"
          onClick={() => onStyleChange(defaultLayerStyle(s.geometry))}
          className="ml-auto inline-flex h-6 shrink-0 cursor-pointer items-center gap-1 rounded px-1.5 text-[11px] font-medium text-zinc-600 transition hover:bg-[var(--accent-soft)] hover:text-[var(--accent)]"
        >
          <RotateCcw className="size-3" strokeWidth={1.75} />
          Reset
        </button>
      </div>

      {s.mode === "simple" ? (
        <div className="flex min-w-0 flex-col gap-1">
          {isStrokeGeom ? (
            <FieldRow label={s.geometry === "boundary" ? "Line" : "Line"} tight>
              <ColorSwatch
                value={s.simple.strokeColor}
                ariaLabel="Line color"
                onChange={(v) =>
                  onStyleChange({
                    ...s,
                    simple: { ...s.simple, strokeColor: v, fillColor: v },
                  })
                }
              />
            </FieldRow>
          ) : pointSym.showDisc || !pointSym.glyphId ? (
            <FieldRow label={pointSym.showDisc ? "Circle" : "Fill"} tight>
              <ColorSwatch
                value={
                  pointSym.showDisc
                    ? resolvePointIconColors(s.simple).disc
                    : effectivePointFillColor(s.simple)
                }
                ariaLabel={pointSym.showDisc ? "Circle fill" : "Fill"}
                onChange={(v) =>
                  onStyleChange({
                    ...s,
                    simple: {
                      ...s.simple,
                      fillColor: v,
                      iconColor: pointSym.showDisc
                        ? s.simple.iconColor ||
                          resolvePointIconColors(s.simple).glyph
                        : null,
                    },
                  })
                }
              />
            </FieldRow>
          ) : (
            <FieldRow label="Fill" tight>
              <ColorSwatch
                value={resolvePointIconColors(s.simple).glyph}
                ariaLabel="Shape fill"
                onChange={(v) =>
                  onStyleChange({
                    ...s,
                    simple: {
                      ...s.simple,
                      fillColor: v,
                      iconColor: v,
                    },
                  })
                }
              />
            </FieldRow>
          )}
          <AppearanceControls
            style={s}
            onStyleChange={onStyleChange}
            part="fill"
          />
        </div>
      ) : null}

      {s.mode === "simple" ? (
        <div className="flex min-w-0 flex-col gap-1">
          <AppearanceControls
            style={s}
            onStyleChange={onStyleChange}
            part="outline"
          />
        </div>
      ) : null}

      {s.mode === "graduated" ? (
        <div className="col-span-2 grid grid-cols-2 items-start gap-x-4 gap-y-2">
          <div className="col-span-2 grid grid-cols-2 items-start gap-1.5">
            <label className={LABEL_CLASS}>
              Field
              <FieldSelect
                value={
                  graduated.field && fields.includes(graduated.field)
                    ? graduated.field
                    : ""
                }
                fields={fields}
                fieldAliases={fieldAliases}
                useFieldAlias={useFieldAlias}
                onChange={(field) =>
                  recomputeGraduatedClasses(field, classCount)
                }
              />
            </label>
            <label className={LABEL_CLASS}>
              Classes
              <ClassCountInput
                value={classCount}
                disabled={graduatedFieldIsText}
                onCommit={(next) => {
                  recomputeGraduatedClasses(graduated.field || "", next);
                }}
              />
            </label>
            {classCount > 12 &&
            interpolationFor(findPalette(graduated.paletteId)) === "spectral" ? (
              <p className="text-[9px] text-zinc-500">
                More than 12 classes on a multi-hue ramp can look muddy.
              </p>
            ) : null}
            <label className={LABEL_CLASS}>
              Channel
              <select
                value={
                  s.geometry === "circle"
                    ? graduated.channel || "color"
                    : "color"
                }
                onChange={(e) =>
                  patchGraduated({
                    channel: e.target.value as "color" | "radius" | "both",
                  })
                }
                className={FIELD_CLASS}
                disabled={s.geometry !== "circle"}
              >
                <option value="color">Color</option>
                {s.geometry === "circle" ? (
                  <>
                    <option value="radius">Size</option>
                    <option value="both">Both</option>
                  </>
                ) : null}
              </select>
            </label>
            <div className="flex min-w-0 flex-col gap-1">
              <AppearanceControls
                style={s}
                onStyleChange={onStyleChange}
                graduated={graduated}
                onGraduatedPatch={patchGraduated}
                showPolygonFill={false}
                part="outline"
              />
            </div>
          </div>

          <div className="flex min-w-0 flex-col gap-1">
            <AppearanceControls
              style={s}
              onStyleChange={onStyleChange}
              graduated={graduated}
              onGraduatedPatch={patchGraduated}
              showPolygonFill={false}
              part="fill"
            />
            <div className="min-w-0 space-y-1">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[11px] font-medium text-zinc-500">Palette</p>
                <ReversePaletteButton
                  pressed={Boolean(graduated.reversed)}
                  onClick={() =>
                    patchGraduated({
                      reversed: !graduated.reversed,
                      palette: [...palette].reverse(),
                    })
                  }
                />
              </div>
              <PalettePicker
                kind="sequential"
                value={graduated.paletteId || PLATFORM_DEFAULTS.sequential}
                featuredLimit={5}
                resolveColors={(p) =>
                  sequentialColors(p.id, classCount, GRADUATED_CLASS_MAX)
                }
                onChange={(id, colors) =>
                  patchGraduated({
                    paletteId: id,
                    palette: graduated.reversed
                      ? [...colors].reverse()
                      : colors,
                  })
                }
              />
            </div>
          </div>

          {!graduatedFieldIsText ? (
          <div className="col-span-2 flex flex-wrap items-center gap-1">
            {true ? (
            <button
              type="button"
              title="Add Class"
              className="inline-flex h-6 cursor-pointer items-center gap-1 rounded px-1.5 text-[10px] font-medium text-zinc-600 transition hover:bg-[var(--accent-soft)] hover:text-[var(--accent)]"
              onClick={() => {
                const next = Math.min(GRADUATED_CLASS_MAX, classCount + 1);
                recomputeGraduatedClasses(graduated.field || "", next);
              }}
            >
              <Plus className="size-3" strokeWidth={1.75} />
              Add Class
            </button>
            ) : null}
          </div>
          ) : null}

          {!graduatedFieldIsText ? (
          <div className="col-span-2 space-y-1.5 rounded-md border border-zinc-100 bg-zinc-50/70 px-2 py-2">
            <div className="flex flex-wrap items-center gap-1">
            <span className="text-[10px] font-medium tracking-wide text-zinc-500 uppercase">
              Exclude
            </span>
              {excludeValues.map((v) => (
                <button
                  key={`ex-${v}`}
                  type="button"
                  title="Remove exclude"
                  onClick={() =>
                    setExcludeValues(excludeValues.filter((x) => x !== v))
                  }
                  className="inline-flex items-center gap-0.5 rounded-full border border-zinc-200 bg-white px-1.5 py-0.5 text-[10px] tabular-nums text-zinc-700 hover:border-red-200 hover:text-red-700"
                >
                  {v}
                  <span aria-hidden>×</span>
                </button>
              ))}
              <input
                type="number"
                value={excludeDraft}
                onChange={(e) => setExcludeDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    addExcludeValue();
                  }
                }}
                placeholder="−999"
                className="w-[4.5rem] rounded border border-zinc-200 bg-white px-1 py-0.5 text-[10px] tabular-nums outline-none focus:ring-1 focus:ring-[var(--accent-ring)]"
                aria-label="Add exclude value"
              />
              <button
                type="button"
                className="rounded border border-zinc-200 bg-white px-1.5 py-0.5 text-[10px] font-medium text-zinc-600 hover:bg-zinc-100"
                onClick={addExcludeValue}
              >
                Add
              </button>
              <button
                type="button"
                className="text-[10px] font-medium text-[var(--accent)] hover:underline disabled:opacity-40"
                disabled={!graduated.field}
                onClick={() => {
                  const raw = fieldValues(geojson, graduated.field || "");
                  const suggested = suggestExcludeValues(raw);
                  if (!suggested.length) return;
                  setExcludeValues([
                    ...new Set([...excludeValues, ...suggested]),
                  ]);
                }}
              >
                Suggest
              </button>
            </div>
          </div>
          ) : null}

          {true ? (
          <div className="col-span-2 space-y-2">
          <ul className="space-y-0.5">
            {palette.map((color, i) => {
              const bound = editingBounds[i] || { lo: "", hi: "" };
              const overlap = overlapFlags[i];
              return (
                <li
                  key={`class-${i}`}
                  className={`flex flex-wrap items-center gap-2 rounded px-1 py-1.5 ${
                    overlap
                      ? "bg-amber-50 ring-1 ring-amber-300/80"
                      : "hover:bg-zinc-50"
                  }`}
                  title={
                    overlap
                      ? "This class overlaps a neighbor — adjust min/max"
                      : undefined
                  }
                >
                  <ColorSwatch
                    value={color}
                    ariaLabel={`${classLabels[i]} color`}
                    showHex={false}
                    boxClass={COLOR_SWATCH_LG}
                    onChange={(v) => {
                      const next = [...palette];
                      next[i] = v;
                      patchGraduated({ palette: next });
                    }}
                  />
                  <input
                    type="text"
                    value={labelText(`g:${i}`, classLabels[i] || "")}
                    placeholder={classLabels[i] || "Label"}
                    aria-label={`Class ${i + 1} label`}
                    onChange={(e) => commitClassLabel(i, e.target.value)}
                    className="min-w-0 w-24 flex-1 rounded border border-transparent bg-transparent px-1.5 py-1 text-[12px] text-zinc-600 outline-none hover:border-zinc-200 focus:border-zinc-300 focus:bg-white focus:text-zinc-800"
                  />
                  {graduatedFieldIsText ? null : (
                  <div
                    className={`flex min-w-0 items-center gap-1 rounded border bg-white px-1 py-0.5 ${
                      overlap ? "border-amber-300" : "border-zinc-200"
                    }`}
                  >
                    <input
                      type="text"
                      inputMode="decimal"
                      value={bound.lo}
                      aria-label={`Class ${i + 1} min`}
                      onChange={(e) => setDraftBound(i, "lo", e.target.value)}
                      className={`w-[4.5rem] rounded px-1 py-0.5 text-[12px] tabular-nums outline-none focus:ring-1 focus:ring-[var(--accent-ring)] ${
                        overlap
                          ? "bg-amber-50 text-amber-950"
                          : "bg-transparent text-zinc-800"
                      }`}
                    />
                    <span className="text-[11px] text-zinc-400">–</span>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={bound.hi}
                      placeholder="Exact"
                      aria-label={`Class ${i + 1} max, optional`}
                      onChange={(e) => setDraftBound(i, "hi", e.target.value)}
                      className={`w-[4.5rem] rounded px-1 py-0.5 text-[12px] tabular-nums outline-none placeholder:text-zinc-400 focus:ring-1 focus:ring-[var(--accent-ring)] ${
                        overlap
                          ? "bg-amber-50 text-amber-950"
                          : "bg-transparent text-zinc-800"
                      }`}
                    />
                  </div>
                  )}
                  {overlap ? (
                    <span className="shrink-0 text-[9px] font-medium text-amber-700">
                      Overlap
                    </span>
                  ) : null}
                </li>
              );
            })}
          </ul>
          {graduatedFieldIsText ? null : (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              className="btn-accent disabled:opacity-40"
              disabled={!canSaveBounds}
              onClick={saveClassBounds}
            >
              Save Classes
            </button>
            {boundsDirty ? (
              <button
                type="button"
                className="rounded border border-zinc-200 bg-white px-2 py-1 text-[10px] font-medium text-zinc-600 hover:bg-zinc-50"
                onClick={() => setDraftBounds(null)}
              >
                Reset
              </button>
            ) : null}
            {boundsDirty && !canSaveBounds ? (
              <span className="text-[10px] text-amber-700">
                {parsedDraft == null
                  ? "Enter a value for every class. Max is optional."
                  : "Fix overlaps before saving"}
              </span>
            ) : boundsDirty ? (
              <span className="text-[10px] text-zinc-500">
                Map updates when you save
              </span>
            ) : null}
          </div>
          )}
          {!graduatedFieldIsText && overlapFlags.some(Boolean) ? (
            <p className="text-[10px] text-amber-700">
              Highlighted classes overlap. A class can be one value, or a range
              that meets the next one.
            </p>
          ) : null}
          </div>
          ) : null}

          {true ? (
            <div className="col-span-2 space-y-1.5">
              <div className="flex items-end gap-3">
                <label className="min-w-0 flex-1 text-[11px] font-medium text-zinc-500">
                  Legend Title
                  <input
                    value={graduated.legendTitle?.trim() || datasetName}
                    placeholder="Legend Title"
                    onChange={(e) =>
                      patchGraduated({ legendTitle: e.target.value })
                    }
                    className={FIELD_CLASS}
                  />
                </label>
                <label className="mb-1 flex shrink-0 cursor-pointer items-center gap-1.5 text-[11px] font-medium text-zinc-600">
                  <input
                    type="checkbox"
                    className="accent-check size-3.5"
                    checked={graduated.legendTitleHidden !== true}
                    onChange={(e) =>
                      patchGraduated({ legendTitleHidden: !e.target.checked })
                    }
                  />
                  Title
                </label>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      {s.mode === "bivariate" && bivariateAllowed ? (
        <div className="col-span-2 grid grid-cols-2 items-start gap-x-4 gap-y-2">
          <div className="col-span-2 grid grid-cols-2 items-end gap-1.5">
            <label className={LABEL_CLASS}>
              Field X
              <FieldSelect
                value={fieldX}
                fields={fields.filter((f) => f !== fieldY)}
                fieldAliases={fieldAliases}
                useFieldAlias={useFieldAlias}
                onChange={(field) => {
                  if (field && field === fieldY) {
                    applyBivariate({ field, field2: "" });
                    return;
                  }
                  applyBivariate({ field });
                }}
              />
            </label>
            <label className={LABEL_CLASS}>
              Field Y
              <FieldSelect
                value={fieldY}
                fields={fields.filter((f) => f !== fieldX)}
                fieldAliases={fieldAliases}
                useFieldAlias={useFieldAlias}
                onChange={(field) => {
                  if (field && field === fieldX) return;
                  applyBivariate({ field2: field });
                }}
              />
            </label>
            <label className={LABEL_CLASS}>
              Classes X
              <input
                type="number"
                min={2}
                max={5}
                value={bx}
                onChange={(e) =>
                  applyBivariate({
                    bivariateClassesX: Math.min(
                      5,
                      Math.max(2, Number(e.target.value) || 3),
                    ),
                  })
                }
                className={FIELD_CLASS}
              />
            </label>
            <label className={LABEL_CLASS}>
              Classes Y
              <input
                type="number"
                min={2}
                max={5}
                value={by}
                onChange={(e) =>
                  applyBivariate({
                    bivariateClassesY: Math.min(
                      5,
                      Math.max(2, Number(e.target.value) || 3),
                    ),
                  })
                }
                className={FIELD_CLASS}
              />
            </label>
          </div>

          <div className="flex min-w-0 flex-col gap-1">
            <AppearanceControls
              style={s}
              onStyleChange={(next) =>
                onStyleChange({
                  ...next,
                  mode: "bivariate",
                  renderMode: "bivariate",
                })
              }
              showPolygonFill={false}
              part="fill"
            />
          </div>
          <div className="flex min-w-0 flex-col gap-1">
            <AppearanceControls
              style={s}
              onStyleChange={(next) =>
                onStyleChange({
                  ...next,
                  mode: "bivariate",
                  renderMode: "bivariate",
                })
              }
              showPolygonFill={false}
              part="outline"
            />
          </div>
          <div className="col-span-2 grid grid-cols-2 items-start gap-x-4">
            <div className="min-w-0 space-y-1">
              <p className="text-[11px] font-medium text-zinc-500">Palette</p>
              <PalettePicker
                kind="bivariate"
                value={bivariatePaletteId}
                featuredLimit={5}
                resolveColors={(p) => defaultBivariateColors(bx, by, p.id)}
                onChange={(id) => applyBivariatePreset(id)}
              />
            </div>
            <BivariateGridPreview
              classesX={bx}
              classesY={by}
              colors={bivariateColors}
              showAxisLabels
              fieldX={
                fieldX
                  ? fieldLabel(fieldX, fieldAliases, { useAlias: useFieldAlias })
                  : "X"
              }
              fieldY={
                fieldY
                  ? fieldLabel(fieldY, fieldAliases, { useAlias: useFieldAlias })
                  : "Y"
              }
            />
          </div>

          {fieldX && fieldY ? (
            <BivariateCorrelationPanel
              fieldX={fieldX}
              fieldY={fieldY}
              layerId={actingLayerId || ""}
              classesX={bx}
              classesY={by}
              bivariateColors={bivariateColors}
              geojson={geojson}
              fieldAliases={fieldAliases}
              useFieldAlias={useFieldAlias}
              excludeValues={graduated.excludeValues}
              onBringToWorkspace={(result) =>
                onSendCorrelationToDesign?.(correlationPayload(result))
              }
            />
          ) : null}
        </div>
      ) : null}

      {s.mode === "categorical" ? (
        <div className="col-span-2 grid grid-cols-2 items-start gap-x-4 gap-y-2">
          {true ? (
          <>
          <label className={LABEL_CLASS}>
            Field
            <FieldSelect
              value={catField}
              fields={fields}
              fieldAliases={fieldAliases}
              useFieldAlias={useFieldAlias}
              onChange={(field) => {
                applyCategorical({ field, excludedValues: [] });
              }}
            />
          </label>
          <div>
            <div className="flex items-center justify-between gap-2">
              <p className={LABEL_CLASS}>Colors</p>
              <ReversePaletteButton
                pressed={Boolean(s.categorical?.reversed)}
                onClick={() => {
                  if (catAssignment === "custom") {
                    const names = uniqueCat.values;
                    const current = {
                      ...(s.categorical?.colors || liveCatColors),
                    };
                    const flipped = names
                      .map((name) => current[name] || liveCatColors[name] || "")
                      .reverse();
                    const colors = { ...current };
                    const valueStyles = {
                      ...(s.categorical?.valueStyles || {}),
                    };
                    names.forEach((name, index) => {
                      const color = flipped[index];
                      if (!color) return;
                      colors[name] = color;
                      if (valueStyles[name]) {
                        valueStyles[name] = {
                          ...valueStyles[name],
                          fillColor: color,
                        };
                      }
                    });
                    applyCategorical({
                      colors,
                      valueStyles,
                      reversed: !s.categorical?.reversed,
                    });
                    return;
                  }
                  applyCategorical({
                    reversed: !s.categorical?.reversed,
                  });
                }}
              />
            </div>
            <div className="mt-0.5 flex rounded-md bg-zinc-100 p-0.5">
              <button
                type="button"
                className={`min-w-0 flex-1 rounded px-2 py-1 text-[12px] font-medium ${
                  catAssignment === "family"
                    ? "bg-white text-zinc-800 shadow-sm"
                    : "text-zinc-500 hover:text-zinc-700"
                }`}
                onClick={() => applyCategorical({ assignment: "family" })}
              >
                Continuum
              </button>
              <button
                type="button"
                className={`min-w-0 flex-1 rounded px-2 py-1 text-[12px] font-medium ${
                  catAssignment === "custom"
                    ? "bg-white text-zinc-800 shadow-sm"
                    : "text-zinc-500 hover:text-zinc-700"
                }`}
                onClick={() => applyCategorical({ assignment: "custom" })}
              >
                Custom
              </button>
            </div>
          </div>
          </>
          ) : null}
          {catAssignment === "family" ? (
            <div className="col-span-2">
              <PalettePicker
                kind="sequential"
                value={catPaletteId}
                featuredLimit={5}
                resolveColors={(p) =>
                  familyColors(p.id, Math.max(uniqueCat.values.length, 5))
                }
                onChange={(id) => applyCategorical({ paletteId: id })}
              />
            </div>
          ) : null}
          {uniqueCat.values.length ? (
            <CategoryIncludeList
              names={uniqueCat.values}
              excluded={s.categorical?.excludedValues || []}
              colors={liveCatColors}
              custom={catAssignment === "custom"}
              labelFor={(name) =>
                labelText(
                  `c:${name}`,
                  s.categorical?.legendLabels?.[name]?.trim() || name,
                )
              }
              onLabelChange={(name, value) => rememberLabel(`c:${name}`, value)}
              onSaveLabels={saveLabelDrafts}
              labelsDirty={Boolean(labelDrafts)}
              onExcludedChange={(excludedValues) =>
                applyCategorical({ excludedValues })
              }
              onColorChange={(name, color) =>
                applyCategorical({
                  assignment: "custom",
                  colors: {
                    ...(s.categorical?.colors || liveCatColors),
                    [name]: color,
                  },
                  valueStyles: {
                    ...(s.categorical?.valueStyles || {}),
                    [name]: {
                      ...(s.categorical?.valueStyles?.[name] || {}),
                      fillColor: color,
                    },
                  },
                })
              }
            />
          ) : null}
          {s.geometry === "circle" ? (
            <SizeByControls
              cat={s.categorical}
              fields={fields}
              features={geojson?.features}
              fieldAliases={fieldAliases}
              useFieldAlias={useFieldAlias}
              onChange={applyCategorical}
            />
          ) : null}
          <div className="flex min-w-0 flex-col gap-1">
            <AppearanceControls
              style={s}
              onStyleChange={(next) => onStyleChange(spreadToCategories(s, next))}
              showPolygonFill={false}
              part="fill"
            />
          </div>
          <div className="flex min-w-0 flex-col gap-1">
            <AppearanceControls
              style={s}
              onStyleChange={(next) => onStyleChange(spreadToCategories(s, next))}
              showPolygonFill={false}
              part="outline"
            />
          </div>
        </div>
      ) : null}
    </div>
  );

  const legendControls = (
    <div className="space-y-2">
      {s.mode === "bivariate" ? (
        <>
          <div className="flex items-end gap-3">
            <label className="min-w-0 flex-1 text-[11px] font-medium text-zinc-500">
              Legend Title
              <input
                value={graduated.legendTitle?.trim() || datasetName}
                placeholder="Legend Title"
                onChange={(e) =>
                  applyBivariate({ legendTitle: e.target.value })
                }
                className={FIELD_CLASS}
              />
            </label>
            <label className="mb-1 flex shrink-0 cursor-pointer items-center gap-1.5 text-[11px] font-medium text-zinc-600">
              <input
                type="checkbox"
                className="accent-check size-3.5"
                checked={graduated.legendTitleHidden !== true}
                onChange={(e) =>
                  applyBivariate({ legendTitleHidden: !e.target.checked })
                }
              />
              Title
            </label>
          </div>
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] font-medium text-zinc-500">Labels</p>
            {labelDrafts ? (
              <button
                type="button"
                onClick={saveLabelDrafts}
                className="rounded bg-zinc-900 px-2 py-0.5 text-[10px] font-medium text-white"
              >
                Save
              </button>
            ) : null}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <label className="min-w-0 text-[10px] text-zinc-500">
              X
              <input
                value={labelText(
                  "bx",
                  graduated.bivariateLabelX?.trim() ||
                    (fieldX
                      ? fieldLabel(fieldX, fieldAliases, { useAlias: useFieldAlias })
                      : "X"),
                )}
                onChange={(e) => rememberLabel("bx", e.target.value)}
                className={FIELD_CLASS}
              />
            </label>
            <label className="min-w-0 text-[10px] text-zinc-500">
              Y
              <input
                value={labelText(
                  "by",
                  graduated.bivariateLabelY?.trim() ||
                    (fieldY
                      ? fieldLabel(fieldY, fieldAliases, { useAlias: useFieldAlias })
                      : "Y"),
                )}
                onChange={(e) => rememberLabel("by", e.target.value)}
                className={FIELD_CLASS}
              />
            </label>
          </div>
          <div className="rounded bg-zinc-50/80 px-1.5 py-1.5">
            <BivariateGridPreview
              classesX={bx}
              classesY={by}
              colors={bivariateColors}
              showAxisLabels
              fieldX={
                graduated.bivariateLabelX?.trim() ||
                (fieldX
                  ? fieldLabel(fieldX, fieldAliases, { useAlias: useFieldAlias })
                  : "X")
              }
              fieldY={
                graduated.bivariateLabelY?.trim() ||
                (fieldY
                  ? fieldLabel(fieldY, fieldAliases, { useAlias: useFieldAlias })
                  : "Y")
              }
            />
          </div>
        </>
      ) : (
        <>
          <div className="flex items-end gap-3">
            <label className="min-w-0 flex-1 text-[11px] font-medium text-zinc-500">
              Legend Title
              <input
                value={
                  s.mode === "categorical"
                    ? s.categorical?.legendTitle?.trim() || datasetName
                    : graduated.legendTitle?.trim() || datasetName
                }
                placeholder="Legend Title"
                onChange={(e) => {
                  if (s.mode === "categorical") {
                    applyCategorical({ legendTitle: e.target.value });
                    return;
                  }
                  patchGraduated({ legendTitle: e.target.value });
                }}
                className={FIELD_CLASS}
              />
            </label>
            <label className="mb-1 flex shrink-0 cursor-pointer items-center gap-1.5 text-[11px] font-medium text-zinc-600">
              <input
                type="checkbox"
                className="accent-check size-3.5"
                checked={
                  s.mode === "categorical"
                    ? s.categorical?.legendTitleHidden !== true
                    : graduated.legendTitleHidden !== true
                }
                onChange={(e) => {
                  const show = e.target.checked;
                  if (s.mode === "categorical") {
                    applyCategorical({ legendTitleHidden: !show });
                  } else {
                    patchGraduated({ legendTitleHidden: !show });
                  }
                }}
              />
              Title
            </label>
          </div>
          {s.mode === "categorical" ? null : (
            <>
              <div className="flex items-center justify-between gap-2">
                <p className="text-[11px] font-medium text-zinc-500">Labels</p>
                {labelDrafts ? (
                  <button
                    type="button"
                    onClick={saveLabelDrafts}
                    className="rounded bg-zinc-900 px-2 py-0.5 text-[10px] font-medium text-white"
                  >
                    Save
                  </button>
                ) : null}
              </div>
              <div className="rounded bg-zinc-50/80">
                <div className="flex items-center gap-1.5 px-1.5 py-1">
                  <span
                    className="size-3 shrink-0 rounded-sm"
                    style={{ background: s.simple.fillColor }}
                  />
                  <input
                    value={labelText(
                      "s:0",
                      graduated.labels?.[0]?.trim() ||
                        acting?.title ||
                        layerTitle ||
                        "Layer",
                    )}
                    aria-label="Legend label"
                    onChange={(e) => rememberLabel("s:0", e.target.value)}
                    className="min-w-0 flex-1 border-0 bg-transparent px-0 py-0 text-[10px] text-zinc-800 outline-none focus:ring-0"
                  />
                </div>
              </div>
            </>
          )}
        </>
      )}
    </div>
  );

  const body = (
    <div className="symbology-pane flex h-full min-h-0 bg-white text-[12px] text-zinc-800">
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex min-w-0 items-center gap-2 border-b border-zinc-100 px-2.5 py-1.5">
          {layers.length > 1 ? (
            <select
              value={
                actingLayerId && layers.some((l) => l.id === actingLayerId)
                  ? actingLayerId
                  : layers[0]?.id || ""
              }
              onChange={(e) => {
                const id = e.target.value;
                if (!id) return;
                onActingLayerChange?.(id);
              }}
              title={
                layers.find((l) => l.id === actingLayerId)?.title ||
                layerTitle ||
                undefined
              }
              aria-label="Layer"
              className="pane-acting-select min-w-0 flex-1 cursor-pointer truncate rounded border-0 bg-zinc-100/80 py-1 pl-2 text-[12px] text-zinc-800 outline-none focus:ring-1 focus:ring-[var(--accent-ring)]"
            >
              {layers.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.title}
                </option>
              ))}
            </select>
          ) : (
            <span className="min-w-0 flex-1 truncate text-[12px] font-medium text-zinc-800">
              {layers[0]?.title || layerTitle || "Layer"}
            </span>
          )}
          <span className="shrink-0 rounded bg-[var(--accent-soft)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--accent)] uppercase">
            {typeLabel}
          </span>
          {onCardTemplateChange ? (
            <button
              type="button"
              onClick={() => setShowCard((open) => !open)}
              className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium ${
                showCard
                  ? "bg-zinc-900 text-white"
                  : "bg-zinc-100 text-zinc-600"
              }`}
            >
              Card
            </button>
          ) : null}
        </div>

        <div className="no-scrollbar min-h-0 flex-1 overflow-auto px-2.5 py-2.5">
          {showCard && onCardTemplateChange ? (
            <CardTemplateEditor
              key={`${actingLayerId || "layer"}:${cardTemplate ? "set" : "default"}`}
              template={cardTemplate}
              fields={fields}
              saving={cardTemplateSaving}
              onSave={onCardTemplateChange}
            />
          ) : (
            styleControls
          )}
          {!showCard && s.mode !== "graduated" ? (
            <div className="mt-2">{legendControls}</div>
          ) : null}
        </div>
      </div>
    </div>
  );

  if (!open || placement === "closed") return null;

  if (placement === "docked-tab") {
    return <div className="h-full overflow-hidden">{body}</div>;
  }

  if (placement === "inline") {
    return (
      <div className="h-[min(70vh,520px)] min-h-[280px] overflow-hidden rounded-md border border-zinc-200">
        {body}
      </div>
    );
  }

  return (
    <FloatingPaneWindow
      title="Symbology"
      open
      geometry={geometry}
      onGeometryChange={onGeometryChange}
      onClose={onClose}
      onDock={onDock}
      paneId="symbology"
      minW={340}
      minH={260}
    >
      {body}
    </FloatingPaneWindow>
  );
}

function pointSymbolKind(simple: LayerStyleSpec["simple"]): {
  glyphId: string | null;
  usesBadge: boolean;
  showDisc: boolean;
} {
  const glyphId = effectiveStyleIconId(simple);
  const usesBadge = iconIdUsesBadge(simple.iconId);
  return {
    glyphId,
    usesBadge,
    showDisc: usesBadge && pointIconBackground(simple) === "circle",
  };
}

function applyPickedPointIcon(
  s: LayerStyleSpec,
  icon: PlatformPointIcon,
): LayerStyleSpec {
  if (isPlainPointIconId(icon.id)) {
    const leftoverWhite = (s.simple.fillColor || "").toLowerCase() === "#ffffff";
    const fill =
      s.simple.iconColor ||
      (!leftoverWhite && s.simple.fillColor
        ? s.simple.fillColor
        : pointColor(icon));
    return {
      ...s,
      simple: {
        ...s.simple,
        iconId: null,
        iconColor: null,
        iconBackground: undefined,
        fillColor: fill,
      },
    };
  }
  const shape = icon.group === "primitives";
  const alreadyBadge = iconIdUsesBadge(s.simple.iconId);
  return {
    ...s,
    simple: {
      ...s.simple,
      iconId: icon.id,
      iconColor: pointColor(icon),
      iconBackground: shape ? "none" : "circle",
      fillColor: shape
        ? pointColor(icon)
        : alreadyBadge
          ? s.simple.fillColor
          : "#ffffff",
      radius: Math.max(s.simple.radius ?? 5, MIN_POINT_ICON_RADIUS),
      strokeEnabled: shape ? false : s.simple.strokeEnabled,
    },
  };
}

function AppearanceControls({
  style,
  onStyleChange,
  graduated,
  onGraduatedPatch,
  showFillColor = false,
  showPolygonFill = true,
  part = "all",
}: {
  style: LayerStyleSpec;
  onStyleChange: (s: LayerStyleSpec) => void;
  graduated?: NonNullable<LayerStyleSpec["graduated"]>;
  onGraduatedPatch?: (
    patch: Partial<NonNullable<LayerStyleSpec["graduated"]>>,
  ) => void;
  showFillColor?: boolean;
  /** Layer-wide polygon fill. Off when textures are assigned per value or class. */
  showPolygonFill?: boolean;
  /** Fill is the inside color. Outline is the stroke. */
  part?: "fill" | "outline" | "all";
}) {
  const s = style;
  const isCircle = s.geometry === "circle";
  const isLine = s.geometry === "line" || s.geometry === "boundary";
  const channel = graduated?.channel || "color";
  const sizeByValue =
    isCircle &&
    Boolean(graduated) &&
    (channel === "radius" || channel === "both");
  const radius = s.simple.radius ?? 3.5;
  const strokeW = s.simple.strokeWidth ?? (isLine ? 1.5 : 0.75);
  const rMin = graduated?.radiusMin ?? 3;
  const rMax = graduated?.radiusMax ?? 12;

  const iconColors = resolvePointIconColors(s.simple);
  const iconBg = pointIconBackground(s.simple);
  const pointSym = pointSymbolKind(s.simple);
  const iconMin = pointSym.glyphId ? MIN_POINT_ICON_RADIUS : 0.5;
  const showFill = part !== "outline";
  const showOutline = part !== "fill";

  return (
    <>
      {showFill && isCircle ? (
        <>
          <FieldRow label="Icon" className="col-span-2">
            <PointIconPicker
              value={pointSym.glyphId ?? PLAIN_POINT_ICON_ID}
              onChange={(icon) => onStyleChange(applyPickedPointIcon(s, icon))}
            />
          </FieldRow>
          {pointSym.usesBadge ? (
            <>
              <FieldRow label="Background" className="col-span-2">
                <div className="flex min-w-0 w-full rounded-md border border-zinc-200">
                  {(
                    [
                      ["circle", "Circle"],
                      ["none", "Transparent"],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() =>
                        onStyleChange({
                          ...s,
                          simple: { ...s.simple, iconBackground: id },
                        })
                      }
                      className={`min-w-0 flex-1 px-2 py-1 text-center text-[12px] leading-tight ${
                        iconBg === id
                          ? "bg-zinc-900 text-white"
                          : "text-zinc-600 hover:bg-zinc-50"
                      } ${id === "circle" ? "rounded-l-[5px]" : "rounded-r-[5px]"}`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </FieldRow>
              <FieldRow label="Icon Color" className="col-span-2">
                <ColorSwatch
                  value={iconColors.glyph}
                  ariaLabel="Icon color"
                  onChange={(v) =>
                    onStyleChange({
                      ...s,
                      simple: { ...s.simple, iconColor: v },
                    })
                  }
                />
              </FieldRow>
            </>
          ) : null}
        </>
      ) : null}
      {showFill && showFillColor ? (
        <FieldRow label="Color" tight>
          <ColorSwatch
            value={s.simple.fillColor}
            ariaLabel="Fill color"
            onChange={(v) =>
              onStyleChange({
                ...s,
                simple: { ...s.simple, fillColor: v },
              })
            }
          />
        </FieldRow>
      ) : null}
      {showFill && s.geometry === "fill" && showPolygonFill ? (
        <div className="flex min-w-0 flex-col gap-1">
          <PolygonFillPicker
            kind="color"
            tint={s.simple.fillColor}
            onChange={(fill) =>
              onStyleChange({
                ...s,
                simple: {
                  ...s.simple,
                  fillColor: polygonFillColor(fill),
                },
              })
            }
          />
          <div className="min-w-0">
            <p className="mb-0.5 whitespace-nowrap text-[10px] font-medium leading-none text-zinc-500">
              Texture
            </p>
            <PolygonFillPicker
              kind="texture"
              tint={s.simple.fillColor}
              value={s.simple.fillPatternId}
              onClear={() =>
                onStyleChange({
                  ...s,
                  simple: { ...s.simple, fillPatternId: null },
                })
              }
              onChange={(fill) => {
                if (!patternNeedsImage(fill.pattern)) return;
                onStyleChange({
                  ...s,
                  simple: { ...s.simple, fillPatternId: fill.id },
                });
              }}
            />
          </div>
        </div>
      ) : null}
      {showFill ? (
      <FieldRow
        label="Opacity"
        hint={`${Math.round(opacityFromStyle(s) * 100)}%`}
      >
        <input
          type="range"
          min={0}
          max={1}
          step={0.05}
          value={opacityFromStyle(s)}
          onChange={(e) =>
            onStyleChange(applyOpacityToStyle(s, Number(e.target.value)))
          }
          className="accent-range accent-range-fill w-full cursor-pointer"
        />
      </FieldRow>
      ) : null}

      {showFill && sizeByValue && onGraduatedPatch ? (
        <>
          <FieldRow label="Min Size" hint={`${rMin}`}>
            <input
              type="range"
              min={pointSym.glyphId ? MIN_POINT_ICON_RADIUS : 1}
              max={24}
              step={0.5}
              value={rMin}
              onChange={(e) => {
                const next = Math.max(
                  iconMin,
                  Number(e.target.value) || 3,
                );
                onGraduatedPatch({
                  radiusMin: next,
                  radiusMax: Math.max(next, rMax),
                });
              }}
              className="accent-range accent-range-fill w-full cursor-pointer"
            />
          </FieldRow>
          <FieldRow label="Max Size" hint={`${rMax}`}>
            <input
              type="range"
              min={1}
              max={24}
              step={0.5}
              value={rMax}
              onChange={(e) => {
                const next = Math.max(0.5, Number(e.target.value) || 12);
                onGraduatedPatch({
                  radiusMax: Math.max(rMin, next),
                });
              }}
              className="accent-range accent-range-fill w-full cursor-pointer"
            />
          </FieldRow>
        </>
      ) : showFill && isCircle && !sizesPointsByValue(s) ? (
        <FieldRow
          label="Size"
          hint={`${pointSym.glyphId ? Math.max(radius, MIN_POINT_ICON_RADIUS) : radius}`}
        >
          <input
            type="range"
            min={pointSym.glyphId ? MIN_POINT_ICON_RADIUS : 1}
            max={24}
            step={0.5}
            value={
              pointSym.glyphId ? Math.max(radius, MIN_POINT_ICON_RADIUS) : radius
            }
            onChange={(e) =>
              onStyleChange({
                ...s,
                simple: {
                  ...s.simple,
                  radius: Math.max(
                    iconMin,
                    Number(e.target.value) || 3.5,
                  ),
                  radiusByZoom: undefined,
                },
              })
            }
            className="accent-range accent-range-fill w-full cursor-pointer"
          />
        </FieldRow>
      ) : null}

      {showOutline && isLine ? (
        <FieldRow
          label={s.geometry === "boundary" ? "Outline Width" : "Line Width"}
          hint={`${strokeW}`}
        >
          <input
            type="range"
            min={0.25}
            max={12}
            step={0.25}
            value={strokeW}
            onChange={(e) =>
              onStyleChange({
                ...s,
                simple: {
                  ...s.simple,
                  strokeWidth: Math.max(0, Number(e.target.value) || 1.5),
                  strokeEnabled: true,
                },
              })
            }
            className="accent-range accent-range-fill w-full cursor-pointer"
          />
        </FieldRow>
      ) : null}

      {showOutline && isCircle && (pointSym.showDisc || !pointSym.glyphId) ? (
        <>
          <FieldRow label="Outline">
            <ColorSwatch
              value={s.simple.strokeColor}
              ariaLabel="Point outline color"
              onChange={(v) =>
                onStyleChange({
                  ...s,
                  simple: {
                    ...s.simple,
                    strokeColor: v,
                    strokeEnabled: true,
                  },
                })
              }
            />
          </FieldRow>
          <FieldRow label="Outline Width" hint={`${strokeW}`}>
            <input
              type="range"
              min={0}
              max={4}
              step={0.25}
              value={strokeW}
              onChange={(e) =>
                onStyleChange({
                  ...s,
                  simple: {
                    ...s.simple,
                    strokeWidth: Math.max(0, Number(e.target.value) || 0),
                    strokeEnabled:
                      Number(e.target.value) > 0
                        ? true
                        : s.simple.strokeEnabled,
                  },
                })
              }
              className="accent-range accent-range-fill w-full cursor-pointer"
            />
          </FieldRow>
        </>
      ) : null}

      {showOutline && s.geometry === "fill" ? (
        <div className="col-span-2">
          <OutlineControls style={s} onStyleChange={onStyleChange} />
        </div>
      ) : null}

      {showOutline && glowIsAvailable() ? (
        <div className="col-span-2">
          <GlowControls style={s} onStyleChange={onStyleChange} />
        </div>
      ) : null}
    </>
  );
}

function OutlineControls({
  style: s,
  onStyleChange,
}: {
  style: LayerStyleSpec;
  onStyleChange: (s: LayerStyleSpec) => void;
}) {
  return (
    <div className="space-y-1.5 rounded bg-zinc-50/80 px-1.5 py-1.5">
      <label className="inline-flex cursor-pointer items-center gap-1.5 text-[12px] font-medium text-zinc-700">
        <input
          type="checkbox"
          className="accent-check size-3.5"
          checked={s.simple.strokeEnabled !== false}
          onChange={(e) =>
            onStyleChange({
              ...s,
              simple: {
                ...s.simple,
                strokeEnabled: e.target.checked,
              },
            })
          }
        />
        Outline
      </label>
      {s.simple.strokeEnabled !== false ? (
        <>
          <FieldRow label="Color">
            <ColorSwatch
              value={s.simple.strokeColor}
              ariaLabel="Outline color"
              onChange={(v) =>
                onStyleChange({
                  ...s,
                  simple: { ...s.simple, strokeColor: v },
                })
              }
            />
          </FieldRow>
          <FieldRow
            label="Opacity"
            hint={`${Math.round((s.simple.strokeOpacity ?? 0.75) * 100)}%`}
          >
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={s.simple.strokeOpacity}
              onChange={(e) =>
                onStyleChange({
                  ...s,
                  simple: {
                    ...s.simple,
                    strokeOpacity: Number(e.target.value),
                  },
                })
              }
              className="accent-range accent-range-fill w-full cursor-pointer"
            />
          </FieldRow>
          <FieldRow
            label="Width"
            hint={`${Number(s.simple.strokeWidth ?? 0.75)}`}
          >
            <input
              type="range"
              min={0.25}
              max={8}
              step={0.25}
              value={Math.max(
                0.25,
                Math.min(8, Number(s.simple.strokeWidth ?? 0.75) || 0.75),
              )}
              aria-label="Outline width"
              onChange={(e) => {
                const next = Math.max(0.25, Number(e.target.value) || 0.75);
                onStyleChange({
                  ...s,
                  simple: {
                    ...s.simple,
                    strokeWidth: next,
                    strokeEnabled: true,
                  },
                });
              }}
              className="accent-range accent-range-fill w-full cursor-pointer"
            />
          </FieldRow>
        </>
      ) : null}
    </div>
  );
}

function GlowControls({
  style: s,
  onStyleChange,
}: {
  style: LayerStyleSpec;
  onStyleChange: (s: LayerStyleSpec) => void;
}) {
  if (!glowIsAvailable()) {
    return null;
  }
  const on = s.simple.glowEnabled === true;
  const intensity = Math.max(
    0,
    Math.min(1, Number(s.simple.glowIntensity ?? 0.75) || 0),
  );
  const color =
    s.simple.glowColor || s.simple.strokeColor || s.simple.fillColor || "#93c5fd";
  const opacity = Math.max(
    0,
    Math.min(1, Number(s.simple.glowOpacity ?? 0.75) || 0),
  );
  return (
    <div className="space-y-1.5 rounded bg-zinc-50/80 px-1.5 py-1.5">
      <label className="inline-flex cursor-pointer items-center gap-1.5 text-[12px] font-medium text-zinc-700">
        <input
          type="checkbox"
          className="accent-check size-3.5"
          checked={on}
          onChange={(e) =>
            onStyleChange({
              ...s,
              simple: {
                ...s.simple,
                glowEnabled: e.target.checked,
                glowColor: s.simple.glowColor || color,
                glowIntensity: s.simple.glowIntensity ?? 0.75,
                glowOpacity: s.simple.glowOpacity ?? 0.75,
              },
            })
          }
        />
        Glow
      </label>
      {on ? (
        <>
          <FieldRow label="Color">
            <ColorSwatch
              value={color}
              ariaLabel="Glow color"
              onChange={(v) =>
                onStyleChange({
                  ...s,
                  simple: { ...s.simple, glowEnabled: true, glowColor: v },
                })
              }
            />
          </FieldRow>
          <FieldRow label="Opacity" hint={`${Math.round(opacity * 100)}%`}>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={opacity}
              aria-label="Glow opacity"
              onChange={(e) =>
                onStyleChange({
                  ...s,
                  simple: {
                    ...s.simple,
                    glowEnabled: true,
                    glowOpacity: Number(e.target.value),
                  },
                })
              }
              className="accent-range accent-range-fill w-full cursor-pointer"
            />
          </FieldRow>
          <FieldRow label="Extent" hint={`${Math.round(intensity * 100)}%`}>
            <input
              type="range"
              min={0.1}
              max={1}
              step={0.05}
              value={intensity}
              aria-label="Glow extent"
              onChange={(e) =>
                onStyleChange({
                  ...s,
                  simple: {
                    ...s.simple,
                    glowEnabled: true,
                    glowIntensity: Number(e.target.value),
                  },
                })
              }
              className="accent-range accent-range-fill w-full cursor-pointer"
            />
          </FieldRow>
        </>
      ) : null}
    </div>
  );
}

function BivariateGridPreview({
  classesX,
  classesY,
  colors,
  showAxisLabels = false,
  fieldX = "X",
  fieldY = "Y",
}: {
  classesX: number;
  classesY: number;
  colors: string[];
  showAxisLabels?: boolean;
  fieldX?: string;
  fieldY?: string;
}) {
  const cell = showAxisLabels ? 12 : 10;
  return (
    <div className="flex items-end gap-1">
      {showAxisLabels ? (
        <span
          className="mb-3 origin-bottom text-[8px] text-zinc-500"
          style={{ writingMode: "vertical-rl", transform: "rotate(180deg)" }}
        >
          ↑ {fieldY}
        </span>
      ) : null}
      <div>
        <div
          className="grid gap-px overflow-hidden rounded-sm"
          style={{
            gridTemplateColumns: `repeat(${classesX}, ${cell}px)`,
            gridTemplateRows: `repeat(${classesY}, ${cell}px)`,
          }}
        >
          {Array.from({ length: classesY }, (_, yi) =>
            Array.from({ length: classesX }, (_, xi) => {
              const y = classesY - 1 - yi;
              const idx = y * classesX + xi;
              return (
                <div
                  key={`${xi}-${yi}`}
                  style={{
                    width: cell,
                    height: cell,
                    background: colors[idx] || "#ccc",
                  }}
                />
              );
            }),
          )}
        </div>
        {showAxisLabels ? (
          <div className="mt-0.5 flex justify-between gap-2 text-[8px] text-zinc-500">
            <span>Low {fieldX}</span>
            <span>High {fieldX}</span>
          </div>
        ) : null}
      </div>
    </div>
  );
}

function colorInputValue(raw: string | undefined): string {
  const v = (raw || "").trim();
  if (/^#[0-9a-fA-F]{6}$/.test(v)) return v.toLowerCase();
  if (/^#[0-9a-fA-F]{3}$/.test(v)) {
    const r = v[1]!;
    const g = v[2]!;
    const b = v[3]!;
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
  }
  return "#000000";
}

/** Write the color while the picker is dragged, not only when it closes. */
function ColorSwatch({
  value,
  onChange,
  ariaLabel,
  showHex = true,
  boxClass,
}: {
  value: string;
  onChange: (v: string) => void;
  ariaLabel: string;
  showHex?: boolean;
  boxClass?: string;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const lastSentRef = useRef(colorInputValue(value));
  const frameRef = useRef(0);
  const display = draft ?? colorInputValue(value);

  useEffect(() => {
    lastSentRef.current = colorInputValue(value);
  }, [value]);

  useEffect(() => {
    return () => {
      if (frameRef.current) cancelAnimationFrame(frameRef.current);
    };
  }, []);

  const send = (raw: string) => {
    const next = colorInputValue(raw);
    if (next === lastSentRef.current) return;
    lastSentRef.current = next;
    onChange(next);
  };

  return (
    <div className="flex items-center gap-1.5">
      <input
        ref={inputRef}
        type="color"
        value={display}
        aria-label={ariaLabel}
        onInput={(e) => {
          const raw = e.currentTarget.value;
          setDraft(raw);
          if (frameRef.current) return;
          frameRef.current = requestAnimationFrame(() => {
            frameRef.current = 0;
            send(inputRef.current?.value || raw);
          });
        }}
        onBlur={() => {
          if (frameRef.current) cancelAnimationFrame(frameRef.current);
          frameRef.current = 0;
          if (draft == null) return;
          send(draft);
          setDraft(null);
        }}
        className={boxClass || COLOR_SWATCH}
      />
      {showHex ? (
        <span className="font-mono text-[11px] tracking-tight text-zinc-400 tabular-nums">
          {display}
        </span>
      ) : null}
    </div>
  );
}

function ColorField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <FieldRow label={label}>
      <ColorSwatch value={value} ariaLabel={label} onChange={onChange} />
    </FieldRow>
  );
}
