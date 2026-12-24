// Lets Node import the app's TypeScript: resolves "@/..." and extensionless paths.
import { registerHooks } from "node:module";
import { existsSync, readFileSync, statSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const isFile = (p) => existsSync(p) && statSync(p).isFile();

registerHooks({
  resolve(specifier, context, next) {
    // Route handlers import "next/server", which plain Node cannot resolve
    // to Next's package entry without the subpath file.
    if (specifier.startsWith("next/")) {
      const entry = path.join(root, "node_modules", "next", `${specifier.slice(5)}.js`);
      if (isFile(entry)) return { url: pathToFileURL(entry).href, shortCircuit: true };
    }
    let base = null;
    if (specifier.startsWith("@/")) base = path.join(root, "src", specifier.slice(2));
    else if (specifier.startsWith(".") && context.parentURL?.includes("/src/")) base = path.resolve(path.dirname(fileURLToPath(context.parentURL)), specifier);
    if (base) {
      const found = [base, `${base}.ts`, `${base}.tsx`, path.join(base, "index.ts")].find(isFile);
      if (found) return { url: pathToFileURL(found).href, shortCircuit: true };
    }
    return next(specifier, context);
  },
  load(url, context, next) {
    if (url.endsWith(".json") && url.includes("/src/")) return { format: "module", source: `export default ${readFileSync(fileURLToPath(url), "utf8")};`, shortCircuit: true };
    return next(url, context);
  },
});
