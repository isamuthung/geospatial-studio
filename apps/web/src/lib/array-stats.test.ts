import assert from "node:assert/strict";
import { test } from "node:test";
import { maxOf, minOf } from "@/lib/array-stats";

test("min and max work on lists too long to spread", () => {
  const big = Array.from({ length: 500_000 }, (_, i) => i - 250_000);
  assert.equal(minOf(big), -250_000);
  assert.equal(maxOf(big), 249_999);
});

test("an empty list matches Math.min and Math.max", () => {
  assert.equal(minOf([]), Infinity);
  assert.equal(maxOf([]), -Infinity);
});
