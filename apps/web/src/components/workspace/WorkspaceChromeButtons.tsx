"use client";

import {
  forwardRef,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from "react";
import { Wrench } from "lucide-react";

export function HeaderChromeBtn({
  title,
  label,
  showLabel,
  density = "compact",
  tone,
  href,
  onClick,
  onPointerEnter,
  children,
}: {
  title: string;
  label?: string;
  showLabel?: boolean;
  density?: "compact" | "standard";
  tone?: "success";
  href?: string;
  onClick?: () => void;
  onPointerEnter?: () => void;
  children: ReactNode;
}) {
  const std = density === "standard";
  const className = `inline-flex items-center justify-center gap-1 rounded-md text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 ${
    std ? "h-8 min-w-8 px-1.5 text-xs" : "h-7 min-w-7 px-1 text-[11px]"
  } ${tone === "success" ? "text-emerald-600 hover:text-emerald-700" : ""}`;
  const body = (
    <>
      <span className="flex size-3.5 shrink-0 items-center justify-center">
        {children}
      </span>
      {showLabel && label ? (
        <span className="max-w-[4.5rem] truncate font-medium">{label}</span>
      ) : null}
    </>
  );
  if (href) {
    return (
      <a
        href={href}
        title={title}
        className={className}
        onPointerEnter={onPointerEnter}
      >
        {body}
      </a>
    );
  }
  return (
    <button
      type="button"
      title={title}
      onClick={onClick}
      onPointerEnter={onPointerEnter}
      className={className}
    >
      {body}
    </button>
  );
}

export const IconBtn = forwardRef<
  HTMLButtonElement,
  {
    title: string;
    /** Hover-expand label; defaults to `title`. */
    label?: string;
    /** Always show icon + label (no hover expand). */
    showLabel?: boolean;
    /** Icon only. Hover does not expand the label. */
    iconOnly?: boolean;
    onClick: () => void;
    children: ReactNode;
    density?: "compact" | "standard";
    active?: boolean;
    disabled?: boolean;
    onMouseDown?: (e: ReactMouseEvent<HTMLButtonElement>) => void;
  }
>(function IconBtn(
  {
    title,
    label,
    showLabel = false,
    iconOnly = false,
    onClick,
    children,
    density = "compact",
    active = false,
    disabled = false,
    onMouseDown,
  },
  ref,
) {
  const [expanded, setExpanded] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const std = density === "standard";
  const text = label ?? title;
  const labelOpen = !iconOnly && (showLabel || expanded);

  function clearHover() {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = null;
    setExpanded(false);
  }

  return (
    <button
      ref={ref}
      type="button"
      title={title}
      disabled={disabled}
      onClick={onClick}
      onMouseDown={onMouseDown}
      onMouseEnter={() => {
        if (disabled || showLabel || iconOnly) return;
        timerRef.current = setTimeout(() => setExpanded(true), 225);
      }}
      onMouseLeave={clearHover}
      onBlur={clearHover}
      className={`flex items-center overflow-hidden rounded disabled:cursor-not-allowed disabled:opacity-40 ${
        std ? "h-8 px-2" : "h-7 px-1.5"
      } ${
        active
          ? "bg-[var(--accent-soft)] text-[var(--accent)]"
          : showLabel
            ? "text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"
            : "text-zinc-500 hover:bg-zinc-100 hover:text-zinc-800"
      }`}
    >
      <span
        className={`flex shrink-0 items-center justify-center ${
          std ? "size-4" : "size-3.5"
        }`}
      >
        {children}
      </span>
      <span
        className={`overflow-hidden whitespace-nowrap font-medium ${
          showLabel ? "" : "transition-all duration-200"
        } ${std ? "text-[11px]" : "text-[10px]"} ${
          labelOpen ? "ml-1 max-w-[9rem] opacity-100" : "ml-0 max-w-0 opacity-0"
        }`}
      >
        {text}
      </span>
    </button>
  );
});

export function FloatBtn({
  title,
  onClick,
  children,
  density = "compact",
  active,
  showLabel = false,
  badge = null,
}: {
  title: string;
  onClick: () => void;
  children: ReactNode;
  density?: "compact" | "standard";
  active?: boolean;
  /** Always show icon + title (Toolbox). Other ribbon buttons expand on hover. */
  showLabel?: boolean;
  badge?: ReactNode;
}) {
  const [expanded, setExpanded] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const std = density === "standard";
  const labelOpen = showLabel || expanded;

  function clearHover() {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = null;
    setExpanded(false);
  }

  return (
    <button
      type="button"
      title={title}
      onClick={onClick}
      onMouseEnter={() => {
        if (showLabel) return;
        timerRef.current = setTimeout(() => setExpanded(true), 225);
      }}
      onMouseLeave={clearHover}
      onBlur={clearHover}
      className={`flex items-center gap-0 overflow-hidden rounded-full transition-[padding] ${
        std ? "h-9 px-2.5" : "h-8 px-2"
      } ${
        active
          ? "bg-[var(--accent-soft)] text-[var(--accent)]"
          : "text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"
      }`}
    >
      <span
        className={`flex shrink-0 items-center justify-center ${
          std ? "size-[18px]" : "size-4"
        }`}
      >
        {children}
      </span>
      <span
        className={`overflow-hidden whitespace-nowrap font-medium ${
          showLabel ? "" : "transition-all duration-200"
        } ${std ? "text-[11px]" : "text-[10px]"} ${
          labelOpen ? "ml-1.5 max-w-[7rem] opacity-100" : "ml-0 max-w-0 opacity-0"
        }`}
      >
        {title}
      </span>
      {badge}
    </button>
  );
}

export function MapChromeBtn({
  title,
  onClick,
  children,
  active,
  density = "compact",
}: {
  title: string;
  onClick: () => void;
  children: ReactNode;
  active?: boolean;
  density?: "compact" | "standard";
}) {
  const std = density === "standard";
  return (
    <button
      type="button"
      title={title}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      className={`flex items-center justify-center border-b border-zinc-100 last:border-b-0 ${
        std ? "size-9 text-base" : "size-8 text-sm"
      } ${
        active
          ? "bg-[var(--accent-soft)] text-[var(--accent)]"
          : "text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900"
      }`}
    >
      {children}
    </button>
  );
}

export function UndoIcon() {
  return (
    <svg viewBox="0 0 16 16" className="size-3.5" fill="none" aria-hidden>
      <path d="M4 6h6a3 3 0 010 6H7" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
      <path d="M4 6l2.2-2.2M4 6l2.2 2.2" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  );
}
export function CheckTiny() {
  return (
    <svg viewBox="0 0 12 12" className="size-3" fill="none" aria-hidden>
      <path d="M2.5 6.5l2.2 2.2L9.5 3.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}
export function HomeIcon() {
  return (
    <svg viewBox="0 0 16 16" className="size-3.5" fill="none" aria-hidden>
      <path d="M2.5 7.5L8 2.5l5.5 5V13a1 1 0 01-1 1H3.5a1 1 0 01-1-1V7.5z" stroke="currentColor" strokeWidth="1.3" />
    </svg>
  );
}
export function GearIcon() {
  return (
    <svg viewBox="0 0 16 16" className="size-3.5" fill="none" aria-hidden>
      <path
        d="M6.6 1.8h2.8l.35 1.35a4.8 4.8 0 011.15.66l1.35-.4 1.4 1.4-.4 1.35c.28.35.5.74.66 1.15L14.2 6.6v2.8l-1.35.35a4.8 4.8 0 01-.66 1.15l.4 1.35-1.4 1.4-1.35-.4a4.8 4.8 0 01-1.15.66L9.4 14.2H6.6l-.35-1.35a4.8 4.8 0 01-1.15-.66l-1.35.4-1.4-1.4.4-1.35a4.8 4.8 0 01-.66-1.15L1.8 9.4V6.6l1.35-.35c.16-.41.38-.8.66-1.15l-.4-1.35 1.4-1.4 1.35.4c.35-.28.74-.5 1.15-.66L6.6 1.8z"
        stroke="currentColor"
        strokeWidth="1.15"
        strokeLinejoin="round"
      />
      <circle cx="8" cy="8" r="2.1" stroke="currentColor" strokeWidth="1.2" />
    </svg>
  );
}
export function SplitEqualIcon() {
  return (
    <svg viewBox="0 0 16 16" className="size-3.5" fill="none" aria-hidden>
      <rect x="2" y="3" width="5" height="10" rx="1" stroke="currentColor" strokeWidth="1.2" />
      <rect x="9" y="3" width="5" height="10" rx="1" stroke="currentColor" strokeWidth="1.2" />
    </svg>
  );
}
export function ExportIcon() {
  return (
    <svg viewBox="0 0 16 16" className="size-3.5" fill="none" aria-hidden>
      <path d="M8 2v7M5.5 4.5L8 2l2.5 2.5M3 10v2.5A1.5 1.5 0 004.5 14h7a1.5 1.5 0 001.5-1.5V10" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
    </svg>
  );
}
export function GridIcon() {
  return (
    <svg viewBox="0 0 16 16" className="size-3.5" fill="none" aria-hidden>
      <rect x="2.5" y="2.5" width="4.5" height="4.5" rx="0.8" stroke="currentColor" strokeWidth="1.2" />
      <rect x="9" y="2.5" width="4.5" height="4.5" rx="0.8" stroke="currentColor" strokeWidth="1.2" />
      <rect x="2.5" y="9" width="4.5" height="4.5" rx="0.8" stroke="currentColor" strokeWidth="1.2" />
      <rect x="9" y="9" width="4.5" height="4.5" rx="0.8" stroke="currentColor" strokeWidth="1.2" />
    </svg>
  );
}
export function PlusIcon() {
  return (
    <svg viewBox="0 0 16 16" className="size-3.5" fill="none" aria-hidden>
      <path d="M8 3v10M3 8h10" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

/** Bold open-end wrench — Toolbox. */
export function BasicAnalysisIcon() {
  return <Wrench className="size-3.5" strokeWidth={2.25} aria-hidden />;
}

export const ToolboxIcon = BasicAnalysisIcon;

export function WrenchIcon() {
  return (
    <svg viewBox="0 0 16 16" className="size-3.5" fill="none" aria-hidden>
      <path d="M10.5 2.5a3 3 0 00-3.8 3.8L3 10v3h3l3.7-3.7a3 3 0 003.8-3.8L11.5 7.5 10.5 2.5z" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
    </svg>
  );
}
export function PencilIcon() {
  return (
    <svg viewBox="0 0 12 12" className="size-3" fill="none" aria-hidden>
      <path d="M7.5 2.5l2 2L4 10H2V8l5.5-5.5z" stroke="currentColor" strokeWidth="1.1" strokeLinejoin="round" />
    </svg>
  );
}
export function InfoTiny() {
  return (
    <svg viewBox="0 0 12 12" className="size-3" fill="none" aria-hidden>
      <circle cx="6" cy="6" r="4.25" stroke="currentColor" strokeWidth="1.1" />
      <path d="M6 5.2V8.2M6 3.8h.01" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" />
    </svg>
  );
}
export function EyeIcon() {
  return (
    <svg viewBox="0 0 12 12" className="size-3" fill="none" aria-hidden>
      <path d="M1.5 6s1.8-3 4.5-3 4.5 3 4.5 3-1.8 3-4.5 3-4.5-3-4.5-3z" stroke="currentColor" strokeWidth="1.1" />
      <circle cx="6" cy="6" r="1.2" stroke="currentColor" strokeWidth="1.1" />
    </svg>
  );
}

