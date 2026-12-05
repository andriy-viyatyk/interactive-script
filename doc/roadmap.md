# Roadmap: fixes, refactoring and the webview migration

**Date:** 2026-12-05 · **Status:** all phases done (EPIC-001..009, completed 2026-12-06); not yet released. The
user publishes one release; [release-notes-draft.md](release-notes-draft.md) lists the changes.

Built from the December 2026 review. Details, file:line references and repro steps live in the review reports; this
document orders the work.

| Report | Covers | IDs used here |
|---|---|---|
| [reviews/extension-and-libs.md](reviews/extension-and-libs.md) | extension host (`src/`), protocol (`shared/`), JS/Python/PowerShell libraries, packaging, CI | bugs **E1–E20**, refactorings **A–G** |
| [reviews/webview.md](reviews/webview.md) | React webview (`webview-ui/`) | bugs **B1–B22**, refactorings **R1–R10** |
| [reviews/webview-migration.md](reviews/webview-migration.md) | av-grid 2.14.1 swap, React → framework-free TypeScript, shared log-view option | migration steps **0–6** |

Repro scripts: `tools/repro/` (host and libraries) and `tools/repro-webview/` (webview). Every fix is checked against
its repro and, for UI behavior, in the isolated VS Code test instance (`tools/dev-instance/`).

## Goals

1. Stop the data loss and the broken Windows behavior that current users hit (phase 1, a patch release).
2. Make the host and the protocol robust by structure, not by patching each symptom (phases 2–4).
3. Replace the React webview and its early React grid with framework-free TypeScript on av-grid (phases 5–8):
   about 9k fewer lines, 15 fewer runtime dependencies, a grid editor that loads about 95 KB gzipped instead of 240 KB
   and edits 100k rows.
4. Let AI agents and vscode-persephone-boards boards drive the Script UI panel (phase 9, run after phase 4).

**Order:** 1 → 2 → 3 → 4 → 9 → 5 → 6 → 7 → 8.

**Releases:** none in between. All phases land on the `refactoring` branch, and the user publishes one release (extension,
npm and PyPI libraries) after the last phase. Phase 1's name "patch release" describes its scope only; no phase bumps
versions, tags or publishes.

## Phase 1 — Patch release (extension 1.0.10, libraries 1.0.8)

Small, local fixes in the current code. No migration work.

**Extension host and libraries**

| ID | Fix |
|---|---|
| E1 | Stop and dispose kill the whole process tree on Windows (`taskkill /T /F` or spawn without a shell); a Python script waiting on a dialog must end |
| E2 | PowerShell library writes each command on its own line (no `-NoNewline`); the host tolerates two commands on one line |
| E6, E15 | Refactoring **A**: a line reader for stdout/stderr (UTF-8 decoding across chunks, split on newlines, one `JSON.parse` per line, flush on `close`); removes the multi-line merge |
| E3 | UTF-8 both ways: `PYTHONIOENCODING=utf-8` / `PYTHONUTF8=1` for Python, `[Console]::OutputEncoding` / `InputEncoding` in the PowerShell library |
| E4, E18 | PyPI package: drop `dateutil` (or declare it), `requires-python >=3.9`, fix the license metadata |
| E11 | `PYTHONUNBUFFERED=1`, so `print()` output appears as it happens |

**Webview (migration step 0)**

| ID | Fix |
|---|---|
| B1 | CSV option changes re-parse the current document text, not the text from when the tab opened |
| B2 | A ragged CSV opens (relaxed column count) and a grid with zero columns never writes the file |
| B3 | CSV vs JSON comes from the file type (`viewType`), not from whether the content is empty |
| B4 | Columns are recomputed after an outside change |
| B5 | Row ids continue from the highest id after the file grows outside the grid |
| B6 | JSON that is not an array of objects is refused with a message instead of being rewritten |
| B7 | Numeric `0` is displayed (and found by search) |
| B8 | Interim fix for the slowdown with long logs: plain mutable collections for output items and grid rows (R5) |

**Packaging and release**

- `engines.vscode` → `^1.74` (activation events are inferred from 1.74 on), or list the `onView` / `onCustomEditor`
  events explicitly.
- `.vscodeignore`: `**/*.map`, `shared_internal/`.
- Workflows: extension tags (`ext-v*`) produce a CI VSIX artifact; `js-v*` and `py-v*` publish their respective
  libraries, so an extension release does not republish unchanged libraries. Pick OIDC trusted publishing for PyPI
  and drop the password token.
- README: the `ts-node` and PowerShell 7 prerequisites (until phase 2 removes them).

