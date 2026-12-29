"use client";

import {
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { ChevronRight } from "lucide-react";

export type BlockMenuItem = {
  label: string;
  onClick: () => void;
  danger?: boolean;
  disabled?: boolean;
  /** Shown via toast when a disabled item is clicked (no silent no-op). */
  disabledReason?: string;
  section?: "primary" | "transforms" | "destructive";
  icon?: ReactNode;
  /** Keep the menu open after click (e.g. opens a submenu). */
  keepOpen?: boolean;
  /** Flyout to the right of this row. */
  submenu?: BlockMenuItem[];
  /** Custom panel to the right (Settings). Stays open while interacting. */
  flyout?: ReactNode;
};

type Props = {
  open: boolean;
  onClose: () => void;
  items: BlockMenuItem[];
  onToast?: (msg: string) => void;
};

type Coords = { top: number; left: number };

const MENU_WIDTH = 200;
const SUB_WIDTH = 220;
const FLYOUT_WIDTH = 232;
const GAP = 4;
const EDGE = 8;

/**
 * Board block overflow menus. Portaled to document.body and stacked above the
 * workspace ribbon so a block near the top is not clipped.
 */
export function BlockActionsMenu({ open, onClose, items, onToast }: Props) {
  const anchorRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [coords, setCoords] = useState<Coords | null>(null);

  useLayoutEffect(() => {
    if (!open) {
      return;
    }

    const triggerRect = (): DOMRect | null => {
      const anchor = anchorRef.current;
      if (!anchor) return null;
      const parent = anchor.parentElement;
      const btn = parent?.querySelector("button");
      return (btn ?? parent ?? anchor).getBoundingClientRect();
    };

    const place = (menuH: number) => {
      const r = triggerRect();
      if (!r) return;
      const spaceBelow = window.innerHeight - r.bottom - EDGE;
      const spaceAbove = r.top - EDGE;
      const openUp = spaceAbove > spaceBelow;

      let top: number;
      if (openUp) {
        top = r.top - GAP - menuH;
        if (top < EDGE) top = EDGE;
      } else {
        top = r.bottom + GAP;
        if (top + menuH > window.innerHeight - EDGE) {
          top = Math.max(EDGE, window.innerHeight - EDGE - menuH);
        }
      }

      setCoords({
        top,
        left: Math.min(
          window.innerWidth - MENU_WIDTH - EDGE,
          Math.max(EDGE, r.right - MENU_WIDTH),
        ),
      });
    };

    const estimatedH = Math.max(40, items.length * 28 + 16);
    place(estimatedH);

    const refine = () => {
      const h = menuRef.current?.offsetHeight;
      if (h && h > 0) place(h);
    };
    const raf = requestAnimationFrame(refine);

    window.addEventListener("scroll", refine, true);
    window.addEventListener("resize", refine);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("scroll", refine, true);
      window.removeEventListener("resize", refine);
    };
  }, [open, items.length]);

  const primary = items.filter((i) => !i.section || i.section === "primary");
  const transforms = items.filter((i) => i.section === "transforms");
  const destructive = items.filter((i) => i.section === "destructive");

  return (
    <>
      <div
        ref={anchorRef}
        className="pointer-events-none absolute top-full right-0 h-0 w-0"
        aria-hidden
      />
      {open && coords
        ? createPortal(
            <div
              ref={menuRef}
              data-interactive
              data-block-menu
              className="fixed z-[360] min-w-[12.5rem] rounded-md border border-zinc-200 bg-white py-1 text-[11px] shadow-xl"
              style={{ top: coords.top, left: coords.left }}
              onClick={(e) => e.stopPropagation()}
              onPointerDown={(e) => e.stopPropagation()}
            >
              <Section rows={primary} onClose={onClose} onToast={onToast} />
              {transforms.length ? <Divider /> : null}
              <Section rows={transforms} onClose={onClose} onToast={onToast} />
              {destructive.length ? <Divider /> : null}
              <Section rows={destructive} onClose={onClose} onToast={onToast} />
            </div>,
            document.body,
          )
        : null}
    </>
  );
}

function Section({
  rows,
  onClose,
  onToast,
}: {
  rows: BlockMenuItem[];
  onClose: () => void;
  onToast?: (msg: string) => void;
}) {
  if (!rows.length) return null;
  return (
    <>
      {rows.map((row) => (
        <MenuRow key={row.label} row={row} onClose={onClose} onToast={onToast} />
      ))}
    </>
  );
}

