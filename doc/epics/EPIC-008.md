# EPIC-008: Remove the graph view (roadmap phase 7)

**Status:** completed 2026-12-05 · **Started:** 2026-12-05 · **Roadmap:** [Phase 7 — Remove the graph view](../roadmap.md#phase-7--remove-the-graph-view)

## Goal

Drop the experimental, undocumented `*.fg.json` force-graph view from Interactive Script entirely: no port, no
migration (user decision, 2026-12-05). Persephone has a force-graph board for this, usable from
vscode-persephone-boards. After the epic an `*.fg.json` file opens in VS Code's normal text editor.

**Done when** (roadmap phase 7): no graph code, dependency or contribution is left (a repo grep for
`force.?graph|fg\.json|graph` shows only unrelated hits); the VSIX and the webview bundle get smaller; every `ci.yml`
step passes; in the isolated test instance an `*.fg.json` opens as plain text, the grid editor still opens the JSON and
CSV fixtures, and the JS, Python and PowerShell demos run.

## Scope

| Roadmap item | Source | Task |
|---|---|---|
| `*.fg.json` selector on the grid custom editor (`package.json`) | roadmap phase 7 | US-028 |
| Host: `graphInput` in `WebViewInput` (`shared/types.ts`) and in `BaseView.createPanelHtml`; `"graph"` in `WebViewType`; the agent `grid` node's help text | roadmap phase 7 | US-028 |
| Webview: `components/GraphView/*`, `controls/ForceGraph/*`, `components/useGraphData.ts`, graph detection in `document-bootstrap.ts` and `main.ts`, `InitialDocument.graphData` / `viewKind`, `color.graph` and `getVsCodeCssColor` in `theme/color.ts`, the unused `--p-graph-*` tokens in `theme.css`, the graph mock (`mock/miserables.json`, `mock-data.ts`) | roadmap phase 7; migration review §3.4, step 4 | US-028 |
| Dependencies `d3` and `@types/d3` (webview) | roadmap phase 7; migration review §3.5 | US-028 |
| Repro fixture `tools/repro-webview/fixtures/small.fg.json`, its branch in `07-grid-data.ts`, the d3 line in `05-dep-sizes.mjs` | roadmap phase 7 | US-028 |
| Docs: `agents-common.md`, roadmap, review reports (graph items marked dropped, history kept) | roadmap phase 7 | US-028 |

Not phase 7: the Script UI and its React grids (phase 8), React itself and `common/classes/` (still used by the Script
UI), `components/GlobalRoot.ts` (still used by `OutputView`).

## Task breakdown

1. **US-028 — Remove the graph view.** One task: the removal is mechanical and touches one feature on each side.

## Decisions

- **Done by Claude, not Codex.** The brief allows doing a truly mechanical, small removal directly. The inventory was
  about 25 files, all found by one grep plus an import check; no protocol command, library or CI step uses the graph.
  A Codex plan-and-implement round would have cost more than the change.
- **One task.** Splitting host and webview would leave a build where the host could still route `*.fg.json` to a
  missing view.
- **No compatibility path.** `graphInput` and the `"graph"` view type are host ↔ webview metadata inside one VSIX, not
  part of the script protocol: no library sends them (`interactive-script-js`, `-py`, PowerShell: no hits), so
  `PROTOCOL_VERSION` stays.
- **A graph-shaped `*.grid.json` is now plain tabular JSON input.** EPIC-002 kept "a graph-shaped `*.grid.json` stays a
  graph". With the graph gone, such a file opens in the grid editor, which shows its existing "not tabular JSON" error
  and stays read-only (B6). `grid.open(file)` in the agent tree still accepts any workspace `.json`, including an
  `.fg.json`, and gets the same error.
- **`*.fg.json` → text editor.** Removing the selector is enough: VS Code then uses its default JSON text editor. No
  migration, no notice.
- **Shared helpers kept.** `TComponentModel` / `useComponentModel`, `TGlobalState`, `TModel` and `GlobalRoot` still
  have Script UI callers. `getVsCodeCssColor` in `color.ts` had only the graph as caller and goes.
- **Review reports keep their history.** Graph rows in `doc/reviews/webview-migration.md` and the graph note in
  `doc/reviews/webview.md` get a "dropped in EPIC-008" mark instead of being deleted.
- **Verification by Claude** in the isolated test instance `DEV_INSTANCE=epic8` (CDP 9443, inspector 9444).

## Results

**Removed.** 30 files changed, +189 / −1,862 lines: seven graph source files (about 700 lines), the graph mock
(`miserables.json`) and fixture (`small.fg.json`), and 681 lock-file lines. `d3` and `@types/d3` went, which took
38 packages out of `webview-ui/node_modules` (203 → 165).

**Sizes** (before = `184ba4f`, after = this epic; webview by `06-bundle-sizes.mjs`, gzip -9):

| | Before | After |
|---|---|---|
| VSIX | 349.54 KB, 32 files | 323.36 KB, 29 files |
| Webview assets | 294.9 KB gz (1008.4 KB raw), 15 files | 269.4 KB gz (937.1 KB raw), 12 files |
| Entry | 5.1 KB gz | 4.7 KB gz |
| Grid editor load | 87.0 KB gz | 86.6 KB gz |
| Script UI load | 157.1 KB gz (+102.5 later) | 155.2 KB gz (+102.5 later) |
| Graph view load | 139.0 KB gz | — |

**Verified.**
- Grep: `git grep -i -E "force.?graph|fg\.json|graph"` outside `doc/` has only unrelated hits (`paragraph` in
  `documentation/api.md`, `graphical` in `documentation/overview.md`, the `graphemer` package in the webview lock file).
- CI: every `ci.yml` step passed locally: the three `npm ci` installs, the compile, the webview build and lint, the JS
  library build, the JS import and lifetime check, the Python build and wheel import, the protocol and PowerShell parity
  checks, `tools/repro/ci.mjs`, the `02` / `04` / `07` webview repros and the VSIX package.
- Test instance `epic8`, opened with `vscode.open` (the tool's `open` command always uses the text editor):
  - `small.fg.json` opens as a text tab (language `json`);
  - `people.grid.json` and `people.grid.csv` open in `interactiveScript.gridEditor`;
  - `people.grid.json`, `people.grid.csv`, `zero.grid.json` and `options.grid.csv` render rows, and a graph-shaped
    `*.grid.json` shows "Not tabular JSON";
  - the JS demo (`demo/index.ts`) and the Python demo ran through their log output, text block, output grid and three
    "Next" dialogs to the confirm dialog;
  - the PowerShell demo (`demo.ps1`, no dialogs) ran to exit code 0 with logs, progress items and three output grids.

**Left open.** Nothing from phase 7.

## Tasks

| ID | Title | Status |
|---|---|---|
| [US-028](../tasks/US-028-remove-graph-view/README.md) | Remove the graph view | done |
