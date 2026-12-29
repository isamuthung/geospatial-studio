"use client";

export type SourcesContentPane = "list" | "hunt" | "read";
export type SourcesRightMode = "sources" | "view";

const MODES: { id: SourcesRightMode; label: string }[] = [
  { id: "sources", label: "Sources" },
  { id: "view", label: "View" },
];

export function contentPaneToSourcesMode(
  pane?: SourcesContentPane | null,
): SourcesRightMode {
  if (pane === "read") return "view";
  return "sources";
}

export function sourcesModeToContentPane(mode: SourcesRightMode): SourcesContentPane {
  if (mode === "view") return "read";
  return "list";
}

export function SourcesModeToggle({
  value,
  onChange,
}: {
  value: SourcesRightMode;
  onChange: (mode: SourcesRightMode) => void;
}) {
  return (
    <div
      className="inline-flex h-8 shrink-0 items-center rounded-md border border-zinc-200 p-0.5"
      role="tablist"
      aria-label="Sources mode"
    >
      {MODES.map((m) => {
        const on = value === m.id;
        return (
          <button
            key={m.id}
            type="button"
            role="tab"
            aria-selected={on}
            title={m.label}
            onClick={() => onChange(m.id)}
            className={`inline-flex h-7 items-center rounded px-2 text-[12px] font-semibold ${
              on
                ? "bg-zinc-900 text-white"
                : "text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900"
            }`}
          >
            {m.label}
          </button>
        );
      })}
    </div>
  );
}
