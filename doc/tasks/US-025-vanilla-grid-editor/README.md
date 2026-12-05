# US-025 — Vanilla grid editor on av-grid

**Epic:** [EPIC-007](../../epics/EPIC-007.md) · **Roadmap:** [phase 6, migration step 3](../../roadmap.md#phase-6--grid-editor-on-av-grid-framework-free-migration-step-3) · **Status:** in progress

## Goal

Replace the React editor for `*.grid.json` and `*.grid.csv` with a framework-free, virtualized av-grid 2.14.1 editor. Preserve the EPIC-007 parity checklist except Edit Columns, which is US-026. Keep the React editor in the tree unused until US-027. Do not commit or introduce a test framework.

## Background

`main.ts` waits for the host's first `gridEditor.changed` in `document-bootstrap.ts` and then lazily loads `react-root.tsx` and `components/GridView/GridView.tsx`. Bootstrap identifies graph documents first. `GridViewModel.ts` uses `lastContent` as the text source, `grid-data.ts` for parsing, and the old grid for rendering; it posts full text through `shared_internal/grid-editor-commands.ts`. `src/web-view/GridView.ts` already sends initial and outside text, queues whole-document edits, suppresses its own echo, and implements Save As. No host or protocol change is needed.

[EPIC-006](../../epics/EPIC-006.md) established the pipeline, theme tokens and vanilla kit. [Review](../../reviews/webview.md) B1–B6, B19 and B20 must stay fixed: option changes must use the latest saved text; ragged and empty CSV must not lose data; outside schema changes must be picked up; identity must be unique; non-tabular JSON must never be rewritten; stale filter/sort/focus state must clear when keys change; deleting all CSV rows must retain its header. B9, B10, B12, B17, B18 and B21 are addressed here. `tools/repro-webview/02-csv.ts`, `04-grid-model.ts` and `07-grid-data.ts` exercise the existing guarantees. Migration details are in [webview-migration.md §2–§4](../../reviews/webview-migration.md).

## Implementation plan

- [x] **Isolate editor identity policy in `webview-ui/src/grid-data.ts`.** The default API must continue reserving and stripping `idColumnKey` for React and Script UI callers and existing repros. Add an explicit option such as `identity: "external"` to `GridDataOptions` and to serialization options (default `"internal"`), thread it through `parseCsv` and `inferColumns`, and in external mode include `#intrnl-id` in discovered JSON and CSV columns. Serialize external-mode JSON with `JSON.stringify(rows, null, 4)` and CSV with all column keys and original rows; do not call `removeIdColumn` or copy each row. Keep the current default behavior for `getScriptGridData`, `assignRowIds`, `removeIdColumn`, and the old editor. For example:

  ```ts
  // Before: reserved key is always discarded; every save copies rows.
  if (key === idColumnKey || columns.has(key)) return;
  return JSON.stringify(removeIdColumn(rows), null, 4);
  // After: preserve legacy defaults; the new editor opts in explicitly.
  if ((identity !== "external" && key === idColumnKey) || columns.has(key)) return;
  return JSON.stringify(identity === "external" ? rows : removeIdColumn(rows), null, 4);
  ```

  Apply the same distinction to the `parseCsv` filter and CSV serializer's key filter and `removeIdColumn`. Preserve duplicate/ragged header handling and strict quotes. Replace `Math.max(...records.map(...))` with an iterative maximum: spreading 100k records risks an argument-limit failure. Retain header-only CSV columns and block serialization with zero CSV columns. `parse` defaults must still satisfy the current `02`/`07` assertions including their legacy `#intrnl-id` expectations.

- [x] **Infer nested columns safely in `grid-columns.ts` (re-exported by `grid-data.ts`).** Add an optional editor-only `containsStructuredValue` marker when *any* row in a column contains a non-null object or array; examine all rows for editor parsing so a late nested value cannot be overwritten. During the existing inference pass accumulate this flag and numeric-text information per key, rather than repeatedly scanning and allocating `flatMap` arrays per column. Keep Script UI metadata/behavior unchanged. In the adapter set `readonly: true` for that entire column, including mixed scalar/nested values, and `formatValue: (column, row) =>` JSON text for objects/arrays and `String(value ?? "")` otherwise. Keep 0 visible; retain underlying values. This conservative column-level lock is intentional because av-grid's `readonly` is column-level. Avoid creating JSON strings for every row during inference merely to determine width.

- [x] **Create `webview-ui/src/views/grid-editor/GridEditorModel.ts`**, independent of DOM, React and CSS, with injected `postMessage`, a small grid port, and a notification callback for the view. Use mutable `Record<string, any>` parsed rows, `WeakMap<object, string>` and a monotonically increasing counter: `getRowKey(row)` assigns/returns a stable unique string; `newRow(_index)` creates `{}` and assigns its key. Reparsed objects receive new IDs; no row is decorated or copied. Accept `window.initialDocument` and development `appInput.gridInput` as inputs; use `serializeEditorInitialJson` for mock JSON and report its errors, with `isCsv`, `gridColumns` and defaults `withColumns: false`, `delimiter: ","` matching the old model. Install the message listener in the view, not the model; bootstrap has already sent `viewReady` in production. Handle later `isGridEditorChangedCommand` messages, ignore an exact `lastContent` echo, and parse every new outside text. On options change reparse `lastContent` without posting. Successful parse replaces rows/columns, clears error and focus, merges current width/order/visibility for surviving keys, and resets `grid.clearFilters()`, `grid.setSort(undefined)`, `grid.clearFocus()` when the ordered column keys change (B19); use fresh type/format properties, not stale inferred ones. Failed parse keeps last good rows and columns, displays its message, disables all writes and structural actions, and stores the bad text so subsequent options/recovery use it. `Not tabular JSON` is read-only. No columns in CSV also disables add/edit/save-as and all posts. Re-enable on successful recovery. Handle a pending save when new outside content arrives: invalidate its generation and dirty flag before parsing so it cannot overwrite that content.

- [x] **Save once per action.** The grid owns its rows after mount. Call `markDirty` from accepted `onEdit`, `onAddRows`, and `onDeleteRows`; av-grid row actions use grid methods and rely on those callbacks, never schedule a second save. Callbacks reject with `false` when blocked. A microtask reads the *then-current* `grid.getRows()` (add callback precedes insertion and av-grid replaces the array), serializes once with external identity and current format/options, assigns `lastContent` before posting `gridEditorChangedCommand({ content })`, and clears the flag. For example:

  ```ts
  // Before: onDataChanged serializes state rows immediately.
  // After (illustrative; guard generation/disposal and blocked state too):
  markDirty() {
      if (this.dirty) return;
      this.dirty = true;
      queueMicrotask(() => this.save());
  }
  save() {
      if (!this.dirty || this.blocked()) return;
      this.dirty = false;
      const content = serialize(this.grid.getRows(), this.columns, this.format,
          { ...this.csvOptions, identity: "external" });
      this.lastContent = content;
      this.post(gridEditorChangedCommand({ content }));
  }
  ```

  Do not synchronously reparse, infer columns, clone rows or write on every cell callback. Multiple synchronous cell edits in paste/range delete coalesce; separate event-loop actions produce separate host edits. Cancel scheduled work on disposal. `saveAsJson`/`saveAsCsv` serialize all source rows once on demand and post `gridEditorSaveAsCommand({content, format})`; CSV uses current delimiter and current header setting for CSV input, header enabled for JSON input. Do not conflate Save As with a document edit. Ensure an option change following an edit first flushes any pending dirty save before reparsing; otherwise it could discard the edit.

- [x] **Create `webview-ui/src/views/grid-editor/GridEditorView.ts` and `grid-editor.css`.** Import its own CSS and named av-grid exports only; extend kit `View`, construct DOM with `h`, and mount via an exported `mountGridEditor(root: HTMLElement): void`. Use `AVGrid.create(host, options)` with `name: "grid-editor"` (av-grid emits `data-name`), explicit columns, `rows`, `getRowKey`, `newRow`, `editable: true`, `canAddRows: true`, `canDeleteRows: true`, the three callbacks and `onVisibleRowsChange`. Use `grid.setOptions({ editable, canAddRows, canDeleteRows })` to reflect blocked state and also guard callbacks. Hold the grid and `AVGrid.createFilterBar(filterSlot, { grid })`; destroy the independently owned filter bar, grid, kit children, popovers, and listeners on disposal. Give grid host `flex: 1 1 auto; min-height: 0` and definite parent height. Avoid wholesale view rerenders on count/search/edit. Provide a stable JSON-only toolbar slot/callback for US-026; no Edit Columns button is required now.

  The pinned types are `AVGrid.create<R>(container: HTMLElement | string, options: AVGridOptions<R>): AVGrid<R>` and `createFilterBar<R>(container: HTMLElement | string, options: { grid: AVGrid<R>; className?: string; name?: string; clearButton?: boolean; pinned?: readonly string[] }): FilterBar<R>` (`webview-ui/node_modules/av-grid/dist/AVGrid.d.ts`). `getRowKey?: (row: R) => string`, `newRow?: (index: number) => R`, `onEdit?: (edit: CellEditEvent<R>) => void | boolean`, `onAddRows?: (e: AddRowsEvent<R>) => void | boolean`, `onDeleteRows?: (e: DeleteRowsEvent<R>) => void | boolean`, `onVisibleRowsChange?: (rows: readonly R[]) => void` are in `dist/options.d.ts`. `getRows()` and `getVisibleRows()` return `readonly R[]`; `setRows`, `setColumns`, `setSearchString`, `clearFilters`, `setSort(undefined)`, `clearFocus`, `addRow` and `destroy` are public methods in `dist/AVGrid.d.ts`. Do not access av-grid internals.

- [x] **Map columns and handle clears.** Map `{ key: c.key, name: c.key, width: c.width, dataType: c.dataType, hidden: c.hidden, readonly: c.readonly || c.containsStructuredValue, options: c.options, filterType: "options" }`; never use humanized names. `Column.validate?: (column: Column<R>, row: R, value: any) => any`, `sortValue?: (row: R) => any`, and `formatValue?: (column: Column<R>, row: R) => string` are in `dist/types.d.ts`. For numeric text use `sortValue: row => numericTextSortValue(row[c.key])`. Number columns use `validate: (_c, _r, v) => { const n = blankToUndefined(v); return n === null ? undefined : n; }`. Empty string, `undefined`, or `null` clear the cell; valid numbers are written. Whitespace-only or non-numeric text returns `undefined` for a non-blank raw value, which av-grid rejects (`C:/projects/av-grid/src/model/EditingModel.ts:282-292`), keeping the previous value. This is intentional for B10, where the old code wrote `0` or `null`. Boolean columns validate `undefined`, `null`, or `""` to `undefined`, and use av-grid's named `defaultValidate` for other values; Delete clears rather than writing `false`. String columns use av-grid's default validator. Range Delete passes `undefined` (`EditingModel.ts:357`). The grid assigns `undefined` to the row; `JSON.stringify` omits that property and `recordsToCsv` writes an empty field (`C:/projects/av-grid/src/core/csv.ts:39-40`), so no row/key cleanup is needed. US-027 updates `documentation/grid.md`: invalid input is not accepted and the cell keeps its value; clearing a cell removes the property.
- [x] **Toolbar and clipboard.** Give the toolbar controls `data-name` attributes `search`, `row-count`, `csv-options`, `copy-as`, and `save-as` for test-instance checks. Build a title-less bar with `[N rows]` / `[x of y rows]`, updated from `onVisibleRowsChange` and source row count without scanning rows. `TextField` `onInput` calls `grid.setSearchString(value)`; show a clear `IconButton` and Ctrl+F focuses the field. Search filters and highlights via av-grid; it can scan all rows per keystroke, so debounce the grid update (e.g. 150 ms), cancel stale timers on clear/dispose, and keep input immediate. Use `Checkbox`, `Radio`, `TextField`, `PopoverView({ anchor, placement: "bottom-end" })` for CSV-only header and comma, semicolon, tab and Other single-character delimiter. Apply Other only when exactly one valid character (not quote/CR/LF); keep an incomplete entry local and never save while invalid. Use kit `showMenu({ anchor, items, placement: "bottom-end" })` and `IconButton`/icons for Copy as JSON, CSV, formatted HTML and Save as JSON/CSV. Copy uses `grid.getVisibleRows()` and current visible columns in displayed order; JSON preserves full visible row objects, CSV uses `recordsToCsv` and current delimiter. Move/adapt `recordsToTableHTML` and clipboard HTML + TSV fallback from `webview-ui/src/common/utils/formatedRecords.ts` into the new view directory, preserving escaping and `<td>` cells; use theme tokens for any UI styling, and avoid hardcoded colors in copied HTML too. Clipboard actions are on demand and must not post changes. Expose parse errors via `role="alert"`. No document-wide `contextmenu` handler; av-grid's grid menu remains, text fields retain native menu (B21). Do not intercept Ctrl+Z/Ctrl+Y; VS Code document undo/redo returns as outside changes. Keep `handleVSCodeDoubleFocus.ts` and verify focus restoration.

- [x] **Dispatch in `webview-ui/src/main.ts`.** Replace only the grid/json loader entries; leave graph/output on `loadReactView` and keep bootstrap and the focus import:

  ```ts
  // Before
  grid: () => loadReactView(() => import("./components/GridView/GridView")),
  json: () => loadReactView(() => import("./components/GridView/GridView")),
  // After
  grid: () => import("./views/grid-editor/GridEditorView").then(m => m.mountGridEditor),
  json: () => import("./views/grid-editor/GridEditorView").then(m => m.mountGridEditor),
  ```

  `mock-data.ts`, `types.d.ts`, `document-bootstrap.ts` and `react-root.tsx` need no changes. Do not send a second `viewReady` after bootstrap; use mock input in development when no initial document exists.

- [x] **Port `tools/repro-webview/04-grid-model.ts`.** `run.mjs` bundles the entry with webview esbuild for Node ESM; import the DOM-free model directly, inject a fake grid port and a capturing post function, await microtasks. Preserve every current assertion: unique increasing identities across add/growth/shrink/reparse; malformed JSON and CSV retain good rows, block posts, then recover; both non-tabular forms and external object rejected; valid/malformed packed data; CSV edits survive option toggles and outside edits without posts; schema clears filter, focus, sort and comparison; empty CSV blocks add/write. Adapt IDs to `getRowKey`, and test the fake port's public reset calls rather than old internals. Add JSON and header CSV user `#intrnl-id` parse/edit/save/reparse assertions (column visible and value unchanged), plus one post and one serialize for multi-cell edit/range delete and add-before-insert; verify a separate action produces another post. Preserve `02` and `07` unchanged and passing. `03-state-perf.ts` remains for US-027.

## Concerns / Open questions

- **CSS loading:** Vite extracts CSS imported by the dynamically imported view into a separate CSS asset and its generated dynamic-import preloader inserts a stylesheet link before evaluating the chunk. `BaseView.ts:175,193-204` allows `style-src ${cspSource} 'unsafe-inline'`, sets a `media/` base URI and links only entry `manifest["index.html"].css[0]`. The lead must verify the actual generated URL/link and styles in the VS Code webview, including packaged output. If CSP or URL resolution prevents loading, import `./views/grid-editor/grid-editor.css` from `main.ts` or `index.css` instead, remove the view import, rebuild and verify; it then joins the entry stylesheet. av-grid injects its own inline style and CSP already permits it. No host change is planned.
- **100k cost:** Open/reparse performs JSON parsing or CSV strict quote scan + tokenization, row construction, full inference and identity assignment/access, all O(input + rows × columns); CSV width must not use spread. Each edit save necessarily serializes all rows and sends/replaces full document text, O(file size), with no row copies or column inference in the editor save. av-grid itself copies source/display arrays on add and scans/allocates on delete (`C:/projects/av-grid/src/model/StructureModel.ts:84-90,195-220`); filtering/search is O(rows × searchable columns) per applied search, sorting O(rows log rows), and on-demand copy/export O(visible rows × columns). Debouncing bounds search frequency, not its cost. Measure open, keystroke, paste and edit/save latency for both 100k formats; if still freezing, optimize the identified path before acceptance rather than claim virtualization solves serialization. The host still replaces the full text once per action.
- **Upstream gaps, with evidence:** no batched data-change callback among `onEdit`, `onAddRows`, `onDeleteRows` in `C:/projects/av-grid/src/options.ts` (see corresponding declarations in `webview-ui/node_modules/av-grid/dist/options.d.ts:110,180-182`); microtask grouping is the workaround and existing roadmap ask. `defaultValidate` maps blank number to zero and undefined boolean to false (`C:/projects/av-grid/src/gridUtils.ts:522-533`), and whitespace validator results are rejected (`EditingModel.ts:282-292`); use the column validators above and retain the roadmap ask for blank number → undefined. `readonly` is column-wide (`dist/types.d.ts:317`); conservative mixed-column locking protects nested values. Numeric strings sort lexically by default; use the existing numeric sort helper and retain the roadmap ask. No av-grid changes in this task.
- **Identity and legacy behavior:** opt-in external identity is preferable to changing defaults because existing Script UI and CI intentionally strip the reserved key. Explicitly test both paths. Whole-column nested read-only is the safe recommendation for mixed data. Edit Columns is deferred to US-026; do not pretend it is complete.
- **Clipboard keys in VS Code webviews:** a host that delivers clipboard shortcuts through `execCommand` can dispatch the resulting clipboard event at the document selection or `body`, never at av-grid's grid root. The editor handles Ctrl/Meta shortcuts at the grid host while focus is in a grid cell and suppresses duplicate native clipboard events there. Record the underlying document-level event-target gap in the roadmap's av-grid asks: listen on the document while the grid has focus.

## Implementation notes

- Development input infers CSV from `csvData` when `isCsv` is absent; JSON input with `jsonData` stays JSON even when its mock view type is `grid`.
- Search applies after 150 ms while highlighting updates immediately. Custom delimiters are applied only after a valid single character is entered.
- Split av-grid-free column inference and Script UI row helpers into `grid-columns.ts`; `grid-data.ts` re-exports its API for editor and repro compatibility.
- Removed the editor's bottom row-action bar. The toolbar follows the old layout with a flexible spacer, a 200px search field with both icons inside it, and compact token-styled toolbar icons.
- CSV popover controls are locally owned, disposed on close, and a second CSV-button click closes the open popover.
- Added grid-host clipboard shortcut handling for Ctrl/Meta+C/X/V and Shift+Insert, while leaving editable controls and av-grid's programmatic context-menu paths alone.
- The grid stylesheet is imported by the lazy view chunk; the lead should verify Vite's emitted stylesheet URL and packaged webview CSP as listed under Acceptance criteria.
- **Lead changes during verification:**
  - Lint: `newRow` takes no parameter; the view's `update(snapshot)` is `applySnapshot`, because it clashed with `View.update`.
  - **Script UI bundle.** The split into `grid-columns.ts` was not enough. The old React grid (`controls/AVGrid/avGridUtils.ts`,
    `model/CopyPasteModel.ts`) imported av-grid's CSV helpers statically since US-022. av-grid is one ES module, so the
    Script UI still pulled the whole grid (227 KB gzipped instead of 161 KB). `rowsToCsvText` moved to
    `controls/AVGrid/rowsToCsvText.ts`, and the old grid loads it and `csvToRecords` with `import()` on copy and paste.
    The Script UI now fetches av-grid only on the first grid copy or paste (158.9 KB gzipped on load). `02-csv.ts`
    imports `rowsToCsvText` from the new path. Both files go in phase 8.
  - **CRLF echo (host, pre-existing).** On a CRLF file VS Code stores the grid's LF text with CRLF. `GridView.documentChanged`
    compared the result with the LF text it had just sent and echoed the grid's own edit back. The grid then re-parsed
    the whole file and dropped its focused cell after every edit. Measured with `tools/repro/sample.grid.json` (CRLF in
    a Windows checkout): before the fix the counts were 1 / 1 / 0, the specified counts are 0 / 1 / 0. The fix:
    `src/web-view/GridView.ts` ignores a change that differs only in line ends (`sameIgnoringLineEnds`). CRLF files stay
    CRLF on disk.
- **The clipboard in a VS Code webview (verified, av-grid ask).** Ctrl+C / X / V reach a webview as
  `document.execCommand(...)` from the workbench. Chromium dispatches that clipboard event at the node that holds the
  document selection, or at `<body>`. av-grid's cells are `user-select: none`, so the event never reached the grid (its
  target was a stale caret in the search field, or `BODY`). The grid host now takes these keys itself through av-grid's
  public `getSelectionText` / `cut` / `paste` and `navigator.clipboard`. This is the av-grid ask: listen on the
  document while the grid has focus.

