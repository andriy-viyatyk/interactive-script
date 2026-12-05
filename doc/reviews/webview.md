# Webview review (`webview-ui/`)

Scope: the React webview only (`webview-ui/src`, ~15.4k lines), reading `shared/` for message types and
`src/web-view/GridView.ts` only to understand what the webview receives. Line numbers are against the tree at
commit `1131661`.

**How things were checked**

- **verified (VS Code)**: reproduced in an isolated VS Code Extension Development Host (dev instance "b",
  `media/` as built), driven over CDP. Screenshots are in `tools/repro-webview/out/`, fixtures in
  `tools/repro-webview/fixtures/`, and the driver is `tools/repro-webview/cdp-tool.mjs`.
- **verified (node)**: reproduced by a script that bundles the *real* source files with the webview's own esbuild
  (`node tools/repro-webview/run.mjs <script>`). Scripts: `01-display-and-parse.ts`, `02-csv.ts`,
  `03-state-perf.ts`, `04-grid-model.ts`, `05-dep-sizes.mjs`.
- **static**: read from the code; the scenario follows directly from the cited lines.

Severity: **Critical** = silent data loss in the user's file; **High** = wrong data shown or edits applied to the
wrong place, or the UI freezes; **Medium** = wrong behavior with a workaround; **Low** = cosmetic or edge case.

Totals: **4 Critical, 4 High, 8 Medium, 6 Low** (22).

---

## Bugs

### Critical

#### B1. Changing a CSV option discards every edit made since the editor opened, and the next edit saves that loss
- **Where**: `components/GridView/GridViewModel.ts:86-99` (`toggleWithColumns`, `setDelimiter` call `updateGridData`),
  `GridViewModel.ts:106-116`, `components/useGridData.ts:173-189` (`getWorkingData` reads
  `window.appInput.gridInput.csvData`, the content from when the panel was created).
- **What happens**: "First row is header" or a delimiter change re-parses the *original* file text, not the current
  document. The grid drops back to the opening state while the document stays dirty with the edits. The next cell
  edit serializes the grid's rows and replaces the whole document, so the earlier edits are gone. External edits
  made in a text editor since opening are lost the same way.
- **Repro** (verified, VS Code): open `fixtures/options.grid.csv` (`name,qty / Ann,1 / Bob,2`), set Ann's qty to
  `99` (tab becomes dirty), open **csv** → tick **First row is header**: Ann shows `1` again (`out/csv3.png`).
  Edit Bob's qty to `7`, save: the file is `Ann,1 / Bob,7`. The `99` is lost.
- **Fix**: keep the current document text in the model (update it in `onDataChanged` and
  `updateGridDataFromContent`) and re-parse *that* in `updateGridData`. See refactoring R5.

#### B2. A CSV with one short row opens as an empty grid, and "+ add row" empties the file
- **Where**: `common/utils/csvUtils.ts:17-29` (csv-parse with its default strict record length; the error is caught
  and `[]` returned); `GridViewModel.ts:198-201` + `controls/AVGrid/avGridUtils.ts:210` (with no columns,
  `rowsToCsvText` returns `undefined`, so the content becomes `""`).
- **What happens**: csv-parse throws `Invalid Record Length` for any line with a different field count (common: a
  missing trailing field). The grid shows `[0 rows]`, with no message (only `console.error`). The "+ add row" button
  is still shown; clicking it sends `""` to the host, which replaces the document.
- **Repro** (verified, VS Code): open `fixtures/ragged.grid.csv` (`name,age,city / Ann,30,Kyiv / Bob,25`): empty
  grid (`out/ragged1.png`). Click **+ add row**, save: the file is 0 bytes. `02-csv.ts` shows both parse modes
  return `[]`.
