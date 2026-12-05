# US-032: Remove React and the React-only dependencies; docs

## Goal

Complete [EPIC-009](../../epics/EPIC-009.md) after US-030 and US-031: remove the unused React implementation and dependencies, finish the framework-free webview, and update its documentation. This implements [migration §3.5, §4.4 and §4.6 step 6](../../reviews/webview-migration.md) and [roadmap phase 8](../../roadmap.md#phase-8--script-ui-output-view-framework-free-migration-steps-56). Keep the protocol and observable behavior intact, including B22's decision in US-031. No UI framework, hardcoded colors, protocol changes, unit tests, test framework, or commit. Windows comes first.

## Background

US-029 switched `webview-ui/src/main.ts` to dynamically mount `views/output/OutputView.ts` or `views/grid-editor/GridEditorView.ts`. US-030 and US-031 finish the output inputs and grids before this task starts. Repeat the import and reference audit after they land: their final files and imports may differ from their plans. Today `OutputView.ts` still imports `components/responseHandler.ts`; US-030 plans to use it for file chooser requests. `main.ts` dynamically imports `mock-data.ts` outside VS Code, and that file imports `common/utils/utils.ts` only for `parseJson`. The mock installs `appInput` and a `vscode` stub; it is needed for `npm start`, as is the separate `?gallery=1` path.

The current legacy tree to remove is listed below. Paths are relative to `webview-ui/src/`; a directory entry means every file recursively, not merely TSX files. Move live helpers first and re-audit before deleting.

- `react-root.tsx`.
- `components/GlobalRoot.ts`, `components/useGridData.ts`, `components/types.ts`, `components/utils.ts`, and `components/responseHandler.ts` after relocation. All of `components/OutputView/`, including `Commands/` and `OutputDialog/`.
- All of `controls/`, including `AVGrid/` (its `filters/` and `model/`), `RenderGrid/`, and the top-level controls and helpers.
- All of `common/classes/`, `common/utils/`, `dialogs/`, and `theme/` (`color.ts`, `global-styles.ts`, `icons.tsx`).

Keep `main.ts`, `document-bootstrap.ts`, `grid-clipboard.ts`, `grid-columns.ts`, `grid-data.ts`, `handleVSCodeDoubleFocus.ts`, `index.css`, `theme.css`, `mock-data.ts`, `types.d.ts`, `vite-env.d.ts`, the entire `ui/` kit and gallery, and `views/grid-editor/` and `views/output/` including the files added by US-030/031. Keep any genuinely shared helper after moving it into an appropriate vanilla location; do not retain the legacy directory for it. `components/types.ts` and `components/utils.ts` currently have no vanilla view imports; check again before deleting. `types.d.ts` declares both active globals and React-only debug globals.

The regression evidence includes `tools/repro-webview/01-display-and-parse.ts` (B7 and number handling), `02-csv.ts` (B2 and CSV round trips), `03-state-perf.ts` (B8), `04-grid-model.ts`, `07-grid-data.ts`, and `06-bundle-sizes.mjs`. CI runs 02, 04 and 07. The existing size script detects the old bridge and must be adapted without losing comparable per-view measurements. The epic's recorded pre-migration baseline is 155.2 KB gz Script UI startup, +102.5 KB later, 269.4 KB gz all assets, and a 323.36 KB VSIX; also measure immediately before this task for a comparable cleanup before/after.

## Implementation plan

- [ ] Before changes, Claude builds and records `node tools/repro-webview/06-bundle-sizes.mjs` output, VSIX bytes from `npm run build` and `npx vsce ls --no-dependencies` file list, and the installed `webview-ui/node_modules` package count. Count actual installed package directories containing `package.json`, including scoped and nested packages, excluding `.bin` and hidden directories, using the same PowerShell method before and after; record the method and results in this task. Record entry, each view's startup and later load, total raw/gzip and asset count. Preserve the epic baseline separately. Use the same Node version and build mode for both measurements.
- [x] Re-run `rg --files webview-ui/src` and `rg -n '(^|\s)(import|export)|import\(' webview-ui/src`, including CSS imports and dynamic imports; trace from `main.ts`, both view trees and the gallery/mock, and search all repository tools for references to each candidate. Check dependencies independently against the remaining sources and tooling. Do not remove a live helper based on the current snapshot alone.
- [x] Move `components/responseHandler.ts` to `views/output/responseHandler.ts`, fix its shared import and all vanilla consumers including US-030's file inputs. Preserve its shared singleton, request correlation and response handling. If the post-US-031 graph still uses `components/types.ts` or `components/utils.ts`, move only the needed definitions/helpers next to their vanilla consumers and fix imports; otherwise delete them. Delete the legacy tree listed above and any other files proven reachable only from it.

  ```ts
  // Before: views/output/OutputView.ts
  import { responseHandler } from "../../components/responseHandler";
  // After (also update the file-input consumer)
  import { responseHandler } from "./responseHandler";
  ```

- [x] Keep `mock-data.ts` and `mock/test.json` / `mock/test.csv`. Replace its dependency on `common/utils/utils.ts` with a local safe JSON parse preserving the invalid-JSON/CSV fallback, its error reporting and fixture data. Retain the mock `appInput` and `vscode` stub, so grid mock startup works. Remove `window.isDebug` and `window.sendDebugMessage` and their declarations if the re-audit confirms no remaining consumer; retain `appInput`, `initialDocument`, `vscode`, `InitialDocument`, and the VS Code API declaration used by vanilla code.

  ```ts
  // Before: mock-data.ts
  import { parseJson } from "./common/utils/utils";
  // After: local JSON.parse in try/catch returning undefined for the CSV fallback
  ```

- [x] In `webview-ui/package.json`, after checking imports, remove runtime `react`, `react-dom`, `@emotion/react`, `@emotion/styled`, `@floating-ui/react`, `clsx`, `immer`, `react-datepicker`, `react-dnd`, `react-dnd-html5-backend`, `react-error-boundary`, `react-tooltip`, `use-sync-external-store`, `zustand`; remove dev `@types/react`, `@types/react-dom`, `@vitejs/plugin-react`, `eslint-plugin-react-hooks`, `eslint-plugin-react-refresh`. Keep `av-grid` and the needed TypeScript/Vite/ESLint tools. Claude runs `npm install` in `webview-ui` to regenerate `webview-ui/package-lock.json`; Codex cannot run it. Inspect the lock for stale direct dependencies; transitive package names are governed by the remaining tools.
- [x] In `webview-ui/vite.config.ts`, remove the React import and plugin; retain `outDir: ../media`, `emptyOutDir`, `manifest: true`, and `base: './'`. In `eslint.config.js` remove both React plugin imports, registrations and rules and change the TS/TSX files glob to TS. In `tsconfig.app.json` remove `jsx`; inspect all `tsconfig*.json` and configs for any `.tsx` globs or JSX settings. Preserve strict checks and project references. Confirm the built `media/.vite/manifest.json` still has `manifest["index.html"].css[0]` and that the referenced CSS file exists: the host depends on that contract.

  ```ts
  // Before: vite.config.ts
  plugins: [react()],
  // After: no React plugin; keep build and base options unchanged
  ```

- [x] Port `tools/repro-webview/01-display-and-parse.ts` to current vanilla/av-grid behavior: retain meaningful B7 zero display/search and number conversion/validation checks against real current code, removing legacy-only comparisons and labels. If DOM behavior cannot be exercised headlessly, verify B7 in the test instance and keep the numeric assertions in the repro. Port `02-csv.ts`: remove its `rowsToCsvText` import and verify no-schema CSV cannot write through the actual `GridEditorModel` path (`canWrite`), retaining all existing CSV round-trip assertions. Do not replace it with an assertion against a duplicated guard. Both remain runnable with `run.mjs`.
- [x] Retire `05-dep-sizes.mjs`: it benchmarks removed and already absent dependencies, so it no longer measures the product; use `06-bundle-sizes.mjs` for shipped assets. Remove the JSX option from `run.mjs` and update its output extension handling if appropriate. Adapt `06-bundle-sizes.mjs` to identify the vanilla dynamic views without the old bridge, preserve static-closure deduplication and delayed dynamic-load accounting, and report comparable entry, per-view, later and total raw/gzip sizes in text and `--json`. Exclude the dev-only gallery/mock from production-view comparisons where appropriate; validate manifest traversal and the host CSS contract. Search `tools/` and CI for all remaining references to deleted paths, dependencies and JSX; port or retire each for its actual purpose. Keep every CI step working.
- [x] Update `doc/agents-common.md` folder structure and webview description to describe both vanilla views, and replace the React-specific coding standard with **no UI frameworks: framework-free TypeScript on the kit and av-grid**. Review every `documentation/*.md`, root `README.md`, and root `CHANGELOG.md` if present (it is absent in the current tree; do not create one solely for this task). Correct descriptions of Script UI dialogs and date fields, including `documentation/api.md`'s date dialog/inline date and React-specific `StyledTextColor` explanation. Describe the native date field and picker, local date-only presets and unchanged reply semantics, consistent with US-030's actual outcome. Confirm both B22 default-button statements say required `!Select` (visible/returned `Select`), and explain header search filters/highlights and separate column filters per US-031; avoid undoing its edits. Review `webview-ui/README.md` (currently a React template) and replace it with actual dev/build/mock/gallery guidance. Update library READMEs only if they describe changed UI behavior. Keep public API descriptions accurate without changing the API.

## Concerns

- US-030/031 are prerequisites, not assumptions that their final import graph exactly matches this plan. Preserve the request handler singleton and any real shared helpers; do not silently delete live code. The dev mock must still start even though its old parser directory goes away.
- `02-csv.ts` is a CI step and its zero-column guard belongs to the editor model, not `serialize`; preserve the real guard's coverage. The size report must not count a shared chunk twice or confuse the dev gallery with a shipped view. EPIC-009 explicitly accepts av-grid in Script UI startup despite the older roadmap's lazy-load wording.
- There are no unresolved implementation decisions. If US-030's native-picker fallback was needed, document the behavior actually shipped rather than inventing a different one. Roadmap updates and epic closure are Claude's separate close work, not this task.

## Acceptance criteria

Claude runs and records the following on Windows; Codex does not run builds or processes. Use `DEV_INSTANCE=epic9`, CDP 9453 and inspector 9454 for the isolated instance; stop it afterward.

- [ ] The legacy files above are deleted after live helpers are moved, and the full post-US-031 source/tool import audit has no dangling references. No UI framework or new hardcoded colors; protocol, host and published libraries remain unchanged.
- [ ] Claude runs `npm install` in `webview-ui`, then every step in `.github/workflows/ci.yml` in order, including `npm ci` in root, `webview-ui` and `interactive-script-js`; extension compile, webview build/lint, JS build and local repro install, JS lifetime, Python frontend/build/wheel import, protocol check, PowerShell parity baseline/check, headless extension fixtures, webview 02/04/07 and VSIX packaging. All pass; CI setup and artifact upload also remain valid. Run the ported 01 and 03 repros as well.
- [ ] `grep -ri "react\|emotion\|zustand\|immer" webview-ui/src webview-ui/package.json webview-ui/*.config.*` shows nothing (use equivalent recursive case-insensitive search with expanded config files in PowerShell if GNU grep is unavailable). Audit the lock and other tools separately. Built manifest's `index.html` CSS entry and referenced file exist and the host loads them.
- [ ] Record before/after `06-bundle-sizes.mjs` entry, Script UI and grid editor startup/later and all-asset raw/gzip sizes, asset counts, VSIX byte size after root `npm run build`, `npx vsce ls --no-dependencies` file list/count, and `webview-ui/node_modules` package count with the identical counting method. Compare with the pre-epic baseline, explaining shared av-grid and any increase.
- [ ] Run all JS, Python and PowerShell demos in the isolated test instance to completion, answering every dialog; exercise date, file, inline, grid and select-record inputs, focus/Tab/Enter, and B22 defaults, search and column filters. Open JSON and CSV grid editor fixtures and exercise editing and clipboard; check Dark+, Light+ and High Contrast. Verify existing published-library compat fixtures and agent panel dialog replies remain functional.
- [ ] In `webview-ui`, run `npm start`: the default mock grid loads and functions; `?gallery=1` loads the kit gallery. Verify no missing imports or console errors attributable to cleanup. Review user and developer docs against the resulting behavior.

## Files changed

- `webview-ui/src/`: delete the legacy paths enumerated in Background; move `components/responseHandler.ts` to `views/output/responseHandler.ts` and update consumers, conditionally relocate other live helpers; update `mock-data.ts` and `types.d.ts`.
- `webview-ui/package.json`, `package-lock.json`, `vite.config.ts`, `eslint.config.js`, `tsconfig.app.json` and any other config requiring JSX cleanup.
- `tools/repro-webview/01-display-and-parse.ts`, `02-csv.ts`, `run.mjs`, `06-bundle-sizes.mjs`; delete `05-dep-sizes.mjs`; other tools only if the audit finds references.
- `doc/agents-common.md`, `documentation/*.md` as needed (especially `api.md`), root `README.md` and `CHANGELOG.md` if applicable, `webview-ui/README.md`, and library READMEs only for changed UI descriptions. Record measurements in this task document during implementation.
- **No changes:** `doc/roadmap.md`, `doc/epics/EPIC-009.md` and dashboard/epic close; `shared/`, `shared_internal/`, host and agent protocol, client libraries and demos, av-grid, CI steps, fixture data, and the surviving vanilla kit/views except imports or genuinely needed helper relocation. No new tests or framework.

## Implementation notes

- Moved the response-handler singleton and removed the audited React-only source tree and direct dependencies; the lockfile is left for Claude's `npm install`.
- Updated the mock parser, no-JSX configs, framework-free repros and bundle-size traversal; refreshed date-field, B22, and webview-development documentation.
- The requested build, lint, runtime, CI and measurement checks remain for Claude; B7's rendered-cell/search behavior also needs the isolated instance check.

## Verification (Claude, 2026-12-06)

- `npm install` in `webview-ui` regenerated the lock file; then every `ci.yml` step in order, including the three
  `npm ci` installs: pass. `01-display-and-parse.ts` and `03-state-perf.ts` (10,000 messages 3.6 ms): all PASS.
- `grep -rniE "react|emotion|zustand|immer" webview-ui/src webview-ui/package.json webview-ui/*.config.* webview-ui/tsconfig*.json`:
  no match. Lint: 0 errors, 0 warnings (the 24 warnings came from the deleted React files). `webview-ui/package.json`
  has one runtime dependency, `av-grid`.
- `06-bundle-sizes.mjs`: the host CSS contract (`manifest["index.html"].css[0]`) resolves; entry 4.6 KB, Script UI
  96.2 KB, grid editor 89.2 KB, all assets 105.1 KB gz in 7 files — unchanged from before this task, because Rollup had
  already dropped the unreachable React code once US-029 switched the entry.
- Sizes before → after this task: VSIX 157.6 KB / 24 files → 157.7 KB / 24 files (`vsce ls`: 22 entries); webview
  lock file 289 → 177 package entries; `webview-ui/node_modules` 165 → 103 top-level folders (`npm ls --all
  --parseable` 246 → 134); `webview-ui/src` −12,685 / +2,091 lines over the epic (132 files).
- Test instance on the final build: JS `demo/index.ts` and Python `demo.py` (6 dialogs each) and PowerShell `demo.ps1`
  to exit code 0; the grid editor renders `zero.grid.json` and `options.grid.csv`; `09-long-log.mjs`: `LAST LINE` after
  2.4–2.9 s, largest frame gap 22–38 ms.
- `npm start` in `webview-ui`: Vite serves `main.ts`, `mock-data.ts`, `ui/gallery.ts` and both views without import
  errors; headless Edge renders the dev mock grid (10 rows) and `?gallery=1&theme=dark` (every icon and control).
- Docs reviewed against the behavior: `documentation/api.md` (native date field, local presets, unchanged reply; B22;
  `StyledTextColor` without React), `documentation/overview.md`, `README.md`, `webview-ui/README.md`,
  `doc/agents-common.md` (framework-free webview, "no UI frameworks" standard; Claude added the output view structure).
