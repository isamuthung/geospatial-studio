"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Copy } from "lucide-react";

import {
  parseInspectFieldValue,
  type InspectValuePart,
} from "@/lib/inspect-field-value";

function PartList({ parts }: { parts: InspectValuePart[] }) {
  return (
    <>
      {parts.map((p, i) =>
        p.kind === "url" ? (
          <a
            key={i}
            href={p.href}
            target="_blank"
            rel="noopener noreferrer"
            className="break-all text-[var(--accent)] underline underline-offset-2"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
          >
            {p.text}
          </a>
        ) : (
          <span key={i}>{p.text}</span>
        ),
      )}
    </>
  );
}

export function InspectFieldValue({
  raw,
  fieldName,
  onPopout,
}: {
  raw: unknown;
  fieldName?: string;
  onPopout?: (el: HTMLElement, text: string) => void;
}) {
  const view = parseInspectFieldValue(raw, fieldName);
  const [copied, setCopied] = useState(false);
  const copiedTimer = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copiedTimer.current) window.clearTimeout(copiedTimer.current);
    };
  }, []);

  const copy = () => {
    if (!view.showCopy || !view.raw) return;
    void navigator.clipboard.writeText(view.raw).then(
      () => {
        setCopied(true);
        if (copiedTimer.current) window.clearTimeout(copiedTimer.current);
        copiedTimer.current = window.setTimeout(() => setCopied(false), 1400);
      },
      () => undefined,
    );
  };

  if (view.empty) {
    return <span className="text-zinc-400">—</span>;
  }

  return (
    <div className="flex min-w-0 flex-1 items-start gap-0.5">
      <div
        className={`min-w-0 flex-1 text-[10px] font-medium text-zinc-800 ${
          view.hasUrl || view.multiline
            ? "whitespace-pre-wrap break-words leading-snug"
            : "cursor-pointer truncate"
        }`}
        style={
          view.hasUrl || view.multiline
            ? { lineHeight: 1.35 }
            : { lineHeight: "22px" }
        }
        title={view.hasUrl ? undefined : view.raw}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          if (view.hasUrl) return;
          onPopout?.(e.currentTarget, view.raw);
        }}
      >
        {view.lines.map((parts, i) => (
          <span
            key={i}
            className={view.multiline || view.hasUrl ? "block min-w-0" : undefined}
          >
            {parts.length ? <PartList parts={parts} /> : "\u00a0"}
          </span>
        ))}
      </div>
      {view.showCopy ? (
        <button
          type="button"
          title={copied ? "Copied" : "Copy value"}
          aria-label={copied ? "Copied" : "Copy value"}
          className="mt-px shrink-0 rounded p-0.5 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            copy();
          }}
        >
          {copied ? (
            <Check className="size-3" strokeWidth={2} />
          ) : (
            <Copy className="size-3" strokeWidth={1.75} />
          )}
        </button>
      ) : null}
    </div>
  );
}
