# US-029: Vanilla output view core and display entries

## Goal

Implement the Script UI's framework-free output core and display entries for [EPIC-009](../../epics/EPIC-009.md), roadmap [phase 8](../../roadmap.md), and [webview migration §4.3 and §4.6 step 5](../../reviews/webview-migration.md). Address [webview review B8 / R5](../../reviews/webview.md) with an indexed, non-immer model; `tools/repro-webview/03-state-perf.ts` and `09-long-log.mjs` prove the model and visible long-log paths. Preserve the existing protocol and published libraries. No React or other UI framework in new code, no unit tests or test framework, and no commits as part of this task.

## Background

`webview-ui/src/main.ts` dispatches `output` through `react-root.tsx` to `components/OutputView/OutputView.tsx`. The latter maintains an array and ID index, routes messages, and renders the optional `withHeader` header; `OutputItemList.tsx` virtualizes rows and always follows appended output. `OutputItem.tsx` selects command views and isolates entry render failures with the message JSON and error. The display components under `components/OutputView/Commands/` define the current behavior. `components/responseHandler.ts` consumes outstanding request responses, and `handleVSCodeDoubleFocus.ts` is already imported globally by `main.ts`.

The host `src/web-view/OutputView.ts` supplies the separate panel's title, file path and `withHeader`; `BaseView.ts` supplies the existing CSP and ready handshake. `src/agent/panelMirror.ts` and `panelNode.ts` own the agent mirror and its independent 2,000-entry limit. The webview has no entry cap. `shared/ViewMessage.ts` and `shared/commands/` are the unchanged wire contract. `grid-columns.ts` supplies the shared script-grid data and column helpers without an av-grid dependency. The kit in `webview-ui/src/ui/`, the grid editor and its `grid-clipboard.ts` provide the vanilla patterns. EPIC-006/007 establish named av-grid imports and per-view static CSS, loaded by Vite under the existing CSP. EPIC-009 supersedes the earlier assumption that av-grid stays out of Script UI startup: its shared chunk loads with the vanilla kit and measured list.

Persephone's `C:/projects/persephone/src/renderer/editors/log-view/` is a read-only structural reference for factories, entry wrappers and a measured list. Do not extract a shared package. EPIC-009's decisions and parity checklist are settled; US-030 and US-031 add the remaining input views, and US-032 removes React-era files and dependencies.

## Implementation plan

- [x] Create `webview-ui/src/views/output/OutputModel.ts`. Keep an ordered `ViewMessage[]`, `Map<string, number>`, and model-owned per-ID UI state, plus subscriptions with change information (append, replace, clear, running state and state changes). Appends and same-ID replacements are O(1), preserve order and emit notifications; `updateMessage` only replaces existing IDs and does nothing, including no notification, for an unknown ID. Clear resets the array, index and UI state and notifies. Do not use immer or copy the full array for each message. Retain state across replacement of the same ID; release it on clear. Keep the model importable without DOM for the repro.

  ```ts
  // Before: OutputView.tsx, React state and TModel
  this.state.update((state) => { state.itemsVersion++; });
  // After: OutputModel.ts, model-owned indexed changes
  this.entries[index] = message;
  this.emit({ type: "replace", index });
  ```

- [x] Define `webview-ui/src/views/output/entry-types.ts` and `entry-factories.ts`. The common contract below is the extension seam for US-030/031: factories register command names and create views; no list or dispatcher changes should be needed for those ports. Use the project's actual strict types while implementing.

  ```ts
  interface EntryView {
      mount(parent: HTMLElement): void;
      update(entry: ViewMessage): void;
      dispose(): void;
  }
  interface EntryContext {
      sendReply(message: ViewMessage): void; // post an already constructed message
      replayMessage(message: ViewMessage): void; // post with isResponse: true
      updateEntry(message: ViewMessage): void; // existing ID only
      getState<T>(key: string, initial: T): T;
      setState<T>(key: string, value: T): void;
      rowHeightChanged(): void;
  }
  type EntryFactory = (entry: ViewMessage, context: EntryContext) => EntryView;
  ```

  Context is bound to the entry's `commandId`, not its recycled row index. Persist expanded/wrap, typed input, scroll positions, grid search/focus and answered state in the model as applicable; restore on mount and save on change or before disposal. `rowHeightChanged` requests a measurement of the current natural-height content; never retain a stale row or DOM reference after release. Register all `log.*` variants and the three display commands. Register explicit temporary factories for `input.buttons`, `input.confirm`, `input.text`, `input.checkboxes`, `input.radioboxes`, `input.date`, `input.grid`, `input.selectRecord`, `inline.confirm`, `inline.text`, `inline.date`, `inline.select`, `file.showOpen`, `file.showOpenFolder`, and `file.showSave`: show their command JSON and the note “Not ported yet”. US-030 replaces its factories; US-031 replaces the remaining grid-input factories and removes the temporary view. These placeholders are distinct from error fallback and unknown commands.

