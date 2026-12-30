import assert from "node:assert/strict";
import { test } from "node:test";

import {
  staticSiteFiles,
  type StaticPublication,
} from "@/lib/static-site-export/pack";

const publication: StaticPublication = {
  kind: "map",
  generatedAt: "2026-01-01T00:00:00.000Z",
  generator: "spatial-intelligence-static-export",
  map: { title: "Plants </script>", overlays: [{ data: { features: [1, 2] } }] },
};

function file(name: string): string {
  const found = staticSiteFiles(publication).find((f) => f.name === name);
  assert.ok(found, `${name} is in the export`);
  return String(found.data);
}

test("exported data is written without indentation, which tripled its size", () => {
  const data = file("data/publication.json");
  assert.equal(data, JSON.stringify(JSON.parse(data)));
});

test("the exported page holds the same data and cannot be broken by a title", () => {
  const html = file("index.html");
  const inline = html.match(
    /<script type="application\/json" id="publication">(.*?)<\/script>/s,
  );
  assert.ok(inline);
  assert.deepEqual(
    JSON.parse(inline[1]!),
    JSON.parse(file("data/publication.json")),
  );
});

test("the feature table and the map key open on opposite sides", () => {
  const html = file("index.html");
  const table = html.match(/\.map-inspect \{([^}]*)\}/)?.[1] ?? "";
  const key = html.match(/\.map-credit \{([^}]*)\}/)?.[1] ?? "";
  assert.match(table, /right:/);
  assert.doesNotMatch(table, /left:/);
  assert.match(key, /left:/);
});
