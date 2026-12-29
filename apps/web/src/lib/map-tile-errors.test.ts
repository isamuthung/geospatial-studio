import assert from "node:assert/strict";
import test from "node:test";

import { isDroppedTileFetch } from "./map-tile-errors.ts";

test("a tile request that never got a response is not an application error", () => {
  const error = new Error(
    "AJAXError: Failed to fetch (0): http://localhost:3000/api/projects/x/layers/y/raster/17/1/2?v=7&mode=wide",
  );
  assert.equal(isDroppedTileFetch(error), true);
});

test("an HTTP tile failure is still an application error", () => {
  const error = new Error("AJAXError: Service Unavailable (503): http://localhost:3000/tiles");
  assert.equal(isDroppedTileFetch(error), false);
  assert.equal(isDroppedTileFetch(new Error("raster paint failed")), false);
});