**Done when:** every listed repro passes, the demos in `demo/`, `python_demo/` and `powershell_demo/` run in the test
instance, and the three packages are published.

## Phase 2 — Extension host refactoring

| Refactoring | Fixes |
|---|---|
| **B** Process-launch module: no shell, `.cmd` resolution, project-local `ts-node` or Node's TypeScript support, `pwsh` → `powershell.exe` fallback, the Python environment variables, the script's own workspace folder as `cwd`, kill-tree on stop. Python path from the Python extension's environments API with the script URI | E9, E10, E14, E17 (and makes E1, E3, E11 structural) |
| **D** `BaseView` lifecycle: prototype methods instead of arrow fields, reset on every `resolveWebviewView`, `runFile` opens the view and awaits `whenReady`, one handler map shared by `BaseView.handleMessage` and `RunningProcess.handleCommand` | E7, E8, E19 |
| **E** Grid editor sync: version-aware updates instead of the single `skipDocumentChange` flag, validated full-document range, unique untitled documents, file name (not full path) as the tab title | E5, E13, E16, the `skipDocumentChange` race |
| Webview hardening: a Content Security Policy, `localResourceRoots` limited to `media/`, validate `script.start` | E20 |
| Do not embed the whole document in the webview HTML; send it after `view-ready` | large files (100k rows) |

## Phase 3 — Protocol and libraries

Refactoring **C**:

- The JS library works as a default import under Node's native TypeScript/ESM (`import ui from
  "interactive-script-js"` gets the `ui` object, not the CommonJS exports): today it sets only `exports.default`, so
  the phase 2 native-Node `.ts` runner cannot run `demo/index.ts` (found in EPIC-002, US-008).
- Decide whether a JS-library script should end after its last line: the library's stdin reader keeps Node alive, so
  scripts end only by `process.exit` or Stop today (found in EPIC-002).
- One protocol definition in `shared/`; each library sends a `hello` with its protocol version first, and the
  extension warns about an incompatible library.
- Close the parity gaps: PowerShell lacks `clear`, `output.append/clear`, `on.console*` and styled log text; Python's
  `show.text_block` returns the raw command instead of an updatable `TextBlock` and has no `ping`.
- `off.console.*` so `unsubscribe()` works, and a guard against logging inside the console callback (E12).
- A correctly spelled `completeWhenPromise` alias (keep `conpleteWhenPromise` for compatibility).
- Generate or table-drive the PowerShell methods (about 25 near-identical closures today).
- Replace `documentation/compatibility.md`'s manual table with the version handshake.

## Phase 4 — Tooling and CI

Refactorings **F** and **G**:

- `vsce` → `@vscode/vsce`; bundle the extension with esbuild (one `out/extension.js`, nothing from `node_modules`
  shipped).
- Drop `uuid` in favor of `crypto.randomUUID()` (extension, `shared/ViewMessage.ts`, the JS library).
- CI builds the VSIX on every push and uploads it as an artifact; `npm ci` everywhere.
- Repro tooling (found in EPIC-003): `tools/repro/e2e.js` exits 0 on `TIMEOUT` and passes no arguments to the script;
  make it fail on timeout. The test-instance driving that EPIC-003 used as scratch helpers (open and run a file through
  the extension host, answer dialogs including the contenteditable text input, read the panel text) belongs in
  `tools/dev-instance/` as commands. CI can run `node tools/protocol-check.mjs`.

## Phase 5 — Webview foundation (migration steps 1–2)

**Done in [EPIC-006](epics/EPIC-006.md) (2026-12-05).** av-grid 2.14.1, `theme.css` (`--p-*` tokens, B13 fixed),
`grid-data.ts` (R2/R9, used by the React grid editor and the three Script UI grids; B15, B16, B20 fixed), the dead
dependencies gone (R3/R4/R8), the vanilla kit `webview-ui/src/ui/` and the vanilla entry `main.ts`. The entry fell from
112.7 to 5.1 KB gzipped; the grid editor's load from 240.7 to 157.6 KB.

- Add `av-grid@2.14.1` (or later; see "av-grid asks" below).
- `theme.css`: the `--p-*` variables per `body.vscode-light / vscode-dark / vscode-high-contrast`, a visible focus
  outline from `--vscode-contrastActiveBorder` (R6, fixes B13).
- `grid-data.ts`: one framework-free content pipeline, `lastContent` → `parse(content, format, options)` →
  `{ columns, rows }`, used at open, on outside changes and on option changes (R2, structural fix for B1–B6, B19,
  B20); one column inference for all four grids (R9, fixes B15, B16).
- Remove dead code and dependencies that no caller needs: `moment`, `tinycolor2`, `csv-parse` / `csv-stringify`
  (av-grid ships CSV helpers), `uuid`, `react-dom/server` in the grid chunk (R3, R4, R8).
- A minimal vanilla kit (view base, `h`, icons, button, text field, checkbox, radio, combo, menu, popover) and a
  vanilla entry dispatcher that still lazy-loads the remaining React views.

## Phase 6 — Grid editor on av-grid, framework-free (migration step 3)

**Done in [EPIC-007](epics/EPIC-007.md) (2026-12-05).**
- **What landed.** The `*.grid.json` / `*.grid.csv` editor is framework-free on av-grid (`webview-ui/src/views/grid-editor/`).
  Row identity sits outside the user's data, so a `#intrnl-id` column round-trips. Each user action is one document
  save. Edit Columns runs on av-grid. The React grid-editor code is deleted.
