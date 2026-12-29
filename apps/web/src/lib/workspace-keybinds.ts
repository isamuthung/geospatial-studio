/** Implicit workspace keyboard shortcuts — no Settings rebind. */

type KeybindChord = {
  key: string;
  ctrl?: boolean;
  shift?: boolean;
  alt?: boolean;
  meta?: boolean;
};

export type KeybindActionId =
  | "newSlide"
  | "undoDesign"
  | "redoDesign"
  | "deleteSelection"
  | "wordCount"
  | "insertLink";

const DEFAULT_KEYBINDS: Record<KeybindActionId, KeybindChord> = {
  newSlide: { key: "m", ctrl: true },
  undoDesign: { key: "z", ctrl: true },
  redoDesign: { key: "z", ctrl: true, shift: true },
  deleteSelection: { key: "Delete" },
  wordCount: { key: "c", ctrl: true, shift: true },
  insertLink: { key: "k", ctrl: true },
};

function chordFromKeyboardEvent(e: KeyboardEvent): KeybindChord | null {
  if (e.key === "Shift" || e.key === "Control" || e.key === "Alt" || e.key === "Meta") {
    return null;
  }
  let key = e.key;
  if (key.length === 1) key = key.toLowerCase();
  if (e.code.startsWith("Digit")) {
    key = e.code.replace("Digit", "");
  }
  return {
    key,
    ctrl: e.ctrlKey,
    shift: e.shiftKey,
    alt: e.altKey,
    meta: e.metaKey,
  };
}

function chordsEqual(a: KeybindChord, b: KeybindChord): boolean {
  return (
    a.key.toLowerCase() === b.key.toLowerCase() &&
    Boolean(a.ctrl) === Boolean(b.ctrl) &&
    Boolean(a.shift) === Boolean(b.shift) &&
    Boolean(a.alt) === Boolean(b.alt) &&
    Boolean(a.meta) === Boolean(b.meta)
  );
}

export function matchKeybind(id: KeybindActionId, e: KeyboardEvent): boolean {
  const chord = chordFromKeyboardEvent(e);
  if (!chord) return false;
  return chordsEqual(DEFAULT_KEYBINDS[id], chord);
}

/** Delete selection — also accepts Backspace when bound to plain Delete. */
export function matchDeleteSelection(e: KeyboardEvent): boolean {
  if (matchKeybind("deleteSelection", e)) return true;
  if (
    e.key === "Backspace" &&
    !e.ctrlKey &&
    !e.shiftKey &&
    !e.altKey &&
    !e.metaKey
  ) {
    return true;
  }
  return false;
}

/** Ctrl/Cmd+Z — workspace snapshot undo (not Design/Docs, which have their own). */
export function isWorkspaceUndoChord(e: KeyboardEvent): boolean {
  return (
    (e.ctrlKey || e.metaKey) &&
    !e.altKey &&
    !e.shiftKey &&
    (e.key === "z" || e.key === "Z")
  );
}

/** Leave native undo to text drafts (class count, search, sheet cells). */
export function isNativeUndoField(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.closest("[data-sheets-draft]")) return true;
  if (target.closest("[contenteditable='true'], [data-editable]")) return true;
  if (target instanceof HTMLTextAreaElement) return true;
  if (target instanceof HTMLInputElement) {
    const t = (target.type || "text").toLowerCase();
    return (
      t === "text" ||
      t === "search" ||
      t === "number" ||
      t === "password" ||
      t === "email" ||
      t === "url" ||
      t === "tel"
    );
  }
  return false;
}
