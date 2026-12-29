import { Suspense } from "react";

import { OpeningProjectOverlay } from "@/components/home/OpeningProjectOverlay";
import { ProjectOnboarding } from "@/components/onboarding/ProjectOnboarding";

export default function OnboardingPage() {
  return (
    <Suspense fallback={<OpeningProjectOverlay open title="Opening New Project" />}>
      <ProjectOnboarding />
    </Suspense>
  );
}
