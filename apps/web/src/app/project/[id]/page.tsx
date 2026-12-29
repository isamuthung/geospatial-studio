import Link from "next/link";
import { notFound } from "next/navigation";

import { WorkspaceShell } from "@/components/workspace/WorkspaceShell";
import { apiFetchAuthed } from "@/lib/auth/server-api";
import type { Project } from "@/lib/projects";
import {
  resolveInitialWorkspaceTabId,
  workspaceViewTabId,
} from "@/lib/workspace-view-prefs";
import {
  emptySnapshot,
  normalizeSnapshot,
  snapshotLooksSparse,
  type WorkspaceSnapshot,
} from "@/lib/workspace-board";

type Props = {
  params: Promise<{ id: string }>;
  searchParams: Promise<{
    designTab?: string;
    tab?: string;
    present?: string;
    view?: string;
    export?: string;
    workflow?: string;
    applyTemplate?: string;
    visual?: string;
  }>;
};

export default async function ProjectWorkspacePage({
  params,
  searchParams,
}: Props) {
  const { id } = await params;
  const sp = await searchParams;
  const [projectRes, wsRes, meRes] = await Promise.all([
    apiFetchAuthed(`/projects/${id}`),
    apiFetchAuthed(`/projects/${id}/workspace`),
    apiFetchAuthed(`/auth/me`),
  ]);

  if (projectRes.status === 404) notFound();
  if (!projectRes.ok) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-[#eef0f3] px-6">
        <p className="text-sm text-zinc-600">Unable to load project.</p>
      </div>
    );
  }

  // Fail closed: never mount a writable empty board when workspace GET fails —
  // that path used to autosave and wipe Neon snapshot while project_layers survived.
  if (!wsRes.ok) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-3 bg-[#eef0f3] px-6 text-center">
        <p className="max-w-md text-sm text-zinc-700">
          Unable to load workspace. Your board was not overwritten — try again
          before editing.
        </p>
        <p className="text-[11px] text-zinc-500">
          Workspace request failed ({wsRes.status}).
        </p>
        <Link
          href={`/project/${id}`}
          className="rounded-md border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-900 hover:bg-zinc-50"
        >
          Retry
        </Link>
        <Link
          href="/home"
          className="text-[11px] text-zinc-500 underline-offset-2 hover:underline"
        >
          Back to Home
        </Link>
      </div>
    );
  }

  const project = (await projectRes.json()) as Project;
  const ws = (await wsRes.json()) as {
    snapshot?: unknown;
    updatedAt?: string;
  };
  const snapshot: WorkspaceSnapshot = normalizeSnapshot(
    ws.snapshot ?? emptySnapshot(),
  );
  const hydrateSuspect = snapshotLooksSparse(
    snapshot,
    project.layers?.length ?? 0,
  );

  let savedTab: string | null = null;
  if (meRes.ok) {
    const me = (await meRes.json()) as {
      preferences?: { workspaceViews?: Record<string, { activeTabId?: string }> };
    };
    savedTab = workspaceViewTabId(me.preferences, id);
  }
  const initialDesignTabId = resolveInitialWorkspaceTabId(
    sp.designTab || sp.tab || null,
    savedTab,
  );

  return (
    <WorkspaceShell
      project={project}
      initialSnapshot={snapshot}
      initialDesignTabId={initialDesignTabId}
      initialPresent={sp.present === "1" || sp.present === "true"}
      initialBoardFull={sp.view === "board"}
      initialExport={
        sp.export === "pdf" || sp.export === "png" || sp.export === "jpeg"
          ? sp.export
          : null
      }
      initialApplyTemplateId={sp.applyTemplate || null}
      initialVisualId={sp.visual?.trim() || null}
      persistBlocked={hydrateSuspect}
      initialWorkspaceUpdatedAt={ws.updatedAt || null}
    />
  );
}
