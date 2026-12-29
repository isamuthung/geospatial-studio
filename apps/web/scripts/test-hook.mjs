/** Lets `node --test` resolve "@/..." imports, missing extensions and JSON, as Next.js does. */
import { registerHooks } from "node:module";
import { readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const src = path.resolve(import.meta.dirname, "../src");
const isFile = (f) => statSync(f, { throwIfNoEntry: false })?.isFile() ?? false;

registerHooks({
  resolve(specifier, context, next) {
    let base = null;
    if (specifier.startsWith("@/")) base = path.join(src, specifier.slice(2));
    else if (specifier.startsWith(".") && context.parentURL?.startsWith("file:"))
      base = path.resolve(path.dirname(fileURLToPath(context.parentURL)), specifier);
    if (base && !base.includes("node_modules")) {
      for (const end of ["", ".ts", ".tsx", "/index.ts"]) {
        const file = base + end;
        if (!isFile(file)) continue;
        return next(pathToFileURL(file).href, context);
      }
    }
    return next(specifier, context);
  },
  load(url, context, next) {
    if (!url.endsWith(".json")) return next(url, context);
    const source = `export default ${readFileSync(new URL(url), "utf8")};`;
    return { format: "module", source, shortCircuit: true };
  },
});
