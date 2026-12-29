/** Workflow validation — Scope / Sheet / Export. */

import type {
  WorkflowDefinition,
  WorkflowValidationIssue,
  WorkflowValidationResult,
} from "@/lib/workflow";
import { APP_LIMITS } from "@/lib/app-limits";

const SECONDS_PER_ROW: Record<string, number> = {
  pdf: 4,
  png: 3,
  jpeg: 3,
};

export function validateWorkflow(
  def: WorkflowDefinition
): WorkflowValidationResult {
  const issues: WorkflowValidationIssue[] = [];

  if (!def.template.designTabId) {
    issues.push({
      code: "missing-template",
      severity: "error",
      message: "Workflow is missing a bound Design template tab.",
    });
  }

  if (def.template.format === "storymap") {
    issues.push({
      code: "unsupported-storymap",
      severity: "error",
      message:
        "Storymaps are publish-only and are not supported as Workflow templates.",
    });
  }

  if (!def.scope.studyAreas.length) {
    issues.push({
      code: "no-study-areas",
      severity: "error",
      message: "Add at least one study area before running.",
    });
  }

  if (!def.sheet.rows.length) {
    issues.push({
      code: "empty-sheet",
      severity: "error",
      message: "Sheet has no rows — add study areas to seed the Sheet.",
    });
  }

  const areaKeys = new Set(def.scope.studyAreas.map((s) => s.key));
  for (const row of def.sheet.rows) {
    if (!areaKeys.has(row.studyAreaKey)) {
      issues.push({
        code: "orphan-row",
        severity: "error",
        message: `Sheet row references missing study area “${row.studyAreaKey}”.`,
      });
    }
  }

  for (const sa of def.scope.studyAreas) {
    if (sa.kind === "custom" && !sa.geometry) {
      issues.push({
        code: "custom-missing-geometry",
        severity: "error",
        message: `Custom study area “${sa.label}” is missing boundary geometry.`,
      });
    }
  }

  if (
    def.exportSettings.resolution !== "high" &&
    def.exportSettings.resolution !== "print"
  ) {
    issues.push({
      code: "resolution-low",
      severity: "warning",
      message:
        "Standard resolution is fine for drafts; use High or Print for final deliverables.",
    });
  }

  if (
    def.template.format === "presentation" &&
    def.exportSettings.presentationExpandDeck !== false
  ) {
    const ids = (def.exportSettings.templateSlideIds || []).filter(Boolean);
    if (!ids.length) {
      issues.push({
        code: "presentation-templates",
        severity: "error",
        message:
          "Configure Template Slides on the Export tab (slide range or checklist) before preparing the slidedeck.",
      });
    }
  }

  for (const v of def.scope.variables) {
    if (v.source === "derived") {
      const cfg = v.derivedConfig;
      if (!cfg?.aggregation || (!cfg.projectLayerId && !cfg.layerKey) || !cfg.field) {
        issues.push({
          code: "derived-incomplete",
          severity: "error",
          message: `Derived variable “${v.label}” needs a layer, field, and aggregation.`,
        });
      }
    }
    if (v.required) {
      for (const row of def.sheet.rows) {
        const val = (row.values[v.id] || "").trim();
        if (v.source === "manual" && !val) {
          issues.push({
            code: "required-variable",
            severity: "error",
            message: `“${v.label}” is required for ${row.studyAreaKey}.`,
          });
        }
      }
    }
  }

  const rowCount = def.sheet.rows.length;
  if (rowCount > APP_LIMITS.workflowRows) {
    issues.push({
      code: "too-many-rows",
      severity: "error",
      message: `This run has ${rowCount} rows. One run holds up to ${APP_LIMITS.workflowRows}.`,
    });
  }

  if (def.template.format !== "frame") {
    issues.push({
      code: "format-mvp",
      severity: "warning",
      message: `${formatLabel(def.template.format)} capture is supported; Frame is the primary Workflow Template.`,
    });
  }

  const per = SECONDS_PER_ROW[def.exportSettings.format] ?? 4;
  const estimate = {
    iterations: rowCount,
    secondsApprox: Math.max(1, Math.round(rowCount * per)),
    format: def.exportSettings.format.toUpperCase(),
    packaging:
      def.exportSettings.packaging === "zip"
        ? "ZIP folder"
        : "Individual downloads",
  };

  const ok = !issues.some((i) => i.severity === "error");
  return { ok, issues, estimate };
}

function formatLabel(format: string): string {
  if (format === "docs") return "Docs";
  if (format === "presentation") return "Presentation";
  if (format === "storymap") return "Storymap (unsupported)";
  return "Frame";
}
