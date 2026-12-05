# US-006: Zero is displayed; long logs and big pastes stay fast

Epic: [EPIC-001](../../epics/EPIC-001.md). Scope: [webview review](../../reviews/webview.md) B7, B8 and interim R5. Implement after US-005, in the current React webview; the framework-free rewrite is later.

## Goal

Display and search numeric zero correctly, and remove the growth-dependent draft scans and freezing that make long output streams and large grid pastes slow. Preserve existing commands, results and grid-editor data-loss fixes.

## Background

`formatDispayValue` treats `0` as falsy, so `DataCell` displays it as blank and `filterRows` cannot find it. `TOneState.update` uses Immer `produce` with auto-freeze. `OutputViewModel.onWindowMessage` searches and updates an ever-growing draft array for every message. `GridViewModel.editRow` searches a draft of all rows for each pasted cell; `CopyPasteModel.pasteFromClipboard` invokes it once per cell and calls `dataChanged` after the loop. Review B8's `03-state-perf.ts` reproduces those old algorithms directly, rather than calling the models.

US-005 is a prerequisite and changes `GridViewModel.ts` and `useGridData.ts`: it owns current document text, column recomputation, monotonic `maxRowId` and non-tabular JSON handling. Apply the changes below by method name on top of that work; preserve its reload, save and error behavior. No protocol change is needed: `ViewMessage.commandId` is the correlation key for existing libraries, while `gridEditor.changed` still carries document content in both directions.

## Implementation plan

- [x] **`webview-ui/src/controls/AVGrid/avGridUtils.ts`**: keep the existing null/undefined guard, date handling and non-text formats. In the text branch replace the truthiness guard with unconditional string conversion after the date case:

  ```ts
  // Before
  if (value || typeof value === "boolean") return value.toString();
  // After
  return value.toString();
  ```

  Thus `0`, `false`, `""`, arrays and objects retain their ordinary `toString` behavior. `searchStringMatch` already calls this formatter and lowercases its result; `"0"` is truthy, so it needs no separate search algorithm change. Verify `filterRows` explicitly, including zero alongside `false`, null and empty strings.

- [x] **`webview-ui/src/common/classes/state.ts`**: add an optional per-instance auto-freeze setting, defaulting to the current behavior. Do not call global `setAutoFreeze(false)`: unrelated states and grid-input still use their existing Immer semantics. For example:

  ```ts
  // Before: import { produce } from 'immer';
  // After:  import { Immer } from 'immer';
  // In TOneState:
  private readonly immer: Immer;
  constructor(defaultState: T, autoFreeze = true) {
      this.defaultState = defaultState;
      this.immer = new Immer({ autoFreeze });
      this.store = create<T>(() => defaultState);
  }
  // In update, replace produce(...) with this.immer.produce(...).
  ```

  Retain `set`, `use`, `clear` and `subscribe` semantics. Only the grid-editor state below opts out. Output's large collection is kept outside Immer entirely; small output UI state continues to use the default.

- [x] **`webview-ui/src/components/OutputView/OutputView.tsx`**: remove `items` from `defaultOutputViewState`; add `itemsVersion: 0`. Give `OutputViewModel` a mutable `items: ViewMessage[] = []` and a private `Map<string, number>` index. Export the class for the headless repro; keep the existing singleton and default component export. Centralize insertion/replacement and notification:

  ```ts
  // Before: state.update(s => { const i = s.items.findIndex(...); ... });
  // After, inside OutputViewModel:
  private putMessage = (message: ViewMessage, appendIfMissing = true) => {
      const index = this.itemIndex.get(message.commandId);
      if (index !== undefined) this.items[index] = message;
      else if (appendIfMissing) {
          this.itemIndex.set(message.commandId, this.items.length);
          this.items.push(message);
      } else return;
      this.state.update(s => { s.itemsVersion++; });
  };
  ```

  Use `putMessage(message)` in the default message branch, retaining the existing grid-command, response-handler, ping, clear and script start/stop routing. Use `putMessage(message, false)` for `updateMessage`, whose existing map operation does not append unknown IDs. Use `putMessage` for the missing-`vscode` replay error with its generated ID. In `clearConsole`, replace the items array with `[]`, clear the index and component-state map, reset `itemsState` and increment `itemsVersion` in the small state update. Do not reset the version to zero. Pass `items={model.items}` and `itemsVersion={state.itemsVersion}` to `OutputItemList`. A new root state object from `state.update` makes Zustand notify `model.state.use()` and rerender `OutputView`; the version tells the list that the same mutable array changed. Keep replacement messages as new objects, not in-place mutation of existing message/data objects.

