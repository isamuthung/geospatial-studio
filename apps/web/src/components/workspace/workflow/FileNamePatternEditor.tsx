"use client";

import { useRef } from "react";

export const FILE_NAME_TOKEN_CHIPS = [
  { token: "{county}", label: "County" },
  { token: "{map}", label: "Map" },
  { token: "{project}", label: "Project" },
  { token: "{row}", label: "Row" },
] as const;

type Props = {
  value: string;
  onChange: (next: string) => void;
  placeholder?: string;
};

/**
 * Filename pattern field: type plain text and drop/click variable chips.
 * Pattern stays a string like `{county} Report — {project}`.
 */
export function FileNamePatternEditor({
  value,
  onChange,
  placeholder = "{county} - {map}",
}: Props) {
  const inputRef = useRef<HTMLInputElement>(null);

  function insertToken(token: string) {
    const el = inputRef.current;
    if (!el) {
      onChange(`${value}${token}`);
      return;
    }
    const start = el.selectionStart ?? value.length;
    const end = el.selectionEnd ?? value.length;
    const next = value.slice(0, start) + token + value.slice(end);
    onChange(next);
    requestAnimationFrame(() => {
      el.focus();
      const caret = start + token.length;
      el.setSelectionRange(caret, caret);
    });
  }

  return (
    <div className="space-y-1.5">
      <input
        ref={inputRef}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onDragOver={(e) => {
          if (e.dataTransfer.types.includes("text/plain")) {
            e.preventDefault();
            e.dataTransfer.dropEffect = "copy";
          }
        }}
        onDrop={(e) => {
          e.preventDefault();
          const token = e.dataTransfer.getData("text/plain");
          if (!token.startsWith("{") || !token.endsWith("}")) return;
          insertToken(token);
        }}
        placeholder={placeholder}
        className="w-full rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-[10px] outline-none focus:border-zinc-400"
        spellCheck={false}
      />
      <div className="flex flex-wrap items-center gap-1">
        {FILE_NAME_TOKEN_CHIPS.map((chip) => (
          <button
            key={chip.token}
            type="button"
            draggable
            onDragStart={(e) => {
              e.dataTransfer.setData("text/plain", chip.token);
              e.dataTransfer.effectAllowed = "copy";
            }}
            onClick={() => insertToken(chip.token)}
            className="cursor-grab rounded-full border border-[var(--accent-muted)] bg-[var(--accent-soft)] px-2 py-0.5 text-[9px] font-medium text-[var(--accent)] active:cursor-grabbing"
            title={`Insert ${chip.token}`}
          >
            {chip.label}
          </button>
        ))}
      </div>
    </div>
  );
}
