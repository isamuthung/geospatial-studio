/**
 * Start a Design-only project from a static template (skip Map onboarding).
 */

import type { DesignDocument } from "@/lib/design-document";
import { designTabFromStaticTemplate } from "@/lib/design-template-scrub";
import { emptySnapshot, normalizeSnapshot } from "@/lib/workspace-board";

export type StartTemplateProjectResult = {
  projectId: string;
  designTabId: string;
  path: string;
};

export async function startDesignOnlyProjectFromTemplate(opts: {
  templateName: string;
  layout: DesignDocument;
  projectName?: string;
}): Promise<StartTemplateProjectResult> {
  const name =
    opts.projectName?.trim() ||
    `${opts.templateName.trim() || "Template"} Project`;

  const createRes = await fetch("/api/projects", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, description: null }),
  });
  const created = (await createRes.json().catch(() => ({}))) as {
    id?: string;
    detail?: string;
  };
  if (!createRes.ok || !created.id) {
    throw new Error(
      typeof created.detail === "string"
        ? created.detail
        : `Could not create project (HTTP ${createRes.status})`,
    );
  }

  const designTab = designTabFromStaticTemplate(opts.layout, {
    title: opts.templateName,
  });
  const snapshot = normalizeSnapshot({
    ...emptySnapshot(),
    tabs: [designTab],
    activeTabId: designTab.id,
    viewMode: "board-full",
  });

  const wsRes = await fetch(`/api/projects/${created.id}/workspace`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ snapshot }),
  });
  if (!wsRes.ok) {
    throw new Error(
      `Project created but workspace seed failed (HTTP ${wsRes.status})`,
    );
  }

  return {
    projectId: created.id,
    designTabId: designTab.id,
    path: `/project/${created.id}?designTab=${encodeURIComponent(designTab.id)}`,
  };
}
