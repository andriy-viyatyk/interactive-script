# US-023: Dead dependencies and dead code

**Status:** done 2026-12-05 · **Epic:** [EPIC-006](../../epics/EPIC-006.md)

## Goal

Remove the unused webview dependencies and code in [webview review](../../reviews/webview.md) R3, R4 and R8, and remove `react-dom/server` from the grid editor load path. Preserve grid and Script UI behavior, including the B1–B7 fixes, while making formatted clipboard data cells semantic `<td>` elements.

## Background

Implement after US-021 and US-022: av-grid and the theme exist, `grid-data.ts` owns the shared grid pipeline, and `csvUtils.ts`, `csv-parse` and `csv-stringify` have already gone. Check the actual US-022 imports before editing; do not restore the old CSV helper. The planning checkout predates both tasks. The existing formatted copy caller is `webview-ui/src/components/GridView/useCopyItems.tsx`: it passes the grid's rows and columns, while JSON removes the synthetic ID and CSV uses the current delimiter. Formatted copy writes HTML plus tab-delimited plain text, with `writeText` as fallback. Preserve the post-US-022 CSV serializer and its options.

`avGridUtils.ts` uses moment only for `date:` and `utcToLocal:` formats. A whole-webview search finds no assignment of either format; `displayFormat` only flows from columns to cells, search and filters, and the public `shared/commands/output-grid.ts` column has no such field. The other text, date, dateTime and phone cases remain. The zero display/search fix in `formatDispayValue` must remain. The R8 filter's options are `TDisplayOption` objects: comparing the option object itself to `Date` is unreachable for normal options; comparing `o.value` to the row value preserves the actual fallback including reference equality for Date values.

Three `uuid` imports exist: button tooltip IDs, OutputView's no-VS-Code replay error, and TestConsole's missing command IDs. `shared/randomUUID.ts` has no Node import and supports browser crypto plus a registered Node fallback; the webview already reaches it through `shared/ViewMessage.ts`. Use `crypto.randomUUID()` directly in these browser-only sites; retain the shared helper for its existing cross-runtime callers. `@types/d3` is needed for graph type checking but has no runtime role.

Dependency audit of `webview-ui/package.json` and webview imports: `tinycolor2` and `@types/tinycolor2` have no imports. `use-sync-external-store` also has no direct import, but `src/common/classes/state.ts` imports `zustand/traditional`, which requires its `shim/with-selector`; retain this optional peer explicitly. `@types/d3` is automatically resolved for `d3`; retain it as a dev dependency. All other current runtime entries have direct imports; `react-datepicker` is dynamically imported and its CSS is used, and `react-dom` remains needed by the live React views. US-021 adds av-grid and US-022 removes both CSV packages. Retain React, Emotion and other live dependencies until their planned migrations.

## Implementation Plan

- [x] **Manifest and lock.** In `webview-ui/package.json`, remove `moment`, `tinycolor2`, `@types/tinycolor2`, and `uuid`; move the unchanged `"@types/d3": "^7.4.3"` entry from `dependencies` to `devDependencies`. Preserve the US-021/022 manifest changes, all versions, and the other entries. Before → after:

  ```text
  dependencies: @types/d3, @types/tinycolor2, moment, tinycolor2, uuid, …
  → dependencies: …; devDependencies: @types/d3, …
  ```

  The implementer does not edit `webview-ui/package-lock.json` by hand or run processes. The lead runs `npm install` in `webview-ui` to regenerate it; confirm its root package record agrees with the manifest. Transitive copies, if any, are not evidence of a remaining direct dependency.

- [x] **Remove moment formats.** In `webview-ui/src/controls/AVGrid/avGridUtils.ts`, delete `import moment from "moment"` and both `format.startsWith("date:")` / `format.startsWith("utcToLocal:")` blocks. Keep the existing switch and final `return ""`. In `webview-ui/src/controls/AVGrid/avGridTypes.ts`, narrow the type:

  ```ts
  // Before
  export type TDisplayFormat = 'text' | 'date' | 'dateTime' | 'phone' | `date:${string}` | `utcToLocal:${string}`;
  // After
  export type TDisplayFormat = 'text' | 'date' | 'dateTime' | 'phone';
  ```

  Leave `displayFormat` propagation, `formatValue`, numeric zero, and `defaultCompare`'s separate Date handling intact. Recheck all callers after US-022.