function MenuRow({
  row,
  onClose,
  onToast,
}: {
  row: BlockMenuItem;
  onClose: () => void;
  onToast?: (msg: string) => void;
}) {
  const btnRef = useRef<HTMLButtonElement>(null);
  const [subOpen, setSubOpen] = useState(false);
  const [subCoords, setSubCoords] = useState<Coords | null>(null);
  const closeTimer = useRef<number | null>(null);
  const hasSub = Boolean(row.submenu?.length);
  const hasFlyout = Boolean(row.flyout);
  const hasAside = hasSub || hasFlyout;
  const asideW = hasFlyout ? FLYOUT_WIDTH : SUB_WIDTH;

  function clearClose() {
    if (closeTimer.current != null) {
      window.clearTimeout(closeTimer.current);
      closeTimer.current = null;
    }
  }

  function scheduleClose() {
    clearClose();
    closeTimer.current = window.setTimeout(() => setSubOpen(false), 160);
  }

  useLayoutEffect(() => {
    return () => {
      if (closeTimer.current != null) window.clearTimeout(closeTimer.current);
    };
  }, []);

  useLayoutEffect(() => {
    if (!subOpen || !btnRef.current) {
      setSubCoords(null);
      return;
    }
    const r = btnRef.current.getBoundingClientRect();
    const openLeft = r.right + GAP + asideW > window.innerWidth - EDGE;
    let top = r.top;
    const subH = hasFlyout
      ? 168
      : Math.max(40, (row.submenu?.length || 1) * 28 + 8);
    if (top + subH > window.innerHeight - EDGE) {
      top = Math.max(EDGE, window.innerHeight - EDGE - subH);
    }
    setSubCoords({
      top,
      left: openLeft ? r.left - GAP - asideW : r.right + GAP,
    });
  }, [subOpen, row.submenu?.length, asideW, hasFlyout]);

  const tone = row.danger
    ? "text-red-600 hover:bg-red-50"
    : "text-zinc-700 hover:bg-zinc-50";
  const iconTone = row.danger ? "text-red-500" : "text-zinc-500";

  return (
    <div
      onMouseEnter={() => {
        if (!hasAside) return;
        clearClose();
        setSubOpen(true);
      }}
      onMouseLeave={() => {
        if (hasAside) scheduleClose();
      }}
    >
      <button
        ref={btnRef}
        type="button"
        data-interactive
        title={row.disabled ? row.disabledReason : undefined}
        aria-disabled={row.disabled || undefined}
        aria-haspopup={hasAside || undefined}
        aria-expanded={hasAside ? subOpen : undefined}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          e.preventDefault();
          if (row.disabled) {
            if (row.disabledReason && onToast) onToast(row.disabledReason);
            onClose();
            return;
          }
          if (hasAside) {
            clearClose();
            setSubOpen(true);
            return;
          }
          row.onClick();
          if (!row.keepOpen) onClose();
        }}
        className={`flex w-full cursor-pointer items-center gap-2 px-2.5 py-1.5 text-left ${
          row.disabled ? "cursor-not-allowed opacity-40" : ""
        } ${tone}`}
      >
        <span
          className={`flex size-3.5 shrink-0 items-center justify-center [&>svg]:size-3.5 ${iconTone}`}
          aria-hidden
        >
          {row.icon ?? <DotIcon />}
        </span>
        <span className="min-w-0 flex-1">{row.label}</span>
        {hasAside ? (
          <ChevronRight className="size-3 shrink-0 text-zinc-400" strokeWidth={2} />
        ) : null}
      </button>
      {hasFlyout && subOpen && subCoords
        ? createPortal(
            <div
              data-interactive
              data-block-menu
              className="fixed z-[370] rounded-md border border-zinc-200 bg-white p-2.5 text-[11px] shadow-xl"
              style={{
                top: subCoords.top,
                left: subCoords.left,
                width: FLYOUT_WIDTH,
              }}
              onMouseEnter={clearClose}
              onMouseLeave={scheduleClose}
              onClick={(e) => e.stopPropagation()}
              onPointerDown={(e) => e.stopPropagation()}
            >
              {row.flyout}
            </div>,
            document.body,
          )
        : null}
      {hasSub && subOpen && subCoords
        ? createPortal(
            <div
              data-interactive
              data-block-menu
              className="fixed z-[370] min-w-[11rem] rounded-md border border-zinc-200 bg-white py-1 text-[11px] shadow-xl"
              style={{
                top: subCoords.top,
                left: subCoords.left,
                width: SUB_WIDTH,
              }}
              onMouseEnter={clearClose}
              onMouseLeave={scheduleClose}
              onClick={(e) => e.stopPropagation()}
              onPointerDown={(e) => e.stopPropagation()}
            >
              {(row.submenu || []).map((child) => (
                <button
                  key={child.label}
                  type="button"
                  data-interactive
                  title={child.disabled ? child.disabledReason : undefined}
                  aria-disabled={child.disabled || undefined}
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    e.preventDefault();
                    if (child.disabled) {
                      if (child.disabledReason && onToast) {
                        onToast(child.disabledReason);
                      }
                      onClose();
                      return;
                    }
                    child.onClick();
                    onClose();
                  }}
                  className={`flex w-full cursor-pointer items-center gap-2 px-2.5 py-1.5 text-left ${
                    child.disabled ? "cursor-not-allowed opacity-40" : ""
                  } ${
                    child.danger
                      ? "text-red-600 hover:bg-red-50"
                      : "text-zinc-700 hover:bg-zinc-50"
                  }`}
                >
                  <span
                    className={`flex size-3.5 shrink-0 items-center justify-center [&>svg]:size-3.5 ${
                      child.danger ? "text-red-500" : "text-zinc-500"
                    }`}
                    aria-hidden
                  >
                    {child.icon ?? <DotIcon />}
                  </span>
                  <span className="min-w-0 flex-1">{child.label}</span>
                </button>
              ))}
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}

function Divider() {
  return <div className="my-1 border-t border-zinc-100" />;
}

function DotIcon() {
  return (
    <svg viewBox="0 0 16 16" className="size-3.5" fill="currentColor" aria-hidden>
      <circle cx="8" cy="8" r="1.75" />
    </svg>
  );
}

export function MenuIconBtn({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      data-interactive
      title={label}
      aria-label={label}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      className="inline-flex size-6 cursor-pointer items-center justify-center rounded text-zinc-500 hover:bg-zinc-100 hover:text-zinc-800"
    >
      {children}
    </button>
  );
}
