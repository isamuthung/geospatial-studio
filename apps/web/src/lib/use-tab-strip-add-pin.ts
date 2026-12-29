"use client";

import { useEffect, useRef, useState, type RefObject } from "react";

const PLUS_FALLBACK_W = 32;
const UNPIN_SLACK = 8;

function tabsOnlyWidth(scroll: HTMLElement): number {
  let w = 0;
  for (const node of scroll.children) {
    const el = node as HTMLElement;
    if (el.dataset.addTabBtn != null) continue;
    w += el.offsetWidth;
  }
  return w;
}

/**
 * Pin the Add Tab control next to Fullscreen/Contents only when tabs
 * overflow. Otherwise keep it immediately after the last tab.
 */
export function useTabStripAddPin(
  plusRef: RefObject<HTMLElement | null> | RefObject<HTMLButtonElement | null>,
  layoutKey: string,
): {
  pinned: boolean;
  stripRef: RefObject<HTMLDivElement | null>;
  scrollRef: RefObject<HTMLDivElement | null>;
  endRef: RefObject<HTMLDivElement | null>;
} {
  const stripRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const [pinned, setPinned] = useState(false);
  const pinnedRef = useRef(false);

  useEffect(() => {
    pinnedRef.current = pinned;
  }, [pinned]);

  useEffect(() => {
    const strip = stripRef.current;
    const scroll = scrollRef.current;
    const end = endRef.current;
    if (!strip || !scroll || !end) return;

    let timer = 0;
    const measure = () => {
      const plusW = plusRef.current?.offsetWidth || PLUS_FALLBACK_W;
      const available = strip.clientWidth - end.offsetWidth;
      const tabsW = tabsOnlyWidth(scroll);
      const overflow = tabsW + plusW > available;
      const next = pinnedRef.current
        ? tabsW + plusW > available - UNPIN_SLACK
        : overflow;
      setPinned((prev) => (prev === next ? prev : next));
    };

    const schedule = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(measure, 0);
    };
    schedule();
    const ro = new ResizeObserver(schedule);
    ro.observe(strip);
    ro.observe(scroll);
    ro.observe(end);
    return () => {
      window.clearTimeout(timer);
      ro.disconnect();
    };
  }, [layoutKey, plusRef]);

  return { pinned, stripRef, scrollRef, endRef };
}
