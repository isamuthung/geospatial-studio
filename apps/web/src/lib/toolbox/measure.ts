/**
 * Calculate and Measure toolbox tools.
 * Calculate writes one measurement column at A on a single dataset.
 * Measure's two-dataset questions stay stubs in the pane.
 */

import type { ToolboxToolId } from "@/lib/toolbox/catalog";
import type { SpatialQuestionRun } from "@/lib/spatial-tools";

export const CALCULATE_TOOL_ID = "calculate" satisfies ToolboxToolId;

export type MeasureSystem = "imperial" | "metric";
export type AreaDisplayUnit = "ft2" | "acre" | "mi2" | "m2" | "ha" | "km2";
export type LengthDisplayUnit = "ft" | "mi" | "m" | "km";

export type SheetGeometryMeasure =
  | { kind: "area"; unit: AreaDisplayUnit }
  | { kind: "length"; unit: LengthDisplayUnit }
  | { kind: "perimeter"; unit: LengthDisplayUnit };

const SQM_PER_SQFT = 0.3048 ** 2;
const SQFT_PER_SQM = 1 / SQM_PER_SQFT;
const FT2_PER_ACRE = 43560;
const FT2_PER_MI2 = 5280 * 5280;
const M2_PER_HA = 10_000;
const M2_PER_KM2 = 1_000_000;
const FT_PER_MI = 5280;
const M_PER_KM = 1000;

const AREA_UNITS: Record<MeasureSystem, AreaDisplayUnit[]> = {
  imperial: ["ft2", "acre", "mi2"],
  metric: ["m2", "ha", "km2"],
};
const LENGTH_UNITS: Record<MeasureSystem, LengthDisplayUnit[]> = {
  imperial: ["ft", "mi"],
  metric: ["m", "km"],
};

export function areaDisplayUnits(system: MeasureSystem): AreaDisplayUnit[] {
  return AREA_UNITS[system];
}

export function lengthDisplayUnits(system: MeasureSystem): LengthDisplayUnit[] {
  return LENGTH_UNITS[system];
}

export function isAreaDisplayUnit(unit: string | undefined): unit is AreaDisplayUnit {
  return (
    unit === "ft2" ||
    unit === "acre" ||
    unit === "mi2" ||
    unit === "m2" ||
    unit === "ha" ||
    unit === "km2"
  );
}

export function isLengthDisplayUnit(unit: string | undefined): unit is LengthDisplayUnit {
  return unit === "ft" || unit === "mi" || unit === "m" || unit === "km";
}

export function suggestAreaUnit(
  squareFeet: number | null,
  squareMeters: number | null,
  system: MeasureSystem,
): AreaDisplayUnit {
  if (system === "metric") {
    const meters = squareMeters ?? (squareFeet == null ? null : squareFeet * SQM_PER_SQFT);
    if (meters == null || meters < M2_PER_HA) return "m2";
    if (meters < M2_PER_KM2) return "ha";
    return "km2";
  }
  const feet = squareFeet ?? (squareMeters == null ? null : squareMeters * SQFT_PER_SQM);
  if (feet == null || feet < FT2_PER_ACRE) return "ft2";
  if (feet < FT2_PER_MI2) return "acre";
  return "mi2";
}

export function suggestLengthUnit(
  feet: number | null,
  meters: number | null,
  system: MeasureSystem,
): LengthDisplayUnit {
  if (system === "metric") {
    const value = meters ?? (feet == null ? null : feet * 0.3048);
    if (value == null || value < M_PER_KM) return "m";
    return "km";
  }
  const value = feet ?? (meters == null ? null : meters / 0.3048);
  if (value == null || value < FT_PER_MI) return "ft";
  return "mi";
}

/** Convert a WGS84 area already measured in square feet and/or square meters. */
export function convertArea(
  squareFeet: number | null,
  squareMeters: number | null,
  unit: AreaDisplayUnit,
): number | null {
  const feet = squareFeet ?? (squareMeters == null ? null : squareMeters * SQFT_PER_SQM);
  const meters = squareMeters ?? (squareFeet == null ? null : squareFeet * SQM_PER_SQFT);
  if (unit === "ft2") return feet;
  if (unit === "acre") return feet == null ? null : feet / FT2_PER_ACRE;
  if (unit === "mi2") return feet == null ? null : feet / FT2_PER_MI2;
  if (unit === "m2") return meters;
  if (unit === "ha") return meters == null ? null : meters / M2_PER_HA;
  return meters == null ? null : meters / M2_PER_KM2;
}

/** Convert a WGS84 length already measured in feet and/or meters. */
export function convertLength(
  feet: number | null,
  meters: number | null,
  unit: LengthDisplayUnit,
): number | null {
  const imperial = feet ?? (meters == null ? null : meters / 0.3048);
  const metric = meters ?? (feet == null ? null : feet * 0.3048);
  if (unit === "ft") return imperial;
  if (unit === "mi") return imperial == null ? null : imperial / FT_PER_MI;
  if (unit === "m") return metric;
  return metric == null ? null : metric / M_PER_KM;
}

