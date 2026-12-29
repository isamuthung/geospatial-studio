"use client";

import { styleTitleCase } from "@/lib/style-title-case";

export type StyleFolderOption = {
  id: string;
  name: string;
  children?: { id: string; name: string }[];
};

export function resolveStyleFilter(
  folder: string,
  folders: StyleFolderOption[],
): string {
  if (folder === "all" || folders.some((f) => f.id === folder)) return folder;
  for (const f of folders) {
    if (f.children?.some((c) => c.id === folder)) return f.id;
  }
  return "all";
}

export function StyleFolderBar({
  folders,
  value,
  onChange,
  compact = false,
}: {
  folders: StyleFolderOption[];
  value: string;
  onChange: (id: string) => void;
  compact?: boolean;
}) {
  const mine = folders.filter((f) => f.id === "custom");
  const rest = folders.filter((f) => f.id !== "custom");
  const chips: { id: string; name: string }[] = [
    { id: "all", name: "All" },
    ...mine.map((f) => ({ id: f.id, name: f.name })),
    ...rest.map((f) => ({ id: f.id, name: f.name })),
  ];

  return (
    <div className="no-scrollbar flex flex-nowrap gap-1.5 overflow-x-auto">
      {chips.map((c) => {
        const active = value === c.id;
        return (
          <button
            key={c.id}
            type="button"
            onClick={() => onChange(c.id)}
            className={`shrink-0 rounded-full ${
              compact ? "px-2 py-0.5 text-[11px]" : "px-2.5 py-1 text-[12px]"
            } ${
              active
                ? "bg-slate-800 text-white"
                : "bg-slate-100 text-slate-600 hover:bg-slate-200"
            }`}
          >
            {styleTitleCase(c.name)}
          </button>
        );
      })}
    </div>
  );
}
