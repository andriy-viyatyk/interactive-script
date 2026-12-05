# US-022: `grid-data.ts`: one content pipeline and one column inference

**Status:** in progress · **Epic:** [EPIC-006](../../epics/EPIC-006.md)

## Goal

Implement R2 and R9 with one framework-free content pipeline and inference, used now by the React editor and all three Script UI grids. Preserve US-005's B1–B7 fixes; fix B15, B16, B19 and B20. Export the B10 and B18 building blocks for phase 6. No view conversion, protocol change, unit-test framework, version bump or commit is part of this task.

## Background

`components/useGridData.ts` mixes React hooks, grid-specific columns, CSV, packed JSON validation, ids and inference. The editor's `GridViewModel` reparses `currentContent` on option changes and outside messages, validates packed arrays and blocks writes on errors or a CSV without columns. It assigns increasing ids and merges live column settings. Its CSV serializer calls `rowsToCsvText`, which returns `undefined` for zero rows (B20); filters clear on schema changes but the old grid owns sort separately (B19). `GridView.tsx` displays errors and sets read-only, `CsvOptions.tsx` offers header plus comma, semicolon, tab or one custom character, and `ColumnsOptions.tsx` edits JSON columns and rows. Keep these behaviors, including B7's zero display.

Output grid and select-record call `useGridDataWithColumns`; grid input uses only `useGridColumns`, so missing columns produce an empty grid despite `result` (B15). Explicit columns currently lose `hidden` and `readonly` in the former path (B16). `GridColumn` in `shared/commands/output-grid.ts` defines those fields. Script UI accepts an object and `PackedGridArray` as well as arrays; editor JSON intentionally accepts only an array of plain objects or a validated packed array (B6). Do not accidentally make their input contracts identical.

The host in `src/web-view/GridView.ts` sends `gridEditor.changed` after `view-ready` and for external edits, queues full-document webview edits and sends actual content back on failure. `shared_internal/grid-editor-commands.ts` carries only content and save-as format; `document-bootstrap.ts` selects graph versus grid and retains the initial text and file type. Keep that protocol and initialization intact. `run.mjs` bundles a requested TypeScript entry with webview esbuild for Node, then imports it; thrown assertions fail the process. CI currently runs `02-csv.ts` and `04-grid-model.ts`.

CSV comparison against av-grid 2.14.1 `src/core/csv.ts`: both support delimiter quoting, doubled quotes, embedded newlines, ragged raw rows and a final newline; serialization uses LF and a final newline by default. The old parser rejects malformed quotes, detects a record delimiter, skips physically empty lines, retains a BOM as data and preserves missing ragged fields. av-grid accepts malformed quotes and its header mode overwrites duplicate names, pads short rows and discards extra fields; use a strict-quote check and **raw array mode**, then normalize keys before constructing records. Its writer casts objects to JSON and non-finite numbers to empty strings; `csv-stringify` may reject unsupported objects.

Accepted CSV decisions: av-grid drops a record consisting of a single empty field, including a quoted empty field, like an empty line. Single-column empty values already disappeared on the next parse after save because csv-stringify wrote empty lines and `skip_empty_lines` dropped them. CR, LF and CRLF are each accepted as record ends, including mixed endings, which is more permissive than before; edits serialize with LF as today. A BOM remains part of the first field as today. Whitespace-only input has no rows. Never edit the av-grid repository.

## Implementation Plan

- [x] Add `webview-ui/src/grid-data.ts` as one module; do not split its pipeline or helpers into additional files. Its only `av-grid` runtime imports are `csvToRecords` and `recordsToCsv` (types may be imported); no React, zustand or immer. Import the existing `shared/PackedGridArray.ts` and `GridColumn` type directly. Define `GridDataError` with a stable `kind` (`json`, `not-tabular`, `csv`) and message, neutral `GridDataColumn` (`key`, `name`, `width`, `dataType`, `options`, `hidden`, `readonly`, optional `numericText`) and `CsvOptions` (`withColumns`, `delimiter`). Define `parse(content, format, options)` returning `{ columns, rows }` and throwing that typed error; define `serialize(rows, columns, format, options): string`. Empty JSON document means `[]` in the editor; invalid JSON and non-tabular JSON keep the current messages. Move `serializeEditorInitialJson` and the *complete* packed validation into this module, retaining the initial-input validation and errors. `JSON.stringify(removeIdColumn(rows), null, 4)` remains the JSON serialization, including unpacked output after an edit.

  ```ts
  // before: parseEditorContent(text, isCsv, withColumns, delimiter, supplied)
  // after:  parse(lastContent, isCsv ? "csv" : "json", { withColumns, delimiter, columns: supplied })
  // before: rowsToCsvText(rows, columns, withColumns, delimiter)
  // after:  serialize(rows, columns, "csv", { withColumns, delimiter })
  ```

