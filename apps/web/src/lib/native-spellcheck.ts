"use client";

import { useLayoutEffect, type RefObject } from "react";

/**
 * Chromium’s default for contenteditable is spellcheck off. React also omits
 * `spellCheck={true}`, then strips a manually set attribute on the next commit.
 * Write the enumerated attr after every paint so red squiggles stay on.
 */
export function applyNativeSpellcheck(el: HTMLElement, enabled: boolean) {
  const value = enabled ? "true" : "false";
  const apply = (node: HTMLElement) => {
    node.setAttribute("spellcheck", value);
    node.spellcheck = enabled;
    node.setAttribute("lang", "en-US");
  };
  apply(el);
  el.querySelectorAll<HTMLElement>(
    "[data-storymap-heading], [data-storymap-body], textarea, input:not([type]), input[type='text'], input[type='search'], [contenteditable='true']",
  ).forEach(apply);
}

/** Keep native spellcheck on after React commits (no deps — that is the point). */
export function useNativeSpellcheck(
  ref: RefObject<HTMLElement | null>,
  enabled: boolean,
) {
  // Re-apply after every commit so React cannot strip spellcheck="true".
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    applyNativeSpellcheck(el, enabled);
  });
}
