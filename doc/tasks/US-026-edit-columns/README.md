# US-026 — Edit Columns on av-grid

**Epic:** [EPIC-007](../../epics/EPIC-007.md) · **Status:** implementation complete; lead verification pending

## Goal

Port the JSON-only Edit Columns feature to the vanilla editor, covering the EPIC-007 parity row **Edit Columns (JSON)** and [migration review §1 G2 and §2.2](../../reviews/webview-migration.md), and fix [webview review B11](../../reviews/webview.md). Preserve data across schema changes and send one document change per Apply, including on 100k rows. This is a plan, not authorization to implement it.

## Background

The React `webview-ui/src/components/GridView/GridView.tsx` opens `ColumnsOptions.tsx` from the ColumnsIcon toolbar button for JSON. Its editable inner grid changes visibility, type, key and caption; adds and deletes column rows; validates keys; and rewrites rows on Apply. It uses `parseInt` for number conversion, causing B11. The old popover is resizable, initially sized to the main grid clamped to 240–440 px wide and 160–300 px high. Captions and visibility live only in the view. The old `isStatusColumn` flags must be dropped: av-grid treats them as non-editable chrome.

The [reviewed US-025 plan](../US-025-vanilla-grid-editor/README.md) is the integration contract while its implementation is in progress. This plan relies on `GridEditorModel.ts`, `GridEditorView.ts`, `grid-editor.css`, the JSON-only toolbar slot, model `markDirty`/microtask save, `lastContent`, `blocked()`, grid `getRows()`/`setColumns()`, external identity, `containsStructuredValue`, and the reparse merge of width/order/visibility by surviving key. These names are plan-level names, not a claim that partial files already expose those exact members: adapt to the finished US-025 API, retaining the stated semantics. The plan does not specify a slot identifier or caption merge; add the latter here. No protocol change is needed.

## Implementation plan

- [x] **Share numeric parsing in `webview-ui/src/grid-data.ts`.** Extract a DOM-free `parseGridNumber(value: unknown): number | undefined` for conversion: null/undefined, blank or whitespace, NaN/garbage and non-finite results become undefined; otherwise use `Number(value)` (including booleans as 1/0). Keep `blankToUndefined(value: unknown): number | undefined | null` as the validator adapter: blanks return undefined and invalid nonblank values return null. Thus US-025's validator continues rejecting invalid typed input while conversion removes it. Both call the same parser; do not use `parseInt` or duplicate coercion.

  ```ts
  // Before: ColumnsOptions uses parseInt(value, 10); blankToUndefined separately uses Number.
  // After, conceptual adapter (check blank before parsing):
  const n = parseGridNumber(value);
  return isBlank(value) ? undefined : n === undefined ? null : n;
  ```

  Conversion examples: `""`, `"  "`, `"12abc"` → removed property; `"3.14"` → 3.14; `"1e3"` → 1000. Boolean follows `parseBoolean` in `webview-ui/src/common/utils/parseUtils.ts`: null/undefined → removed; strings equal to `false`, `no`, `0` ignoring case → false; otherwise JavaScript `Boolean(value)` (no trimming). String follows `parseString`: null/undefined or no `toString` → removed; otherwise `value.toString()`. Conversion runs only when the type actually changes.