- [x] **Browser IDs.** In `webview-ui/src/controls/Button.tsx`, remove `import { v4 as uuidv4 } from 'uuid'` and replace `useMemo(() => uuidv4(), [])` with `useMemo(() => crypto.randomUUID(), [])`; preserve one ID per mounted button and its tooltip association. In `webview-ui/src/components/OutputView/OutputView.tsx`, remove the `v4` import and replace `commandId: v4()` in `replayMessage` with `commandId: crypto.randomUUID()`. In `webview-ui/src/components/OutputView/TestConsole.tsx`, remove the `v4` import and change `message.commandId = message.commandId ?? v4()` to `message.commandId = message.commandId ?? crypto.randomUUID()` so explicit IDs remain untouched. No Node crypto or polyfill in the webview.

- [x] **Formatted clipboard HTML.** Rename `webview-ui/src/common/utils/formatedRecords.tsx` to `webview-ui/src/common/utils/formatedRecords.ts`; the extensionless import in `useCopyItems.tsx` continues to resolve. Remove ReactDOMServer, React types, JSX and style objects; keep `recordsToClipboardFormatted` and the post-US-022 serializer import and call unchanged. Replace `recordsToTableHTML` and its JSX helpers with a framework-free string template, escaping text before interpolation:

  ```ts
  // Before: ReactDOMServer.renderToString(<table …><thead>…</thead><tbody>…</tbody></table>)
  // After: escape &, <, >, double quote and apostrophe, in that order.
  const escapeHtml = (value: unknown): string => String(value ?? "")
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#x27;");
  const cellStyle = "border:none;border-bottom:solid 1px silver;text-align:left;padding:2px 4px";
  export function recordsToTableHTML(rows: readonly any[], columns: Column[]): string {
      const header = columns.map(c => `<th style="${cellStyle};font-weight:600">${escapeHtml(c.name)}</th>`).join("");
      const body = rows.map(row => `<tr style="color:black">${columns.map(c =>
          `<td style="${cellStyle};font-weight:400">${escapeHtml(row[c.key]?.toString())}</td>`
      ).join("")}</tr>`).join("");
      return `<table style="font-family:Open Sans sans-serif;font-size:12px;border:solid 1px silver;border-collapse:collapse;background-color:white"><thead><tr style="background-color:lightgray;color:black">${header}</tr></thead><tbody>${body}</tbody></table>`;
  }
  ```

  Keep the existing `Column` import; use its existing generic/default typing and the same `row[c.key]?.toString()` conversion (including empty null/undefined, 0, false, arrays and objects). Preserve header order, empty tables and rows. These fixed named colors reproduce the **exported clipboard HTML**, which is consumed in arbitrary external apps without VS Code theme variables; they are not rendered as webview UI. Do not introduce hardcoded UI colors. Preserve both MIME blobs and the `Clipboard.prototype.write` feature-detection/fallback branch. HTML entities may differ in spelling from React output but must decode identically.

- [x] **R8 cleanup.** In `webview-ui/src/components/OutputView/OutputView.tsx`, remove only the second `isGridEditorCommand(message)` guard after `responseHandler.handleResponse`; retain the first guard and response ordering. Delete `webview-ui/src/controls/useClone.ts` (no callers). In `webview-ui/src/components/OutputView/Commands/CommandDateInputView.tsx`, remove only the two commented `react-datepicker` imports, leaving the actual dynamic import and styles.

  In `webview-ui/src/components/OutputView/OutputDialog/OutputDialogButtons.tsx`, remove the `useMemo` import and change `function useButtons(...) { return useMemo(() => { … return buttons.map(…); }, [btns, defaultButtons]); }` to `function getButtons(...) { … return buttons.map(…); }`; update its one call. Keep the mapping body, required `!` handling for string and styled text, defaults, order, disabled state and result button behavior unchanged.

  In `webview-ui/src/controls/AVGrid/avGridUtils.ts`, replace the nested Date conditional inside `if (optFilter.value?.length)` with:

  ```ts
  // Before: rowValue instanceof Date ? option instanceof Date / o.value comparison : o.value comparison
  // After:
  if (!optFilter.value.find((o) => o.value === rowValue)) {
      match = false;
  }
  ```

