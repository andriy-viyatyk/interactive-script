# EPIC-007: Grid editor on av-grid, framework-free (roadmap phase 6)

**Status:** completed 2026-12-05 · **Started:** 2026-12-05 · **Roadmap:** [Phase 6 — Grid editor on av-grid, framework-free](../roadmap.md#phase-6--grid-editor-on-av-grid-framework-free-migration-step-3)

## Goal

Replace the React grid editor for `*.grid.json` / `*.grid.csv` (`components/GridView/*` on the old React
`controls/AVGrid`) with a framework-free view on av-grid 2.14.1, built on the phase 5 foundation (`grid-data.ts`,
`theme.css`, the vanilla kit in `webview-ui/src/ui/`, the vanilla entry `main.ts`). The grid editor then loads no React
chunk. The Script UI's three grids (output grid, grid input, select record) stay React on the old `controls/AVGrid`
until phase 8; the graph view (React) is left as it is and removed in phase 7.

**Done when** (roadmap phase 6, migration §4.6 step 3): edit / paste / undo / outside change work on the JSON and CSV
fixtures; a 100k-row file stays responsive; Dark+ / Light+ / High Contrast look right; the grid editor loads no React
chunk; the B1–B8 grid repros, the CI steps and the Script UI (JS, Python, PowerShell demos) still work. The graph view is out of
scope (see Decisions).

## Scope

| Roadmap item | Source | Task |
|---|---|---|
| Vanilla grid editor (G1): av-grid host, toolbar, search, row count, filter bar, CSV options, copy-as and save-as menus, one save per user action | migration §3.2, §4.6 step 3 | US-025 |
| Row id outside the row object (no `#intrnl-id` collision with a user column) | EPIC-006 "found" | US-025 |
| Wire `blankToUndefined` (B10) and `numericTextSortValue` (B18) into av-grid `validate` / `sortValue` | EPIC-006, migration §2.2 | US-025 |
| B9 nested values shown as JSON and read-only; B12 one save per range delete; B17 empty-cell copy; B19 filters and sort reset when the column keys change | webview.md | US-025 |
| B21 for the grid editor: the native context menu stays on text inputs; the grid has av-grid's menu | webview.md B21 | US-025 |
| A lazily loaded view's own CSS file under the webview CSP | EPIC-006 "found" | US-025 |
| Edit Columns popover (G2) on av-grid: show/hide, rename key, caption, type, add/delete columns | migration §1 G2, §2.2 | US-026 |
| B11 type change to `number` keeps decimals and drops garbage | webview.md B11 | US-026 |
| Delete the old React grid-editor code that nothing else needs; port the repros that import it | migration §3.5 | US-027 |
| User and developer docs (`documentation/grid.md`, `agents-common.md`, roadmap) | — | US-027 |

Not phase 6 (stay open): B14 (date dialogs, phase 8), B21 for the Script UI panel (phase 8), B22 (select-record docs,
phase 8), the Script UI grids G3–G5 and `controls/AVGrid/`, `controls/RenderGrid/` (phase 8), persisting CSV options
per file (roadmap "Later"), changes to av-grid itself (recorded as "av-grid asks").

## Task breakdown

Order US-025 → US-026 → US-027, implemented one at a time.

1. **US-025 — Vanilla grid editor on av-grid.** A framework-free model (content pipeline from `grid-data.ts`, row ids
   in a `WeakMap`, microtask-coalesced saves, outside changes, CSV options) and view (toolbar, search, count, filter
   bar, CSV options popover, copy/save menus) under `webview-ui/src/views/grid-editor/`; `main.ts` dispatches `grid` /
   `json` to it. The CI repro `04-grid-model.ts` moves to the new model. The old React editor stays in the tree, unused,
   until US-027.
2. **US-026 — Edit Columns on av-grid.** The JSON-only Edit Columns popover as an av-grid inside a kit popover;
   B11 conversion through one number parser.
3. **US-027 — Remove the React grid editor; docs.** Delete what only the old editor used (`components/GridView/*`,
   `formatedRecords.ts`, `parseUtils.ts`, the old filter bar if unused…), port `03-state-perf.ts`, update
   `documentation/grid.md` and the developer notes, record the bundle and 100k-row numbers.

## Decisions

- **Enter after a cell edit moves down (roadmap open decision 1).** Accepted: av-grid commits and moves down, which
  is what Excel, Sheets and Numbers do and what users of a spreadsheet-like editor expect; the old stay-in-place
  behavior was undocumented beyond one table row. No av-grid option is asked for. `documentation/grid.md` is updated
  (also: ↓ / Tab off the last row adds a row, click on a focused cell puts the caret where clicked, Ctrl+Insert works
  on a sorted grid).
- **Undo stays VS Code's document undo.** The grid writes the document through the host; Ctrl+Z / Ctrl+Y outside a
  text input go to VS Code, which undoes the `TextDocument`, and the grid re-parses the changed text as an outside
  change. No grid-level undo stack (av-grid has none, and two stacks would disagree).
- **Row identity outside the row.** The editor keys rows with a `WeakMap<object, string>` (av-grid `getRowKey`), so
  rows are the user's objects with nothing added; a user column named `#intrnl-id` is shown and saved like any other.
  The Script UI grids keep `idColumnKey` until phase 8.
- **One save per user action.** `onEdit` / `onAddRows` / `onDeleteRows` and the toolbar actions mark the model dirty
  and schedule one `queueMicrotask(save)`; a paste of N cells or a range delete sends one `gridEditor.changed` (B12).
  av-grid fires `onAddRows` before the insert, so the save reads `grid.getRows()` in the microtask.
- **The grid's own context menu; inputs keep the browser's.** The vanilla editor installs no document-wide
  `contextmenu` handler (B21 for this view). av-grid's built-in menu (copy, copy with headers / JSON / HTML, paste,
  insert / delete rows) replaces the old React menu.