- **Bugs fixed.** B9–B12, B17–B19 and B21 (for the grid editor).
- **Size.** The grid editor loads 87.0 KB gzipped instead of 157.6 KB, with no React chunk. The Script UI loads
  157.1 KB and fetches av-grid on its first grid copy or paste.
- **100k rows.** CSV opens in 405 ms instead of 849 ms. A JSON range delete takes 1000 ms instead of 2151 ms.
- **Found on the way.** A host CRLF echo (fixed), the clipboard event target in a VS Code webview, and av-grid's
  `Unknown column` check for empty columns (both worked around; see "av-grid asks").
- **Left for phase 8.** B14 (date dialogs) and B21 for the Script UI.

Found in EPIC-006: check that a lazily loaded view's own CSS file loads under the webview CSP before relying on per-view
CSS (the kit's CSS sits in the entry stylesheet today); keep the row id outside the row object if possible
(`#intrnl-id` collides with a user column of that name); wire `blankToUndefined` and `numericTextSortValue` from
`grid-data.ts` into av-grid's `validate` and `sortValue`.

**Done when:** edit / paste / undo / outside change work on the JSON and CSV fixtures, a 100k-row file stays
responsive, Dark+ / Light+ / High Contrast screenshots look right, and the grid editor loads no React chunk.

## Phase 7 — Remove the graph view

**Done in [EPIC-008](epics/EPIC-008.md) (2026-12-05).** The `*.fg.json` selector, the host's `graphInput`, the webview's
GraphView, ForceGraph, graph detection, graph colors and mock data, `d3` and `@types/d3` (38 installed packages), and the
graph fixture are gone. An `*.fg.json` opens in VS Code's text editor. A graph-shaped `*.grid.json` gets the grid
editor's "Not tabular JSON" error. VSIX 349.5 → 323.4 KB (32 → 29 files). Webview assets 294.9 → 269.4 KB gzipped
(15 → 12 files). The entry is 4.7 KB, the grid editor 86.6 KB, the Script UI 155.2 KB.

User decision (2026-12-05): the `*.fg.json` force graph view was experimental and never documented. Persephone has a
force-graph board for this (usable from vscode-persephone-boards), so Interactive Script drops it instead of porting it.

- Remove the graph custom editor: its `package.json` contributions (custom editor, activation, languages or file
  associations), the host view class and registration, the webview graph view, its hooks and models, and the graph-only
  dependencies (e.g. the force-graph library).
- Remove graph-only fixtures, demos and repro checks; keep shared code that the grid editor or the Script UI still use.
- Remove graph mentions from `documentation/`, READMEs and the review reports' open items (mark them dropped, do not
  delete the report history).
- A user who opens an `*.fg.json` file afterwards gets VS Code's normal text editor; no migration is needed.
- Done when: no graph code, dependency or contribution is left (`grep -ri "force.?graph|fg\.json|graph"` shows only
  unrelated hits), the VSIX and bundle sizes drop, all `ci.yml` steps pass, and the grid editor and the three demos
  still work in the test instance.

## Phase 8 — Script UI output view, framework-free (migration steps 5–6)

**Done in [EPIC-009](epics/EPIC-009.md) (2026-12-06).**
- **What landed.** The Script UI (bottom panel and separate panels) is framework-free: `webview-ui/src/views/output/`
  (`OutputModel`, a list on av-grid's `MeasuredRowGrid`, an entry factory, entry views with their own error
  fallback). Grid input and select record run on av-grid. React, Emotion, zustand, immer, react-dnd, react-datepicker
  and the other React-only dependencies and files are deleted; the webview has one runtime dependency, `av-grid`.