- [x] **Documentation audit.** Search `doc/` and all READMEs for removed names again after the preceding tasks. Current matches in `doc/reviews/`, completed task/epic records, roadmap and EPIC-006 describe historical findings or planned work, not current setup instructions; keep that context. No current README needs an edit on this checkout. Update only a genuinely stale current instruction found after US-021/022, identifying its exact path; do not rewrite historical evidence.

## Implementation notes

- `webview-ui/package-lock.json` must be regenerated and checked by the lead with `npm install`; it was not edited by hand. Process-based build, lint, repro, bundle-size and isolated-instance verification remains with the lead per the sandbox instructions.
- The documentation search found only historical findings, completed-task records and planned epic/roadmap references for removed package names; no current README or setup instruction needed changes.

## Concerns

- The HTML and TSV representations have different conversions for objects: preserve each existing path rather than force them to match. `vscode.env.clipboard.readText()` only checks plain text; separately inspect `text/html` via clipboard access in the webview or paste into an HTML-aware application. Some platforms sanitize clipboard HTML, so compare parsed DOM and styles, not exact serialized bytes. Include hostile markup to verify escaping.
- `crypto.randomUUID()` requires Web Crypto in the actual VS Code webview context; verify it in the isolated instance, including the supported VS Code environment. The shared Node fallback is deliberately unchanged. Button IDs must remain stable across rerenders and distinct across buttons.
- Baseline dependency sizes are separate builds, not guaranteed additive per-view savings: US-022 already removes CSV and chunk sharing may change. Record observed results and explain differences; do not force a 53 KB threshold.
- Out of scope: B9–B22 and later view conversions, including B14 date-only timezone behavior and B21 context menus; av-grid changes; graph canvas colors; theme redesign; releases and version bumps. `tools/repro-webview/05-dep-sizes.mjs` is a historical standalone dependency experiment importing removed packages and may no longer run after install; use `06-bundle-sizes.mjs` for this task, and record any follow-up instead of expanding scope.

## Acceptance Criteria

The lead runs all process-based checks; the implementer cannot run npm, Vite or tsc. Record commands, results and any environment limitations in this task when work is verified.

