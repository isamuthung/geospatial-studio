import { Loader2 } from "lucide-react";

/** Shown as soon as Home navigates — match the workspace light board. */
export default function ProjectLoading() {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-[#eef0f3]">
      <div className="flex min-w-[240px] max-w-sm flex-col items-center gap-3 rounded-xl border border-zinc-200/90 bg-white px-6 py-5 shadow-[0_20px_50px_-24px_rgba(15,23,42,0.45)]">
        <Loader2
          className="size-5 animate-spin text-zinc-700"
          strokeWidth={2}
          aria-hidden
        />
        <p className="text-sm font-semibold tracking-tight text-zinc-900">
          Opening Project
        </p>
      </div>
    </div>
  );
}
