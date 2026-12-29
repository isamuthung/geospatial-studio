import assert from "node:assert/strict";
import test from "node:test";

import { foldSmallCategories } from "./chart-data.ts";
import { orderNumberedLabels } from "./map-legend.ts";
import { niceAxis, niceRange, wrapLabel } from "./chart-svg.ts";

test("one small category keeps its own name", () => {
  assert.deepEqual(foldSmallCategories([["Gas", 995], ["Wind", 5]], 1, 12), [
    ["Gas", 995],
    ["Wind", 5],
  ]);
});

test("small categories join the data's own Other instead of adding a second one", () => {
  const out = foldSmallCategories(
    [["Gas", 900], ["Other", 90], ["Wind", 5], ["Hydro", 5]],
    1,
    12,
  );
  assert.deepEqual(out, [["Gas", 900], ["Other", 100]]);
});

test("axis steps are round and cover the largest value", () => {
  assert.deepEqual(niceAxis(9377).ticks, [0, 2500, 5000, 7500, 10000]);
  assert.deepEqual(niceAxis(182).ticks, [0, 50, 100, 150, 200]);
  assert.deepEqual(niceAxis(2, true).ticks, [0, 1, 2]);
  assert.equal(niceAxis(0).max, 1);
});

test("scatter ranges cover every point", () => {
  assert.deepEqual(niceRange([12, 47]), { min: 10, max: 50, ticks: [10, 20, 30, 40, 50] });
});

test("long category labels wrap before they are shortened", () => {
  assert.deepEqual(wrapLabel("Battery storage", 8, 2), ["Battery", "storage"]);
  assert.deepEqual(wrapLabel("Solar", 8, 2), ["Solar"]);
});

test("numbered legend classes sort by number", () => {
  const labels = ["115 to 138 kV", "500 kV", "33 to 69 kV", "Not recorded"];
  assert.deepEqual(
    orderNumberedLabels(labels.map((label) => ({ label }))).map((i) => i.label),
    ["33 to 69 kV", "115 to 138 kV", "500 kV", "Not recorded"],
  );
  const names = [{ label: "Solar" }, { label: "Gas" }];
  assert.deepEqual(orderNumberedLabels(names), names);
});
