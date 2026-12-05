# US-031: Grid input and select record on av-grid

## Goal

Implement `input.grid` and `input.selectRecord` for [EPIC-009](../../epics/EPIC-009.md), after US-029 and US-030. Port [migration G4 and G5](../../reviews/webview-migration.md), preserve the protocol and published libraries, and verify [B15 and B22](../../reviews/webview.md) in the isolated test instance. B15's repro is `input.grid` with `result` and no `columns`; B22's repro is a select-record dialog with no buttons and a column filter. No new framework, unit tests, test framework, or commit.

## Background

US-029's `webview-ui/src/views/output/OutputModel.ts` owns per-command-ID state; `entry-types.ts` defines `EntryView` and `EntryContext` with `sendReply`, `replayMessage`, `updateEntry`, `getState`, `setState` and `rowHeightChanged`. `entry-factories.ts` registers entries in the `entryFactories` map. `EntryHost.ts` owns `[data-output-entry]`, `data-command` and `data-command-id`; `OutputListView.ts` mounts and releases virtualized entries. US-030's [reviewed plan](../US-030-output-inputs/README.md) supplies `DialogFrame.ts` on `EntryFrame.ts`: reuse its buttons area and answered state, and the `EntryFrame` header for titles and search. Replace the temporary grid-input factories and remove the placeholder when no longer used.

The references are `webview-ui/src/components/OutputView/Commands/CommandGridInput.tsx`, `CommandSelectRecordView.tsx`, `useGridSearchHeight.ts` and `webview-ui/src/components/useGridData.ts`. Grid input initializes rows once from `result`, uses a 300 px host, disables filtering, permits editing and, unless `editOnly`, row insertion/deletion. Its default button is `Proceed`. Select record uses row clicks for single selection and checkboxes for multiple; its required default is `!Select`, and an optional button can submit without selection. Search filters and highlights rows (`webview-ui/src/controls/AVGrid/avGridUtils.ts`); while search is nonempty the wrapper height is frozen at its pre-search height and restored on clear; the grid otherwise grows to 400 px. Both update the displayed command with `resultButton`, and replay a copy with `result` and `resultButton`. Selection updates the displayed select-record result before submission. Preserve an absent result versus an empty array where the current reply does so.

`shared/commands/input-grid.ts`, `input-selectRecord.ts` and `output-grid.ts` define the unchanged wire fields. `webview-ui/src/grid-columns.ts` provides normalization, inference and metadata, but `getScriptGridData`, `assignRowIds` and `removeIdColumn` inject or strip `#intrnl-id`; they cannot be used unchanged for external identity. `grid-data.ts` re-exports them. The grid editor's `GridEditorModel.ts` uses a `WeakMap` for keys, and `GridEditorView.ts` maps columns and installs the clipboard workaround. av-grid's `options.d.ts` and `C:/projects/av-grid/src/` expose `AVGrid.create`, edit/row callbacks, focus, selection, scroll, search and filters; callbacks for edits and structural changes run before the grid mutates its own rows. av-grid has no selection-readonly option. Its `searchString` filters as well as highlights; `highlightString` highlights without filtering.

The JS, Python and PowerShell grid-input and select-record demos exercise these commands. `tools/repro/compat/` uses published libraries but its existing fixtures exercise confirm, not grids; also run dedicated grid scenarios against the current libraries. `tools/dev-instance/script-ui.mjs` currently finds React grid cells and selection by class and geometry. `eval.mjs` only sends `Runtime.evaluate`; evaluating JavaScript in a webview is not CDP input.

## Implementation plan

