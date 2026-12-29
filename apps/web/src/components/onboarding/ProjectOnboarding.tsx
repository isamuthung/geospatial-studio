"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";

import { DataSelectionStep } from "@/components/onboarding/DataSelectionStep";
import {
  WIZARD_STEPS,
  type WizardStep,
} from "@/components/onboarding/dimensions";
import {
  BackButton,
  CancelLink,
  CheckIcon,
  ContinueButton,
  ProgressBars,
} from "@/components/onboarding/OnboardingChrome";
import { ProjectTypeStep } from "@/components/onboarding/ProjectTypeStep";
import {
  StudyAreaStep,
  type BoundaryState,
} from "@/components/onboarding/StudyAreaStep";
import type { CatalogSource } from "@/lib/catalog-types";
import { prefetchOnboardingBoundaryCatalog } from "@/lib/onboarding-boundary-catalog";

export function ProjectOnboarding() {
  const router = useRouter();
  const [step, setStep] = useState<WizardStep>("mode");
  const [name, setName] = useState("");
  const [groupId, setGroupId] = useState<string | null>(null);
  const [groupName, setGroupName] = useState("");
  const [boundary, setBoundary] = useState<BoundaryState>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [sourcesById, setSourcesById] = useState<Map<string, CatalogSource>>(new Map());
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);


  const stepIndex = WIZARD_STEPS.indexOf(step);

  useEffect(() => {
    void prefetchOnboardingBoundaryCatalog();
    void (async () => {
      const res = await fetch("/api/catalog/sources", {
        cache: "no-store",
      });
      if (!res.ok) return;
      const data = (await res.json()) as CatalogSource[];
      setSourcesById(new Map(data.map((s) => [s.id, s])));
    })();
  }, []);

  const boundaryReady = useMemo(() => {
    if (!boundary) return false;
    if (boundary.type === "county") return Boolean(boundary.countyName);
    if (boundary.type === "catalog") {
      return Boolean(boundary.sourceId && boundary.featureName);
    }
    return false;
  }, [boundary]);

  function toggleSource(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  const goNext = useCallback(() => {
    setError(null);
    if (step === "mode") setStep("boundary");
    else if (step === "boundary") setStep("layers");
  }, [step]);

  function goBack() {
    setError(null);
    if (step === "boundary") setStep("mode");
    else if (step === "layers") setStep("boundary");
  }

  async function finish() {
    if (!boundary || !name.trim()) return;
    setBusy(true);
    setError(null);
    const payload = {
      name: name.trim(),
      mode: "bottom_up",
      boundary,
      selectedSourceIds: Array.from(selectedIds),
      ...(groupId
        ? { group_id: groupId }
        : groupName.trim()
          ? { group_name: groupName.trim() }
          : {}),
    };
    try {
      const res = await fetch("/api/projects/onboard", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(typeof data.detail === "string" ? data.detail : "Could not create project");
        setBusy(false);
        return;
      }
      router.push(`/project/${data.id}`);
      router.refresh();
    } catch {
      setError("Unable to reach the API.");
      setBusy(false);
    }
  }

  const showFooter = step !== "mode";

  useEffect(() => {
    const html = document.documentElement;
    const body = document.body;
    const prevHtml = html.style.overflow;
    const prevBody = body.style.overflow;
    html.style.overflow = "hidden";
    body.style.overflow = "hidden";
    return () => {
      html.style.overflow = prevHtml;
      body.style.overflow = prevBody;
    };
  }, []);

  // Enter to continue on name (handled in input) and boundary steps
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key !== "Enter" || busy) return;
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "TEXTAREA") return;
      if (step === "mode" && name.trim()) {
        e.preventDefault();
        goNext();
      } else if (step === "boundary" && boundaryReady) {
        e.preventDefault();
        goNext();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [step, name, boundaryReady, busy, goNext]);

  return (
    <div className="fixed inset-0 z-40 flex flex-col overflow-hidden bg-[#f3f4f6]">
      <header className="flex shrink-0 items-center justify-between px-4 py-2 sm:px-6">
        <ProgressBars activeIndex={stepIndex} />
        <CancelLink href="/home" />
      </header>

      <main className="flex min-h-0 flex-1 flex-col overflow-hidden">
        {step === "mode" ? (
          <ProjectTypeStep
            name={name}
            groupId={groupId}
            groupName={groupName}
            onNameChange={setName}
            onGroupIdChange={setGroupId}
            onGroupNameChange={setGroupName}
            onContinue={goNext}
          />
        ) : null}
        {step === "boundary" ? (
          <StudyAreaStep boundary={boundary} onBoundaryChange={setBoundary} />
        ) : null}
        {step === "layers" ? (
          <DataSelectionStep
            selectedIds={selectedIds}
            onToggle={toggleSource}
            sourcesById={sourcesById}
          />
        ) : null}

        {error ? (
          <p className="shrink-0 px-4 pb-1 text-center text-xs text-red-600" role="alert">
            {error}
          </p>
        ) : null}
      </main>

      {showFooter ? (
        <footer className="shrink-0 py-2">
          <div
            className={`mx-auto flex w-full items-center justify-between gap-3 px-4 ${
              step === "layers" ? "max-w-5xl" : "max-w-4xl"
            }`}
          >
            <BackButton onClick={goBack} disabled={busy} />
            {step === "boundary" ? (
              <ContinueButton disabled={!boundaryReady || busy} onClick={goNext} />
            ) : (
              <ContinueButton
                disabled={
                  busy ||
                  !name.trim() ||
                  !boundary
                }
                onClick={() => void finish()}
              >
                {busy ? (
                  "Creating…"
                ) : selectedIds.size > 0 ? (
                  <>
                    <CheckIcon className="size-3.5" />
                    {`Add ${selectedIds.size} to Map`}
                  </>
                ) : (
                  "Continue Without Layers"
                )}
              </ContinueButton>
            )}
          </div>
        </footer>
      ) : null}
    </div>
  );
}
