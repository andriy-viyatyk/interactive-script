// Minified+gzipped size of each webview dependency, bundled alone with the webview's esbuild.
import { build } from "../../webview-ui/node_modules/esbuild/lib/main.js";
import { gzipSync } from "node:zlib";
import path from "node:path";
const nm = path.resolve("../../webview-ui/node_modules");
const entries = {
  "react + react-dom/client": `import "react"; import { createRoot } from "react-dom/client"; console.log(createRoot);`,
  "react-dom/server (formatedRecords.tsx)": `import { renderToString } from "react-dom/server"; console.log(renderToString);`,
  "@emotion/react + styled": `import { css, Global } from "@emotion/react"; import styled from "@emotion/styled"; console.log(css, Global, styled);`,
  "zustand + immer + use-sync-external-store": `import { create } from "zustand"; import { useStoreWithEqualityFn } from "zustand/traditional"; import { produce } from "immer"; console.log(create, useStoreWithEqualityFn, produce);`,
  "react-dnd + html5 backend": `import { DndProvider, useDrag } from "react-dnd"; import { HTML5Backend } from "react-dnd-html5-backend"; console.log(DndProvider, useDrag, HTML5Backend);`,
  "react-datepicker": `import DP from "react-datepicker"; console.log(DP);`,
  "react-tooltip": `import { Tooltip } from "react-tooltip"; console.log(Tooltip);`,
  "@floating-ui/react": `import { useFloating } from "@floating-ui/react"; console.log(useFloating);`,
  "react-error-boundary": `import { ErrorBoundary } from "react-error-boundary"; console.log(ErrorBoundary);`,
  "moment": `import moment from "moment"; console.log(moment);`,
  "csv-parse + csv-stringify (browser sync)": `import { parse } from "csv-parse/browser/esm/sync"; import { stringify } from "csv-stringify/browser/esm/sync"; console.log(parse, stringify);`,
  "uuid v4": `import { v4 } from "uuid"; console.log(v4);`,
  "d3 (full namespace, as ForceGraphModel imports it)": `import * as d3 from "d3"; console.log(d3);`,
};
for (const [name, contents] of Object.entries(entries)) {
  const r = await build({ stdin: { contents, resolveDir: process.cwd(), loader: "js" }, bundle: true, minify: true, write: false, format: "esm",
    nodePaths: [nm], define: { "process.env.NODE_ENV": '"production"' }, logLevel: "silent", platform: "browser" });
  const code = r.outputFiles[0].contents;
  console.log(name.padEnd(52), String(Math.round(code.length / 1024)).padStart(5), "KB min", String(Math.round(gzipSync(code).length / 1024)).padStart(5), "KB gz");
}