- [x] **`webview-ui/src/components/OutputView/OutputItemList.tsx`**: add `itemsVersion: number` to props. The existing `oldProps.items !== props.items` misses in-place changes and old props share the mutated length. Track the last observed count separately and compare versions:

  ```ts
  // Before: if (this.oldProps?.items !== props.items) { ...
  // After (initialize lastItemCount = 0 on the model):
  if (!this.oldProps || this.oldProps.itemsVersion !== props.itemsVersion) {
      const grew = props.items.length > this.lastItemCount;
      this.lastItemCount = props.items.length;
      this.rowHeights.length = props.items.length;
      this.updateRowHeight();
      this.gridModel?.update({ all: true });
      if (this.oldProps && grew) this.scrollDown();
  }
  ```

  Include `props.itemsVersion` in `renderCell`'s `useCallback` dependencies, so `RenderGrid` receives a fresh callback for replacement as well as append/clear. Preserve row-index keys and height recalculation; a reused `commandId` replaces its row without increasing count or scrolling. Clear must shrink heights and a subsequent append must scroll normally.

- [x] **`webview-ui/src/components/GridView/GridViewModel.ts`**, on top of US-005: instantiate the exported singleton with `new TGlobalState(defaultGridViewState, false)`. This per-instance Immer setting prevents subsequent small-state updates, row insertion and reload from freezing the rows. Maintain a private map from row key to row plus the array reference from which it was built. Rebuild lazily whenever `state.get().rows` differs from that reference; this covers `updateGridData`, `updateGridDataFromContent`, `onAddRows`, `onDeleteRows` and `onUpdateRows`, including any US-005 changes, without altering their data logic or `maxRowId`. The map must hold the actual current row objects, not draft proxies. Implement `editRow` as:

  ```ts
  // Before: this.state.update(s => { const row = s.rows.find(...); ... });
  // After (ensureRowIndex rebuilds Map(getRowKey(row), row) when array changed):
  const state = this.state.get();
  this.ensureRowIndex(state.rows);
  const row = this.rowIndex.get(rowKey);
  if (!row) return;
  row[columnKey] = value;
  const rows = state.rows.slice();
  this.indexedRows = rows; // map entries still point to these same row objects
  this.state.set({ ...state, rows });
  ```

  `ensureRowIndex` must build a fresh `Map<string, any>` from every row using `getRowKey`, then set `indexedRows` to the input array. US-005's unique row IDs remain authoritative. A fresh array/root object per edit makes Zustand notify the grid and gives `RowsModel`/React effects a changed `rows` reference; row objects stay mutable, including rows returned by `onAddRows` during a paste expansion. No serialization is added to `editRow`: existing `onDataChanged` still runs after the paste. Verify the 200 array copies are within the target; if not, batch array publication at the existing paste boundary while retaining immediate single-edit notifications and synchronous `onDataChanged` visibility.

- [x] **`tools/repro-webview/run.mjs`**: support the exact root-level basename commands below. Resolve a bare entry name against the runner's directory using `fileURLToPath(import.meta.url)`/`path.dirname`; retain support for explicit paths resolved from `process.cwd()`. Keep esbuild output under the repository `out` directory using a path derived from the runner, and use path APIs (not shell string concatenation) for spaces and non-ASCII paths.

  ```js
  // Before: const entry = process.argv[2];
  // After: resolve bare names relative to the runner, explicit paths relative to cwd.
  ```

- [x] **`tools/repro-webview/01-display-and-parse.ts`**: retain existing observations, and add a `filterRows` check with numeric `0`, `5`, `false`, null and `""`, searching `"0"`; print the matching row labels. Rename the misleading B1 display heading to B7. Expected `formatDispayValue(0)` is `"0"` and only the zero row matches.