- [x] Move `detectColumns` to the new module as the single inference: retain width 100–300, 8 pixels per character plus 20, type vote and tie rules, first/last 200 plus middle sampling for Script UI, and `allRows` for the editor so outside-added keys are found. Exclude `#intrnl-id`; preserve discovery order and CSV header-only columns. Infer CSV columns from all raw records, but keep CSV values as strings; merge supplied metadata by key. For Script UI, explicit nonempty columns define order and selection, merging inferred values as defaults; honor `title`, `width`, `dataType`, `options`, `hidden`, `readonly`. For the editor retain only discovered keys and overlay matching metadata. Keep Script UI's single-object and packed input normalization as a separate framework-free helper, and select-record's synthetic selection column solely in the React adapter.

  ```ts
  // before: useGridColumns(item.data?.columns)
  // after:  useGridDataWithColumns(item.data?.result, item.data?.columns).columns
  // before: { key, name, width, dataType, options, resizible: true }
  // after:  { ...neutral, resizible: true, filterType: "options" }
  ```

- [x] In `grid-data.ts` use `csvToRecords(text, false, delimiter)` as is and build records by index, retaining short-row missing properties and widening to the longest row. With header, reserve all nonempty original names first; assign each first occurrence its name, duplicates `_2`, `_3`, etc. avoiding reserved names, and blank/extra headers `column_<1-based-index>` with the same collision rule. Without header use `"0"`, `"1"`, … keys. Empty input produces no columns or rows. Keep the header even with no body. Before calling av-grid, run one short strict-quote scan: honor escaped quotes and quoted CR/LF; reject an unclosed quote at end of text, a quote inside an unquoted field, or a character other than delimiter, CR or LF immediately after a closing quote with `GridDataError("csv", ...)`. Reject quote, CR or LF as delimiter. Do not add sentinel encoding or normalize mixed line endings. Test delimiters `,`, `;`, tab and custom, quotes, BOM and embedded CRLF.

- [x] Serialize CSV by column **keys**, excluding the internal id, in current column order with `recordsToCsv(rows, keys, { header: withColumns, delimiter })`. A header-only CSV returns its header plus LF, including after deletion of the last row; no-header zero rows returns `""`. The editor still refuses to write or add rows when there are zero columns. Preserve all CSV columns, including hidden ones, when saving. The writer's object/non-finite casting is accepted for CSV export and must be exercised; CSV parse values remain strings. Preserve av-grid's final LF and quote handling. Do not serialize display-formatted cell values in the document pipeline.

- [x] Move id helpers to `grid-data.ts`: `idColumnKey`, `getRowKey`, `removeIdColumn`, and assignment from a caller-provided next id, returning rows and the next id. Compute the next value as at least one greater than every existing numeric internal id and the caller's high-water mark. New parses allocate fresh monotonically increasing ids; adds use the same allocator, including after outside growth/shrink and option changes. Keep select-record ids stable across equivalent renders and strip them from replies. The reserved internal key keeps its existing collision behavior; do not infer or serialize it.

- [x] Export pure `blankToUndefined(value)` (nullish or whitespace-only string → `undefined`; otherwise convert with `Number`, invalid → `null`, preserving the old number validation), `numericTextSortValue(value)` (finite numeric, nonblank text → number; otherwise original value), and numeric-text detection. Mark `numericText` only when at least one nonblank sampled value exists and every nonblank value is a finite numeric string; ignore null, undefined and blank strings; mixed actual numbers, text or non-finite values do not qualify. Keep `dataType: "string"` for CSV. Cover `"2"`, `"10"`, negatives, decimals, whitespace, blanks and mixed text. Do not wire these helpers into the old widget in this task: phase 6 supplies `validate` and `sortValue`; mixed-type total ordering and boolean deletion remain later work.

- [x] Refactor `webview-ui/src/components/useGridData.ts` into React memoized wrappers plus a small neutral-to-`controls/AVGrid/avGridTypes.ts` `Column` adapter. Adapter preserves `hidden`/`readonly`, adds existing `resizible` and `filterType` defaults, and prepends `SelectColumn` exactly once when requested. Keep exported compatibility wrappers only where callers need them. Update `components/OutputView/Commands/CommandGridView.tsx`, `CommandSelectRecordView.tsx`, and `CommandGridInput.tsx` to use this path. Grid input infers from `result` when columns are absent or empty, while explicit columns still work with empty rows; retain `editOnly`, result-button read-only and reply semantics. Avoid replacing input's editable state on every render.

