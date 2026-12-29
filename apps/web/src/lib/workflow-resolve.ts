/** Resolve Sheet + Dynamic Text tokens into Design layout text. */

import type { DesignBlock, DesignDocument } from "@/lib/design-document";
import {
  applyWorkflowValuesToContent,
  isDynamicTextKey,
  normalizeWorkflowContent,
  resolveDynamicValue,
  type DynamicTextContext,
} from "@/lib/design-variables";
import type {
  WorkflowDefinition,
  WorkflowSheetRow,
  WorkflowVariableDef,
} from "@/lib/workflow";
import {
  computeDerivedValue,
  type GeoFeatureLike,
} from "@/lib/workflow-derived";

export type ResolveLayerBag = {
  projectLayerId: string;
  layerKey?: string | null;
  features: GeoFeatureLike[];
};

export function resolveWorkflowVariableValues(
  def: WorkflowDefinition,
  row: WorkflowSheetRow,
  opts: {
    dynamicCtx: DynamicTextContext;
    countyLabel: string;
    layers: ResolveLayerBag[];
  },
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const v of def.scope.variables) {
    out[v.key] = resolveOne(v, row, opts);
    out[v.id] = out[v.key]!;
  }
  return out;
}

function resolveOne(
  v: WorkflowVariableDef,
  row: WorkflowSheetRow,
  opts: {
    dynamicCtx: DynamicTextContext;
    countyLabel: string;
    layers: ResolveLayerBag[];
  },
): string {
  if (v.source === "manual") {
    const fromSheet = (row.values[v.id] || "").trim();
    if (fromSheet) return fromSheet;
    if (v.metadataField === "study-area" || v.metadataField === "county") {
      return opts.countyLabel;
    }
    return "";
  }
  if (v.source === "metadata") {
    const field = v.metadataField || "project-name";
    if (field === "study-area" || field === "county") {
      return opts.countyLabel;
    }
    if (isDynamicTextKey(field)) {
      return resolveDynamicValue(field, opts.dynamicCtx);
    }
    return resolveDynamicValue("project-name", opts.dynamicCtx);
  }
  if (v.source === "derived" && v.derivedConfig) {
    const cfg = v.derivedConfig;
    const layer = opts.layers.find(
      (l) =>
        l.projectLayerId === cfg.projectLayerId ||
        (cfg.layerKey && l.layerKey === cfg.layerKey),
    );
    if (!layer) return "";
    return computeDerivedValue(layer.features, cfg);
  }
  return (row.values[v.id] || "").trim();
}

/** Replace workflow spans / {{token}} in Frame, Docs, and Presentation text. */
export function materializeWorkflowLayout(
  doc: DesignDocument,
  values: Record<string, string>,
  dynamicCtx: DynamicTextContext,
): DesignDocument {
  const replacePlain = (content: string) =>
    content.replace(/\{\{\s*([a-z0-9_-]+)\s*\}\}/gi, (_, raw: string) => {
      const key = String(raw).toLowerCase();
      if (isDynamicTextKey(key)) return resolveDynamicValue(key, dynamicCtx);
      if (values[key] != null && values[key] !== "") return values[key]!;
      return `[${key}]`;
    });

  const mapBlocks = (blocks: DesignBlock[]): DesignBlock[] =>
    blocks.map((b) => {
      if (b.type === "text") {
        const normalized = normalizeWorkflowContent(b.content, b.spans);
        const withVars = applyWorkflowValuesToContent(
          normalized.content,
          values,
          normalized.spans,
        );
        return {
          ...b,
          content: replacePlain(withVars),
          spans: [],
        };
      }
      return b;
    });

  const next: DesignDocument = {
    ...doc,
    blocks: mapBlocks(doc.blocks || []),
  };

  if (doc.slides?.length) {
    next.slides = doc.slides.map((s) => ({
      ...s,
      blocks: mapBlocks(s.blocks || []),
    }));
  }

  if (doc.view) {
    next.view = {
      ...doc.view,
      headerText: doc.view.headerText
        ? replacePlain(doc.view.headerText)
        : doc.view.headerText,
      footerText: doc.view.footerText
        ? replacePlain(doc.view.footerText)
        : doc.view.footerText,
    };
  }

  return next;
}
