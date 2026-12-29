"use client";

import { useRef } from "react";

import {
  applyStorymapMediaColumnShare,
  type StorymapDocument,
} from "@/lib/storymap-document";

type Side = "before" | "after";

type Props = {
  mediaId: string;
  side: Side;
  doc: StorymapDocument;
  onDocPatch: (p: Partial<StorymapDocument>) => void;
};

/**
 * Inner-edge gutter for a stacked Media block. Drag to change the split with
 * the neighbor; double-click restores equal columns. Hidden below md because
 * stacked rows stack vertically on small screens.
 */
export function StorymapMediaColumnHandle({
  mediaId,
  side,
  doc,
  onDocPatch,
}: Props) {
  const dragRef = useRef<{
    rowLeft: number;
    rowW: number;
    cellLeft: number;
    cellRight: number;
    moved: boolean;
  } | null>(null);
  const rafRef = useRef(0);
  const xRef = useRef(0);

  function commit(clientX: number) {
    const d = dragRef.current;
    if (!d || d.rowW < 8) return;
    const x = Math.min(d.rowLeft + d.rowW, Math.max(d.rowLeft, clientX));
    const share =
      side === "before"
        ? ((d.cellRight - x) / d.rowW) * 100
        : ((x - d.cellLeft) / d.rowW) * 100;
    const next = applyStorymapMediaColumnShare(doc, mediaId, share);
    onDocPatch({ blocks: next.blocks });
  }

  function onPointerDown(event: React.PointerEvent<HTMLButtonElement>) {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    const cell = event.currentTarget.closest("[data-storymap-block]");
    const row = event.currentTarget.closest("[data-storymap-row]");
    if (!cell || !row) return;
    const rowRect = row.getBoundingClientRect();
    const cellRect = cell.getBoundingClientRect();
    dragRef.current = {
      rowLeft: rowRect.left,
      rowW: rowRect.width,
      cellLeft: cellRect.left,
      cellRight: cellRect.right,
      moved: false,
    };
    xRef.current = event.clientX;
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function onPointerMove(event: React.PointerEvent<HTMLButtonElement>) {
    if (!dragRef.current) return;
    if (Math.abs(event.clientX - xRef.current) > 2) {
      dragRef.current.moved = true;
    }
    xRef.current = event.clientX;
    if (rafRef.current) return;
    rafRef.current = window.requestAnimationFrame(() => {
      rafRef.current = 0;
      commit(xRef.current);
    });
  }

  function onPointerUp(event: React.PointerEvent<HTMLButtonElement>) {
    if (!dragRef.current) return;
    if (rafRef.current) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = 0;
    }
    if (dragRef.current.moved) commit(event.clientX);
    dragRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }

  function onDoubleClick(event: React.MouseEvent) {
    event.preventDefault();
    event.stopPropagation();
    const next = applyStorymapMediaColumnShare(doc, mediaId, null);
    onDocPatch({ blocks: next.blocks });
  }

  return (
    <button
      type="button"
      aria-label="Resize column"
      title="Drag to change the split · double-click for equal"
      className={`sm-media-col-handle hidden md:block ${
        side === "before" ? "sm-media-col-handle-before" : "sm-media-col-handle-after"
      }`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onDoubleClick={onDoubleClick}
    />
  );
}