- **Script UI grids untouched.** `controls/AVGrid/` and the React `useGridData` path stay for phase 8; phase 6 deletes
  only what the grid editor alone used.
- **Lazy view CSS works under the CSP (US-025).** Vite links `GridEditorView-*.css` next to the entry stylesheet when
  the view loads; `style-src ${cspSource}` allows it. Views keep their own CSS files.
- **`grid-columns.ts` and an on-demand av-grid in the Script UI (US-025).** av-grid is one ES module, so any static
  import of it from the Script UI path pulls the whole grid into the Script UI's chunk now that the grid editor uses
  all of it. The column model and script-grid helpers live in `grid-columns.ts` (no av-grid import); `grid-data.ts`
  keeps the content pipeline and re-exports them. The old React grid loads `rowsToCsvText` and `csvToRecords` with
  `import()` on copy and paste until phase 8 deletes it.
- **The grid editor owns its clipboard keys (US-025).** In a VS Code webview, Ctrl+C / X / V arrive as `execCommand`
  from the workbench, and the clipboard event targets the document selection or `<body>`, never av-grid's
  `user-select: none` cells. The view handles these keys on the grid host with av-grid's public
  `getSelectionText` / `cut` / `paste`. This is recorded as an av-grid ask. Phase 8's vanilla Script UI grids need the
  same handling.
- **CRLF echo fixed in the host (US-025).** `GridView.documentChanged` ignores a change that differs from the grid's own
  write only in line ends. Before, every edit on a CRLF file came back as an "outside change" and the grid re-parsed
  and lost its focus.
- **Columns without data are marked computed (US-026).** av-grid throws `Unknown column` for a column whose key no
  row holds unless it has `render` / `formatValue`. The grid editor gives such columns (new in Edit Columns, CSV header
  past the data, supplied metadata) a plain `formatValue`. Recorded as an av-grid ask.
- **Edit Columns dismissal (US-026).** A clean draft closes on Escape or an outside click; a dirty draft stays open
  until Apply or Cancel; an outside document change closes it unapplied. The structured columns' Type cannot change.
- **Graph view out of scope (user decision, 2026-12-05).** The `*.fg.json` force graph will be removed from Interactive
  Script in the next phase. Persephone has a force-graph board for it. EPIC-007 neither verifies nor deletes graph-only
  code; shared code that only the graph would miss may go.
- **Delegation.** Plans by Codex on the policy model (session A), implementation by Codex on Luna in a fresh session
  (session B), no commits, no unit tests. Builds, CI steps, repros and test-instance checks are run by Claude
  (`DEV_INSTANCE=epic7`, CDP 9433, inspector 9434).

## Feature parity checklist (old React grid → vanilla av-grid editor)

Walked in the test instance with real mouse and keyboard input on copies of the fixtures; `[x]` once verified.