- [x] Add `webview-ui/src/views/output/GridInputEntryView.ts` and `SelectRecordEntryView.ts`, with any shared mapping/lifecycle module and token-based CSS under `webview-ui/src/views/output/`. Register them in the `entryFactories` map in `entry-factories.ts`, replacing `input.grid` and `input.selectRecord` placeholders; remove the temporary placeholder once unused. Implement `mount`, `update`, `dispose` using `EntryContext`; reuse US-030's `DialogFrame.ts` for the buttons area and answered state, built on `EntryFrame.ts`, whose header holds the title and, for select record, the search field as in `OutputDialogHeader`. Preserve styled titles, button parsing, required hint `Select record to proceed.`, and the displayed selected button. Use named imports from `av-grid` only; follow the grid editor's column mapping for supplied title, width, type, `options`, hidden and readonly, including empty-column validation workaround. With no supplied columns infer from `result` or `records` (B15). Keep the input grid host fixed at 300 px and nonfiltering. For select record use `growToHeight: "400px"` as `GridEntryView.ts` does; when search becomes nonempty pin the host to its current height, and clear the pin when search clears. The measured output row follows the resulting size through the list's ResizeObserver; do not calculate row heights manually. Preserve Ctrl+F, clear search, filtering and highlighting.

  ```ts
  // Before: CommandGridInput.tsx / CommandSelectRecordView.tsx
  <AVGrid rows={state.rows} editRow={readonly ? undefined : model.editRow} />
  // After: GridInputEntryView.ts (schematic; use actual entry/frame APIs)
  AVGrid.create(host, { rows: state.rows, columns, getRowKey: state.getRowKey,
      editable: !answered, canAddRows: !answered && !editOnly,
      canDeleteRows: !answered && !editOnly, disableFiltering: true });
  ```

- [x] In `webview-ui/src/grid-columns.ts`, add an external-identity script-grid path using `normalizeScriptRows`, `inferColumns(..., "external")` and `applyMetadata(..., false)`, leaving existing React callers and their helpers unchanged. Copy each incoming row once; assign stable keys in a per-entry `WeakMap` with a counter, including new rows, as `GridEditorModel.ts` does. Store that map, counter and row objects in entry model state, not in the view. A shallow `{ ...row }` reply copy has no generated internal field; preserve an actual user-supplied `#intrnl-id` property, rather than discarding user data. This is the only intentional improvement to the legacy collision; ordinary replies remain identical. Handle packed data as the existing normalizer does. Do not mutate incoming messages.

  ```ts
  // Before: getScriptGridData / removeIdColumn inject then strip #intrnl-id
  const assigned = assignRowIds(removeIdColumn(sourceRows) ?? []);
  // After: external identity, no generated property on the row
  const rows = normalizeScriptRows(value).map(row => ({ ...row }));
  const columns = applyMetadata(inferColumns(rows, false, false, [], "external"), supplied, false);
  // getRowKey assigns keys in the entry-owned WeakMap; reply uses rows.map(row => ({ ...row })).
  ```

- [x] Keep edited rows, selection keys, focus, search, frozen height, grid scroll top/left and any sort/filter state in `EntryContext.getState/setState` per command ID. Initialize once, not on every same-ID `update`; retain through row unmount/remount and same-ID answered replacement. Dispose listeners and `AVGrid.destroy()` on unmount; recreate with saved rows/keys/options, restore scroll after paint, and prevent delayed callbacks from reaching a recycled entry. For `onEdit`, `onAddRows` and `onDeleteRows`, account for their pre-mutation timing: collect the final `grid.getRows()` after the operation (coalesce a microtask, as the editor does), before disposal or submission; assign keys to event rows before insertion. Keep cell edits and row additions/deletions in the model, including paste that adds rows. Commit a pending editor before answering, and avoid duplicate replies.

- [x] Single selection uses `onCellClick` to set exactly one row key; multiple uses `selectColumn` and `onSelectionChange`. Derive selected copies in original row order, including selected rows hidden by search/filter. Mirror the current selection into the local command's `data.result` through `context.updateEntry`, without sending a reply until a button click. A button click updates the local command with `resultButton` and replays the original message with `data.resultButton` and copied rows via `context.replayMessage`; preserve `undefined` where no selection existed, and return `[]` where selection was explicitly cleared. Grid input always replies with copies of the current edited rows. Use the frame's button logic so `!` is a required directive and the returned label has no `!`.

  ```ts
  // Before: CommandSelectRecordView.tsx
  updateMessage({ ...item, data: { ...item.data, resultButton: button } });
  replayMessage({ ...item, data: { ...item.data, resultButton: button, result: removeIdColumn(item.data?.result) } });
  // After: equivalent wire message, rows already have external keys
  context.updateEntry({ ...item, data: { ...item.data, resultButton: button } });
  context.replayMessage({ ...item, data: { ...item.data, resultButton: button, result: selectedRows?.map(row => ({ ...row })) } });
  ```

