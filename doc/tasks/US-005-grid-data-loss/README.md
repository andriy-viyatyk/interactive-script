# US-005: Grid editor data-loss fixes (B1–B6)

## Goal

Fix [webview review B1–B6](../../reviews/webview.md#bugs) in the current React grid editor, as step 0 of the [migration plan §4.6](../../reviews/webview-migration.md#46-steps-each-verifiable-on-its-own) and part of [EPIC-001](../../epics/EPIC-001.md). Preserve document data across option changes, external edits, malformed input and row additions. B7 and B8 belong to US-006. This is not the framework-free rewrite.

## Background

`src/web-view/GridView.ts` uses the final, case-insensitive file extension to set `viewType` to `grid` for CSV and `json` for JSON, including plain `.csv` and `.json` opened by the toolbar's `vscode.openWith` command in `src/web-view/activateView.ts`. `shared/types.ts` also permits `output` and `graph`; `App.tsx` routes those elsewhere and routes graph-shaped `json` to GraphView. No new format field is needed. The host supplies CSV text as `csvData`, but parsed JSON as `jsonData`; invalid or empty initial JSON becomes `undefined` after the host's existing error handling. Later document changes arrive as raw `gridEditor.changed.data.content`; grid edits send that same message back. The host suppresses its own resulting document notification. `gridEditor.saveAs` is a separate message. These shapes must remain unchanged.

`GridViewModel.updateGridData` currently reads initial `window.appInput` on each option change; `onDataChanged` serializes rows without saving the text locally. External changes replace rows only, assigning IDs from zero, while `maxRowId` is left behind. `getGridData` also serves other grid consumers and wraps an object root; do not globally change their behavior. CSV parsing silently returns `[]` on errors; `rowsToCsvText` returns `undefined` with no columns, and the model turns that into an empty document. `ColumnsModel` owns the live resized/reordered columns separately from the model's original columns. The headless repros bundle real source using `tools/repro-webview/run.mjs`; their current simulations and stale last-post assertions must be adjusted to exercise the fixed model.

## Implementation plan

- [x] In `webview-ui/src/components/useGridData.ts`, introduce editor-specific parsing/inference helpers without changing `getGridData`, `getGridDataWithColumns` or their script-output consumers. Determine format explicitly:

  ```ts
  // before
  const isCsv = !jsonData && Boolean(csvData);
  // after
  const isCsv = window.appInput?.viewType === "grid";
  ```

  Initialize the editor model once from `csvData ?? ""` for CSV, or from the host's parsed `jsonData` for JSON. Validate initial JSON directly before deriving a canonical `JSON.stringify(jsonData)` text; never stringify `undefined` as a valid document. Initial undefined, including invalid/empty JSON, is an error and remains read-only until a valid external text update arrives. Do not re-read `appInput` on option changes. Keep title and any supplied `gridColumns` at initialization. Expose a helper to infer columns from **all** editor rows, excluding `#intrnl-id` (the current `detectColumns` samples rows, which can miss an external column); preserve existing sampling behavior for other consumers.

- [x] In `webview-ui/src/common/utils/csvUtils.ts`, provide a throwing parser for the editor and retain the existing `csvToRecords` catch/log/`[]` wrapper for clipboard callers. Both use `relax_column_count: true` and `skip_empty_lines`, with the passed delimiter:

  ```ts
  // before: parse(csv, { columns: withColumns, skip_empty_lines: true, delimiter })
  // after: parse(csv, { columns: false, skip_empty_lines: true,
  //                     delimiter, relax_column_count: true })
  ```

  Parse arrays first, then map indices to records. Without headers, retain every index through the widest row. With headers, make unique keys deterministically: reserve all original nonempty names first, use each first occurrence unchanged, and suffix repeats `_2`, `_3`, etc., skipping reserved and already-used names; assign empty headers and fields beyond the header deterministic unique names such as `column_1`, also skipping collisions. For `x,x\n1,2`, return `{x:"1",x_2:"2"}`. Keep missing fields absent and never drop extra fields. Include header-only columns in the inferred schema even when there are no data rows. Invalid quoting or delimiter must throw to the editor pipeline. Preserve CSV text values, Unicode and quoting via csv-parse/stringify; no hand splitting. The existing `csvToRecords` signature stays usable by clipboard and repro callers.

- [x] In `webview-ui/src/components/GridView/GridViewModel.ts`, keep `currentContent` on the model, plus observable `error: string` in state. Replace the separate open/options and external-update parsers with one editor-only pipeline. `updateGridDataFromContent(content)` first records the received raw text even if invalid, then parses it. `updateGridData()` initializes only once and subsequently re-parses `currentContent` using current CSV options. On successful parse atomically set rows, columns and `error: ""`; on failure set a meaningful `CSV parse error: …`, `JSON parse error: …`, or `Not tabular JSON` message, retaining the last good rows and columns. CSV option changes may recover a parse error. Never default a missing message content to `[]`; ignore malformed messages without a string content.

  ```ts
  // before
  const data = getWorkingData(withColumns, delimiter);
  // after: initialize once, then parse the current document on every option change
  const data = parseEditorContent(this.currentContent, isCsv, withColumns, delimiter);
  ```

  For JSON, `JSON.parse` text inside the guarded pipeline. Accept only an array whose every element is a non-null plain object (prototype `Object.prototype` or null), including `[]`; reject object roots, null, primitives, nested arrays as rows, and mixed arrays. Nested values *inside* an object are allowed. Also accept the existing `{type:"packed-array", map, items}` representation: validate map and item shapes, unpack with `PackedGridArray.unpackArray`, validate unpacked rows, and catch errors as `Not tabular JSON`. Reject malformed or unmapped packed keys/values rather than silently losing data. Preserve existing behavior of saving a valid packed array as unpacked JSON; do not alter shared library protocol. Do not make other uses of `getGridData` reject object roots.

- [x] Recompute columns on each successful external parse and CSV option change. Merge fresh inferred columns with the **live** `gridRef.state.get().columns` (fall back to model state when no grid exists): retain surviving keys in the user's current order and retain their widths, append newly discovered keys in source order, remove disappeared keys, and use fresh inferred properties for new columns. Keep existing user column metadata for surviving JSON keys. For header CSV use the unique keys as both key and displayed name; CSV serialization must use the same keys. Clear filters and focus on a schema change so they cannot point to removed columns. Do not let the grid's asynchronous column state overwrite a newer parse; capture live columns before updating state.

- [x] Replace ID assignment for editor parses with one increasing counter, used by both parsed and added rows:

  ```ts
  // before: createIdColumn(rows); this.maxRowId = data.rows.length;
  // after: rows.map(row => ({ ...row, [idColumnKey]: String(this.maxRowId++) }))
  ```

  Never reset the counter on reparse, including after a shorter document, error, or option change. Clear stale focus when replacing rows; no two live rows may share an ID. Guard `editRow`, `onAddRows`, `onDeleteRows`, `onUpdateRows`, `onDataChanged`, and both save-as methods against an error; an added-row guard returns `[]`. A queued callback after an error must also be harmless. On a successful serialization, assign `currentContent = content` **before** sending `gridEditor.changed`; do not update it when no message is sent.

- [x] In `webview-ui/src/controls/AVGrid/avGridUtils.ts` and the model, distinguish no serializable columns from valid content rather than coercing `undefined` to `""`:

  ```ts
  // before
  return rowsToCsvText(rows, columns, withColumns, delimiter) ?? "";
  // after
  return rowsToCsvText(rows, columns, withColumns, delimiter); // string | undefined
  ```

  Never send `gridEditor.changed` or CSV save-as when the result is undefined or columns are empty. For zero rows with known columns, serialize a header when header mode is on and an empty string otherwise; this is a deliberate valid deletion, distinct from zero columns. Use key-based values and an ordered columns definition in serialization, avoiding the current name-keyed reduction that collapses repeated names; preserve existing copy callers and display formatting. Do not change B7 number display. For an empty CSV, show CSV controls and prevent add/edit until text is supplied externally: there is no column schema from which a safe row can be serialized.

- [x] In `webview-ui/src/components/GridView/GridView.tsx`, render `state.error` as an accessible inline message (`role="alert"`) in the existing layout using a VS Code theme variable, e.g. `var(--vscode-errorForeground)`; no new component or hardcoded color. When error is set, or CSV has zero columns, set `readonly` and omit `editRow`, `onAddRows`, `onDeleteRows` and `onDataChanged`; disable Edit Columns and save-as actions as appropriate. Keep CSV options available for recovery. Ensure an already-open Edit Columns popup cannot mutate the model after an error: model guards are authoritative. Retain search/copy of last good rows. Test keyboard paste/delete and context menu as well as buttons; `readonly` alone does not gate every AVGrid action.

- [x] Update `tools/repro-webview/02-csv.ts` and `tools/repro-webview/04-grid-model.ts` as executable repros, not a test framework. Drive external changes through the model rather than retaining the intentionally stale `columns` variable; initialize/reset separate scenarios explicitly, clear/capture `posted` before each operation and assert post **counts**, never inspect a previous message as if it were new. Add explicit checks for current-text option changes, parse errors and recovery, duplicate/colliding headers, long rows, no-column writes, monotonic IDs after grow/shrink, and invalid/packed JSON. Set `window.appInput.viewType` for each scenario. Print the deterministic results specified below, and set a nonzero exit code on a mismatch. Keep unrelated B7/B8 and clipboard observations out of scope.

## Concerns / Open questions

- **Duplicate headers:** use unique suffixes, not a silent overwrite. Saving in header mode writes the unique names, so `x,x` becomes `x,x_2`; values survive. A pre-existing `x_2` is reserved, so `x,x,x_2` becomes `x,x_3,x_2`. This visible normalization is preferable to data loss.
- **Ragged rows:** include columns beyond a header rather than letting csv-parse drop fields. Missing trailing fields remain missing until serialization, where CSV represents them as empty fields.
- **Initial invalid JSON:** the existing host has already discarded raw text. Show the error and wait for the next valid host content message; do not invent `[]` or change the host/message protocol in this task. The host's existing invalid-JSON notification remains.
- **Schema and presentation:** preserve live order and widths by key, including hidden columns; a renamed key is a new column. CSV serialization follows the resulting grid order, as it does today. JSON serialization retains row properties independently of displayed order. An internal `#intrnl-id` property in input conflicts with the existing reserved key; avoid claiming this task fixes that separate pre-existing limitation.
- **Compatibility:** no `shared/` or `shared_internal/` message changes, library changes, new React components, or dependencies. Published old/new library and extension combinations retain their existing protocol. Use VS Code URIs and existing host behavior for paths with spaces or non-ASCII characters; never form shell commands from paths.

## Acceptance criteria

Run from the repository root (the runner expects the full entry path; it writes bundled output under `out/`):

```powershell
node tools/repro-webview/run.mjs tools/repro-webview/02-csv.ts
node tools/repro-webview/run.mjs tools/repro-webview/04-grid-model.ts
cd webview-ui
npm run build
npm run lint
```

Both repros exit 0 and print passing results. In `02-csv.ts`, replace the current two ragged `[]` lines with no-header records `[["name","age","city"],["Ann","30","Kyiv"],["Bob","25"]]` and header records `[{"name":"Ann","age":"30","city":"Kyiv"},{"name":"Bob","age":"25"}]`; replace the old zero-column empty-content line with `no content sent: true`; replace the stale-column output `"a,b\n1-edited,2\n3,4\n"` with `"a,b,c\n1-edited,2,X\n3,4,Y\n"`; replace duplicate output `[{"x":"2"}]` with `[{"x":"1","x_2":"2"}]`. Print success for collision, extra-field and invalid-quote recovery checks. The old delete-all header line changes from `""` to `"a,b\n"` when columns are known. Remove unrelated single-cell copy and undefined-header observations from this task's repro output.

In `04-grid-model.ts`, replace duplicate IDs `['0','1','2','0']` with four distinct increasing IDs (fresh scenario: `['0','1','2','3']`); editing the added row yields `["a","b","c","typed into the NEW row"]`. Replace both object-root and primitive-array sent-content lines with `posts: 0; error: Not tabular JSON`; external object text prints `ok; posts: 0; error: Not tabular JSON` rather than throwing. Print passing checks that invalid JSON preserves last good rows and sends zero posts, valid text restores editing, packed data is accepted, malformed packed data is rejected, and CSV edits survive both option changes and outside edits. Check IDs remain unique and increasing after growth, shrink and reparse. Build and lint exit 0.

In an isolated VS Code test instance, first `npm run compile` at root and build the webview, then `node tools/dev-instance/index.mjs start`; stop it with `node tools/dev-instance/index.mjs stop` when finished. Work on copies of `tools/repro-webview/fixtures/options.grid.csv`, `ragged.grid.csv`, and an empty `.grid.csv`, plus object-root and `[1,2,3]` `.grid.json` files. Include a workspace path with spaces and non-ASCII characters.

- Edit Ann's quantity to `99`, toggle header and change delimiter away and back, edit Bob to `7`, save and inspect text: both edits survive. Repeat after an outside text edit.
- Ragged CSV displays all three columns and Bob's values; edit/save without losing any field. Also try a longer-than-header row and duplicate/colliding headers, checking every value after save.
- Empty CSV shows CSV options, no Edit Columns, and cannot write JSON or erase content by adding/pasting. Enter CSV text externally and confirm normal editing resumes. Malformed quoted CSV displays an error and blocks all writes until corrected.
- Open object-root and primitive-array JSON, including plain `.json` through the toolbar: show `Not tabular JSON`, read-only, no document changes on add/edit/paste/delete/save-as. Open a plain `.csv` through the same toolbar and confirm CSV mode. For valid JSON, resize/reorder columns, add/rename a field externally, and verify surviving widths/order, new columns and all values after a grid edit; repeat for CSV. Grow and shrink externally, then add/edit a row and confirm only the new row changes.
- Temporarily make valid JSON syntactically invalid in the text editor: last good rows remain visible, message appears, and no grid action writes. Restore valid tabular text and verify editing resumes. Exercise a valid packed array. Run relevant existing grid demos and check their behavior remains unchanged.

## Files changed

- `webview-ui/src/components/GridView/GridViewModel.ts`, `webview-ui/src/components/GridView/GridView.tsx`, `webview-ui/src/components/useGridData.ts`, `webview-ui/src/common/utils/csvUtils.ts`, `webview-ui/src/controls/AVGrid/avGridUtils.ts`.
- `tools/repro-webview/02-csv.ts`, `tools/repro-webview/04-grid-model.ts` (repro updates).
- No changes: `src/web-view/GridView.ts`, `src/web-view/activateView.ts`, `shared/types.ts`, `shared_internal/grid-editor-commands.ts`, published JS/Python/PowerShell libraries, their protocol/docs/demos, `tools/repro-webview/run.mjs`, dependencies, `doc/active-work.md`, or `doc/epics/EPIC-001.md`. No unit tests or test frameworks.

## Verification (epic lead, 2026-12-05)

- `run.mjs 02-csv.ts` and `04-grid-model.ts` exit 0 with every check `passed` and the outputs listed in the acceptance
  criteria (ragged records kept, `no content sent: true`, `"a,b,c\n1-edited,2,X\n3,4,Y\n"`, `x`/`x_2`, ids
  `['0','1','2','3']`, `posts: 0; error: Not tabular JSON`). `webview-ui`: `npm run build` passes; `npm run lint` reports
  7 errors, all in the unchanged `src/common/classes/view.tsx` (they predate this task).
- VS Code test instance, on copies under `tools/repro-webview/out/грід тест/` (cells edited with real mouse and keyboard
  input through CDP):
  - B1: Ann → 99, header toggled on/off and delimiter changed to `;` and back: 99 still shown; Bob → 7, saved file
    `name,qty / Ann,99 / Bob,7`. An outside edit that added a `note` column and a row showed all three columns; after
    another option toggle and a Cyrillic cell edit the saved file kept every value.
  - B2: the ragged CSV shows all three columns; filling Bob's city saves `Bob,25,Lviv`.
  - B3: an empty `.grid.csv` opens in CSV mode with no add-row and writes nothing; after outside text arrives, editing works.
  - B4/B5: outside growth from 2 to 4 rows with a new column `c` is shown; a row added afterwards gets its own id and
    typing into it changes only that row.
  - B6: object-root and `[1,2,3]` `.grid.json`, and an object-root plain `.json`, show "Not tabular JSON" and stay
    unchanged; truncated JSON typed outside shows `JSON parse error`, keeps the last rows and blocks edits; valid text
    restores editing. A plain `.csv` opens in CSV mode. Duplicate headers `x,x,x_2` save as `x,x_3,x_2`.