1. Before implementation, on the post-US-022 build, run `node tools/repro-webview/06-bundle-sizes.mjs` and record entry, each view, later loads and total. After the change the lead runs `npm install`, `npm run build` and `npm run lint` in `webview-ui`; build and lint pass. Run the bundle-size script again from the repository root and record the same values. Expect the grid editor load to lose roughly the 53 KB gz attributed to `react-dom/server` plus moment's share, subject to actual chunking and the prior baseline.
2. The lead runs the applicable complete steps of `.github/workflows/ci.yml` on Windows/Node 24, including all three `npm ci` installs, extension compile, webview build/lint, JS build and lifetime repro, Python build/wheel import, protocol and PowerShell parity checks, `node tools/repro/ci.mjs`, the post-US-022 `02-csv.ts` and `04-grid-model.ts` headless repros, and VSIX packaging. Also run `node tools/repro-webview/run.mjs 01-display-and-parse.ts`: confirm `0`, `false`, and search for `0` still work; unrelated known B9–B11/B18 output is not a new fix requirement. Run US-022's fixture round-trip repro as implemented. No new unit tests or framework.
3. Build and start the isolated `tools/dev-instance/` instance (EPIC-006's `DEV_INSTANCE=epic6`, CDP 9423 and inspector 9424); open `tools/repro-webview/fixtures/zero.grid.json`, `empty.grid.csv`, `options.grid.csv` and `ragged.grid.csv`. Exercise edit, outside update and CSV options sufficiently to confirm B1–B7 remain fixed. In the grid editor use **Copy formated** (existing label), **Copy as JSON** and **Copy as CSV**; read plain text after each using `node tools/dev-instance/index.mjs exthost-eval 'vscode.env.clipboard.readText()'` and compare rows, headers, delimiter, zeros and no synthetic ID in JSON. Check formatted text is TSV, including quote/tab/newline cases. Inspect HTML separately: table/thead/tbody, `<th>` headers, `<td>` data, ordering, existing styles, empty/null, 0, false, Unicode and escaped `& < > " '` in headers and values. Verify fallback plain text when HTML write is unavailable if that path can be exercised in the instance.
4. Run the JS, Python and PowerShell demos (`demo/index.ts`, `python_demo/demo.py`, `powershell_demo/demo.ps1`) with the local libraries as described in `doc/agents-common.md`; exercise date selection, inline and dialog buttons, required/default and result states, and output. Check multiple button tooltip IDs are distinct and stable on rerender; exercise generated command IDs including TestConsole's missing-ID and explicit-ID cases and the no-VS-Code replay error path where available, confirming distinct IDs and preserved explicit IDs. Confirm Web Crypto is available in the webview and no Node crypto module/polyfill is pulled in. Stop the instance when finished.
5. No webview source imports the removed packages or `react-dom/server`; `@types/d3` remains available as a dev dependency, and the lock matches. The date picker, React views, use-sync external store and shared UUID fallback still work. No new React components, React-only dependencies, webview UI color literals, tests, commits or version bumps.

## Verification

Run by the lead (Claude) on 2026-12-05, test instance `epic6`.

- **Build and CI:** `npm install` removed `moment`, `tinycolor2`, `@types/tinycolor2`, `uuid`; no source imports them or
  `react-dom/server`; build passes; lint 0 errors / 26 warnings; every `ci.yml` step passes locally (including
  `07-grid-data.ts`); `01-display-and-parse.ts` exit 0.
- **Bundle (gzip -9):** grid editor 224.9 → 154.1 KB (own chunk 111.5 → 40.7: `react-dom/server` and `moment`), Script UI
  178.4 → 157.8 KB, entry and graph unchanged (113.4 / 137.5), all assets 293.0 → 222.2 KB (749 KB raw).
- **Copy menus** on a fixture with `Tom & <Jerry>`, `0`, quotes, an apostrophe, Cyrillic and a tab: Copy as JSON gives the
  rows without the internal id; Copy as CSV `name,qty,note` with `"say ""hi"" it's"`; Copy formatted puts TSV in
  `text/plain` (tab cell quoted) and in `text/html` a table with `<th>` headers, `<td>` data cells and
  `Tom &amp; &lt;Jerry&gt;` (read with `navigator.clipboard.read()` in the webview). The `writeText` fallback cannot be
  reached in VS Code's webview (Clipboard `write` exists).
- **Ids:** the grid editor's toolbar buttons carry distinct `crypto.randomUUID()` tooltip ids. `TestConsole` and the
  "no VS Code" replay path exist only in Vite development mode and were not run.
- **Script UI:** Python `ui_dialog_date_input.py`: the calendar (lazy `react-datepicker` chunk) renders, a picked day
  returns `2026-12-10`, the preset `2020-01-01` returns `2020-01-01`, required `!OK` and styled buttons work. The full
  JS, Python and PowerShell demos run at the epic's final pass.

## Files Changed

Implementation: `webview-ui/package.json`, lead-generated `webview-ui/package-lock.json`, `webview-ui/src/controls/AVGrid/avGridUtils.ts`, `webview-ui/src/controls/AVGrid/avGridTypes.ts`, `webview-ui/src/controls/Button.tsx`, `webview-ui/src/components/OutputView/OutputView.tsx`, `webview-ui/src/components/OutputView/TestConsole.tsx`, `webview-ui/src/components/OutputView/OutputDialog/OutputDialogButtons.tsx`, `webview-ui/src/components/OutputView/Commands/CommandDateInputView.tsx`; rename `webview-ui/src/common/utils/formatedRecords.tsx` to `.ts`; delete `webview-ui/src/controls/useClone.ts`. Update this task's checkboxes and verification results during implementation. Build output in `media/` is generated by the lead.

No change: `webview-ui/src/components/GridView/useCopyItems.tsx` (extensionless import), the post-US-022 `webview-ui/src/grid-data.ts` and CSV pipeline, `shared/randomUUID.ts`, shared protocol, host and libraries, av-grid repository, CI workflow, historical reviews/epics, READMEs and dashboard (already linked). No documentation update is currently needed beyond this task; revisit only if the post-US-022 search finds a stale current instruction.
