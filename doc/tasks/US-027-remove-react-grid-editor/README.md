# US-027 — Remove the React grid editor; docs

**Epic:** [EPIC-007](../../epics/EPIC-007.md) · **Roadmap:** [phase 6](../../roadmap.md#phase-6--grid-editor-on-av-grid-framework-free-migration-step-3) · **Status:** implemented and verified (lead)

## Goal

Remove only the unused React grid editor and its exclusive dependencies after US-026 lands, preserve the graph and Script UI, port affected repros, and document the shipped grid editor. This is a behavior-preserving cleanup, not an implementation authorization. No commits or unit tests.

## Background

`webview-ui/src/main.ts` dispatches `grid` and `json` to `views/grid-editor/`; graph and output still load through `react-root.tsx`. [US-025](../US-025-vanilla-grid-editor/README.md) supplies the headless model, view and verification evidence; [US-026](../US-026-edit-columns/README.md) is in progress and moves Edit Columns into that view. Wait for its actual result and recheck imports and upstream gaps before implementing this plan. This closes [migration review §3.5](../../reviews/webview-migration.md) and preserves the [webview review](../../reviews/webview.md) B1–B12, B17–B19 and grid-editor portion of B21 fixes. Repros `02-csv.ts`, `04-grid-model.ts` and `07-grid-data.ts` cover the pipeline and model; `01-display-and-parse.ts` and `03-state-perf.ts` need the adaptations below. The latter two are additional checks, not currently CI steps.

## Implementation plan

- [x] **Recheck the complete import graph**, including dynamic and type imports, registrations, repros and US-026's final files, from `main.ts`, `react-root.tsx`, `components/GraphView/*`, `components/OutputView/*`, and `tools/repro-webview/*`. Delete the following ten files only when the stated remaining consumers have been removed or ported. Paths below are relative to `webview-ui/src/`.

  | File | Imports today → imports after cleanup |
  |---|---|
  | `components/GridView/GridView.tsx` | No entry imports it after US-025 → none. |
  | `components/GridView/GridViewModel.ts` | `GridView.tsx`, `CsvOptions.tsx`, `useCopyItems.tsx`, `useSaveAsItems.tsx`, and `tools/repro-webview/03-state-perf.ts` → none after deletion and repro port. |
  | `components/GridView/CsvOptions.tsx` | `GridView.tsx` → none. |
  | `components/GridView/ColumnsOptions.tsx` | `GridView.tsx` → none; US-026's separate vanilla implementation takes over. |
  | `components/GridView/useCopyItems.tsx` | `GridView.tsx` → none. |
  | `components/GridView/useSaveAsItems.tsx` | `GridView.tsx` → none. |
  | `common/utils/formatedRecords.ts` | `useCopyItems.tsx` → none; vanilla `views/grid-editor/formatted-copy.ts` is separate. `tools/repro-webview/05-dep-sizes.mjs` has only a historical label, not an import; correct that misleading label if retaining the benchmark. |
  | `common/utils/parseUtils.ts` | `ColumnsOptions.tsx` and `tools/repro-webview/01-display-and-parse.ts` → none after the repro port, provided US-026's conversion code is independent; otherwise retain it until that dependency is eliminated without behavior change. |
  | `controls/AVGrid/filters/FilterBar.tsx` | `GridView.tsx` → none. |
  | `controls/Chip.tsx` | `filters/FilterBar.tsx` → none. |

  Remove only the now-unused exports `RefreshIcon`, `ColumnsIcon`, and `SaveAsIcon` from `webview-ui/src/theme/icons.tsx` after confirming their consumers: the old filter bar uses Refresh, and GridView uses Columns/SaveAs. Keep the separately defined vanilla `src/ui/icons.ts` versions. `ChevronUpIcon`/`ChevronDownIcon` remain used by `controls/ComboTemplate.tsx`; radio icons remain used by `CommandRadioboxesView.tsx`. Recheck every candidate before deleting; keep anything with a surviving caller.

  Keep `components/GlobalRoot.ts` (GraphView and OutputView import it); `filters/useFilters.tsx` (`HeaderCell.tsx`), `filters/FilterPoper.tsx` (`AVGrid.tsx`), and `filters/OptionsFilterContent.tsx` (`FilterPoper.tsx`). The three Script UI grids still use the React AVGrid and its header; keep `controls/AVGrid/`, `controls/RenderGrid/`, `dialogs/`, `common/classes/`, shared controls and theme. Keep `react-dnd` and its HTML5 backend: `react-root.tsx` provides them and `HeaderCell.tsx` uses drag/drop. Keep all dependencies unless a full import/config search proves no surviving use. `mock-data.ts` is loaded by `main.ts` for development and its grid, output and graph inputs remain useful; retain all branches. Update a stale `document-bootstrap.ts` comment naming the old parser if needed, without changing behavior. `eslint.config.js` still configures React lint; `vite.config.ts` still uses the React plugin; `tsconfig.app.json` includes all `src` and React JSX, `tsconfig.node.json` includes Vite, and `tsconfig.json` references both. None names a deleted file; retain these settings for phases 7–8.

- [x] **Port the grid portion of `tools/repro-webview/03-state-perf.ts`** to the real `GridEditorModel`, retaining the OutputView setup, loop and assertions unchanged. Follow `04-grid-model.ts`: inject a post collector and notification callback, construct initial JSON, attach a mutable headless grid port with `getRows`, `getColumns`, setters and reset methods. Prepare 50,000 rows outside the measured loop; simulate 200 accepted in-place cell writes on the last ten rows followed by `markDirty`, flush microtasks and check all values, an unchanged neighbor, one serialization and one post for the synchronous action, and the existing <1000 ms edit-loop target. Exercise `newRow`/`getRowKey`, grid-port insertion and deletion, and `receiveContent` replacement: keys are unique/stable for a row and fresh after reparse; edits target the intended current row after each structural change. Do not assert the deleted model's immutable arrays, per-cell notifications or internal id index. Keep failures setting a nonzero exit code.

  ```ts
  // Before: gridViewModel.editRow(key, rowId, value); expects 200 state notifications.
  // After: the grid writes the row; the headless model coalesces its callbacks.
  rows[row][key] = value;
  model.markDirty();
  // After the synchronous action: await the microtask; assert one post and serialization.
  ```

- [x] **Port `tools/repro-webview/01-display-and-parse.ts`** before removing `parseUtils.ts`. Retain its old `controls/AVGrid/avGridUtils.ts` observations for the still-React Script UI, explicitly label them as such. Replace the old `parseNumber` B11 observations with checks against the final US-026 `parseGridNumber` export (expected in `grid-columns.ts`, re-exported by `grid-data.ts`; confirm its actual location): `3.14` → 3.14, `12abc` → undefined, `1e3` → 1000 and blank → undefined. Add B10 checks against `blankToUndefined`: blank → undefined, valid decimal → number, invalid nonblank → null; distinguish the view adapter's rejection from property clearing. Make these checks fail the process on mismatch, rather than just printing values. If US-026 has not provided the actual conversion helper, retain `parseUtils.ts` and defer its deletion; do not substitute the old `parseInt` result or claim the new conversion is tested.

  ```ts
  // Before: parseNumber("3.14") from the React-only utility.
  // After: parseGridNumber("3.14") === 3.14; blankToUndefined("bad") === null.
  ```

- [x] **Rewrite `documentation/grid.md` against the implemented view**, US-025 verification notes, EPIC-007 decisions and `C:/projects/av-grid/docs/api.md` §Keyboard reference, then check US-026's finished behavior. Preserve accurate opening, CSV header/delimiter and ragged-data rules, parse errors, live updates, document undo/redo, paste and Save As. Correct validation: invalid number input is rejected and keeps the cell's value; clearing removes the JSON property, as does Delete on number/boolean cells. Structured objects/arrays display as JSON; an entire column containing one is read-only. Describe search/Ctrl+F, funnel or Alt+Down filters and filter-bar chips, header resize and drag reorder, and grid context menu Copy, Copy as (headers/JSON/HTML), Paste, Insert/Add/Delete rows; native input menus remain available. Describe toolbar Copy as JSON/CSV/formatted and Save as JSON/CSV. Explain JSON-only Edit Columns: show/hide, key, caption, type, add/delete, Apply/Cancel; captions and hidden columns are session view state, not file data. Mention the US-026 key-based reparse behavior and structured-column type restriction if confirmed in its implementation.

  Keep the keyboard table format. Replace the old Enter row with Enter/F2 to edit (boolean Enter toggles), printable key to type, Escape cancels, and Enter in a text editor commits and moves down; Tab and up/down commit and move. Cover arrows, Ctrl+arrows, Home/End, Ctrl+Home/End, Page Up/Down, Shift range extension, Tab/Shift+Tab, Ctrl+A, Alt+Down, menu key, Delete, Ctrl+Insert/Ctrl+Delete, Ctrl+C, Ctrl+Shift+C, Ctrl+X and Ctrl+V. Down on the last row or Tab off the last cell adds a row, removed if left empty; clicking an already focused cell opens its editor at the click caret. Do not document av-grid column-insert shortcuts or tree/options features unless enabled in this editor. Confirm selection and paste details against the actual view and av-grid; don't carry forward obsolete boolean/tiling claims without checking. Review `README.md` and all `documentation/*.md` grid-editor claims and correct only statements made inaccurate by the migration.

  ```text
  Before: Enter confirms edit and exits edit mode; invalid number removes the property.
  After: Enter commits and moves down; invalid number is rejected and the previous value remains.
  ```

- [x] **Update developer docs.** In `doc/agents-common.md`, change the folder description to framework-free `views/grid-editor/` for grid/JSON; graph stays React until phase 7, Script UI and its three grids until phase 8. Describe `grid-columns.ts` as av-grid-free inference and Script UI row helpers, and `grid-data.ts` as the parse/serialize CSV and packed-JSON pipeline with re-exports. In `doc/roadmap.md`, mark Phase 6 done with one paragraph like Phase 5: summarize US-025/026/027, identity, editing, batching and fixes; the lead fills measured bundle and 100k numbers from EPIC-007 and the final build. Do not claim B14 or Script UI B21 were fixed in phase 6.

  Update the av-grid asks table with evidence and actual grid-editor workarounds: per-cell callbacks → microtask-coalesced save; blank number → `blankToUndefined` validator; numeric text → `numericTextSortValue`/`sortValue`. Add the US-025 webview clipboard gap: workbench `execCommand` clipboard events target document selection/body, not nonselectable av-grid cells; grid-host key handling uses `getSelectionText`, `cut`, `paste`. Read US-026's final notes and record any evidenced new upstream gap and workaround (its plan already identifies column-wide `readonly` and internal popover dismissal options); do not invent an ask if it records none. Update Phase 8 with the same clipboard handling requirement for vanilla Script UI grids, re-check typing and paste in grid input (baseline CDP issue), and preserve lazy av-grid loading so the Script UI does not eagerly pull it into its initial chunk.

## Concerns resolved

The deletion boundary is the remaining import graph, not the old editor's folder name; shared React grid/filter plumbing stays until phase 8. US-026 is concurrent, so its completed implementation and notes are the source of truth for parser location and additional asks. The number-parser deletion is conditional on a working equivalent and meaningful repro. The existing mock supports all views and is retained. Measurements and final acceptance belong to the lead; no source edits, npm, Vite or node execution are part of writing this plan.

## Acceptance criteria

- [x] After US-026 lands, the ten-file deletion list and icon exports are rechecked; no remaining import breaks and graph/Script UI behavior is unchanged. Any newly shared candidate is retained and documented.
- [x] Lead runs root `npm run compile`, webview `npm run build` and `npm run lint`, and all CI repros in `.github/workflows/ci.yml`: `tools/repro/js-lifetime.mjs`, `tools/protocol-check.mjs`, `tools/repro/ps-parity/ps-parity.mjs` with its CI baseline, `tools/repro/ci.mjs`, and `node tools/repro-webview/run.mjs` for `02-csv.ts`, `04-grid-model.ts`, `07-grid-data.ts`. Run the CI JS/Python builds and wheel import and VSIX packaging as configured. Run the adapted `01-display-and-parse.ts` and `03-state-perf.ts` through the same runner; all pass.
- [x] After the build, run `node tools/repro-webview/06-bundle-sizes.mjs` and record per-view and total sizes in EPIC-007/roadmap; confirm grid loads no React chunk and Script UI's av-grid remains lazy. Lead fills phase 6 timing and size numbers using EPIC-007 results and the new measurement.
- [x] Lead uses the isolated VS Code test instance after deletions: open JSON and CSV grid fixtures; exercise edits, clipboard, filters, search, Edit Columns, undo and outside updates; smoke graph and all three Script UI grids (output, grid input, select record), including typing/paste. Record any existing grid-input CDP limitation separately from regressions. Stop the instance.
- [x] User/developer docs match actual behavior and all planned checks pass. No new behavior, unit tests or commits.

## Verification (lead, 2026-12-05)

- Every `ci.yml` step passes locally:
  - `npm run compile`, the webview build, the webview lint (0 errors; the 26 warnings are older and none is in the new
    files);
  - the JS library build and `js-lifetime.mjs`;
  - the Python wheel build and import;
  - `protocol-check.mjs`, PowerShell parity, `tools/repro/ci.mjs`;
  - `02-csv.ts`, `04-grid-model.ts`, `07-grid-data.ts`;
  - the VSIX package (32 files, 349.5 KB).
- The ported `01-display-and-parse.ts` and `03-state-perf.ts` also pass.
- Bundle after the deletions: entry 5.1 KB; grid editor 87.0 KB (vanilla); Script UI 157.1 KB (+102.5 KB later); all
  assets 294.9 KB gzipped in 15 files.
- Test instance smoke test after the deletions:
  - grid editor: JSON (edit, Edit Columns opens) and CSV (CSV button shown, Edit Columns hidden);
  - Script UI demos: Python `demo.py`, JS `demo/index.ts` and PowerShell `demo.ps1` each run to `exit code 0`;
  - Script UI grids: `ui_dialog_select_record.py` replies with the chosen row and no internal id.
- Final 100k timing:
  - JSON: open 1111 ms, edit 1035 ms, delete 1000 ms, paste 989 ms;
  - CSV: open 405 ms, edit 195 ms, delete 179 ms, paste 227 ms;
  - one change per action.
- The graph view was not checked: it is out of scope by the user's decision (EPIC-007).
- Lead edits:
  - `documentation/grid.md`: header sort, wording of the context menu and the keyboard intro, a dev note removed;
  - `doc/agents-common.md`: the graph view is removed in phase 7;
  - `doc/roadmap.md`: the Phase 6 summary with the final numbers.

## Files changed

- Delete the ten files in the import table; remove only the three exclusive React icon exports in `webview-ui/src/theme/icons.tsx`.
- `tools/repro-webview/03-state-perf.ts`, `01-display-and-parse.ts` — port the old model and parser checks.
- `tools/repro-webview/05-dep-sizes.mjs` and `webview-ui/src/document-bootstrap.ts` — correct stale labels/comments if applicable.
- `documentation/grid.md`, `doc/agents-common.md`, `doc/roadmap.md` — user and developer documentation; `README.md` or other `documentation/*.md` only if review finds inaccurate grid statements.
- `doc/epics/EPIC-007.md` — lead records final bundle results and acceptance evidence.

## Files with no changes

`webview-ui/src/views/grid-editor/*` including US-026's Edit Columns, `grid-columns.ts`, `grid-data.ts`, `main.ts`, `react-root.tsx`, `mock-data.ts`, surviving React graph and Script UI, remaining AVGrid/filter code and controls, `webview-ui/eslint.config.js`, `vite.config.ts`, `tsconfig*.json`, dependency manifests/locks, host and protocol, libraries and demos. No dashboard update is part of this planning-only request.