- [x] After an answer, disable edits, row mutation, and further replies; for multiple selection hide the checkbox column with `selectColumn: false` while retaining selected keys and highlight. Guard single clicks and selection callbacks too; restore the stored keys if a late callback changes them. Keep browsing/copy available. Recreate or update the grid when answered; never rely only on a visual disabled state. Put any new upstream gaps in `doc/roadmap.md` under “av-grid asks”, not in av-grid.

- [x] Resolve B22: retain `!Select` (visible/returned `Select`) to preserve scripts; enable select-record column filters and preserve the header search's row filtering and highlighting with av-grid `searchString`, as in `GridEntryView.ts`. Preserve column filter state in entry state. Update both default-button statements and the search/filter wording in `documentation/api.md` to describe search filtering and separate column filters. Enabling column filters is the deliberate enhancement; no wire change.

  ```ts
  // Before: CommandSelectRecordView.tsx
  <AVGrid searchString={search} disableFiltering />
  // After: av-grid filters and highlights search matches, with header filters enabled
  AVGrid.create(host, { rows, columns, searchString: search, disableFiltering: false });
  ```

- [x] Reuse `webview-ui/src/grid-clipboard.ts` `installGridClipboard` for both input grids; the output grid and both grid-editor views already import this shared helper. Dispose it with each instance. Preserve Ctrl/Meta+C/X/V, Ctrl/Meta+Shift+C headers, Shift+Insert, and editable input exclusions. Read-only grids must reject cut/paste mutations; selection copy remains available.

- [x] Extend US-029/030's DOM contract and `tools/dev-instance/script-ui.mjs`: `EntryHost` owns `[data-output-entry][data-command][data-command-id]`; each entry view sets `data-entry-state="open|answered"` on its own root inside the host and supplies `[data-entry-buttons]`, as in US-030. Find the open dialog via `[data-output-entry] [data-entry-state]`, also tolerating state on the host itself. Add a view-owned `[data-entry-grid]` with `data-grid-kind="input"` or `"select-record"` and `data-grid-multiple="true|false"`. Mark the actual av-grid scroll element with `data-grid-scroll`; identify rendered data cells/row keys and checkbox selection using av-grid's actual DOM (add stable view-owned attributes or a small adapter if necessary, without modifying av-grid). `answer --record <cell-text> --button <label>` must page through virtualized rows, require one exact cell match, select via the row or checkbox as appropriate, verify selection, restore scroll and then submit; preserve missing/ambiguous errors, timeout, separate panels and other US-030 answer options. Document the attributes, selection semantics and grid-input cell access in `tools/dev-instance/README.md`.

- [x] `tools/dev-instance/eval.mjs` currently supports only `Runtime.evaluate`. Extend its `eval` command and `tools/dev-instance/index.mjs` help with a narrowly defined CDP input mode, e.g. `eval --target vscode-webview --cdp Input.insertText --params '{"text":"Ada"}'` and the analogous `Input.dispatchKeyEvent`; parse JSON as data, restrict methods to these two, send through the selected target's CDP client and report errors. Keep existing eval behavior. Document PowerShell quoting and target selection in `tools/dev-instance/README.md`. Claude first uses ordinary `eval` to focus a real grid cell, then this mode to send actual CDP input; DOM assignment or synthetic `KeyboardEvent` is not an adequate typing check.

  ```js
  // Before: eval.mjs always evaluates JavaScript in the target
  await cdp.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  // After: an explicit input mode sends CDP, ordinary eval remains unchanged
  await cdp.send(method, JSON.parse(params)); // method restricted to Input.insertText / Input.dispatchKeyEvent
  ```

## Concerns

