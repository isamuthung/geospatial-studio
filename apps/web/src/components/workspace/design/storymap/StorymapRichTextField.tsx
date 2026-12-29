"use client";

import { useLayoutEffect, useRef, type CSSProperties } from "react";
import { applyNativeSpellcheck, useNativeSpellcheck } from "@/lib/native-spellcheck";
import { useLatestRef } from "@/lib/use-latest-ref";

import type { DesignTextStyleRun } from "@/lib/design-document";
import {
  deleteFirstHyperlinkChar,
  deleteHyperlinkBackspace,
  hyperlinkRunAtLeadingEdge,
  isCitationMarkStyleRun,
  isEdgeLockedStyleRun,
  isHyperlinkStyleRun,
  shiftStyleRunsForPlainInsert,
  shiftStyleRunsForText,
  withPreservedScroll,
} from "@/lib/design-text-runs";
import {
  applyStorymapEnter,
  applyStorymapJoinNext,
  applyStorymapJoinPrev,
  applyStorymapListBackspace,
  applyStorymapListSpace,
  applyStorymapSoftBreak,
  fillStorymapFlowText,
  normalizeStorymapListPaste,
  storymapBlockSelection,
  storymapCaretField,
  storymapFieldAtPoint,
  storymapFlowPlainText,
  storymapFocusBodyStart,
  storymapHeadingEl,
  storymapHeadingOffsetAtPoint,
  storymapHeadingText,
  storymapSelectionOffsets,
  storymapSetHeadingCaret,
  storymapSetSelection,
  storymapApplyClickSelect,
} from "@/lib/storymap-text-flow";

type Props = {
  blockId: string;
  value: string;
  styleRuns?: DesignTextStyleRun[];
  editing?: boolean;
  className?: string;
  style?: CSSProperties;
  placeholder?: string;
  spellCheck?: boolean;
  /** Text-block heading painted in the same editor so a drag can cover both. */
  heading?: {
    value: string;
    style?: CSSProperties;
    placeholder?: string;
  };
  /** When false, hide the empty paragraph slot (heading-only). Default true. */
  bodyVisible?: boolean;
  onChange?: (next: {
    body: string;
    styleRuns: DesignTextStyleRun[] | undefined;
    title?: string;
    titleVisible?: boolean;
    bodyVisible?: boolean;
  }) => void;
  onFocusEdit?: () => void;
  /** Backspace at caret 0 — move focus to the heading field above. */
  onBackspaceAtStart?: () => void;
  /** Credits: stamp `id="sm-cite-{id}"` on citation runs. */
  citationAnchors?: boolean;
  /** Amber wash on quote + in-text citation units. */
  highlightCitations?: boolean;
  /** Drag a Citations card onto this field (same as Insert). */
  onCitationDrop?: (
    citationId: string,
    blockId: string,
    caret: number,
  ) => void;
  /** Drag a media citation onto this field — place an image beside/after. */
  onCitationMediaDrop?: (citationId: string, blockId: string) => void;
  /** Preview / published: download the sheet linked to a CSV chip. */
  onCsvChipClick?: (sourceId: string) => void;
};