## Acceptance criteria

The lead runs these after implementation; this planning run executes no Vite, npm, subprocesses, builds or checks.

- [x] `node tools/repro-webview/run.mjs 02-csv.ts`, `04-grid-model.ts`, and `07-grid-data.ts` pass, preserving all prior assertions and adding the checks above. Run the remaining CI commands in `.github/workflows/ci.yml`, including root compile, webview build/lint and protocol/headless repros. Run `node tools/repro-webview/06-bundle-sizes.mjs` after build and inspect the manifest/network: grid and json load no React chunk; graph/output still do.
- [x] In the isolated VS Code test instance on copies of JSON and CSV fixtures, exercise every EPIC-007 parity row covered here: sort ascending/descending/none including numeric strings; filters and filter bar; resize/reorder; text, number and boolean edits, Enter movement, blank and range Delete, nested values read-only and JSON text, 0 display/search; clipboard empty cell, Excel TSV, tiling and paste expansion; add/delete via av-grid affordances, keys and context menu, one document edit per action; undo/redo outside text inputs; header/delimiter options and outside changes; search, Ctrl+F, highlight and clear; counts; visible-row copy JSON/CSV/formatted HTML; both Save As formats; native input context menu and grid menu; keyboard navigation; focus after VS Code refocus; two editors on the same file; schema reset; malformed, non-tabular, ragged, header-only and empty inputs with recovery and no unwanted write. Include literal `#intrnl-id` in JSON and CSV; reopen and confirm round trip. Check Edit Columns only in US-026.
- [x] Generate 100k-row JSON and CSV fixtures into gitignored `tools/repro-webview/out/epic7-ws/`, then run the lead-owned timing tool for each absolute fixture copy: `DEV_INSTANCE=epic7 DEV_CDP_PORT=9433 DEV_INSPECT_PORT=9434 node tools/repro-webview/08-grid-timing.mjs <absolute copy of a 100k file>`. Record its open, edit, 3x3 range-delete and 1000x2 paste latency and `gridEditor.changed` post count per action; also check search responsiveness. It finds cells by leaf text, so the new grid must render cell text as leaf text nodes (as av-grid does). No freezing or repeated posts. Check Dark+, Light+ and High Contrast including lazy stylesheet loading and focus outline. Run graph and Script UI JS/Python/PowerShell demos for regressions. Stop the isolated instance when done. Lead records results in EPIC-007.

