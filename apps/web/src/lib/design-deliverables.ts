/**
 * Platform-native Design deliverables — not Google Docs/Slides or Microsoft Office.
 * Templates and editors only work inside Geospatial Intelligence.
 */

import type { DesignFormat } from "@/lib/design-document";

/** File export kinds for Frame / Docs / Presentation. Storymap does not file-export. */
export type DesignFileExportKind = "pdf" | "png" | "jpeg";

export type DesignDeliverablePolicy = {
  /** Short label for UI */
  label: string;
  /** How the product leaves the platform */
  delivery: "file-export" | "browser-publish";
  /** Allowed downloads when delivery is file-export */
  fileFormats: DesignFileExportKind[];
  /** One-line product copy */
  summary: string;
};

export const DESIGN_DELIVERABLE_POLICY: Record<
  DesignFormat,
  DesignDeliverablePolicy
> = {
  frame: {
    label: "Frame",
    delivery: "file-export",
    fileFormats: ["pdf", "png", "jpeg"],
    summary: "Export as PDF or image (PNG / JPEG).",
  },
  docs: {
    label: "Docs",
    delivery: "file-export",
    fileFormats: ["pdf", "png", "jpeg"],
    summary: "Export as PDF or image — platform Docs only (not .docx / Google Docs).",
  },
  presentation: {
    label: "Presentation",
    delivery: "file-export",
    fileFormats: ["pdf", "png", "jpeg"],
    summary: "Export as PDF or image — not PowerPoint or Google Slides.",
  },
  storymap: {
    label: "Storymap",
    delivery: "browser-publish",
    fileFormats: [],
    summary: "Publish as a browser experience at /s/{slug} — not a file download.",
  },
  editor: {
    label: "Canvas",
    delivery: "file-export",
    fileFormats: ["pdf", "png", "jpeg"],
    summary:
      "Build a single cover or diagram page, Save into Docs, or export PDF / image.",
  },
};

/** Static Templates are SI-only layout skeletons — never Office/Google interchange. */
export const STATIC_TEMPLATE_PLATFORM_NOTE =
  "Templates Are Built In This Platform And Only Open Here. They Are Not Compatible With Google Or Microsoft Formats.";

/** Tabular CSVs / tables stay in our spreadsheet / table surface — not Excel/Sheets. */
export const SPREADSHEET_PLATFORM_NOTE =
  "CSV And Table Data Are Viewed In Our Spreadsheet Tool — Not Excel Or Google Sheets.";

export function designExportHint(format: DesignFormat): string {
  return DESIGN_DELIVERABLE_POLICY[format].summary;
}

export function designFileExportFormats(
  format: DesignFormat,
): DesignFileExportKind[] {
  return DESIGN_DELIVERABLE_POLICY[format].fileFormats;
}