- **Fix**: parse with `relax_column_count: true` (av-grid's own `csvToRecords` is lenient this way already); if
  parsing still fails, show the error and make the grid read-only. Never send content built from zero columns.

#### B3. An empty `.grid.csv` is edited as JSON and gets JSON written into it
- **Where**: `components/useGridData.ts:178`: `const isCsv = !jsonData && Boolean(csvData);`. An empty file gives
  `csvData === ""`, so `isCsv` is false.
- **What happens**: the host knows the file is CSV (`src/web-view/GridView.ts:22-23` sends `viewType: "grid"`), but
  the webview works it out from the content. With an empty file the grid runs in JSON mode: the Edit Columns button
  appears and the CSV button does not. Any edit writes `[\n    {}\n]`.
- **Repro** (verified, VS Code): create an empty `fixtures/empty.grid.csv`, open it, click **+ add row**, save: the
  file contains `[ {} ]`.
- **Fix**: `isCsv = window.appInput.viewType === "grid"`, or have the host send an explicit `format` field.

#### B4. An outside change to the columns is not picked up, and the next grid edit removes it from the CSV
- **Where**: `GridViewModel.ts:118-137` (`updateGridDataFromContent` replaces `rows` but never `columns`);
  `GridViewModel.ts:198-201` (CSV output is built from `state.columns`); `avGridUtils.ts:212-216` (records keyed by
  column *name*).
- **What happens**: a column added or renamed in a text editor (or by a script rewriting the file, or by Undo after
  an Edit Columns change) has data in `rows` but no column, so the grid does not show it. On the next grid edit
  the CSV is written from the old column list, and that column's data is removed from the file. JSON output keeps
  it (JSON is written from the rows), but the grid still does not show it until reopened. Related: a header row
  with a repeated name (`x,x`) parses to one key, so with **First row is header** one of the two columns is dropped
  as soon as anything is saved.
- **Repro** (verified, node `02-csv.ts`): columns from `a,b`, content updated to `a,b,c / 1,2,X / 3,4,Y`, one edit →
  written content `a,b\n1-edited,2\n3,4\n`. Column `c` is gone. Duplicate header: `csvToRecords("x,x\n1,2", true)` →
  `[{"x":"2"}]`.
- **Fix**: recompute columns on every content update (keep the user's widths and order by key). For CSV without a
  header, use the widest row. For a header with repeated names, add a suffix (`x`, `x_2`) or turn off header mode
  and say why.

### High

#### B5. Row ids repeat after the file grows outside the grid, so edits land in the wrong row
- **Where**: `GridViewModel.ts:130` (re-numbers rows `0..n-1` on every outside update) and `GridViewModel.ts:49,109,180`
  (`maxRowId` is only set by `updateGridData` at open, and new rows take `maxRowId++`).
- **What happens**: open a short file, let a script or a text edit make it longer, then add a row in the grid. The
  new row gets an id that an existing row already has. `editRow` (`GridViewModel.ts:169-176`) finds the *first*
  row with that key, so typing into the new row overwrites an old row, and the grid's focus, selection and React
  keys are confused as well.
- **Repro** (verified, node `04-grid-model.ts`): file `[]` → content updated to 3 rows → `onAddRows(1)` → ids
  `['0','1','2','0']`. Editing the new row changed row `a`: `["typed into the NEW row","b","c",null]`.
- **Fix**: in `updateGridDataFromContent`, set `this.maxRowId = rows.length` (or keep one counter that only
  increases).

#### B6. A JSON file that is not an array of objects is rewritten into a different shape or emptied
- **Where**: `components/useGridData.ts:112-126` (an object root is wrapped as `[obj]`; for primitives
  `Object.keys(5)` is `[]` and `{...5}` is `{}`); `GridViewModel.ts:121-130` (`JSON.parse` of new content goes
  straight into `createIdColumn`, which calls `.map`).
- **What happens**: the toolbar button offers the grid for *any* JSON file (README "A button in the top right
  corner… visible when a JSON… file is active"). For `package.json` (an object) one edit saves it as `[ { … } ]`.
  For `[1,2,3]` the grid has no columns, and "+ add row" saves `[{},{},{},{}]`, so the numbers are lost. If the text
  editor next to the grid sends an object, or invalid JSON while the user is typing, the message handler throws
  (`data.map is not a function`) or shows an empty grid. The next grid edit then saves that empty grid over the
  user's text.
- **Repro** (verified, node `04-grid-model.ts`): object root → content sent `[{"name":"pkg","version":"1.0.1"}]`;
  `[1,2,3]` → `[{},{},{},{}]`; `updateGridDataFromContent('{"a":1}')` throws.
- **Fix**: accept only an array of plain objects (plus the existing packed-array case). For anything else, show
  "not tabular JSON" and keep the grid read-only. Keep the last good rows while the text does not parse, and do not
  send content until the text parses again.

#### B7. Numeric `0` is shown as an empty cell, and searching for it finds nothing
- **Where**: `controls/AVGrid/avGridUtils.ts:47-55`: `if (value || typeof value === "boolean") return value.toString();`
  is false for `0`, so it falls through to `return ""`. Used by `DataCell.tsx:87` (every data cell) and
  `avGridUtils.ts:145-148` (search).
- **What happens**: in the grid editor, `ui.show.gridFromJsonArray`, select-record and grid-input, every `0` is
  blank (and still right-aligned). Typing `0` in the search box does not match those cells.
- **Repro** (verified, VS Code): `fixtures/zero.grid.json`: `qty 0` and `price 0` are empty (`out/zero.png`). Node
  `01-display-and-parse.ts`: `formatDispayValue(0)` → `""`.
- **Fix**: `if (typeof value === "number") return String(value);` before the truthiness test. (av-grid renders this
  correctly; see the migration plan.)

#### B8. State updates get slower as the log or the file grows: a long-running script freezes the Script UI
- **Where**: `common/classes/state.ts:73-79` (every `update` is an immer `produce` with auto-freeze);
  `components/OutputView/OutputView.tsx:86-96` (each incoming message runs `findIndex` over *all* items inside the
  draft, which creates a proxy per item, then `push`); `GridViewModel.ts:169-176` (`editRow` runs `find` inside the
  draft, once per pasted cell).
- **What happens**: the cost of one log message grows with the number of messages already shown, so a script
  that logs in a loop slows the panel down as it runs. Pasting into a large grid costs O(rows) per cell.
- **Repro** (verified, node `03-state-perf.ts`, just the state updates and no rendering): 2,000 messages 1.3 s,
  5,000 → 8.4 s, 10,000 → **38 s**. Pasting a 10×20 block near the end of a 50,000-row file: **7.6 s**.
- **Fix**: keep a `Map<commandId, index>` and an array that is not frozen for the output list; for grid edits,
  look rows up in a `Map` and change them in place, then replace the array reference. In a vanilla conversion this
  goes away (see the migration plan).

### Medium

#### B9. Nested objects and arrays show as `[object Object]` / `1,2`, and editing one replaces it with a string
- **Where**: `avGridUtils.ts:47-55` (`value.toString()`), `useGridData.ts:54-56` (objects counted as strings, so the
  column is `string` and editable).
- **What happens**: JSON with nested values (very common) is unreadable in the grid. Opening the editor on such a
  cell shows `[object Object]`, and committing it writes that text into the file.
- **Repro** (verified, VS Code): `zero.grid.json` row 3, `meta` column (`out/zero.png`).
- **Fix**: display `JSON.stringify(value)` and make object or array cells read-only (or parse JSON on commit).

#### B10. Clearing a number cell writes `0`; `Delete` writes `null` in number columns and `false` in boolean ones
- **Where**: `avGridUtils.ts:229-241` (`Number("")` is `0`; `Number(undefined)` is `NaN`, which becomes `null`;
  `Boolean(undefined)` is `false`), called from `EditingModel.ts:54` and from `deleteRange` (`EditingModel.ts:58-70`).
- **What happens**: select a number cell, press Enter, delete the text, press Enter: the file gets `0`. `Delete`
  on a range removes string properties (`undefined` is dropped by `JSON.stringify`) but writes `null` or `false`
  for the others. `documentation/grid.md` says invalid input removes the property.
- **Repro** (verified, node `01-display-and-parse.ts`): `''` → `0`, `'  '` → `0`, `undefined` → `null`,
  boolean `undefined` → `false`.
- **Fix**: treat `""`, whitespace, `undefined` and `null` as "no value" (`undefined`) before converting to the column
  type. av-grid's `defaultValidate` has the same `Number("")` behavior (`av-grid/src/gridUtils.ts:531-534`), so the
  migration needs this as a column `validate` (or a fix in av-grid).

#### B11. Edit Columns → change type to `number` drops decimals and keeps garbage
- **Where**: `common/utils/parseUtils.ts:12` (`parseInt(value, 10)`), used by `components/GridView/ColumnsOptions.tsx:227-242`
  (`updateRows`).
- **Repro** (verified, node): `parseNumber('3.14')` → `3`, `'12abc'` → `12`, `'1e3'` → `1`. Converting a column of
  prices saves truncated numbers to the file.
- **Fix**: `const n = Number(String(value).trim()); return value === "" || Number.isNaN(n) ? undefined : n;`.

#### B12. Pressing Delete on a range sends the whole file to the host once per cell
- **Where**: `controls/AVGrid/model/EditingModel.ts:58-70`: `this.model.dataChanged()` is inside the inner loop.
  Each call (`AVGridModel.ts:156-160`) schedules `onDataChanged`, which serializes all rows
  (`GridViewModel.ts:208-213`) and posts it, and the host applies a full-document `WorkspaceEdit` for each one
  (`src/web-view/GridView.ts:98-111`).
- **What happens**: deleting a 1,000×5 block in a large file serializes the file 5,000 times and sends 5,000 edits.
  (Static; the paste and boolean paths call it once.) It also races the host's single `skipDocumentChange` flag,
  which is the host reviewer's area.
- **Fix**: call `dataChanged()` once after the loops; coalesce `onDataChanged` in a microtask.

#### B13. In the Light+ theme the grid header captions are almost invisible, and the cell borders are near-black
- **Where**: `theme/color.ts:28-30`: `--vscode-sideBar-foreground` and `--vscode-sideBar-border` fall back to dark-theme
  values (`#cccccc`, `#2b2b2b`). Light+ does not define them. They are used for the header text and every border
  (`color.ts:133-136`). The same applies to `input.border` / `widget.border`. Every fallback in `color.ts:12-101` is a
  dark-theme value.
- **Repro** (verified, VS Code): `"workbench.colorTheme": "Default Light+"`, open `zero.grid.json`: the captions
  `qty price meta` are light gray on light gray, and the grid lines are black (`out/light.png`).
- **Fix**: give the fallbacks per theme kind under `body.vscode-light` / `body.vscode-dark` /
  `body.vscode-high-contrast`, which VS Code sets on webview bodies. `vscode-persephone-boards/src/theme/pThemeContract.ts`
  already has a tested light/dark table. Use `editor-foreground` for header text.

#### B14. A preset date-only value shows one day early for users west of UTC
- **Where**: `components/utils.ts:1-5` (`new Date("2020-01-01")` is parsed as **UTC** midnight), used by
  `CommandDateInputView.tsx:38` and `CommandInlineDateView.tsx:36`.
- **What happens**: the Python client declares `result: Optional[date]` and serializes it with `isoformat()`
  (`interactive-script-py/.../command.py:86-88`), which gives `"2020-01-01"`. In America/* time zones the calendar
  preselects Dec 31, 2019. (Static: JS date-only parsing is specified as UTC.) The reply side
  (`date.toISOString()`, `CommandDateInputView.tsx:47`) sends local midnight as UTC. The Python client converts it
  back (`input_date.py:26-29`), but `fromisoformat` only accepts the `Z` suffix on Python ≥ 3.11. That part is for
  the client-library reviewer.
- **Fix**: parse `/^\d{4}-\d{2}-\d{2}$/` as a local date (`new Date(y, m-1, d)`); reply with `YYYY-MM-DD` for
  date-only dialogs.

#### B15. `ui.dialog.gridInput({ result })` without `columns` shows an empty grid
- **Where**: `CommandGridInput.tsx:99`: `useGridColumns(item.data?.columns)` maps `undefined` to `[]`
  (`useGridData.ts:214-228`). Nothing looks at the `result` rows.
- **What happens**: `documentation/api.md:368` documents `columns` as optional and `result` as "pre-populate the grid",
  but the dialog shows no columns and the user cannot edit anything. (Static.)
- **Fix**: when `columns` is missing, use `detectColumns(result)`, as output.grid does.

#### B16. `hidden` and `readonly` column options are ignored by output.grid and select-record
- **Where**: `useGridData.ts:149-160` (`getGridDataWithColumns` copies key/title/width/dataType/options and drops
  `hidden` and `readonly`). Only `useGridColumns` (`useGridData.ts:224-225`, grid input) honors them.
- **What happens**: `GridColumn` is the shared type for every grid (`shared/commands/output-grid.ts`) and
  `api.md:382` documents `hidden`. A hidden column passed to `ui.show.gridFromJsonArray` or `ui.dialog.selectRecord`
  is shown anyway. (Static.)
- **Fix**: map `hidden` and `readonly` in `getGridDataWithColumns` (and `GridView`'s `gridColumns` path).

### Low

#### B17. Copying a single empty cell puts the text `undefined` (or `null`) on the clipboard
- **Where**: `controls/AVGrid/model/CopyPasteModel.ts:24` → `common/utils/utils.ts` `toClipboard` →
  `navigator.clipboard.writeText(undefined)`, which WebIDL converts to `"undefined"`. (Static.)
- **Fix**: `String(columnDisplayValue(...) ?? "")`.

#### B18. CSV numbers sort as text; a column that mixes numbers and strings does not sort at all
- **Where**: `avGridUtils.ts:8-37`: every CSV value is a string, so `localeCompare` gives `"10" < "100" < "2" < "9"`.
  When the types differ the comparator returns `0`, so the order is not consistent.
- **Repro** (verified, node `01-display-and-parse.ts`): `["10","100","2","9"]`; mixed `[5,"a",1,"b",3]` stays
  unsorted.
- **Fix**: `localeCompare(b, undefined, { numeric: true })`, and order by type when the types differ. av-grid behaves
  the same way (`gridUtils.ts:34-56`), so the migration needs a `sortValue` for numeric-looking CSV columns.

#### B19. Filters stay on after a CSV option change and point at columns that no longer exist
- **Where**: `GridViewModel.ts:86-99` keeps `state.filters`; `avGridUtils.ts:104` reads `row[filter.columnKey]`. Filter
  column `0`, then turn on **First row is header**: the keys become header names, no row matches, and the grid is
  empty with the filter chip still shown. (Static.)
- **Fix**: clear filters, sort and focus when the column keys change.

#### B20. Deleting every row of a CSV also deletes its header line
- **Where**: `avGridUtils.ts:210` returns `undefined` for zero rows, so `GridViewModel.ts:198-201` sends `""`.
- **Repro** (verified, node `02-csv.ts`): `rowsToCsvText([], columns, true, ",")` → `""`.
- **Fix**: write the header when `withColumns` is set, even with zero rows.

#### B21. The webview replaces the native context menu, so text inputs lose Cut, Select All and spell-check
- **Where**: `main.tsx:41-44` (every `contextmenu` is replaced by `showPopupMenu`); `dialogs/showPopupMenu.tsx:23-88`
  only offers Copy (when text is selected) and Paste, and reads the clipboard on *every* right-click in an input
  (`showPopupMenu.tsx:31`). If that read is refused, the promise rejects with no handler and no menu appears. The
  Paste item uses the Copy icon. (Static.)
- **Fix**: call `preventDefault()` only on targets that provide their own menu (the grid), and let inputs and text
  areas keep the native menu.

#### B22. The documentation and the code disagree on the select-record defaults
- **Where**: `CommandSelectRecordView.tsx:189` uses `["!Select"]`; `documentation/api.md:337` says `!Proceed`.
  `api.md:319` says the select-record grid offers filtering, but `CommandSelectRecordView.tsx:182` (and
  `CommandGridView.tsx:133`) pass `disableFiltering`. (Static.)
- **Fix**: align the docs (or turn filtering on; it is free with av-grid).

---

## Refactoring proposals

| # | Proposal | Cost | Benefit |
|---|---|---|---|
| R1 | **Replace `controls/AVGrid` + `controls/RenderGrid` with av-grid 2.14.1.** Plan in `webview-migration.md`. | 4-6 d | −6.4k lines; fixes B7 and B17 by itself and removes B8's grid half; 100k-row editing; filters in output grids |
| R2 | **One content pipeline for the grid editor**: `lastContent` string → `parse(content, format, options)` → `{columns, rows}` used at open, on outside changes and on option changes; the host sends `format` explicitly. | 0.5 d | Fixes B1, B3, B4, B5 and B6 structurally, not one at a time |
| R3 | **Drop `react-dom/server` from the GridView chunk.** `common/utils/formatedRecords.tsx:60` uses `renderToString` only to build a static `<table>` for "Copy formated". | 1 h | −53 KB gz (measured, `05-dep-sizes.mjs`) on the grid editor's load path; also fixes the `<th>` used for data cells at `formatedRecords.tsx:51` |
| R4 | **Remove dead or unneeded dependencies**: `moment` (only `avGridUtils.ts:86-94` for `date:`/`utcToLocal:` display formats, which no caller sets: `displayFormat` is not in `GridColumn`), `tinycolor2` + `@types/tinycolor2` (no imports), `csv-parse`/`csv-stringify` (av-grid exports a lenient `csvToRecords`/`recordsToCsv`), `uuid` (`crypto.randomUUID()` exists in webviews). `@types/d3` belongs in devDependencies. | 2 h | −20 KB gz (moment) −22 KB gz (csv); less to keep updated; `moment` is in maintenance mode, so this is the "update" that matters |
| R5 | **Plain mutable collections for big state** (output items, grid rows) instead of immer-frozen ones; keep immer for small UI state, or drop it in the vanilla conversion. | 0.5 d | Fixes B8; needed anyway for av-grid, which writes edits into row objects (`api.md` "The grid writes the value into the row object"), and immer-frozen rows would throw |
| R6 | **Theme from static CSS per theme kind** (`body.vscode-light/dark/high-contrast`) instead of JS strings with dark fallbacks (`theme/color.ts`). Add a visible focus outline using `--vscode-contrastActiveBorder` (no file uses `contrast` today; `outline: none` is set on inputs, e.g. `GridView.tsx:59`). | 0.5 d | Fixes B13, makes high-contrast usable, and is the same `--p-*` bridge av-grid needs |
| R7 | **Each data cell subscribes to the edit state** (`DataCell.tsx:110`), so every keystroke in a cell editor re-renders every visible cell. | goes away with R1 | Typing speed in wide grids |
| R8 | **Dead code**: second `isGridEditorCommand` check (`OutputView.tsx:65-67`), unused `controls/useClone.ts`, the commented `react-datepicker` import (`CommandDateInputView.tsx:2-3`), `OutputDialogButtons`' `useMemo` keyed on inline array literals (always recomputed), and the `Date` branch of `filtersMatch` (`avGridUtils.ts:110-120`, which compares `TDisplayOption` objects with `instanceof Date` and can never be true). | 1 h | Clarity |
| R9 | **One framework-free column inference.** `detectColumns` (`useGridData.ts:18-90`) is good; move it and the CSV helpers into a framework-free `grid-data.ts` so the grid editor, output grid, select-record and grid input share one column inference. With av-grid you can instead start from `inferColumns(rows)` and then set `name = key`. | 2 h | Consistent columns across the four grids (B15, B16) |
| R10 | **React → framework-free TypeScript.** Evaluated in `webview-migration.md`. Recommended, in the order given there. | 13-18 d total | −~200 KB gz on load, −~9k lines, no React/Emotion/zustand/immer/react-dnd/datepicker/tooltip/floating-ui |

Other dependency versions are current enough (React 19, Vite 6, TS 5.7, zustand 5). None of them needs updating
before the migration, and most of them leave with R10.

## Things that are fine

The message plumbing is simple and correct: one window listener per view, removed on unmount
(`GridView.tsx:97-102`, `OutputView.tsx:193-198`), and request/response matched by `commandId` in `responseHandler.ts`.
Each output item has its own `ErrorBoundary` (`OutputItem.tsx:148-150`), so one malformed command shows its JSON and
the error instead of breaking the panel. The three views are lazily imported per `viewType` (`App.tsx`), so the
graph code never loads for the Script UI. `ForceGraphModel` deep-copies the graph before d3 mutates it
(`ForceGraphModel.ts:41-45`), which avoids the immer-freeze trap, and it removes its resize listener and stops the
simulation on unmount (`ForceGraph.tsx:21-27`) (graph view removed in EPIC-008). Paste tiling and expansion (`CopyPasteModel.ts:47-129`) match
`documentation/grid.md` exactly. `detectColumns`' sampling (first 200, last 200, 600 in between) is a sensible
trade-off, and the host sets `retainContextWhenHidden`, so the grid keeps its state when its tab is hidden.
