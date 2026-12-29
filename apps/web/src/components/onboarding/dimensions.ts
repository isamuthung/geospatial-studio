export const ONBOARDING_DIMENSIONS = [
  { id: "energy", label: "Energy", icon: "bolt" },
  { id: "land", label: "Land", icon: "land" },
  { id: "environment", label: "Environment", icon: "leaf" },
  { id: "development", label: "Development", icon: "building" },
  { id: "economics", label: "Economics", icon: "link" },
] as const;

export type OnboardingDimension = (typeof ONBOARDING_DIMENSIONS)[number]["id"];

export type DimensionStyle = {
  pill: string;
  activePill: string;
  count: string;
  chip: string;
};

/** Shared visual language for dimension filters and source labels. */
export const DIMENSION_STYLES: Record<OnboardingDimension, DimensionStyle> = {
  energy: {
    pill: "border-amber-200 bg-amber-50 text-amber-900 hover:border-amber-300",
    activePill:
      "border-amber-500 bg-amber-100 text-amber-950 ring-1 ring-amber-200",
    count: "bg-amber-200/80 text-amber-900",
    chip: "border-amber-200 bg-amber-50 text-amber-800",
  },
  land: {
    pill:
      "border-emerald-200 bg-emerald-50 text-emerald-900 hover:border-emerald-300",
    activePill:
      "border-emerald-500 bg-emerald-100 text-emerald-950 ring-1 ring-emerald-200",
    count: "bg-emerald-200/80 text-emerald-900",
    chip: "border-emerald-200 bg-emerald-50 text-emerald-800",
  },
  environment: {
    pill: "border-cyan-200 bg-cyan-50 text-cyan-900 hover:border-cyan-300",
    activePill:
      "border-cyan-500 bg-cyan-100 text-cyan-950 ring-1 ring-cyan-200",
    count: "bg-cyan-200/80 text-cyan-900",
    chip: "border-cyan-200 bg-cyan-50 text-cyan-800",
  },
  development: {
    pill:
      "border-indigo-200 bg-indigo-50 text-indigo-900 hover:border-indigo-300",
    activePill:
      "border-indigo-500 bg-indigo-100 text-indigo-950 ring-1 ring-indigo-200",
    count: "bg-indigo-200/80 text-indigo-900",
    chip: "border-indigo-200 bg-indigo-50 text-indigo-800",
  },
  economics: {
    pill:
      "border-violet-200 bg-violet-50 text-violet-900 hover:border-violet-300",
    activePill:
      "border-violet-500 bg-violet-100 text-violet-950 ring-1 ring-violet-200",
    count: "bg-violet-200/80 text-violet-900",
    chip: "border-violet-200 bg-violet-50 text-violet-800",
  },
};

export function isOnboardingDimension(
  value: string | null | undefined,
): value is OnboardingDimension {
  return ONBOARDING_DIMENSIONS.some((dimension) => dimension.id === value);
}


export type WizardStep = "mode" | "boundary" | "layers";

export const WIZARD_STEPS: WizardStep[] = ["mode", "boundary", "layers"];
