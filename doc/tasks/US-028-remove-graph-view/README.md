# US-028 — Remove the graph view

**Epic:** [EPIC-008](../../epics/EPIC-008.md) · **Roadmap:** [phase 7](../../roadmap.md#phase-7--remove-the-graph-view) · **Status:** implemented and verified (Claude)

## Goal

Remove the experimental `*.fg.json` force-graph view and everything only it used, so an `*.fg.json` file opens in VS
Code's text editor, while the grid editor and the Script UI keep working. No port, no migration, no commit.

## Background

The graph was never a custom editor of its own. `package.json` lists `*.fg.json` as one more selector of
`interactiveScript.gridEditor`. The host opens it like any grid file (`viewType: "json"`). The webview entry
`main.ts` waits for the document (`receiveInitialDocument` in `document-bootstrap.ts`), and when the JSON is an object
with `nodes` / `links` arrays (`isGraphData`), it sets `viewType = "graph"` and lazy-loads the React
`components/GraphView/GraphView.tsx`. That view renders `controls/ForceGraph/` (a canvas drawn with d3 force, zoom and
drag), with colors from `color.graph` in `theme/color.ts`. Any graph-shaped `*.grid.json` took the same route.

Review entries: migration review §3.4 (GraphView row), §3.5 (kept dependency `d3`), §4 step 4 (vanilla GraphView) and
the §2 size table (`doc/reviews/webview-migration.md`); the graph note under "what is fine" in
`doc/reviews/webview.md`. All are dropped by this task (user decision, roadmap phase 7). No repro script covers the
graph; the check is the test instance (below) and the repo grep.

No protocol change: `graphInput` and the `"graph"` view type are host ↔ webview metadata, and none of the JS, Python
and PowerShell libraries mentions them.

## Implementation plan

Paths in the webview are relative to `webview-ui/`.

- [x] **`package.json`**: delete the `{ "filenamePattern": "*.fg.json" }` selector of `interactiveScript.gridEditor`.
- [x] **`shared/types.ts`**: `WebViewType = "grid" | "output" | "json"`; delete `graphInput` from `WebViewInput`.

  ```ts
  // Before
  export type WebViewType = "grid" | "output" | "graph" | "json";
  // After
  export type WebViewType = "grid" | "output" | "json";
  ```
- [x] **`src/web-view/BaseView.ts`** `createPanelHtml`: delete the `graphInput` copy from the metadata object.
- [x] **`src/agent/gridNode.ts`**: drop "and .fg.json" from the `help` text (`.json` files are still accepted).
- [x] **Delete** `src/components/GraphView/GraphView.tsx`, `src/components/GraphView/GraphViewModel.ts`,
  `src/components/useGraphData.ts`, `src/controls/ForceGraph/{ForceGraph.tsx,ForceGraphModel.ts,constants.ts,types.ts}`
  and `mock/miserables.json`.
- [x] **`src/document-bootstrap.ts`**: delete `isGraphData`; `receiveInitialDocument` resolves
  `{ content, isCsv }` without parsing the JSON (the grid editor parses and reports errors itself).
- [x] **`src/types.d.ts`**: `InitialDocument` becomes `{ content: string; isCsv: boolean }`.
- [x] **`src/main.ts`**: delete the `graph` dispatch entry; after `receiveInitialDocument`, set
  `appInput.viewType = window.initialDocument.isCsv ? "grid" : "json"`.

  ```ts
  // Before
  appInput.viewType = window.initialDocument.viewKind === "graph"
      ? "graph"
      : window.initialDocument.isCsv ? "grid" : "json";
  // After
  appInput.viewType = window.initialDocument.isCsv ? "grid" : "json";
  ```
- [x] **`src/theme/color.ts`**: delete the `graph` group and `getVsCodeCssColor` (its only caller).
- [x] **`src/theme.css`**: delete the 14 `--p-graph-*` tokens in the dark and the light blocks (never read).
- [x] **`src/mock-data.ts`**: delete the `miserables.json` fetch and `graphInput`; the view-type comment lists
  `"grid" | "output" | "json"`.
- [x] **`package.json` (webview)**: remove `d3` and `@types/d3`; Claude runs `npm install` in `webview-ui` to update
  `package-lock.json`.
- [x] **Repros**: delete `tools/repro-webview/fixtures/small.fg.json`; delete the graph-fixture `else if` branch in
  `tools/repro-webview/07-grid-data.ts` (and check that the loop's other branches still cover every fixture left);
  delete the d3 line in `tools/repro-webview/05-dep-sizes.mjs`.
- [x] **Docs**: `doc/agents-common.md` (overview and folder structure without the graph), `doc/roadmap.md` (phase 7
  done), the review reports (graph items marked "dropped in EPIC-008", nothing deleted).

## Files that need no changes

- `src/web-view/GridView.ts` (host grid editor): it never knew about the graph.
- `shared_internal/grid-editor-commands.ts`, the grid editor under `src/views/grid-editor/`, `src/grid-data.ts`.
- `components/GlobalRoot.ts`, `common/classes/*` (Script UI callers remain).
- `vite.config.ts`, `eslint.config.js`, `tsconfig*.json`: no graph entries.
- `.github/workflows/ci.yml`, `.vscodeignore`: no graph steps or paths.
- The JS, Python and PowerShell libraries, `documentation/*.md`, `README.md`: no graph mentions.

## Concerns

- A graph-shaped `*.grid.json` now shows the grid editor's "not tabular JSON" error instead of a graph. Accepted (see
  EPIC-008 decisions); the feature was undocumented.

## Acceptance criteria

- `git grep -n -i -E "force.?graph|fg\.json|graph"` outside `doc/` shows only unrelated hits (`paragraph`,
  `graphical`), and in `doc/` only history and "dropped" marks.
- `webview-ui/package.json` and its lock file contain no `d3`.
- Every `ci.yml` step passes locally; the VSIX and the webview assets are smaller than before (sizes in EPIC-008).
- Test instance `epic8`: an `*.fg.json` opens in the text editor; the grid editor opens a JSON and a CSV fixture; the
  JS, Python and PowerShell demos run.

## Files changed

`package.json`, `shared/types.ts`, `src/web-view/BaseView.ts`, `src/agent/gridNode.ts`, `webview-ui/package.json`,
`webview-ui/package-lock.json`, `webview-ui/src/{main.ts,document-bootstrap.ts,types.d.ts,mock-data.ts,theme.css,theme/color.ts}`,
`tools/repro-webview/{05-dep-sizes.mjs,07-grid-data.ts}`, docs. Deleted: the seven graph source files,
`webview-ui/mock/miserables.json`, `tools/repro-webview/fixtures/small.fg.json`.
