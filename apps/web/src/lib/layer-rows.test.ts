import assert from "node:assert/strict";
import test from "node:test";

import { fetchLayerRows } from "./layer-rows.ts";

test("reads every page once, even when two charts ask together", async () => {
  const total = 45_000;
  const calls: string[] = [];
  const real = globalThis.fetch;
  globalThis.fetch = (async (url: string) => {
    calls.push(url);
    const q = new URL(url, "http://x").searchParams;
    const offset = Number(q.get("offset"));
    const n = Math.min(Number(q.get("limit")), total - offset);
    return Response.json({ rows: Array.from({ length: n }, () => ({})), totalFeatures: total });
  }) as typeof fetch;
  try {
    const [a, b] = await Promise.all([fetchLayerRows("p", "l"), fetchLayerRows("p", "l")]);
    assert.equal(a.length, total);
    assert.equal(b, a);
    assert.equal(calls.length, 3);
  } finally {
    globalThis.fetch = real;
  }
});