- [x] **Add a DOM-free apply operation in `webview-ui/src/views/grid-editor/EditColumnsModel.ts`**, used by the editor model and the repro. Define draft rows with stable draft IDs, `oldKey`, `oldDataType`, structured marker, `visible`, `newKey`, `newDataType`, and `newName`; snapshot all current columns including hidden ones in their current order and width. New rows start visible with string type and empty key/caption. Keep original identities even if a key is renamed repeatedly. Validate every final key before any mutation: an empty key yields `Key is required`, an exact duplicate yields `Duplicate key`; match old behavior (no trimming or case folding). Reject any type change of a structured column at this boundary too. An empty column list is valid for JSON.

  Build an operation list once from original columns and final drafts. A final draft with an old key maps that original property's value to its final key; a new draft creates only a column definition, not values in existing rows. Deleted original keys disappear unless their key is reused by a new draft, in which case retain that property's original value, matching the old deleted-key rule. Renames and swaps must use a per-row snapshot of all affected original values and property presence before deleting or writing, so `a→b, b→a`, rename into a deleted key, and cycles do not lose values. Missing properties stay missing; conversion results of undefined delete the destination. Use own-property checks and safe own data-property definition for arbitrary JSON keys such as `__proto__`; never invoke prototype setters. Preserve unrelated properties and row object identity. Prepare column definitions in draft order, preserving width and structured/read-only metadata for existing columns, applying `key`, `name: newName || newKey`, `dataType`, and `hidden: !visible`, with normal editor adapter/validators for new and changed types. Apply rename/delete/type operations in one traversal of source rows, with work proportional to affected columns per row; no per-column row scans, row clones, or re-inference. View-only changes need no row rewrite.

  ```ts
  // Before: React maps and copies rows; parseNumber uses parseInt.
  // After: validate first; read each row's affected sources before any writes.
  const result = applyColumnDrafts(grid.getRows(), currentColumns, drafts);
  if (!result.ok) return result.error; // no mutation or post
  grid.setColumns(result.columns);
  model.markDirty(); // one scheduled save after all updates
  ```

  The actual operation must expose an error result before mutation and publish columns only after successful validation. Ensure the model owns this transaction: flush any pending pre-existing edit before opening the draft, and reject Apply if blocked or the document generation changed since opening. Refresh the existing grid once after the in-place rewrite, reset filters/sort/focus when ordered keys change per US-025 B19, and call `markDirty()` exactly once, including for visibility/caption-only Apply. The scheduled US-025 save serializes once and posts one `gridEditor.changed`; do not separately serialize or post from the popover. Cancel/invalid Apply sends nothing. Dispose or outside content change invalidates and closes an open draft without applying it, including on parse failure; recovery uses the new document. Avoid a stale draft overwriting an outside edit.

