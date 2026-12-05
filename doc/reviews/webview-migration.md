# Webview migration plan: av-grid 2.14.1 and React → framework-free TypeScript

Companion to `webview.md` (bug numbers `B*` and refactorings `R*` refer to it). Paths without a prefix are under
`webview-ui/src/`; `av-grid/…` is `C:\projects\av-grid`. Line numbers are against interactive-script `1131661` and
av-grid 2.14.1.

**Verdict.** Do both. Use av-grid for every grid **and** for the virtualized output list, popovers and menus.
Convert the webview to plain TypeScript one view at a time, starting with the grid editor. Use the official
`av-grid/react` wrapper only as a stopgap for the three grid commands in the Script UI, and only if the
OutputView conversion is delayed. Fix the data-loss bugs (B1-B7) in the current code first and ship them as a
patch, because the migration takes weeks and those bugs affect users now. Total effort is **≈ 13-18 person-days**.
**About 9k lines and 15 runtime dependencies are deleted**, and the grid editor's load drops from **≈ 240 KB to
≈ 95 KB gzipped**. There are no blockers. The four upstream av-grid items in §2.4 are workarounds, not
prerequisites.

---

## 1. Inventory: where the old grid is used

The old grid is `controls/AVGrid/` (4,341 lines) on top of `controls/RenderGrid/` (2,049 lines). It is mounted in
five places.

| # | Site | Mode | Features used |
|---|---|---|---|
| G1 | **Grid editor**: `components/GridView/GridView.tsx:220-234`, model `GridViewModel.ts` | editable | edit (text, boolean toggle, Space and Enter rules), add row (button, Ctrl+Insert, menu), delete rows (Ctrl+Delete, menu), copy (TSV, single-cell raw value), paste (TSV with tiling and expand-to-fit, adds rows), Delete clears the range, sort (header click: asc → desc → none), options **filters** with a filter bar under the toolbar (`FiltersProvider` + `FilterBar`, `GridView.tsx:121-125,219`), search + highlight, column resize and reorder (react-dnd), controlled focus (`setFocus` in the model), `onVisibleRowsChanged` for the `[x of y rows]` count, rows held in place while sorted or filtered after an edit (`RowsModel.freezeRows`) |
| G1a | Grid editor toolbar | — | Copy as JSON/CSV/formatted HTML of the *visible* rows (`useCopyItems.tsx`), Save as JSON/CSV (`useSaveAsItems.tsx`), CSV options popover (`CsvOptions.tsx`), **Edit Columns** popover (`ColumnsOptions.tsx`: show/hide, rename key, caption, type; rewrites rows) |
| G2 | **Edit Columns** inner grid: `ColumnsOptions.tsx:330-342` | editable | edit, `options` dropdown (type), boolean column (visible), add/delete rows (`entity="column"`), `disableSorting`; *all four columns are `isStatusColumn`* (`ColumnsOptions.tsx:57-85`) |
| G3 | **output.grid**: `OutputView/Commands/CommandGridView.tsx:124-135` | read-only | sort, search + highlight (own search box), resize/reorder, copy, focus kept per item (`useItemState`), `scrollToFocus`, `growToHeight={400}`, `growToWidth="100%"`, `disableFiltering`; "open in separate window" button |
| G4 | **input.grid**: `CommandGridInput.tsx:129-140` | editable | edit, add/delete rows (unless `editOnly`), `options` dropdown, `readonly`/`hidden` columns (`useGridColumns`), fixed 300 px height, read-only after the answer |
| G5 | **input.selectRecord**: `CommandSelectRecordView.tsx:171-183` | select | checkbox column (`SelectColumn`, multiple) or row click (single, `onClick`), `selected` Set, read-only after the answer (disables the checkboxes), search + highlight, `growToHeight={400}` |

`RenderGrid` is also used without AVGrid by `OutputView/OutputItemList.tsx:114` (the virtualized output list,
with measured row heights), `controls/List.tsx` (inside `ComboSelect` and the filter checklist) and
`controls/PopupMenu.tsx`.

Not used by any site: `displayFormat` other than text (no caller sets it, and `GridColumn` has no such field),
`cellFormater`/`editFormater`/`cellRenderer` overrides (only `SelectColumn` uses renderers), `rowCompare`,
`validate`, `formatValue`, `fitToWidth`, `loading`.