- **Behavior.** Unknown commands are ignored; the date dialogs use the native date field (open decision 2); text inputs
  keep the native context menu (B21); select record has column filters and keeps `!Select` (B22); date-only presets
  show the right day west of UTC (B14).
- **Size.** Script UI start-up 155.2 KB + 102.5 KB later → 96.2 KB gzipped; all webview assets 269.4 → 105.1 KB; VSIX
  323.4 → 157.7 KB.
- **Long logs.** A 10,000-line loop renders in 2.0–2.9 s instead of 7.0–7.8 s, with frame gaps under 50 ms.
- **Not done here:** the shared log-view package (still "Later").


- `tools/dev-instance` `answer` finds every new dialog, including the date dialogs (it misses the React `input.date`
  buttons today; found in EPIC-006).
- The output view ignores commands it does not know instead of storing an empty item (found in EPIC-003: an old
  webview receives a newer library's `hello` and `off.console.*` this way).

- `OutputModel`, a measured-row list, an entry factory and the entry views (logs, inline and dialog inputs, progress,
  text blocks, grid output, grid input, select record), each with its own error fallback.
- Apply the grid editor's clipboard handling to the vanilla Script UI grids: VS Code webview clipboard events may target
  the document selection or `body`, not av-grid's nonselectable cells. Re-check typing and paste in grid input (the
  existing React grid had a CDP-input limitation) and keep av-grid lazy so it does not load with the initial Script UI
  chunk.
- Same structure as Persephone's LogView editor (`persephone/src/renderer/editors/log-view/`), so a later extraction
  into a shared package is mechanical.
- Delete React, Emotion and the other React-only dependencies, `controls/AVGrid/`, `controls/RenderGrid/`,
  `common/classes/`, `dialogs/`.

**Done when:** every demo script runs, a 10k-line log loop stays responsive, and focus / Tab order / Enter-to-submit
work in every dialog.

If phase 8 slips, the three output-panel grids can move to `av-grid/react` inside the React view so that
`controls/AVGrid/` can be deleted early (migration step 5a).

## Phase 9 — Agent and board access (runs after phase 4)

**Done in [EPIC-005](epics/EPIC-005.md) (2026-12-05).** `interactiveScript.call` with the `panel`, `scripts`, `grid`
and `guides` nodes; user page `documentation/agent-access.md`. Cross-repo follow-ups for vscode-persephone-boards (not
made from here):

- mount the Script UI tree as a node of the `persephone-vscode` tree (for example `scriptUi.*` forwarding to
  `interactiveScript.call`), so agents find it from the overview instead of through `commands.execute`;
- add `interactiveScript.agentAccess` to the board call filter's protected settings (today `persephoneBoards.*` and
  `security.workspace.trust.*`), so a board with `appScripting` cannot turn agent access back on.

