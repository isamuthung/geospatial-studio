import assert from "node:assert/strict";
import test from "node:test";

import {
  boardContentIsEmpty,
  emptySnapshot,
  snapshotLooksSparse,
} from "./workspace-board.ts";

test("off-board project layers do not pause autosave on hydrate", () => {
  const empty = emptySnapshot();
  assert.equal(boardContentIsEmpty(empty), true);
  // Plug-in inputs/results can sit on the project with no map card.
  assert.equal(snapshotLooksSparse(empty, 12), false);
  assert.equal(snapshotLooksSparse(empty, 0), false);
});

test("a board with a map stack is not empty", () => {
  const snap = emptySnapshot();
  const tab = snap.tabs[0];
  assert.ok(tab);
  tab.mapBlocks = [
    {
      ...tab.mapBlocks[0],
      stack: [{ projectLayerId: "layer-1", visible: true }],
    },
  ];
  assert.equal(boardContentIsEmpty(snap), false);
  assert.equal(snapshotLooksSparse(snap, 1), false);
});