---

## 2. Feature mapping, old → av-grid 2.14.1

Checked against `av-grid/docs/api.md` and `av-grid/src` (option names below are taken from `src/options.ts`).

### 2.1 Direct mappings (rename only)

| Old (`AVGridProps` / `Column`) | av-grid |
|---|---|
| `rows`, `columns`, `getRowKey` | same |
| `Column.key/name/width/hidden/dataType/options/readonly/isStatusColumn` | same names |
| `Column.resizible` | `resizable` (spelling) |
| `Column.dataAlignment` | `align` |
| `Column.haderRenderer` / `cellRenderer` | `headerRender` / `render` (returns string or Node) |
| `Column.filterType: "options"` | same (default); also `"text"` and `null` |
| `focus` + `setFocus(SetStateAction)` | `focus` + `onFocusChange(focus)`; echoing it back is safe (`api.md` §Focus) |
| `selected: ReadonlySet` + `setSelected` | `selected: string[]` + `onSelectionChange(keys)`; `selectColumn: true` replaces the `SelectColumn` entry in `columns` |
| `onClick(row, col)` / `onDoubleClick` | `onCellClick(cell, e)` / `onCellDoubleClick(cell, e)` |
| `onCellClass(row, col)` | `onCellClass(cell)`; also `rowClass`, `Column.cellClass` |
| `searchString` + `HighlightedTextProvider` | `searchString`; highlighting is built in (`highlightSearch`) |
| `filters` + `FiltersProvider.setFilters` + `onGetOptions` | `filters` + `onFiltersChange` + `onGetOptions` (same 4-argument signature, `av-grid/src/types.ts:633-638`) |
| `FilterBar` under the toolbar | `filterBar: true` (above the grid) or `AVGrid.createFilterBar(container, { grid })` for any slot |
| `disableSorting`, `disableFiltering`, `growToHeight`, `growToWidth`, `rowHeight`, `fitToWidth` | same (`growTo*` take CSS strings: `"400px"`) |
| `onVisibleRowsChanged()` | `onVisibleRowsChange(rows)`, so the record count is `rows.length` |
| `onColumnsChanged` | `onColumnsChange(columns)` |
| `entity="column"` | `rowNoun: "column"` |
| `scrollToFocus` | `scrollToRowAfterPaint(i, "center")` after create (`api.md` §Scrolling right after the rows changed) |
| `loading` | not used; drop |
| Context menu (Copy, Paste, Insert/Add/Delete N rows) | built in, plus Copy with headers / as JSON / as HTML table; extend it with `getContextMenuItems` |
| keyboard map in `documentation/grid.md` | every listed key exists (`api.md` §Keyboard reference), plus Ctrl+X, Ctrl+Shift+C, Alt+↓ (filter), Ctrl+Shift+Insert/Delete (columns) |

### 2.2 Needs a small adapter

