"use client";

import { useRef, useState } from "react";
import { Lock, LockOpen } from "lucide-react";

export const SHEET_UNLOCK_HOLD_MS = 1000;

/**
 * Click locks. Hold one second to unlock; a bar fills left to right.
 * Used beside Saved view and on geospatial column headers.
 */
export function SheetHoldLockButton({
  locked,
  onLock,
  onUnlock,
  onTap,
  title,
  label,
  className = "",
  iconClassName = "size-2.5",
}: {
  locked: boolean;
  onLock: () => void;
  onUnlock: () => void;
  /** A short click on a locked control, which does not unlock it. */
  onTap?: () => void;
  title: string;
  label?: string;
  className?: string;
  iconClassName?: string;
}) {
  const [holdPct, setHoldPct] = useState(0);
  const holdRef = useRef<{
    start: number;
    frame: number;
    done: boolean;
  } | null>(null);
  const skipClickRef = useRef(false);

  function clearHold() {
    const cur = holdRef.current;
    if (cur) window.cancelAnimationFrame(cur.frame);
    holdRef.current = null;
    setHoldPct(0);
  }

  function tick() {
    const cur = holdRef.current;
    if (!cur) return;
    const pct = Math.min(
      100,
      ((performance.now() - cur.start) / SHEET_UNLOCK_HOLD_MS) * 100,
    );
    setHoldPct(pct);
    if (pct >= 100) {
      cur.done = true;
      holdRef.current = null;
      setHoldPct(0);
      skipClickRef.current = true;
      onUnlock();
      return;
    }
    cur.frame = window.requestAnimationFrame(tick);
  }

  return (
    <button
      type="button"
      tabIndex={-1}
      title={title}
      aria-label={title}
      onPointerDown={(e) => {
        e.preventDefault();
        e.stopPropagation();
        if (!locked) return;
        clearHold();
        holdRef.current = {
          start: performance.now(),
          frame: window.requestAnimationFrame(tick),
          done: false,
        };
        const onUp = () => {
          const cur = holdRef.current;
          window.removeEventListener("pointerup", onUp);
          window.removeEventListener("pointercancel", onUp);
          if (!cur?.done) clearHold();
        };
        window.addEventListener("pointerup", onUp);
        window.addEventListener("pointercancel", onUp);
      }}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        if (skipClickRef.current) {
          skipClickRef.current = false;
          return;
        }
        if (locked) {
          onTap?.();
          return;
        }
        onLock();
      }}
      className={`relative z-10 inline-flex shrink-0 items-center justify-center overflow-hidden rounded-sm ${
        label ? "h-6 min-w-[3.25rem] px-1" : "h-4 min-w-4"
      } ${
        locked
          ? "border border-zinc-300 bg-white text-zinc-800"
          : "text-zinc-400 hover:text-zinc-600"
      } ${className}`}
    >
      {holdPct > 0 ? (
        <span
          aria-hidden
          className="absolute inset-y-0 left-0 bg-zinc-900/25"
          style={{ width: `${holdPct}%` }}
        />
      ) : null}
      <span className="relative z-10 inline-flex items-center gap-1">
        {locked ? (
          <Lock className={iconClassName} strokeWidth={2.25} />
        ) : (
          <LockOpen className={iconClassName} strokeWidth={2.25} />
        )}
        {label ? (
          <span className="text-[10px] font-medium leading-none">{label}</span>
        ) : null}
      </span>
    </button>
  );
}
