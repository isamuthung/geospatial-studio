"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { Copy, Link2Off, Pencil, Link as LinkIcon } from "lucide-react";

import {
  findDocsLinkAnchorEl,
  lastLineClientRect,
  shortenDocsHref,
} from "@/lib/design-docs-links";
import { useLatestRef } from "@/lib/use-latest-ref";

export type DocsLinkUiState = {
  mode: "edit" | "preview";
  blockId: string;
  start: number;
  end: number;
  text: string;
  href: string;
  /** Viewport coords for anchoring the popover. */
  left: number;
  top: number;
};

type FollowPos = { left: number; top: number; visible: boolean };

function rectOnScreen(box: DOMRect): boolean {
  return (
    box.bottom > 8 &&
    box.top < window.innerHeight - 8 &&
    box.right > 8 &&
    box.left < window.innerWidth - 8
  );
}

/** Google Docs–style link insert/edit + preview chip. */
export function DocsLinkPopover({
  state,
  onClose,
  onApply,
  onUnlink,
  onSwitchMode,
  getAnchorEl,
}: {
  state: DocsLinkUiState;
  onClose: () => void;
  onApply: (text: string, href: string) => void;
  onUnlink: () => void;
  onSwitchMode: (mode: "edit" | "preview") => void;
  getAnchorEl?: () => HTMLElement | null;
}) {
  const [text, setText] = useState(state.text);
  const [href, setHref] = useState(state.href);
  const [follow, setFollow] = useState<FollowPos>({
    left: state.left,
    top: state.top,
    visible: true,
  });
  const textRef = useRef<HTMLInputElement>(null);
  const hrefRef = useRef<HTMLInputElement>(null);
  const getAnchorElRef = useLatestRef(getAnchorEl);
  const stateRef = useLatestRef(state);

  useEffect(() => {
    const id = window.setTimeout(() => {
      setText(state.text);
      setHref(state.href);
    }, 0);
    return () => window.clearTimeout(id);
  }, [state.text, state.href, state.mode, state.blockId, state.start]);

  useEffect(() => {
    if (state.mode === "edit") {
      // Prefer Link so paste-from-clipboard is one keystroke; display text is already set.
      const id = window.setTimeout(() => {
        hrefRef.current?.focus();
        hrefRef.current?.select();
      }, 0);
      return () => window.clearTimeout(id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.mode, state.blockId, state.start]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    }
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  useEffect(() => {
    let frame = 0;
    const observed = new Set<Element>();
    const ro =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(() => schedule())
        : null;

    let alive = true;

    function read(): FollowPos {
      const cur = stateRef.current;
      const el =
        getAnchorElRef.current?.() ||
        findDocsLinkAnchorEl({
          blockId: cur.blockId,
          href: cur.href,
          start: cur.start,
        });
      if (!el) {
        return { left: cur.left, top: cur.top, visible: true };
      }
      if (ro && !observed.has(el)) {
        ro.observe(el);
        observed.add(el);
      }
      const box = lastLineClientRect(el);
      if (!box) {
        return { left: cur.left, top: cur.top, visible: false };
      }
      return {
        left: box.left,
        top: box.bottom,
        visible: rectOnScreen(box),
      };
    }

    function apply(next: FollowPos) {
      if (!alive) return;
      setFollow((prev) =>
        prev.left === next.left &&
        prev.top === next.top &&
        prev.visible === next.visible
          ? prev
          : next,
      );
    }

    function update() {
      apply(read());
    }

    function schedule() {
      if (frame) cancelAnimationFrame(frame);
      frame = requestAnimationFrame(update);
    }

    const timeout = window.setTimeout(() => {
      apply({ left: state.left, top: state.top, visible: true });
      update();
    }, 0);

    window.addEventListener("scroll", schedule, true);
    window.addEventListener("resize", schedule);
    const vv = window.visualViewport;
    vv?.addEventListener("scroll", schedule);
    vv?.addEventListener("resize", schedule);

    return () => {
      alive = false;
      window.clearTimeout(timeout);
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", schedule, true);
      window.removeEventListener("resize", schedule);
      vv?.removeEventListener("scroll", schedule);
      vv?.removeEventListener("resize", schedule);
      ro?.disconnect();
    };
  }, [
    getAnchorElRef,
    state.blockId,
    state.href,
    state.left,
    state.start,
    state.top,
    stateRef,
  ]);

  const style: CSSProperties = {
    position: "fixed",
    left: Math.max(8, Math.min(follow.left, window.innerWidth - 340)),
    top: follow.top + 6,
    zIndex: 80,
    opacity: follow.visible ? 1 : 0,
    pointerEvents: follow.visible ? "auto" : "none",
  };

  if (state.mode === "preview") {
    return (
      <div
        data-export-hide
        data-design-chrome
        style={style}
        className="flex max-w-[min(22rem,calc(100vw-1rem))] items-center gap-1 rounded-lg border border-zinc-200 bg-white py-1 pl-2.5 pr-1 shadow-lg"
        onMouseDown={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
      >
        <LinkIcon className="size-3.5 shrink-0 text-zinc-400" strokeWidth={1.75} />
        <div className="min-w-0 flex-1 py-0.5">
          <div className="truncate text-[12px] font-medium text-zinc-800">
            {state.text || "Link"}
          </div>
          <a
            href={state.href}
            target="_blank"
            rel="noopener noreferrer"
            className="block truncate text-[11px] text-blue-600 hover:underline"
            title={state.href}
          >
            {shortenDocsHref(state.href, 42)}
          </a>
        </div>
        <button
          type="button"
          title="Copy link"
          aria-label="Copy link"
          className="inline-flex size-7 items-center justify-center rounded text-zinc-600 hover:bg-zinc-100"
          onClick={() => {
            void navigator.clipboard?.writeText(state.href);
          }}
        >
          <Copy className="size-3.5" strokeWidth={1.75} />
        </button>
        <button
          type="button"
          title="Edit link"
          aria-label="Edit link"
          className="inline-flex size-7 items-center justify-center rounded text-zinc-600 hover:bg-zinc-100"
          onClick={() => onSwitchMode("edit")}
        >
          <Pencil className="size-3.5" strokeWidth={1.75} />
        </button>
        <button
          type="button"
          title="Remove link"
          aria-label="Remove link"
          className="inline-flex size-7 items-center justify-center rounded text-zinc-600 hover:bg-zinc-100"
          onClick={onUnlink}
        >
          <Link2Off className="size-3.5" strokeWidth={1.75} />
        </button>
      </div>
    );
  }

  return (
    <div
      data-export-hide
      data-design-chrome
      style={style}
      className="w-[min(22rem,calc(100vw-1rem))] rounded-lg border border-zinc-200 bg-white p-2 shadow-lg"
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
    >
      <label className="mb-1.5 flex items-center gap-1.5 rounded-md border border-zinc-200 bg-white px-2 py-1.5 focus-within:border-blue-500">
        <span className="text-[10px] font-medium text-zinc-400">Text</span>
        <input
          ref={textRef}
          value={text}
          onChange={(e) => setText(e.target.value)}
          className="min-w-0 flex-1 border-0 bg-transparent text-[12px] text-zinc-800 outline-none"
          placeholder="Display text"
        />
      </label>
      <div className="flex items-center gap-1.5">
        <label className="flex min-w-0 flex-1 items-center gap-1.5 rounded-md border border-zinc-200 bg-white px-2 py-1.5 focus-within:border-blue-500">
          <span className="text-[10px] font-medium text-zinc-400">Link</span>
          <input
            ref={hrefRef}
            value={href}
            onChange={(e) => setHref(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                onApply(text, href);
              }
            }}
            className="min-w-0 flex-1 border-0 bg-transparent text-[12px] text-zinc-800 outline-none"
            placeholder="https://"
          />
        </label>
        <button
          type="button"
          className="shrink-0 rounded-md bg-blue-600 px-2.5 py-1.5 text-[12px] font-medium text-white hover:bg-blue-700"
          onClick={() => onApply(text, href)}
        >
          Apply
        </button>
      </div>
    </div>
  );
}