| Old | av-grid | Adapter |
|---|---|---|
| `editRow(columnKey, rowKey, value)`: the host writes into immer state | `editable: true` + `onEdit(e)`; **the grid writes `row[key] = value` itself**, then calls `onEdit` | Rows must be plain mutable objects (not immer-frozen: R5). The grid editor reads `grid.getRows()` as the source of truth. `onEdit` only schedules a save. |
| `onAddRows(count, index) → R[]` (the host creates and inserts) | `canAddRows` + `newRow(index)` + `onAddRows(e)` (fires **before** the insert; the grid builds a **new** rows array, `StructureModel.ts:87-90`) | `newRow` returns `{ [idColumnKey]: nextId() }`; save in a microtask |
| `onDeleteRows(keys)` | `canDeleteRows` + `onDeleteRows(e)` (before; return `false` cancels) | same |
| `onDataChanged()` (fired by the grid after edits, adds, deletes, pastes) | **no equivalent**; a paste of N cells fires `onEdit` N times | `scheduleSave = () => queueMicrotask(save)` with a dirty flag, called from `onEdit`/`onAddRows`/`onDeleteRows`. That gives one host edit per user action (also fixes B12). |
| `readonly` (G5 after the answer: checkboxes disabled) | no grid-level read-only for the checkbox column (option list in `src/options.ts`; `readonly` exists only per column, `types.ts:365`) | After the answer, set `selectColumn: false` and keep `selected` for the highlight (`avg-row-selected` is applied without the checkbox column, `SelectedModel.ts:91-98`), or put back the old keys in `onSelectionChange` |
| `SelectRecord` single mode via `onClick` → `selected` | same, via `onCellClick` → `grid.setSelected([key])` | — |
| Edit Columns grid (G2) marks every column `isStatusColumn` | `isStatusColumn` means *never edited, not focusable, not copied* (`api.md` §isStatusColumn) | Drop the flag; pin the first column with `pinned: "left"` if wanted |
| `HeaderCell` + react-dnd reorder (`HeaderCell.tsx:162-183`) | built-in drag reorder (`disableColumnReorder` to turn it off) | — |
| Copy as JSON/CSV/formatted (G1a, visible rows) | `grid.getVisibleRows()` + av-grid's `recordsToCsv` (`index.ts:190`); `copySelection("copyAsHtmlTable")` covers the selection only | keep the three toolbar items; HTML by string template (R3) |
| CSV parse/serialize (`csvUtils.ts`: csv-parse/csv-stringify) | `csvToRecords(text, withColumns, delimiter)` and `recordsToCsv(records, columns, { header, headerNames, delimiter })` (`av-grid/src/core/csv.ts`), lenient about column count | Fixes B2. Duplicate header names still collapse in `withColumns` mode, so make header names unique before building records (B4). |
| Number cell cleared → `0` (B10) | same in av-grid: `defaultValidate` uses `Number(val)` (`gridUtils.ts:531-534`) | Per-column `validate: emptyToUndefined` for number columns until av-grid changes it |
| CSV numeric strings sort as text (B18) | same (`gridUtils.ts:34-56`; documented under `dataType`) | `sortValue: (r) => toNumberOrString(r[key])` for columns whose sampled values all look numeric |
| Nested objects show `[object Object]` (B9) | same, `String(value)` (`view/DataCell.ts:572-586`) | `formatValue: (c, r) => JSON.stringify(r[c.key])` + `readonly` for columns that hold objects |

### 2.3 What av-grid fixes on its own

- **B7** zero shown as blank: av-grid prints numbers with `String(value)` (`view/DataCell.ts:581-583`; `hideZero` is off by default).
- **B17** "undefined" on copy, **R7** the per-cell edit subscription, the **grid half of B8** (one repaint per paste;
  `README` "Pasting into 1,000 cells: 1 repaint").
- Filters become available in G3 and G5 at no cost (fixes the docs mismatch B22 if turned on).

### 2.4 What av-grid lacks (exact), and what to ask upstream

| Gap | Evidence | Workaround here | Upstream ask |
|---|---|---|---|
| Batch "data changed" callback | no such option in `src/options.ts` | microtask coalescing (above) | `onEditBatch` / `onRowsChange(rows)` after a paste, delete or structural change |
| Grid-level read-only selection | `options.ts` has `selectColumn`/`selected`/`onSelectionChange` only | `selectColumn: false` after the answer | `selectionReadonly` |
| `Number("") → 0` in `defaultValidate` | `gridUtils.ts:531-534` | column `validate` | treat blank as `undefined` |
| Numeric-string sort | `gridUtils.ts:34-56` | `sortValue` | `localeCompare(…, { numeric: true })` |

Nothing else in sections 1 and 2.1 is missing.

### 2.5 Behavior changes users will notice

1. **Enter commits and moves down** (av-grid: "Enter, Tab, ↑, ↓ … commits, then move"); the old grid committed
   and stayed (`EditingModel.ts:196-200`). `documentation/grid.md` says "Confirms edit and exits edit mode".
2. **↓ on the last row / Tab off the last cell adds a row** when `canAddRows`. The row is taken back if left empty.
3. Clicking a focused cell opens the editor with the caret where you clicked (old: whole text, no selection).
4. Ctrl+Insert on a sorted or filtered grid inserts and holds the order (old: beep, menu item disabled,
   `EditingModel.ts:234-237`).
5. The context menu also offers column insert/delete unless `canAddColumns`/`canDeleteColumns` stay off (default
   off, so no change unless enabled). Copy-as items appear in the menu.