- [x] **Extend `webview-ui/src/views/grid-editor/GridEditorView.ts` and add `EditColumnsView.ts`.** Fill the US-025 JSON-only toolbar slot with kit `new IconButton(ColumnsIcon, action, { title: "Edit Columns" })`, `data-name="edit-columns"`; hide it for CSV and disable it whenever the model is blocked. Anchor a kit `PopoverView` to the button's `root`, use `placement: "bottom-end"`, `offset: [0, 2]`, and `resizable: true`. Set initial `size` from main grid bounds clamped to width 240–440 and height 160–300; set `minWidth: 240`, `minHeight: 160`. The upper bounds apply to initial size only; manual resize can grow beyond them, subject to av-grid viewport clamp. Give the content a flex column with a definite height, inner grid `flex: 1 1 auto; min-height: 0`, error line (`role="alert"`) and kit Cancel/Apply buttons. Use theme tokens in `grid-editor.css`; ensure narrow viewports scroll rather than clip controls.

  ```ts
  // Before: US-025 reserves a JSON-only toolbar slot.
  // After: mount a disposable inner grid in the popover's content.
  AVGrid.create<EditColumnRow>(host, {
      rows: drafts, columns: editColumns, getRowKey: row => row.id,
      editable: true, canAddRows: true, canDeleteRows: true,
      rowNoun: "column", disableSorting: true, disableFiltering: true,
      newRow, onEdit, onAddRows, onDeleteRows,
  });
  ```

  Define ordinary editable columns `visible` (`dataType: "boolean"`), `newDataType` (`name: "Type"`, `options: ["string", "number", "boolean"]`), `newKey` (`name: "Key*"`), `newName` (`name: "Caption"`); do not set `isStatusColumn`. `onEdit` fires before the grid writes: on key edit, if caption is empty or equals the previous key, update caption to the new key, then refresh the draft grid after the accepted edit. Mark the draft dirty on accepted edit/add/delete, clear stale validation error, and expose Apply/Cancel. Add/delete callbacks fire before row changes, so read `getRows()` after the operation, including at Apply. Commit an active editor with `commitEdit()` before validation; Cancel destroys it without applying. Because `Column.readonly` is column-wide, use `onEdit` to return `false` for the Type cell on structured rows, including paste and Delete, and visually identify those cells as locked. Its options editor may open, but cannot commit a change; enforce the same rule in the DOM-free operation. This avoids falsely claiming a per-cell readonly API. Other cells on such rows remain editable.

  Pinned declarations: `AVGrid.create<R>(container: HTMLElement | string, options: AVGridOptions<R>): AVGrid<R>`, `getRows(): readonly R[]`, `setColumns(columns: Column<R>[]): void`, `commitEdit(): void`, `refresh(): void`, `destroy(): void` in `webview-ui/node_modules/av-grid/dist/AVGrid.d.ts`; `newRow?: ((index: number) => R) | undefined`, `onEdit?: ((edit: CellEditEvent<R>) => void | boolean) | undefined`, `onAddRows?: ((e: AddRowsEvent<R>) => void | boolean) | undefined`, `onDeleteRows?: ((e: DeleteRowsEvent<R>) => void | boolean) | undefined`, `canAddRows?: boolean | undefined`, `canDeleteRows?: boolean | undefined`, `rowNoun?: string | undefined`, `disableSorting?: boolean | undefined`, `disableFiltering?: boolean | undefined` in `dist/options.d.ts`. `CellEditEvent` includes `row`, `columnKey`, `value`, `previousValue`; `Column` has `dataType?: DataType`, `options?: any[] | (() => any[] | Promise<any[]>)`, `readonly?: boolean`, `validate?: (column: Column<R>, row: R, value: any) => any` in `dist/types.d.ts`.

- [x] **Control dismissal and nested popovers in `EditColumnsView.ts`.** `dist/view/Popover.d.ts` declares `closeOnEscape?: boolean`, `closeOnOutside?: boolean`, `onOutside?: (e: Event) => void`, `ignoreOutside?: string`, `size?: PopoverSize`, `minWidth?: number`, `minHeight?: number`, and `onResize?: (size: PopoverSize) => void`; the first three are explicitly internal options, so pin this integration to the installed av-grid version. Construct with `closeOnEscape: false`, `closeOnOutside: false`, and handle outside in `onOutside`: commit any active editor first, then close only if still unchanged. The anchor is exempt from outside handling; make its second click follow the same unchanged-only rule. Handle Escape at document bubble phase only when the event has not already been handled by an inner editor/menu: close an unchanged draft; retain a changed draft. Let Escape in an active cell editor cancel that edit first. Explicit Cancel always discards. Remove handlers and destroy grid, buttons and popover on every close/disposal.

  An inner Type options list mounts on the document body (or nearest open dialog), as described in `C:/projects/av-grid/docs/api.md` “Where a popover mounts”; it is not a DOM descendant of the kit popover. Track inner av-grid popover roots while this inner grid owns the active interaction using `Popover.onOpenChange(listener: (root: HTMLElement, open: boolean) => void): () => void` (`dist/view/Popover.d.ts`), and exempt pointer targets inside those roots in `onOutside`. Remove the subscription and tracked roots on disposal. Do not use a blanket `.avg-popover` exemption that admits unrelated popovers. The options editor handles its own Escape; do not intercept it in document capture. Verify selection, Escape, outside click, context menu and stacking in the test instance, including a clean draft: a click in the detached options list must never close the outer popover. If ownership cannot be reliably identified from the installed API, scope tracking to the active inner editor and explicitly close unrelated popovers before opening this one; do not change av-grid.