- [x] In `webview-ui/src/components/GridView/GridViewModel.ts`, rename `currentContent` to `lastContent` and call the same `parse` on initial document, host change and CSV options. Set `lastContent` before parsing outside text and immediately before sending a local serialized edit; options must never write. Keep last good rows and block edit/add/delete/save while an error exists, clear error on recovery, and retain live widths/order and metadata for surviving keys. Compare ordered keys without a delimiter-collision assumption; on changed keys clear `filters`, focus **and** `gridRef.state.sortColumn` (also ensure `gridRef.data.rowCompare` is cleared/recomputed via its existing sort model/render lifecycle). Do not clear sort on a value-only reparse. Update `GridView.tsx`, `CsvOptions.tsx`, and `ColumnsOptions.tsx` only as needed for imports/types; preserve edit-columns updates, zero-column guard and alert.

  ```ts
  // before: if (schemaChanged) s.filters = [];
  // after:  if (schemaChanged) { s.filters = []; s.focus = undefined; }
  //         if (schemaChanged) gridRef?.state.update(s => { s.sortColumn = undefined; });
  // before: this.currentContent = content; this.sendMessage(gridEditorChangedCommand({ content }));
  // after:  this.lastContent = content; this.sendMessage(gridEditorChangedCommand({ content }));
  ```

- [x] Remove `webview-ui/src/common/utils/csvUtils.ts` and both CSV packages from `webview-ui/package.json`; lead runs `npm install` there to regenerate `webview-ui/package-lock.json` without changing other requested versions. Migrate **all** callers: `controls/AVGrid/avGridUtils.ts` and `components/GridView/useCopyItems.tsx` and `common/utils/formatedRecords.tsx` use av-grid `recordsToCsv` with their existing headers/delimiters; `controls/AVGrid/model/CopyPasteModel.ts` uses raw `csvToRecords(text, false, "\t")`. Preserve the existing clipboard guard and fallback exactly: empty `""` is falsy and causes no paste; nonempty `"\n"` parses to no records and falls back to `[[text]]`, pasting the newline itself, not an empty string. Other nonempty text yielding no records likewise falls back to the original text. Retain `rowsToCsvText` for clipboard formatting and its existing empty-selection contract; editor saves use `serialize` instead. Check quoting, column order and formatted TSV copy/paste, including empty selections and these clipboard cases. Do not pull React into `grid-data.ts`.

- [x] Port `tools/repro-webview/02-csv.ts` to `grid-data.ts` for its parser/serializer assertions, retaining ragged, duplicate/collision headers and no-schema guards; add B20 header-only assertion. Port `tools/repro-webview/04-grid-model.ts` off old parser imports while retaining its real model integration, DOM stubs, messages, B1–B6, packed validation and nonzero failures; add schema-change filter/sort/focus checks and retain invalid CSV recovery. Update `tools/repro-webview/03-state-perf.ts` only if a renamed public model field requires it. Add `tools/repro-webview/07-grid-data.ts`: read **every file** under `tools/repro-webview/fixtures/`. `run.mjs` actually writes the bundle to the repository's `out/` directory (`path.resolve(repoRoot, "out", ...)`), not `tools/repro-webview/out/`; resolve `../tools/repro-webview/fixtures/` from the bundled `import.meta.url`, with a clear error if absent, independent of the current working directory. Choose JSON/CSV by filename, parse/serialize/reparse and compare semantic rows/columns, including empty fixture and header-only data. Add inline ragged short/long rows, empty CSV, duplicate/reserved/blank headers, escapes, embedded CRLF, custom delimiters, invalid quote, non-tabular/malformed packed JSON, metadata, outside growth/id allocation, numeric text sorting and blank number. Assert the accepted differences explicitly: quoted single empty fields are dropped, whitespace-only input has no rows, mixed CR/LF/CRLF record ends are accepted, and BOM remains in the first field. Assert exact serialized header where applicable, zero internal ids in output, and throw on failures. Fixture comparisons account for CSV's representation of a missing cell as an empty field after serialization. Add `node tools/repro-webview/run.mjs 07-grid-data.ts` to `.github/workflows/ci.yml` after the two existing webview checks; use no timing, network or UI dependencies.

