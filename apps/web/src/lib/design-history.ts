/** Lightweight undo/redo history for Design documents. */

export type DesignHistoryPushOpts = {
  /**
   * Merge into the current entry instead of pushing a new one.
   * Used so continuous Docs / Storymap typing undoes as one word.
   */
  coalesce?: boolean;
  /** New entry when this changes (e.g. insert vs delete). */
  coalesceKey?: string;
};

const COALESCE_WINDOW_MS = 400;

export function createDesignHistory<T>(initial: T, limit = 80) {
  let stack: T[] = [structuredClone(initial)];
  let index = 0;
  /** True when the top entry is an open typing/coalesce run. */
  let coalescing = false;
  let lastKey = "";
  let lastAt = 0;

  return {
    push(next: T, opts?: DesignHistoryPushOpts) {
      const now = Date.now();
      const key = opts?.coalesceKey ?? "";
      const sameRun =
        Boolean(opts?.coalesce) &&
        coalescing &&
        index >= 0 &&
        key === lastKey &&
        now - lastAt < COALESCE_WINDOW_MS;
      if (sameRun) {
        stack[index] = structuredClone(next);
        lastAt = now;
        return;
      }
      stack = stack.slice(0, index + 1);
      stack.push(structuredClone(next));
      if (stack.length > limit) {
        stack = stack.slice(stack.length - limit);
        index = stack.length - 1;
      } else {
        index = stack.length - 1;
      }
      coalescing = Boolean(opts?.coalesce);
      lastKey = key;
      lastAt = now;
    },
    undo(): T | null {
      coalescing = false;
      if (index <= 0) return null;
      index -= 1;
      return structuredClone(stack[index]!);
    },
    redo(): T | null {
      coalescing = false;
      if (index >= stack.length - 1) return null;
      index += 1;
      return structuredClone(stack[index]!);
    },
    canUndo() {
      return index > 0;
    },
    canRedo() {
      return index < stack.length - 1;
    },
    replace(next: T) {
      stack[index] = structuredClone(next);
    },
    breakCoalesce() {
      coalescing = false;
    },
    current(): T {
      return structuredClone(stack[index]!);
    },
    reset(next: T) {
      stack = [structuredClone(next)];
      index = 0;
      coalescing = false;
      lastKey = "";
      lastAt = 0;
    },
  };
}

export type DesignHistory<T> = ReturnType<typeof createDesignHistory<T>>;