6. If `columns` is left out, inferred header captions are humanized (`firstName` → "First Name"); the grid editor
   must pass explicit `name = key` (it already builds columns with `detectColumns`).
7. Look: borders, selection and hover come from av-grid's tokens mapped from VS Code (§3.3), which also fixes B13.

---

## 3. Integration shape

### 3.1 If the swap happens while React is still there (stopgap)

Do not write a wrapper. av-grid ships one: `import { AVGrid } from "av-grid/react"` (subpath export, React is an
optional peer; `av-grid/docs/react-api.md`). It mounts the vanilla grid in a `<div>` ref, passes prop changes to
`setOptions`, proxies inline callbacks so they do not need to be stable, and `ref.current` is the grid instance.
`sort`, `filters`, `selected`, `focus` and `searchString` can be kept in React state and echoed back (`react-api.md`
§Props that hold grid state). The only rule: **the host element needs a definite height**. G3 and G5 already set
`growToHeight`; G1 is a flex child (give it `flex: 1 1 auto; min-height: 0`); G4 has a 300 px wrapper.

### 3.2 Vanilla (target)

```ts
// GridEditorView.ts (sketch)
this.grid = AVGrid.create(this.gridHost, {
    rows, columns, getRowKey,
    editable: true, canAddRows: true, canDeleteRows: true,
    newRow: () => ({ [idColumnKey]: model.nextId() }),
    filterBar: false, searchString: model.search,
    onEdit: model.scheduleSave, onAddRows: model.scheduleSave, onDeleteRows: model.scheduleSave,
    onVisibleRowsChange: (r) => this.count.textContent = countText(r.length, model.rowCount),
});
this.own(() => this.grid.destroy());
AVGrid.createFilterBar(this.filterSlot, { grid: this.grid });
// outside content change:  grid.setColumns(cols); grid.setRows(rows)
```

`model.save()` serializes `grid.getRows()` (JSON) or `recordsToCsv(grid.getRows(), …)` (CSV). This is where R2
(one content pipeline) lives.

### 3.3 Theming

av-grid reads only `--avg-*`, and each falls back to a `--p-*` token (`api.md` §Theming). Set the `--p-*` tokens
once in a static `theme.css`, per theme kind, from VS Code variables. VS Code puts `vscode-light` /
`vscode-dark` / `vscode-high-contrast` on the webview `<body>`. Copy the token table from
`C:\projects\vscode-persephone-boards\src\theme\pThemeContract.ts`, which already gives a light and a dark fallback
for each of `--p-bg`, `--p-bg-dark`, `--p-text`, `--p-text-muted`, `--p-accent`, `--p-border-light`,
`--p-selection-bg`… (Persephone itself does the same in `src/renderer/theme/p-vars.ts`). For high contrast, add
`--avg-selection-border: var(--vscode-contrastActiveBorder)` on `[data-type="render-grid"].avg-grid`. A theme switch
then costs zero repaints (av-grid `README`). The rest of the webview's CSS should use the same `--p-*` tokens, which
replaces `theme/color.ts` and fixes B13.

### 3.4 Bundle size

Measured with `tools/repro-webview/05-dep-sizes.mjs` (each dependency bundled alone, minified, gzipped) and from
`media/assets` of the current build.

| Load | Today (gz) | After av-grid + vanilla (gz, estimate) |
|---|---|---|
| Grid editor | entry 111 + shared grid chunk 72 + GridView 57 ≈ **240 KB** | av-grid 74 (CSS included, `dist/av-grid.js`) + app ≈ 15-20 ≈ **90-95 KB** |
| Script UI panel | entry 111 + shared 72 + OutputView 10 ≈ **193 KB**, +35 on the first date dialog | ≈ 20 KB without grids; +74 when the first grid command arrives (load av-grid with `import()` from the entry factory) |
| Graph view | entry 111 + GraphView 24 ≈ **135 KB** | ≈ 30 KB (d3 parts + view) *(dropped in EPIC-008: the graph view was removed, not ported)* |

Where the weight comes from today: react + react-dom 57, `react-dom/server` 53 (only for "Copy formated", R3),
react-datepicker 47, csv-parse/stringify 22, moment 20, react-tooltip 16, react-dnd 15, emotion 14, floating-ui 10,
zustand+immer 7, react-error-boundary 4.