- [x] **Preserve captions in `GridEditorModel.ts` reparse merge.** Extend US-025's existing key-based width/order/visibility merge to carry the current caption (`name`) for surviving keys, including custom captions; new keys get inferred/default names, removed keys lose their state. Fresh inference still supplies type, validators, formatting and structured marker. Thus type selections are also ephemeral: after an outside change/reparse, types are inferred from the new values, while surviving captions/visibility/order/width persist for this editor session. Reopening the file resets view state. Undo is an outside change and follows the same rule.

  ```ts
  // Before (US-025): merge surviving width, order and hidden.
  // After: merge those plus name, but keep fresh inferred type/format.
  merged = { ...inferred, width: previous.width, hidden: previous.hidden, name: previous.name };
  ```

- [x] **Extend `tools/repro-webview/04-grid-model.ts`** after US-025 ports it to the DOM-free model. Use its injected post collector and grid port; exercise real model Apply and await the scheduled microtask. Check rename, deletion, swap/cycle and reused keys, property absence, unchanged-type values, added columns, structured conversion rejection, blank/garbage/decimal/exponent number conversions, boolean/string conversion, duplicate and empty errors before mutation, and exactly one post and one serialization for a successful multi-change Apply; errors and Cancel produce zero posts. Preserve existing US-025 checks. This is an executable headless repro, not a unit-test framework.

## Implementation notes

- Kept `parseGridNumber` beside `blankToUndefined` in the av-grid-free `grid-columns.ts`; `grid-data.ts` re-exports it for consumers.
- Draft Apply is one DOM-free operation with one pass over rows and snapshots only affected source properties per row. New rows retain a reused deleted key's original value; row objects are never cloned.
- The JSON toolbar slot is populated by `EditColumnsView`; shared clipboard key routing is factored into `grid-clipboard.ts` for the main and inner grid.
- Draft dismissal tracks the inner grid's detached av-grid popover roots through the installed `Popover.onOpenChange` API.
- **Lead changes during verification:**
  - **A new column crashed Apply.** av-grid's column validation (`C:/projects/av-grid/src/validate.ts:425-439`) throws
    `Unknown column "<key>"` for a column whose key no sampled row holds, unless the column is computed. That hits a
    column added in Edit Columns, and also a CSV whose header has more columns than its rows, or supplied column
    metadata for a missing key. `GridEditorView.mapColumns(columns, rows)` gives such columns a plain `formatValue`
    (the raw value; JSON for objects), which marks them as computed. `keysWithData` stops scanning once every key is
    found. Recorded as an av-grid ask.
  - **Property order.** A type change on the same key deleted and re-created the property, so it moved to the end of
    every object. `applyColumnDrafts` now overwrites it in place, so its position is kept. Renamed keys still move to
    the end, as in the old editor.
  - **Repro typo.** `04-grid-model.ts` read `renamedProto` instead of `"renamed-proto"`.

## Concerns

All decisions are resolved above. In particular, visibility and captions are session view state rather than file data, and a later reparse preserves them only by surviving key. A structured column is protected at both UI commit and model boundaries; av-grid's column-level `readonly` cannot make only selected Type cells truly read-only. Apply uses simultaneous source values to avoid collisions, and `__proto__` must be handled as data. A document change invalidates the draft rather than attempting a merge. The popover dismissal options are marked internal by av-grid; nested-list behavior must be verified against the installed version. No av-grid changes are planned.

## Acceptance criteria

