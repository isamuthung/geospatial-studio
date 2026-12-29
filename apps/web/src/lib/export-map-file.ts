import {
  exportDesignCanvas,
  type ExportFormat,
} from "@/lib/design-exporters";
import { registerServerExportArtifact } from "@/lib/export-library";

function slugFilename(title: string): string {
  const base = title.trim().replace(/\s+/g, "_").replace(/[^\w.-]+/g, "") || "map";
  return base.slice(0, 80);
}

/** Capture the live workspace map view using the Design rasterizer (WebGL-safe). */
export async function exportWorkspaceMapImage(opts: {
  format: "png" | "pdf";
  title: string;
  projectId: string;
}): Promise<{ filename: string }> {
  const host = document.querySelector<HTMLElement>(
    "[data-workspace-map-export]",
  );
  if (!host) {
    throw new Error("Open the map view to export PNG or PDF");
  }
  const filenameBase = slugFilename(opts.title);
  const format: ExportFormat = opts.format;
  const { blob, filename } = await exportDesignCanvas(host, {
    filenameBase,
    format,
    resolution: "standard",
  });
  try {
    await registerServerExportArtifact({
      blob,
      filename,
      projectId: opts.projectId,
      kind: opts.format === "pdf" ? "map_pdf" : "map_png",
    });
  } catch {
    /* download already happened; library register is best-effort */
  }
  return { filename };
}

export function slugMapFilename(title: string): string {
  return slugFilename(title);
}