## Verification (lead, 2026-12-05)

- Build, lint (0 errors; no warnings in the new files), `02-csv.ts`, `04-grid-model.ts`, `07-grid-data.ts`, `npm run compile`,
  `tools/protocol-check.mjs`, `tools/repro/ci.mjs` pass. Bundle: grid editor 157.6 → 84.2 KB gzipped and vanilla (no
  React chunk); Script UI 161.4 → 158.9 KB (+102.5 KB later: the date picker and av-grid on the first grid copy or
  paste); graph 140.9 → 140.8 KB.
- The lazy view stylesheet (`GridEditorView-*.css`) is linked by Vite next to the entry stylesheet and loads under the
  webview CSP. No fallback needed.
- Test instance (`DEV_INSTANCE=epic7`), real CDP mouse and keyboard input into the webview, copies of the fixtures plus a
  feature file with booleans, numeric text, arrays and a user `#intrnl-id` column:
  - editing: number edit saved as a number; blank → property removed (B10); garbage rejected and the old value kept;
    boolean Space toggles, Delete removes the property; nested values shown as JSON and read-only (B9);
    `#intrnl-id` edited and saved unchanged;
  - sort and search: `code` sorts as 9, 10, 100 (B18); Ctrl+F and search highlight, `[1 of 3 rows]`, clear button;
  - filters and columns: the funnel (Alt+↓) gives `[1 of 3 rows]` with a chip in the filter bar; column resize;
  - clipboard: an empty cell copies "" (B17); range TSV, Ctrl+Shift+C with headers; a 4-row TSV paste writes numbers
    and adds rows in one change;
  - context menus: the grid menu shows Copy / Copy as / Paste / Insert / Add / Delete; the search input shows VS Code's
    native Cut / Copy / Paste (B21);
  - undo / redo: Ctrl+Z / Ctrl+Y go through VS Code's document undo and the grid follows;
  - CSV: the header toggle and `;` re-parse the current text without writing (B1); an edit saves with the header;
  - outside changes and two editors: an outside edit adds a column (B4); two editors on one file see each other's edits;
  - error states: malformed JSON shows the error, keeps the rows, writes nothing, then recovers; non-tabular JSON is
    read-only; an empty CSV is read-only; a ragged CSV shows all columns;
  - copy and save: Copy as JSON / CSV / formatted; Save as CSV writes the header;
  - keyboard and focus: Ctrl+End; the focused cell comes back after the Explorer took focus;
  - themes: Light+, High Contrast (contrast-border selection) and Dark+.
