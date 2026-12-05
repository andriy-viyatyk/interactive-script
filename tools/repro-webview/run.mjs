// Usage: node run.mjs <entry.ts>
// Bundles the entry (which imports real webview-ui sources) with the webview's esbuild and runs it.
import { build } from "../../webview-ui/node_modules/esbuild/lib/main.js";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";
const runnerPath = fileURLToPath(import.meta.url);
const runnerDir = path.dirname(runnerPath);
const repoRoot = path.resolve(runnerDir, "../..");
const requestedEntry = process.argv[2];
const entry = path.isAbsolute(requestedEntry) || requestedEntry.includes("/") || requestedEntry.includes("\\")
  ? path.resolve(process.cwd(), requestedEntry)
  : path.resolve(runnerDir, requestedEntry);
const out = path.resolve(repoRoot, "out", path.basename(entry).replace(/\.tsx?$/, ".mjs"));
await build({
  entryPoints: [entry], bundle: true, platform: "node", format: "esm", outfile: out,
  nodePaths: [path.resolve(runnerDir, "../../webview-ui/node_modules")], logLevel: "error",
  jsx: "automatic",
});
await import(pathToFileURL(out).href);