export function measureUnitChip(unit: AreaDisplayUnit | LengthDisplayUnit): string {
  switch (unit) {
    case "ft2":
      return "ft²";
    case "acre":
      return "Acres";
    case "mi2":
      return "mi²";
    case "m2":
      return "m²";
    case "ha":
      return "Hectares";
    case "km2":
      return "km²";
    case "ft":
      return "Feet";
    case "mi":
      return "Miles";
    case "m":
      return "Meters";
    case "km":
      return "Kilometers";
  }
}

export function geometryMeasureColumnLabel(spec: SheetGeometryMeasure): string {
  if (spec.kind === "area") {
    switch (spec.unit) {
      case "ft2":
        return "Square Feet";
      case "acre":
        return "Acres";
      case "mi2":
        return "Square Miles";
      case "m2":
        return "Square Meters";
      case "ha":
        return "Hectares";
      case "km2":
        return "Square Kilometers";
    }
  }
  const edge = spec.kind === "perimeter" ? "Perimeter" : "Length";
  return `${edge} (${measureUnitChip(spec.unit).toLowerCase()})`;
}

export type MeasureNumberFormat = "number" | "words" | "scientific";

const WORD_STEPS: [number, string][] = [
  [1e12, "trillion"],
  [1e9, "billion"],
  [1e6, "million"],
  [1e3, "thousand"],
];

const SUPER_DIGIT = ["⁰", "¹", "²", "³", "⁴", "⁵", "⁶", "⁷", "⁸", "⁹"];

function superscriptExponent(exponent: number): string {
  return String(exponent)
    .replace("-", "⁻")
    .replace(/\d/g, (digit) => SUPER_DIGIT[Number(digit)] ?? digit);
}

function plainMeasureDigits(abs: number): number {
  if (abs === 0) return 0;
  if (abs >= 100) return Number.isInteger(abs) ? 0 : 2;
  if (abs >= 1) return 2;
  return Math.min(6, Math.max(2, -Math.floor(Math.log10(abs)) + 2));
}

function formatPlainMeasure(value: number): string {
  if (!Number.isFinite(value)) return "";
  const digits = plainMeasureDigits(Math.abs(value));
  return value.toLocaleString(undefined, { maximumFractionDigits: digits });
}

/** 3.76 × 10⁻², including very small and very large measurements. */
export function formatScientificMeasure(value: number): string {
  if (!Number.isFinite(value)) return "";
  if (value === 0) return "0";
  const sign = value < 0 ? "−" : "";
  const [coeff, expRaw] = Math.abs(value).toExponential(2).split("e");
  const exponent = Number(expRaw);
  if (!Number.isFinite(exponent)) return formatPlainMeasure(value);
  return `${sign}${coeff} × 10${superscriptExponent(exponent)}`;
}

function formatWordAmount(value: number): { text: string; scaled: boolean; shown: number } {
  const abs = Math.abs(value);
  const sign = value < 0 ? "−" : "";
  for (let i = 0; i < WORD_STEPS.length; i++) {
    const [step, word] = WORD_STEPS[i]!;
    if (abs < step) continue;
    const scaled = abs / step;
    const digits = scaled >= 100 ? 0 : scaled >= 10 ? 1 : 2;
    let shown = Number(scaled.toFixed(digits));
    let label = word;
    if (shown >= 1000 && i > 0) {
      const [up, upWord] = WORD_STEPS[i - 1]!;
      shown = Number((abs / up).toFixed(2));
      label = upWord;
    }
    const body = shown.toLocaleString(undefined, {
      maximumFractionDigits: shown >= 100 ? 0 : 2,
    });
    return { text: `${sign}${body} ${label}`, scaled: true, shown };
  }
  const digits = plainMeasureDigits(abs);
  const shown = Number(abs.toFixed(digits));
  return {
    text: `${sign}${shown.toLocaleString(undefined, { maximumFractionDigits: digits })}`,
    scaled: false,
    shown,
  };
}

function measureUnitName(
  unit: AreaDisplayUnit | LengthDisplayUnit,
  plural: boolean,
): string {
  switch (unit) {
    case "ft":
      return plural ? "Feet" : "Foot";
    case "mi":
      return plural ? "Miles" : "Mile";
    case "m":
      return plural ? "Meters" : "Meter";
    case "km":
      return plural ? "Kilometers" : "Kilometer";
    case "ft2":
      return plural ? "Square Feet" : "Square Foot";
    case "acre":
      return plural ? "Acres" : "Acre";
    case "mi2":
      return plural ? "Square Miles" : "Square Mile";
    case "m2":
      return plural ? "Square Meters" : "Square Meter";
    case "ha":
      return plural ? "Hectares" : "Hectare";
    case "km2":
      return plural ? "Square Kilometers" : "Square Kilometer";
  }
}

