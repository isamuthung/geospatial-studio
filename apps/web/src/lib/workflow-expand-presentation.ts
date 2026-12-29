/**
 * Presentation Workflow — expand Template Slide(s) into the deck
 * for each prepared study-area row (Google Slides / Apps Script style).
 */

import type {
  DesignBlock,
  DesignDocument,
  DesignSlide,
  DesignSlideWorkflowGeneration,
} from "@/lib/design-document";
import { newDesignId } from "@/lib/design-document";
import { overlayLegendFramesFromTemplate } from "@/lib/design-legend-layout";
import type { WorkflowRowInstance } from "@/lib/workflow-instance";

export type ExpandPresentationOpts = {
  /** Live Presentation Design (templates marked with isWorkflowTemplate). */
  doc: DesignDocument;
  /** Prepared row instances in Sheet order. */
  instances: WorkflowRowInstance[];
  /**
   * Template slide ids to expand (document order preserved).
   * When empty, uses all slides marked `isWorkflowTemplate`, else active slide.
   */
  templateSlideIds?: string[];
  /** Drop previously generated slides before expanding (default true). */
  clearGenerated?: boolean;
};

export type ExpandPresentationResult = {
  doc: DesignDocument;
  templateCount: number;
  rowCount: number;
  insertedCount: number;
};

function cloneBlocksWithNewIds(blocks: DesignBlock[]): DesignBlock[] {
  return blocks.map((b) => {
    const next = structuredClone(b) as DesignBlock;
    next.id = newDesignId(b.type === "map-embed" ? "map" : b.type === "text" ? "txt" : "blk");
    return next;
  });
}

function resolveTemplateSlides(
  doc: DesignDocument,
  templateSlideIds?: string[],
): DesignSlide[] {
  const slides = doc.slides || [];
  if (!slides.length) return [];

  if (templateSlideIds?.length) {
    const byId = new Map(slides.map((s) => [s.id, s]));
    return templateSlideIds
      .map((id) => byId.get(id))
      .filter((s): s is DesignSlide => Boolean(s));
  }

  const marked = slides.filter((s) => s.isWorkflowTemplate);
  if (marked.length) return marked;

  const active =
    slides.find((s) => s.id === doc.activeSlideId) || slides[0] || null;
  return active ? [active] : [];
}

function generationFromInstance(
  inst: WorkflowRowInstance,
): DesignSlideWorkflowGeneration {
  return {
    rowId: inst.rowId,
    studyAreaKey: inst.studyAreaKey,
    countyName: inst.countyName,
    studyAreaGeoJSON: inst.studyAreaGeoJSON,
    geoByLayerId: inst.geoByLayerId,
    assetRowsByBlockId: inst.assetRowsByBlockId,
    overlays: inst.overlays,
  };
}

/**
 * Build one expanded deck: keep surrounding slides, leave templates in place,
 * and splice `rows × M` generated copies immediately after the last template.
 */
export function expandPresentationWorkflowDeck(
  opts: ExpandPresentationOpts,
): ExpandPresentationResult {
  const doc = structuredClone(opts.doc) as DesignDocument;
  if (doc.format !== "presentation") {
    throw new Error("Expand into deck requires a Presentation Design");
  }

  const clearGenerated = opts.clearGenerated !== false;
  let slides = [...(doc.slides || [])];
  if (clearGenerated) {
    slides = slides.filter((s) => !s.generatedFromWorkflow);
  }

  // Ensure templates are marked when the picker supplied ids.
  if (opts.templateSlideIds?.length) {
    const pick = new Set(opts.templateSlideIds);
    slides = slides.map((s) =>
      pick.has(s.id) ? { ...s, isWorkflowTemplate: true } : s,
    );
  }

  const workingDoc: DesignDocument = { ...doc, slides };
  const templates = resolveTemplateSlides(workingDoc, opts.templateSlideIds);
  if (!templates.length) {
    throw new Error("Mark at least one Template Slide before expanding");
  }

  const ready = opts.instances.filter((i) => i.status === "ready");
  if (!ready.length) {
    throw new Error("No prepared study areas to expand");
  }

  // Ensure template flags persist on the kept templates.
  const templateIds = new Set(templates.map((t) => t.id));
  slides = slides.map((s) =>
    templateIds.has(s.id)
      ? { ...s, isWorkflowTemplate: true, generatedFromWorkflow: null }
      : s,
  );

  const generated: DesignSlide[] = [];
  for (const inst of ready) {
    const layoutSlides = inst.layoutDoc.slides || [];
    const layoutById = new Map(layoutSlides.map((s) => [s.id, s]));
    for (const tmpl of templates) {
      const source = layoutById.get(tmpl.id) || tmpl;
      const county = inst.countyName || inst.studyAreaKey;
      const titleBase = (source.title || tmpl.title || "Slide").replace(
        /\s*\([^)]*\)\s*$/,
        "",
      );
      // Prefer live template legend geometry over recipe cascade leftovers.
      const layoutBlocks = overlayLegendFramesFromTemplate(
        source.blocks || [],
        tmpl.blocks || [],
      );
      generated.push({
        ...structuredClone(source),
        id: newDesignId("slide"),
        title: `${titleBase} · ${county}`,
        blocks: cloneBlocksWithNewIds(layoutBlocks),
        isWorkflowTemplate: false,
        generatedFromWorkflow: generationFromInstance(inst),
      });
    }
  }

  // Insert after the last template; slides before/after stay in document order.
  let lastTemplateIdx = -1;
  for (let i = 0; i < slides.length; i += 1) {
    if (templateIds.has(slides[i].id)) lastTemplateIdx = i;
  }
  const insertAt = lastTemplateIdx >= 0 ? lastTemplateIdx + 1 : slides.length;
  const nextSlides = [
    ...slides.slice(0, insertAt),
    ...generated,
    ...slides.slice(insertAt),
  ];

  const firstGenerated = generated[0]?.id;
  return {
    doc: {
      ...workingDoc,
      slides: nextSlides,
      activeSlideId:
        firstGenerated || workingDoc.activeSlideId || nextSlides[0]?.id,
      blocks: [],
    },
    templateCount: templates.length,
    rowCount: ready.length,
    insertedCount: generated.length,
  };
}

/** Slide ids currently marked as Workflow templates (or active fallback). */
export function presentationTemplateSlideIds(doc: DesignDocument): string[] {
  return resolveTemplateSlides(doc).map((s) => s.id);
}