- Not automatable: column **reorder** is av-grid's native HTML5 drag; CDP mouse input starts a native drag that wedges the
  instance. Left to av-grid's own tests and a manual check.
- 100k rows (`08-grid-timing.mjs`): JSON open 971 ms, edit 1053 ms, range delete 1007 ms, paste 947 ms; CSV open
  371 ms, edit 195 ms, range delete 180 ms, paste 197 ms; one document change per action. The webview blocks for 59 ms on
  a 100k JSON edit (one serialize). The rest of the JSON latency is the host replacing a 19 MB document; the React
  editor had the same cost. A search over 100k rows gave no long task.
- Grid sync repros (`grid-open` / `grid-count` / `grid-webview-edit` / `grid-edit` / `grid-save`): 0 / 1 / 0 after the
  CRLF fix. `window-grid-twice`: two distinct untitled `Report` grids. Python `ui_window_show_grid.py` opens 10k rows in
  the new editor. Graph view renders. Script UI output grid copy (cell and range) works through the on-demand import.

## Files changed

- `webview-ui/src/grid-data.ts` and `webview-ui/src/grid-columns.ts` — content pipeline, opt-in external identity, av-grid-free column inference and Script UI row helpers.
- `webview-ui/src/views/grid-editor/GridEditorModel.ts`, `GridEditorView.ts`, `grid-editor.css` and a local formatted-copy helper — new editor.
- `webview-ui/src/components/useGridData.ts`, `webview-ui/src/components/OutputView/Commands/CommandGridInput.tsx` — Script UI imports use the av-grid-free helpers.
- `webview-ui/src/main.ts` — lazy dispatch; `webview-ui/src/index.css` only if lazy CSS fallback is required.
- `tools/repro-webview/04-grid-model.ts` — headless port and regression scenarios.
- `webview-ui/src/controls/AVGrid/rowsToCsvText.ts` (new), `avGridUtils.ts`, `model/CopyPasteModel.ts`, `tools/repro-webview/02-csv.ts` — the old grid loads av-grid on demand (lead change, see Implementation notes).
- `src/web-view/GridView.ts` — no echo of the grid's own edit on CRLF files (lead change).
- `doc/agents-common.md` — one sentence about `grid-columns.ts`.
- `tools/repro-webview/08-grid-timing.mjs` (new, lead) — 100k open / edit / delete / paste timing in the test instance.

## Files with no changes

`src/web-view/BaseView.ts`, `shared_internal/grid-editor-commands.ts`, `webview-ui/src/document-bootstrap.ts`, `react-root.tsx`, `mock-data.ts`, `types.d.ts`, `handleVSCodeDoubleFocus.ts`, `theme.css`, `ui/*`, old `components/GridView/*`, `controls/AVGrid/*`, `common/utils/formatedRecords.ts`, `07-grid-data.ts`, `03-state-perf.ts`, `run.mjs`, `documentation/grid.md`, and av-grid itself. US-027 owns cleanup and documentation; phase 8 owns Script UI grids. No protocol, library, demo, dependency or package-version change.