- [x] **`tools/repro-webview/03-state-perf.ts`**: replace the copied old draft algorithms with calls to the actual exported `OutputViewModel.onWindowMessage` and `gridViewModel.editRow`. Stub `window.vscode.postMessage` and `window.appInput` before dynamic imports as needed; construct a fresh output model using its real small default-state shape and `TGlobalState`, or export a factory for that purpose. Warm up outside timed sections. Time 2,000, 5,000 and 10,000 distinct messages; verify count/order and same-ID replacement, no append on unknown `updateMessage`, clear followed by reinsert, and notification/version changes. Initialize 50,000 uniquely keyed mutable rows outside the timer via the grid model's state, then time 200 calls for 10 rows near the end by 20 columns; verify all edited values, unchanged neighboring rows, new array identity, and listener notification. Also exercise add/delete/reload or replace rows followed by edit to catch stale map entries. Print timings and explicit PASS/FAIL, set a nonzero exit code on incorrect results. Do not benchmark the old `state.update(findIndex/find)` copies as proof of the fix.

## Concerns / Open questions

- **Mutable references and notifications:** `TOneState.set` calls Zustand with replacement and invokes its own listeners; same-reference selections do not detect mutation. The version and new grid array/root references above are required. Avoid selectors returning the mutable output array or individual mutable rows without a changing version. There are no grid-editor row selectors today: `GridView` uses the whole state.
- **List rendering and keys:** `OutputItemList` uses a memoized render callback, `RenderGrid` row-index keys, stored row heights and `oldProps`; all must receive version changes as above. `OutputItemCell` is not memoized. Existing item UI state is keyed by `commandId`; replacement preserves it, clear removes it. Check scrolling, height and reuse after clear.
- **Grid consumers:** `GridView` passes rows to AVGrid; `RowsModel` depends on array identity for filter/sort and has its own *visible-order* freeze, distinct from JavaScript object freezing. `AVGridData`, `EffectsModel`, `FocusModel`, `EditingModel`, `CopyPasteModel`, `SelectColumn`, copy/export and column options read row objects/keys. A new array causes the normal updates; in-place rows keep paste selection and newly added row references current. Verify sorted/filtered edits and unfreeze, selection, copy, save and structural edits. Old row snapshots are no longer immutable; none should be retained as an undo snapshot. `onUpdateRows` changing row objects or arrays must cause the lazy index rebuild before the next edit.
- **Other grids and results:** `CommandGridInput` owns separate Immer-backed state and `editRow`; this task does not optimize it. Its submit strips internal IDs with `removeIdColumn`. `CommandSelectRecordView` memoizes data and selected IDs and stores selected row objects in a replacement message; submit strips IDs. `CommandGridView`/`useGridDataWithColumns` memoize on input references. Message replacement and the list version must rerender these without mutating their records or changing submitted values. Exercise both dialogs.
- **Repeated IDs and wire compatibility:** JS `TextBlock` and JS/Python/PowerShell progress objects resend a `commandId`; replace the existing item and retain its position. `responseHandler` consumes matching requests before list handling; keep that ordering. Host `BaseView`/`OutputView`, grid host `GridView`, `shared/ViewMessage.ts`, `shared_internal/grid-editor-commands.ts`, and JS, Python and copied PowerShell libraries retain their current protocol. Old and new library/extension combinations need no negotiation. Use normal path/URI APIs in checks, including a workspace with spaces and non-ASCII characters.
- **Performance scope:** the headless timer measures model state paths, not browser painting or host transport. Check a real demo stream and real paste separately; the existing virtualized list and grid rendering may have independent costs. The scoped Immer opt-out is only for grid-editor state; retain Immer freezing elsewhere.

## Acceptance criteria

From the repository root, after installing existing dependencies:

```powershell
node tools/repro-webview/run.mjs 01-display-and-parse.ts
node tools/repro-webview/run.mjs 03-state-perf.ts
cd webview-ui
npm run build
npm run lint
cd ..
```

