import assert from "node:assert/strict";
import test from "node:test";

import { isolatedSiteOrigin, resultsFrame } from "./plugin-site-frame.ts";

test("loopback API hosts are framed on results.localhost", () => {
  assert.equal(
    isolatedSiteOrigin("http://127.0.0.1:8000", "http://localhost:3000"),
    "http://results.localhost:8000",
  );
  assert.equal(
    isolatedSiteOrigin("http://localhost:8000", "http://127.0.0.1:3000"),
    "http://results.localhost:8000",
  );
  const frame = resultsFrame({
    apiUrl: "http://127.0.0.1:8000",
    pageOrigin: "http://localhost:3000",
    runId: "run_ok",
    token: "a".repeat(32),
  });
  assert.equal(
    frame.sandbox,
    "allow-scripts allow-same-origin allow-modals allow-downloads allow-popups",
  );
  assert.equal(
    frame.src,
    `http://results.localhost:8000/plugin-results/run_ok/s/${"a".repeat(32)}/index.html`,
  );
});

test("a distinct API host is used as its own origin", () => {
  assert.equal(
    isolatedSiteOrigin("https://spatial-api.example", "https://spatial-web.example"),
    "https://spatial-api.example",
  );
});

test("the app host is never given allow-same-origin", () => {
  assert.equal(
    isolatedSiteOrigin("https://spatial-web.example", "https://spatial-web.example"),
    null,
  );
  const frame = resultsFrame({
    apiUrl: "https://spatial-web.example",
    pageOrigin: "https://spatial-web.example",
    runId: "run_ok",
    token: "b".repeat(32),
  });
  assert.equal(
    frame.sandbox,
    "allow-scripts allow-modals allow-downloads allow-popups",
  );
  assert.equal(frame.src, `/plugin-results/run_ok/s/${"b".repeat(32)}/index.html`);
});