- Reuse US-030's `DialogFrame.ts` and `EntryFrame.ts` rather than introducing a parallel dialog; the EPIC-009 decisions remain authoritative.
- Grid callbacks precede mutation and a focused editor may have uncommitted text. Synchronize before answer and unmount; test pasted multirow data and row deletion across virtualization. Keys must remain stable when sorting/filtering and on remount; never strip a real `#intrnl-id`.
- Preserve absent versus empty selection and optional-button behavior. Readonly must survive keyboard, checkbox, paste and late callbacks. Search height and saved scroll need to survive remount without stale DOM references.
- av-grid may render virtualized cells differently from its legacy predecessor; inspect its actual DOM and verify row targeting, duplicate cell text and offscreen selections. `eval` currently cannot issue CDP input, so the explicit input mode is part of this task, not an assumption about JavaScript evaluation.

## Acceptance criteria

Claude runs the checks below; Codex does not run builds or processes. Use the isolated Windows test instance (`DEV_INSTANCE=epic9`, CDP 9453, inspector 9454), local libraries as described in `tools/dev-instance/README.md`, and stop it afterward.

- [ ] `npm run compile`; in `webview-ui`, `npm run build` and `npm run lint`. Run `node tools/repro-webview/06-bundle-sizes.mjs` after build and record entry, Script UI startup, grid editor and total sizes against EPIC-009's baseline; av-grid's shared startup chunk is expected.
- [ ] Run `demo/components/ui.dialog.gridInput.ts`, `python_demo/components/ui_dialog_grid_input.py`, `powershell_demo/components/dialog_gridInput.ps1`; answer every dialog with `answer --button` and inspect the printed results. Verify explicit and inferred columns (B15), readonly/hidden and options, edits, add/delete, `editOnly`, empty and populated inputs, custom/default buttons and correct `resultButton`. Check that reply rows are copies with no generated internal IDs, including a user `#intrnl-id` round trip.
- [ ] Run `demo/components/ui.dialog.selectRecord.ts`, `python_demo/components/ui_dialog_select_record.py`, `powershell_demo/components/dialog_select_record.ps1`, covering single and multiple selection in each. Use `answer --record <unique-cell-text> --button <label>`; for multiple, select additional records through the UI and verify all returned copies, order, optional cancel with no selection, required default `Select`, custom buttons, search filtering/highlighting and clear, column filtering and B22 documentation. Verify tool errors for absent and ambiguous text and offscreen matching.
- [ ] On grid input focus a cell with `node tools/dev-instance/index.mjs eval --target vscode-webview '<focus expression>'`, then use the new `eval --cdp Input.insertText` and `Input.dispatchKeyEvent` mode to type, commit, select an `options` dropdown value, and paste a known tab/newline range via Ctrl+V (also Shift+Insert). Set the clipboard in the webview, dispatch real key down/up with the appropriate modifiers, and inspect the edited cells and reply: typed text, dropdown choice and pasted values must appear in the correct rows and columns, including newly added rows. Verify Ctrl/Meta+C/X/V and editable-target exclusions in the grid editor, output grid and both input grids. This explicitly rechecks EPIC-007's React-grid CDP typing/paste limitation.
- [ ] Scroll the outer virtualized output away and back during editing and selection; verify rows, selected records, search, filter, focus and both scroll axes restore, and answered entries cannot be edited, pasted into or reselected by mouse or keyboard. Test same-ID update, clear, remount and no duplicate reply; verify measured heights and search-height freeze.
- [ ] Follow `tools/repro/compat/README.md`: run all three published-library fixtures in the test instance, answer their confirms and check completion markers; also run its host `e2e.js` checks and inspect completion/exit codes. These fixtures do not themselves cover grids.
- [ ] Use the agent `panel.push` to send `input.selectRecord`, answer it through the panel, and verify `dialogResult(id)` returns the selected copies and button. Check Dark+, Light+ and High Contrast, focus and readable controls. Verify the stable DOM contract and dev-instance README instructions, including a separate panel and Windows paths with spaces/non-ASCII.

## Files changed

