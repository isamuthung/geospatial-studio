/**
 * Buffer toolbox tool.
 * API tool: buffer. Result is a new zone dataset.
 */

import type { ToolboxToolId } from "@/lib/toolbox/catalog";
import type { SpatialQuestionRun } from "@/lib/spatial-tools";

export const BUFFER_TOOL_ID = "buffer" satisfies ToolboxToolId;

export const BUFFER_DISTANCE_UNITS = [
  "meters",
  "kilometers",
  "feet",
  "miles",
] as const;

export type ToolboxDistanceUnits = (typeof BUFFER_DISTANCE_UNITS)[number];

export const BUFFER_UNIT_LABELS: Record<ToolboxDistanceUnits, string> = {
  meters: "Meters",
  kilometers: "Kilometers",
  feet: "Feet",
  miles: "Miles",
};

const BUFFER_ZONE_STYLES = ["overlap", "dissolve"] as const;
export type BufferZoneStyle = (typeof BUFFER_ZONE_STYLES)[number];

export function isDistanceUnit(value: string): value is ToolboxDistanceUnits {
  return (BUFFER_DISTANCE_UNITS as readonly string[]).includes(value);
}

export function isBufferZoneStyle(value: string): value is BufferZoneStyle {
  return (BUFFER_ZONE_STYLES as readonly string[]).includes(value);
}

export function parsePositiveDistance(raw: string): number | null {
  const text = raw.trim();
  if (!text) return null;
  const value = Number(text);
  if (!Number.isFinite(value) || value <= 0) return null;
  return value;
}

export function bufferQuestion(input: {
  layerId: string;
  distance: number;
  units: ToolboxDistanceUnits;
  style: BufferZoneStyle;
}): SpatialQuestionRun {
  return {
    mode: "question",
    operationId: "buffer",
    primaryLayerId: input.layerId,
    measure: {
      distance: input.distance,
      units: input.units,
      style: input.style,
    },
    output: "layer",
  };
}