| Feature | Old behavior | New | Verified |
|---|---|---|---|
| Sorting | header click asc → desc → none | av-grid header sort; numeric text sorts as numbers (B18) | [x] US-025 |
| Filtering | filter bar under the toolbar, options funnel | av-grid funnel + filter bar; reset when keys change (B19) | [x] US-025 |
| Column resize / reorder | drag (react-dnd) | av-grid built-in | [x] resize (US-025); reorder is native HTML5 drag, not automatable over CDP |
| Editing text / number / boolean | Enter, F2, typing; boolean toggle | av-grid editors; Enter moves down (decision above); blank number → no value (B10) | [x] US-025 |
| Nested values | `[object Object]`, editable (B9) | JSON text, read-only | [x] US-025 |
| Copy / paste incl. Excel | TSV copy, tiling paste, expand rows | av-grid clipboard; empty cell copies "" (B17) | [x] US-025 |
| Add / delete rows | button, Ctrl+Insert, Ctrl+Delete, menu | av-grid + one save per action (B12) | [x] US-025 |
| Undo / redo | VS Code document undo | same | [x] US-025 |
| CSV options | header toggle, delimiter , ; \t other | kit popover; re-parses the current text | [x] US-025 |
| Search | toolbar field, highlight, Ctrl+F | same, av-grid highlight | [x] US-025 |
| Row count | `[x of y rows]` | from `onVisibleRowsChange` | [x] US-025 |
| Copy as JSON / CSV / formatted | visible rows | same | [x] US-025 |
| Save as JSON / CSV | host save dialog | same | [x] US-025 |
| Edit Columns (JSON) | popover grid | kit popover + av-grid (US-026); B11 | [x] US-026 |
| Context menu | React popup (copy, paste, rows) | av-grid menu; native menu on inputs (B21) | [x] US-025 |
| Keyboard navigation | `documentation/grid.md` table | av-grid keyboard reference | [x] US-025 |
| Focus | kept when VS Code refocuses the webview | `handleVSCodeDoubleFocus` still works | [x] US-025 |
| Two editors on one file | each sees the other's edits | same | [x] US-025 |
| Outside edits | re-parse, columns recomputed (B4, B5) | same | [x] US-025 |
| Malformed / non-tabular / empty files | error, read-only (B2, B3, B6) | same | [x] US-025 |
| Big files (100k rows) | slow | open and edit/paste latency recorded below | [x] US-025 |
| Themes | Dark+, Light+, HC | `--p-*` tokens | [x] US-025 |

## Results

**100k rows** (`tools/repro-webview/08-grid-timing.mjs`, isolated test instance, synthetic 100k × 7 files generated
into `tools/repro-webview/out/epic7-ws/`: JSON 19.1 MB, CSV 4.8 MB). *open* = open command → first cell on screen;
*edit* = Enter that commits a typed cell → document change in the extension host; *delete* = Delete on a 3 × 6 range →
last document change; *paste* = Ctrl+V of 1000 × 2 cells → last document change. Count of document changes per action
in brackets.

| File | Editor | open | edit | delete | paste |
|---|---|---|---|---|---|
| JSON 100k | React (before, `ae7dff0`) | 1040 ms | 969 ms (1) | 2151 ms (1) | 1080 ms (1) |
| CSV 100k | React (before, `ae7dff0`) | 849 ms | 248 ms (1) | 247 ms (1) | 398 ms (1) |
| JSON 100k | vanilla (US-025) | 971 ms | 1053 ms (1) | 1007 ms (1) | 947 ms (1) |
| CSV 100k | vanilla (US-025) | 371 ms | 195 ms (1) | 180 ms (1) | 197 ms (1) |
| JSON 100k | vanilla (end, after US-027) | 1111 ms | 1035 ms (1) | 1000 ms (1) | 989 ms (1) |
| CSV 100k | vanilla (end, after US-027) | 405 ms | 195 ms (1) | 179 ms (1) | 227 ms (1) |

JSON edit latency is dominated by the host replacing a 19 MB document; in both editors, the webview itself blocks
for about 60 ms per JSON edit (one serialize, measured with long-task entries), and a search over 100k rows makes no long
task.

**Bundle** (gzip -9, `06-bundle-sizes.mjs`), before (`ae7dff0`): entry 5.1 KB; grid editor 157.6 KB (React); graph
140.9 KB; Script UI 161.4 KB (+33.9 KB date picker); all assets 225.8 KB in 13 files. After US-025: grid editor
84.2 KB (vanilla, no React chunk); graph 140.8 KB; Script UI 158.9 KB (+102.5 KB later: the date picker, and av-grid
on the first copy or paste in a Script UI grid); all assets 293.9 KB in 15 files. End of epic (after US-026 and
US-027): entry 5.1 KB; grid editor 87.0 KB (vanilla); Script UI 157.1 KB (+102.5 KB later); all assets 294.9 KB in
15 files.

Files deleted (US-027): `components/GridView/*` (6 files), `common/utils/formatedRecords.ts`,
`common/utils/parseUtils.ts`, `controls/AVGrid/filters/FilterBar.tsx`, `controls/Chip.tsx`, and three unused icons.
No dependency could go yet: the Script UI grids still use React, react-dnd and the old grid until phase 8.

## Found, not in scope

- **Script UI grid input under CDP input.** In `ui_dialog_grid_input.py`, typing and Ctrl+V into the React grid input did
  not change a cell when driven by CDP input. The committed baseline (`ae7dff0`) behaves the same, so this is not a
  regression. Phase 8 replaces that grid; re-check typing and paste there.
- **JS demo components under Node's native TypeScript.** `demo/components/*.ts` fail with `ERR_MODULE_NOT_FOUND` for
  `./utils`. This is the existing backlog item; the Python and PowerShell component demos were used instead.

## Tasks

| ID | Title | Status |
|---|---|---|
| [US-025](../tasks/US-025-vanilla-grid-editor/README.md) | Vanilla grid editor on av-grid | done |
| [US-026](../tasks/US-026-edit-columns/README.md) | Edit Columns on av-grid | done |
| [US-027](../tasks/US-027-remove-react-grid-editor/README.md) | Remove the React grid editor; docs | done |