- [x] Lead builds and lints the webview and runs `node tools/repro-webview/run.mjs 04-grid-model.ts`; all existing and new checks pass. Run the project's applicable CI/headless checks; no new unit tests.
- [x] In the isolated VS Code test instance, on a JSON fixture use the Columns button to hide/show, rename, change caption, change type, add and delete columns; Apply produces correct rows and column order and exactly one host post. Verify key/caption auto-rename, empty/duplicate errors and recovery, swap/reused-key safety, and Cancel without a post. Confirm decimal, exponent, garbage and blank B11 values; unchanged types and nested objects/arrays survive intact, and structured Type changes are rejected by keyboard, paste and dropdown.
- [x] Verify clean Escape/outside closes; dirty Escape/outside stays open; Cancel discards. With a clean and a dirty draft open the Type list, select by mouse/keyboard, Escape the list, and click outside: the detached inner popover is visible and usable, outer dismissal follows the rules, focus returns sensibly, and no listeners or popovers survive close. Resize and check viewport edges and Dark+, Light+, High Contrast.
- [x] Verify JSON parse error/non-tabular state disables the button; CSV hides it. An outside edit or undo during an open draft closes it without a stale post. On subsequent reparse verify surviving caption, hidden flag, width and order; new/removed keys and freshly inferred types behave as specified, filters/sort/focus reset on key change, and reopening resets view state.
- [x] On 100k rows Apply a multi-column rename/delete/conversion and inspect instrumentation: one row traversal, one serialization, one `gridEditor.changed`; UI remains responsive and data is correct. Stop the isolated instance after checking.

## Verification (lead, 2026-12-05)

- Build, lint (0 errors), `04-grid-model.ts` (42 checks, incl. the Edit Columns transaction, rejection before mutation,
  cancel / outside change, caption merge, `__proto__`), `02-csv.ts`, `07-grid-data.ts` pass. Grid editor bundle
  84.2 → 87.0 KB gzipped.
- Test instance, real input, `t-cols.grid.json` (`price` as text "3.14", "12abc", "1e3", ""):
  - one Apply changed `price` to number (3.14, 1000, the garbage and blank values removed: B11), renamed `qty` → `count`
    (the caption followed) and hid `active` (view state; the data stays). One save.
  - A type change keeps the property's position. The structured `tags` column's Type stays `string`.
  - "Duplicate key" shows and blocks Apply. Cancel discards.
  - A clean Escape closes; Escape with a dirty draft keeps the popover open. An outside change while a dirty draft is
    open closes it without writing.
  - A new column `note` is added, and typing into it saves `"note":"hello"`.
  - A CSV header longer than its rows (`a,b,c` over `1,2`) opens with no error.
- 100k JSON: renaming `label` and converting `code` to number in one Apply gave one document change 1.23 s after the
  click (including the host's 19 MB replace). The webview's long task was 156 ms (one pass and one serialize).
- Not exercised: choosing a Type with the mouse in the options list (keyboard selection was used).

## Files changed

- Lead: `webview-ui/src/views/grid-editor/GridEditorView.ts` (`mapColumns` rows parameter, `keysWithData`),
  `EditColumnsModel.ts` (in-place type change), `tools/repro-webview/04-grid-model.ts` (check typo).

- `webview-ui/src/grid-columns.ts` and `webview-ui/src/grid-data.ts` — shared number parser and validator adapter.
- `webview-ui/src/views/grid-editor/EditColumnsModel.ts` — DOM-free draft validation and transactional row/column transformation.
- `webview-ui/src/views/grid-editor/EditColumnsView.ts` — inner grid and popover lifecycle.
- `webview-ui/src/views/grid-editor/GridEditorModel.ts` — Apply transaction, save integration and caption merge.
- `webview-ui/src/views/grid-editor/GridEditorView.ts`, `grid-editor.css` and `grid-clipboard.ts` — toolbar integration, blocked state, styling and shared clipboard routing.
- `tools/repro-webview/04-grid-model.ts` — headless scenarios.

## Files with no changes

`webview-ui/src/ui/popover.ts`, kit controls/icons, av-grid and its package, old React `components/GridView/*` and `common/utils/parseUtils.ts` (removed later by US-027), host and `shared_internal` protocol, Script UI, graph, client libraries, demos and user documentation. No dashboard or epic change is required for implementation.