### 3.5 What gets deleted

- After the av-grid swap: `controls/AVGrid/` (all of it, including `filters/`), `controls/ListMultiselect.tsx`,
  `controls/useResolveOptions.ts`, `controls/Chip.tsx`, `common/utils/csvUtils.ts`, `common/utils/formatedRecords.tsx`;
  dependencies `react-dnd`, `react-dnd-html5-backend`, `csv-parse`, `csv-stringify`, `moment` (its only use is
  `avGridUtils.ts:86-94`). **≈ 4.9k lines.**
- `controls/RenderGrid/` (2,049) goes when its other three users go: `OutputItemList` → av-grid
  `MeasuredRowGrid` (what Persephone's `editors/log-view/LogBodyView.ts:116` uses), `List`/`ComboSelect` →
  av-grid `VirtualList` in a `Popover`, `PopupMenu` → av-grid `showMenu`.
- After the vanilla conversion: everything React/Emotion (`common/classes/{state,model,view}`, `dialogs/`,
  `controls/*` replaced by the minimal kit in §4.2, `theme/global-styles.ts`, `theme/color.ts` → `theme.css`). In
  total **≈ 9k lines** removed and ≈ 3-3.5k added.

---

## 4. React → framework-free TypeScript

### 4.1 Is it worth it?

Yes. The arguments are specific to this webview:

- **Most of the code already avoids React.** Models are classes (`TModel`/`TComponentModel`); the grid is imperative
  underneath; `ForceGraphModel` (501 lines) draws on a canvas with d3, and `ForceGraph.tsx` is a 43-line shell.
  React's role is mostly reconciling the output list and the dialogs.
- **What React gives here, it gives badly.** Immer-frozen global state causes B8. `useComponentModel` passes props
  into a model during render. `TModel` runs `postCreate` in a `setTimeout` (`common/classes/model.ts:29`). The
  grid needs mutable rows, which conflicts with the immer state.
- **The replacement building blocks already exist** in av-grid, which the webview will depend on anyway: `Popover`,
  `VirtualList`, `Menu`/`showMenu`, `createButton`/`createIconButton`, `MeasuredRowGrid`, `Observable`/`Model`,
  `Subscription`, `recordsToCsv`/`csvToRecords` (`av-grid/src/index.ts:74-191`). They are themed by the same
  `--p-*` tokens.
- **Owner consistency**: Persephone's renderer and av-grid are framework-free; one style across the owner's projects.
- **Cost of keeping React**: 15 runtime dependencies to keep updated in an extension released about once a year.

The case against: the conversion is 2-3 weeks of work with no new features, and it carries a risk of focus and
keyboard regressions in the dialogs. The order below keeps each step shippable to limit that risk.

### 4.2 The minimum framework (do not copy Persephone wholesale)

Persephone's `VanillaView` (`uikit/shared/vanilla-view.ts`, 317 lines) handles ownership claims, schedulers and
failed mounts for an app with hundreds of views. This webview needs less:

| Piece | Size | Notes |
|---|---|---|
| `View<P>` base | ~60 lines | `root`, `mount()`, `update(props)`, `dispose()`, `own(cleanup)`, `listen(el, type, fn)`; children disposed first. Same lifecycle words as Persephone's so a later move to a shared package is mechanical. |
| State | 0-30 lines | Use av-grid's `Observable<T>` (`get/set/update/subscribe/batch`, `core/observable.ts:37-133`), or a 30-line `Store<T>`. No immer. Big collections are plain arrays and maps with explicit change events. |
| `h(tag, attrs, ...children)` | ~30 lines | DOM helper; `data-type` / `data-*` for state (Persephone uikit rule 1). |
| Styles | static `.css` per view | Imported by the view; tokens from §3.3. Keep **one** stylesheet in the entry, because the host reads `manifest["index.html"].css[0]` (`src/web-view/BaseView.ts:205`) and fails if the entry has no CSS. |
| Icons | ~34 SVG strings | Mechanical port of `theme/icons.tsx`. |
| `renderUiText(uiText)` | ~40 lines | Replaces `UiTextView`; styles are applied via `element.style`. |

Controls: Button and IconButton (av-grid `createButton`/`createIconButton`), TextField (input + end buttons),
TextArea (auto-grow), Checkbox and Radio (native inputs styled with tokens), ComboSelect (input + `Popover` +
single-pick `VirtualList`), spinner (CSS), menus (`showMenu`), tooltips (`title`). **Date**: `<input type="date">` for
`inline.date`. For the `input.date` dialog (an inline calendar today, `CommandDateInputView.tsx:66-70`), either use the
native input (behavior change: a popup picker instead of a calendar that is always visible) or write a small month
grid (~200 lines). **Error boundary**: try/catch around each entry's `mount` and `update`, rendering the same
JSON + error fallback.

### 4.3 Per-area effort

| Area | Today | Vanilla work | Effort |
|---|---|---|---|
| Foundation (§4.2 + controls + `theme.css` + entry dispatcher replacing `main.tsx`/`App.tsx`) | `controls/` 2,450, `common/` 591, `theme/` 825, `dialogs/` 206 | rewrite as the kit above, mostly from av-grid parts | 2-3 d |
| **Grid editor** (G1, G1a, G2) | `components/GridView/` 1,059 + grid | `GridViewModel` mostly kept (drop immer, add R2 pipeline); toolbar; CSV options and Edit Columns in `Popover`s (Edit Columns is itself an av-grid); copy/save menus | 3-4 d |
| **GraphView** | 78 + `ForceGraph` 595 | replace the 43-line React shell and `TComponentModel` props; canvas code unchanged *(dropped in EPIC-008: the graph view was removed, not ported)* | 0.5-1 d |
| **Script UI / OutputView** | 2,684 (18 command views, 1,723 lines) | `OutputModel` (array + `Map` index, per-item UI state), list on `MeasuredRowGrid`, entry factory map `command → view` (Persephone's `log-entry-view-factories.ts` shape), 18 entry views; G3-G5 on av-grid | 5-7 d |
| Cleanup and verification | — | remove dependencies and eslint react plugins; dev-instance pass in Dark+, Light+, HC; every demo script in `demo/` and `python_demo/` | 1-2 d |

### 4.4 Dependencies that disappear, and what replaces them

| Dependency | Replacement |
|---|---|
| `react`, `react-dom` (incl. `/server`) | `View` base + `h()`; HTML copy via string template |
| `@emotion/react`, `@emotion/styled` | static CSS + `--p-*` tokens |
| `zustand`, `use-sync-external-store`, `immer` | av-grid `Observable` / plain fields + events |
| `react-dnd`, `react-dnd-html5-backend` | av-grid column reorder (their only user, `HeaderCell.tsx`) |
| `react-datepicker` (+ its CSS in `global-styles.ts`) | `<input type="date">` (+ optional small calendar) |
| `react-tooltip` | `title` attribute |
| `@floating-ui/react` | av-grid `Popover` (anchor to element or point, flips, Escape and outside-click) |
| `react-error-boundary` | try/catch per entry |
| `clsx` | `classList.toggle` / 5-line helper |
| `csv-parse`, `csv-stringify` | av-grid `csvToRecords` / `recordsToCsv` |
| `moment` | none (dead path) |
| `uuid` | `crypto.randomUUID()` |
| `tinycolor2`, `@types/tinycolor2` | none (unused today) |
| dev: `@vitejs/plugin-react`, `eslint-plugin-react-hooks`, `eslint-plugin-react-refresh`, `@types/react*` | none |

Kept: `d3` (import only `d3-force`, `d3-zoom`, `d3-drag`, `d3-selection`), `av-grid`. *(`d3` and `@types/d3` were removed in
EPIC-008 with the graph view.)*

### 4.5 Recommended order, and why

**Convert one view at a time; av-grid arrives with the vanilla grid editor.** Use the React wrapper only to bridge
G3-G5 if the OutputView conversion is delayed.

Reasons:
1. The three views are already separate entry points (`App.tsx` lazy-imports per `viewType`). A vanilla entry
   dispatcher can load either a vanilla view or the remaining React view, so React stops loading for the grid editor
   on the day it is converted.
2. Putting av-grid into the *React* GridView first means writing integration (state echo, focus, filters provider
   replacement) that is thrown away a week later. The vanilla grid editor needs the same av-grid integration plus
   about two days of controls, and those controls are reused by every later view.
3. The grid editor carries all the data-loss bugs and most of the value; GraphView is nearly free (dropped in EPIC-008); OutputView is
   the largest and riskiest, so it goes last, when the kit is proven.
4. `av-grid/react` costs nothing to write (it ships with av-grid). If OutputView has to wait, G3-G5 can still move to
   av-grid so that `controls/AVGrid/` can be deleted early.

### 4.6 Steps (each verifiable on its own)

| # | Step | Files | Verify |
|---|---|---|---|
| 0 | **Hotfix release** in the current code: B1 (re-parse current text), B2 (`relax_column_count`, no write from zero columns), B3 (`isCsv` from `viewType`), B4 (recompute columns), B5 (`maxRowId`), B6 (refuse non-tabular JSON), B7 (number display) | `GridViewModel.ts`, `useGridData.ts`, `csvUtils.ts`, `avGridUtils.ts` | the `tools/repro-webview` scripts and the fixtures in the dev instance |
| 1 | Add `av-grid@2.14.1`; add `theme.css` with the `--p-*` table per `body.vscode-*`; move `detectColumns` and the content pipeline (R2) to framework-free `grid-data.ts` using av-grid's csv | `package.json`, `src/theme.css`, `src/grid-data.ts` | `npm run build`; node script round-trips the fixtures |
| 2 | Foundation kit: `View`, `h`, icons, `renderUiText`, Button/TextField/TextArea/Checkbox/Radio/ComboSelect/Menu/Popover wrappers; vanilla `main.ts` dispatcher that still lazy-loads the React `OutputView`/`GraphView` | `src/ui/*`, `src/main.ts`, `src/App.tsx` (shrinks to the React fallback) | Script UI and graph unchanged in the dev instance |
| 3 | **Vanilla grid editor on av-grid** (G1, G1a, G2): toolbar, search, count, filter bar, CSV options, Edit Columns, copy/save menus, microtask save | `components/GridView/*` → `views/grid-editor/*` | dev instance: edit/paste/undo/outside change on JSON and CSV fixtures; 100k-row JSON; Dark+/Light+/HC screenshots; grid editor no longer loads React chunks |
| 4 | ~~Vanilla GraphView~~ *(dropped in EPIC-008: the graph view was removed, not ported)* | `components/GraphView/*`, `controls/ForceGraph/ForceGraph.tsx` | open an `*.fg.json` |
| 5a | *(optional bridge)* G3-G5 to `av-grid/react` inside the React OutputView; delete `controls/AVGrid/` | 3 command files | demo scripts `ui.show.gridFromJsonArray`, `ui.dialog.selectRecord`, `ui.dialog.gridInput` |
| 5 | Vanilla OutputView: `OutputModel`, `MeasuredRowGrid` list, entry factory, 18 entry views (G3-G5 on vanilla av-grid), per-entry error fallback | `components/OutputView/*` → `views/output/*` | every script in `demo/` and `python_demo/`; 10k-line log loop stays responsive (B8) |
| 6 | Delete React, Emotion and the dependencies in §4.4; delete `controls/RenderGrid/`, `common/classes/*`, `dialogs/*`; update eslint config | `package.json`, `eslint.config.js`, folders | `npm run build`, bundle sizes vs §3.4 |

### 4.7 Risks and open questions for the owner

- **Focus and keyboard regressions**: `handleVSCodeDoubleFocus.ts` restores focus after VS Code refocuses the body.
  The vanilla dialogs must keep `focusin` tracking working; test Tab order and Enter-to-submit in every dialog.
- **Enter moves down** after a commit (§2.5) changes documented behavior: accept it and update `grid.md`, or ask av-grid
  for an option.
- **Rows are mutated by the grid**: everything that used to rely on immutable rows (the select-record `result`
  objects, the grid-input `result`) must copy rows before replying (`removeIdColumn` already copies).
- **Date dialog look**: native picker or a small calendar?
- **CSV options per file**: still not persisted (today they reset on every open); worth storing in webview state?
- **Shared log-view package**: see §5; decide before step 5, because it changes that step.
- Host-side items found along the way (for the host reviewer): the single `skipDocumentChange` flag races with
  several edits in flight (`src/web-view/GridView.ts:73-80,98-111`), and the whole document is embedded in the HTML
  (`BaseView.ts:186,216-217`), which is large for 100k-row files.

---

## 5. Option: a shared log-view package (extension OutputView + Persephone LogView)

Persephone's LogView (`C:\projects\persephone\src\renderer\editors\log-view\`, ~3k lines, vanilla) descends from
this OutputView.

**Entry types**

| | Here (`shared/commands/*`) | Persephone (`logTypes.ts`) |
|---|---|---|
| Both | `log.log/text/info/warn/error/success`, `input.confirm`, `input.text`, `input.buttons`, `input.checkboxes`, `input.radioboxes`, `output.progress`, `output.grid`, `output.text` | same names |
| Only here | `input.selectRecord`, `input.date`, `input.grid`, `inline.select`, `inline.confirm`, `inline.text`, `inline.date`, `file.showOpen`, `file.showSave`, `file.showOpenFolder` (≈ 1,000 of the 1,723 command-view lines) | — |
| Only there | — | `input.select` (dialog form of `inline.select`), `output.markdown`, `output.mermaid`, `output.mcp-request`; `output.text` options `language/wordWrap/lineNumbers/minimap` (Monaco) |

**Protocol differences**

- Envelope: here `{ command, commandId, data: {…}, isEvent }` (`shared/ViewMessage.ts:44-49`); there flat
  `{ type, id, timestamp, …fields }` (`logTypes.ts:21-27`).
- Answer: here the whole message comes back with `isResponse: true` and `data.result` / `data.resultButton`
  (`OutputView.tsx:114-127`, `CommandGridInput.tsx:102-123`); there the entry is updated in place (`button`,
  `buttonLabel`, `text`, `checked`, `selected`, `items[].checked`) and reported through
  `LogViewDialogAnswerReporter(pageId, dialogId, button)`.
- Field names: `message`+`title` vs `message`; checkboxes `result: string[]` vs `items[].checked`; radio
  `result` vs `checked`; `inline.select` `options`/`labelKey`/`result` vs `input.select` `items: string[]`/`selected`.
- Text: here `UiText = string | (string | {text, styles})[]`, and buttons may be styled `UiText`; there
  `StyledText = string | {text, styles}[]` and buttons are `string[]`. The `!` "required" prefix is the same.

**What a shared package would be**: entry views plus a StyledText renderer, dialog chrome and buttons, over a
neutral entry model. Each app keeps a **host adapter** that holds:

- transport: receive entries, send answers, and translate each app's wire protocol ↔ the neutral model. The client
  libraries hard-code this extension's envelope (`documentation/compatibility.md`), so the wire format must not change;
- i18n `t()` (Persephone) vs English literals;
- the text-output renderer (Monaco there, `<pre>` + "open in window" here) and markdown/mermaid renderers;
- host actions: open grid or text in a window, file pickers (`file.show*` need a host round trip), clipboard;
- per-entry UI state persistence (search text, focus).

Theming (`--p-*`), the grid (av-grid) and the list virtualization (`MeasuredRowGrid`) are already shared through
av-grid and need no adapter.

**How step 5 would change**: instead of hand-converting 18 views, write the adapter (~300 lines) and get the 10
shared types from the package. The 10 types that exist only here (selectRecord, date, grid input, 4 inline, 3
file pickers) are written once *in the package* rather than in the webview. Persephone in turn has to move its
LogView off `uikit` (Panel/Text styles, IconButton, Input, Checkbox, DataGrid), `t`, `app` and Monaco, onto that
adapter.

**Opinion: not now; build so it can be done later.** Extracting the package roughly doubles step 5: the
Persephone-side decoupling is about as big as the hand conversion. The benefit only appears if both apps keep
gaining entry types (for example, markdown or mermaid in this extension). Hand-convert the OutputView, but **mirror
Persephone's structure**: a flat neutral entry model inside the webview, an entry-factory map, one view class per
type, the same StyledText renderer and dialog-buttons semantics, and the protocol translation in a single adapter
module. If the owner later wants one package, the extraction is then a mechanical move rather than a rewrite.
