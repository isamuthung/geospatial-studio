import assert from "node:assert/strict";
import test from "node:test";

import { lineSortKey, paintForLayerStyle } from "./layer-symbology";
import { buildMapLegendEntry } from "./map-legend";
import { applyMapPointSizeToStyle } from "./map-point-size";
import { parseSizeBreaks, pointSortKey, pointSortLayout, suggestSizeBreaks } from "./point-size-by-value";
import { bakeOverlayForExport } from "./static-site-export/bake-overlays";
import type { LayerStyleSpec } from "./symbology-schema";

const style = {
  mode: "categorical",
  geometry: "circle",
  simple: { fillColor: "#111111", fillOpacity: 1, strokeColor: "#ffffff", strokeWidth: 1, strokeOpacity: 1, strokeEnabled: false, radius: 5 },
  categorical: {
    field: "Kind",
    assignment: "custom",
    colors: { Solar: "#facc15", Gas: "#dc2626" },
    valueStyles: { Solar: { fillColor: "#facc15", radius: 5, strokeEnabled: false } },
    defaultColor: "#71717a",
    sizeField: "MW",
    sizeBreaks: [10, 500],
    sizeMin: 3,
    sizeMax: 13,
    sizeTitle: "Capacity (MW)",
  },
} as LayerStyleSpec;

test("dots keep their category color and take their size from a number", () => {
  const circle = paintForLayerStyle(style).circle!;
  assert.deepEqual(circle["circle-radius"], ["step", ["to-number", ["get", "MW"], 0], 3, 10, 8, 500, 13]);
  assert.match(JSON.stringify(circle["circle-color"]), /facc15/);
  assert.ok(pointSortKey(style));
  // The map's one-size control leaves them alone.
  assert.equal(applyMapPointSizeToStyle(style, 6), style);
});

test("the legend and the exported page list the sizes", () => {
  const entry = buildMapLegendEntry({ layerId: "a", layerTitle: "Plants", style });
  assert.ok(entry?.kind === "list");
  const sizes = [
    { radius: 3, label: "Under 10" },
    { radius: 8, label: "10 to 500" },
    { radius: 13, label: "500 or more" },
  ];
  assert.deepEqual(entry.sizes, sizes);
  assert.equal(entry.sizesTitle, "Capacity (MW)");
  const baked = bakeOverlayForExport({ id: "a", style, data: { type: "FeatureCollection", features: [] } });
  assert.ok(baked.legend?.kind === "list");
  assert.deepEqual(baked.legend.sizes, sizes);
  assert.ok(baked.pointSortKey);
});

test("without a size field nothing changes", () => {
  const plain = { ...style, categorical: { ...style.categorical!, sizeField: undefined } };
  assert.equal(pointSortKey(plain), undefined);
  assert.deepEqual(pointSortLayout(plain), {});
  assert.equal(JSON.stringify(paintForLayerStyle(plain).circle!["circle-radius"]).includes("step"), false);
});

test("size classes are rounded, rising and tolerate messy input", () => {
  assert.deepEqual(parseSizeBreaks("50, 10, x, 10 200"), [10, 50, 200]);
  assert.deepEqual(suggestSizeBreaks([4, 4, 4]), []);
  const edges = suggestSizeBreaks([1, 1, 2, 3, 3, 5, 9, 18, 22, 47, 95, 510, 1730]);
  assert.ok(edges.length >= 2);
  assert.deepEqual(edges, [...edges].sort((a, b) => a - b));
});

test("thicker line categories draw on top", () => {
  const lines = {
    ...style,
    geometry: "line",
    categorical: {
      field: "Class",
      assignment: "custom",
      colors: { Low: "#fde047", High: "#991b1b" },
      valueStyles: { Low: { strokeWidth: 1 }, High: { strokeWidth: 3 } },
      defaultColor: "#a1a1aa",
    },
  } as LayerStyleSpec;
  const key = JSON.stringify(lineSortKey(lines));
  assert.match(key, /"low",1/);
  assert.match(key, /"high",3/);
  assert.equal(lineSortKey(style), undefined);
});