- [x] Create `webview-ui/src/views/output/EntryHost.ts` and `OutputListView.ts`. `EntryHost` owns the entry root, factory/view and context; catch factory, mount and update errors per entry and render readable JSON plus error text, as `OutputItem.tsx` does, without breaking other entries. Dispose old views and listeners on replacement by a different command, recycling, clear and teardown; guard disposal errors. Same-command updates call `update` in place. Avoid unsafe HTML for message content.

  Use the named `MeasuredRowGrid` export from `av-grid`, one 100%-width column, `fitToWidth`, a suitable minimum height and `preferMinHeightForNewRows`. Its `renderCell` handles `previous`/`recycle`, binds each cell to the correct ID, applies `p.style` to the cell and calls `p.measure()` on the entry's naturally sized inner element, not the grid-sized cell. The example helper `applyCellStyle` in av-grid's measured declaration is not a public export: apply the supplied cell style locally. Use the attach/release lifecycle to dispose or safely rebind hosts; do not leak observers or reuse a host for the wrong ID. Clear stale measured heights by recreating the measured grid on clear, and destroy it on teardown. Let its ResizeObserver and `heights.setRowHeight` handle height changes; explicit notifications measure the current inner element after layout.

  The model emits synchronously per message, but the list collects appends and replaced row indices and schedules one `requestAnimationFrame` batch: apply the latest row count and accumulated replacements to `grid.model.update`, then, if entries were appended, call `grid.model.scrollToRow(last, "bottom")` once. Do not update or scroll once per message. Coalesce any follow-up scroll required by delayed measurements into frame-scheduled work as well. A clear cancels the pending batch and scroll work before resetting the grid; disposal cancels all pending callbacks. Replacements do not append or reorder. Follow new output even when the user was scrolled up.

  ```ts
  // Before: OutputItemList.tsx
  <RenderGrid rowCount={items.length} renderCell={renderCell} />
  // After: OutputListView.ts
  new MeasuredRowGrid(host, { rowCount: () => model.entries.length,
      columnCount: 1, columnWidth: () => "100%", fitToWidth: true,
      renderCell: renderMeasuredEntry });
  ```

- [x] Create `webview-ui/src/views/output/OutputView.ts` and `output.css`. Attach the message listener before posting `commands.viewReady()`, and clean up on disposal. Preserve routing order: ignore `isGridEditorCommand`, then let `responseHandler.handleResponse` consume responses, then handle `ping` by replaying with `isResponse: true`, `clear`, and `script.start` / `script.stop`; only registered entry commands enter the model. Log and drop unknown commands with `console.debug`, including forwarded `hello` and console on/off commands. Do not create empty rows. Preserve `handleVSCodeDoubleFocus.ts` via its existing entry import.

  Render the header only for `window.appInput?.outputInput?.withHeader`: title with file-path tooltip, Run/Stop and Clear. Run posts `commands.script.start(filePath)` and immediately sets running when a path exists; Stop posts `commands.script.stop()` and host notifications set running state. Clear clears locally as today. Keep view and listener lifetimes bounded; preserve hidden-panel state while the retained webview stays alive.

  ```ts
  // Before: webview-ui/src/main.ts
  output: () => loadReactView(() => import("./components/OutputView/OutputView")),
  // After
  output: () => import("./views/output/OutputView").then(m => m.mountOutputView),
  ```

  Remove now-unused React loader/type imports in `main.ts` if no remaining dispatch needs them; leave old files and dependencies for US-032. The `npm start` dev mock path through `mock-data.ts` still mounts the vanilla output view. Do not port `components/OutputView/TestConsole.tsx`: only the dev mock sets `window.isDebug`, and US-032 deletes the component. New output view code must not import from `theme/`, `controls/`, `common/`, `components/` or `dialogs/`, except the existing `components/responseHandler.ts`, which has no React imports; if that changes, move the handler next to the view. Use kit and shared modules instead.

  Put the view, list and fallback styles in `webview-ui/src/views/output/output.css`; add one static CSS file per entry family only if that family is large. Import the CSS from the lazy view module; Vite links it under the existing CSP, as established in EPIC-007. Use only `--p-*` / `--vscode-*` color tokens, no hardcoded colors. Both error fallback and “Not ported yet” placeholder use theme tokens (such as error and info tokens in `theme.css`), never React's `theme/color.ts`. Protocol-provided `UiText` styles still pass through `renderUiText` unchanged. Use named av-grid exports only; do not modify av-grid. Record any library gap in the roadmap's “av-grid asks” during implementation.