export function formatMeasureNumber(value: number, format: MeasureNumberFormat): string {
  if (!Number.isFinite(value)) return "";
  if (format === "scientific") return formatScientificMeasure(value);
  if (format === "words") return formatWordAmount(value).text;
  return formatPlainMeasure(value);
}

export type MeasuredFeature = {
  id: string;
  squareFeet: number | null;
  squareMeters: number | null;
  lengthFeet: number | null;
  lengthMeters: number | null;
  perimeterFeet: number | null;
  perimeterMeters: number | null;
};

function measuredNumber(raw: unknown): number | null {
  if (typeof raw === "number" && Number.isFinite(raw)) return raw;
  if (typeof raw === "string" && raw.trim()) {
    const parsed = Number(raw);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function measuredFeatureFromRow(row: Record<string, unknown>): MeasuredFeature | null {
  const id = row.__feature_id ?? row.feature_id ?? row.id;
  if (id == null || String(id).trim() === "") return null;
  return {
    id: String(id),
    squareFeet: measuredNumber(row.__square_feet),
    squareMeters: measuredNumber(row.__square_meters),
    lengthFeet: measuredNumber(row.__length_feet),
    lengthMeters: measuredNumber(row.__length_meters),
    perimeterFeet: measuredNumber(row.__perimeter_feet),
    perimeterMeters: measuredNumber(row.__perimeter_meters),
  };
}

function pageHasMeasurement(page: MeasuredFeature[]): boolean {
  return page.some(
    (feature) =>
      feature.squareFeet != null ||
      feature.squareMeters != null ||
      feature.lengthFeet != null ||
      feature.lengthMeters != null ||
      feature.perimeterFeet != null ||
      feature.perimeterMeters != null,
  );
}

/** Every stored feature, with area, length, and perimeter already measured. */
export async function fetchMeasuredFeatures(
  projectId: string,
  layerId: string,
  onPage?: (page: MeasuredFeature[]) => void,
): Promise<MeasuredFeature[]> {
  const out: MeasuredFeature[] = [];
  const pageSize = 500;
  let offset = 0;
  while (offset <= 500_000) {
    let rows: Record<string, unknown>[] = [];
    let totalFeatures: number | undefined;
    let page: MeasuredFeature[] = [];
    for (let attempt = 0; attempt < 3; attempt++) {
      const res = await fetch(
        `/api/projects/${projectId}/layers/${layerId}/attributes?limit=${pageSize}&offset=${offset}&measure=area`,
      );
      const data = (await res.json().catch(() => ({}))) as {
        rows?: Record<string, unknown>[];
        totalFeatures?: number;
      };
      if (!res.ok) return out;
      rows = Array.isArray(data.rows) ? data.rows : [];
      if (typeof data.totalFeatures === "number") totalFeatures = data.totalFeatures;
      page = [];
      for (const row of rows) {
        const feature = measuredFeatureFromRow(row);
        if (feature) page.push(feature);
      }
      // A timed-out measure still returns the rows, with the lengths omitted.
      if (!page.length || pageHasMeasurement(page)) break;
    }
    out.push(...page);
    if (page.length) onPage?.(page);
    if (rows.length < pageSize) break;
    if (totalFeatures != null && offset + rows.length >= totalFeatures) break;
    offset += rows.length;
  }
  return out;
}

export function measuredFeatureValue(
  feature: MeasuredFeature,
  spec: SheetGeometryMeasure,
): number | null {
  if (spec.kind === "area") {
    return convertArea(feature.squareFeet, feature.squareMeters, spec.unit);
  }
  if (spec.kind === "perimeter") {
    return convertLength(feature.perimeterFeet, feature.perimeterMeters, spec.unit);
  }
  return convertLength(feature.lengthFeet, feature.lengthMeters, spec.unit);
}

export function formatMeasureValue(
  value: number,
  spec: SheetGeometryMeasure,
  format: MeasureNumberFormat = "number",
): string {
  if (!Number.isFinite(value)) return "";
  if (format === "words") {
    const spoken = formatWordAmount(value);
    const plural = spoken.scaled || spoken.shown !== 1;
    return `${spoken.text} ${measureUnitName(spec.unit, plural)}`;
  }
  const body =
    format === "scientific" ? formatScientificMeasure(value) : formatPlainMeasure(value);
  const plural = Math.abs(value) !== 1;
  return `${body} ${measureUnitName(spec.unit, plural)}`;
}

export function measureQuestion(
  fromLayerId: string,
  toLayerId: string,
): SpatialQuestionRun {
  return {
    mode: "question",
    operationId: "find_nearest",
    primaryLayerId: fromLayerId,
    relatedLayerId: toLayerId,
    measure: { maxNearest: 1 },
    output: "layer",
  };
}
