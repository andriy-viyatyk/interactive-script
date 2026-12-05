// Usage: node run.mjs <entry.ts>
// Bundles the entry (which imports real webview-ui sources) with the webview's esbuild and runs it.
import { build } from "../../webview-ui/node_modules/esbuild/lib/main.js";
import { pathToFileURL } from "node:url";
import path from "node:path";
const entry = process.argv[2];
const out = path.resolve("out", path.basename(entry).replace(/\.tsx?$/, ".mjs"));
await build({
  entryPoints: [entry], bundle: true, platform: "node", format: "esm", outfile: out,
  nodePaths: [path.resolve("../../webview-ui/node_modules")], logLevel: "error",
  jsx: "automatic",
});
await import(pathToFileURL(out).href);
