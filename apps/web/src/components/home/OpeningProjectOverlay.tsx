"use client";

import { Loader2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

/** Same cover used on Home → Projects while the workspace hydrates. */
export function OpeningProjectOverlay({
  name,
  title = "Opening Project",
  open,
  onCancel,
}: {
  name?: string | null;
  /** Main line. Defaults to Opening Project. */
  title?: string;
  /** When set, this is the only on/off switch. `name` is just the subtitle. */
  open?: boolean;
  /** Back / Escape / backdrop — drop the cover without leaving Home hung. */
  onCancel?: () => void;
}) {
  const visible = open !== undefined ? open : Boolean(name);
  useEffect(() => {
    if (!visible) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [visible]);

  useEffect(() => {
    if (!visible || !onCancel) return;
    function onKey(e: KeyboardEvent) {
      if (e.key !== "Escape") return;
      e.preventDefault();
      onCancel?.();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [visible, onCancel]);

  if (!visible || typeof document === "undefined") return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[200] flex items-center justify-center p-6"
      role="alertdialog"
      aria-modal="true"
      aria-live="assertive"
      aria-label={name ? `${title}: ${name}` : title}
    >
      <div
        className="absolute inset-0 bg-zinc-950/35 backdrop-blur-[2px]"
        onClick={onCancel}
      />
      <div className="relative flex min-w-[240px] max-w-sm flex-col items-center gap-3 rounded-xl border border-zinc-200/90 bg-white px-6 py-5 shadow-[0_20px_50px_-24px_rgba(15,23,42,0.45)]">
        <Loader2
          className="size-5 animate-spin text-zinc-700"
          strokeWidth={2}
          aria-hidden
        />
        <div className="text-center">
          <p className="text-sm font-semibold tracking-tight text-zinc-900">
            {title}
          </p>
          {name ? (
            <p className="mt-1 truncate text-xs text-zinc-500">{name}</p>
          ) : null}
        </div>
        {onCancel ? (
          <button
            type="button"
            onClick={onCancel}
            className="text-[11px] font-medium text-zinc-500 hover:text-zinc-800"
          >
            Cancel
          </button>
        ) : null}
      </div>
    </div>,
    document.body,
  );
}

/** Full-screen cover on click, then the route. Same blur as Opening Project. */
export function OpeningCoverLink({
  href,
  title,
  className,
  children,
}: {
  href: string;
  title: string;
  className?: string;
  children: ReactNode;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const cancelled = useRef(false);

  return (
    <>
      <Link
        href={href}
        prefetch
        className={className}
        onClick={(event) => {
          if (
            event.metaKey ||
            event.ctrlKey ||
            event.shiftKey ||
            event.altKey ||
            event.button !== 0
          ) {
            return;
          }
          event.preventDefault();
          cancelled.current = false;
          setOpen(true);
          window.setTimeout(() => {
            if (!cancelled.current) router.push(href);
          }, 0);
        }}
      >
        {children}
      </Link>
      <OpeningProjectOverlay
        open={open}
        title={title}
        onCancel={() => {
          cancelled.current = true;
          setOpen(false);
        }}
      />
    </>
  );
}
