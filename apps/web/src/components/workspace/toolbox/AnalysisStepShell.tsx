"use client";

import type { LucideIcon } from "lucide-react";
import { Loader2 } from "lucide-react";
import type { ReactNode } from "react";

export type AnalysisStep = {
  id: string;
  label: string;
  icon: LucideIcon;
};

const FOOTER_BUTTON =
  "inline-flex h-7 w-16 shrink-0 cursor-pointer items-center justify-center rounded text-[10px] font-medium disabled:cursor-default disabled:opacity-50";

/**
 * Shared analysis setup: an icon rail for the steps, and Back / Next below.
 * Run is a small fixed-width button and only appears on the last step.
 */
export function AnalysisStepShell({
  steps,
  step,
  onStep,
  children,
  canAdvance,
  busy,
  message,
  onRun,
  numbered = true,
}: {
  steps: readonly AnalysisStep[];
  step: number;
  onStep: (index: number) => void;
  children: ReactNode;
  canAdvance: boolean;
  busy?: boolean;
  message?: string | null;
  onRun?: () => void;
  /** Step badges and the “1 · ” title prefix. Overlap leaves these off. */
  numbered?: boolean;
}) {
  const last = step >= steps.length - 1;
  return (
    <div className="flex h-full min-h-0 bg-white text-[10px] text-zinc-800">
      <nav className="flex w-10 shrink-0 flex-col items-center gap-1 border-r border-zinc-100 bg-zinc-50/70 py-2">
        {steps.map((item, index) => {
          const Icon = item.icon;
          const active = index === step;
          const done = index < step;
          const locked = index > step + (canAdvance ? 1 : 0);
          return (
            <button
              key={item.id}
              type="button"
              title={`${index + 1} · ${item.label}`}
              aria-label={`${index + 1} · ${item.label}`}
              aria-current={active ? "step" : undefined}
              disabled={locked}
              onClick={() => onStep(index)}
              className={`relative inline-flex size-8 items-center justify-center rounded-md transition disabled:cursor-default disabled:opacity-40 ${
                active
                  ? "bg-[var(--accent-soft)] text-[var(--accent)] ring-1 ring-[var(--accent)]/40"
                  : done
                    ? "bg-[var(--accent-soft)] text-[var(--accent)]"
                    : "text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
              }`}
            >
              <Icon className="size-3.5" strokeWidth={1.75} />
              {numbered ? (
                <span className="absolute right-0.5 bottom-0 text-[7px] font-semibold">
                  {index + 1}
                </span>
              ) : null}
            </button>
          );
        })}
      </nav>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <div className="flex min-h-0 flex-1 flex-col px-2.5 py-2">
          <p className="mb-2 shrink-0 text-[9px] font-semibold tracking-wide text-zinc-400 uppercase">
            {numbered ? `${step + 1} · ` : ""}
            {steps[step]?.label}
          </p>
          <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
        </div>
        <div className="flex shrink-0 items-center justify-between gap-2 border-t border-zinc-100 px-2.5 py-2">
          <button
            type="button"
            disabled={step === 0 || busy}
            onClick={() => onStep(Math.max(0, step - 1))}
            className="rounded border border-zinc-200 bg-white px-2.5 py-1 text-[10px] font-medium text-zinc-600 hover:bg-zinc-50 disabled:cursor-default disabled:opacity-40"
          >
            Back
          </button>
          <div className="flex min-w-0 items-center gap-2">
            {message ? (
              <p className="min-w-0 truncate text-[10px] text-zinc-500" title={message}>
                {message}
              </p>
            ) : null}
            {last ? (
              <button
                type="button"
                disabled={busy || !canAdvance}
                onClick={onRun}
                className={`${FOOTER_BUTTON} bg-zinc-900 text-white hover:bg-zinc-800`}
              >
                {busy ? <Loader2 className="size-3 animate-spin" /> : "Run"}
              </button>
            ) : (
              <button
                type="button"
                disabled={!canAdvance}
                onClick={() => onStep(step + 1)}
                className={`${FOOTER_BUTTON} bg-zinc-900 text-white hover:bg-zinc-800`}
              >
                Next
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
