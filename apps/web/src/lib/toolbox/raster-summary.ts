import type { ToolboxToolId } from "@/lib/toolbox/catalog";

export const RASTER_SUMMARY_TOOL_ID = "raster-summary" satisfies ToolboxToolId;

export type RasterSummaryRow = {
  name: string;
  color: string;
  cells: number;
  areaKm2: number;
  share: number;
};