- [x] Record bundle measurement with `tools/repro-webview/06-bundle-sizes.mjs` for the lead to compare with the EPIC-006 baseline; do not check generated `media/` into this plan.
- [x] Recheck `doc/roadmap.md` “av-grid asks” against the installed 2.14.1 source and API and refresh evidence/status without changing the four decisions: batch notification, read-only selection, blank numeric validation and numeric text sorting remain application workarounds unless the source proves otherwise. Link this task's helpers and defer wiring to phase 6.

## Implementation notes

- Per the sandbox constraint, no process, repro, build, lint, or bundle-size command was run. The lead needs to run `npm install` in `webview-ui` to regenerate the lock file, then run the requested build, lint, repros and bundle measurement against the EPIC-006 baseline.
- The fixture repro explicitly reads `small.fg.json` and asserts that graph JSON is outside the tabular grid parser contract; grid JSON/CSV fixtures are round-tripped as grid data.
- Updated the dependency-size repro's CSV sample to use av-grid's exports so it does not depend on the removed packages.
- Lead fixes after the first build (Claude): `rowsToCsvText` passed `false` as a delimiter when its `tabDelimeter`
  argument was `false` (type error; csv-stringify's default was a comma), now `tabDelimeter || ","`; three wrong
  expectations in `07-grid-data.ts` (a no-header row index, the id allocator — it gives fresh ids from a high-water
  mark, which is what every caller needs — and CSV quoting of a JSON object, which must be quoted).

## Concerns

- av-grid's raw parser swallows errors and skips more than the old parser; the strict-quote scan prevents malformed input from being rewritten. The accepted empty-record and line-ending differences are documented above. A delimiter that is a quote, CR or LF is rejected with a visible CSV error. The existing UI limits custom delimiters to one character.
- The `#intrnl-id` property collides with user data today. Preserving its behavior avoids an unplanned format change; a collision-free identity design is **out of scope**.
- Nested object editing (B9), boolean deletion and remaining B10, mixed-type sort (B18), copy single undefined (B17), view conversions, theme work, R3/R8 cleanup, batch callbacks and read-only selection are **out of scope**, scheduled in later epic tasks/phases. Refreshing upstream asks does not change av-grid.
- `04-grid-model.ts` imports the real React model and must remain a headless integration repro, not a pure module-only replacement; `07` checks the independent framework-free API. A fresh headless run is required to catch the av-grid bundle's Node compatibility.

## Acceptance Criteria

The implementer writes the changes but cannot run processes. The **lead** runs and records all of the following, fixes failures before marking complete, and stops the isolated instance afterward:

- `npm install` in `webview-ui`, then `npm run build` and `npm run lint` there. Run all `.github/workflows/ci.yml` steps, including the new deterministic `07` and existing `02`/`04`; run the relevant other headless repros under `tools/repro-webview/`, including `03-state-perf.ts`, via `node tools/repro-webview/run.mjs <entry>`. They exit nonzero on failed assertions. Run `node tools/repro-webview/06-bundle-sizes.mjs` and record entry and per-view gzip sizes against the epic baseline.
- In the isolated VS Code instance (`tools/dev-instance/`, `DEV_INSTANCE=epic6`, CDP 9423, inspector 9424), build first and open `tools/repro-webview/fixtures/zero.grid.json`, `options.grid.csv`, `ragged.grid.csv`, and `empty.grid.csv`. Exercise JSON and CSV cell edits, add/delete rows, undo, CSV delimiter and header changes, and outside edits in a text editor while the grid is open. Verify edits survive option changes, outside growth updates schema and ids, schema changes clear filter/sort/focus, zero shows, errors block writes and recover, empty CSV cannot write, and deleting the last CSV data row keeps its header. Check copy/paste and save-as CSV/JSON; use scratch fixture copies to avoid changing tracked files.
- Run the output-grid, grid-input and select-record demos in the isolated instance: `demo/components/ui.show.gridFromJsonArray.ts`, `demo/components/ui.dialog.gridInput.ts`, `demo/components/ui.dialog.selectRecord.ts`; also `python_demo/components/ui_show_grid_from_list.py`, `python_demo/components/ui_dialog_grid_input.py`, `python_demo/components/ui_dialog_select_record.py`; and `powershell_demo/components/show_grid.ps1`, `powershell_demo/components/dialog_gridInput.ps1`, `powershell_demo/components/dialog_select_record.ps1`. Check inferred and supplied columns, hidden/read-only fields, edits and returned records. If a demo lacks a case, drive a temporary local fixture using the existing protocol. Use local JS/Python libraries as described in `doc/agents-common.md`.
- No new React components, React-only dependencies, hardcoded webview colors, test framework, unit tests, commits, package version bumps or av-grid source changes. The host protocol remains unchanged.

## Verification

Run by the lead (Claude) on 2026-12-05, test instance `epic6`, on copies of the fixtures in `.vscode-test/e6work/`.

- **Build and CI:** `npm install` removed `csv-parse` / `csv-stringify` (`npm ls` empty); build passes; lint 0 errors /
  26 warnings. Every `ci.yml` step passes locally, including the new `07-grid-data.ts` step; `01-display-and-parse.ts`
  and `03-state-perf.ts` also run (exit 0).
- **Bundle (gzip -9):** grid editor 241.4 → 224.9 KB (own chunk 128 → 111.5), Script UI 194.8 → 178.4 KB, entry and
  graph unchanged (113.4 / 137.5), all assets 309.4 → 293.0 KB.
- **Grid editor, JSON:** cell edit writes `zeroX` and keeps `qty: 0`, `price: 0` and the nested `meta` object;
  Ctrl+Insert adds a row, an edit in it writes `{ "name": "inserted" }`; Ctrl+Delete removes it; `undo` restores it in
  the document and the grid. An outside edit that adds a column and a row shows `name qty extra` and 4 rows, and the
  next edit lands in the right row (B4, B5). Outside non-tabular JSON shows `Not tabular JSON` and an edit does not
  rewrite the file (B6); valid JSON afterwards recovers.
- **Grid editor, CSV:** an edit writes `Ann,7`; turning on "First row is header" re-parses the edited text and writes
  nothing (B1); delimiter `;` then `,` re-parses correctly; deleting every row leaves `name,qty
` (B20); an outside edit
  adding `city` shows the new column and the next edit writes `Zed,9,Lviv` (B4); `ragged.grid.csv` opens with an empty
  cell (B2); `empty.grid.csv` opens with add disabled; an unclosed quote shows `CSV parse error: unclosed quote` and
  blocks adding.
- **Script UI grids:** Python `ui_show_grid_from_list.py` (10,000 inferred rows; supplied columns show only Name, City,
  Phone); `ui_dialog_select_record.py` single (`[{'id': 2, 'name': 'Jane Smith', 'age': 25}]`) and multiple
  (`[{'id': 3, …}]`); `ui_dialog_grid_input.py` (hidden `hiddenId` not shown and returned unchanged, read-only columns);
  PowerShell `show_grid.ps1` and `dialog_select_record.ps1` (returned "Print Spooler"). Through
  `interactiveScript.call`: `input.grid` with `result` and no `columns` infers `a`, `b`, an edit returns
  `[{"a":"y","b":1},{"a":"z","b":2}]` without internal ids (B15); `output.grid` with `{ key: "secret", hidden: true }`
  shows only `Visible` (B16).
- **Not checked here:** the copy and save-as menus (US-023 changes that code and checks them); filter/sort clearing on a
  schema change is covered by `04-grid-model.ts`, not by hand.
- **Tooling fixed on the way** (`tools/dev-instance/script-ui.mjs`, `answer --record`, never exercised before, EPIC-004):
  the record selection was not awaited; a select-record dialog whose required button is still disabled was not found;
  the multiple-selection checkbox cells have no `data-row`, so they are now matched by on-screen row position.

## Files Changed

- `webview-ui/src/grid-data.ts` (new); `webview-ui/src/components/useGridData.ts`; `webview-ui/src/components/GridView/GridViewModel.ts`; the three Script UI command grid files named above.
- `webview-ui/src/components/GridView/GridView.tsx`, `CsvOptions.tsx`, `ColumnsOptions.tsx` as needed; `useCopyItems.tsx`; `webview-ui/src/common/utils/formatedRecords.tsx`; `webview-ui/src/controls/AVGrid/avGridUtils.ts`, `model/CopyPasteModel.ts`; delete `webview-ui/src/common/utils/csvUtils.ts`.
- `webview-ui/package.json`, `webview-ui/package-lock.json` (lead's install); `tools/repro-webview/02-csv.ts`, `04-grid-model.ts`, `05-dep-sizes.mjs`, new `07-grid-data.ts`, optionally `03-state-perf.ts`; `.github/workflows/ci.yml`; `doc/roadmap.md` asks.
- **No change:** `src/web-view/GridView.ts`, `shared_internal/grid-editor-commands.ts`, `webview-ui/src/document-bootstrap.ts`, `shared/` protocol and libraries, `tools/repro-webview/run.mjs`, fixtures, demos, `C:/projects/av-grid`, theme files and version fields. `doc/active-work.md` and `doc/epics/EPIC-006.md` already link this planned task.