Let an AI agent, or a board in [vscode-persephone-boards](https://github.com/andriy-viyatyk/vscode-persephone-boards),
drive the Script UI panel. Depends on phases 2–3 (host lifecycle, one protocol definition); independent of the webview
phases, so it runs right after phase 4. Phase 8 must keep it working: the protocol is the contract, not the React code.

- **`interactiveScript.call` command** with an [ai-vision](https://github.com/andriy-viyatyk/ai-vision) tree behind it:
  the same single `call(path, args)` shape and `$help` as Persephone's `persephone` and vscode-persephone-boards'
  `persephone-vscode` MCP servers. First nodes:
  - `panel`: show / focus, `push(entries)` in the scripts' command format (`log.*`, `output.*`, `input.*`; a dialog
    resolves with the user's answer), `clear()`, `read()` (entries as text or JSON), state (running script, open
    dialog);
  - `scripts`: `run(file, { separate })`, `stop()`, the running scripts;
  - `grid`: open a JSON / CSV file in the grid editor, show data in a grid window;
  - a short agent guide.
- **Other useful commands** found while building it (for example push and clear without a tree) are added only when an
  agent or board flow needs them.
- **From vscode-persephone-boards:** reachable at once through its `commands` node
  (`commands.execute("interactiveScript.call", …)`). A dedicated mount (the Script UI tree as a node of the
  `persephone-vscode` tree) is a change in that repository: record it there, do not make it from here.
- **Boards:** a board can use the Script UI panel as its log and dialog surface through the same command, if the board
  bridge lets boards run that command; check vscode-persephone-boards' board permissions and record what it needs.
- **Safety:** `scripts.run` executes code, so it accepts only files inside the workspace and refuses in Restricted Mode;
  dialogs still need the user's click. Any extension can run a VS Code command, so decide whether a setting turns
  agent access off (open decision 5).
- **Test setup:** the test instance loads both extensions (`--extensionDevelopmentPath` twice) and drives the panel
  through the `persephone-vscode` MCP or `tools/dev-instance` `eval`.

**Done when:** in the test instance, an agent pushes log lines, asks a confirm and gets the answer, opens a grid, and
runs and stops a demo script, all through `interactiveScript.call`.

## av-grid asks (in the av-grid repository)

None is a blocker; this repository works around each one. Rechecked against av-grid 2.14.1 (`C:/projects/av-grid/src`)
in EPIC-006 (US-022). The content-side workarounds are pure helpers in
[`webview-ui/src/grid-data.ts`](../webview-ui/src/grid-data.ts); phase 6 wires them into the grid.

| Ask | Evidence at 2.14.1 | Workaround here |
|---|---|---|
| A batch "data changed" callback (`onRowsChange(rows)` or `onEditBatch`) after a paste, a range delete or a structural change | `src/options.ts` has `onEdit` per committed cell and `onAddRows` / `onDeleteRows` per operation, nothing per user action | grid editor coalesces saves in a microtask (phase 6); the Script UI grid input reads `getRows()` in a microtask after each change (phase 8) |
| A grid-level read-only selection (`selectionReadonly`) | `selectColumn`, `selected`, `onSelectionChange` only (`src/options.ts`) | after the answer the Script UI hides the checkbox column (`selectColumn: false`) and restores the stored keys in `onSelectionChange` (phase 8) |
| Clearing a number cell gives `undefined`, not `0` | `defaultValidate` uses `Number(val)` (`src/gridUtils.ts`) | grid editor column `validate` uses `blankToUndefined` (phase 6) |
| Numeric-aware sort for numbers stored as text (`localeCompare(…, { numeric: true })`) | the string comparator uses plain `localeCompare` (`src/gridUtils.ts`); `Column.sortValue` exists | grid editor `sortValue` uses `numericTextSortValue` on columns marked `numericText` (phase 6) |
| Clipboard events in a VS Code webview reach the grid host when its cells are not selectable | workbench clipboard shortcuts call `document.execCommand`; Chromium dispatches the clipboard event at the selection owner or `body`, not av-grid's cells | grid editor handles Ctrl/Meta+C/X/V and Shift+Insert on its host using `getSelectionText`, `cut` and `paste` (phase 6); the Script UI grids use the same helper, `webview-ui/src/grid-clipboard.ts` (phase 8) |
| A column with no data in sampled rows can be displayed without `Unknown column` validation | `C:/projects/av-grid/src/validate.ts:425-439` rejects an unknown key unless the column is computed | grid editor supplies a plain `formatValue` for columns with no row value (phase 6) |
| `VirtualList.setSearch(text)` should call `onSearch` when the list was built with it (today only the list's own search box does, so a list filtered by its caller does not narrow) | `src/view/VirtualList.ts` `setSearch` → `applyFilter` only | the kit's ComboSelect filters its own items on `input` (US-024) |
| `csvToRecords`: an option to report malformed quotes instead of accepting them | the parser accepts an unclosed quote and a quote inside an unquoted field (`src/core/csv.ts`) | a strict-quote check before parsing in `grid-data.ts` (US-022) |
| `MeasuredRowGrid` reports committed row-height changes (an `onHeightsChange` or similar), so a host that follows new output can stay at the bottom | heights commit after a debounce (`MEASURED_ROW_DEBOUNCE_MS`) with no callback (`src/measured/MeasuredRowHeights.ts`) | the Script UI list keeps scrolling to the end for 1 s after each append (`OutputListView.keepFollowing`, phase 8) |

## Later

- **Shared log-view package** with Persephone (migration plan §5): align the entry-type protocol first; extract a
  package only after phase 8, when both sides have the same structure.
- Persist CSV options per file (webview state).

## Open decisions

1. **Enter after a cell edit:** av-grid moves down. Accept it and update `documentation/grid.md`, or ask av-grid for an
   option.
2. **Date input:** decided in EPIC-009: the native `<input type="date">` with Chromium's picker (it works inside VS Code
   webviews); no calendar to maintain.
3. **Python `dateutil`:** drop it (recommended; the standard library is enough from 3.9 with a `Z` fix for
   `fromisoformat` before 3.11) or declare it.
4. **Minimum VS Code:** `^1.74` (recommended) or keep `^1.70` with explicit activation events.
5. **Agent access switch (phase 9):** decided in EPIC-005: the setting `interactiveScript.agentAccess`, default on,
   application scope.
