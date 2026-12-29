import assert from "node:assert/strict";
import test from "node:test";

import { defaultText, parameterGroups, slotKindLabel } from "./plugin-home-detail.ts";
import type { PluginParameter } from "./plugins.ts";

const measures: PluginParameter = {
  key: "measures",
  label: "Measures",
  type: "enum_list",
  default: ["area"],
  options: null,
  help: "Which columns to fill.",
  min: null,
  max: null,
  group: "Measures",
  dependsOn: null,
};

const rings: PluginParameter = {
  key: "rings",
  label: "Distance rings",
  shortLabel: "Rings",
  type: "int_list",
  default: [250],
  options: null,
  help: null,
  min: 10,
  max: null,
  group: "points",
  dependsOn: "points",
};

test("parameters follow manifest tabs, then leftover groups", () => {
  const groups = parameterGroups([measures, rings], [
    {
      id: "measure",
      label: "Measure",
      content: [{ parameters: ["measures"] }],
    },
    { id: "places", label: "Places", content: [{ groups: ["points"] }] },
  ]);
  assert.deepEqual(
    groups.map((group) => [group.label, group.parameters.map((row) => row.key)]),
    [
      ["Measure", ["measures"]],
      ["Places", ["rings"]],
    ],
  );
});

test("without tabs, parameters group by their manifest group", () => {
  const groups = parameterGroups([rings, measures], null);
  assert.deepEqual(
    groups.map((group) => group.label),
    ["points", "Measures"],
  );
});

test("kind badges prefer geometry, then kind", () => {
  assert.equal(slotKindLabel({ kind: "vector", geometry: "polygon" }), "Polygon");
  assert.equal(slotKindLabel({ kind: "vector", geometry: "point" }), "Point");
  assert.equal(slotKindLabel({ kind: "raster", geometry: null }), "Raster");
  assert.equal(slotKindLabel({ kind: "any", geometry: null }), "Any");
  assert.equal(defaultText(["area", "perimeter"]), "area, perimeter");
  assert.equal(defaultText(null), "—");
});