- [x] Create `webview-ui/src/views/output/LogEntryView.ts`, `TextEntryView.ts`, `ProgressEntryView.ts`, `GridEntryView.ts` and static entry CSS as needed. Use `ui/ui-text.ts` for plain and styled log text and titles/labels; retain severity treatment and whitespace. Text blocks update on the same ID and retain wrap and scroll state; reproduce wrap/no-wrap, copy, and `commands.window.showText` with plaintext. Progress replaces in place, showing label, spinner or completed icon and value/max percentage when max exists. Use kit controls and icons, retaining accessible titles and keyboard behavior.

  For `output.grid`, use named `AVGrid`, `grid-columns.ts` script-grid helpers for packed/ordinary rows and inferred or explicit columns, and map `hidden`, `readonly`, widths, types and options to av-grid as the grid-editor does. Preserve the current search field, clear search, Ctrl+F, focus and open-in-separate-window `commands.window.showGrid` payload. React used `growToHeight={400}`: the grid grows with its rows up to 400 px, then scrolls internally. Because av-grid needs a sized host, compute the host height from the visible row count, row height, header and search line, capped at 400 px; recompute when search filters the rows. Notify the measured outer row after the size changes so it follows the inner element. Maintain state and grid scroll positions across unmount. Install the shared `webview-ui/src/grid-clipboard.ts` `installGridClipboard` on the grid host and dispose its listeners with the grid; respect its exclusion of editable input targets. Preserve selection copy, headers copy, cut/paste behavior subject to column read-only settings, and do not mutate the wire message accidentally. Reproduce current grid toolbar/buttons.

- [x] Move `webview-ui/src/views/grid-editor/grid-clipboard.ts` unchanged to `webview-ui/src/grid-clipboard.ts`. Update `webview-ui/src/views/grid-editor/GridEditorView.ts` to import it from the new path; `GridEntryView.ts` imports the same helper, and US-031 reuses it. Verify the grid editor's clipboard behavior still works.

  ```ts
  // Before: GridEditorView.ts
  import { installGridClipboard } from "./grid-clipboard";
  // After
  import { installGridClipboard } from "../../grid-clipboard";
  ```

- [x] Port only the output-model portion of `tools/repro-webview/03-state-perf.ts` from `TGlobalState` / `OutputViewModel` to `OutputModel`; preserve its grid-model portion. Time 2,000 / 5,000 / 10,000 messages and retain count/order, same-ID replacement, unknown-ID update without append or notification, clear then reinsert and notification checks, including the existing timing guard. Keep the model path headless.

- [x] Update `tools/dev-instance/webview-panel.mjs` and `tools/dev-instance/script-ui.mjs` panel discovery, `panel` reading and header Run/Stop detection to the following stable contract, exposed by the vanilla view and documented in `tools/dev-instance/README.md`. Keep the virtualized scroll-and-collect reader, including empty panels and separate-panel path selection; do not infer state from SVG shapes or React classes. `answer` behavior itself is US-030/031; the contract below is what those tasks extend.

  ```html
  <!-- Before: #avg-container, .output-item, .output-header and SVG shapes -->
  <!-- After: stable view-owned attributes -->
  <main data-script-ui="output">
    <header data-output-header data-file-path="...">
      <button data-output-action="run-stop" data-running="false"></button>
      <button data-output-action="clear"></button>
    </header>
    <div data-output-list><!-- actual MeasuredRowGrid scrollElement -->
      <div data-output-entry data-command="output.text" data-command-id="..."
           data-entry-state="open"><div data-entry-buttons></div></div>
    </div>
  </main>
  ```

  Apply `data-output-list` to the actual scroll element, `data-output-entry` to every mounted entry root, and command/ID attributes to its current message. Use `data-entry-state="open"` or `"answered"` on interactive entries (display entries may omit it), and `data-entry-buttons` for their answer buttons; placeholders expose the entry and command but no fabricated answer state. US-030/031 implement and maintain these state and buttons attributes for real inputs. The optional header's file path attribute holds the exact path, including spaces and non-ASCII characters; `data-running` is `true` / `false`. Header absence identifies the bottom panel. Preserve the tool's output format and wait semantics. For example:

  ```js
  // Before
  const scrollContainer = document.querySelector('#avg-container');
  // After
  const scrollContainer = document.querySelector('[data-output-list]');
  ```

