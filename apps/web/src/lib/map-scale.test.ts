import assert from "node:assert/strict";
import { test } from "node:test";

import { chooseScaleBar, metersPerPixelAt, scaleBarForSpan } from "./map-scale";

/** Where MapLibre draws a point: the world is 512 pixels wide at zoom 0. */
function worldPx([lng, lat]: [number, number], zoom: number): [number, number] {
  const size = 512 * 2 ** zoom;
  const sin = Math.sin((lat * Math.PI) / 180);
  return [
    ((lng + 180) / 360) * size,
    (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * size,
  ];
}

test("a scale bar matches a known distance on the map", () => {
  // Downtown Los Angeles to Lancaster is about 71 km.
  const zoom = 8;
  const [ax, ay] = worldPx([-118.2437, 34.0522], zoom);
  const [bx, by] = worldPx([-118.1542, 34.6868], zoom);
  const km = (Math.hypot(ax - bx, ay - by) * metersPerPixelAt(34.37, zoom)) / 1000;
  assert.ok(Math.abs(km - 71.1) < 1, `${km} km`);
});

test("a bar's length and its label agree", () => {
  const bar = chooseScaleBar(160, 34.23, 7.95);
  assert.equal(bar.label, "20 mi");
  assert.ok(Math.abs(bar.widthPx * metersPerPixelAt(34.23, 7.95) - bar.meters) < 200);
});

test("a measured span keeps its own scale", () => {
  assert.ok(Math.abs(scaleBarForSpan(100, 10_000).metersPerPx - 100) < 0.001);
});