- `webview-ui/src/views/output/GridInputEntryView.ts`, `SelectRecordEntryView.ts`, shared grid mapping/lifecycle and CSS as needed; `entry-factories.ts` and removal of the temporary entry. Reuse `DialogFrame.ts`, `EntryFrame.ts` and `EntryContext`.
- `webview-ui/src/grid-columns.ts`: external-identity script-grid path.
- `tools/dev-instance/script-ui.mjs`, `eval.mjs`, `index.mjs`, `README.md`; `documentation/api.md` for B22. `doc/roadmap.md` only if a new av-grid gap is found.
- **No changes:** `webview-ui/src/grid-clipboard.ts`, grid-editor clipboard imports, `shared/commands/`, `shared/ViewMessage.ts`, protocol version, host and agent code, JS/Python/PowerShell libraries and demos, `webview-ui/src/grid-data.ts` unless an existing re-export needs adjustment, legacy React files until US-032, compat fixtures, av-grid and its source. No new test framework or unit tests.

## Implementation notes

- Script-grid row identity lives in a per-entry WeakMap and counter, leaving a user-supplied #intrnl-id property intact in replies.
- av-grid exposes the selection, filter, sort, scroll and cell APIs needed here. Rendered cell and checkbox row-key attributes are attached by a view-owned MutationObserver; no av-grid files were changed.
- Builds, lint, demos, compat, CDP and test-instance checks were not run, as directed; Claude will run the listed acceptance checks.

## Verification (Claude, 2026-12-06)

Fixes made during verification:
- `SelectRecordEntryView` passed `readonly` to av-grid, which has no such grid option (three type errors): removed; the
  select-record grid is created with `editable: false`, and after the answer the checkbox column is hidden and the
  selection callbacks are guarded, as planned.
- The select-record host had a fixed 400 px height in `script-grids.css`, so a three-row grid sat in a mostly empty box:
  `height: auto`, with av-grid's `growToHeight: "400px"` and `whiteSpaceY: 0` (a search still pins the height inline).
- Tooling (`answer --record`): the matched row's position is kept inside the scrolled content, so it stays valid while
  the search scrolls on to check for duplicates (it failed on the 300-row Windows services list); an answered entry
  that the list has already virtualized away counts as settled (it reported a timeout although the answer was taken).

Checks:
- Build, lint (0 errors), every `ci.yml` step except the installs: pass. Bundle: Script UI 96.2 KB gz, grid editor
  89.2 KB, entry 4.6 KB, all assets 105.1 KB gz in 7 files.
- Python `ui_dialog_select_record.py` with real mouse input: a row click selects Jane Smith, Select replies
  `[{'id': 2, 'name': 'Jane Smith', 'age': 25}]`; multiple: two checkbox cells and the styled `!OK` reply John Doe and
  Alice Johnson in record order. After the answer the checkbox column is gone and the selection stays highlighted.
- Grid input with real input (CDP mouse and keys through the workbench, as a user types): Enter, typing "Ada Lovelace",
  Enter; the number cell (36); the `options` cell opens its list and takes "User"; Ctrl+V of a two-row TSV from the
  system clipboard into a new row fills it and adds a row. The reply: three rows, numbers as numbers, no internal ids.
  EPIC-007's "typing and paste do not reach the grid under CDP input" does not happen with the vanilla grid.
- `editOnly`: no add-row line, hidden `hiddenId` column not shown and returned, read-only columns kept. After the answer,
  typing and Ctrl+V into the grid change nothing.
- PowerShell `dialog_select_record.ps1` (300 services, single and multiple) and `dialog_gridInput.ps1`; Python
  `ui_dialog_grid_input.py`: driven to `exit code 0` with `answer --record` / `--button`.
- Current JS library (scratch script): select record and a grid input without `columns` (B15: columns from `result`).
  Old libraries: npm 1.0.7, PyPI 1.0.7 and PowerShell 1.0.1 select record and grid input return the expected copies.
- Agent: `panel.push` of a multiple select record, answered with `answer --record`, `dialogResult` returns the copy and
  `Select`.
- Clipboard: Ctrl+C in an output grid puts the cell on the system clipboard; the grid editor still copies after the
  helper moved (`zero.grid.json`, read only).
- B22: `documentation/api.md` says `!Select` (shown and returned as `Select`), header search filters and highlights,
  column filters are separate.
- Themes: Dark Modern and Light+ (select record with the checkbox column, grid input with an options cell and a boolean).