## Concerns

- Virtualization destroys DOM: restoring text, grid selection/search and scroll state must not depend on an old element; delayed measurement and scroll callbacks must not target recycled rows. Verify clear followed by reuse and same-ID command changes explicitly.
- A 10,000-message burst must not produce a grid update and scroll per message. Frame batching must preserve the latest count and all replacements, follow the final entry, and discard stale work on clear.
- Grid height must track filtered row count up to the 400 px cap without a feedback loop between inner layout and measured outer row.
- The temporary input entries cannot be answered until US-030/031; no intermediate release. Unknown commands are ignored, while these known inputs deliberately render placeholders.
- av-grid's shared startup chunk is expected; measure the total rather than assuming grid code is split. Actual styled `UiText` values are caller-provided protocol data, while new application colors use theme tokens.
- The av-grid clipboard workaround depends on webview focus and native editable controls. Check it in the Windows test instance, including readonly and hidden columns; record upstream gaps in the roadmap rather than changing the library. No design decisions remain open.

## Acceptance criteria

Claude runs the following; Codex does not run builds, repros, test instances or other processes for this task:

- [ ] `npm run compile`; `cd webview-ui && npm run build && npm run lint`.
- [ ] `node tools/repro-webview/run.mjs 03-state-perf.ts`: all output and retained grid-model checks pass; record the 2,000 / 5,000 / 10,000 timings and compare the 10,000 path with the EPIC-009 baseline (19.2 ms, order of 20 ms). `node tools/repro-webview/06-bundle-sizes.mjs`: record startup and total sizes against the epic baseline.
- [ ] In the isolated test instance, run `node tools/repro-webview/09-long-log.mjs 10000`; confirm the first line and `LAST LINE`, responsiveness and frame timing. With frame-batched list updates, target `LAST LINE` rendered well under the 7.0–7.8 s baseline and a largest frame gap no worse than about 105 ms. Scroll away and back through mixed-height rows, update an existing text/progress entry, clear and reinsert; verify correct contents, ordering, saved UI state, row heights and follow-on-append. Check malformed entries show JSON and error without breaking neighbors, unknown commands leave no rows, ping replies, responses resolve, and grid-editor messages are ignored.
- [ ] Run `powershell_demo/demo.ps1` without dialogs and the log, text-block, progress and output-grid portions of the JS and Python demos. Check plain/styled logs, wrap/copy/open text, progress completion and in-place updates, grid columns including `hidden` / `readonly`, search, open in window and clipboard keys. Exercise panel hide/show and a separate panel's title, Run/Stop and Clear; check `tools/dev-instance` panel discovery and reading on empty, populated and virtualized panels, including a path with spaces/non-ASCII.
- [ ] Exercise agent `panel.push` / `read()` for log, text, progress and grid display entries, including same-ID updates and clear; confirm the host mirror remains independent and capped at 2,000. Verify temporary input JSON/note and the documented DOM attributes. Test Dark+, Light+ and High Contrast, including focus and readable controls.

## Files changed

