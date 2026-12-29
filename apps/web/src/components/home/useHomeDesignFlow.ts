"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { useHomeOpeningLock } from "@/components/home/useHomeOpeningLock";
import { designWorkspaceHref } from "@/lib/exports-library-nav";
import { isDesignPreviewKind } from "@/lib/design-open";

export type HomeDesignTarget = {
  projectId: string;
  projectName: string;
  tabId: string;
  title: string;
  kind: string;
  mode: "present" | "preview";
};

export function useHomeDesignFlow() {
  const router = useRouter();
  const [stage, setStage] = useState<HomeDesignTarget | null>(null);
  const openLock = useHomeOpeningLock();

  function openPreview(next: Omit<HomeDesignTarget, "mode">) {
    setStage({ ...next, mode: "preview" });
  }

  function openPresent(next: Omit<HomeDesignTarget, "mode">) {
    setStage({ ...next, mode: "present" });
  }

  function edit(next: {
    projectId: string;
    tabId: string;
    projectName: string;
    export?: "pdf" | "png" | "jpeg";
  }) {
    if (openLock.locked) return;
    setStage(null);
    openLock.start(next.projectName);
    router.push(
      designWorkspaceHref(next.projectId, next.tabId, {
        export: next.export,
      }),
    );
  }

  return {
    stage,
    setStage,
    opening: openLock.name,
    clearOpening: openLock.clear,
    openPreview,
    openPresent,
    edit,
    canPreview: isDesignPreviewKind,
  };
}
