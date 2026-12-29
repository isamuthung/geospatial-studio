import assert from "node:assert/strict";
import test from "node:test";

import { formatShare, skipReasonTable } from "./plugin-run-summary.ts";

test("skip reasons are a share of the target count, largest first", () => {
  const table = skipReasonTable(
    { outside_raster_coverage: 353, no_building: 4210 },
    { targets: 284113, skipped: 4563 },
  );
  assert.deepEqual(
    table.rows.map((row) => row.reason),
    ["no_building", "outside_raster_coverage"],
  );
  assert.equal(table.rows[0].label, "no building");
  assert.equal(table.rows[0].count, 4210);
  assert.ok(Math.abs((table.rows[0].share || 0) - 4210 / 284113) < 1e-12);
  assert.equal(table.skipped, 4563);
  assert.equal(table.targets, 284113);
  assert.equal(formatShare(table.share), "1.6%");
  assert.equal(formatShare(1008 / 2558), "39%");
});

test("without a target count, shares use the reasons themselves", () => {
  const table = skipReasonTable({ no_building: 3, other: 1 }, {});
  assert.equal(table.targets, null);
  assert.equal(table.skipped, 4);
  assert.equal(table.rows[0].share, 0.75);
  assert.equal(formatShare(0.075), "7.5%");
});
