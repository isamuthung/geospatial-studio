"use client";

import { useRef } from "react";

import {
  clampStorymapMapFrameAspect,
  STORYMAP_MAP_ASPECT_DEFAULT,
} from "@/lib/storymap-document";

type Props = {
  onAspect: (aspect: number | null) => void;
};

/**
 * Bottom-edge handle on a selected Storymap map. Drag downward to make the
 * insertion taller; double-click restores 16:9.
 */
export function StorymapMapHeightHandle({ onAspect }: Props) {
  const dragRef = useRef<{
    top: number;
    width: number;
    moved: boolean;
  } | null>(null);
  const rafRef = useRef(0);
  const yRef = useRef(0);

  function frameEl(from: HTMLElement): Element | null {
    const cell = from.closest("[data-storymap-block]");
    return (
      cell?.querySelector("[data-storymap-map-frame]") ||
      from.closest("[data-storymap-map-frame]")
    );
  }

  function commit(clientY: number) {
    const d = dragRef.current;
    if (!d || d.width < 8) return;
    const height = Math.max(96, clientY - d.top);
    onAspect(clampStorymapMapFrameAspect(d.width / height));
  }

  function onPointerDown(event: React.PointerEvent<HTMLButtonElement>) {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    const frame = frameEl(event.currentTarget);
    if (!frame) return;
    const rect = frame.getBoundingClientRect();
    dragRef.current = {
      top: rect.top,
      width: rect.width,
      moved: false,
    };
    yRef.current = event.clientY;
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function onPointerMove(event: React.PointerEvent<HTMLButtonElement>) {
    if (!dragRef.current) return;
    if (Math.abs(event.clientY - yRef.current) > 2) {
      dragRef.current.moved = true;
    }
    yRef.current = event.clientY;
    if (rafRef.current) return;
    rafRef.current = window.requestAnimationFrame(() => {
      rafRef.current = 0;
      commit(yRef.current);
    });
  }

  function onPointerUp(event: React.PointerEvent<HTMLButtonElement>) {
    if (!dragRef.current) return;
    if (rafRef.current) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = 0;
    }
    if (dragRef.current.moved) commit(event.clientY);
    dragRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }

  function onDoubleClick(event: React.MouseEvent) {
    event.preventDefault();
    event.stopPropagation();
    onAspect(STORYMAP_MAP_ASPECT_DEFAULT);
  }

  return (
    <button
      type="button"
      aria-label="Stretch map taller"
      title="Drag down to make the map taller · double-click for 16:9"
      className="sm-map-height-handle"
      onClick={(event) => event.stopPropagation()}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onDoubleClick={onDoubleClick}
    />
  );
}