- `webview-ui/src/views/output/OutputModel.ts`, `OutputView.ts`, `OutputListView.ts`, `EntryHost.ts`, `entry-types.ts`, `entry-factories.ts`, `LogEntryView.ts`, `TextEntryView.ts`, `ProgressEntryView.ts`, `GridEntryView.ts`, temporary input entry and `output.css`: new vanilla implementation; add per-family CSS only if large.
- Move `webview-ui/src/views/grid-editor/grid-clipboard.ts` to `webview-ui/src/grid-clipboard.ts` unchanged; update `webview-ui/src/views/grid-editor/GridEditorView.ts`'s import.
- `webview-ui/src/main.ts`: output dispatch; `tools/repro-webview/03-state-perf.ts`: output-model repro; `tools/dev-instance/webview-panel.mjs`, `script-ui.mjs`, `README.md`: stable DOM contract and consumers. If an av-grid gap is found, add it to `doc/roadmap.md`'s av-grid asks.
- **No changes:** `src/web-view/`, `src/agent/panelMirror.ts`, `src/agent/panelNode.ts`, `shared/`, `shared_internal/`, client libraries, protocol version, demos, `webview-ui/src/ui/`, `grid-columns.ts`, `mock-data.ts`, `handleVSCodeDoubleFocus.ts`, av-grid and Persephone. Keep React files/dependencies, including `TestConsole.tsx`, until US-032; no host CSP change, shared package, unit tests or test framework.

## Implementation notes

- Added reusable `EntryFrame.ts` frame and header helpers for output entries and the follow-on input ports.
- Source implementation and the headless repro were updated; builds, lint, repro execution, bundle measurements, demos and isolated test-instance checks remain for Claude per the task instructions.
- Clipboard helper imports in `EditColumnsView.ts` were updated along with `GridEditorView.ts` because both previously referenced the moved helper.

## Verification (Claude, 2026-12-05)

Fixes made during verification: av-grid's `growToHeight: "400px"` replaces the hand-computed grid height (the
`height` option did not exist) and `whiteSpaceY: 0` drops the 20 px slack under a read-only grid; the grid frame has no
400 px cap of its own (it clipped the grid under its header); `.output-measured-content` has `align-self: flex-start`
(av-grid cells are `inline-flex`, so content was stretched to the cell and every row measured 18 px, rows overlapped);
the list follows the output for 1 s after each append (`keepFollowing`: late, debounced measurements grew the content
below the view); only the grid's scroll element carries `data-output-list` (the wrapper had it too, so
`querySelector` found the wrong element); the clear-search button is hidden while the search is empty (the kit's
`inline-flex` beat the `hidden` attribute); two unused symbols for lint. A second Codex round restored the React look
(`EntryFrame.ts`: frame and header; icon buttons; progress icon).

- Build, lint (0 errors), `npm run compile`, and every `ci.yml` step except the `npm ci` installs: pass.
- `03-state-perf.ts`: all PASS; 10,000 messages 2.7 ms (baseline 19.2 ms), 5,000 1.7 ms, 2,000 0.5 ms.
- `09-long-log.mjs 10000` (test instance `epic9`): `LAST LINE` rendered after 1.96–2.05 s (baseline 7.0–7.8 s),
  largest frame gap 31–49 ms (baseline about 105 ms), no long task.
- Bundle (`06-bundle-sizes.mjs`): entry 4.5 KB, Script UI 82.4 KB gz (React: 155.2 KB + 102.5 KB later), grid editor
  86.8 KB, all assets 93.4 KB gz in 7 files (269.4 KB in 12): React is no longer reachable from the entry, so Rollup
  drops it although the files and dependencies remain until US-032.
- PowerShell `demo.ps1`, `show_text.ps1`, `show_progress.ps1`, `show_grid.ps1`; JS `demo/index.ts` up to its first
  dialog (styled logs, bordered line); `demo/features/ping-test.ts` ("Ping response received."). Text block header
  (title, wrap, Copy, Open), progress spinner → check with in-place updates, output grids with search and open-window
  button, row heights after scroll, follow on append.
- Agent: `panel.clear()`, `panel.push` of a plain line, `log.success`, text block, progress and grid, then same-id
  updates of the text block and progress (replaced in place), `panel.read()` returns the updated entries.
- Unknown commands: `hello`, `off.console.log`, `on.console.error` and an invented command posted into the webview
  leave no entry; a known `log.warn` after them is added.
- Error fallback: a text block with an object title shows "Something went wrong with this command", the JSON and the
  error; the next entry renders.
- Separate panel (`run --separate`): title header, Clear empties it, Run reruns the script (button shows Stop, then
  Run again after exit); `panel --separate` reads it. Bottom panel closed and reopened with `panel.show()`: entries
  kept.
- Themes: Dark Modern, Light+ (logs, progress, grid header and rows readable), High Contrast.
- Found, not this task: PowerShell component demos show `Elenaâ€™s` (Windows PowerShell 5.1 reads the BOM-less
  `.ps1` source as ANSI before printing; the webview receives the text already wrong).
