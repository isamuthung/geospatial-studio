"use client";

import { useLayoutEffect, type RefObject } from "react";

export type AnchoredMenuPos = { top: number; left: number };

export type MenuAnchor = { x: number; y: number };

/** Keep a box under/centered on `anchor` fully inside the viewport. */
export function clampMenuBox(
  anchor: MenuAnchor,
  size: { width: number; height: number },
  opts?: { pad?: number; offsetY?: number; align?: "left" | "center" },
): AnchoredMenuPos {
  const pad = opts?.pad ?? 8;
  const offsetY = opts?.offsetY ?? 4;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const w = Math.max(1, Math.min(size.width, Math.max(pad, vw - pad * 2)));
  const h = Math.max(1, size.height);
  let left = opts?.align === "left" ? anchor.x : anchor.x - w / 2;
  let top = anchor.y + offsetY;
  left = Math.max(pad, Math.min(left, vw - w - pad));
  if (top + h > vh - pad && anchor.y - h - offsetY >= pad) {
    top = anchor.y - h - offsetY;
  }
  top = Math.max(pad, Math.min(top, vh - h - pad));
  return { left, top };
}

export function menuAnchorFromEl(el: HTMLElement): MenuAnchor {
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.bottom };
}

export function applyClampedMenuStyle(
  el: HTMLElement | null,
  pos: AnchoredMenuPos | null | undefined,
  align: "left" | "center" = "left",
): void {
  if (!el || !pos) return;
  const next = clampMenuBox(
    { x: pos.left, y: pos.top },
    { width: el.offsetWidth, height: el.offsetHeight },
    { align, offsetY: 0 },
  );
  el.style.left = `${next.left}px`;
  el.style.top = `${next.top}px`;
}

/**
 * Place a portaled menu under `btnRef` while `open`. setState is deferred so
 * this does not trip React Compiler set-state-in-effect.
 * Centered menus pass the trigger midline; clamp with `clampMenuBox` after
 * the menu paints (do not use CSS translateX — it fights overflow).
 */
export function useAnchoredMenuPos<T extends HTMLElement>(
  open: boolean,
  btnRef: RefObject<T | null>,
  setPos: (next: AnchoredMenuPos | null) => void,
  align: "left" | "center" = "left",
  offsetY = 4,
): void {
  useLayoutEffect(() => {
    let hideTimer = 0;
    let placeTimer = 0;
    if (!open) {
      hideTimer = window.setTimeout(() => setPos(null), 0);
      return () => window.clearTimeout(hideTimer);
    }
    const el = btnRef.current;
    if (!el) return;
    const place = () => {
      const r = el.getBoundingClientRect();
      const left = align === "center" ? r.left + r.width / 2 : r.left;
      window.clearTimeout(placeTimer);
      placeTimer = window.setTimeout(
        () => setPos({ top: r.bottom + offsetY, left }),
        0,
      );
    };
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.clearTimeout(placeTimer);
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [open, btnRef, setPos, align, offsetY]);
}