/** Read-only / contentEditable body with Docs-style selection runs (pt sizes). */
export function StorymapRichTextField({
  blockId,
  value,
  styleRuns,
  editing,
  className,
  style,
  placeholder,
  spellCheck = true,
  heading,
  bodyVisible = true,
  onChange,
  onFocusEdit,
  onBackspaceAtStart,
  citationAnchors = false,
  highlightCitations = false,
  onCitationDrop,
  onCitationMediaDrop,
  onCsvChipClick,
}: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const focusedRef = useRef(false);
  const activateTimerRef = useRef<number | null>(null);
  const pointerFieldRef = useRef<"heading" | "body" | null>(null);
  const pointerDownRef = useRef<{
    x: number;
    y: number;
    field: "heading" | "body";
  } | null>(null);
  const valueRef = useLatestRef(value);
  const runsRef = useLatestRef(styleRuns);
  const headingValueRef = useLatestRef(heading?.value || "");
  const bodyVisibleRef = useLatestRef(bodyVisible !== false);
  const runsKey = JSON.stringify(styleRuns || []);
  const headingStyleKey = JSON.stringify(heading?.style || {});
  const hasHeading = Boolean(heading);
  const editable = Boolean(editing && onChange);
  const pendingBodyCaretRef = useRef<number | null>(null);
  const hrefDeleteLockRef = useRef(false);
  const consumedListSpaceRef = useRef(false);
  useNativeSpellcheck(ref, editable && spellCheck !== false);

  function paint(
    el: HTMLElement,
    content: string,
    runs: DesignTextStyleRun[] | undefined,
  ) {
    if (heading) {
      const ghosts = editable;
      const title = headingValueRef.current;
      const showHead = ghosts || Boolean(title.trim());
      const showBody = Boolean(content) || (ghosts && bodyVisibleRef.current);
      const nodes: HTMLElement[] = [];
      if (showHead) {
        const h = document.createElement("div");
        h.setAttribute("data-storymap-heading", blockId);
        h.className = `sm-rt-heading w-full font-semibold${showBody ? " mb-2" : ""}`;
        if (ghosts) {
          h.setAttribute(
            "data-placeholder",
            heading.placeholder || "New Heading",
          );
        }
        if (heading.style) Object.assign(h.style, heading.style);
        if (title) h.textContent = title;
        else {
          h.appendChild(document.createElement("br"));
          if (ghosts) h.setAttribute("data-empty", "1");
        }
        nodes.push(h);
      }
      if (showBody) {
        const body = document.createElement("div");
        body.setAttribute("data-storymap-body", "");
        body.className = "sm-rt-flow";
        if (ghosts) {
          body.setAttribute(
            "data-placeholder",
            placeholder || "New Paragraph...",
          );
        }
        if (!content) {
          body.appendChild(document.createElement("br"));
          if (ghosts) body.setAttribute("data-empty", "1");
        } else {
          fillStorymapFlowText(
            body,
            content,
            runs,
            !editable,
            citationAnchors,
            highlightCitations,
          );
        }
        nodes.push(body);
      }
      el.replaceChildren(...nodes);
      if (editable) applyNativeSpellcheck(el, spellCheck !== false);
      return;
    }
    // Keep the node truly empty so `empty:before` placeholder shows and
    // inherits block text-align (center/right) for new text blocks.
    if (!content) {
      el.replaceChildren();
      if (editable) applyNativeSpellcheck(el, spellCheck !== false);
      return;
    }
    fillStorymapFlowText(
      el,
      content,
      runs,
      !editable,
      citationAnchors,
      highlightCitations,
    );
    if (editable) applyNativeSpellcheck(el, spellCheck !== false);
  }

  function markEmptyFieldActive(
    el: HTMLElement,
    field: "heading" | "body" | null,
  ) {
    const h = storymapHeadingEl(el);
    const body = el.querySelector(":scope > [data-storymap-body]");
    if (h instanceof HTMLElement) {
      if (field === "heading") h.setAttribute("data-active", "1");
      else h.removeAttribute("data-active");
    }
    if (body instanceof HTMLElement) {
      if (field === "body") body.setAttribute("data-active", "1");
      else body.removeAttribute("data-active");
    }
  }

  function placeCaretInEmptyActiveField(
    el: HTMLElement,
    field: "heading" | "body" | null,
  ) {
    if (!field) return;
    markEmptyFieldActive(el, field);
    if (field === "heading" && !headingValueRef.current) {
      storymapSetHeadingCaret(el, 0);
    } else if (field === "body" && !valueRef.current) {
      storymapFocusBodyStart(el);
    }
  }

  /** Heading click/type must not land in a filled paragraph below it. */
  function intendedField(el: HTMLElement): "heading" | "body" | null {
    const caret = storymapCaretField(el);
    const pointer = pointerFieldRef.current;
    const fields = storymapBlockSelection(el);
    if (
      fields?.heading &&
      fields?.body &&
      fields.heading.end > fields.heading.start &&
      fields.body.end > fields.body.start
    ) {
      return caret || pointer;
    }
    if (caret === "heading") return "heading";
    if (pointer === "heading" && caret !== "body") return "heading";
    if (pointer === "heading" && caret === "body") {
      const off = storymapSelectionOffsets(el);
      if (off && off.start === 0 && off.end === 0) return "heading";
    }
    if (caret) return caret;
    return pointer;
  }

  function keepHeadingCaret(el: HTMLElement) {
    if (!heading) return;
    if (intendedField(el) !== "heading") return;
    if (storymapCaretField(el) === "heading") {
      markEmptyFieldActive(el, "heading");
      return;
    }
    const at =
      storymapBlockSelection(el)?.heading?.end ??
      (headingValueRef.current || "").length;
    storymapSetHeadingCaret(el, at);
    markEmptyFieldActive(el, "heading");
  }

  function insertHeadingText(el: HTMLElement, raw: string): boolean {
    if (!onChange || !heading || !raw) return false;
    const text = raw.replace(/\r\n|\n|\r/g, "");
    if (!text) return false;
    pointerFieldRef.current = "heading";
    const title = headingValueRef.current || storymapHeadingText(el);
    const sel = storymapBlockSelection(el)?.heading;
    const from = sel?.start ?? title.length;
    const to = sel?.end ?? from;
    const nextTitle = title.slice(0, from) + text + title.slice(to);
    writeAndPaint(
      el,
      {
        body: valueRef.current,
        styleRuns: runsRef.current,
        caret: from + text.length,
        title: nextTitle,
      },
      undefined,
      "heading",
    );
    return true;
  }

  function deleteHeadingText(
    el: HTMLElement,
    dir: "backward" | "forward",
  ): boolean {
    if (!onChange || !heading) return false;
    pointerFieldRef.current = "heading";
    const title = headingValueRef.current || storymapHeadingText(el);
    const sel = storymapBlockSelection(el)?.heading;
    let from = sel?.start ?? title.length;
    let to = sel?.end ?? from;
    if (from === to) {
      if (dir === "backward") {
        if (from <= 0) {
          storymapSetHeadingCaret(el, 0);
          markEmptyFieldActive(el, "heading");
          return true;
        }
        from -= 1;
      } else {
        if (to >= title.length) {
          storymapSetHeadingCaret(el, title.length);
          markEmptyFieldActive(el, "heading");
          return true;
        }
        to += 1;
      }
    }
    const nextTitle = title.slice(0, from) + title.slice(to);
    writeAndPaint(
      el,
      {
        body: valueRef.current,
        styleRuns: runsRef.current,
        caret: from,
        title: nextTitle,
      },
      undefined,
      "heading",
    );
    return true;
  }

  function writeAndPaint(
    el: HTMLElement,
    next: {
      body: string;
      styleRuns: DesignTextStyleRun[] | undefined;
      caret: number;
      title?: string;
    },
    caretEnd?: number,
    caretIn: "body" | "heading" = "body",
  ) {
    if (!onChange) return;
    if (next.title != null) headingValueRef.current = next.title;
    valueRef.current = next.body;
    runsRef.current = next.styleRuns;
    onChange({
      body: next.body,
      styleRuns: next.styleRuns,
      ...(next.title != null ? { title: next.title } : null),
      ...(next.body ? { bodyVisible: true } : null),
    });
    withPreservedScroll(() => {
      paint(el, next.body, next.styleRuns);
      el.focus({ preventScroll: true });
      if (caretIn === "heading") {
        pointerFieldRef.current = "heading";
        storymapSetHeadingCaret(el, next.caret);
        markEmptyFieldActive(el, "heading");
        return;
      }
      if (next.body) {
        const end = caretEnd ?? next.caret;
        storymapSetSelection(el, next.caret, end);
      } else {
        storymapFocusBodyStart(el);
      }
      markEmptyFieldActive(el, "body");
    }, el);
  }

  function dismissEmptyHeading(bodyCaret: number) {
    if (!onChange || !heading) return;
    if ((headingValueRef.current || "").trim()) return;
    pendingBodyCaretRef.current = bodyCaret;
    onChange({
      body: valueRef.current,
      styleRuns: runsRef.current,
      title: "",
      titleVisible: false,
    });
  }

  function dismissEmptyBody() {
    if (!onChange || !heading) return;
    if (valueRef.current) return;
    bodyVisibleRef.current = false;
    const el = ref.current;
    onChange({
      body: "",
      styleRuns: undefined,
      title: headingValueRef.current,
      bodyVisible: false,
    });
    if (el) {
      withPreservedScroll(() => {
        paint(el, "", undefined);
        storymapSetHeadingCaret(el, storymapHeadingText(el).length);
        markEmptyFieldActive(el, "heading");
      }, el);
    }
  }

  function hrefRunsNear(
    runs: DesignTextStyleRun[] | undefined,
    index: number,
  ): boolean {
    return Boolean(
      runs?.some(
        (r) =>
          isEdgeLockedStyleRun(r) &&
          r.end > r.start &&
          index >= r.start - 1 &&
          index <= r.end + 1,
      ),
    );
  }

  function beginHrefDeleteLock(): boolean {
    if (hrefDeleteLockRef.current) return false;
    hrefDeleteLockRef.current = true;
    queueMicrotask(() => {
      hrefDeleteLockRef.current = false;
    });
    return true;
  }

  /** Backspace at the start of a link clears the first linked character; it never paints the letter before it. */
  function eatCharBeforeHyperlink(el: HTMLElement): boolean {
    if (!onChange) return false;
    if (hrefDeleteLockRef.current) return true;
    const off = storymapSelectionOffsets(el);
    if (!off || off.start !== off.end) return false;
    const run = hyperlinkRunAtLeadingEdge(runsRef.current, off.start, false);
    if (!run || off.start !== run.start) return false;
    const live = storymapFlowPlainText(el);
    if (run.start >= live.length) return false;
    if (!beginHrefDeleteLock()) return true;
    writeAndPaint(el, deleteFirstHyperlinkChar(live, runsRef.current, run));
    return true;
  }

  /** Backspace inside a link (or a highlight that overlaps one) shrinks the span. */
  function eatCharInHyperlink(el: HTMLElement): boolean {
    if (!onChange) return false;
    if (hrefDeleteLockRef.current) return true;
    const off = storymapSelectionOffsets(el);
    if (!off) return false;
    const live = storymapFlowPlainText(el);
    const next = deleteHyperlinkBackspace(
      live,
      runsRef.current,
      off.start,
      off.end,
    );
    if (!next) return false;
    if (!beginHrefDeleteLock()) return true;
    writeAndPaint(el, next);
    return true;
  }

  /** Delete (forward) at the end of a link must remove the following character, not the last linked letter. */
  function eatCharAfterHyperlink(el: HTMLElement): boolean {
    if (!onChange) return false;
    const off = storymapSelectionOffsets(el);
    if (!off || off.start !== off.end) return false;
    const caret = off.start;
    const hrefAtEnd = Boolean(
      runsRef.current?.some(
        (r) => isEdgeLockedStyleRun(r) && r.end === caret && r.end > r.start,
      ),
    );
    if (!hrefAtEnd) return false;
    const live = storymapFlowPlainText(el);
    if (caret >= live.length) return false;
    const next = live.slice(0, caret) + live.slice(caret + 1);
    const runs = shiftStyleRunsForText(
      runsRef.current,
      caret,
      live,
      next,
      caret,
    );
    writeAndPaint(el, { body: next, styleRuns: runs, caret });
    return true;
  }

  /** Type strictly inside a link so the new glyphs join the same href. Ends stay outside. */
  function insertInsideHyperlink(el: HTMLElement, text: string): boolean {
    if (!onChange || !text) return false;
    const off = storymapSelectionOffsets(el);
    if (!off || off.start !== off.end) return false;
    const at = off.start;
    const inside = Boolean(
      runsRef.current?.some(
        (r) => isHyperlinkStyleRun(r) && at > r.start && at < r.end,
      ),
    );
    if (!inside) return false;
    const live = storymapFlowPlainText(el);
    const next = live.slice(0, at) + text + live.slice(at);
    const runs = shiftStyleRunsForText(
      runsRef.current,
      at,
      live,
      next,
      at + text.length,
    );
    writeAndPaint(el, {
      body: next,
      styleRuns: runs,
      caret: at + text.length,
    });
    return true;
  }

  /**
   * Typing inside an in-text citation must not grow the mark — put the
   * new glyphs immediately after it so the rest of the sentence stays editable.
   */
  function insertAfterCitationMark(el: HTMLElement, text: string): boolean {
    if (!onChange || !text) return false;
    const off = storymapSelectionOffsets(el);
    if (!off || off.start !== off.end) return false;
    const at = off.start;
    const mark = (runsRef.current || []).find(
      (r) => isCitationMarkStyleRun(r) && at > r.start && at < r.end,
    );
    if (!mark) return false;
    const live = storymapFlowPlainText(el);
    const insertAt = mark.end;
    const next = live.slice(0, insertAt) + text + live.slice(insertAt);
    const runs = shiftStyleRunsForText(
      runsRef.current,
      insertAt,
      live,
      next,
      insertAt + text.length,
    );
    writeAndPaint(el, {
      body: next,
      styleRuns: runs,
      caret: insertAt + text.length,
    });
    return true;
  }

  /** Type at a link/citation-mark edge so the new glyph stays outside the span. */
  function insertOutsideHyperlink(el: HTMLElement, text: string): boolean {
    if (!onChange || !text) return false;
    const off = storymapSelectionOffsets(el);
    if (!off) return false;
    const start = off.start;
    const end = off.end;
    const live = storymapFlowPlainText(el);
    const atStart = Boolean(
      runsRef.current?.some(
        (r) => isEdgeLockedStyleRun(r) && r.start === start && r.end > r.start,
      ),
    );
    const atEnd = Boolean(
      runsRef.current?.some(
        (r) => isEdgeLockedStyleRun(r) && r.end === start && r.end > r.start,
      ),
    );
    if (start === end && !atStart && !atEnd) return false;
    if (start !== end) {
      const overlapsHref = Boolean(
        runsRef.current?.some(
          (r) => isEdgeLockedStyleRun(r) && r.start < end && r.end > start,
        ),
      );
      if (!overlapsHref && !atStart && !atEnd) return false;
    }
    const next = live.slice(0, start) + text + live.slice(end);
    const compact = live.slice(0, start) + live.slice(end);
    let runs = shiftStyleRunsForText(
      runsRef.current,
      start,
      live,
      compact,
      start,
    );
    runs = shiftStyleRunsForText(
      runs,
      start,
      compact,
      next,
      start + text.length,
    );
    writeAndPaint(el, {
      body: next,
      styleRuns: runs,
      caret: start + text.length,
    });
    return true;
  }

  function commitFromDom(el: HTMLElement) {
    if (!onChange) return;
    if (heading) {
      const title = storymapHeadingText(el);
      const headingEl = el.querySelector(":scope > [data-storymap-heading]");
      if (headingEl instanceof HTMLElement) {
        if (title) headingEl.removeAttribute("data-empty");
        else headingEl.setAttribute("data-empty", "1");
      }
      if (title !== headingValueRef.current) {
        headingValueRef.current = title;
        onChange({
          body: valueRef.current,
          styleRuns: runsRef.current,
          title,
        });
      }
    }
    const next = storymapFlowPlainText(el);
    const prev = valueRef.current;
    const caretAfter =
      storymapSelectionOffsets(el)?.start ?? next.length;
    const marked = (el as HTMLElement & { __smCaret?: number }).__smCaret;
    const delta = next.length - prev.length;
    const caretBefore =
      marked != null
        ? marked
        : Math.max(0, caretAfter - Math.max(0, delta));
    const bodyEl = el.querySelector(":scope > [data-storymap-body]");
    if (bodyEl instanceof HTMLElement) {
      if (next) bodyEl.removeAttribute("data-empty");
      else bodyEl.setAttribute("data-empty", "1");
    }

    if (next === prev) {
      if (!next) {
        // Do not rebuild while focused — paint() resets the caret and
        // makes the next key wait on React (typing lag / reversed text).
        if (focusedRef.current) return;
        withPreservedScroll(() => paint(el, "", undefined), el);
        return;
      }
      // contentEditable can pull a neighbor glyph into the link span
      // without changing the string — re-paint from the model.
      if (
        hrefRunsNear(runsRef.current, caretAfter) ||
        runsRef.current?.some(isEdgeLockedStyleRun)
      ) {
        withPreservedScroll(() => {
          paint(el, next, runsRef.current);
          if (document.activeElement === el) {
            storymapSetSelection(el, caretAfter, caretAfter);
          }
        }, el);
      }
      return;
    }

    const prevRuns = runsRef.current;
    const runs = shiftStyleRunsForText(
      prevRuns,
      caretBefore,
      prev,
      next,
      caretAfter,
    );
    valueRef.current = next;
    runsRef.current = runs;
    onChange({
      body: next,
      styleRuns: runs,
    });

    const touchHref =
      hrefRunsNear(prevRuns, caretBefore) ||
      hrefRunsNear(runs, caretAfter) ||
      Boolean(prevRuns?.some(isEdgeLockedStyleRun) || runs?.some(isEdgeLockedStyleRun));
    if (!next || touchHref) {
      withPreservedScroll(() => {
        paint(el, next, runs);
        if (next && document.activeElement === el) {
          storymapSetSelection(el, caretAfter, caretAfter);
        }
      }, el);
    }
  }

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (!editable) {
      withPreservedScroll(() => paint(el, value, styleRuns), el);
      return;
    }
    if (focusedRef.current && document.activeElement === el) {
      const dom = storymapFlowPlainText(el);
      // Reconcile empty model vs leftover `<br>` / paste residue while focused.
      if (!value && dom) {
        withPreservedScroll(() => paint(el, "", undefined), el);
      }
      return;
    }
    // Always paint when unfocused so New Heading / New Paragraph... ghosts show.
    withPreservedScroll(() => paint(el, value, styleRuns), el);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, runsKey, editable, citationAnchors, highlightCitations, heading?.value, headingStyleKey, hasHeading, bodyVisible]);

  const prevBodyVisibleRef = useRef(bodyVisible);
  useLayoutEffect(() => {
    const el = ref.current;
    const prev = prevBodyVisibleRef.current;
    prevBodyVisibleRef.current = bodyVisible;
    if (prev === bodyVisible) return;
    if (!el || !editable) return;
    if (!focusedRef.current || document.activeElement !== el) return;
    withPreservedScroll(() => {
      paint(el, valueRef.current, runsRef.current);
      if (bodyVisible === false) {
        storymapSetHeadingCaret(el, storymapHeadingText(el).length);
        markEmptyFieldActive(el, "heading");
      } else if (heading) {
        storymapFocusBodyStart(el);
        markEmptyFieldActive(el, "body");
      }
    }, el);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bodyVisible]);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !editable) return;
    if (!focusedRef.current || document.activeElement !== el) return;
    const pending = pendingBodyCaretRef.current;
    pendingBodyCaretRef.current = null;
    const off =
      pending != null
        ? { start: pending, end: pending }
        : storymapSelectionOffsets(el);
    withPreservedScroll(() => {
      paint(el, valueRef.current, runsRef.current);
      const len = valueRef.current.length;
      if (off && len) {
        storymapSetSelection(
          el,
          Math.min(off.start, len),
          Math.min(off.end, len),
        );
      } else {
        storymapFocusBodyStart(el);
      }
      markEmptyFieldActive(el, "body");
    }, el);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasHeading]);

  // Toolbar painted new runs while focused — refresh spans, keep selection & scroll.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !editable) return;
    if (!focusedRef.current || document.activeElement !== el) return;
    const field = intendedField(el);
    const headingOff =
      field === "heading" ? storymapBlockSelection(el)?.heading : null;
    const off = field === "heading" ? null : storymapSelectionOffsets(el);
    withPreservedScroll(() => {
      paint(el, valueRef.current, styleRuns);
      if (field === "heading") {
        storymapSetHeadingCaret(
          el,
          headingOff?.end ?? (headingValueRef.current || "").length,
        );
        markEmptyFieldActive(el, "heading");
        return;
      }
      if (off) {
        const len = valueRef.current.length;
        storymapSetSelection(
          el,
          Math.min(off.start, len),
          Math.min(off.end, len),
        );
      }
    }, el);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runsKey, headingStyleKey]);

  if (!editable) {
    if (!value?.trim() && !heading?.value?.trim()) return null;
    return (
      <div
        ref={ref}
        className={`${className || ""} ${heading ? "" : "sm-rt-flow"}`}
        style={{ ...style, wordBreak: "break-word" }}
        data-storymap-text={blockId}
        onClick={(e) => {
          const chip = (e.target as HTMLElement | null)?.closest?.(
            "[data-csv-source-id]",
          );
          if (chip instanceof HTMLElement && onCsvChipClick) {
            const sourceId = chip.getAttribute("data-csv-source-id");
            if (sourceId) {
              if (
                chip instanceof HTMLAnchorElement &&
                chip.getAttribute("href")
              ) {
                return;
              }
              e.preventDefault();
              onCsvChipClick(sourceId);
              return;
            }
          }
          const a = (e.target as HTMLElement | null)?.closest?.(
            "a[href^='#sm-cite-']",
          );
          if (!(a instanceof HTMLAnchorElement)) return;
          const id = a.getAttribute("href")?.slice(1);
          if (!id) return;
          const target = document.getElementById(id);
          if (!target) return;
          e.preventDefault();
          target.scrollIntoView({ behavior: "smooth", block: "center" });
        }}
      />
    );
  }

  return (
    <div
      ref={ref}
      data-storymap-text={blockId}
      contentEditable
      suppressContentEditableWarning
      spellCheck={spellCheck !== false}
      lang="en-US"
      role="textbox"
      aria-multiline
      className={`${className || ""} ${heading ? "" : "sm-rt-flow "}w-full border-0 bg-transparent outline-none ring-0 empty:before:pointer-events-none empty:before:text-zinc-400 empty:before:content-[attr(data-placeholder)]`}
      data-placeholder={heading ? "" : placeholder || ""}
      style={{
        ...style,
        wordBreak: "break-word",
        minHeight:
          heading && bodyVisible === false && !value ? undefined : "3em",
      }}
      onMouseDown={(e) => {
        if (e.detail >= 2) e.preventDefault();
        if (e.detail !== 1 || !heading) return;
        const el = e.currentTarget;
        const field = storymapFieldAtPoint(el, e.clientY);
        if (!field) return;
        pointerFieldRef.current = field;
        pointerDownRef.current = { x: e.clientX, y: e.clientY, field };
        markEmptyFieldActive(el, field);
        const emptyHeading = field === "heading" && !headingValueRef.current;
        const emptyBody = field === "body" && !valueRef.current;
        if (!emptyHeading && !emptyBody) return;
        // Stop the browser sitting the caret after the grey ::before ghost.
        e.preventDefault();
        el.focus({ preventScroll: true });
        placeCaretInEmptyActiveField(el, field);
      }}
      onMouseUp={(e) => {
        if (e.detail === 1 && heading) {
          const el = e.currentTarget;
          const down = pointerDownRef.current;
          pointerDownRef.current = null;
          const dragged = Boolean(
            down &&
              (Math.abs(e.clientX - down.x) > 4 ||
                Math.abs(e.clientY - down.y) > 4),
          );
          if (!dragged && down?.field === "heading") {
            const caret = storymapCaretField(el);
            if (caret !== "heading") {
              const at =
                storymapHeadingOffsetAtPoint(el, e.clientX, e.clientY) ??
                (headingValueRef.current || "").length;
              storymapSetHeadingCaret(el, at);
              markEmptyFieldActive(el, "heading");
              pointerFieldRef.current = "heading";
            }
          }
          const field =
            storymapCaretField(el) ||
            pointerFieldRef.current ||
            storymapFieldAtPoint(el, e.clientY);
          placeCaretInEmptyActiveField(el, field);
        }
        if (e.detail < 2) return;
        e.preventDefault();
        e.stopPropagation();
        storymapApplyClickSelect(
          e.currentTarget,
          e.clientX,
          e.clientY,
          e.detail,
        );
      }}
      onClick={(e) => {
        e.stopPropagation();
        if (e.detail < 2) return;
        e.preventDefault();
        storymapApplyClickSelect(
          e.currentTarget,
          e.clientX,
          e.clientY,
          e.detail,
        );
      }}
      onDragOver={(e) => {
        const types = [...e.dataTransfer.types];
        if (
          onCitationMediaDrop &&
          types.includes("application/x-si-citation-media")
        ) {
          e.preventDefault();
          e.dataTransfer.dropEffect = "copy";
          return;
        }
        if (
          !onCitationDrop ||
          !types.includes("application/x-si-citation-ids")
        ) {
          return;
        }
        e.preventDefault();
        e.dataTransfer.dropEffect = "copy";
      }}
      onDrop={(e) => {
        const mediaId = e.dataTransfer.getData(
          "application/x-si-citation-media",
        );
        if (mediaId && onCitationMediaDrop) {
          e.preventDefault();
          e.stopPropagation();
          onCitationMediaDrop(mediaId, blockId);
          onFocusEdit?.();
          return;
        }
        const id = e.dataTransfer.getData("application/x-si-citation-ids");
        if (!id || !onCitationDrop) return;
        e.preventDefault();
        e.stopPropagation();
        const el = ref.current;
        const off = el ? storymapSelectionOffsets(el) : null;
        onCitationDrop(id, blockId, off?.start ?? valueRef.current.length);
        onFocusEdit?.();
      }}
      onFocus={() => {
        focusedRef.current = true;
        onFocusEdit?.();
        if (!heading) return;
        if (activateTimerRef.current != null) {
          window.clearTimeout(activateTimerRef.current);
        }
        activateTimerRef.current = window.setTimeout(() => {
          activateTimerRef.current = null;
          const el = ref.current;
          if (!el) return;
          let field =
            intendedField(el) ||
            storymapCaretField(el) ||
            pointerFieldRef.current;
          if (!field) {
            field = !headingValueRef.current ? "heading" : "body";
          }
          if (field === "heading") {
            keepHeadingCaret(el);
            if (!headingValueRef.current) {
              placeCaretInEmptyActiveField(el, field);
            }
            return;
          }
          placeCaretInEmptyActiveField(el, field);
        }, 0);
      }}
      onBlur={() => {
        focusedRef.current = false;
        if (activateTimerRef.current != null) {
          window.clearTimeout(activateTimerRef.current);
          activateTimerRef.current = null;
        }
        const el = ref.current;
        if (el) {
          markEmptyFieldActive(el, null);
          commitFromDom(el);
        }
      }}
      onBeforeInput={(e) => {
        const el = ref.current;
        if (!el) return;
        const headingEdit =
          Boolean(heading) && intendedField(el) === "heading";
        const off = headingEdit ? null : storymapSelectionOffsets(el);
        (el as HTMLElement & { __smCaret?: number }).__smCaret =
          off?.start ?? storymapFlowPlainText(el).length;
        const inputType = (e.nativeEvent as InputEvent).inputType;
        if (
          inputType === "insertParagraph" ||
          inputType === "insertLineBreak" ||
          inputType === "insertFromPaste"
        ) {
          // Paste is handled onPaste as plain text so href spans do not leak.
          e.preventDefault();
        }
        if (e.nativeEvent.isComposing) return;
        if (headingEdit && inputType === "insertText") {
          const data = (e.nativeEvent as InputEvent).data || "";
          if (data && insertHeadingText(el, data)) {
            e.preventDefault();
            return;
          }
        }
        if (
          headingEdit &&
          (inputType === "deleteContentBackward" ||
            inputType === "deleteContentForward")
        ) {
          if (
            deleteHeadingText(
              el,
              inputType === "deleteContentForward" ? "forward" : "backward",
            )
          ) {
            e.preventDefault();
            return;
          }
        }
        if (
          inputType === "insertText" &&
          (e.nativeEvent as InputEvent).data === " " &&
          off &&
          off.start === off.end
        ) {
          if (consumedListSpaceRef.current) {
            e.preventDefault();
            consumedListSpaceRef.current = false;
            return;
          }
          const list = applyStorymapListSpace(
            storymapFlowPlainText(el),
            runsRef.current,
            off.start,
          );
          if (list) {
            e.preventDefault();
            consumedListSpaceRef.current = true;
            writeAndPaint(el, list);
            window.setTimeout(() => {
              consumedListSpaceRef.current = false;
            }, 0);
            return;
          }
        }
        if (inputType === "insertText") {
          const data = (e.nativeEvent as InputEvent).data || "";
          if (data && insertInsideHyperlink(el, data)) {
            e.preventDefault();
            return;
          }
          if (data && insertAfterCitationMark(el, data)) {
            e.preventDefault();
            return;
          }
          if (data && insertOutsideHyperlink(el, data)) {
            e.preventDefault();
            return;
          }
        }
        if (inputType === "deleteContentBackward") {
          const at = storymapSelectionOffsets(el);
          if (at && at.start === at.end) {
            const unwrapped = applyStorymapListBackspace(
              storymapFlowPlainText(el),
              runsRef.current,
              at.start,
            );
            if (unwrapped) {
              e.preventDefault();
              writeAndPaint(el, unwrapped);
              return;
            }
          }
        }
        if (inputType === "deleteContentBackward" && eatCharBeforeHyperlink(el)) {
          e.preventDefault();
          return;
        }
        if (inputType === "deleteContentBackward" && eatCharInHyperlink(el)) {
          e.preventDefault();
          return;
        }
        if (inputType === "deleteContentForward" && eatCharAfterHyperlink(el)) {
          e.preventDefault();
        }
      }}
      onInput={() => {
        const el = ref.current;
        if (!el) return;
        commitFromDom(el);
        keepHeadingCaret(el);
      }}
      onPaste={(e) => {
        e.preventDefault();
        e.stopPropagation();
        const raw =
          e.clipboardData.getData("text/plain") ||
          e.clipboardData.getData("text") ||
          "";
        if (!raw || !onChange) return;
        const el = ref.current;
        if (!el) return;

        const field = storymapCaretField(el) || pointerFieldRef.current;
        if (heading && field === "heading") {
          const title = storymapHeadingText(el);
          const fields = storymapBlockSelection(el);
          const from = fields?.heading?.start ?? title.length;
          const to = fields?.heading?.end ?? from;
          const nl = raw.search(/\r\n|\n|\r/);
          const headInsert = (nl === -1 ? raw : raw.slice(0, nl)).replace(
            /\uFEFF/g,
            "",
          );
          const restRaw = nl === -1 ? "" : raw.slice(nl).replace(/^\r\n|^\n|^\r/, "");
          const rest = restRaw
            ? normalizeStorymapListPaste(restRaw)
            : "";
          const nextTitle = title.slice(0, from) + headInsert + title.slice(to);
          const live = storymapFlowPlainText(el);
          let nextBody = live;
          let runs = runsRef.current;
          if (rest) {
            nextBody = live ? `${rest}\n${live}` : rest;
            runs = shiftStyleRunsForPlainInsert(
              runs,
              0,
              rest.length + (live ? 1 : 0),
              live,
              nextBody,
            );
          }
          writeAndPaint(
            el,
            {
              body: nextBody,
              styleRuns: runs,
              caret: from + headInsert.length,
              title: nextTitle,
            },
            undefined,
            "heading",
          );
          return;
        }

        const plain = normalizeStorymapListPaste(raw);
        if (!plain) return;
        const live = storymapFlowPlainText(el);
        const off = storymapSelectionOffsets(el);
        const start = off?.start ?? live.length;
        const end = off?.end ?? start;
        const next = live.slice(0, start) + plain + live.slice(end);
        const compact = live.slice(0, start) + live.slice(end);
        let runs = shiftStyleRunsForText(
          runsRef.current,
          start,
          live,
          compact,
          start,
        );
        runs = shiftStyleRunsForPlainInsert(
          runs,
          start,
          plain.length,
          compact,
          next,
        );
        writeAndPaint(el, {
          body: next,
          styleRuns: runs,
          caret: start + plain.length,
        });
      }}
      onKeyDown={(e) => {
        // Let Ctrl/Cmd+Z use the contentEditable undo stack (paste uses insertText).
        if (
          (e.ctrlKey || e.metaKey) &&
          (e.key === "z" || e.key === "Z" || e.key === "y" || e.key === "Y")
        ) {
          e.stopPropagation();
          return;
        }
        const el = ref.current;
        if (!el) return;
        if (e.nativeEvent.isComposing || e.keyCode === 229) return;

        if (
          e.key === "Enter" &&
          !e.altKey &&
          !e.ctrlKey &&
          !e.metaKey &&
          onChange
        ) {
          e.preventDefault();
          if (heading && intendedField(el) === "heading") {
            const fields = storymapBlockSelection(el);
            const title = storymapHeadingText(el);
            const headingSel = fields?.heading ?? {
              start: title.length,
              end: title.length,
            };
            const from = headingSel.start;
            const to = headingSel.end;
            const left = title.slice(0, from);
            const right = title.slice(to);
            const live = storymapFlowPlainText(el);
            if (right) {
              const nextBody = live ? `${right}\n${live}` : right;
              const runs = shiftStyleRunsForText(
                runsRef.current,
                0,
                live,
                nextBody,
                right.length,
              );
              writeAndPaint(el, {
                body: nextBody,
                styleRuns: runs,
                caret: 0,
                title: left,
              });
            } else {
              headingValueRef.current = left;
              bodyVisibleRef.current = true;
              pointerFieldRef.current = "body";
              onChange({
                body: live,
                styleRuns: runsRef.current,
                title: left,
                bodyVisible: true,
              });
              paint(el, live, runsRef.current);
              storymapFocusBodyStart(el);
              markEmptyFieldActive(el, "body");
            }
            return;
          }
          const live = storymapFlowPlainText(el);
          const off = storymapSelectionOffsets(el);
          const start = off?.start ?? live.length;
          const end = off?.end ?? start;
          const next = e.shiftKey
            ? applyStorymapSoftBreak(live, runsRef.current, start, end)
            : applyStorymapEnter(live, runsRef.current, start, end);
          writeAndPaint(el, next);
          return;
        }

        if (
          e.key === " " &&
          !e.ctrlKey &&
          !e.metaKey &&
          !e.altKey &&
          onChange
        ) {
          if (intendedField(el) === "heading") {
            return;
          }
          if (consumedListSpaceRef.current) {
            e.preventDefault();
            consumedListSpaceRef.current = false;
            return;
          }
          const off = storymapSelectionOffsets(el);
          if (off && off.start === off.end) {
            const list = applyStorymapListSpace(
              storymapFlowPlainText(el),
              runsRef.current,
              off.start,
            );
            if (list) {
              e.preventDefault();
              consumedListSpaceRef.current = true;
              writeAndPaint(el, list);
              return;
            }
            if (insertInsideHyperlink(el, " ")) {
              e.preventDefault();
              return;
            }
            if (insertAfterCitationMark(el, " ")) {
              e.preventDefault();
              return;
            }
            if (insertOutsideHyperlink(el, " ")) {
              e.preventDefault();
              return;
            }
          }
        }

        if (
          e.key === "Backspace" &&
          !e.ctrlKey &&
          !e.metaKey &&
          !e.altKey &&
          onChange
        ) {
          const off = storymapSelectionOffsets(el);
          if (off && off.start === off.end) {
            const unwrapped = applyStorymapListBackspace(
              storymapFlowPlainText(el),
              runsRef.current,
              off.start,
            );
            if (unwrapped) {
              e.preventDefault();
              writeAndPaint(el, unwrapped);
              return;
            }
          }
        }

        if (
          e.key === "Delete" &&
          !e.ctrlKey &&
          !e.metaKey &&
          !e.altKey &&
          eatCharAfterHyperlink(el)
        ) {
          e.preventDefault();
          return;
        }

        if (
          e.key === "Backspace" &&
          !e.ctrlKey &&
          !e.metaKey &&
          !e.altKey &&
          (eatCharBeforeHyperlink(el) || eatCharInHyperlink(el))
        ) {
          e.preventDefault();
          return;
        }

        if (
          (e.key === "Backspace" || e.key === "Delete") &&
          !e.ctrlKey &&
          !e.metaKey &&
          !e.altKey &&
          heading &&
          onChange
        ) {
          const field = storymapCaretField(el) || pointerFieldRef.current;
          const emptyHeading = !(headingValueRef.current || "").trim();
          const emptyBody = !valueRef.current;
          if (field === "heading" && emptyHeading) {
            e.preventDefault();
            dismissEmptyHeading(0);
            return;
          }
          if (field === "body" && emptyBody) {
            e.preventDefault();
            dismissEmptyBody();
            return;
          }
          const off = storymapSelectionOffsets(el);
          if (
            field === "body" &&
            emptyHeading &&
            off &&
            off.start === 0 &&
            off.end === 0
          ) {
            e.preventDefault();
            dismissEmptyHeading(0);
            return;
          }
        }

        if (
          (e.key === "Backspace" || e.key === "Delete") &&
          !e.ctrlKey &&
          !e.metaKey &&
          !e.altKey &&
          heading &&
          onChange
        ) {
          const fields = storymapBlockSelection(el);
          const h = fields?.heading;
          const b = fields?.body;
          const cross =
            h &&
            b &&
            (h.end > h.start || b.end > b.start) &&
            !(h.end === h.start && b.end === b.start);
          if (cross && (h.end > h.start || b.end > b.start)) {
            e.preventDefault();
            const title = storymapHeadingText(el);
            const live = storymapFlowPlainText(el);
            const nextTitle = title.slice(0, h.start) + title.slice(h.end);
            const nextBody = live.slice(0, b.start) + live.slice(b.end);
            const runs = shiftStyleRunsForText(
              runsRef.current,
              b.start,
              live,
              nextBody,
              b.start,
            );
            writeAndPaint(
              el,
              {
                body: nextBody,
                styleRuns: runs,
                caret: h.start,
                title: nextTitle,
              },
              undefined,
              "heading",
            );
            return;
          }
        }

        if (
          (e.key === "Backspace" || e.key === "Delete") &&
          !e.ctrlKey &&
          !e.metaKey &&
          !e.altKey &&
          onChange
        ) {
          const off = storymapSelectionOffsets(el);
          if (off && off.start === off.end) {
            const live = storymapFlowPlainText(el);
            const joined =
              e.key === "Backspace"
                ? applyStorymapJoinPrev(live, runsRef.current, off.start)
                : applyStorymapJoinNext(live, runsRef.current, off.start);
            if (joined) {
              e.preventDefault();
              writeAndPaint(el, joined);
              return;
            }
          }
        }

        if (
          e.key === "Backspace" &&
          !e.ctrlKey &&
          !e.metaKey &&
          !e.altKey &&
          heading
        ) {
          const off = storymapSelectionOffsets(el);
          const field = storymapCaretField(el) || pointerFieldRef.current;
          if (field === "body" && !valueRef.current) {
            e.preventDefault();
            dismissEmptyBody();
            return;
          }
          if (off && off.start === 0 && off.end === 0 && field !== "heading") {
            e.preventDefault();
            storymapSetHeadingCaret(el, storymapHeadingText(el).length);
            return;
          }
        }

        if (
          e.key === "Backspace" &&
          !e.ctrlKey &&
          !e.metaKey &&
          !e.altKey &&
          onBackspaceAtStart
        ) {
          const off = storymapSelectionOffsets(el);
          if (!off || off.start !== 0 || off.end !== 0) return;
          const live = storymapFlowPlainText(el);
          if (live.startsWith("\n")) {
            e.preventDefault();
            const next = live.slice(1);
            const runs = shiftStyleRunsForText(
              runsRef.current,
              0,
              live,
              next,
            );
            writeAndPaint(el, { body: next, styleRuns: runs, caret: 0 });
            return;
          }
          e.preventDefault();
          onBackspaceAtStart();
        }
      }}
      onKeyUp={() => {
        const el = ref.current;
        if (!el || !heading) return;
        const field = storymapCaretField(el);
        if (field) {
          pointerFieldRef.current = field;
          markEmptyFieldActive(el, field);
        }
      }}
    />
  );
}