The first prints `formatDispayValue(0)` as `"0"`, `false` as `"false"`, and the zero-search check selects only the zero row; other existing output remains consistent. The second reports PASS for the correctness/notification checks, 10,000 messages well under 1,000 ms and the 10×20 edits near the end of 50,000 rows well under 1,000 ms on the verification machine; record measured times. Both commands exit 0. Build and lint exit 0.

Build the host with `npm run compile`, then `node tools/dev-instance/index.mjs start`. In the isolated VS Code instance:

- Open `tools/repro-webview/fixtures/zero.grid.json` in the grid editor: both zero cells show `0`; search `0` finds the two zero rows, clearing search restores all rows. Edit a zero, save and reopen; check the document content and zero values. Repeat from a workspace/path containing spaces and non-ASCII characters.
- Paste a 10×20 range near the end of a 50,000-row, 20-column grid; confirm responsive completion and correct cells after save/reopen. Also paste expanding past the last row, edit after add/delete, external document change and CSV-option reload, and check US-005 data/IDs remain correct. Check sorted/filtered editing, selection, unfreeze and copy.
- Run a script using the existing JS demo API with a loop of 10,000 `ui.log` calls; confirm the final line appears, scrolling and clear/restart work, and the UI remains responsive. Run the progress and text-block demos, including repeated updates of one TextBlock ID; updates replace one visible item. Run select-record and grid-input demos and confirm selected/edited results and buttons return correctly without internal IDs. Exercise an old installed/copied library with the new extension and a current library with an older extension when available.
- Stop the isolated instance with `node tools/dev-instance/index.mjs stop`.

## Files changed

- `webview-ui/src/controls/AVGrid/avGridUtils.ts`
- `webview-ui/src/common/classes/state.ts`
- `webview-ui/src/components/OutputView/OutputView.tsx`
- `webview-ui/src/components/OutputView/OutputItemList.tsx`
- `webview-ui/src/components/GridView/GridViewModel.ts`
- `tools/repro-webview/run.mjs`, `tools/repro-webview/01-display-and-parse.ts`, `tools/repro-webview/03-state-perf.ts`
- This task document and its implementation checklist.

No change: `useGridData.ts` (US-005 owns it), `GridView.tsx`, AVGrid/RenderGrid models and controls, grid-input/select-record/output-grid components, response handler, host, shared protocol, all published libraries, package dependencies, demos, fixtures, user docs, epic and dashboard. No new React components, dependencies, unit tests or test frameworks.

## Verification (epic lead, 2026-12-05)

- `run.mjs 01-display-and-parse.ts`: `formatDispayValue(0)` → `"0"`, `false` → `"false"`, search `"0"` matches only the
  zero row. `run.mjs 03-state-perf.ts`: 26 PASS, exit 0. 10,000 messages 20 ms (review baseline 38 s); 10×20 edits near
  the end of 50,000 rows 40 ms (baseline 7.6 s). Two repro fixes by the epic lead: the `window` stub got
  `addEventListener`/`removeEventListener`/`dispatchEvent` (UI modules register listeners at import), and the injected
  50,000 rows now advance `gridViewModel.maxRowId` like the parse pipeline does (otherwise the "edit after add" check
  reused id `"0"`). `02-csv.ts` and `04-grid-model.ts` (US-005) still pass. `npm run build` passes; `npm run lint` has
  only the 7 pre-existing errors in `view.tsx`.
- VS Code test instance: `zero.grid.json` copy shows `0` in both zero cells; search `0` shows the two zero rows and
  clearing restores three; editing a cell to `0`, saving and reopening keeps `0`. A 50,000 × 20 JSON grid (21 MB) opens;
  a 10×20 block pasted with Ctrl+V over rows 4999 and 49990–49998 (search-filtered) lands in exactly those rows and the
  document is updated within about 2 s. A 10,000-line `ui.log` loop renders every line and the exit line within a few
  seconds; Clear Console empties the panel. Progress demo: each progress item shows its final state once (33 and 3
  updates to the same ids). TextBlock demo renders. Select-record (single and multiple, through the row checkboxes) and
  grid-input dialogs return their rows without internal ids; the output-grid demo renders both grids.
