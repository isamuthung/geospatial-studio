import assert from "node:assert/strict";
import test from "node:test";

import {
  exportWaitLimitMs,
  LARGE_LAYER_EXPORT_MS,
  legendFailureMessage,
  legendProgressLabel,
  retryFailedTiles,
  snapshotTiles,
  tileFailureMessage,
  tileProgressLabel,
} from "./design-export-ready.ts";

test("a tiled layer that is still loading may wait up to 90 seconds", () => {
  const pending = snapshotTiles([{ state: "loaded" }, { state: "loading" }]);
  assert.equal(exportWaitLimitMs(20_000, pending), LARGE_LAYER_EXPORT_MS);
  assert.equal(tileProgressLabel(pending), "Loading map tiles 1 of 2");
});

test("a map with no tiles keeps the short wait", () => {
  const empty = snapshotTiles([]);
  assert.equal(exportWaitLimitMs(20_000, empty), 20_000);
  assert.equal(tileProgressLabel(empty), null);
});

test("a legend that is still loading may wait up to 90 seconds", () => {
  const loading = { total: 1, pending: 1, failed: 0 };
  assert.equal(
    exportWaitLimitMs(20_000, snapshotTiles([]), loading),
    LARGE_LAYER_EXPORT_MS,
  );
  assert.equal(legendProgressLabel(loading), "Loading map legend");
  assert.equal(
    legendFailureMessage({ total: 1, pending: 0, failed: 1 }),
    "A map legend failed to load.",
  );
  assert.equal(legendFailureMessage({ total: 1, pending: 0, failed: 0 }), null);
});

test("a failed tile is retried once and only then counts as a failure", () => {
  const tile = { state: "errored", tileID: { key: "a" } };
  const first = snapshotTiles([tile]);
  assert.equal(first.failed, 0);
  assert.equal(first.pending, 1);
  let reloads = 0;
  retryFailedTiles([tile], () => {
    reloads += 1;
  });
  retryFailedTiles([tile], () => {
    reloads += 1;
  });
  assert.equal(reloads, 1);
  const second = snapshotTiles([tile]);
  assert.equal(second.failed, 1);
  assert.equal(tileFailureMessage(second), "A map layer failed to load (1 tile).");
});
